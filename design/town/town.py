# The shop's street as a small round model. usage: town.py OUT W H SAMPLES FRAMES(a-b or a,b)
import bpy, sys, math, os, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
OUT,W,H,N,FR=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]
HERE=os.path.dirname(os.path.abspath(__file__)); END=47
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; R=S.render
def rgb(h): return tuple(((int(h[i:i+2],16)/255)**2.2) for i in (0,2,4))+(1,)
def mat(name,col,rough=.6,metal=0,emit=0,ecol=None):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=rgb(col); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    if emit: b.inputs['Emission Color'].default_value=rgb(ecol or col); b.inputs['Emission Strength'].default_value=emit
    return m
M=dict(base=mat('base','15495a',.28,.35),earth=mat('earth','1c5d68',.85),road=mat('road','12303c',.42),walk=mat('walk','4b8290',.7),line=mat('line','cfe3ea',.6),
 wall=mat('wall','173c49',.6),inst=mat('inst','6b949d',.65),instd=mat('instd','25505d',.6),win=mat('win','0b2833',.15,.2),lit=mat('lit','ffd79a',.5,0,1.5),stone=mat('stone','e9dfd3',.55),
 gold=mat('gold','e2a94c',.25,1),leaf=mat('leaf','2b7a6c',.75),trunk=mat('trunk','1b2f33',.8),pole=mat('pole','6c8791',.35,.8),lamp=mat('lamp','ffe2b0',.5,0,9),
 coral=mat('coral','ff4d3d',.4,0,1.9),car=mat('car','c9d7dc',.25,.3),glass=mat('glass','081a22',.08,.4),head=mat('head','fff1d6',.5,0,12),tail=mat('tail','ff4a3c',.5,0,6),dark=mat('dark','0a1c24',.6),door=mat('door','ffbd6e',.5,0,1.6))
def fin(o,m,bev=0,seg=3):
    o.data.materials.append(M[m] if isinstance(m,str) else m)
    if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=seg; b.limit_method='ANGLE'
    for p in o.data.polygons: p.use_smooth=bev>0
    if bev: w=o.modifiers.new('n','WEIGHTED_NORMAL'); w.keep_sharp=False
    return o
def box(x0,x1,y0,y1,z0,z1,m,bev=.06):
    bpy.ops.mesh.primitive_cube_add(size=1,location=((x0+x1)/2,(y0+y1)/2,(z0+z1)/2)); o=bpy.context.object; o.scale=(x1-x0,y1-y0,z1-z0); bpy.ops.object.transform_apply(location=False,rotation=False); return fin(o,m,bev)
def cyl(x,y,z0,z1,r,m,bev=0,v=48,r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=z1-z0,location=(x,y,(z0+z1)/2))
    else: bpy.ops.mesh.primitive_cone_add(vertices=v,radius1=r,radius2=r2,depth=z1-z0,location=(x,y,(z0+z1)/2))
    o=fin(bpy.context.object,m,bev); 
    for p in o.data.polygons: p.use_smooth=len(p.vertices)<=4
    return o
def ball(x,y,z,r,m,sz=1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16,radius=r,location=(x,y,z)); o=bpy.context.object; o.scale.z=sz; return fin(o,m) if not [setattr(p,'use_smooth',True) for p in o.data.polygons] else fin_s(o,m)
def fin_s(o,m): o.data.materials.append(M[m]); return o
def slab(y0,y1,z0,z1,m,rad,n=40):
    # a straight band cut to the round base
    a=[]; b=[]
    for i in range(n+1):
        y=y0+(y1-y0)*i/n; x=math.sqrt(max(0,rad*rad-y*y)); a.append((x,y)); b.append((-x,y))
    ring=a+b[::-1]; k=len(ring); v=[(x,y,z0) for x,y in ring]+[(x,y,z1) for x,y in ring]
    f=[tuple(range(k))[::-1],tuple(range(k,2*k))]+[(i,(i+1)%k,k+(i+1)%k,k+i) for i in range(k)]
    me=bpy.data.meshes.new('s'); me.from_pydata(v,[],f); o=bpy.data.objects.new('s',me); S.collection.objects.link(o); me.materials.append(M[m]); return o
