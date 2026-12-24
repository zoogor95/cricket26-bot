import { trophy } from "../../public/trophy.js";
import { altText } from "./embed.ts";
import { FONT_CSS } from "./fonts.ts";
import type { BracketView, CabinetView, MatchLine, ResultView, TeamView, View } from "./views.ts";

export type Style = "night" | "broadcast";
/** The page grows past height if it needs to; the picture is taken of all of it. */
export type CardPage = { html: string; width: number; height: number; alt: string };

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const e = (t: string | number) => String(t).replace(/[&<>"']/g, c => ENTITIES[c]!);
/** Dark enough for white text. A team keeps its colour, and teams added together get different ones. */
const COLORS = ["#1D4F91", "#8A2B1E", "#0B6B55", "#7A2350", "#4A3FA0", "#7A4A08", "#2F6414", "#A02238", "#0E6478", "#6A2C98", "#5C5A1A", "#99401A", "#2B5B7E", "#75336B", "#1F6B3A", "#5A4632"];
const colorOf = (t: TeamView) => (t.id === null ? "#33455E" : COLORS[t.id % COLORS.length]!);

// Night stadium: navy, pale text, lime for winners and key numbers. No text is under 28px, because Discord on a phone
// shows a 1080px card about 350 points wide.
const CSS = `*{margin:0;padding:0;box-sizing:border-box}
body{width:1080px;padding:52px;color:#EAF0F7;font:500 30px/1.3 Barlow,sans-serif;background:radial-gradient(900px 420px at 0 0,#1C3352 0,transparent 70%),radial-gradient(900px 420px at 100% 0,#1C3352 0,transparent 70%),#0B1524}
h1,h2,.n,.big{font-family:"Barlow Condensed",Barlow,sans-serif;font-weight:600;line-height:1.1}
h1{font-size:68px}h2{font-size:40px;margin:36px 0 14px}
.mute{color:#A9BACE}.lime{color:#C6F24E}.gold{color:#F2C14E;font-weight:600}.cut{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header{display:flex;align-items:center;gap:26px;margin-bottom:36px}header div{flex:1;min-width:0}header .logo{width:104px;height:104px;border-radius:20px;object-fit:cover}
.crest{--c:#33455E;position:relative;flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--s);height:var(--s);border-radius:50%;background:var(--c);color:#fff;font:600 calc(var(--s)*.38)/1 "Barlow Condensed",Barlow,sans-serif;overflow:hidden;box-shadow:0 0 0 2px #ffffff2e}
.crest img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.shelf{border-bottom:12px solid #33455E;box-shadow:0 14px 18px -10px #000}.shelf svg{display:block;margin:auto}
.banner{display:block;width:100%;height:400px;object-fit:cover;border-radius:24px;margin-bottom:36px}
.panel{background:#ffffff0f;border-radius:22px;padding:26px 30px}
.row{display:flex;align-items:center;gap:22px}.grow{flex:1;min-width:0}.n{font-size:40px}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 28px}`;

const crest = (t: TeamView, size: number, site: string) => {
  const words = t.name.split(" "), initials = t.id === null ? t.name.replace("Seed ", "") : [...t.name].length <= 3 ? t.name : words.length > 1 ? words.slice(0, 3).map(w => [...w][0]).join("") : [...t.name].slice(0, 2).join("");
  return `<span class="crest" data-t="${t.id ?? ""}" style="--s:${size}px;--c:${colorOf(t)}">${e(initials.toUpperCase())}${t.image && site ? `<img src="${e(site)}/i/${t.image}" crossorigin="anonymous" onload="tint(this)" onerror="this.remove()">` : ""}</span>`;
};
/** Takes a team's main colour from its logo, the vivid shade covering the most of it, darkened until white text is readable on it. */
const TINT = `function tint(i){try{var c=document.createElement("canvas"),x=c.getContext("2d");c.width=c.height=32;x.drawImage(i,0,0,32,32);
var d=x.getImageData(0,0,32,32).data,r,g,b,n=0,bins={},top=[0];for(var k=0;k<d.length;k+=4){var hi=Math.max(d[k],d[k+1],d[k+2]),lo=Math.min(d[k],d[k+1],d[k+2]),w=(d[k+3]/255)*(hi-lo),q=[d[k]>>5,d[k+1]>>5,d[k+2]>>5].join(),a=bins[q]=bins[q]||[0,0,0,0];n+=w*(hi-lo)/255;a[0]+=w;a[1]+=d[k]*w;a[2]+=d[k+1]*w;a[3]+=d[k+2]*w;if(a[0]>top[0])top=a}
if(n<200)return;r=top[1]/top[0];g=top[2]/top[0];b=top[3]/top[0];var f=function(v){v/=255;return v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4)};
while(1.05/(.2126*f(r)+.7152*f(g)+.0722*f(b)+.05)<5.5){r*=.94;g*=.94;b*=.94}
var s="rgb("+[r,g,b].map(Math.round)+")",t=i.parentNode.dataset.t;document.querySelectorAll('[data-t="'+t+'"]').forEach(function(q){q.style.setProperty("--c",s)})}catch(_){}}`;

const banner = (id: number | null, site: string) => (id && site ? `<img class="banner" src="${e(site)}/i/${id}" onerror="this.remove()">` : "");
const header = (v: View, site: string) => {
  const { tournament, logo, title, page } = v.head, big = tournament && (v.kind === "announcement" || v.kind === "winner");
  const [small, main] = big ? [title, tournament] : [tournament, title];
  return `<header>${logo && site && !big ? `<img class="logo" src="${e(site)}/i/${logo}" onerror="this.remove()">` : ""}<div>${small ? `<p class="mute cut">${e(small)}</p>` : ""}<h1 class="${big ? "" : "cut"}">${e(main)}</h1></div>${page ? `<p class="mute">${page[0]} of ${page[1]}</p>` : ""}</header>`;
};
const person = (t: TeamView) => (t.player ? `<p class="mute cut">${e(t.player)}</p>` : "");

function fixture(m: MatchLine, site: string): string {
  const side = (t: TeamView, score: string | undefined, won: boolean) => `<div class="row" style="gap:16px;margin:5px 0">${crest(t, 52, site)}<span class="n cut grow${won ? " lime" : ""}">${e(t.name)}</span>${score ? `<span class="n${won ? " lime" : ""}" style="white-space:nowrap">${e(score)}</span>` : ""}</div>`;
  const foot = m.note ?? m.where;
  return `<div class="panel" style="padding:18px 26px;margin-top:14px">${side(m.home, m.scores?.[0], m.winner === "home")}${m.away ? side(m.away, m.scores?.[1], m.winner === "away") : ""}${m.away ? (foot ? `<p class="mute" style="font-size:28px;margin-top:6px">${e(foot)}</p>` : "") : `<p class="mute">Bye</p>`}</div>`;
}

function result(v: ResultView, style: Style, site: string): string {
  const note = v.pending ? "Waiting for the opponent to confirm" : v.where, sides = [["first", v.first], ["second", v.second]] as const;
  const score = (x: string, size: number) => { const [main, overs] = x.split(" ("); return `<p class="big" style="font-size:${size}px;white-space:nowrap">${e(main!)}${overs ? `<span style="font-size:${size * .5}px;opacity:.8"> (${e(overs)}</span>` : ""}</p>`; };
  if (style === "broadcast") return `<div style="border-radius:26px;overflow:hidden"><div style="display:flex">${sides.map(([k, x]) =>
    `<div data-t="${x.team.id ?? ""}" style="--c:${colorOf(x.team)};background:linear-gradient(#ffffff1f,#00000038),var(--c);flex:1;min-width:0;padding:44px 28px;text-align:center;color:#fff">${crest(x.team, 170, site)}<p class="big cut" style="font-size:${[...x.team.name].length > 16 ? 50 : 64}px;line-height:70px;margin-top:20px">${e(x.team.name)}</p><p class="cut" style="opacity:.85;min-height:40px">${e(x.team.player ?? "")}</p><div style="margin-top:22px${v.winner && v.winner !== k ? ";opacity:.75" : ""}">${x.innings.map(i => score(i, x.innings.length > 1 ? 62 : 84)).join("")}</div></div>`).join("")}</div>
    <p class="big" style="background:#F2C14E;color:#221803;font-size:48px;text-align:center;padding:22px 28px">${e(v.headline)}</p></div>${note ? `<p class="${v.pending ? "gold" : "mute"}" style="margin-top:26px;text-align:center">${e(note)}</p>` : ""}`;
  return sides.map(([k, x]) => `<div class="row" data-t="${x.team.id ?? ""}" style="--c:${colorOf(x.team)};background:linear-gradient(90deg,var(--c),#ffffff0f 85%);border-radius:24px;padding:28px 34px;margin-bottom:18px;gap:28px">${crest(x.team, 118, site)}
    <div class="grow"><p class="big cut" style="font-size:60px">${e(x.team.name)}</p>${person(x.team).replace("mute ", "")}</div><div class="${v.winner === k ? "lime" : ""}" style="text-align:right">${x.innings.map(i => score(i, x.innings.length > 1 ? 54 : 76)).join("")}</div></div>`).join("")
    + `<p class="big lime" style="font-size:52px;margin-top:30px">${e(v.headline)}</p>${note ? `<p class="${v.pending ? "gold" : "mute"}" style="margin-top:10px">${e(note)}</p>` : ""}`;
}

function bracket(v: BracketView, site: string): string {
  const cell = (m: MatchLine | null, narrow: boolean) => {
    const size = narrow ? 34 : 38, score = (x: string) => (narrow ? x.replace(/ \(.*?\)/g, "").replace(" all out", "") : x);
    const side = (t: TeamView | null, i: 0 | 1, won: boolean) => `<div class="row" style="gap:12px;height:56px">${t ? crest(t, 42, site) : ""}<span class="cut grow n${won ? " lime" : ""}${t ? "" : " mute"}" style="font-size:${size}px">${e(t?.name ?? "Bye")}</span>${m?.scores ? `<span class="n${won ? " lime" : ""}" style="font-size:${size - 2}px;white-space:nowrap">${e(score(m.scores[i]))}</span>` : ""}</div>`;
    return `<div class="panel" style="padding:12px 18px;min-height:136px;display:flex;flex-direction:column;justify-content:center">${m ? (m.name ? `<p class="mute" style="font-size:28px">${e(m.name)}</p>` : "") + side(m.home, 0, m.winner === "home") + side(m.away, 1, m.winner === "away") : `<p class="mute" style="text-align:center">To be decided</p>`}</div>`;
  };
  const third = v.third ? `<h2>Third-place match</h2>${cell(v.third, false)}` : "";
  if (v.rounds.length === 1) return `<h2 style="margin-top:0">${e(v.rounds[0]!.title)}</h2><div class="${v.rounds[0]!.matches.length > 1 ? "two" : ""}">${v.rounds[0]!.matches.map(m => cell(m, false)).join("")}</div>${third}`;
  return `<div style="display:grid;grid-template-columns:repeat(${v.rounds.length},minmax(0,1fr));gap:26px">${v.rounds.map(r => `<div style="display:flex;flex-direction:column;min-width:0"><h2 style="margin:0 0 14px;font-size:36px">${e(r.title)}</h2><div style="flex:1;display:flex;flex-direction:column;justify-content:space-around;gap:20px">${r.matches.map(m => cell(m, v.rounds.length > 2)).join("")}</div></div>`).join("")}</div>${third}`;
}

/** One place's trophies on shelves, most recent first, with the tournament and month under each. */
function shelves(v: CabinetView, place: 1 | 2, title: string, across: number, width: number, site: string): string {
  const all = v.items.filter(i => i.place === place), rows = Array.from({ length: Math.ceil(all.length / across) }, (_, i) => all.slice(i * across, (i + 1) * across));
  return all.length ? `<h2 class="${place === 1 ? "gold" : "mute"}">${title}</h2>` + rows.map(r => {
    const columns = `display:grid;grid-template-columns:repeat(${r.length},minmax(0,1fr));gap:24px;padding:0 12px;text-align:center`;
    return `<div class="shelf" style="${columns}">${r.map(i => `<div>${trophy({ ...i, width, site })}</div>`).join("")}</div>
      <div style="${columns};margin:18px 0 32px">${r.map(i => `<div><p class="n" style="font-size:${place === 1 ? 38 : 32}px;overflow-wrap:anywhere;text-wrap:balance">${e(i.tournament)}</p><p class="mute" style="font-size:28px">${e(i.month)}</p></div>`).join("")}</div>`;
  }).join("") : "";
}

function body(v: View, style: Style, site: string): string {
  switch (v.kind) {
    case "announcement": return `${banner(v.banner, site)}${header(v, site)}<div class="panel two">${v.facts.map(([k, x]) => `<div><p class="mute">${e(k)}</p><p class="n">${e(x)}</p></div>`).join("")}</div>
      ${v.groups.map(g => `<h2>${e(g.title ?? "Teams")}</h2><div class="two">${g.teams.map(t => `<div class="row" style="gap:18px">${crest(t, 72, site)}<div class="grow"><p class="n cut">${e(t.name)}</p>${person(t)}</div></div>`).join("")}</div>`).join("")}`;
    case "fixtures": return header(v, site) + v.sections.map((x, i) => `<h2${i ? "" : ` style="margin-top:0"`}>${e(x.title)}</h2>${x.matches.map(m => fixture(m, site)).join("")}${x.resting.length ? `<p class="mute" style="margin-top:14px">Resting: ${x.resting.map(e).join(", ")}</p>` : ""}`).join("");
    case "draw": return `${header(v, site)}<div class="panel" style="text-align:center;padding:48px 40px"><p class="mute" style="font-size:38px">Seed ${v.seed}${v.group ? `, ${e(v.group)}` : ""}</p><div style="margin:28px 0 22px">${crest(v.team, 230, site)}</div><p class="big lime" style="font-size:88px;overflow-wrap:anywhere">${e(v.team.name)}</p>${v.team.player ? `<p style="font-size:38px">${e(v.team.player)}</p>` : ""}</div><p class="mute" style="text-align:center;margin-top:26px">${v.left ? `${v.left} still to draw` : "The draw is complete"}</p>`;
    case "result": return header(v, site) + result(v, style, site);
    case "table": return header(v, site) + v.groups.map((g, i) => {
      const extra = (["tied", "drawn", "noResult"] as const).filter(k => g.rows.some(r => r[k])), names = { tied: "T", drawn: "D", noResult: "NR" };
      const columns = `54px minmax(0,1fr) repeat(${3 + extra.length},58px) 78px 122px`, right = `style="text-align:right"`;
      return `${g.title ? `<h2${i ? "" : ` style="margin-top:0"`}>${e(g.title)}</h2>` : ""}<div class="panel" style="padding:14px 24px"><div class="mute" style="display:grid;grid-template-columns:${columns};font-size:28px;padding:8px 0"><span></span><span>Team</span>${["P", "W", "L", ...extra.map(k => names[k]), "Pts", v.rateName].map(x => `<span ${right}>${x}</span>`).join("")}</div>
      ${g.rows.map((r, n) => `<div style="display:grid;grid-template-columns:${columns};align-items:center;height:66px;border-top:2px ${n === g.through && n ? "dashed #C6F24E" : "solid #ffffff1c"}${r.withdrawn ? ";opacity:.5" : ""}"><span class="n${n < g.through ? " lime" : ""}">${n + 1}</span><span class="row" style="gap:14px;min-width:0">${crest(r.team, 46, site)}<span class="n cut" style="font-size:38px">${e(r.team.name)}</span></span>
        ${[r.played, r.won, r.lost, ...extra.map(k => r[k])].map(x => `<span ${right}>${x}</span>`).join("")}<span class="n lime" ${right}>${r.points}</span><span ${right}>${r.rate}</span></div>`).join("")}</div>${g.rows.some(r => r.level) ? `<p class="mute" style="margin-top:14px">Level: ${g.rows.filter(r => r.level).map(r => e(r.team.name)).join(", ")}</p>` : ""}`;
    }).join("") + (v.note ? `<p class="mute" style="margin-top:18px;font-size:28px">${e(v.note)}</p>` : "");
    case "bracket": return header(v, site) + bracket(v, site);
    case "winner": return `${banner(v.banner, site)}<div data-t="${v.champion.id ?? ""}" style="--c:${colorOf(v.champion)};background:linear-gradient(#ffffff1f,#0000004d),var(--c);border-radius:28px;overflow:hidden;text-align:center;color:#fff"><div style="padding:46px 40px"><p class="n">${e(v.head.tournament ?? "")}</p><div style="margin:30px 0 20px">${crest(v.champion, 260, site)}</div><p class="big" style="font-size:104px;overflow-wrap:anywhere">${e(v.champion.name)}</p>${v.champion.player ? `<p style="font-size:40px">${e(v.champion.player)}</p>` : ""}</div><div style="background:#F2C14E;color:#221803;padding:22px 30px"><p class="big" style="font-size:64px">Champions</p><p style="font-weight:600">${e(v.how)}</p></div></div>
      ${v.runnerUp ? `<div class="panel row" style="margin-top:22px">${crest(v.runnerUp, 72, site)}<div class="grow"><p class="mute">Runner-up</p><p class="n cut">${e(v.runnerUp.name)}</p></div>${v.runnerUp.player ? `<p class="mute">${e(v.runnerUp.player)}</p>` : ""}</div>` : ""}`;
    case "cabinet": return `<header>${crest(v.team, 128, site)}<div><p class="mute">Trophy cabinet</p><h1 class="cut">${e(v.team.name)}</h1></div>${v.head.page ? `<p class="mute">${v.head.page[0]} of ${v.head.page[1]}</p>` : ""}</header>
      <div class="row" style="gap:0;justify-content:space-between;margin-bottom:30px">${v.record.map(([k, n], i) => `<div><p class="big${i ? "" : " lime"}" style="font-size:60px">${n}</p><p class="mute" style="font-size:28px">${k}</p></div>`).join("")}</div>
      ${v.items.length ? shelves(v, 1, "Champions", 3, 270, site) + shelves(v, 2, "Runner-up", 4, 180, site) : `<div class="panel mute">No trophies yet</div>`}`;
    case "ranking": { const columns = "64px minmax(0,1fr) 130px 130px 140px", right = `style="text-align:right"`;
      return header(v, site) + (v.rows.length ? `<div class="panel" style="padding:14px 24px"><div class="mute" style="display:grid;grid-template-columns:${columns};font-size:28px;padding:8px 0"><span></span><span>Team</span><span ${right}>Played</span><span ${right}>Latest</span><span ${right}>Rating</span></div>
      ${v.rows.map(r => `<div style="display:grid;grid-template-columns:${columns};align-items:center;height:72px;border-top:2px solid #ffffff1c${r.place === null ? ";opacity:.6" : ""}"><span class="n${r.place === 1 ? " lime" : ""}">${r.place ?? "–"}</span><span class="row" style="gap:14px;min-width:0">${crest(r.team, 50, site)}<span class="n cut">${e(r.team.name)}</span></span><span ${right}>${r.played}</span><span ${right}>${r.latest}</span><span class="n lime" ${right}>${r.rating}</span></div>`).join("")}</div>${v.note ? `<p class="mute" style="margin-top:20px;font-size:28px">${e(v.note)}</p>` : ""}` : `<div class="panel mute">No finished tournaments yet</div>`); }
    case "stats": { const columns = "minmax(0,1fr) 220px 220px", right = `style="text-align:right"`, notes = [...v.recordNotes, ...v.averageNotes, ...v.chaseNotes].map(n => `<p class="mute" style="margin-top:14px;font-size:28px">${e(n)}</p>`).join("");
      return header(v, site) + v.records.map((x, i) => `<h2${i ? "" : ` style="margin-top:0"`}>${e(x.title)}</h2><div class="panel" style="padding:8px 24px">${x.rows.map((r, n) => `<div class="row" style="gap:16px;padding:12px 0${n ? ";border-top:2px solid #ffffff1c" : ""}">${crest(r.team, 56, site)}<div class="grow"><p class="n cut">${e(r.team.name)}</p><p class="mute cut" style="font-size:28px">${e(r.detail)}</p></div><span class="n${n ? "" : " lime"}" style="white-space:nowrap">${e(r.score)}</span></div>`).join("")}</div>`).join("")
        + ([["Average total", "Batting first", "Second", v.averages], ["Chasing and defending", "Chasing", "Defending", v.chases]] as const).map(([title, one, two, rows]) => rows.length ? `<h2 style="margin-top:0">${title}</h2><div class="panel" style="padding:14px 24px"><div class="mute" style="display:grid;grid-template-columns:${columns};font-size:28px;padding:8px 0"><span>Team</span><span ${right}>${one}</span><span ${right}>${two}</span></div>
      ${rows.map(r => `<div style="display:grid;grid-template-columns:${columns};align-items:center;height:72px;border-top:2px solid #ffffff1c"><span class="row" style="gap:14px;min-width:0">${crest(r.team, 50, site)}<span class="n cut">${e(r.team.name)}</span></span><span ${right}>${e(r.first)}</span><span ${right}>${e(r.second)}</span></div>`).join("")}</div>` : "").join("") + (v.records.length || v.averages.length || v.chases.length ? notes : `<div class="panel mute">No scores yet</div>`); }
    case "conditions": { const c = v.conditions; return `${header(v, site)}<div class="panel" style="padding:36px 38px"><p class="mute">Venue</p><p class="big lime" style="font-size:66px">${e(c.venue)}</p><div class="two" style="margin-top:32px">${[["Pitch", c.pitch], ["Pitch age", c.age], ["Cracks", c.cracks], ["Hardness", c.hardness]].map(([k, x]) => `<div><p class="mute">${k}</p><p class="n">${e(x!)}</p></div>`).join("")}</div></div>`; }
  }
}

/** One card as a page ready to be drawn. Pass each of pages(view) in turn. site is the bot's own address, needed for logos. */
export function toHtml(v: View, style: Style, site = ""): CardPage {
  return { width: 1080, height: 400, alt: altText(v),
    html: `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><style>${FONT_CSS}${CSS}</style>${site ? `<script>${TINT}</script>` : ""}<body>${body(v, style, site)}</body></html>` };
}
