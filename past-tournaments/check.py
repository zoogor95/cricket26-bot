"""Checks a season's results and prints its table: python3 check.py season-2.txt"""
import re, sys
from collections import Counter, defaultdict
FULL = 60 if 't10' in sys.argv[1] else 240 if re.search('super-40|league-cup|40-over', sys.argv[1]) else 120  # balls in a full innings
T = defaultdict(lambda: dict(p=0, w=0, rf=0, bf=0, ra=0, ba=0)); met = Counter()
for line in open(sys.argv[1]):
    if line.startswith('#') or not line.strip(): continue
    n, *sides = [x.strip() for x in line.split('|')]; r = []
    told = sides[-1] == 'AS TOLD' and sides.pop()
    dls = sides.pop() if sides[-1].startswith('DLS') else None
    so = sides.pop()[3:] if sides[-1].startswith('SO') else None
    for s in sides:
        t, runs, w, o, b = re.fullmatch(r'(\w+) (\d+)/(\d+) \((\d+)(?:\.([0-5]))?\)', s).groups()
        balls = int(o) * 6 + int(b or 0); assert balls <= FULL and int(w) <= 10, line
        r.append((t, int(runs), int(w), balls))
    (a, ar, aw, ab), (b, br, bw, bb) = r
    assert told or aw == 10 or ab == FULL, 'first innings unfinished: ' + line
    if dls and 'wickets' in dls:
        # The chasing side won a shortened match and the target isn't known: the scores count as they are.
        assert dls.split()[1] == b and int(re.search(r'by (\d+) wickets', dls)[1]) == 10 - bw, line
    elif dls:
        # As the ICC does it: the side batting first gets the par score, over the overs the chase lasted.
        by = int(re.search(r'by (\d+) runs', dls)[1]); assert dls.split()[1] == a; ar, aw, ab, bw = br + by, 0, bb, 0
    else: assert br <= ar + 7 and (br > ar or bw == 10 or bb == FULL) and not (br > ar and bw == 10), 'impossible chase: ' + line
    won = b if dls and 'wickets' in dls else a if ar > br or so == a else b
    assert (ar == br) == bool(so), 'tie without a Super Over winner: ' + line
    print(n, dls or (f'tied, {so} won the Super Over' if so else f'{a} by {ar-br} runs' if ar > br else f'{b} by {10-bw} wickets')); met[tuple(sorted((a, b)))] += 1
    fa, fb = (FULL if aw == 10 else ab), (FULL if bw == 10 else bb)
    for t, x, fx, y, fy, win in ((a, ar, fa, br, fb, won == a), (b, br, fb, ar, fa, won == b)):
        d = T[t]; d['p'] += 1; d['w'] += win; d['rf'] += x; d['bf'] += fx; d['ra'] += y; d['ba'] += fy
nrr = lambda d: d['rf'] * 6 / d['bf'] - d['ra'] * 6 / d['ba']
for t, d in sorted(T.items(), key=lambda x: (-x[1]['w'], -nrr(x[1]))): print(f"{t:4} P{d['p']} W{d['w']} L{d['p']-d['w']} NRR {nrr(d):+.3f}")
print('met twice:', ', '.join('-'.join(k) for k, v in met.items() if v == 2)); print('met more than twice:', [k for k, v in met.items() if v > 2] or 'none', '| matches', sum(met.values()))
import itertools, os
teams = sorted(T); left = [f'{a}-{b}' for a, b in itertools.combinations(teams, 2) for _ in range((2 if re.search('season-2|season-7|t10-[23]', sys.argv[1]) else 1) - met[(a, b)])]
print('still to come:', ', '.join(left))
