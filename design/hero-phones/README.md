# Phones in the website's opening

Modelled and rendered with Blender's Python module (no Blender app needed).
Output goes to `client/src/shop/film/`.

```sh
uv venv --python 3.13 v && uv pip install --python v/bin/python bpy==5.2.6 pillow numpy fonttools brotli
v/bin/python wallpaper.py                              # wall.png, the lit screen
v/bin/python anim.py 1080 1350 28 $PWD/out 0-82         # the film: 0-56 opening, 57-82 scroll
v/bin/python anim.py 1440 1800 90 $PWD/big 56            # still.webp, for visitors who get no film
v/bin/python pack.py out big/056.png ../../client/src/shop/film
```

The satin shown while a phone has no photo is real cloth physics, tinted by the page:

```sh
v/bin/python silk.py $PWD/silk.png 40 3 1400 1 1.75 4.6
v/bin/python silkpack.py silk.png ../../client/src/shop
```
