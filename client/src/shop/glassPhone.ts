/**
 * The hero: a drop of liquid glass that pours into the shape of a phone and
 * bends the peacock colours flowing behind it. One fragment shader, no 3D
 * library. Resolution drops by itself on slower phones.
 */
const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";

const FRAG = `
precision highp float;
uniform vec2 uRes;uniform float uT;uniform float uMorph;uniform vec2 uTilt;uniform vec3 uPlace;uniform float uScroll;
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c);}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 field(vec2 p){
  float t=uT*.16;
  p*=.8;
  for(int i=1;i<4;i++){float f=float(i);p+=vec2(.62/f*sin(f*1.35*p.y+t*1.3+f*1.7),.55/f*cos(f*1.2*p.x-t+f*2.1));}
  float a=.5+.5*sin(p.x*1.5+p.y*.7);
  float b=.5+.5*sin(p.y*1.8-p.x*.6+1.2);
  float c=.5+.5*sin(p.x*2.1+p.y*2.3+t);
  vec3 col=mix(vec3(.008,.085,.10),vec3(0.,.36,.38),smoothstep(.1,.95,a));
  col=mix(col,vec3(.10,.13,.72),smoothstep(.42,1.,b)*.85);
  col=mix(col,vec3(.02,.74,.52),smoothstep(.45,1.,a*c)*.75);
  col+=vec3(.95,.48,.16)*pow(smoothstep(.55,1.,b*c),3.)*.75;
  return col;
}
float slab(vec3 p,vec3 h,float r,float e){
  vec2 q=abs(p.xy)-(h.xy-r);
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  vec2 w=vec2(d,abs(p.z)-h.z);
  return min(max(w.x,w.y),0.)+length(max(w,0.))-e;
}
float lens(vec3 p,vec2 c,float r){
  p.xy-=c;
  vec2 w=vec2(length(p.xy)-r,abs(p.z-.13)-.035);
  return min(max(w.x,w.y),0.)+length(max(w,0.))-.018;
}
float map(vec3 p){
  float blob=length(p*vec3(1.,.86,1.))-.72-.07*sin(p.x*5.+uT*1.4)*sin(p.y*4.-uT)*sin(p.z*4.+uT*.8);
  float ph=slab(p,vec3(.55,1.14,.055),.2,.045);
  float l=min(min(lens(p,vec2(.27,.82),.115),lens(p,vec2(.27,.5),.115)),lens(p,vec2(-.02,.66),.1));
  ph=smin(ph,l,.05);
  float d=mix(blob,ph,uMorph);
  float s=uT*.55;
  vec3 a=vec3(-.95+.06*cos(s),.62+.1*sin(s*1.3),.25*sin(s));
  vec3 b=vec3(.93+.05*cos(s*.8+1.),-.78+.12*sin(s),.3*cos(s));
  vec3 e=vec3(-.86+.05*sin(s*.7+2.),-.98+.08*cos(s),.2);
  float dr=min(min(length(p-a)-.13,length(p-b)-.19),length(p-e)-.085);
  return smin(d,dr,mix(.4,.12,uMorph));
}
vec3 nor(vec3 p){vec2 e=vec2(.0035,-.0035);return normalize(e.xyy*map(p+e.xyy)+e.yyx*map(p+e.yyx)+e.yxy*map(p+e.yxy)+e.xxx*map(p+e.xxx));}
void main(){
  vec2 uv=(gl_FragCoord.xy*2.-uRes)/min(uRes.x,uRes.y);
  vec2 q=(uv-uPlace.xy)/uPlace.z;
  vec3 col=field(uv);
  float fall=1.-smoothstep(.2,2.1,length(q*vec2(1.,.75)));
  col*=.62+.5*fall;
  if(abs(q.x)<1.55&&abs(q.y)<1.75){
    mat3 M;
    float ay=-.42+.2*sin(uT*.35)+uTilt.x*.55+uScroll*1.5,ax=.16+.08*sin(uT*.28)-uTilt.y*.4+uScroll*.35;
    vec3 ro=vec3(q*.86,3.2),rd=normalize(vec3(q*.075,-1.));
    float az=.2+.05*sin(uT*.22);
    ro.yz=rot(ax)*ro.yz;rd.yz=rot(ax)*rd.yz;
    ro.xz=rot(ay)*ro.xz;rd.xz=rot(ay)*rd.xz;
    ro.xy=rot(az)*ro.xy;rd.xy=rot(az)*rd.xy;
    float t=1.4,d=1.,near=9.,px=2.4/(min(uRes.x,uRes.y)*uPlace.z);
    for(int i=0;i<44;i++){d=map(ro+rd*t);near=min(near,d);if(d<.002||t>5.2)break;t+=d*.86;}
    vec3 out1=col*(1.-.38*exp(-max(near,0.)*7.))+vec3(.05,.5,.45)*exp(-max(near,0.)*20.)*.35;
    if(d<px*1.6){
      vec3 p=ro+rd*t,n=nor(p);
      float nv=clamp(dot(n,-rd),0.,1.);
      vec3 v=n;
      v.xy=rot(-az)*v.xy;v.xz=rot(-ay)*v.xz;v.yz=rot(-ax)*v.yz;
      float edge=pow(1.-nv,2.);
      vec2 dome=p.xy*vec2(.62,.4)*uMorph;
      vec2 bend=v.xy*(.5+.9*edge)+dome;
      vec2 c0=uv*.55-bend*1.35+vec2(.35,-.2);
      vec3 g=vec3(field(c0+.07).r,field(c0).g,field(c0-.07).b);
      vec3 back=field(uv*1.5+bend*1.8+1.7);
      g=mix(g,back,.42)*1.55+.03;
      vec3 film=.5+.5*cos(6.2831*(vec3(.02,.34,.62)+nv*1.15+p.y*.32+p.x*.25+uT*.03));
      film=mix(film,vec3(.1,.9,.75),.3);
      g+=film*(.13+.6*edge);
      float rim=1.-smoothstep(0.,.13,min(.55-abs(p.x),1.14-abs(p.y)));
      g+=(film*.35+.16)*rim*uMorph*step(.0,p.z);
      vec3 L=normalize(vec3(-.5,.8,.75)),L2=normalize(vec3(.75,-.35,.6));
      vec3 H=normalize(L+vec3(0.,0.,1.)),H2=normalize(L2+vec3(0.,0.,1.));
      g+=vec3(1.)*pow(max(dot(v,H),0.),90.)*1.1;
      g+=vec3(.7,1.,.95)*pow(max(dot(v,H2),0.),36.)*.38;
      g+=vec3(.85,1.,.98)*pow(1.-nv,5.)*.65;
      float band=smoothstep(.0,.05,abs(fract(p.x*.42+p.y*.3+uT*.035)-.5)-.36);
      g+=band*vec3(.75,1.,.97)*.13*uMorph;
      float cam=min(min(length(p.xy-vec2(.27,.82)),length(p.xy-vec2(.27,.5))),length(p.xy-vec2(-.02,.66)));
      float on=uMorph*step(.1,p.z);
      g=mix(g,vec3(.004,.03,.045)+film*.12*smoothstep(.1,.0,cam),on*smoothstep(.098,.082,cam)*.9);
      g+=on*vec3(.8,1.,1.)*smoothstep(.03,.0,length(vec2(cam-.045,0.)))*.05;
      col=mix(g,out1,smoothstep(px*.5,px*1.6,d));
    }else{
      col=out1;
    }
  }
  col=col/(1.+max(max(col.r,col.g),col.b)*.12);
  col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;
  gl_FragColor=vec4(col,1.);
}`;

