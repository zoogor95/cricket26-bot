import { FORMAT_NAMES, PLAYOFF_STYLES, TROPHY_CHOICES, structureText } from "../cards/views.ts";
import { RuleError } from "../core/model.ts";
import { FIXTURE_KEYS, gamesEach, type Settings } from "../core/settings.ts";
import type { Points } from "../core/standings.ts";
import type { State } from "../services/store.ts";
import { button, field, form, menu, row, say, type Reply } from "./interaction.ts";

type Choice = { label: string; value: string };
type Setting = { key: keyof Settings; label: string; when?: (s: State) => boolean; choices: (s: State) => Choice[]; many?: boolean };
const onOff = (on = "On", off = "Off") => () => [{ label: on, value: "true" }, { label: off, value: "false" }];
const numbers = (list: number[], unit = "") => () => list.map(n => ({ label: `${n}${unit && ` ${unit}${n === 1 ? "" : "s"}`}`, value: String(n) }));
const groups = (s: State) => s.structure === "GROUPS_KO", league = (s: State) => s.structure !== "KO", two = (s: State) => s.structure === "TWO_RR", playoffs = (s: State) => s.structure === "RR_PLAYOFFS" || two(s);
const place = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const named = (o: Record<string, string>) => () => Object.entries(o).map(([value, label]) => ({ label, value }));

const SETTINGS: Setting[] = [
  { key: "ranked", label: "Counts as", choices: onOff("Ranked", "Non-ranked") },
  { key: "trophy", label: "Trophy", choices: s => named({ ...TROPHY_CHOICES, format: FORMAT_NAMES[s.format] })() },
  { key: "season", label: "Season", choices: () => [] },
  { key: "double", label: "Teams meet", when: s => league(s) && gamesEach(s) === null, choices: onOff("Twice", "Once") },
  { key: "leagueGames", label: "Matches per team", when: s => league(s) && !groups(s), choices: () => [{ label: "Everyone plays everyone", value: "null" }, ...numbers(Array.from({ length: 23 }, (_, i) => i + 2))()] },
  { key: "playoffTeams", label: "Playoff teams", when: playoffs, choices: numbers([2, 4, 5, 8]) },
  { key: "playoffs", label: "Playoff style", when: playoffs, choices: named(PLAYOFF_STYLES) },
  { key: "secondTeams", label: "Second stage teams", when: two, choices: numbers([4, 5, 6, 7, 8]) },
  { key: "secondQualifier", label: "Last place in the second stage", when: two, choices: s => [{ label: "By the table", value: "false" }, { label: `A match between ${place(s.settings.secondTeams)} and ${place(s.settings.secondTeams + 1)}`, value: "true" }] },
  { key: "secondDouble", label: "In the second stage, teams meet", when: two, choices: onOff("Twice", "Once") },
  { key: "carry", label: "First-stage results in the second table", when: two, choices: named({ none: "Start again from zero", all: "All count", between: "Only those between teams that got through" }) },
  { key: "groupCount", label: "Number of groups", when: groups, choices: () => [{ label: "Choose for me", value: "null" }, ...numbers([2, 3, 4, 5])()] },
  { key: "qualifiers", label: "Qualifiers per group", when: groups, choices: numbers([1, 2, 3, 4]) },
  { key: "finalGames", label: "Final", when: s => s.structure !== "RR", choices: () => [{ label: "One match", value: "1" }, { label: "Best of 3", value: "3" }] },
  { key: "randomDraw", label: "Draw", choices: onOff("Random", "By hand") },
  { key: "thirdPlace", label: "Third-place match", when: s => s.structure !== "RR", choices: onOff() },
  { key: "points", label: "Points", when: league, choices: () => [] },
  { key: "leagueSuperOver", label: "Tied league matches", when: s => league(s) && s.format !== "TEST", choices: onOff("Super Over decides", "Count as ties") },
  { key: "opponentConfirms", label: "Opponent confirms scores", choices: onOff() },
  { key: "unconfirmedHours", label: "Unconfirmed after", choices: numbers([1, 2, 3, 6, 12, 24, 36, 48, 72], "hour") },
  { key: "autoConfirm", label: "Then", choices: onOff("Confirm automatically", "Tell the organizers") },
  { key: "broadcastResults", label: "Result cards", choices: onOff("Broadcast", "Night stadium") },
  { key: "conditions", label: "Venue and conditions", choices: onOff() },
  { key: "regions", label: "Ground regions", many: true, choices: s => [{ label: "All", value: "*" }, ...[...new Set(s.options.venues.map(v => v.c))].slice(0, 24).map(c => ({ label: c, value: c }))] },
  { key: "noSmall", label: "Leave out smaller grounds", choices: onOff("Yes", "No") },
  { key: "conditionsLocked", label: "Venues and conditions locked", choices: onOff("Yes", "No") },
];
const shown = (s: State) => SETTINGS.filter(x => (s.past?.champion ? ["ranked", "trophy", "season"].includes(x.key) : !x.when || x.when(s)));
const POINTS: [keyof Points, string][] = [["win", "Win"], ["tie", "Tie"], ["draw", "Draw (Tests)"], ["noResult", "No result"], ["loss", "Loss"]];

function current(s: State, x: Setting): string {
  const v = s.settings[x.key];
  if (x.key === "points") return POINTS.map(([k, n]) => `${n.replace(" (Tests)", "").toLowerCase()} ${s.settings.points[k]}`).join(", ");
  if (x.key === "season") return v === null ? "Not set" : String(v);
  if (x.key === "regions") return s.settings.regions.length ? s.settings.regions.map(say).join(", ") : "All";
  return x.choices(s).find(c => c.value === String(v))?.label ?? String(v);
}

