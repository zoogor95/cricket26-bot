import { $, Refused, ask, button, check, conditionsText, copy, crest, dialog, field, h, pickFile, put, select, shrink, sure, toast, when } from "./ui.js";
import { picture } from "./export.js";
import { trophy } from "./trophy.js";

/** me: who is signed in. server: the chosen one. over: its overview. t: the open tournament. */
const S = { me: null, server: null, over: null, t: null };
const api = path => ask(`/api/guilds/${S.server.id}${path}`);
const main = () => $("main");
const PAGES = [["", "Tournaments"], ["teams", "Teams"], ["rankings", "Rankings and trophies"], ["stats", "Statistics"], ["grounds", "Grounds"], ["oneoff", "One-off game"], ["discord", "Discord"]];
const STATUS = { setup: "Being set up", active: "Running", finished: "Finished", cancelled: "Cancelled" };

async function send(action, data = {}) {
  const r = await ask(`/api/guilds/${S.server.id}/do`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...data }) });
  if (r.message) toast(r.message);
  return r;
}
/** Makes a change, then shows the page as it now is. */
async function act(action, data) { const r = await send(action, data); await refresh(); return r; }
async function upload(query, longest) {
  const file = await pickFile("image/png,image/jpeg,image/webp,image/gif");
  if (!file) return;
  const r = await ask(`/api/guilds/${S.server.id}/image?${query}`, { method: "POST", body: await shrink(file, longest) });
  toast(r.message); await refresh();
}

const place = () => { const [page = "", id, tab] = location.hash.replace(/^#\/?/, "").split("/"); return { page, id: Number(id), tab: tab || "matches" }; };
let turn = 0;
/** Fetches what the current page needs and draws it. An older, slower answer never replaces a newer one. */
async function refresh() {
  const mine = ++turn, { page, id } = place();
  try {
    const [over, extra] = await Promise.all([api(""), page === "t" ? api(`/t/${id}`) : page === "rankings" ? api("/cabinets") : page === "stats" ? api(`/stats${statsQuery()}`) : page === "discord" ? api("/channels") : null]);
    if (mine !== turn) return;
    S.over = over; S.t = page === "t" ? extra : null;
    top();
    put(main(), problem(), page === "t" ? tournament(extra) : page === "teams" ? teams() : page === "rankings" ? rankings(extra) : page === "stats" ? stats(extra) : page === "grounds" ? grounds() : page === "oneoff" ? oneOff() : page === "discord" ? discord(extra) : home());
    for (const a of document.querySelectorAll("nav [aria-current]")) a.parentElement.scrollLeft = a.offsetLeft - a.parentElement.offsetLeft - 40;
  } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401) return signIn("Your sign-in has run out. Sign in again to carry on.");
    put(main(), h("div", { class: "band stack" }, h("h1", {}, e.status === 403 ? "You can't open this" : "That didn't load"), h("p", {}, e.message), h("div", { class: "row" }, button("Try again", refresh), h("a", { class: "button", href: "#/" }, "All tournaments"))));
    if (!(e instanceof Refused)) console.error(e);
  }
}
const problem = () => S.over.problem && h("div", { class: "band" }, h("div", { class: "panel next row apart" }, h("p", { class: "grow" }, "The bot couldn't post a card in one of its channels. In Discord, let it view the channel, send messages, embed links and attach files there, or choose another channel on the Discord page here. Everything entered here is saved."), button("Dismiss", () => act("problem.dismiss"))));

function top() {
  const { page } = place();
  put($("top"), h("div", { class: "bar" },
    S.me.servers.length > 1 ? select({ "aria-label": "Server", onchange: e => { choose(e.target.value); location.hash = "#/"; refresh(); } }, S.me.servers.map(s => ({ label: s.name, value: s.id })), S.server.id) : h("span", { class: "big" }, S.server.name),
    h("nav", { "aria-label": "Pages" }, PAGES.map(([p, name]) => h("a", { href: `#/${p}`, "aria-current": page === p || (page === "t" && p === "") ? "page" : null }, name))),
    button("Sign out", async () => { await fetch("/logout", { method: "POST", redirect: "manual" }); location.assign("/"); })));
}
function choose(id) { S.server = S.me.servers.find(s => s.id === id) ?? S.me.servers[0]; try { localStorage.setItem("server", S.server.id); } catch { /* only a convenience */ } }