export function startGlassPhone(canvas: HTMLCanvasElement, onReady: () => void): (() => void) | null {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("[shop] hero shader", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { res: at("uRes"), t: at("uT"), morph: at("uMorph"), tilt: at("uTilt"), place: at("uPlace"), scroll: at("uScroll") };

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let scale = Math.min(devicePixelRatio || 1, 1.5);
  let frame = 0;
  let visible = true;
  let first = 0;
  let last = 0;
  let slow = 0;
  const want = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };

  function draw(now: number) {
    const w = Math.max(1, Math.round(canvas.clientWidth * scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl!.viewport(0, 0, w, h);
    }
    tilt.x += (want.x - tilt.x) * 0.06;
    tilt.y += (want.y - tilt.y) * 0.06;
    const age = (now - first) / 1000;
    const m = still ? 1 : Math.min(1, Math.max(0, (age - 0.45) / 1.7));
    const eased = 1 - Math.pow(1 - m, 4);
    const wide = w / h > 1.05;
    gl!.uniform2f(u.res, w, h);
    gl!.uniform1f(u.t, still ? 6 : age + 6);
    gl!.uniform1f(u.morph, eased);
    gl!.uniform2f(u.tilt, tilt.x, tilt.y);
    gl!.uniform1f(u.scroll, still ? 0 : Math.min(1, scrollY / Math.max(1, canvas.clientHeight)));
    if (wide) gl!.uniform3f(u.place, (w / h) * 0.46, 0.04, 0.62);
    else gl!.uniform3f(u.place, 0.1, (h / w) * 0.41, 0.66);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  function loop(now: number) {
    frame = 0;
    if (!visible) return;
    if (!first) {
      first = now;
      onReady();
    }
    // Too slow for this phone: fewer pixels, same picture.
    if (last && now - last > 30 && now - last < 400) slow += 1;
    else slow = Math.max(0, slow - 0.5);
    if (slow > 10 && scale > 0.45) {
      scale *= 0.78;
      slow = 0;
    }
    last = now;
    draw(now);
    if (!still) frame = requestAnimationFrame(loop);
  }
  const wake = () => {
    last = 0;
    if (!frame && visible && !document.hidden) frame = requestAnimationFrame(loop);
  };

  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  });
  seen.observe(canvas);
  const onMove = (e: PointerEvent) => {
    want.x = (e.clientX / innerWidth) * 2 - 1;
    want.y = (e.clientY / innerHeight) * 2 - 1;
  };
  const onTilt = (e: DeviceOrientationEvent) => {
    if (e.gamma == null || e.beta == null) return;
    want.x = Math.max(-1, Math.min(1, e.gamma / 32));
    want.y = Math.max(-1, Math.min(1, (e.beta - 45) / 40));
  };
  const onLost = (e: Event) => e.preventDefault();
  addEventListener("pointermove", onMove, { passive: true });
  addEventListener("deviceorientation", onTilt);
  addEventListener("resize", wake);
  document.addEventListener("visibilitychange", wake);
  canvas.addEventListener("webglcontextlost", onLost);
  wake();

  return () => {
    visible = false;
    cancelAnimationFrame(frame);
    seen.disconnect();
    removeEventListener("pointermove", onMove);
    removeEventListener("deviceorientation", onTilt);
    removeEventListener("resize", wake);
    document.removeEventListener("visibilitychange", wake);
    canvas.removeEventListener("webglcontextlost", onLost);
  };
}