RAD=12.8
# the base, a machined disc with a fine glowing seam
cyl(0,0,-1.5,-.06,RAD,'base',.28,v=192); cyl(0,0,-1.95,-1.62,RAD-1.1,'dark',.1,v=192); cyl(0,0,-1.66,-1.5,RAD-.12,'coral',v=192)
G=RAD-.22
slab(-3.0,G-.02,-.1,.0,'earth',G); slab(-7.1,-3.1,-.1,-.1+.06,'road',G); slab(-3.1,-1.2,-.1,.14,'walk',G); slab(-7.8,-7.1,-.1,.12,'walk',G); slab(-G+.02,-7.8,-.1,.02,'earth',G)
for i in range(-6,7):
    x=i*1.9
    if abs(x)<10.9: box(x-.5,x+.5,-5.17,-5.03,-.04,-.025,'line',0)
# our shop
SW,SH=10.2,10.2*1344/1120; SY=-1.35
box(-SW/2,SW/2,SY+.06,5.2,.1,SH+.02,'wall',.08); box(-SW/2-.14,SW/2+.14,SY-.12,5.3,SH,SH+.26,'instd',.06)
box(-3.4,-1.2,1.6,3.6,SH+.2,SH+1.5,'instd',.08); cyl(2.6,2.6,SH+.2,SH+1.7,.8,'inst',.08)
bpy.ops.mesh.primitive_plane_add(size=1,location=(0,SY,SH/2+.1),rotation=(math.pi/2,0,0)); front=bpy.context.object; front.scale=(SW,SH,1)
fm=bpy.data.materials.new('front'); fm.use_nodes=True; T=fm.node_tree; bs=T.nodes['Principled BSDF']; bs.inputs['Roughness'].default_value=.45; bs.inputs['Specular IOR Level'].default_value=.2
im=T.nodes.new('ShaderNodeTexImage'); im.image=bpy.data.images.load(HERE+'/shop.webp'); im.interpolation='Cubic'
uv=T.nodes.new('ShaderNodeTexCoord'); sp=T.nodes.new('ShaderNodeSeparateXYZ'); gt=T.nodes.new('ShaderNodeMath'); gt.operation='GREATER_THAN'; gt.inputs[1].default_value=1-.4554
mx=T.nodes.new('ShaderNodeMix'); mx.data_type='FLOAT'; T.links.new(uv.outputs['UV'],sp.inputs[0]); T.links.new(sp.outputs['Y'],gt.inputs[0]); T.links.new(gt.outputs[0],mx.inputs[0])
hs=T.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value=1.3; T.links.new(im.outputs[0],hs.inputs['Color']); T.links.new(hs.outputs[0],bs.inputs['Emission Color']); T.links.new(mx.outputs[0],bs.inputs['Emission Strength']); bs.inputs['Base Color'].default_value=(.01,.015,.02,1); front.data.materials.append(fm)
room,board=mx.inputs[2],mx.inputs[3]
def light(kind,loc,rot,e,col,size=1,sy=None):
    l=bpy.data.lights.new('l',kind); l.energy=e; l.color=rgb(col)[:3]
    if kind=='AREA': l.size=size; l.shape='RECTANGLE'; l.size_y=sy or size
    elif kind!='SUN': l.shadow_soft_size=size
    o=bpy.data.objects.new('l',l); o.location=loc; o.rotation_euler=[math.radians(a) for a in rot]; S.collection.objects.link(o); o.visible_camera=False; return o