function art() {
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
  for (const [k, v] of [["viewBox", "0 0 1200 420"], ["preserveAspectRatio", "xMidYMax slice"], ["aria-hidden", "true"], ["class", "art"]]) svg.setAttribute(k, v);
  for (const [d, fill] of [["M150 60 20 420h420zM1050 60 760 420h420z", "#16304D"], ["M0 250Q600 170 1200 250V420H0z", "#152B40"], ["M0 300Q600 225 1200 300V420H0z", "#1D4A3A"], ["M560 262h80l50 158H510z", "#8C7A52"]]) { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); p.setAttribute("fill", fill); svg.append(p); }
  return svg;
}
function ownerForm() {
  const box = h("input", { type: "password", autocomplete: "current-password", required: true }), said = h("p", { class: "err small", role: "alert" });
  return h("form", { class: "stack", onsubmit: async e => {
    e.preventDefault(); put(said);
    try { await ask("/owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode: box.value }) }); location.assign("/"); }
    catch (x) { put(said, x.message); box.select(); }
  } }, h("label", {}, "Passcode", box), said, h("div", { class: "row" }, h("button", { class: "go" }, "Sign in as owner")));
}
function signIn(note) {
  put($("top"));
  put(main(), h("div", { class: "hero full" }, art(), h("div", { class: "band stack" }, h("h1", {}, "Night Watchman"), h("p", {}, "Run your server's tournaments: draws, scores, tables and trophies."), note && h("p", { class: "gold" }, note),
    h("div", { class: "row" }, h("a", { class: "button go", href: "/login" }, "Sign in with Discord")), h("p", { class: "dim small" }, "For tournament organizers. Discord only tells the panel who you are."),
    h("details", {}, h("summary", { class: "dim small" }, "Owner"), ownerForm()))));
}

// Tournaments

function home() {
  const all = S.over.tournaments, card = t => h("a", { class: "panel", href: `#/t/${t.id}` }, h("div", { class: "stack" },
    h("div", { class: "row" }, t.image && crest({ id: 1, name: t.name, image: t.image }, "s46"), h("h3", { class: "grow" }, t.name)), h("p", { class: "dim" }, `${t.formatName}, ${t.structureName.toLowerCase()}${t.scoreless ? "" : `, ${t.teams} teams`}`),
    t.finished && h("p", { class: "dim small" }, t.finished), h("p", { class: t.status === "active" ? "hot" : "dim" }, t.champion ? `Champions: ${t.champion}` : t.status === "active" ? `${t.played} of ${t.matches} matches played` : STATUS[t.status]), t.waiting > 0 && h("p", { class: "gold" }, `${t.waiting} score${t.waiting === 1 ? "" : "s"} waiting`)));
  const list = (name, items) => items.length > 0 && h("section", { class: "stack" }, h("h2", {}, name), h("div", { class: "cards" }, items.map(card)));
  const now = all.filter(t => !t.archived && (t.status === "active" || t.status === "setup")), past = all.filter(t => !t.archived && !now.includes(t)), old = all.filter(t => t.archived);
  return h("div", { class: "band stack wide" }, h("div", { class: "row apart" }, h("h1", {}, "Tournaments"), h("div", { class: "row" }, button("New tournament", create, { class: "go" }), button("Add a past tournament", addPast), button("Import from the tournament page", bringIn))),
    now.length ? list("Now", now) : h("p", { class: "dim" }, "No tournament is running. Start a new one, or import yours from the tournament page."), list("Finished", past), old.length > 0 && h("details", {}, h("summary", {}, `Archived (${old.length})`), h("div", { class: "cards" }, old.map(card))));
}
const choicesOf = o => Object.entries(o).map(([value, label]) => ({ value, label }));
const seasonBox = value => h("input", { name: "season", inputmode: "numeric", maxlength: 2, value });
const create = () => dialog("New tournament", [field("Name", h("input", { name: "name", required: true, maxlength: 60 })),
  h("div", { class: "g2" }, field("Match format", select({ name: "format" }, choicesOf(S.over.formats), "T20")), field("How it's played", select({ name: "structure" }, choicesOf(S.over.structures), "RR")),
    field("Trophy", select({ name: "trophy" }, choicesOf(S.over.trophies), "format")), field("Season", seasonBox(""), "The number on the trophy. Leave it empty for none."),
    field("Counts as", select({ name: "ranked" }, [{ label: "Ranked", value: "true" }, { label: "Non-ranked", value: "false" }], "true"), "Only ranked tournaments count for trophies, rankings and ranked stats."))],
{ label: "Create", save: async v => { const { id } = await send("tournament.create", v); location.hash = `#/t/${id}/teams`; } });

function bringIn() {
  const text = h("textarea", { name: "text", rows: 6, required: true }), who = h("div", { class: "stack" }), chosen = {};
  text.oninput = () => {
    let d; try { d = JSON.parse(text.value); } catch { put(who); return; }
    const people = [...(d.players ?? []), ...(d.pool ?? [])].filter(p => p?.name && p?.id);
    put(who, people.length > 0 && h("p", { class: "dim small" }, "Link each player to their Discord account, so they can enter scores and be mentioned. They stay their team's owner from then on. Skip anyone already set as an owner here."),
      people.map(p => h("div", { class: "row apart" }, h("span", { class: "grow" }, p.team ? `${p.name} (${p.team})` : p.name), finder(m => { chosen[p.id] = m?.id ?? ""; }))));
  };
  dialog("Import from the tournament page", [h("p", { class: "dim" }, "On the page, press \"Copy everything for the bot\", then paste it here."), field("Copied text", text), who],
    { label: "Import", save: async v => { const { id } = await send("tournament.import", { text: v.text, members: chosen }); location.hash = `#/t/${id}/matches`; } });
}
const EXAMPLE = `Tournament: Winter Cup
Format: T20
Structure: Round robin
Started: 2023-12-01
Finished: 2023-12-20

Teams
AA | Team One | Its owner
BB | Team Two | Its owner

League
1 | AA 150/7 (20) | BB 120/10 (18.3)`;
/** Pastes or opens the text of a finished tournament. It is checked and shown first, and only then added. */
function addPast() {
  const text = h("textarea", { name: "text", rows: 10, required: true, spellcheck: "false", placeholder: EXAMPLE }), found = h("div", { class: "stack", "aria-live": "polite" });
  let checked = null;
  text.oninput = () => { checked = null; put(found); set(); };
  const { form, error } = dialog("Add a past tournament", [h("p", { class: "dim" }, "Paste its rules, teams and results, or open the text file. The bot's README shows how to write it. Nothing is posted to Discord."),
    h("div", { class: "row" }, button("Open a file", async () => { const f = await pickFile(".txt,text/plain"); if (!f) return; if (f.size > 100_000) throw new Refused("That file is too big. Use a text file under 100 KB."); text.value = await f.text(); text.oninput(); }), button("Show an example", () => { if (!text.value.trim()) { text.value = EXAMPLE; text.oninput(); } else toast("Clear the box first to see the example.", true); })),
    field("The tournament", text), found], { label: "Check it", save: async v => {
    if (checked !== v.text) {
      const { check: c } = await send("past.check", { text: v.text });
      checked = v.text; put(found, preview(c)); set(); found.scrollIntoView({ block: "start" });
      return false;
    }
    const { id } = await send("past.add", { text: v.text }); location.hash = `#/t/${id}/matches`;
  } });
  const go = form.querySelector("button.go"), set = () => { go.textContent = checked === null ? "Check it" : "Add it"; error.textContent = ""; };
}
const preview = c => [h("h3", {}, c.name), h("p", {}, [`${c.format}, ${c.structure.toLowerCase()}`, c.results > 0 && `${c.teams} teams, ${c.results} results`, c.dates].filter(Boolean).join(" · ")), h("p", {}, `Trophy: ${c.trophy}`), h("p", { class: "gold" }, `Champions: ${c.champion}`), h("p", { class: "dim" }, [c.how, c.runnerUp && `Runner-up: ${c.runnerUp}`].filter(Boolean).join(". ")),
  c.warnings.length > 0 && h("div", { class: "wait" }, c.warnings.map(w => h("p", { class: "small" }, w))), c.notes.length > 0 && h("div", {}, h("p", { class: "dim small" }, "Kept with the tournament:"), c.notes.map(n => h("p", { class: "small" }, n))),
  c.table && standings(c.table), h("p", { class: "dim small" }, "Nothing is saved yet. If this is right, press Add it.")];
/** A search box for people in the server. Calls back with whoever is picked, or null. */
function finder(picked) {
  let later, latest = 0;
  const results = h("div", { class: "row" }), input = h("input", { placeholder: "Search by name", "aria-label": "Search for a server member", autocomplete: "off" });
  input.oninput = () => {
    picked(null); clearTimeout(later);
    later = setTimeout(async () => {
      const mine = ++latest;
      try {
        const { members } = input.value.trim() ? await api(`/members?${new URLSearchParams({ q: input.value })}`) : { members: [] };
        if (mine === latest) put(results, members.length ? members.map(m => button(m.name, () => { input.value = m.name; picked(m); put(results, h("span", { class: "hot small" }, `Linked to ${m.name}`)); })) : input.value.trim() && h("span", { class: "dim small" }, "Nobody found"));
      } catch (e) { put(results, h("span", { class: "err small" }, e.message)); }
    }, 300);
  };
  return h("div", { class: "stack grow" }, input, results);
}

const TABS = [["matches", "Matches"], ["table", "Table"], ["knockouts", "Knockouts"], ["stats", "Statistics"], ["teams", "Teams and draw"], ["settings", "Settings"], ["history", "History"]];
function tournament(t) {
  const { tab } = place(), games = t.matches.filter(m => m.away && m.counts), tabs = TABS.filter(([k]) => (k !== "table" || t.structure !== "KO") && (k !== "knockouts" || t.structure !== "RR") && !(t.past?.scoreless && ["knockouts", "stats"].includes(k)));
  document.title = `${t.name}, Night Watchman`;
  const body = { matches, table, knockouts, stats: ownStats, teams: entries, settings, history }[tab] ?? matches;
  return [h("div", { class: "hero" }, t.image ? h("img", { class: "art", src: `/i/${t.image}`, alt: "" }) : art(), h("div", { class: "band stack" }, h("h1", {}, t.name),
    h("p", {}, [t.formatName, t.edition, t.structureName, t.past ? t.past.dates : STATUS[t.status], games.length > 0 && `${games.filter(m => m.result && !m.result.uncounted).length} of ${games.length} matches played`].filter(Boolean).join(" · ")),
    !t.past?.scoreless && h("div", { class: "row" }, button("Export as an image", async b => { b.textContent = "Drawing the image…"; try { await exportImage(t); } finally { b.textContent = "Export as an image"; } })))),
  h("div", { class: "band" }, h("div", { class: "stack" }, next(t)), t.past?.notes.length > 0 && h("details", { class: "panel notes" }, h("summary", {}, `Notes on this tournament (${t.past.notes.length})`), t.past.notes.map(n => h("p", {}, n))), h("nav", { class: "tabs", "aria-label": "Tournament" }, tabs.map(([k, name]) => h("a", { href: `#/t/${t.id}/${k}`, "aria-current": k === tab ? "page" : null }, name))), body(t))];
}
async function exportImage(t) {
  const blob = await picture(t), url = URL.createObjectURL(blob), name = `${t.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.png`;
  dialog("Your image", [h("img", { class: "shot", src: url, alt: `Picture of the whole ${t.name}` }), h("p", { class: "dim small" }, "On a phone, press and hold the picture to save or share it."), h("div", { class: "row" }, h("a", { class: "button go", href: url, download: name }, "Download"))]);
}

/** What needs doing now, above the tabs. */
function next(t) {
  const out = [], box = (...kids) => out.push(h("div", { class: "panel next stack" }, kids)), on = { tournament: t.id }, empty = t.seeds.filter(s => s.id === null).length;
  if (t.winner) out.push(h("div", { class: "panel won row" }, crest(t.winner.champion, "s64"), h("div", { class: "grow" }, h("p", { class: "big" }, `Champions: ${t.winner.champion.name}`), h("p", {}, [t.winner.champion.player, t.winner.how].filter(Boolean).join(" · ")))));
  if (t.status === "cancelled" || t.winner) return [...out, h("div")];
  for (const m of t.matches.filter(m => m.decide)) box(h("p", {}, `${m.home.name} v ${m.away.name} has no winner. Who goes through?`), h("div", { class: "row" }, ["home", "away"].map(s => button(m[s].name, () => act("result.decide", { match: m.id, winner: s })))));
  if (t.level.length) box(h("p", {}, `Level after every tie-break: ${t.level.map(x => x.name).join(", ")}.`), h("div", { class: "row" }, button("Put them in order", () => order(t), { class: "go" })));
  if (!t.seeds.length) {
    const size = t.teamCount ?? t.entries.length;
    box(h("p", {}, size < 2 ? "Add the teams first." : `${size} teams so far. When everyone is in, make the fixtures. They start as Seed 1, Seed 2 and so on.`), h("div", { class: "row" }, button("Add teams", () => addTeams(t), { class: size < 2 ? "go" : "" }), size >= 2 && button("Make the fixtures", () => makeFixtures(t), { class: "go" })));
  } else if (empty) {
    const seed = t.seeds.find(s => s.id === null).seed;
    box(h("p", {}, `${empty} of ${t.seeds.length} seeds still to draw.`), h("div", { class: "row" }, t.random ? button(`Draw Seed ${seed}`, async () => { const r = await act("draw.next", on); reveal(r); }, { class: "go" }) : button(`Fill Seed ${seed}`, () => fill(t, seed), { class: "go" })));
  }
  return [...out, h("div")];
}
function reveal(r) {
  const e = S.t?.entries.find(x => x.seed === r.seed);
  if (e) dialog("The draw", h("div", { class: "reveal" }, h("p", { class: "dim big" }, `Seed ${r.seed}`), crest({ ...e, id: e.team }, "s96"), h("p", { class: "big hot", role: "status" }, e.name), e.player && h("p", {}, e.player), h("p", { class: "dim" }, r.left ? `${r.left} still to draw` : "The draw is complete")));
}
const fill = (t, seed) => dialog(`Seed ${seed}`, field("Team", select({ name: "team" }, t.entries.filter(e => e.seed === null).map(e => ({ label: e.name, value: e.team })))), { save: async v => { await act("draw.fill", { tournament: t.id, seed, team: Number(v.team) }); } });
async function makeFixtures(t) {
  const { message } = await ask(`/api/guilds/${S.server.id}/do`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "fixtures.preview", tournament: t.id }) });
  dialog("Make the fixtures", h("p", {}, message), { label: "Make them", save: () => act("fixtures.generate", { tournament: t.id }) });
}
function order(t) {
  const list = [...t.level], box = h("div", { class: "list" });
  const draw = () => put(box, list.map((x, i) => h("div", { class: "row" }, h("span", { class: "big" }, i + 1), h("span", { class: "grow" }, x.name), i > 0 && button("Move up", () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); }, { "aria-label": `Move ${x.name} up` }))));
  draw();
  dialog("Best team first", box, { save: () => act("table.settle", { tournament: t.id, teams: list.map(x => x.id) }) });
}

