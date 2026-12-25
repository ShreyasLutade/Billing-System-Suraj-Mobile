# Three phones modelled and lit for the website's opening. Used by anim.py.
import bpy, math, sys, random
from mathutils import Vector, Matrix, Euler
import os
HERE=os.path.dirname(os.path.abspath(sys.argv[0]))
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene

# ---------- materials
def lin(c): return tuple(((x/255)/12.92 if x/255<=.04045 else ((x/255+.055)/1.055)**2.4) for x in c)+(1,)
def mat(name,color,**k):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value=lin(color)
    for n,v in k.items():
        b.inputs[n.replace("_"," ")].default_value=v
    return m
def grain(m,scale,amount,stretch=None):
    # fine surface variation, so highlights break up like real anodising
    t=m.node_tree; b=t.nodes["Principled BSDF"]
    n=t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value=scale; n.inputs["Detail"].default_value=3
    co=t.nodes.new("ShaderNodeTexCoord"); mp=t.nodes.new("ShaderNodeMapping")
    if stretch: mp.inputs["Scale"].default_value=stretch
    t.links.new(co.outputs["Object"],mp.inputs[0]); t.links.new(mp.outputs[0],n.inputs["Vector"])
    bp=t.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value=amount; bp.inputs["Distance"].default_value=.004
    t.links.new(n.outputs[0],bp.inputs["Height"]); t.links.new(bp.outputs[0],b.inputs["Normal"]); return m
BLACK=mat("glassblack",(4,6,8),Roughness=.06,Coat_Weight=1.0,Coat_Roughness=.02)
DARK=mat("darkglass",(3,4,6),Roughness=.10)
DARK.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value=.16
HOLE=mat("hole",(1,1,2),Roughness=.35)
BARREL=mat("barrel",(8,9,12),Roughness=.42)
GLASS=mat("lens",(3,5,12),Roughness=.0,Coat_Weight=1.0,Coat_Roughness=0.0,IOR=1.8)
GLASS.node_tree.nodes["Principled BSDF"].inputs["Thin Film Thickness"].default_value=430
GLASS.node_tree.nodes["Principled BSDF"].inputs["Thin Film IOR"].default_value=1.9
FLASH=mat("flash",(250,232,196),Roughness=.25,Coat_Weight=1.0)
RIM=mat("rim",(26,31,38),Metallic=.7,Roughness=.38)
STEEL=mat("steel",(196,200,204),Metallic=1.0,Roughness=.16)
def body(name,back,frame,rough=.30,frough=.20):
    b=grain(mat(name+"b",back,Roughness=rough,Coat_Weight=.35,Coat_Roughness=.22,Metallic=.25),260,.10)
    f=grain(mat(name+"f",frame,Metallic=1.0,Roughness=frough),40,.12,(1,.04,1))
    p=mat(name+"p",back,Roughness=.12,Coat_Weight=1.0,Coat_Roughness=.03,Metallic=.25)
    return b,f,p