spill=light('AREA',(0,SY-.25,3.4),(-58,0,0),420,'ffc06a',8,4.4); bglow=light('AREA',(0,SY-.6,SH*.76),(-66,0,0),70,'dfe8ff',9,4)
# Arihant Institute, beside it
ix0,ix1,iy0=5.75,10.35,-1.0; ih=8.6
box(ix0,ix1,iy0,4.2,.1,ih,'inst',.08); box(ix0-.12,ix1+.12,iy0-.14,4.3,ih,ih+.28,'instd',.05)
for fl in range(3):
    z=3.1+fl*1.85; box(ix0-.02,ix1+.02,iy0-.2,iy0,z-.42,z-.28,'instd',.03)
    for c in range(4):
        x=ix0+.62+c*1.12; box(x-.36,x+.36,iy0-.05,iy0+.05,z,z+1.1,'lit' if (fl,c) in ((0,2),(1,0),(2,3),(1,3)) else 'win',.03)
    for c in range(4):
        y=iy0+.9+c*1.15; box(ix1-.05,ix1+.05,y-.34,y+.34,z,z+1.1,'lit' if (fl,c) in ((0,1),(2,2)) else 'win',.03)
box(ix0+.5,ix1-.5,iy0-.62,iy0,2.15,2.5,'instd',.05); box(ix0+1.5,ix1-1.5,iy0-.06,iy0+.05,.1,2.1,'door',.03)
for x in (ix0+.7,ix1-.7): cyl(x,iy0-.5,.1,2.2,.1,'pole')
# Jain Mandir, across the road, its door to the road
had=set(S.collection.all_objects); mx0,my=0,0; w=2.15
for i in range(3): box(mx0-w-.55+i*.2,mx0+w+.55-i*.2,my-3.0+i*.28,my+2.9-i*.2,.0+i*.3,.3+i*.3,'stone',.04)
z0=.9; box(mx0-w+.25,mx0+w-.25,my-1.0,my+2.2,z0,z0+2.6,'stone',.05)
for x in (-1.75,-.75,.75,1.75): cyl(mx0+x,my-1.95,z0,z0+2.1,.17,'stone',.03,v=24); cyl(mx0+x,my-1.95,z0+2.1,z0+2.35,.18,'stone',v=24,r2=.32); cyl(mx0+x,my-1.95,z0,z0+.22,.28,'stone',.03,v=24)
box(mx0-w-.1,mx0+w+.1,my-2.35,my+2.3,z0+2.35,z0+2.75,'stone',.06); box(mx0-.55,mx0+.55,my-1.05,my-.95,z0,z0+1.9,'door',.03)
def spire(cx,cy,z,r,h,n=22):
    for i in range(n):
        t=i/n; k=(1-t**1.75)*.86+.14; rr=r*k; z1=z+h*t; dz=h/n*.86
        for sx,sy in ((1,.62),(.62,1),(.84,.84)): box(cx-rr*sx,cx+rr*sx,cy-rr*sy,cy+rr*sy,z1,z1+dz,'stone',.02)
    cyl(cx,cy,z+h-.02,z+h+.16,r*.13,'stone'); ball(cx,cy,z+h+.24,r*.3,'stone',.42); ball(cx,cy,z+h+.52,r*.15,'gold',1.1); cyl(cx,cy,z+h+.6,z+h+1.15,r*.07,'gold',v=16,r2=.005)
spire(mx0,my+.55,z0+2.7,1.75,5.0)
for x in (-1.6,1.6): spire(mx0+x,my-1.75,z0+2.7,.48,1.3,10)
spire(mx0,my-1.7,z0+2.7,.8,1.7,12)
for x in (-1.2,0,1.2): box(x-.3,x+.3,2.16,2.3,z0+.55,z0+1.75,'door',.03)
for y in (-.3,.9):
    for x in (-w+.22,w-.22): box(x-.05,x+.05,y-.28,y+.28,z0+.55,z0+1.75,'door',.03)
MX,MY,MS=-4.75,-9.4,.62
bpy.ops.object.empty_add(location=(0,0,0)); em=bpy.context.object
for o in set(S.collection.all_objects)-had-{em}: o.parent=em
em.location=(MX,MY,0); em.scale=(MS,)*3; em.rotation_euler.z=math.pi; bpy.context.view_layer.update()
light('AREA',(MX+.4,MY-2.3,.35),(128,0,0),60,'ffc98a',2.6,.5); light('AREA',(MX+2.6,MY,.35),(128,0,90),50,'ffc98a',2.6,.5); light('AREA',(MX,MY+2.4,.4),(-128,0,0),50,'ffc98a',2.2,.5)
# a plain neighbour on the other side of the shop
box(-10.2,-6.0,-.9,4.6,.1,4.9,'wall',.08); box(-10.3,-5.9,-1.0,4.7,4.9,5.12,'instd',.05); box(-9.8,-6.4,-1.5,-.9,2.35,2.6,'instd',.05)
for x in (-9.2,-7.0): box(x-.75,x+.75,-.96,-.86,.15,2.1,'win',.03)
for k,x in enumerate((-9.4,-8.1,-6.8)): box(x-.38,x+.38,-.96,-.86,3.1,4.2,'lit' if k==1 else 'win',.03)