const filters = { show: "all", team: "" };
function matches(t) {
  const games = t.matches.filter(m => m.away && m.listed);
  if (t.past?.scoreless) return h("p", { class: "dim" }, "Only the champion is known. If you find the results, use Add a past tournament with the same name, and they replace this.");
  if (!games.length) return h("p", { class: "dim" }, "There are no fixtures yet.");
  const list = h("div", { class: "cards" });
  const draw = () => {
    const shown = games.filter(m => (filters.show === "all" || (filters.show === "played") === !!m.result) && (!filters.team || [m.home, m.away].some(x => String(x.seed) === filters.team))), parts = new Map();
    for (const m of shown) { const name = m.section; parts.set(name, [...(parts.get(name) ?? []), m]); }
    put(list, shown.length ? [...parts].map(([name, all]) => h("section", { class: all.length > 1 ? "stack full" : "stack" }, h("div", {}, h("h3", {}, name), t.resting.filter(r => r.title === name).map(r => h("p", { class: "dim small" }, `Resting: ${r.teams.join(", ")}`))), h("div", { class: "cards" }, all.map(m => match(t, m))))) : h("p", { class: "dim" }, "No matches fit that filter."));
  };
  if (!t.seeds.some(s => String(s.seed) === filters.team)) filters.team = "";
  draw();
  return h("div", { class: "stack wide" }, h("div", { class: "row" }, select({ "aria-label": "Which matches", onchange: e => { filters.show = e.target.value; draw(); } }, [{ label: "All matches", value: "all" }, { label: "To play", value: "open" }, { label: "Played", value: "played" }], filters.show),
    select({ "aria-label": "Team", onchange: e => { filters.team = e.target.value; draw(); } }, [{ label: "Every team", value: "" }, ...t.seeds.map(s => ({ label: s.name, value: s.seed }))], filters.team)), list);
}
const side = (m, s) => { const q = m[s]; return h("div", { class: "t" }, crest(q), h("b", { class: m.winner === s ? "won" : "" }, q.name, q.player && h("span", { class: "dim" }, q.player)), m.result?.[s] && h("span", { class: `sc${m.winner === s ? " won" : ""}` }, m.result[s])); };
function match(t, m, brief = false) {
  const drawn = m.home.id !== null && m.away.id !== null, over = t.status === "cancelled";
  return h("article", { class: `m${m.result ? " fin" : ""}`, "aria-label": `${m.home.name} v ${m.away.name}` }, (m.label !== m.section || brief) && h("p", { class: "dim small" }, m.label), side(m, "home"), side(m, "away"), m.result && h("p", { class: "hot" }, m.result.text),
    !brief && m.conditions && h("p", { class: "dim small" }, `${m.conditions.venue} · ${conditionsText(m.conditions)}`),
    m.pending && h("div", { class: "wait" }, h("p", { class: "small" }, `${m.pending.status === "disputed" ? "Disputed" : "Waiting to be confirmed"}, entered by ${m.pending.by}: ${m.pending.text}`), h("div", { class: "row" },
      m.pending.own ? h("p", { class: "dim small" }, "You entered this one, so your opponent or another organizer has to confirm it.") : button("Accept", () => act("result.accept", { submission: m.pending.id }), { class: "go" }), button("Throw out", () => act("result.reject", { submission: m.pending.id })))),
    !brief && !over && m.counts && h("div", { class: "row" }, button(m.result ? "Edit score" : "Enter score", () => score(t, m), { class: m.result ? "" : "go", disabled: !drawn, title: drawn ? null : "Draw both teams first" }),
      !m.result && button("Conditions", () => conditions(t, m), { disabled: t.locked, title: t.locked ? "Conditions are locked in Settings" : null }), button("Copy", () => copy(matchText(t, m)))));
}
const matchText = (t, m) => [`**${t.name}: ${m.label}** (${t.formatName})`, ...["home", "away"].map(s => `${m[s].name}${m[s].player ? ` (${m[s].player})` : ""}${m.result?.[s] ? `: ${m.result[s]}` : ""}`),
  ...(m.conditions ? [`Venue: ${m.conditions.venue}`, `Pitch type: ${m.conditions.pitch}`, `Pitch age: ${m.conditions.age}`, `Cracks: ${m.conditions.cracks}`, `Hardness: ${m.conditions.hardness}`] : []), `Result: ${m.result?.text ?? "not played yet"}`].join("\n");

