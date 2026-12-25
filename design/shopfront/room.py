import cv2, numpy as np
a=cv2.imread('signed.png').astype(np.float32); H,W=a.shape[:2]
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
def ss(x,l,h): t=np.clip((x-l)/(h-l),0,1); return t*t*(3-2*t)
# sign: one even black, letters stay
bg=np.array([25,18,20],np.float32)
lum=a.max(2); rows=[(0,55,0,815),(455,582,0,W)]
for y0,y1,x0,x1 in rows:
    k=ss(lum[y0:y1,x0:x1],120,200)[...,None]; a[y0:y1,x0:x1]=bg*(1-k)+np.array([248,241,241])*k
a[452:480]=bg
lay=np.zeros((582*4,W*4),np.uint8)
for x0,x1,y0,y1 in ((47,213,466,543),(222,388,466,543),(396,559,466,543),(567,730,465,542),(737,900,462,539),(907,1071,460,536)):
    X0,X1,Y0,Y1=[v*4 for v in (x0+2,x1-2,y0+2,y1-2)]; R=40
    P=[]
    for cx,cy,t0 in ((X1-R,Y0+R,-90),(X1-R,Y1-R,0),(X0+R,Y1-R,90),(X0+R,Y0+R,180)):
        P+=[(cx+R*np.cos(np.radians(t0+k*10)),cy+R*np.sin(np.radians(t0+k*10))) for k in range(10)]
    cv2.polylines(lay,[np.int32(P)],True,255,14,cv2.LINE_AA)
lay=cv2.resize(lay,(W,582),interpolation=cv2.INTER_AREA)[...,None]/255.
a[:582]=a[:582]*(1-lay)+np.array([248,241,241])*lay
s=a[:582]; flat=ss(s.max(2),45,60)[...,None]; a[:582]=bg*(1-flat)+s*flat
a[582:592]=np.array([60,50,46])
# beam under the sign, without the wires
f=ss(yy[592:716],592,716)[...,None]; a[592:716]=np.array([34,22,14])*(1-f)+np.array([14,9,6])*f
# cooler out: the wall and the cabinet behind it go on
src=a.copy()
def fill(x0,x1,y0,y1,sx0,sx1):
    p=src[y0:y1,sx0:sx1]; n=int(np.ceil((x1-x0)/p.shape[1]))
    t=np.concatenate([p if i%2 else p[:,::-1] for i in range(n)],1)[:,-(x1-x0):]
    # soft shade to the left, as in the room
    a[y0:y1,x0:x1]=t*np.linspace(.86,1,x1-x0)[None,:,None]
fill(214,392,1160,1343,392,436)
col=src[1084:1094,214:392].mean(0,keepdims=True); col[:,40:]=col[:,20:40].mean(1,keepdims=True); a[1096:1160,214:392]=col*np.linspace(.98,.8,64)[:,None,None]
a[1100:1160,298:392]=src[1100:1160,392:486]            # the third row of cases goes on
fl=src[1343:1450,392:440]; fill(120,392,1343,1450,392,440)
m=np.zeros((H,W),np.float32); m[1343:,112:212]=1
# left wall runs to the floor
wall=src[1200:1343,122:206]
poly=np.array([[118,1343],[214,1343],[214,1346],[118,1412]]); mk=np.zeros((H,W),np.uint8); cv2.fillPoly(mk,[poly],255); mk=cv2.GaussianBlur(mk,(0,0),1.2)[...,None]/255.
ext=a.copy(); ext[1343:1450,112:216]=cv2.resize(src[1290:1340,112:216],(104,107)); a=a*(1-mk)+ext*mk
seam=np.zeros((H,W),np.uint8); cv2.line(seam,(214,1096),(214,1344),255,5); a=cv2.inpaint(a.clip(0,255).astype(np.uint8),seam,3,cv2.INPAINT_TELEA).astype(np.float32)
cv2.imwrite('room.png',a)
# grade: outside the lit opening it is night
low=ss(yy,770,800)
out=np.maximum(1-ss(xx,104,122),ss(xx,1018,1032))*low
night=np.array([19,13,2],np.float32)
g=cv2.cvtColor(a.clip(0,255).astype(np.uint8),cv2.COLOR_BGR2GRAY).astype(np.float32)[...,None]
dark=night+g*np.array([.10,.085,.05])
a=a*(1-out[...,None])+dark*out[...,None]
# shutter and ceiling a little down, room warm with contrast, edges of the room fall off
sh=ss(yy,712,716)*(1-ss(yy,826,842)); a*= (1-.42*sh)[...,None]
room=ss(yy,826,842)*(1-out)
v=1-.30*np.clip(((xx-560)/520)**2,0,1)-.22*ss(yy,1250,1450)
x=a/255.; x=np.clip(x,0,1)**1.22; warm=x*np.array([.86,.97,1.05]); a=a*(1-room[...,None])+np.clip(warm*v[...,None],0,1)*255*room[...,None]
a=np.concatenate([a[:628],a[708:]]); a[600:640]=cv2.GaussianBlur(a[600:640].astype(np.float32),(1,9),0)
o=a.clip(0,255).astype(np.uint8); cv2.imwrite('front.png',o); print(o.shape)
