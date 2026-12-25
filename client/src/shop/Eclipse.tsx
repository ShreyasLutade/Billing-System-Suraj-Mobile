import { useEffect, useRef, type RefObject } from "react";
import type { MotionValue } from "framer-motion";

const VERTEX = `attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;

/**
 * Night sky with the sun behind the phones. As p goes 0 → 1 the sun grows past
 * them and the sky turns into the page's daylight colour.
 */
const FRAGMENT = `
precision highp float;
uniform vec2 res, sun, lean;
uniform float unit, t, p, wake;

float hash(vec2 v){ v=fract(v*vec2(123.34,456.21)); v+=dot(v,v+45.32); return fract(v.x*v.y); }
float noise(vec2 v){
  vec2 i=floor(v), f=fract(v); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 v){ float s=0.,a=.55; for(int i=0;i<3;i++){ s+=a*noise(v); v=v*2.03+7.1; a*=.5; } return s; }

void main(){
  vec2 px=gl_FragCoord.xy;
  float h=px.y/res.y;
  vec2 v=(px-sun)/unit - lean*.06;
  float d=length(v);
  vec2 dir=v/max(d,.001);

  float grow=p*p;
  float R=mix(.18,.74,wake)*(1.+grow*3.4);

  // Night: deep petrol, warmer towards the horizon.
  vec3 night=mix(vec3(.018,.190,.245),vec3(.004,.062,.090),smoothstep(0.,.85,h));
  night+=vec3(.26,.07,.07)*exp(-h*7.)*wake;
  vec2 cell=floor(px/26.), at=fract(px/26.)-.5;
  vec2 spot=vec2(hash(cell),hash(cell+7.))*.7-.35;
  float star=step(.80,hash(cell+3.))*smoothstep(.055,.0,length(at-spot))*smoothstep(.35,.9,h);
  night+=star*.6*(.6+.4*sin(t*1.3+hash(cell)*40.))*(1.-p);

  // Corona: uneven streamers that drift slowly.
  float streams=fbm(dir*2.4+vec2(t*.035,-t*.02));
  float fine=fbm(dir*9.+vec2(-t*.05,t*.03));
  float out_=max(d-R,0.);
  float reach=mix(3.2,1.25,streams*wake);
  float corona=exp(-out_*reach*2.1)*(.28+.95*streams*streams+.28*fine);
  float ring=exp(-abs(d-R)*26.)*.9;
  float bloom=exp(-out_*2.3)*.30;

  vec3 coral=vec3(1.,.36,.30), blush=vec3(1.,.74,.68), white=vec3(1.,.965,.95);
  vec3 col=night;
  col+=coral*bloom*wake;
  col+=mix(coral,blush,exp(-out_*5.))*corona*wake;

  float disc=smoothstep(R+.012,R-.012,d);
  float up=clamp(v.y/R*.5+.5,0.,1.);
  vec3 face=mix(vec3(1.,.33,.28),mix(blush,white,smoothstep(.45,1.,up)),smoothstep(-.05,.8,up));
  col=mix(col,face,disc*wake);
  col+=white*ring*wake*.6;

  // One thin flare across the lens.
  col+=blush*exp(-abs(v.y)*70.)*exp(-abs(v.x)*1.1)*.22*wake*(1.-p);

  vec3 dawn=mix(vec3(1.,.70,.64),vec3(.72,.85,.90),smoothstep(.1,.85,h));
  vec3 day=vec3(.918,.949,.961);
  col=mix(col,dawn,smoothstep(.28,.72,p));
  col=mix(col,day,smoothstep(.62,.98,p));
  col+=(hash(px+fract(t))-.5)*.016;
  gl_FragColor=vec4(col,1.);
}`;

/** Where the sun stands in the phones' picture (from its top), and its scale. */
const SUN_AT = 0.36;
const SUN_SIZE = 0.56;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

const nextFrame = () => new Promise(requestAnimationFrame);

/** Starts the sky and returns how to stop it, or nothing if it cannot be drawn. */
async function startSky(
  canvas: HTMLCanvasElement,
  behind: RefObject<HTMLElement>,
  progress: MotionValue<number>,
  isLit: () => boolean,
  cancelled: () => boolean,
) {
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return;
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vertex || !fragment || !program) return;
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  // Asking for the result too early would freeze the page while it compiles.
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  while (parallel && !cancelled() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
    await nextFrame();
  }
  if (cancelled()) return;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    res: at("res"), sun: at("sun"), lean: at("lean"), unit: at("unit"), t: at("t"), p: at("p"), wake: at("wake"),
  };

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Soft light needs few pixels; this keeps budget phones smooth.
  let quality = Math.min(window.devicePixelRatio || 1, 1.25);
  let frame = 0;
  let visible = true;
  let slow = 0;
  let last = 0;
  // Own clock: a late frame slows the sunrise down instead of skipping ahead.
  let seconds = 0;
  let risen = 0;
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };

  const resize = () => {
    canvas.width = Math.round(canvas.clientWidth * quality);
    canvas.height = Math.round(canvas.clientHeight * quality);
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const paint = (now: number) => {
    frame = 0;
    const phone = behind.current;
    if (!phone) return;
    // Too many slow frames: draw fewer pixels.
    if (!calm && last && now - last > 34 && (slow += 1) > 12 && quality > 0.6) {
      quality *= 0.75;
      slow = 0;
      resize();
    }
    const step = last ? Math.min(now - last, 34) / 1000 : 0;
    last = now;
    seconds += step;
    if (isLit()) risen = Math.min(1, risen + step / 2.2);
    const wake = calm ? 1 : 1 - Math.pow(1 - risen, 3);
    lean.x += (lean.toX - lean.x) * 0.05;
    lean.y += (lean.toY - lean.y) * 0.05;
    const w = phone.offsetWidth;
    const x = phone.offsetLeft + w / 2;
    const y = phone.offsetTop + phone.offsetHeight * SUN_AT;
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform2f(u.sun, x * quality, canvas.height - y * quality);
    gl.uniform2f(u.lean, lean.x, lean.y);
    gl.uniform1f(u.unit, w * SUN_SIZE * quality);
    gl.uniform1f(u.t, calm ? 8 : seconds);
    gl.uniform1f(u.p, progress.get());
    gl.uniform1f(u.wake, wake);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (visible && !calm) frame = requestAnimationFrame(paint);
  };
  const wakeUp = () => {
    last = 0;
    if (!frame) frame = requestAnimationFrame(paint);
  };

  resize();
  wakeUp();
  const onResize = () => {
    resize();
    wakeUp();
  };
  const onPointer = (event: PointerEvent) => {
    lean.toX = (event.clientX / window.innerWidth) * 2 - 1;
    lean.toY = 1 - (event.clientY / window.innerHeight) * 2;
  };
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wakeUp();
  });
  seen.observe(canvas);
  const stopFollowing = calm ? progress.on("change", wakeUp) : undefined;
  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onPointer, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    seen.disconnect();
    stopFollowing?.();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointer);
  };
}

/**
 * `behind`: the phones the sun stands behind; `progress`: 0 night → 1 day.
 * `onReady` is called once the sky can be drawn (true) or never will be
 * (false); the sun comes up when `lit` turns true.
 */
export function Eclipse({
  behind,
  progress,
  lit,
  onReady,
}: {
  behind: RefObject<HTMLElement>;
  progress: MotionValue<number>;
  lit: boolean;
  onReady: (drawn: boolean) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const isLit = useRef(lit);
  isLit.current = lit;

  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    void startSky(ref.current!, behind, progress, () => isLit.current, () => gone).then((end) => {
      if (gone) return end?.();
      stop = end;
      onReady(Boolean(end));
    });
    return () => {
      gone = true;
      stop?.();
    };
  }, [behind, progress, onReady]);

  return <canvas ref={ref} className="sx-sky" aria-hidden />;
}