function score(t, m) {
  const r = m.result, test = t.format === "TEST", knockout = m.knockout, who = [{ label: m.home.name, value: "home" }, { label: m.away.name, value: "away" }], choose = { label: "Choose", value: "" };
  const names = { a: h("span"), b: h("span") }, first = select({ name: "first", required: true }, [choose, ...who], r?.first ?? ""), kind = select({ name: "kind" }, [{ label: "Played in full", value: "played" }, ...(test ? [] : [{ label: "Unusual score, kept as told", value: "told" }]), { label: "Shortened match (left out of run rate)", value: "shortened" }, { label: "Walkover", value: "walkover" }, { label: "No result", value: "none" }, ...(knockout ? [] : [{ label: "Never played, no points for anyone", value: "unplayed" }, { label: "Never finished, no points for anyone", value: "unfinished" }])], r?.kind ?? "played");
  const second = r?.first === "home" ? "away" : "home", example = test ? "Both innings, like 412, 240/6d" : "Like 180/5 (20) or 150 all out (18.3)";
  const s1 = h("input", { name: "s1", autocomplete: "off", value: r?.first ? r[r.first] ?? "" : "" }), s2 = h("input", { name: "s2", autocomplete: "off", value: r?.first ? r[second] ?? "" : "" });
  const played = h("div", { class: "stack" }, field("Batted first", first), field(names.a, s1, example), field(names.b, s2));
  const winner = field("Winner", select({ name: "winner" }, [choose, ...who], r?.kind === "shortened" || r?.kind === "walkover" ? m.winner : ""));
  const by = field("Won by, if you know it", h("input", { name: "by", autocomplete: "off", value: r?.by ?? "" }), "Like 23 runs or 4 wickets");
  const superOver = field("Super Over winner", select({ name: "super" }, [{ label: "Not needed", value: "" }, ...who], r?.superOver), "Only if the scores were level");
  const outcome = field("Result", select({ name: "outcome" }, [choose, { label: `${m.home.name} won`, value: "home" }, { label: `${m.away.name} won`, value: "away" }, { label: "Draw", value: "draw" }, { label: "Tie", value: "tie" }], r?.outcome === "none" ? "" : r?.outcome));
  const through = field("Who goes through", select({ name: "through" }, [{ label: "Decide later", value: "" }, ...who], r?.through));
  const show = () => {
    const k = kind.value, scored = k === "played" || k === "told" || k === "shortened";
    played.hidden = !scored; first.required = scored; winner.hidden = k !== "shortened" && k !== "walkover"; by.hidden = k !== "shortened"; superOver.hidden = !((k === "played" || k === "told") && m.superOver); outcome.hidden = !(k === "played" && test); through.hidden = !(k === "none" && knockout);
    names.a.textContent = first.value ? `${m[first.value].name}, batted first` : "Batted first"; names.b.textContent = first.value ? `${m[first.value === "home" ? "away" : "home"].name}, batted second` : "Batted second";
  };
  kind.onchange = first.onchange = show; show();
  dialog(`${m.home.name} v ${m.away.name}`, [h("p", { class: "dim" }, m.label), field("Result type", kind), played, winner, by, superOver, outcome, through, m.mine && check("I'm playing in this match. Count it without asking my opponent", { name: "override" })], {
    label: "Save score", save: v => act("result", { match: m.id, ...v, override: !!v.override }),
    extra: close => r && button("Remove result", async () => { await act("result.void", { match: m.id }); close(); }, { class: "bad" }) });
}
function conditions(t, m) {
  const o = S.over.options, c = m.conditions ?? {}, list = (name, label, values) => field(label, select({ name }, [...(c[name] && values.includes(c[name]) ? [] : [{ label: c[name] ?? "Choose", value: c[name] ?? "" }]), ...values.map(v => ({ label: v, value: v }))], c[name]));
  dialog(`${m.home.name} v ${m.away.name}`, [list("venue", "Ground", o.venues.map(v => v.n)), h("div", { class: "g2" }, list("pitch", "Pitch type", o.pitches), list("age", "Pitch age", o.ages), list("cracks", "Cracks", o.cracks), list("hardness", "Hardness", o.hardness))],
    { save: v => act("conditions.set", { match: m.id, ...v }), extra: close => button("Draw again", async () => { await act("conditions.redraw", { match: m.id }); close(); }) });
}

