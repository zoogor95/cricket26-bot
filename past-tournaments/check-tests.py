"""Checks a Test tournament's results and prints its groups: python3 check-tests.py test-2.txt"""
import itertools, re, sys
groups = {'L': ['SKR', 'BAB', 'CC', 'PS', 'CT', 'KK']} if 'test-3' in sys.argv[1] else {'A': ['SS', 'BB', 'RR', 'CT'], 'B': ['SKR', 'BAB', 'PS', 'CC']}
T = {t: [0, 0, 0, 0, 0] for g in groups.values() for t in g}; met = set()
for line in open(sys.argv[1]):
    if not line[0].isdigit(): continue
    n, g, *sides = [x.strip() for x in line.split('|')]
    fo = sides[-1] == 'f/o'; draw = sides[-1] == 'DRAW'
    if fo or draw: sides.pop()
    (a, ai), (b, bi) = [(s.split()[0], [(int(r), int(w)) for r, w in re.findall(r'(\d+)/(\d+)', s)]) for s in sides]
    assert g not in groups or {a, b} <= set(groups[g]), line
    at, bt = sum(r for r, _ in ai), sum(r for r, _ in bi)
    if draw: assert bt < at and bi[-1][1] < 10, line; win, how = None, 'a draw'
    elif fo and len(ai) == 2: assert at > bt and ai[-1][1] < 10 and at - bt <= 7, line; win, how = a, f'{10-ai[-1][1]} wickets'
    elif len(ai) == 2 and len(bi) == 1: assert bt > at and ai[-1][1] == 10; win, how = b, f'an innings and {bt-at} runs'
    elif len(ai) == 1 and len(bi) == 2: assert at > bt and bi[-1][1] == 10; win, how = a, f'an innings and {at-bt} runs'
    elif bt > at: assert bi[-1][1] < 10 and bt - at <= 7, line; win, how = b, f'{10-bi[-1][1]} wickets'
    else: assert at > bt and bi[-1][1] == 10, line; win, how = a, f'{at-bt} runs'
    print(n, win, 'by', how)
    if g in groups:
        met.add(frozenset((a, b)))
        for t, f, s in ((a, at, bt), (b, bt, at)): d = T[t]; d[0] += 1; d[1] += t == win; d[4] += draw; d[2] += f; d[3] += s
for g, ts in groups.items():
    print('Group', g, sorted(((t, f'P{T[t][0]} W{T[t][1]} L{T[t][0]-T[t][1]-T[t][4]} D{T[t][4]} runs {T[t][2]}-{T[t][3]}') for t in ts), key=lambda x: x[1][3:], reverse=True))
    print('  to come:', [f'{a}-{b}' for a, b in itertools.combinations(ts, 2) if frozenset((a, b)) not in met])
