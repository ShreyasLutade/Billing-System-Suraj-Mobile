# The shopfront in the footer (`client/src/shop/shopfront.webp`)

Made from a photo of the shop. Needs `opencv-python-headless` and Playwright, all files in one folder.

1. `straight.py`: squares up the photo (`photo.jpg`) → `straight.png`
2. `sign.py`, then `sign.js`: the board without the cables in front of it → `signed.png`
3. `room.py`: takes the cooler and the wires out, night outside the door → `front.png`
4. `board.js`: hangs the board on the wall with frame, depth and glow → `shop.png`

`shopfront.webp` is `shop.png` at quality 80. The board is its upper 45.6%; shop.css lights the two parts one after the other.
