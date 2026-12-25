# pack.py <frames dir> <last.png> <target dir>: town.bin and town.webp
import sys, glob, io, struct
from PIL import Image
frames, last, target = sys.argv[1:4]
def webp(p, q):
    o = io.BytesIO(); Image.open(p).convert('RGBA').resize((1080, 960)).save(o, "WEBP", quality=q, alpha_quality=70, method=6); return o.getvalue()
paths = sorted(glob.glob(frames + "/*.png")); n = len(paths)
# the last picture stays: it is the well rendered one
data = [webp(p, 56 if i < n * .6 else 66) for i, p in enumerate(paths[:-1])] + [webp(last, 88)]
open(target + "/town.bin", "wb").write(struct.pack(f"<{n + 1}I", n, *map(len, data)) + b"".join(data))
open(target + "/town.webp", "wb").write(data[-1]); print(n, "frames", sum(map(len, data)) // 1024, "KB, last", len(data[-1]) // 1024)