# lamps, trees, traffic
def lampost(x,y,d):
    cyl(x,y,0,4.3,.055,'pole',v=16); box(min(x,x)-.05,x+.05,min(y,y+d*1.0),max(y,y+d*1.0),4.25,4.34,'pole',.02); box(x-.13,x+.13,min(y+d*.6,y+d*1.15),max(y+d*.6,y+d*1.15),4.17,4.25,'lamp',.02)
    l=light('SPOT',(x,y+d*.9,4.1),(0,0,0),420,'ffd090',.12); l.data.spot_size=math.radians(100); l.data.spot_blend=.9
lampost(-5.6,-2.8,-1); lampost(5.6,-2.8,-1); lampost(-10.9,-2.8,-1); lampost(2.2,-7.4,1); lampost(9.4,-7.4,1)
import random; rnd=random.Random(4)
def tree(x,y,s):
    cyl(x,y,0,1.1*s,.1*s,'trunk',v=12)
    for i in range(5):
        a=i*2.4; bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4,radius=(.62+.2*rnd.random())*s,location=(x+math.cos(a)*.36*s*(i>0),y+math.sin(a)*.36*s*(i>0),(1.55+.28*i*.7)*s)); fin_s(bpy.context.object,'leaf'); [setattr(p,'use_smooth',True) for p in bpy.context.object.data.polygons]
for x,y,s in ((-11.6,-.6,.8),(11.3,-1.6,.9),(-5.55,4.6,1.2),(7.4,6.3,1.5),(-4.2,7.6,1.5),(1.5,8.6,1.4),(-8.5,7.0,1.3),(-1.6,-9.2,.7),(-.9,-10.6,.6),(4.4,-9.0,.85),(6.4,-9.9,.8),(1.6,-10.9,.66)): tree(x,y,s)
def car(x,y,d,m='car'):
    box(x-1.15,x+1.15,y-.5,y+.5,.12,.55,m,.14); box(x-.62,x+.62,y-.42,y+.42,.5,.95,'glass',.16)
    for wx in (-.7,.7):
        for wy in (-.5,.5):
            c=cyl(x+wx,y+wy,-.1,.1,.2,'dark',v=24); c.rotation_euler=(math.pi/2,0,0); c.location.z=.16
    for wy in (-.3,.3): box(x+d*1.13-.03,x+d*1.13+.03,y+wy-.09,y+wy+.09,.3,.42,'head',.01); box(x-d*1.13-.03,x-d*1.13+.03,y+wy-.09,y+wy+.09,.32,.42,'tail',.01)
    l=light('SPOT',(x+d*1.3,y,.42),(90,0,-90*d),110,'fff0d0',.05); l.data.spot_size=math.radians(62); l.data.spot_blend=.8; l.rotation_euler=(math.radians(82),0,math.radians(-90*d))
