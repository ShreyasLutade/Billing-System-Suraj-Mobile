# silkpack.py <silk.png> <folder>: silk.webp for the big pictures, silk-small.webp for the cards
import sys, numpy as np
from PIL import Image
a=np.asarray(Image.open(sys.argv[1])).astype(float); lo,hi=np.percentile(a,[.3,99.6]); a=np.clip((a-lo)/(hi-lo),0,1)
a=a**(np.log(.46)/np.log(np.median(a)))          # the middle stays the phone's own colour
n=8; full=Image.fromarray((a*238+10).clip(0,255).astype("uint8")).crop((n,n,a.shape[1]-n,a.shape[0]-n))
for name,width,quality in (("silk",1384,70),("silk-small",760,72)):
    p=np.asarray(full.resize((width,round(full.height*width/full.width)),Image.LANCZOS)).astype(float)
    p+=np.random.default_rng(1).normal(0,1.0,p.shape)   # a touch of grain, so soft folds do not band
    Image.fromarray(p.clip(0,255).astype("uint8")).save(f"{sys.argv[2]}/{name}.webp","WEBP",quality=quality,method=6)
