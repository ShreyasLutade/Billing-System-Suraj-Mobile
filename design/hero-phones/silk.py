# Satin for phones without a photo: grey, tinted in the browser. silk.py <out.png> <samples> <bending stiffness> <width>
import bpy, sys, math, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
NX,NY=170,220; W,H=7.4,9.6
x,y=np.meshgrid(np.linspace(-W/2,W/2,NX),np.linspace(-H/2,H/2,NY))
a=.95; u=x*math.cos(a)+y*math.sin(a); v=-x*math.sin(a)+y*math.cos(a)
rng=np.random.default_rng(4)
q=float(sys.argv[7]); z=.09*np.sin(u*q+1.3*np.sin(v*.75+.4)+.5*np.sin(v*1.9))+.06*np.sin(u*q*.58-v*.9+1)+.03*np.sin(u*q*1.7+v*1.4)
me=bpy.data.meshes.new("silk"); idx=np.arange(NX*NY).reshape(NY,NX)
f=np.stack([idx[:-1,:-1],idx[:-1,1:],idx[1:,1:],idx[1:,:-1]],-1).reshape(-1,4)
me.from_pydata(np.stack([x,y,z],-1).reshape(-1,3).tolist(),[],f.tolist()); me.polygons.foreach_set("use_smooth",[True]*len(me.polygons))
o=bpy.data.objects.new("silk",me); S.collection.objects.link(o); bpy.context.view_layer.objects.active=o
# more cloth across the folds than there is room for, so it falls into real folds
o.shape_key_add(name="Basis"); k=o.shape_key_add(name="rest"); grow=float(sys.argv[6])+.16*np.sin(v*.8+1)+.06*np.sin(v*2.1)
ru=u*grow; rest=np.stack([ru*math.cos(a)-v*math.sin(a),ru*math.sin(a)+v*math.cos(a),0*x],-1).reshape(-1)
k.data.foreach_set("co",rest.astype(np.float32)); k.value=0
pin=o.vertex_groups.new(name="pin"); edge=np.concatenate([idx[0],idx[-1],idx[:,0],idx[:,-1]]); pin.add([int(e) for e in set(edge.tolist())],1,"REPLACE")
cl=o.modifiers.new("cloth","CLOTH"); c=cl.settings; c.quality=6; c.mass=.2; c.tension_stiffness=c.compression_stiffness=18; c.shear_stiffness=8; c.bending_stiffness=float(sys.argv[3]); c.air_damping=2
c.rest_shape_key=k; c.vertex_group_mass="pin"; cl.collision_settings.use_collision=False
S.gravity=(0,0,0); LAST=70; cl.point_cache.frame_end=LAST
S.frame_start=1; S.frame_end=LAST
for fr in range(1,LAST+1): S.frame_set(fr)
sm=o.modifiers.new('sm','SMOOTH'); sm.factor=.5; sm.iterations=int(sys.argv[5]) if len(sys.argv)>5 else 4
sub=o.modifiers.new("sub","SUBSURF"); sub.render_levels=2
m=bpy.data.materials.new("satin"); m.use_nodes=True; b=m.node_tree.nodes["Principled BSDF"]
for k,val in {"Base Color":(.60,.60,.60,1),"Metallic":.6,"Roughness":.27,"Sheen Weight":.9,"Sheen Roughness":.35}.items(): b.inputs[k].default_value=val
# fine threads along the cloth: crisp up close, gone at card size
N=m.node_tree.nodes; K=m.node_tree.links; tc=N.new("ShaderNodeTexCoord"); bumps=None
for rot,strength in ((.95,.10),(.95+math.pi/2,.05)):
    mp=N.new("ShaderNodeMapping"); mp.inputs["Rotation"].default_value=(0,0,rot); mp.inputs["Scale"].default_value=(9,420,1)
    nz=N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value=1.0; nz.inputs["Detail"].default_value=3
    bp=N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value=strength; bp.inputs["Distance"].default_value=.012
    K.new(tc.outputs["UV"],mp.inputs[0]); K.new(mp.outputs[0],nz.inputs["Vector"]); K.new(nz.outputs[0],bp.inputs["Height"])
    if bumps: K.new(bumps.outputs[0],bp.inputs["Normal"])
    bumps=bp
K.new(bumps.outputs[0],b.inputs["Normal"])
uv=me.uv_layers.new(); li=np.empty(len(me.loops),dtype=np.int32); me.loops.foreach_get("vertex_index",li)
uv.data.foreach_set("uv",np.stack([x.reshape(-1)[li],y.reshape(-1)[li]],-1).astype(np.float32).reshape(-1))
me.materials.append(m)
from mathutils import Vector
def area(loc,size,power,sy):
    l=bpy.data.lights.new("a","AREA"); l.energy=power; l.shape="RECTANGLE"; l.size=size; l.size_y=sy; o=bpy.data.objects.new("a",l); S.collection.objects.link(o); o.location=loc; o.rotation_euler=(-Vector(loc)).to_track_quat('-Z','Y').to_euler()
area((-15,10,10),4,5200,16); area((9,-6,5),2.5,620,9)
w=bpy.data.worlds.new("w"); S.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(1,1,1,1); w.node_tree.nodes["Background"].inputs[1].default_value=.14
c=bpy.data.cameras.new("c"); co=bpy.data.objects.new("c",c); S.collection.objects.link(co); co.location=(0,0,14); c.lens=80; S.camera=co
S.render.engine="CYCLES"; S.cycles.samples=int(sys.argv[2]); S.cycles.use_denoising=True; S.render.resolution_x=int(sys.argv[4]); S.render.resolution_y=int(int(sys.argv[4])*1.2835)
S.view_settings.view_transform="Standard"; S.render.image_settings.color_mode="BW"; S.render.image_settings.color_depth="16"; S.render.filepath=sys.argv[1]; bpy.ops.render.render(write_still=True)