/** Every setting that applies to a tournament, ready to show in the control panel. */
export const describeSettings = (s: State) => shown(s).map(x => ({ key: x.key, label: x.label, current: x.key === "regions" ? s.settings.regions.join(", ") || "All" : current(s, x), many: !!x.many, shapes: FIXTURE_KEYS.includes(x.key),
  values: x.key === "regions" ? s.settings.regions : [String(s.settings[x.key])], choices: x.choices(s) }));

/** The settings panel. choosing is the setting whose values are on offer; after shows what else to do. */
export function panel(s: State, choosing?: string, redraw = false): Reply {
  const list = shown(s), x = list.find(q => q.key === choosing);
  const values = x?.choices(s) ?? [];
  return { embeds: [{ title: `Settings: ${s.name}`.slice(0, 256), color: 0xc6f24e, description: [`${FORMAT_NAMES[s.format]}, ${structureText(s).toLowerCase()}`, "", ...list.map(q => `**${q.label}:** ${current(s, q)}`)].join("\n") }],
    content: redraw ? "Redraw the matches not played yet with the new filter?" : "", components: [
      row(menu(`set:${s.id}`, list.map(q => ({ label: q.label, value: q.key, default: q === x })), { placeholder: "Choose what to change" })),
      ...(x && values.length ? [row(menu(`set:${s.id}:${x.key}`, values, { placeholder: x.label, ...(x.many ? { max_values: values.length } : {}) }))] : []),
      ...(redraw ? [row(button("Redraw unplayed matches", `do:rerollall:${s.id}`, 1))] : [])] };
}

export const pointsForm = (s: State) => form(`points:${s.id}`, "Points", POINTS.map(([k, n]) => field.text(n, k, undefined, String(s.settings.points[k]), 3)));

export const seasonForm = (s: State) => form(`season:${s.id}`, "Season", [field.text("Season", "season", "The number on the trophy. Leave it empty for none", s.settings.season === null ? undefined : String(s.settings.season), 2, false)]);
/** Settings that are typed into a form instead of chosen from a list. */
export const FORMS: Partial<Record<string, (s: State) => object>> = { points: pointsForm, season: seasonForm };

export function readSeason(text: string): Partial<Settings> {
  if (text.trim() && !/^[1-9]\d?$/.test(text.trim())) throw new RuleError("The season is a whole number from 1 to 99. Leave it empty for none.");
  return { season: Number(text) || null };
}
export function readPoints(text: (n: string) => string): Partial<Settings> {
  const read = (k: string) => { const t = text(k); if (!/^\d{1,3}$/.test(t)) throw new RuleError("Points must be whole numbers from 0 to 100."); return Number(t); };
  return { points: { win: read("win"), tie: read("tie"), draw: read("draw"), noResult: read("noResult"), loss: read("loss") } };
}

/** Reads one rule written in the words of the settings panel. Null if there is no such rule about how a tournament is played. */
export function readWords(s: State, label: string, value: string): Partial<Settings> | null {
  const same = (a: string, b: string) => a.toLowerCase() === b.trim().toLowerCase(), x = shown(s).find(q => same(q.label, label));
  if (!x || (x.key !== "points" && !["leagueSuperOver", "trophy", "season"].includes(x.key) && (!FIXTURE_KEYS.includes(x.key) || x.key === "randomDraw"))) return null;
  if (x.key === "season") return readSeason(value);
  if (x.key === "points") {
    const points = { ...s.settings.points };
    for (const part of value.split(",")) {
      const m = /^(win|tie|draw|no result|loss)\s+(\d{1,3})$/i.exec(part.trim());
      if (!m) throw new RuleError("Write points like: win 2, tie 1, no result 0, loss 0.");
      points[m[1]!.toLowerCase() === "no result" ? "noResult" : m[1]!.toLowerCase() as keyof Points] = Number(m[2]);
    }
    return { points };
  }
  // The IPLxPSL edition was first called the IPL edition, and files written then still work.
  const c = x.choices(s).find(c => same(c.label, value) || (x.key === "trophy" && c.value === "IPL" && same("IPL edition", value)));
  if (!c) throw new RuleError(`"${x.label}" can be: ${x.choices(s).map(c => c.label).join("; ")}.`);
  return readChoice(s, x.key, [c.value]);
}
/** The labels readWords knows, in the order they have to be read. */
export const ruleLabels = (s: State) => shown(s).map(x => x.label);

/** Turns menu choices into a change, taking only values that were on offer. */
export function readChoice(s: State, key: string, values: string[]): Partial<Settings> {
  const x = shown(s).find(q => q.key === key), offered = new Set(x?.choices(s).map(c => c.value));
  if (!x || !values.length || values.some(v => !offered.has(v))) throw new RuleError("That setting isn't available for this tournament.");
  if (x.key === "regions") return { regions: values.includes("*") ? [] : values };
  const patch: Partial<Settings> = { [x.key]: typeof s.settings[x.key] === "string" ? values[0]! : JSON.parse(values[0]!) }, { playoffs: style, playoffTeams: teams } = patch;
  // Five teams and their playoff style only work together, so choosing one, or leaving it, changes the other too.
  if (style === "five") patch.playoffTeams = 5; else if (style && s.settings.playoffTeams === 5) patch.playoffTeams = 4;
  if (teams === 5) patch.playoffs = "five"; else if (teams && s.settings.playoffs === "five") patch.playoffs = "semis";
  if (patch.leagueGames) patch.double = false;
  return patch;
}