def screen():
    m=bpy.data.materials.new("screen"); m.use_nodes=True; t=m.node_tree; b=t.nodes["Principled BSDF"]
    i=t.nodes.new("ShaderNodeTexImage"); i.image=bpy.data.images.load(HERE+"/wall.png")
    b.inputs["Base Color"].default_value=(0,0,0,1); b.inputs["Roughness"].default_value=.6; b.inputs["Specular IOR Level"].default_value=.15
    t.links.new(i.outputs[0],b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value=1.9
    return m

# ---------- geometry
def outline(w,h,r,n=20,p=2.35):
    # corners slightly squarer than a circle, like the real ones
    pts=[]
    for cx,cy,a0 in ((w/2-r,h/2-r,0),(-w/2+r,h/2-r,90),(-w/2+r,-h/2+r,180),(w/2-r,-h/2+r,270)):
        for i in range(n+1):
            a=math.radians(a0+90*i/n); c,s=math.cos(a),math.sin(a)
            pts.append((cx+r*math.copysign(abs(c)**(2/p),c),cy+r*math.copysign(abs(s)**(2/p),s)))
    return pts
def loft(name,w,h,r,prof,m,parent,at=(0,0,0),n=20,p=2.35,sharp=35):
    v=[];f=[]
    N=4*(n+1)
    for ins,z in prof:
        v+= [(x,y,z) for x,y in outline(w-2*ins,h-2*ins,max(.002,r-ins),n,p)]
    for k in range(len(prof)-1):
        for i in range(N):
            j=(i+1)%N; f.append((k*N+i,k*N+j,(k+1)*N+j,(k+1)*N+i))
    f.append(tuple(range((len(prof)-1)*N,len(prof)*N))); f.append(tuple(reversed(range(N))))
    me=bpy.data.meshes.new(name); me.from_pydata(v,[],f); me.update(); 
    me.polygons.foreach_set("use_smooth",[True]*len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(sharp))
    o=bpy.data.objects.new(name,me); S.collection.objects.link(o); o.parent=parent; o.location=at; me.materials.append(m); return o
def arc(ins0,z0,ins1,z1,n=7):
    # quarter-round from vertical side (ins0,z0) to flat top (ins1,z1)
    return [(ins0+(ins1-ins0)*(1-math.cos(math.pi/2*i/n)),z0+(z1-z0)*math.sin(math.pi/2*i/n)) for i in range(n+1)]
def disc(name,r,prof,m,parent,at,n=20): return loft(name,2*r,2*r,r,prof,m,parent,at,n,2.0)
def dome(r,rise,m,parent,at):
    return disc("dome",r,[(r*(1-math.cos(a)),rise*math.sin(a)) for a in [math.pi/2*i/12 for i in range(12)]]+[(r*.985,rise)],m,parent,at)
def lens(parent,x,y,z,r,ring,h=.16):
    disc("ring",r,[(0,0)]+arc(0,h-.05,.05,h)+[(r*.09,h),(r*.12,h-.05)],ring,parent,(x,y,z),24)
    g=h-.012
    disc("glass",r*.905,[(0,0),(0,g)],DARK,parent,(x,y,z),32)
    # the glass barrel: fine rings stepping in towards the lens
    for k,(rr,mm) in enumerate(((.74,RIM),(.725,BARREL),(.62,RIM),(.605,HOLE),(.52,BARREL),(.47,HOLE))):
        disc("step",r*rr,[(0,0),(0,.0015*(k+1))],mm,parent,(x,y,z+g),32)
    dome(r*.45,r*.13,GLASS,parent,(x,y,z+g+.009))
def phone(name,w,h,d,r,mats,flat=.05):
    root=bpy.data.objects.new(name,None); S.collection.objects.link(root)
    b,f,p=mats
    e=d/2
    # frame: flat side with small rounded edges
    loft("frame",w,h,r,[(.16,-e+.012)]+[(.16-.16*math.sin(math.pi/2*i/8),-e+.012+.13*(1-math.cos(math.pi/2*i/8))) for i in range(1,9)]+
         [(.16*(1-math.cos(math.pi/2*i/8)),e-.142+.13*math.sin(math.pi/2*i/8)) for i in range(0,9)],f,root)
    loft("back",w-.24,h-.24,r-.12,[(0,e-.10),(0,e-.012)]+arc(0,e-.012,.05,e+.012),b,root)
    loft("front",w-.20,h-.20,r-.10,[(0,-e+.10),(0,-e+.01),(.012,-e-.004),(.05,-e-.012)],BLACK,root)
    # antenna lines
    band=mat(name+"band",(90,90,90),Roughness=.5)
    band.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value=tuple(c*.45 for c in f.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value[:3])+(1,)
    for sx in (-1,1):
        for y in (h/2-1.75,-h/2+1.75):
            loft("band",.02,.075,.004,[(0,-e+.16),(0,e-.16)],band,root,(sx*(w/2-.0075),y,0),2)
    # keys
    for sx,y,l in ((1,2.1,1.75),(-1,2.9,1.0),(-1,1.55,1.0)):
        o=loft("key",l,.30,.15,[(0,0)]+arc(0,.03,.03,.055,4),f,root,(sx*(w/2-.005),y,0),10,2.0)
        o.rotation_euler=Euler((0,math.radians(90*sx),0)) if False else Matrix(((0,0,sx),(1,0,0),(0,sx,0))).to_euler()
    return root,e
def pro17(name,mats):
    # one-piece aluminium body, a camera bar across its whole width, a glass panel below it
    w,h,d=7.19,15.0,.875
    b,f,p,g=mats
    root,e=phone(name,w,h,d,1.18,(b,f,p))
    top=e+.012; bw,bh=w-.44,4.05; at=(0,h/2-.24-bh/2,top)
    loft("bar",bw,bh,1.02,[(-.16,-.01),(-.10,.012),(-.05,.05),(-.02,.10)]+arc(0,.14,.11,.23,9),b,root,at,28)
    z=top+.23; cx=-bw/2+.36
    r_=.80; q=.90
    for x,y in ((cx+r_,q),(cx+r_,-q),(cx+r_+1.62,0)): lens(root,x,at[1]+y,z,r_,f)
    fx=bw/2-.92
    disc("flash",.29,[(0,0),(0,.012)],FLASH,root,(fx,at[1]+1.02,z)); dome(.25,.035,mat("fl17",(255,244,222),Roughness=.2,Transmission_Weight=.5),root,(fx,at[1]+1.02,z+.012))
    disc("lidar",.29,[(0,0),(0,.012)],BLACK,root,(fx,at[1]-1.02,z)); disc("mic",.06,[(0,0),(0,.004)],HOLE,root,(fx,at[1],z))
    # glass panel, a hair proud of the metal
    pw,ph=w-.80,h-bh-1.05
    loft("seam",pw+.05,ph+.05,.93,[(0,0),(0,.0015)],HOLE,root,(0,-h/2+.40+ph/2,top),24)
    loft("panel",pw,ph,.905,[(0,-.02),(0,.006)]+arc(0,.006,.02,.018,4),g,root,(0,-h/2+.40+ph/2,top),24)
    return root
def ring(name,mats):
    w,h,d=7.4,16.0,.80
    root,e=phone(name,w,h,d,.95,mats); b,f,p=mats
    at=(0,h/2-3.15,e); R=2.55
    disc("step",R+.13,[(-.08,0),(0,.03)]+arc(0,.05,.08,.10),b,root,at,40)
    # knurled ring
    n=160; v=[];fa=[]
    o=disc("ring",R,[(0,.08)]+arc(0,.20,.07,.27)+[(.20,.27),(.24,.23)],f,root,at,44)
    for i in range(n):
        a=2*math.pi*i/n; k=loft("knurl",.035,.10,.012,[(0,0),(.006,.02)],f,root,(at[0]+(R+.0)*math.cos(a),at[1]+(R)*math.sin(a),at[2]+.15),2)
        k.matrix_local=Matrix.Translation((at[0]+(R-.005)*math.cos(a),at[1]+(R-.005)*math.sin(a),at[2]+.145))@Matrix.Rotation(a,4,'Z')@Matrix.Rotation(math.pi/2,4,'Y')
    disc("cover",R-.22,[(0,.08),(0,.225)]+arc(0,.225,.03,.24,3),BLACK,root,at,44)
    for x,y,r in ((-.92,.92,.78),(.92,.92,.78),(-.92,-.92,.78),(.92,-.92,.78)): lens(root,at[0]+x,at[1]+y,at[2]+.235,r,BARREL,.05)
    disc("dot",.13,[(0,0),(0,.006)],FLASH,root,(at[0],at[1]+1.95,at[2]+.24))
    disc("flash",.27,[(0,0),(0,.02)],FLASH,root,(w/2-.95,h/2-.85,e+.012))
    return root
def slab(name,mats):
    w,h,d=7.3,15.4,.82
    root,e=phone(name,w,h,d,1.05,mats)
    # lit screen: a plane with the wallpaper just over the front glass
    sw,sh=w-.50,h-.50; pts=outline(sw,sh,.86,24)
    me=bpy.data.meshes.new("screen"); me.from_pydata([(x,y,0) for x,y in pts],[],[tuple(reversed(range(len(pts))))]); uv=me.uv_layers.new()
    for l in me.loops: x,y,_=me.vertices[l.vertex_index].co; uv.data[l.index].uv=(.5-x/sw,.5+y/sh)
    me.materials.append(screen()); o=bpy.data.objects.new("screen",me); S.collection.objects.link(o); o.parent=root; o.location=(0,0,-e-.014)
    i=loft("island",1.95,.56,.28,[(0,0),(0,.003)],HOLE,root,(0,h/2-.78,-e-.018),16,2.0)
    disc("cam",.13,[(0,0),(0,.004)],GLASS,root,(-.62,h/2-.78,-e-.022))
    return root

# ---------- light
def area(name,loc,target,size,power,color=(1,1,1),sy=None):
    l=bpy.data.lights.new(name,"AREA"); l.energy=power; l.color=color; l.size=size
    if sy: l.shape="RECTANGLE"; l.size_y=sy
    o=bpy.data.objects.new(name,l); S.collection.objects.link(o); o.location=loc
    o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); o.visible_camera=False; return o
