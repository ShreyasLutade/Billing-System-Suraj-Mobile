# silkpack.py <silk.png> <out.webp>: full range, with a touch of grain so soft folds do not band
import sys, numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1])).astype(float); lo,hi=np.percentile(a,[.5,99.5]); a=np.clip((a-lo)/(hi-lo),0,1)**.92
a=a*235+12+np.random.default_rng(1).normal(0,1.1,a.shape)
Image.fromarray(np.clip(a,0,255).astype("uint8")).crop((4,4,596,766)).save(sys.argv[2],"WEBP",quality=62,method=6)
