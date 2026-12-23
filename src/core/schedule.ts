/** Circle method: each round is a list of [home, away]. With an odd number, whoever is missing from a round rests. */
export function roundRobin(ids: number[], double: boolean): [number, number][][] {
  const even = ids.length % 2 === 0, circle = even ? ids.slice(0, -1) : ids, fixed = even ? ids.at(-1)! : null;
  const m = circle.length, at = (i: number) => circle[((i % m) + m) % m]!;
  const rounds = circle.map((_, r) => {
    const pairs: [number, number][] = [];
    if (fixed !== null) pairs.push(r % 2 ? [fixed, at(r)] : [at(r), fixed]);
    // Alternating by distance gives every team the same number of home games.
    for (let i = 1; i <= (m - 1) / 2; i++) pairs.push(i % 2 ? [at(r + i), at(r - i)] : [at(r - i), at(r + i)]);
    return pairs;
  });
  return double ? [...rounds, ...rounds.map(r => r.map(([h, a]): [number, number] => [a, h]))] : rounds;
}

/** Deals seeds out in snake order: 1 2 3, then 6 5 4, then 7 8 9. */
export function splitGroups(seeds: number[], count: number): number[][] {
  const groups: number[][] = Array.from({ length: count }, () => []);
  seeds.forEach((s, i) => {
    const row = Math.floor(i / count), col = i % count;
    groups[row % 2 ? count - 1 - col : col]!.push(s);
  });
  return groups;
}

export const suggestGroups = (n: number): number => Math.max(2, Math.min(5, Math.floor(n / 3), Math.round(n / 4)));
