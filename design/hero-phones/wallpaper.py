# Lock-screen wallpaper: the shop's sunrise
from fontTools.ttLib import TTFont; from PIL import Image, ImageDraw, ImageFont, ImageFilter; import numpy as np
f=TTFont("../../client/src/shop/fonts/anek-latin.woff2"); f.flavor=None; f.save("anek.ttf")
W,H=1000,2120
y,x=np.mgrid[0:H,0:W].astype(float); v=y/H
def mix(a,b,t): t=np.clip(t,0,1)[...,None]; return np.array(a)*(1-t)+np.array(b)*t
img=mix([3,20,30],[8,74,92],(v-.1)/.55); 
cx,cy,R=W/2,H*.80,W*.40; d=np.hypot(x-cx,y-cy)
img+=np.array([255,96,80])*(np.exp(-np.maximum(d-R,0)/210)*.95)[...,None]
img+=np.array([255,190,176])*(np.exp(-np.maximum(d-R,0)/34)*.75)[...,None]
face=mix([255,238,232],[255,92,78],(y-(cy-R))/(R*1.25)); m=np.clip((R-d)/2,0,1)[...,None]; img=img*(1-m)+face*m
# hills of glass in front of the sun
for k,(amp,base,a,col) in enumerate([(70,.835,.0,[150,46,52]),(90,.885,1.7,[64,24,40]),(60,.935,3.4,[6,20,32])]):
    ridge=H*base+amp*np.sin(x/W*3.4+a)+amp*.35*np.sin(x/W*7.1+a*2)
    m=np.clip((y-ridge)/2,0,1)[...,None]; g=np.exp(-np.maximum(y-ridge,0)/60)[...,None]
    img=img*(1-m)+(np.array(col)+np.array([255,140,120])*g*(.55-.15*k))*m
im=Image.fromarray(np.clip(img,0,255).astype('uint8')); dr=ImageDraw.Draw(im)
def font(s,w,st):
    t=ImageFont.truetype("anek.ttf",s); 
    ax=[a['name'] for a in t.get_variation_axes()]; t.set_variation_by_axes([w if b'eight' in a else st for a in ax]); return t
dr.text((W/2,H*.125),"Suraj Mobile",font=font(58,560,112),fill=(235,240,243),anchor="mm")
dr.text((W/2,H*.215),"9:41",font=font(300,600,100),fill=(255,246,243),anchor="mm")
im.save("wall.png")
