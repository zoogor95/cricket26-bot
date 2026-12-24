import type { MatchLine, TeamView, View } from "./views.ts";

export type Embed = { title: string; description: string; color: number; thumbnail?: { url: string } };
/** Text the bot wrote is kept as it is. Text people typed goes through say(). */
type Say = (text: string) => string;

const who = (t: TeamView, say: Say) => (t.player ? `${say(t.name)} (${say(t.player)})` : say(t.name));
function matchText(m: MatchLine, say: Say): string {
  if (!m.away) return `${say(m.home.name)} has a bye`;
  const [h, a] = m.scores ?? [null, null], side = (t: TeamView, score: string | null) => say(t.name) + (score ? ` ${score}` : "");
  return `${m.name ? `${m.name}: ` : ""}${side(m.home, h)} v ${side(m.away, a)}` + (m.note ? `: ${say(m.note)}` : m.where ? `\n${say(m.where)}` : "");
}

/** Everything on a card as headings and lines. Built-in cards and picture descriptions are both made from it. */
function describe(v: View, say: Say): { heading?: string; lines: string[] }[] {
  switch (v.kind) {
    case "announcement": return [{ lines: v.facts.map(([k, x]) => `${k}: ${x}`) }, ...v.groups.map(g => ({ heading: g.title ?? "Teams", lines: g.teams.map(t => who(t, say)) }))];
    case "fixtures": return v.sections.map(x => ({ heading: x.title, lines: [...x.matches.map(m => matchText(m, say)), ...(x.resting.length ? [`Resting: ${x.resting.map(say).join(", ")}`] : [])] }));
    case "draw": return [{ lines: [`Seed ${v.seed} is ${who(v.team, say)}`, ...(v.group ? [v.group] : []), v.left ? `${v.left} still to draw` : "The draw is complete"] }];
    case "result": return [{ lines: [...[v.first, v.second].map(x => `${who(x.team, say)}${x.innings.length ? `: ${x.innings.join(" & ")}` : ""}`), say(v.headline), ...(v.pending ? ["Waiting for the opponent to confirm"] : []), ...(v.where ? [say(v.where)] : [])] }];
    case "table": return [...v.groups.map(g => ({ heading: g.title ?? "Standings", lines: g.rows.map((r, i) =>
      `${i + 1}. ${say(r.team.name)}: ${r.points} pts, played ${r.played}, won ${r.won}, lost ${r.lost}${r.tied ? `, tied ${r.tied}` : ""}${r.drawn ? `, drawn ${r.drawn}` : ""}${r.noResult ? `, no result ${r.noResult}` : ""}, ${v.rateName} ${r.rate}${r.withdrawn ? ", withdrawn" : r.level ? ", level" : ""}`) })), ...(v.note ? [{ lines: ["", say(v.note)] }] : [])];
    case "bracket": return [...v.rounds.map(r => ({ heading: r.title, lines: r.matches.map(m => (m ? matchText(m, say) : "To be decided")) })), ...(v.third ? [{ heading: "Third-place match", lines: [matchText(v.third, say)] }] : [])];
    case "winner": return [{ lines: [`Champions: ${who(v.champion, say)}`, say(v.how), ...(v.runnerUp ? [`Runner-up: ${who(v.runnerUp, say)}`] : [])] }];
    case "cabinet": return [{ lines: [say(v.team.name), v.record.map(([k, n]) => `${k} ${n}`).join(", ")] },
      { heading: "Honours", lines: v.items.length ? v.items.map(i => `${i.place === 1 ? "Champions" : "Runner-up"}: ${say(i.tournament)}, ${i.format}, ${i.date}${i.player ? `, ${say(i.player)}` : ""}`) : ["No trophies yet"] }];
    case "ranking": return [{ lines: v.rows.length ? [...v.rows.map(r => `${r.place === null ? "Sitting out" : `${r.place}.`} ${say(r.team.name)}: ${r.rating} (played ${r.played}, latest ${r.latest})`), ...(v.note ? [v.note] : [])] : ["No finished tournaments yet"] }];
    case "stats": return v.records.length || v.averages.length || v.chases.length ? [...v.records.map(x => ({ heading: x.title, lines: x.rows.map((r, i) => `${i + 1}. ${say(r.team.name)} ${r.score}, ${say(r.detail)}`) })),
      ...(v.averages.length ? [{ heading: "Average total", lines: v.averages.map(r => `${say(r.team.name)}: batting first ${r.first}, batting second ${r.second}`) }] : []), ...(v.chases.length ? [{ heading: "Chasing and defending", lines: v.chases.map(r => `${say(r.team.name)}: chasing ${r.first}, defending ${r.second}`) }] : []), { lines: ["", ...v.recordNotes, ...v.averageNotes, ...v.chaseNotes] }] : [{ lines: ["No scores yet"] }];
    case "conditions": { const c = v.conditions; return [{ lines: [`Venue: ${say(c.venue)}`, `Pitch: ${say(c.pitch)}`, `Pitch age: ${say(c.age)}`, `Cracks: ${say(c.cracks)}`, `Hardness: ${say(c.hardness)}`] }]; }
  }
}

const title = (v: View) => [v.head.title, v.head.page ? `(${v.head.page.join(" of ")})` : ""].filter(Boolean).join(" ");
const escape: Say = t => t.replace(/[\\*_`~|>#[\]()<:@-]/g, "\\$&");
/** Keeps whole lines, up to a length. */
function fit(lines: string[], max: number): string {
  let out = "";
  for (const l of lines) { if (out.length + l.length + 2 > max) return `${out}\n…`; out += (out ? "\n" : "") + l; }
  return out;
}

/** The card as plain text, for screen readers. */
export const altText = (v: View): string =>
  fit([title(v), ...(v.head.tournament ? [v.head.tournament] : []), ...describe(v, t => t).flatMap(x => [...(x.heading ? [x.heading] : []), ...x.lines])], 1020);

/** The same card in Discord's built-in style. site is the bot's own address, needed for logos. */
export function toEmbeds(v: View, site = ""): Embed[] {
  const logo = v.kind === "cabinet" || v.kind === "winner" || v.kind === "draw" ? (v.kind === "winner" ? v.champion : v.team).image ?? v.head.logo : v.head.logo;
  const lines = describe(v, escape).flatMap((x, i) => [...(x.heading ? [`${i ? "\n" : ""}**${x.heading}**`] : []), ...x.lines]);
  return [{ title: title(v).slice(0, 256), description: fit([...(v.head.tournament ? [`${escape(v.head.tournament)}\n`] : []), ...lines], 4000),
    color: v.kind === "winner" ? 0xf2c14e : 0xc6f24e, ...(logo && site ? { thumbnail: { url: `${site}/i/${logo}` } } : {}) }];
}