car(6.9,-6.15,-1); 
# the way to the door
cu=bpy.data.curves.new('way','CURVE'); cu.dimensions='3D'; cu.resolution_u=24; cu.extrude=0; cu.bevel_depth=.15; cu.bevel_resolution=3
P=[(-11.75,-4.1,.0),(-6.5,-4.1,.0),(-2.4,-4.08,.0),(-.55,-3.45,.42),(0,-2.55,.5),(0,-1.6,.5)]
sp_=cu.splines.new('BEZIER'); sp_.bezier_points.add(len(P)-1)
for b,p in zip(sp_.bezier_points,P): b.co=p; b.handle_left_type=b.handle_right_type='AUTO'
way=bpy.data.objects.new('way',cu); way.scale.z=.35; S.collection.objects.link(way); cu.materials.append(M['coral'])
# sky light: cool from above, the sun low behind
wd=bpy.data.worlds.new('w'); S.world=wd; wd.use_nodes=True; wd.node_tree.nodes['Background'].inputs[0].default_value=rgb('2f6f86'); wd.node_tree.nodes['Background'].inputs[1].default_value=.75
light('AREA',(9,-15,17),(48,0,30),3600,'a9d6ea',12); light('AREA',(9,17,12),(-62,0,-24),4200,'ff7a66',12); light('AREA',(-14,12,9),(-66,0,48),2200,'ff8a70',9)
# the turn: about the middle, lights come on when the way is there
def ease(t): t=min(1,max(0,t)); return 1-(1-t)**3
def turn(t): t=min(1,max(0,t)); t=t**.82; return t*t*t*(t*(6*t-15)+10)
def key(o,path,v,f): setattr(o,path,v); o.keyframe_insert(path,frame=f)
cam=bpy.data.cameras.new('c'); cam.lens=70; cam.dof.use_dof=True; cam.dof.aperture_fstop=.08; co=bpy.data.objects.new('c',cam); S.collection.objects.link(co); S.camera=co
AZ0,AZ1=64,15
for f in range(END+1):
    t=turn(f/42); az=math.radians(AZ0+(AZ1-AZ0)*t); el=math.radians(40+(25-40)*t); d=60+(54.5-60)*t; tg=Vector((0,-.6,3.75))
    co.location=tg+Vector((math.sin(az)*math.cos(el)*d,-math.cos(az)*math.cos(el)*d,math.sin(el)*d)); co.rotation_euler=(tg-co.location).to_track_quat('-Z','Y').to_euler(); 
    co.keyframe_insert('location',frame=f); co.keyframe_insert('rotation_euler',frame=f)
    key(cam.dof,'focus_distance',(co.location-Vector((0,SY,5))).length,f); key(cu,'bevel_factor_end',max(.001,ease((f-6)/22)),f)
    on=lambda a,b: max(0,min(1,(f-a)/(b-a)))
    flick=1 if f>=34 else (.9 if f in (28,31) else (.35 if f in (29,30,32,33) else 0)); key(board,'default_value',.05+1.0*flick,f); key(bglow.data,'energy',70*flick,f)
    r=on(33,42); r=r*r*(3-2*r); key(room,'default_value',.03+1.05*r,f); key(spill.data,'energy',650*r,f)
R.engine='CYCLES'; S.cycles.samples=N; S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.max_bounces=5; S.cycles.diffuse_bounces=3; S.cycles.sample_clamp_indirect=4
R.film_transparent=True; R.resolution_x,R.resolution_y=W,H; R.image_settings.file_format='PNG'; R.image_settings.color_mode='RGBA'; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.5; R.use_persistent_data=True; R.use_motion_blur=True; R.motion_blur_shutter=.35
frames=range(int(FR.split('-')[0]),int(FR.split('-')[1])+1) if '-' in FR else [int(x) for x in FR.split(',')]
os.makedirs(OUT,exist_ok=True)
S.frame_set(END); spots=dict(road=(2.6,-5.6,.0),mandir=(MX,MY,10.3*MS),institute=((ix0+ix1)/2,1.6,ih+.3),shop=(0,SY,SH))
WAYP=[(-11.75,-4.1,.05),(-9,-4.1,.05),(-6.5,-4.1,.05),(-4.4,-4.1,.05),(-2.4,-4.08,.05),(-1.25,-3.9,.08),(-.55,-3.45,.15),(-.15,-3.0,.18),(0,-2.55,.2),(0,-1.6,.2)]
spots.update({f'w{i}':p for i,p in enumerate(WAYP)})
json.dump({k:[round(v,4) for v in (lambda c:(c.x,1-c.y))(world_to_camera_view(S,co,Vector(p)))] for k,p in spots.items()},open(OUT+'/spots.json','w'))
for f in frames: S.frame_set(f); R.filepath=f'{OUT}/{f:03d}.png'; bpy.ops.render.render(write_still=True)
