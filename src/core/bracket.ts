/** away is null when home has a bye. Neighbouring slots (0 and 1, 2 and 3...) meet in the next round. */
export type Pairing = { slot: number; home: number; away: number | null };

/** semis is an ordinary bracket. ipl and steps are for four teams: ipl gives the top two a second chance, steps has each lower team climb past the next. */
export type Playoffs = "semis" | "ipl" | "steps";
/** Who plays in a round of the ipl or steps playoffs. seeds are best first, and the results are of the rounds before. */
export function playoffRound(kind: Exclude<Playoffs, "semis">, round: number, seeds: number[], won: (round: number, slot: number) => number, lost: (round: number, slot: number) => number): Pairing[] {
  const [first, second, third, fourth] = seeds as [number, number, number, number];
  const pairs = kind === "ipl"
    ? [() => [[first, second], [third, fourth]], () => [[lost(1, 0), won(1, 1)]], () => [[won(1, 0), won(2, 0)]]]
    : [() => [[third, fourth]], () => [[second, won(1, 0)]], () => [[first, won(2, 0)]]];
  return pairs[round - 1]!().map(([home, away], slot) => ({ slot, home: home!, away: away! }));
}
export const PLAYOFF_ROUNDS = 3;
export const PLAYOFF_NAMES = { ipl: [["Qualifier 1", "Eliminator"], ["Qualifier 2"], ["Final"]], steps: [["Eliminator"], ["Semi-final"], ["Final"]] };

/** The games of a final, taking turns at home. */
export const finalPairs = (p: Pairing, count: number): Pairing[] => Array.from({ length: count }, (_, slot) => (slot % 2 ? { slot, home: p.away!, away: p.home } : { ...p, slot }));
/** How many wins take a final of this many games. */
export const winsNeeded = (games: number) => Math.ceil(games / 2);

/** seeds are best first. Teams that share a group in groupOf are kept apart where possible. */
export function firstRound(seeds: number[], groupOf?: Map<number, number>): Pairing[] {
  let order = [0];
  while (order.length < seeds.length) order = order.flatMap(s => [s, order.length * 2 - 1 - s]);
  const pairs: [number, number][] = [];
  for (let i = 0; i < order.length; i += 2) pairs.push([order[i]!, order[i + 1]!]);
  const opponent = new Map(pairs.filter(([, low]) => low < seeds.length));
  if (groupOf) separate(opponent, (a, b) => groupOf.get(seeds[a]!) === groupOf.get(seeds[b]!));
  return pairs.map(([high], slot) => {
    const low = opponent.get(high);
    return { slot, home: seeds[high]!, away: low === undefined ? null : seeds[low]! };
  });
}

/** Swaps lower seeds between pairings until as few as possible clash, changing nothing when nothing clashes. */
function separate(opponent: Map<number, number>, clash: (a: number, b: number) => boolean): void {
  const highs = [...opponent.keys()].sort((a, b) => a - b), usual = highs.map(h => opponent.get(h)!);
  const picked: number[] = [];
  const search = (i: number, allowed: number): boolean => {
    if (i === highs.length) return true;
    for (const low of [usual[i]!, ...usual.filter((_, j) => j !== i)]) {
      if (picked.includes(low)) continue;
      const cost = clash(highs[i]!, low) ? 1 : 0;
      if (cost > allowed) continue;
      picked.push(low);
      if (search(i + 1, allowed - cost)) return true;
      picked.pop();
    }
    return false;
  };
  for (let allowed = 0; !search(0, allowed); allowed++);
  highs.forEach((h, i) => opponent.set(h, picked[i]!));
}

/** winners are in slot order. */
export function nextRound(winners: number[]): Pairing[] {
  return Array.from({ length: winners.length / 2 }, (_, slot) => ({ slot, home: winners[slot * 2]!, away: winners[slot * 2 + 1]! }));
}
