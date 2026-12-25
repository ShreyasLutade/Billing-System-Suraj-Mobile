# Phones in the website's opening

Modelled and rendered with Blender's Python module (no Blender app needed).
Output goes to `client/src/shop/film/`.

```sh
uv venv --python 3.13 v && uv pip install --python v/bin/python bpy==5.2.6 pillow numpy fonttools brotli
v/bin/python wallpaper.py                              # wall.png, the lit screen
v/bin/python anim.py 720 900 28 $PWD/out 0-78          # the film: 0-48 opening, 49-78 scroll
v/bin/python anim.py 1440 1800 90 $PWD/big 48          # the sharp picture it ends on
v/bin/python pack.py out big/048.png ../../client/src/shop/film
```

The satin shown while a phone has no photo is real cloth physics, tinted by the page:

```sh
v/bin/python silk.py $PWD/silk.png 64 7
v/bin/python silkpack.py silk.png ../../client/src/shop/silk.webp
```
