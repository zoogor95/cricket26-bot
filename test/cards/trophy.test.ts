import { describe, expect, test } from "vitest";
import { TROPHIES, trophy, type TrophyKind } from "../../public/trophy.js";
import { toHtml } from "../../src/cards/html.ts";
import { cabinetView, pages, type CabinetView } from "../../src/cards/views.ts";
import type { Trophy } from "../../src/services/cabinet.ts";

const kinds = Object.keys(TROPHIES) as TrophyKind[];
const ids = (svg: string) => [...svg.matchAll(/ id="([^"]+)"/g)].map(m => m[1]!);
const plate = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);

describe("a trophy", () => {
  test("has its own design for every format and edition, with the season on the plate", () => {
    expect(kinds.sort()).toEqual(["FORTY", "IPL", "T10", "T20", "TEST", "WORLD"]);
    expect(kinds.map(kind => plate(trophy({ kind, season: 4, place: 1 })))).toEqual([["40 OVER", "SEASON 4"], ["IPLxPSL EDITION", "SEASON 4"], ["T10", "SEASON 4"], ["T20", "SEASON 4"], ["TEST", "SEASON 4"], ["WORLD CUP", "SEASON 4"]]);
    expect(new Set(kinds.map(kind => trophy({ kind, season: null, place: 1 }).replace(/<text.*|t\d+-/g, ""))).size).toBe(6);
  });
  test("without a season, names only the format or edition", () => {
    expect(plate(trophy({ kind: "T20", season: null, place: 1 }))).toEqual(["T20"]);
    expect(trophy({ kind: "IPL", season: null, place: 1 })).not.toMatch(/season/i);
    expect(plate(trophy({ kind: "IPL", season: null, place: 1 }))).toEqual(["IPLxPSL EDITION"]);
    // At the usual 15 the long name is 102 wide, on a plate of 100.
    const size = (kind: TrophyKind) => /font-size="(\d+)"/.exec(trophy({ kind, season: null, place: 1 }))![1];
    expect([size("T20"), size("IPL")]).toEqual(["15", "13"]);
  });
  test("is all silver for a runner-up", () => {
    for (const kind of kinds) {
      const colours = (place: 1 | 2) => [...trophy({ kind, season: 1, place }).matchAll(/"#([0-9a-f]{6})"/gi)].map(m => m[1]!);
      expect(colours(2).length).toBeGreaterThan(5);
      expect(colours(2).filter(c => c.slice(0, 2) !== c.slice(2, 4) || c.slice(2, 4) !== c.slice(4))).toEqual([]);
      expect(colours(1).some(c => c.slice(0, 2) !== c.slice(4))).toBe(true);
    }
  });
  test("never shares a gradient with another on the page, and defines all it uses", () => {
    const all = [...kinds, ...kinds].map(kind => trophy({ kind, season: 1, place: 1 }));
    expect(new Set(all.flatMap(ids)).size).toBe(all.flatMap(ids).length);
    for (const svg of all) expect([...new Set([...svg.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]!))].sort()).toEqual(ids(svg).sort());
  });
  test("escapes the plate, and has no style the panel's security rules would block", () => {
    const svg = trophy({ kind: "T20", season: `<b>"&'` as any, place: 1 });
    expect(svg).toContain("SEASON &lt;b&gt;&quot;&amp;&#39;");
    expect(svg).not.toMatch(/<b>|style=|<style|class=/);
    expect(svg).toContain(`font-family="'Barlow Condensed'`);
  });
});

describe("the cabinet card", () => {
  const won = (n: number, more: Partial<Trophy> = {}): Trophy => ({ tournament: `Cup ${n}`, image: null, format: "T20", kind: "T20", season: n, player: "Owner", at: Date.UTC(2023, 9, 2), when: null, ...more });
  const view = (trophies: Trophy[], runnerUps: Trophy[] = []) => cabinetView({ id: 1, name: "Strikers", image: null, trophies, runnerUps, tournaments: 9, won: 5, lost: 4, tied: 0, drawn: 0 });
  const html = (v: ReturnType<typeof pages>[number]) => toHtml(v, "night").html;
  const drawn = (s: string) => s.split("<svg").length - 1;
  test("draws champions above smaller silver runner-up trophies, each with its name and month", () => {
    const s = html(view([won(2)], [won(3, { kind: "IPL", tournament: "Big <League>" })]));
    expect(drawn(s)).toBe(2);
    expect(s.indexOf("Champions")).toBeLessThan(s.indexOf("Runner-up</h2>"));
    expect(s).toContain("Big &lt;League&gt;");
    expect(s).toContain("October 2023");
    const sizes = [...s.matchAll(/<svg[^>]* width="(\d+)"/g)].map(m => Number(m[1]));
    expect(sizes[0]).toBeGreaterThan(sizes[1]!);
  });
  test("with one trophy, or none, shows no empty shelf", () => {
    expect(html(view([won(1)]))).not.toContain("Runner-up</h2>");
    expect(html(view([], [won(1)]))).not.toContain("Champions</h2>");
    expect(html(view([]))).toContain("No trophies yet");
  });
  test("with many, spreads them over pages, each trophy once", () => {
    const all = pages(view(Array.from({ length: 9 }, (_, i) => won(i + 1)), Array.from({ length: 8 }, (_, i) => won(i + 20)))) as CabinetView[];
    expect(all.length).toBeGreaterThan(1);
    expect(all.map(p => drawn(html(p))).reduce((a, b) => a + b)).toBe(17);
    expect(all.flatMap(p => p.items.map(i => i.tournament))).toHaveLength(17);
  });
});