/** Every table of a tournament, side by side where there is room. */
function standings(v) {
  const test = v.rateName === "Ratio", cols = [["P", "Played", "played"], ["W", "Won", "won"], ["L", "Lost", "lost"], test ? ["D", "Drawn", "drawn"] : ["T", "Tied", "tied"], ["NR", "No result", "noResult"], ["Pts", "Points", "points"], [v.rateName, test ? "Runs per wicket ratio" : "Net run rate", "rate"]];
  return h("div", { class: "stack" }, h("div", { class: "two" }, v.groups.map(g => h("section", { class: "panel" }, g.title && h("h3", {}, g.title), h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "#"), h("th", {}, "Team"), cols.map(([s, name]) => h("th", {}, h("abbr", { title: name }, s))))),
    h("tbody", {}, g.rows.map((r, i) => h("tr", { class: [i < g.through && "q", i === g.through && i > 0 && "cut", r.withdrawn && "out"].filter(Boolean).join(" ") }, h("td", {}, i + 1), h("td", {}, h("div", { class: "row" }, crest(r.team), h("span", {}, r.team.name, r.level && h("span", { class: "gold small" }, " level"), r.withdrawn && h("span", { class: "dim small" }, " withdrew")))), cols.map(([, , k]) => h("td", {}, r[k])))))))))), v.note && h("p", { class: "dim small" }, v.note));
}
function table(t) {
  if (!t.table) return h("p", { class: "dim" }, "The table appears once the fixtures are made.");
  const { groups } = t.table, [{ through } = {}] = groups, top = t.past ? "" : t.structure === "TWO_RR" ? groups.map(g => `${g.title}: the top ${g.through} go through${g.title === "First stage" && t.secondQualifier ? `, and ${g.through + 1}th plays ${g.through + 2}th for the last place` : ""}. `).join("") : through ? `The top ${through}${groups.length > 1 ? " in each group" : ""} go through. ` : "";
  return h("div", { class: "stack" }, standings(t.table), h("p", { class: "dim small" }, `${top}Level teams are split by ${t.format === "TEST" ? "wins, then runs per wicket" : "net run rate, then wins"}, then head-to-head.`));
}
function knockouts(t) {
  if (!t.bracket) return h("p", { class: "dim" }, "The knockouts appear when the matches before them are finished.");
  const rounds = new Map();
  for (const m of t.matches.filter(m => m.stage === "knockout")) rounds.set(m.round, [...(rounds.get(m.round) ?? []), m]);
  const third = t.matches.find(m => m.stage === "third"), bye = m => h("article", { class: "m" }, h("div", { class: "t" }, crest(m.home), h("b", {}, m.home.name)), h("p", { class: "dim small" }, "Straight to the next round"));
  return h("div", { class: "stack wide" }, h("div", { class: "bracket", tabindex: "0", "aria-label": "Knockout bracket" }, t.bracket.rounds.map((r, i) => h("div", {}, h("h3", {}, r.title), h("div", { class: "slots" }, r.matches.map((x, slot) => { const m = rounds.get(i + 1)?.find(q => q.slot === slot); return !m ? h("article", { class: "m" }, h("p", { class: "dim" }, "To be decided")) : m.away ? match(t, m, true) : bye(m); }))))),
    third && h("section", { class: "stack" }, h("h3", {}, "Third-place match"), h("div", { class: "cards" }, match(t, third, true))), h("p", { class: "dim small" }, "Enter scores on the Matches tab."));
}

function entries(t) {
  const on = { tournament: t.id }, row = e => h("div", { class: "row" }, crest({ ...e, id: e.team }, "s46"), h("div", { class: "grow" }, h("p", {}, h("b", {}, e.name), e.withdrawn && h("span", { class: "dim" }, t.past ? " matches not counted" : " withdrew")), h("p", { class: "dim small" }, [e.player ?? "No owner yet", t.past ? null : e.seed ? `Seed ${e.seed}` : t.seeds.length > 0 && "Not drawn"].filter(Boolean).join(" · "))),
    button(e.player ? "Change owner" : "Set owner", () => owner(e.team, e.name, e.player)), e.seed === null ? button("Take out", () => act("team.remove", { ...on, team: e.team })) : t.status === "active" && !e.withdrawn && button("Withdraw", () => sure(`Withdraw ${e.name}?`, "This can't be undone. If the team has played fewer than half its matches, its results stop counting. Otherwise its other opponents get walkovers.", "Withdraw", () => act("team.withdraw", { ...on, team: e.team })), { class: "bad" }));
  return h("div", { class: "two" }, h("section", { class: "stack" }, h("div", { class: "row apart" }, h("h2", {}, `Teams (${t.entries.length})`), t.status !== "cancelled" && !t.past && button("Add teams", () => addTeams(t))), h("div", { class: "panel list" }, t.entries.length ? t.entries.map(row) : h("p", { class: "dim" }, "No teams yet."))),
    t.seeds.length > 0 && !t.past && h("section", { class: "stack" }, h("div", { class: "row apart" }, h("h2", {}, "The draw"), !t.started && t.seeds.some(s => s.id !== null) && button("Reset the draw", () => sure("Empty every seed?", "Every team goes back into the draw.", "Reset the draw", () => act("draw.reset", on)))),
      h("div", { class: "panel list" }, t.seeds.map(s => h("div", { class: "row" }, h("span", { class: "dim" }, `Seed ${s.seed}`), s.group !== null && h("span", { class: "dim small" }, `Group ${"ABCDE"[s.group]}`), s.id === null ? h("span", { class: "dim grow" }, "Not drawn yet") : h("span", { class: "row grow" }, crest(s), h("b", {}, s.name)))))));
}
function addTeams(t) {
  const here = new Set(t.entries.map(e => e.team)), known = S.over.teams.filter(x => !here.has(x.id));
  dialog("Add teams", [known.length > 0 && h("fieldset", {}, h("legend", {}, "Teams in this server"), h("div", { class: "chips" }, known.map(x => check(h("span", { class: "row" }, crest(x), h("span", {}, x.name, x.owner && h("span", { class: "dim small" }, ` ${x.owner}`))), { name: "known", value: x.name })))), field("New teams", h("input", { name: "names" }), "Separate names with commas")],
    { label: "Add", save: async (v, form) => { const names = [...new FormData(form).getAll("known"), v.names].filter(Boolean).join(","); if (!names) throw new Refused("Tick a team or type a name."); await act("team.add", { tournament: t.id, names }); } });
}
function owner(team, name, now) {
  let who = null;
  dialog(`Who owns ${name}?`, [h("p", { class: "dim" }, "Search for someone in your Discord server, then press their name. They keep the team in every tournament."), finder(m => { who = m; })], { save: async () => { if (!who) throw new Refused("Search for a name and press it first."); await act("team.owner", { team, player: who.id }); },
    extra: close => now && button("Clear the owner", async () => { await act("team.owner", { team }); close(); }) });
}

