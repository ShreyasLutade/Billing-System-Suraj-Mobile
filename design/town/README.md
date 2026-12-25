# The street model in the footer (`Town.tsx`)

`shop.webp` is the shopfront made in `design/shopfront`. Blender setup as in `design/hero-phones`.

```sh
v/bin/python town.py $PWD/hd 1080 960 24 47,0,1,2,…,46   # the turn; also spots.json
v/bin/python town.py $PWD/big 1080 960 96 47             # the last picture, cleaner
python3 pack.py hd big/047.png ../../client/src/shop/film # town.bin, town.webp
python3 way.py hd/spots.json                             # SPOTS and WAY in Town.tsx
```
