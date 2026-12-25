# anim.py <w> <h> <samples> <outdir> <frames: a-b or list>
import os, sys; exec(open(os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])),'scene.py')).read())
W_,H_,N_,OUT,FR=int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5]
# Opening 0-INTRO, then the scroll to END. Pictures are close together in time while the
# phones turn fast and further apart as they settle; PhoneFilm.tsx plays them back the same way.
INTRO,END=56,82
def when(u): return .55*u+.45*u**2.2
a=pro17("pro",WINE); b=ring("ring",PETROL); c=slab("slab",PEARL); studio(); camera(70,103,.1)
D=math.radians
def ease(t): t=max(0,min(1,t)); return 1-(1-t)**3.4
def soft(t): t=max(0,min(1,t)); return t*t*(3-2*t)
def mix(p,q,t): return [x+(y-x)*t for x,y in zip(p,q)]
#        x     y     z    rx   ry   rz
P={ # closed: a stack seen from the side; open: the hero pose; far: after scrolling
 'a':((0,-2.6,1,    0,-93,0),   (0,-.1,3.2,  -5,-22,-5),   (0,.7,4.4,   -12,24,-2)),
 'b':((-1.7,-2.9,-4,0,-93,0),   (-4.7,.5,-3.6, -4,-36,9),    (-5.2,1.0,-4.4, -9,-10,13)),
 'c':((1.6,-2.9,-3.4, 0,87,0),    (5.1,.3,-3,  5,204,8.5),   (5.05,.7,-4.4,   9,170,13)),
}
def pose(f):
    out={}
    for k,delay in (('a',.04),('b',.10),('c',.20)):
        s,h,e=P[k]
        if f<=INTRO:
            # they move apart first, then turn, so they never touch
            t=when(f/INTRO); r=ease((t-delay)/(1-delay)); m=ease(t*1.12) if k!='a' else ease(t)
            p=mix(s,h,m)[:3]+mix(s,h,r)[3:]
        else: p=mix(h,e,soft((f-INTRO)/(END-INTRO)))
        out[k]=p
    return out
S.frame_start=0; S.frame_end=END
for f in range(END+1):
    for k,o in (('a',a),('b',b),('c',c)):
        p=pose(f)[k]; o.location=p[:3]; o.rotation_euler=[D(v) for v in p[3:]]
        o.keyframe_insert("location",frame=f); o.keyframe_insert("rotation_euler",frame=f)
settings(W_,H_,N_); S.render.use_motion_blur=True; S.render.motion_blur_shutter=.3
frames=range(int(FR.split('-')[0]),int(FR.split('-')[1])+1) if '-' in FR else [int(x) for x in FR.split(',')]
# The first picture after motion blur goes off comes out without some lights: draw it twice.
blur=None
for f in frames:
    now=f<INTRO-12; S.frame_set(f); S.render.use_motion_blur=now; S.render.filepath=f"{OUT}/{f:03d}.png"; bpy.ops.render.render(write_still=True)
    if blur and not now: bpy.ops.render.render(write_still=True)
    blur=now
