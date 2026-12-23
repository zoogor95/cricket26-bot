import { RuleError, type Rng } from "./model.ts";

/** n is the ground's name, c its country. small marks grounds that don't normally host men's internationals. */
export type Venue = { n: string; c: string; small?: boolean };
export type Options = { venues: Venue[]; pitches: string[]; ages: string[]; cracks: string[]; hardness: string[] };
export type Filter = { regions: string[]; noSmall: boolean };
export type Conditions = { venue: string; pitch: string; age: string; cracks: string; hardness: string };

const FAVOURED: Record<string, string[]> = {
  India: ["Dusty", "Dry"], Pakistan: ["Dry", "Standard"], England: ["Grassy", "Grassy/Dry"], Wales: ["Grassy", "Grassy/Dry"],
  "New Zealand": ["Grassy"], Australia: ["Standard", "Grassy/Dry"], "South Africa": ["Grassy"], "West Indies": ["Dry", "Standard"],
  "Sri Lanka": ["Dusty", "Dry"], Bangladesh: ["Dusty", "Grassy/Dusty"], Oman: ["Dry", "Dusty"],
};

export const grounds = (o: Options, f: Filter): Venue[] =>
  o.venues.filter(v => (!f.regions.length || f.regions.includes(v.c)) && !(f.noSmall && v.small));

const pick = <T>(list: T[], rng: Rng): T => list[Math.floor(rng() * list.length)]!;

/** used lists the grounds already in the tournament, so none repeats until all have been used. */
export function generate(o: Options, rng: Rng, filter: Filter, used: string[] = [], venue?: string): Conditions {
  let ground: Venue;
  if (venue) ground = o.venues.find(v => v.n === venue) ?? { n: venue, c: "" };
  else {
    const list = grounds(o, filter);
    if (!list.length) throw new RuleError("No grounds match that filter. Choose another region or allow smaller grounds.");
    const times = new Map<string, number>();
    for (const u of used) times.set(u, (times.get(u) ?? 0) + 1);
    const fewest = Math.min(...list.map(v => times.get(v.n) ?? 0));
    ground = pick(list.filter(v => (times.get(v.n) ?? 0) === fewest), rng);
  }
  const favoured = FAVOURED[ground.c] ?? [];
  const pitch = pick(o.pitches.flatMap(p => (favoured.includes(p) ? [p, p, p] : [p])), rng);
  return { venue: ground.n, pitch, age: pick(o.ages, rng), cracks: pick(o.cracks, rng), hardness: pick(o.hardness, rng) };
}
