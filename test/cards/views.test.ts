import { describe, expect, test } from "vitest";
import { toEmbeds } from "../../src/cards/embed.ts";
import { toHtml } from "../../src/cards/html.ts";
import { announcement, bracketView, cabinetView, conditionsView, drawView, fixturesView, pages, resultView, tableView, winnerView, type View } from "../../src/cards/views.ts";
import { starterOptions, load, entryOf, type State } from "../../src/services/store.ts";
import { submit } from "../../src/services/results.ts";
import { cabinet } from "../../src/services/cabinet.ts";
import { generate } from "../../src/core/conditions.ts";
import { db, ready, seeded, type Setup } from "../helpers.ts";
import { openMatches, win } from "../play.ts";

const text = (html: string) => html.replace(/<(style|script)>.*?<\/\1>/gs, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ");
const htmlText = (v: View) => pages(v).map(p => text(toHtml(p, "night").html)).join(" ");
const embedText = (v: View) => pages(v).map(p => JSON.stringify(toEmbeds(p))).join(" ").replace(/\\\\/g, "");
const times = (all: string, one: string) => all.split(new RegExp(`${one}(?![0-9])`)).length - 1;

async function played(setup: Setup, results = Infinity) {
  const x = await ready(setup);
  for (let i = 0; i < results; i++) {
    const s = await load(db, x.guild, x.tid), m = openMatches(s)[0];
    if (!m) break;
    await submit(db, m.id, win(m.home < m.away! ? "home" : "away", 10 + i), x.org, x.rng);
  }
  return { ...x, s: await load(db, x.guild, x.tid) };
}

describe("every card holds the same facts as a picture and as a built-in card", () => {
  const both = (v: View, ...facts: string[]) => {
    for (const all of [htmlText(v), embedText(v)]) for (const f of facts) expect(all).toContain(f);
  };
  test("announcement", async () => {
    const { s } = await played({ teams: 6, structure: "GROUPS_KO", name: "Winter Cup" }, 0);
    both(announcement(s), "Winter Cup", "T20", "Groups", "Group A", "Group B", ...s.entries.map(e => e.name), ...s.entries.map(e => e.playerName!));
  });
  test("fixtures, with seeds before the draw and scores once played", async () => {
    const before = (await played({ teams: 5, draw: false }, 0)).s;
    both(fixturesView(before), "Round 1", "Seed 1", "Seed 5", "Resting", before.matches[0]!.conditions!.venue.replace(/'/g, "'"));
    both(fixturesView((await played({ teams: 4 }, 1)).s), "110/5", "100/5", "Team 1");
  });
  test("draw", async () => {
    const { s } = await played({ teams: 4 }, 0), e = entryOf(s, 2)!;
    both(drawView(s, 2), "Seed 2", e.name, e.playerName!);
  });
  test("result", async () => {
    const { s } = await played({ teams: 4 }, 1), m = s.matches.find(q => q.result)!;
    both(resultView(s, m), entryOf(s, m.home)!.name, entryOf(s, m.away!)!.name, "110/5", "100/5", "won by 10 runs", m.conditions!.venue, m.conditions!.pitch);
    both(resultView(s, m, { outcome: "none" }, true), "No result", "Waiting for");
  });
  test("bracket and winner", async () => {
    const { s } = await played({ teams: 8, structure: "KO", settings: { thirdPlace: true } });
    both(bracketView(s)!, "Quarter-finals", "Semi-finals", "Final", "Third-place", ...s.entries.map(e => e.name));
    const w = winnerView(s)!;
    both(w, w.champion.name, w.champion.player!, w.runnerUp!.name);
  });
  test("cabinet and conditions", async () => {
    const x = await played({ teams: 2, structure: "KO", name: "Big Cup" }), w = winnerView(x.s)!;
    const v = cabinetView(await cabinet(db, x.guild, w.champion.id!));
    both(v, w.champion.name, "Big Cup", "T20");
    expect(embedText(v)).toContain(w.champion.player!);
    const c = generate(starterOptions, seeded(3), { regions: [], noSmall: false });
    both(conditionsView(c, "One-off game"), "One-off game", c.venue, c.pitch, c.age, c.hardness);
  });
});

test("sixteen teams each appear exactly once in the table", async () => {
  const { s } = await played({ teams: 16 }, 5), v = tableView(s);
  for (const e of s.entries) { expect(times(htmlText(v), e.name)).toBe(1); expect(times(embedText(v), e.name)).toBe(1); }
});
test("a table marks who goes through and who is level", async () => {
  const { s } = await played({ teams: 6, structure: "RR_PLAYOFFS" }, 0), g = tableView(s).groups[0]!;
  expect(g.through).toBe(4);
  expect(g.rows.every(r => !r.level)).toBe(true); // nothing to settle until games are in
});
test("long lists are split, with every match on exactly one page", async () => {
  const { s } = await played({ teams: 16 }, 0), all = pages(fixturesView(s)) as Extract<View, { kind: "fixtures" }>[];
  expect(all.length).toBeGreaterThan(10);
  expect(all.flatMap(p => p.sections.flatMap(x => x.matches))).toHaveLength(120);
  expect(Math.max(...all.map(p => p.sections.flatMap(x => x.matches).length))).toBeLessThanOrEqual(8);
  expect(all[1]!.head.page).toEqual([2, all.length]);
});
test("no bracket until there are knockout matches, and no winner until there is one", async () => {
  const { s } = await played({ teams: 4, structure: "RR_PLAYOFFS" }, 1);
  expect(bracketView(s)).toBeNull();
  expect(winnerView(s)).toBeNull();
});

const nasty = (s: State): State => ({ ...s, name: "<b>Cup</b>", entries: s.entries.map((e, i) => ({ ...e, name: i ? "*_`~|".repeat(8) : "<script>alert(1)</script>", playerName: "@everyone [x](http://a.b)" })) });
test("names can't add anything to the page", async () => {
  const s = nasty((await played({ teams: 4, structure: "KO" })).s);
  for (const v of [announcement(s), fixturesView(s), drawView(s, 1), resultView(s, s.matches[0]!), bracketView(s)!, winnerView(s)!]) for (const style of ["night", "broadcast"] as const) for (const p of pages(v)) {
    const { html, alt } = toHtml(p, style);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<b>Cup");
    expect(alt.length).toBeLessThanOrEqual(1024);
  }
  expect(toHtml(announcement(s), "night").html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
});
test("names can't format or link anything in a built-in card", async () => {
  const s = nasty((await played({ teams: 4 }, 0)).s), all = toEmbeds(announcement(s)).map(e => e.description).join("\n");
  expect(all).toContain("\\*\\_\\`\\~\\|");
  expect(all).toContain("\\[x\\]");
});
test("built-in cards stay inside Discord's limits", async () => {
  const league = nasty((await played({ teams: 16 }, 3)).s), ko = nasty((await played({ teams: 16, structure: "KO" })).s);
  for (const v of [announcement(league), fixturesView(league), tableView(league), bracketView(ko)!, winnerView(ko)!]) for (const p of pages(v)) {
    const embeds = toEmbeds(p, "https://example.test");
    expect(embeds.length).toBeLessThanOrEqual(10);
    expect(embeds.reduce((n, e) => n + e.title.length + e.description.length, 0)).toBeLessThanOrEqual(6000);
    for (const e of embeds) { expect(e.title.length).toBeLessThanOrEqual(256); expect(e.description.length).toBeLessThanOrEqual(4096); }
  }
});
test("logos are linked only when the bot knows its own address", async () => {
  const s0 = (await played({ teams: 4 }, 0)).s, s = { ...s0, entries: s0.entries.map(e => ({ ...e, image: 77 })) };
  expect(toHtml(tableView(s), "night", "https://bot.test").html).toContain('src="https://bot.test/i/77"');
  expect(toHtml(tableView(s), "night", "").html).not.toContain("<img");
});