function settings(t) {
  const on = { tournament: t.id }, save = (key, values) => act("settings", { ...on, key, values });
  const one = s => {
    if (s.key === "points") return h("div", { class: "setting" }, h("div", {}, h("p", {}, s.label), h("p", { class: "dim small" }, s.current)), button("Change points", () => dialog("Points", h("div", { class: "g2" }, [["win", "Win"], ["tie", "Tie"], ["draw", "Draw (Tests)"], ["noResult", "No result"], ["loss", "Loss"]].map(([k, n]) => field(n, h("input", { name: k, inputmode: "numeric", maxlength: 3, required: true, value: String(t.points[k]) })))), { save: v => act("settings", { ...on, key: "points", ...v }) })));
    if (s.key === "season") return h("div", { class: "setting" }, h("div", {}, h("p", {}, s.label), h("p", { class: "dim small" }, s.current)), button("Change season", () => dialog("Season", field("Season", seasonBox(s.current === "Not set" ? "" : s.current), "The number on the trophy. Leave it empty for none."), { save: v => act("settings", { ...on, key: "season", season: v.season }) })));
    if (s.many) return h("div", { class: "setting" }, h("div", {}, h("p", {}, s.label), h("p", { class: "dim small" }, s.current)), button("Choose regions", () => dialog(s.label, [h("p", { class: "dim" }, "With none ticked, every region is used."), h("div", { class: "chips" }, s.choices.filter(c => c.value !== "*").map(c => check(c.label, { name: "r", value: c.value, checked: s.values.includes(c.value) })))], { save: (_, form) => { const all = new FormData(form).getAll("r"); return save(s.key, all.length ? all : ["*"]); } })));
    const known = s.choices.some(c => c.value === s.values[0]);
    return h("label", { class: "setting" }, h("span", {}, s.label), select({ onchange: async e => {
      if (s.shapes && t.matches.length && !t.started) {
        const values = [e.target.value];
        e.target.value = s.values[0];
        return sure("Remake the fixtures?", "This setting shapes the fixtures. Changing it makes new ones with new venues, and empties the draw.", "Remake them", () => act("settings", { ...on, key: s.key, values, remake: true }));
      }
      e.target.disabled = true; try { await save(s.key, [e.target.value]); } catch (x) { toast(x.message, true); await refresh(); } } }, known ? s.choices : [{ label: s.current, value: s.values[0] }, ...s.choices], s.values[0]));
  };
  const open = t.matches.some(m => m.away && !m.result), over = t.status === "cancelled";
  return h("div", { class: "two" }, h("section", { class: "stack" }, h("h2", {}, "Rules"), h("div", { class: "panel list" }, t.settings.map(one)), h("p", { class: "dim small" }, "Changing a setting that shapes the fixtures remakes them. Those settings and the points lock at the first score.")),
    h("section", { class: "stack" }, h("h2", {}, "Venues and conditions"), h("div", { class: "panel stack" }, h("p", { class: "dim" }, t.locked ? "Locked. Every match keeps its ground and conditions until you unlock them." : "Draw new grounds and conditions for every match not played yet, or lock them all."),
      h("div", { class: "row" }, button("Redraw every unplayed match", () => sure("Redraw them all?", "Every match not played yet gets a new ground and conditions.", "Redraw", () => act("conditions.redrawAll", on)), { disabled: t.locked || !open || over }), button(t.locked ? "Unlock" : "Lock them all", () => act("lock", { ...on, on: !t.locked }), { disabled: over }))),
    h("h2", {}, "Banner"), h("div", { class: "panel stack" }, h("p", { class: "dim" }, "Shown here, and on the announcement and winner cards. A wide picture works best."), h("div", { class: "row" }, button(t.image ? "Change banner" : "Add banner", () => upload(`tournament=${t.id}`, 1600)), t.image && button("Remove", () => act("image.remove", { of: "tournament", ...on })))),
    h("h2", {}, "Tournament"), h("div", { class: "panel row" }, t.seeds.length > 0 && !t.started && !over && button("Remake the fixtures", () => makeFixtures(t)), button("Copy to a new tournament", () => dialog("Copy the settings", field("New tournament's name", h("input", { name: "name", required: true, maxlength: 60 })), { label: "Create", save: async v => { const { id } = await send("tournament.copy", { ...on, name: v.name }); location.hash = `#/t/${id}/teams`; } })),
      (t.status === "finished" || over) && !t.archived && button("Archive", () => act("tournament.archive", on)), (t.status === "setup" || t.status === "active") && button("Cancel tournament", () => sure(`Cancel ${t.name}?`, "It can't be restarted, and it awards nothing.", "Cancel the tournament", () => act("tournament.cancel", on)), { class: "bad" }))));
}
function history(t) {
  const list = h("div", { class: "panel list" }), more = button("Show older", () => load(), {});
  let before = "";
  const load = async () => {
    const { rows, more: left } = await api(`/history?tournament=${t.id}${before && `&before=${before}`}`);
    if (!rows.length && !before) list.append(h("p", { class: "dim" }, "Nothing has changed yet."));
    list.append(...rows.map(r => h("div", {}, h("p", {}, h("b", {}, r.what[0].toUpperCase() + r.what.slice(1)), h("span", { class: "dim" }, ` by ${r.by}, ${when(r.at)}`)), r.label && h("p", { class: "small" }, r.label), (r.before || r.after) && h("p", { class: "dim small" }, [r.before, r.after].filter(Boolean).join(" → ")))));
    before = rows.at(-1)?.id ?? before; more.hidden = !left;
  };
  load().catch(e => toast(e.message, true));
  return h("div", { class: "stack" }, list, more);
}

// The rest of the server

function teams() {
  const all = S.over.teams;
  return h("div", { class: "band stack wide" }, h("h1", {}, "Teams"), all.length ? h("div", { class: "cards" }, all.map(x => h("article", { class: "panel stack" }, h("div", { class: "row" }, crest(x, "s64"), h("div", { class: "grow" }, h("h3", {}, x.name), h("p", { class: "dim small" }, x.owner ?? "No owner yet"))), h("div", { class: "row" }, button(x.owner ? "Change owner" : "Set owner", () => owner(x.id, x.name, x.owner)),
    button(x.image ? "Change logo" : "Add logo", () => upload(`team=${x.id}`, 512)), x.image && button("Remove logo", () => act("image.remove", { of: "team", team: x.id })),
    button("Rename", () => dialog(`Rename ${x.name}`, field("New name", h("input", { name: "name", required: true, maxlength: 40, value: x.name })), { save: v => act("team.rename", { team: x.id, name: v.name }) })),
    all.length > 1 && button("Merge", () => dialog(`Merge ${x.name}`, [h("p", {}, "Use this when one team was entered under two names. Its matches and trophies move to the other team. This can't be undone."), field("Merge it into", select({ name: "into" }, all.filter(y => y !== x).map(y => ({ label: y.name, value: y.id }))))], { label: "Merge", danger: true, save: v => act("team.merge", { team: x.id, into: Number(v.into) }) })))))) : h("p", { class: "dim" }, "Teams appear here when you add them to a tournament."));
}
/** What the statistics page shows: nothing for everything, or a format or tournament. */
let chosen = "", overall = false;
const scope = () => (S.over && chosen.startsWith("tournament=") && !S.over.tournaments.some(t => chosen === `tournament=${t.id}`) ? "" : chosen);
const statsQuery = () => { const all = [scope(), overall && !chosen.startsWith("tournament=") && "games=overall"].filter(Boolean).join("&"); return all && `?${all}`; };
function stats(v) {
  const some = S.over.tournaments.filter(t => t.played > 0 && t.status !== "cancelled"), formats = Object.entries(S.over.formats).filter(([k]) => some.some(t => t.format === k));
  return h("div", { class: "band stack wide" }, h("div", { class: "row apart" }, h("h1", {}, "Statistics"), h("div", { class: "row" }, !chosen.startsWith("tournament=") && select({ "aria-label": "Ranked or overall", onchange: e => { overall = e.target.value === "overall"; refresh(); } },
    [{ label: "Ranked only", value: "ranked" }, { label: "Overall, with series and friendlies", value: "overall" }], overall ? "overall" : "ranked"), some.length > 0 && select({ "aria-label": "Which matches", onchange: e => { chosen = e.target.value; refresh(); } },
    [{ label: "Every match", value: "" }, ...formats.map(([k, name]) => ({ label: `${name} matches`, value: `format=${k}` })), ...some.map(t => ({ label: t.name, value: `tournament=${t.id}` }))], chosen))), numbers(v), v.stumps?.length > 0 && inStumps(v.stumps));
}
/** The owner says which tournaments in Stumps are ones here. The rest are non-ranked. */
const inStumps = all => h("section", { class: "stack" }, h("h2", {}, "Tournaments in Stumps"), h("div", { class: "panel stack" },
  h("p", { class: "dim" }, "Anything that isn't one of your tournaments here is non-ranked. It counts in overall stats only."),
  all.map(x => h("label", { class: "setting" }, h("span", {}, `${x.name} (${x.games} finished)`), x.fixed ? h("span", { class: "dim" }, "Same name as yours here") : select({ onchange: async e => { e.target.disabled = true; await act("stumps.link", { name: x.name, ranked: !!e.target.value, tournament: Number(e.target.value) }).catch(async err => { toast(err.message, true); await refresh(); }); } },
    [{ label: "Non-ranked", value: "" }, ...S.over.tournaments.filter(t => t.status !== "cancelled").map(t => ({ label: `Same as ${t.name}`, value: String(t.id) }))], x.tournament === null ? "" : String(x.tournament))))));
