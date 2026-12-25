# way.py <spots.json>: the numbers for SPOTS and WAY in Town.tsx
import json, sys
d = json.load(open(sys.argv[1]))
print({k: v for k, v in d.items() if k[0] != 'w'})
P = [(d[f'w{i}'][0] * 1080, d[f'w{i}'][1] * 960) for i in range(3, 10)]; n = len(P)  # from behind the mandir on
s = f'M{P[0][0]:.0f} {P[0][1]:.0f}'
for i in range(n - 1):
    a, b, c, e = P[max(0, i - 1)], P[i], P[i + 1], P[min(n - 1, i + 2)]
    s += 'C' + ' '.join(f'{v:.0f}' for v in (b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6, *c))
print(s)
