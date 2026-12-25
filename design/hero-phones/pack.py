# pack.py <frames dir> <still.png> <target dir>: frames → opening.bin, scroll.bin, still.webp
import sys, glob, io, struct
from PIL import Image
frames, still, target = sys.argv[1:4]
OPEN = 56
# Fast frames can take more squeezing than the ones the phones settle on.
def quality(i): return 50 if i < 22 else 58 if i < 40 else 70 if i <= OPEN else 52
def webp(path, quality):
    out = io.BytesIO(); Image.open(path).save(out, "WEBP", quality=quality, alpha_quality=70, method=6); return out.getvalue()
def pack(paths, name, first):
    data = [webp(p, quality(first + i)) for i, p in enumerate(paths)]
    with open(f"{target}/{name}", "wb") as f:
        f.write(struct.pack(f"<{len(data) + 1}I", len(data), *map(len, data)) + b"".join(data))
    print(name, len(data), "frames", sum(map(len, data)) // 1024, "KB")
paths = sorted(glob.glob(frames + "/*.png"))
pack(paths[: OPEN + 1], "opening.bin", 0); pack(paths[OPEN + 1 :], "scroll.bin", OPEN + 1)
if still != "-":
    open(f"{target}/still.webp", "wb").write(webp(still, 82))