def studio():
    w=bpy.data.worlds.new("w"); S.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(.05,.12,.16,1); w.node_tree.nodes["Background"].inputs[1].default_value=.35
    coral=(1,.33,.24); cool=(.72,.90,1)
    area("key",(-20,20,30),(0,2,0),9,15000,(1,.97,.95),26)
    area("strip",(20,8,20),(0,1,0),3,7000,cool,30)
    area("top",(0,28,12),(0,0,0),22,8000,cool,6)
    area("fill",(6,-22,26),(0,-2,0),20,2600,(1,.80,.74),8)
    # the sun behind them
    area("sunL",(-13,0,-11),(0,0,0),8,11000,coral,24); area("sunR",(13,0,-11),(0,0,0),8,11000,coral,24); area("sunU",(0,16,-12),(0,2,0),18,6000,(1,.55,.45),6)
def camera(dist=62,lens_=85,y=0):
    c=bpy.data.cameras.new("c"); o=bpy.data.objects.new("c",c); S.collection.objects.link(o); o.location=(0,y,dist); c.lens=lens_; S.camera=o; return o
def settings(w,h,samples):
    S.render.engine="CYCLES"; S.cycles.device="CPU"; S.cycles.samples=samples; S.cycles.use_denoising=True; S.cycles.denoiser="OPENIMAGEDENOISE"
    S.cycles.use_adaptive_sampling=True; S.cycles.adaptive_threshold=.03; S.cycles.max_bounces=6; S.cycles.sample_clamp_indirect=4
    S.render.resolution_x=w; S.render.resolution_y=h; S.render.film_transparent=True; S.render.use_persistent_data=True
    S.view_settings.view_transform="AgX"; S.view_settings.look="AgX - Punchy"; S.view_settings.exposure=0.0
    S.render.image_settings.file_format="PNG"; S.render.image_settings.color_mode="RGBA"
PETROL=body("petrol",(34,104,124),(120,168,180)); PEARL=body("pearl",(232,222,214),(222,206,196))

_b=grain(mat("wine",(86,12,30),Roughness=.33,Metallic=.88),300,.16)
_f=grain(mat("winef",(100,16,36),Metallic=1.0,Roughness=.24),40,.10,(1,.04,1))
_g=mat("wineg",(80,13,30),Roughness=.36,Metallic=.35,Coat_Weight=.5,Coat_Roughness=.25)
WINE=(_b,_f,_b,_g)