const notes = all => all.map(n => h("p", { class: "dim small" }, n));
const numbers = v => !v.records.length ? h("p", { class: "dim" }, "Statistics appear once a score is entered.") : h("div", { class: "stack wide" },
  h("div", { class: "stack" }, h("div", { class: "two" }, v.records.map(x => h("section", { class: "stack" }, h("h2", {}, x.title), h("div", { class: "panel list" }, x.rows.length ? x.rows.map(r => h("div", { class: "row score" }, crest(r.team, "s46"), h("div", {}, h("p", {}, h("b", {}, r.team.name)), h("p", { class: "dim small" }, r.detail)), h("b", { class: "hot" }, r.score))) : h("p", { class: "dim" }, "None yet."))))), notes(v.recordNotes)),
  [["Average total", ["Team", "Batting first", "Batting second"], v.averages, v.averageNotes], ["Chasing and defending", ["Team", "Chasing", "Defending"], v.chases, v.chaseNotes]].map(([title, columns, rows, small]) => rows.length > 0 && h("section", { class: "stack" }, h("h2", {}, title), h("div", { class: "panel scroll" }, h("table", { class: "plain" }, h("thead", {}, h("tr", {}, columns.map(x => h("th", {}, x)))), h("tbody", {}, rows.map(r => h("tr", {}, h("td", {}, h("div", { class: "row" }, crest(r.team), h("span", {}, r.team.name))), h("td", {}, r.first), h("td", {}, r.second)))))), notes(small))));
function ownStats(t) {
  const box = h("div", {}, h("p", { class: "dim" }, "Adding up the scores…"));
  api(`/stats?tournament=${t.id}`).then(v => put(box, numbers(v))).catch(e => put(box, h("p", { class: "err" }, e.message)));
  return box;
}
/** Builds a trophy from its drawing, which is text the page's own code made. */
const drawing = t => document.importNode(new DOMParser().parseFromString(trophy(t), "image/svg+xml").documentElement, true);
/** A team's trophies for one place, three to a shelf. */
function shelves(list, place) {
  const rows = []; for (let i = 0; i < list.length; i += 3) rows.push(list.slice(i, i + 3));
  return rows.length > 0 && h("section", { class: "stack" }, h("h4", { class: place === 1 ? "gold" : "dim" }, place === 1 ? "Champions" : "Runner-up"), rows.map(r => h("div", { class: `shelf n${r.length}` },
    r.map(x => h("div", { class: "stand" }, drawing({ kind: x.kind, season: x.season, place, width: place === 1 ? 104 : 72 }))),
    r.map(x => h("div", { class: "cap" }, h("p", {}, x.tournament), h("p", { class: "dim small" }, x.when ?? new Date(x.at).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })), x.player && h("p", { class: "dim small" }, x.player))))));
}
let shownRanking = 0;
function rankings({ cabinets, rankings: lists }) {
  const board = h("div", { class: "stack" });
  const draw = () => {
    if (!lists[shownRanking]) shownRanking = 0;
    const v = lists[shownRanking];
    put(board, h("div", { class: "row apart" }, h("h2", {}, v.title), lists.length > 1 && select({ "aria-label": "Which ranking", onchange: e => { shownRanking = Number(e.target.value); draw(); } }, lists.map((x, i) => ({ label: x.title, value: i })), shownRanking)),
      v.rows.length ? h("div", { class: "panel scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["#", "Team", "Played", "Latest", "Rating"].map(x => h("th", {}, x)))), h("tbody", {}, v.rows.map(r => h("tr", { class: r.place === null ? "out" : r.place === 1 ? "q" : "" }, h("td", {}, r.place ?? "–"), h("td", {}, h("div", { class: "row" }, crest(r.team), h("span", {}, r.team.name))), h("td", {}, r.played), h("td", {}, r.latest), h("td", { class: "hot" }, r.rating)))))) : h("p", { class: "dim" }, "The ranking starts when the first tournament finishes."), v.note && h("p", { class: "dim small" }, v.note));
  };
  draw();
  return h("div", { class: "band stack wide" }, h("h1", {}, "Rankings and trophies"), board, h("h2", {}, "Trophy cabinets"), cabinets.length ? h("div", { class: "cards cabinets" }, cabinets.map(c => h("article", { class: "panel stack" }, h("div", { class: "row" }, crest(c, "s64"), h("div", { class: "grow" }, h("h3", {}, c.name), h("p", { class: "dim small" }, `Played ${c.tournaments}, won ${c.won}, lost ${c.lost}${c.tied ? `, tied ${c.tied}` : ""}${c.drawn ? `, drawn ${c.drawn}` : ""}`))),
    shelves(c.trophies, 1), shelves(c.runnerUps, 2), !c.trophies.length && !c.runnerUps.length && h("p", { class: "dim small" }, "No trophies yet")))) : h("p", { class: "dim" }, "A cabinet opens for each team once it is drawn into a tournament."));
}
function grounds() {
  const o = S.over.options, countries = [...new Set(o.venues.map(v => v.c))].sort(), list = h("div", { class: "stack" });
  const find = h("input", { type: "search", placeholder: "Find a ground or country", "aria-label": "Find a ground or country", oninput: () => draw() });
  const venue = v => h("div", { class: "row" }, h("span", { class: "grow" }, v.n, v.small && h("span", { class: "dim small" }, " smaller ground")), button(v.small ? "Mark as big" : "Mark as smaller", () => act("option.add", { kind: "venue", value: v.n, region: v.c, small: !v.small }), { "aria-label": `${v.small ? "Mark as big" : "Mark as smaller"}: ${v.n}` }), button("Remove", () => act("option.remove", { kind: "venue", value: v.n }), { "aria-label": `Remove ${v.n}` }));
  const draw = () => {
    const q = find.value.trim().toLowerCase(), hits = countries.map(c => [c, o.venues.filter(v => v.c === c && (!q || `${v.n} ${c}`.toLowerCase().includes(q)))]).filter(([, l]) => l.length);
    put(list, hits.length ? hits.map(([c, l]) => h("details", { class: "panel", open: !!q }, h("summary", {}, `${c} (${l.length})`), h("div", { class: "list" }, l.map(venue)))) : h("p", { class: "dim" }, "No ground matches that."));
  };
  draw();
  const simple = (kind, name, values) => h("section", { class: "panel stack" }, h("h3", {}, name), h("div", { class: "list" }, values.map(v => h("div", { class: "row" }, h("span", { class: "grow" }, v), button("Remove", () => act("option.remove", { kind, value: v }), { "aria-label": `Remove ${v}` })))), h("div", { class: "row" }, button(`Add to ${name.toLowerCase()}`, () => dialog(`Add to ${name.toLowerCase()}`, field("Name", h("input", { name: "value", required: true, maxlength: 60 })), { label: "Add", save: v => act("option.add", { kind, value: v.value }) }))));
  return h("div", { class: "band stack wide" }, h("div", {}, h("h1", {}, "Grounds and pitches"), h("p", { class: "dim" }, "New draws pick from these. Fixtures already made keep theirs.")), h("div", { class: "two" },
    h("section", { class: "stack" }, h("div", { class: "row apart" }, h("h2", {}, `Grounds (${o.venues.length})`), button("Add a ground", () => dialog("Add a ground", [field("Name", h("input", { name: "value", required: true, maxlength: 60 })), field("Country", h("input", { name: "region", required: true, maxlength: 40, list: "countries" })), h("datalist", { id: "countries" }, countries.map(c => h("option", { value: c }))), check("Smaller ground", { name: "small" })], { label: "Add", save: v => act("option.add", { kind: "venue", value: v.value, region: v.region, small: !!v.small }) }))), find, list),
    h("div", { class: "stack" }, h("h2", {}, "Pitches"), simple("pitch", "Pitch types", o.pitches), simple("age", "Pitch ages", o.ages), simple("cracks", "Cracks", o.cracks), simple("hardness", "Hardness", o.hardness))));
}
const game = { region: "", noSmall: false, post: false, last: null };
function oneOff() {
  const c = game.last, text = c && `Venue: ${c.venue}\nPitch type: ${c.pitch}\nPitch age: ${c.age}\nCracks: ${c.cracks}\nHardness: ${c.hardness}`;
  return h("div", { class: "band stack wide" }, h("div", {}, h("h1", {}, "One-off game"), h("p", { class: "dim" }, "Draw a ground and pitch for a game outside any tournament.")),
    c && h("div", { class: "panel stack", role: "status" }, h("p", { class: "big hot" }, c.venue), h("div", { class: "g2" }, [["Pitch type", c.pitch], ["Pitch age", c.age], ["Cracks", c.cracks], ["Hardness", c.hardness]].map(([k, v]) => h("div", {}, h("p", { class: "dim small" }, k), h("p", { class: "big" }, v)))), h("div", { class: "row" }, button("Copy", () => copy(text)))),
    h("div", { class: "row end" }, h("label", { class: "grow" }, "Region", select({ onchange: e => { game.region = e.target.value; } }, [{ label: "All regions", value: "" }, ...[...new Set(S.over.options.venues.map(v => v.c))].sort().map(x => ({ label: x, value: x }))], game.region)), check("Leave out smaller grounds", { checked: game.noSmall, onchange: e => { game.noSmall = e.target.checked; } }), check("Also post it in Discord", { checked: game.post, onchange: e => { game.post = e.target.checked; } }),
      button(c ? "Draw again" : "Draw conditions", async () => { game.last = (await send("conditions.oneOff", { region: game.region, noSmall: game.noSmall, post: game.post })).conditions; put(main(), problem(), oneOff()); }, { class: "go" })));
}
/** An announcement being written, kept while the page redraws. */
const draft = { text: "", channel: "", everyone: false };
function discord({ channels, main: first, topics }) {
  const options = now => [...(channels.some(c => c.id === now) ? [] : [{ label: "Choose a channel", value: now ?? "" }]), ...channels.map(c => ({ label: `#${c.name}${c.id === first ? " (main)" : ""}`, value: c.id }))];
  if (!channels.some(c => c.id === draft.channel)) draft.channel = first;
  const left = h("p", { class: "dim small" }), count = () => put(left, `${draft.text.length} of 2,000 characters`);
  count();
  const write = h("section", { class: "stack" }, h("h2", {}, "Post an announcement"), h("div", { class: "panel stack" },
    h("p", { class: "dim" }, "Night Watchman posts this in its own name. Discord's formatting works, like **bold**."),
    field("Message", h("textarea", { rows: 8, maxlength: 2000, value: draft.text, oninput: e => { draft.text = e.target.value; count(); } })), left,
    field("Channel", select({ onchange: e => { draft.channel = e.target.value; } }, options(draft.channel), draft.channel)),
    check("Notify @everyone", { checked: draft.everyone, onchange: e => { draft.everyone = e.target.checked; } }),
    h("p", { class: "dim small" }, "This only notifies people if the bot has the Mention Everyone permission in that channel."),
    h("div", { class: "row" }, button("Post it", async () => { await send("announce", draft); Object.assign(draft, { text: "", everyone: false }); await refresh(); }, { class: "go" }))));
  const chosen = Object.fromEntries(topics.map(t => [t.key, t.channel]));
  const where = h("section", { class: "stack" }, h("h2", {}, "Where cards go"), h("div", { class: "panel stack" },
    h("p", { class: "dim" }, "Give each kind of card its own channel. The bot says hello in a new one, to check it can post there. Calls for an organizer stay in the main channel."),
    topics.map(t => field(t.name, select({ onchange: e => { chosen[t.key] = e.target.value; } }, options(t.channel), t.channel), t.about)),
    h("div", { class: "row" }, button("Save channels", () => act("channels", chosen), { class: "go" }))));
  return h("div", { class: "band stack wide" }, h("h1", {}, "Discord"), h("div", { class: "two" }, S.over.owner && write, where));
}

async function start() {
  try { S.me = await ask("/api/me"); }
  catch (e) { return signIn(e.status === 401 ? (new URLSearchParams(location.search).get("problem") ? "Signing in didn't work. Try again." : "") : e.message); }
  if (!S.me.servers.length) {
    put($("top"));
    return put(main(), h("div", { class: "band stack" }, h("h1", {}, `Hello, ${S.me.user.name}`), h("p", {}, "You aren't an organizer in any server the bot is set up in. Ask a server manager for the organizer role. If the bot is new, someone with the Manage Server permission needs to run /setup in Discord first."), h("div", { class: "row" }, button("Try again", start), button("Sign out", async () => { await fetch("/logout", { method: "POST", redirect: "manual" }); location.assign("/"); }))));
  }
  let last = null; try { last = localStorage.getItem("server"); } catch { /* only a convenience */ }
  choose(last);
  addEventListener("hashchange", async () => { document.title = "Night Watchman"; if ($("box").open) $("box").close(); await refresh(); scrollTo(0, 0); });
  await refresh();
}
start();
