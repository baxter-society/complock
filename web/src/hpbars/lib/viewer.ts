import type { HpSceneData } from "./scene";

const RAD = Math.PI / 180;

export interface BarFrame {
  x: number;
  y: number;
  s: number;
}

export interface HpViewerCallbacks {
  inset?: () => number;
  editShift?: () => number;
  animating?: () => boolean;
  onTap?: (e: PointerEvent) => void;
  onHover?: (e: PointerEvent | null) => void;
  onFrame?: () => void;
  onPress?: (e: PointerEvent) => boolean;
  onHold?: (e: PointerEvent) => void;
  onRelease?: (e: PointerEvent) => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onReady?: () => void;
  onError?: (err: unknown) => void;
  noWebgl?: boolean;
  spin?: boolean;
}

export interface HpViewerHandle {
  setBar: (src: HTMLCanvasElement, rect: readonly [number, number, number, number]) => void;
  invalidate: () => void;
  reset: () => void;
  barFrame?: () => BarFrame;
  toBar?: (cx: number, cy: number) => [number, number];
  onHero?: (e: PointerEvent) => boolean;
  edit?: (on: boolean, ext?: readonly [number, number, number, number]) => void;
  editing?: () => boolean;
  moving?: () => boolean;
  canvas?: HTMLCanvasElement;
  webgl: boolean;
  destroy: () => void;
}

export type ResolvedSpotScene = HpSceneData & {
  env: HpSceneData["spots"][number]["env"];
  shadow: HpSceneData["spots"][number]["shadow"];
  poster: HpSceneData["spots"][number]["poster"];
  world: HpSceneData["spots"][number]["world"];
  camera: HpSceneData["camera"] & { yaw: number };
};

export function selectSpot(S: HpSceneData, i: number): ResolvedSpotScene {
  const sp = S.spots[i] ?? S.spots[0]!;
  return {
    ...S,
    env: sp.env,
    shadow: sp.shadow,
    poster: sp.poster,
    world: sp.world,
    hero: S.hero ? { ...S.hero, yaw: sp.heroYaw * RAD } : S.hero,
    camera: { ...S.camera, yaw: sp.heroYaw + S.camera.yawFromHero },
  };
}

function m4(): Float32Array {
  return new Float32Array(16);
}

function perspective(o: Float32Array, fovy: number, aspect: number, near: number, far: number) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  o.fill(0);
  o[0] = f / aspect;
  o[5] = f;
  o[10] = (far + near) * nf;
  o[11] = -1;
  o[14] = 2 * far * near * nf;
}

function lookAt(
  o: Float32Array,
  e: Float32Array,
  r: Float32Array,
  u: Float32Array,
  f: Float32Array,
) {
  const e0 = e[0] ?? 0;
  const e1 = e[1] ?? 0;
  const e2 = e[2] ?? 0;
  const r0 = r[0] ?? 0;
  const r1 = r[1] ?? 0;
  const r2 = r[2] ?? 0;
  const u0 = u[0] ?? 0;
  const u1 = u[1] ?? 0;
  const u2 = u[2] ?? 0;
  const f0 = f[0] ?? 0;
  const f1 = f[1] ?? 0;
  const f2 = f[2] ?? 0;

  o[0] = r0;
  o[1] = u0;
  o[2] = -f0;
  o[3] = 0;
  o[4] = r1;
  o[5] = u1;
  o[6] = -f1;
  o[7] = 0;
  o[8] = r2;
  o[9] = u2;
  o[10] = -f2;
  o[11] = 0;
  o[12] = -(r0 * e0 + r1 * e1 + r2 * e2);
  o[13] = -(u0 * e0 + u1 * e1 + u2 * e2);
  o[14] = f0 * e0 + f1 * e1 + f2 * e2;
  o[15] = 1;
}

function mul(o: Float32Array, a: Float32Array, b: Float32Array) {
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      o[j * 4 + i] =
        (a[i] ?? 0) * (b[j * 4] ?? 0) +
        (a[4 + i] ?? 0) * (b[j * 4 + 1] ?? 0) +
        (a[8 + i] ?? 0) * (b[j * 4 + 2] ?? 0) +
        (a[12 + i] ?? 0) * (b[j * 4 + 3] ?? 0);
    }
  }
}

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

const HEAD = "#version 300 es\nprecision highp float;\n";
const SRGB =
  "vec3 toSrgb(vec3 c){c=max(c,0.0);return mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(0.0031308,c));}\n" +
  "vec3 cubeDir(vec3 g){return vec3(g.x,g.z,g.y);}\n";
const TONE = "/*TONE*/";

function toneSrc(c: readonly number[]): string {
  const f = (v: number) => Number(v).toFixed(5);
  const c0 = c[0] ?? 0.15;
  const c1 = c[1] ?? 0.5;
  const c2 = c[2] ?? 0.1;
  const c3 = c[3] ?? 0.2;
  const c4 = c[4] ?? 0.3;
  const c5 = c[5] ?? 4;
  return (
    `vec3 hable(vec3 x){return(x*(${f(c0)}*x+${f(c2 * c1)}))/(x*(${f(c0)}*x+${f(c1)})+${f(c3 * c4)});}\n` +
    `vec3 tone(vec3 x){return hable(x)/hable(vec3(${f(c5)}));}\n`
  );
}

const SKY_VS =
  HEAD +
  "out vec2 vNdc;void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2))*2.0-1.0;vNdc=p;gl_Position=vec4(p,0.0,1.0);}";
const SKY_FS =
  HEAD +
  SRGB +
  TONE +
  "in vec2 vNdc;out vec4 o;uniform samplerCube uCube;uniform vec3 uR,uU,uF,uTan;uniform float uGain;" +
  "void main(){vec3 d=normalize(uF+vNdc.x*uTan.x*uR+(vNdc.y-uTan.z)*uTan.y*uU);o=vec4(toSrgb(tone(textureLod(uCube,cubeDir(d),2.0).rgb*uGain)),1.0);}";

const WORLD_VS =
  HEAD +
  "layout(location=0) in vec3 aPos;layout(location=1) in vec2 aUv;layout(location=2) in vec2 aLm;layout(location=3) in vec4 aColor;" +
  "uniform mat4 uVP;out vec2 vUv,vLm;out vec4 vColor;" +
  "void main(){vUv=aUv;vLm=aLm;vColor=vec4(pow(aColor.rgb,vec3(2.2)),aColor.a);gl_Position=uVP*vec4(aPos,1.0);}";
const WORLD_FS =
  HEAD +
  SRGB +
  TONE +
  "in vec2 vUv,vLm;in vec4 vColor;out vec4 o;uniform sampler2D uTex,uTex2,uLight;uniform vec3 uTint,uTint2;uniform vec4 uP;uniform int uKind;uniform bool uHas2;" +
  "void main(){vec4 t=texture(uTex,vUv);if(uKind==2&&t.a<0.5)discard;" +
  "vec3 a=t.rgb*uTint;if(uHas2)a=mix(a,texture(uTex2,vUv).rgb*uTint2,vColor.a);a*=vColor.rgb;" +
  "vec3 l=texture(uLight,vLm).rgb;l=l*l*uP.x;if(uKind==1)l=vec3(uP.z);" +
  "o=vec4(toSrgb(tone(a*l*uP.y)),uKind==3?t.a:uKind==4?uP.w:1.0);}";

const SHADOW_VS =
  HEAD +
  "uniform mat4 uVP;uniform vec4 uRect;uniform vec4 uPlace;out vec2 vUv;" +
  "void main(){vec2 c=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));vUv=c;vec2 q=uRect.xy+(c-0.5)*uRect.zw;" +
  "q=vec2(q.x*uPlace.z-q.y*uPlace.w,q.x*uPlace.w+q.y*uPlace.z)+uPlace.xy;gl_Position=uVP*vec4(q,1.0,1.0);}";
const SHADOW_FS =
  HEAD +
  "in vec2 vUv;out vec4 o;uniform sampler2D uTex;uniform float uStrength;" +
  "void main(){o=vec4(0.0,0.0,0.0,texture(uTex,vUv).r*uStrength);}";

const HERO_VS =
  HEAD +
  "layout(location=0) in vec3 aPos;layout(location=1) in vec2 aNrm;layout(location=2) in vec2 aUv;layout(location=3) in vec4 aTan;" +
  "uniform mat4 uVP,uModel;uniform mat3 uRot;out vec3 vPos,vN,vT;out vec2 vUv;out float vSign;" +
  "vec3 oct(vec2 e){vec3 v=vec3(e,1.0-abs(e.x)-abs(e.y));float t=max(-v.z,0.0);v.xy+=vec2(v.x>=0.0?-t:t,v.y>=0.0?-t:t);return normalize(v);}" +
  "void main(){vec4 w=uModel*vec4(aPos,1.0);vPos=w.xyz;vN=uRot*oct(aNrm);vT=uRot*oct(aTan.xy);vSign=aTan.z<0.0?-1.0:1.0;vUv=aUv;gl_Position=uVP*w;}";
const HERO_FS =
  HEAD +
  SRGB +
  TONE +
  "in vec3 vPos,vN,vT;in vec2 vUv;in float vSign;out vec4 o;" +
  "uniform sampler2D uColor,uNormal,uOrm;uniform samplerCube uSpec;uniform vec3 uEye,uSh[9],uKeyDir,uKeyColor,uRim;uniform vec3 uLight;uniform vec2 uGloss;" +
  "vec3 sh(vec3 n){vec3 g=vec3(n.x,n.y,n.z);" +
  "return max(uSh[0]+uSh[1]*g.y+uSh[2]*g.z+uSh[3]*g.x+uSh[4]*(g.x*g.y)+uSh[5]*(g.y*g.z)+uSh[6]*(3.0*g.z*g.z-1.0)+uSh[7]*(g.x*g.z)+uSh[8]*(g.x*g.x-g.y*g.y),0.0);}" +
  "vec3 envBrdf(vec3 f0,float r,float nv){vec4 c0=vec4(-1.0,-0.0275,-0.572,0.022),c1=vec4(1.0,0.0425,1.04,-0.04);" +
  "vec4 q=r*c0+c1;float a=min(q.x*q.x,exp2(-9.28*nv))*q.x+q.y;vec2 ab=vec2(-1.04,1.04)*a+q.zw;return f0*ab.x+ab.y;}" +
  "void main(){vec4 base=texture(uColor,vUv);vec3 orm=texture(uOrm,vUv).rgb;" +
  "vec3 nt=texture(uNormal,vUv).xyz*2.0-1.0;vec3 N=normalize(vN),T=normalize(vT-N*dot(N,vT)),B=cross(N,T)*vSign;" +
  "N=normalize(T*nt.x+B*nt.y+N*max(nt.z,0.05));if(!gl_FrontFacing)N=-N;" +
  "vec3 V=normalize(uEye-vPos);float nv=max(dot(N,V),1e-3),r=clamp(orm.g,uGloss.y,1.0),m=orm.b;" +
  "vec3 albedo=base.rgb*(1.0-m),f0=mix(vec3(0.04),base.rgb,m);" +
  "vec3 R=reflect(-V,N);vec3 spec=textureLod(uSpec,cubeDir(R),r*uLight.y).rgb;" +
  "vec3 col=(albedo*sh(N)+spec*envBrdf(f0,r,nv)*uGloss.x)*orm.r;" +
  "vec3 L=uKeyDir,Hh=normalize(L+V);float nl=max(dot(N,L),0.0),nh=max(dot(N,Hh),0.0),a2=r*r*r*r;" +
  "float dd=nh*nh*(a2-1.0)+1.0;float D=a2/(3.14159*dd*dd);float k=(r+1.0)*(r+1.0)/8.0;float G=1.0/((nl*(1.0-k)+k)*(nv*(1.0-k)+k));" +
  "vec3 F=f0+(1.0-f0)*pow(1.0-max(dot(Hh,V),0.0),5.0);" +
  "col+=(albedo/3.14159*uLight.z+D*G*F*0.25*uGloss.x)*uKeyColor*nl*mix(1.0,orm.r,0.5);" +
  "col+=uRim*pow(1.0-nv,5.0)*clamp(dot(N,uKeyDir)*0.6+0.4,0.0,1.0)*orm.r;" +
  "o=vec4(toSrgb(tone(col*uLight.x)),1.0);}";

const BAR_VS =
  HEAD +
  "uniform mat4 uVP;uniform vec3 uA,uRx,uUy;uniform vec4 uRect;out vec2 vUv;" +
  "void main(){vec2 c=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));vUv=c;" +
  "vec2 q=uRect.xy+c*uRect.zw;gl_Position=uVP*vec4(uA+uRx*q.x-uUy*q.y,1.0);}";
const BAR_FS = HEAD + "in vec2 vUv;out vec4 o;uniform sampler2D uTex;void main(){o=texture(uTex,vUv);}";

interface CompiledProgram {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): CompiledProgram {
  const p = gl.createProgram();
  if (!p) throw new Error("Could not create WebGL program");
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type);
    if (!sh) throw new Error("Could not create WebGL shader");
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    let log = gl.getProgramInfoLog(p) ?? "";
    for (const sh of gl.getAttachedShaders(p) ?? []) log += `\n${gl.getShaderInfoLog(sh) ?? ""}`;
    throw new Error(`shader: ${log}`);
  }
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i);
    if (a) u[a.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(p, a.name);
  }
  return { p, u };
}

async function fetchOk(url: string, signal?: AbortSignal): Promise<Response> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

async function bitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap> {
  const r = await fetchOk(url, signal);
  const b = await r.blob();
  return createImageBitmap(b, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
}

async function inflateGzip(resp: Response): Promise<ArrayBuffer> {
  if (!resp.body) throw new Error("Missing response body");
  return new Response(resp.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

const KINDS: Record<string, number> = {
  opaque: 0,
  emissive: 1,
  alphatest: 2,
  overlay: 3,
  glass: 4,
};

function posterOnly(
  el: HTMLElement,
  S: ResolvedSpotScene,
  overlay: boolean,
): HpViewerHandle & { hide: () => void; show: () => void } {
  const c = document.createElement("canvas");
  let src: HTMLCanvasElement | null = null;
  let rect: readonly [number, number, number, number] | null = null;
  let on = true;
  c.className = "hv-bar2d";
  el.appendChild(c);
  if (!overlay) el.classList.add("hv-static");

  function place() {
    if (!src || !on || !rect) return;
    let P: { w: number; h: number; at: number[]; pxPerBarPx: number } | null = S.poster;
    let anchor: readonly [number, number] = S.bar.anchor;
    const r = el.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!P) {
      const z = Math.min(r.width / rect[2], r.height / rect[3]) * 0.9;
      P = { w: r.width, h: r.height, at: [r.width / 2, r.height / 2], pxPerBarPx: z };
      anchor = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2];
    }
    const k = Math.max(r.width / P.w, r.height / P.h);
    const ox = (r.width - P.w * k) / 2;
    const oy = (r.height - P.h * k) / 2;
    const pxPer = P.pxPerBarPx * k;
    const w = rect[2] * pxPer;
    const h = rect[3] * pxPer;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    c.style.left = `${ox + (P.at[0] ?? 0) * k + (rect[0] - anchor[0]) * pxPer}px`;
    c.style.top = `${oy + (P.at[1] ?? 0) * k + (rect[1] - anchor[1]) * pxPer}px`;
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    c.getContext("2d")?.drawImage(src, 0, 0, c.width, c.height);
  }

  const ro = new ResizeObserver(place);
  ro.observe(el);

  return {
    setBar(s, r) {
      src = s;
      rect = r;
      place();
    },
    hide() {
      on = false;
      c.style.display = "none";
    },
    show() {
      on = true;
      c.style.display = "";
      place();
    },
    invalidate() {},
    reset() {},
    webgl: false,
    destroy() {
      ro.disconnect();
      c.remove();
    },
  };
}

export function createViewer(
  el: HTMLElement,
  S: ResolvedSpotScene,
  opts: HpViewerCallbacks = {},
): HpViewerHandle {
  const dir = S.dir || "";
  const reduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const conn = navigator as Navigator & { connection?: { saveData?: boolean } };
  const saveData = Boolean(conn.connection?.saveData);
  const canvas = document.createElement("canvas");
  canvas.className = "hv-canvas";
  const gl =
    !saveData && !opts.noWebgl && S.world && "DecompressionStream" in window
      ? canvas.getContext("webgl2", {
          antialias: true,
          alpha: false,
          depth: true,
          stencil: false,
          premultipliedAlpha: true,
          preserveDrawingBuffer: false,
          powerPreference: "high-performance",
        })
      : null;

  const poster = document.createElement("img");
  poster.className = "hv-poster";
  poster.alt = "";
  poster.decoding = "async";
  if (S.poster) poster.src = dir + S.poster.file;
  el.appendChild(poster);

  if (!gl) {
    const fallback = posterOnly(el, S, false);
    return {
      ...fallback,
      destroy() {
        fallback.destroy();
        poster.remove();
      },
    };
  }

  const glCtx: WebGL2RenderingContext = gl;
  el.appendChild(canvas);
  const flat = posterOnly(el, S, true);

  const C = S.camera;
  const E = S.env;
  const Hh = S.hero;
  const B = S.bar;
  const Wd = S.world;

  const to = { yaw: C.yaw * RAD, pitch: C.pitch * RAD, dist: C.dist };
  const cur = { yaw: to.yaw, pitch: to.pitch, dist: to.dist };
  const edit: { on: boolean; z: number; ext: readonly [number, number, number, number] } = {
    on: false,
    z: 0,
    ext: [70, 60, 130, 110],
  };

  let lim = 0;
  let touched = false;
  let spin = !reduced && opts.spin !== false;
  let spun = 0;
  const navEntry = performance.getEntriesByType
    ? (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)
    : undefined;
  const spinAt = (navEntry ? navEntry.responseStart : 0) + 1300;

  const eye = new Float32Array(3);
  const focus = new Float32Array(3);
  const rx = new Float32Array(3);
  const uy = new Float32Array(3);
  const fw = new Float32Array(3);
  const proj = m4();
  const view = m4();
  const vp = m4();
  const model = m4();
  const rot = new Float32Array(9);
  const res = { w: 0, h: 0, scale: 1, cssW: 0, cssH: 0 };

  interface GlResources {
    ready: boolean;
    sky?: CompiledProgram;
    worldP?: CompiledProgram;
    shadowP?: CompiledProgram;
    heroP?: CompiledProgram;
    barP?: CompiledProgram;
    vao?: WebGLVertexArrayObject | null;
    bar?: WebGLTexture | null;
    spec?: WebGLTexture | null;
    shadow?: WebGLTexture | null;
    hero: {
      vao: WebGLVertexArrayObject | null;
      mats: Record<string, { color: WebGLTexture | null; normal: WebGLTexture | null; orm: WebGLTexture | null }>;
      type: number;
      size: number;
    } | null;
    world: {
      vao: WebGLVertexArrayObject | null;
      tex: Record<string, WebGLTexture | null>;
      grey: WebGLTexture | null;
      clear: WebGLTexture | null;
      light?: WebGLTexture | null;
    } | null;
  }

  let R: GlResources = { ready: false, hero: null, world: null };
  let barSrc: HTMLCanvasElement | null = null;
  let barRect: readonly [number, number, number, number] = [0, 0, 200, 210];
  let barDirty = false;
  let visible = true;
  let frame = 0;
  let last = 0;
  let slow = 0;
  let minDt = 1000;
  let dragging = false;
  let lost = false;
  let destroyed = false;
  let gen = 0;
  let fovY = C.fov * RAD;
  let shift = 0;
  const aniso = glCtx.getExtension("EXT_texture_filter_anisotropic");
  const abortController = new AbortController();

  function placeHero() {
    if (!Hh) return;
    const yaw = Hh.yaw ?? 0;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const lo = Hh.bboxMin;
    const hi = Hh.bboxMax;
    const sz = [(hi[0] ?? 0) - (lo[0] ?? 0), (hi[1] ?? 0) - (lo[1] ?? 0), (hi[2] ?? 0) - (lo[2] ?? 0)];
    const p = Hh.pos ?? [0, 0, 0];
    model.fill(0);
    model[0] = c * sz[0]!;
    model[1] = s * sz[0]!;
    model[4] = -s * sz[1]!;
    model[5] = c * sz[1]!;
    model[10] = sz[2]!;
    model[12] = (p[0] ?? 0) + c * (lo[0] ?? 0) - s * (lo[1] ?? 0);
    model[13] = (p[1] ?? 0) + s * (lo[0] ?? 0) + c * (lo[1] ?? 0);
    model[14] = (p[2] ?? 0) + (lo[2] ?? 0);
    model[15] = 1;
    rot[0] = c;
    rot[1] = s;
    rot[2] = 0;
    rot[3] = -s;
    rot[4] = c;
    rot[5] = 0;
    rot[6] = 0;
    rot[7] = 0;
    rot[8] = 1;
  }

  async function specCube(img: ImageBitmap, g: number): Promise<WebGLTexture | null> {
    const t = glCtx.createTexture();
    const n = E.specLevels;
    const size = E.specSize;
    const jobs: Array<Promise<ImageBitmap>> = [];
    let y = 0;
    for (let l = 0; l < n; l++) {
      const s = size >> l;
      for (let i = 0; i < 6; i++) {
        jobs.push(
          createImageBitmap(img, (i % 3) * s, y + Math.floor(i / 3) * s, s, s, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
          }),
        );
      }
      y += 2 * s;
    }
    const bms = await Promise.all(jobs);
    img.close();
    if (lost || destroyed || g !== gen) {
      for (const b of bms) b.close();
      throw new Error("stale");
    }
    glCtx.bindTexture(glCtx.TEXTURE_CUBE_MAP, t);
    glCtx.texStorage2D(glCtx.TEXTURE_CUBE_MAP, n, glCtx.SRGB8_ALPHA8, size, size);
    bms.forEach((b, k) => {
      glCtx.texSubImage2D(
        glCtx.TEXTURE_CUBE_MAP_POSITIVE_X + (k % 6),
        Math.floor(k / 6),
        0,
        0,
        glCtx.RGBA,
        glCtx.UNSIGNED_BYTE,
        b,
      );
      b.close();
    });
    glCtx.texParameteri(glCtx.TEXTURE_CUBE_MAP, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR_MIPMAP_LINEAR);
    glCtx.texParameteri(glCtx.TEXTURE_CUBE_MAP, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
    return t;
  }

  function tex2d(
    bm: ImageBitmap,
    srgb: boolean,
    mips: boolean,
    wrap?: boolean,
    sharp?: boolean,
  ): WebGLTexture | null {
    const t = glCtx.createTexture();
    glCtx.bindTexture(glCtx.TEXTURE_2D, t);
    const levels = mips ? Math.floor(Math.log2(Math.max(bm.width, bm.height))) + 1 : 1;
    glCtx.texStorage2D(
      glCtx.TEXTURE_2D,
      levels,
      srgb ? glCtx.SRGB8_ALPHA8 : glCtx.RGBA8,
      bm.width,
      bm.height,
    );
    glCtx.texSubImage2D(glCtx.TEXTURE_2D, 0, 0, 0, glCtx.RGBA, glCtx.UNSIGNED_BYTE, bm);
    if (mips) glCtx.generateMipmap(glCtx.TEXTURE_2D);
    glCtx.texParameteri(
      glCtx.TEXTURE_2D,
      glCtx.TEXTURE_MIN_FILTER,
      mips ? glCtx.LINEAR_MIPMAP_LINEAR : glCtx.LINEAR,
    );
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
    glCtx.texParameteri(
      glCtx.TEXTURE_2D,
      glCtx.TEXTURE_WRAP_S,
      wrap ? glCtx.REPEAT : glCtx.CLAMP_TO_EDGE,
    );
    glCtx.texParameteri(
      glCtx.TEXTURE_2D,
      glCtx.TEXTURE_WRAP_T,
      wrap ? glCtx.REPEAT : glCtx.CLAMP_TO_EDGE,
    );
    if (sharp && aniso) {
      glCtx.texParameterf(
        glCtx.TEXTURE_2D,
        aniso.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(8, glCtx.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number),
      );
    }
    bm.close();
    return t;
  }

  function pixel(r: number, g: number, b: number, a: number): WebGLTexture | null {
    const t = glCtx.createTexture();
    glCtx.bindTexture(glCtx.TEXTURE_2D, t);
    glCtx.texImage2D(
      glCtx.TEXTURE_2D,
      0,
      glCtx.SRGB8_ALPHA8,
      1,
      1,
      0,
      glCtx.RGBA,
      glCtx.UNSIGNED_BYTE,
      new Uint8Array([r, g, b, a]),
    );
    return t;
  }

  function loadHero(ok: <T>(v?: T) => T): Promise<void> {
    const h = {
      vao: glCtx.createVertexArray(),
      mats: {} as Record<string, { color: WebGLTexture | null; normal: WebGLTexture | null; orm: WebGLTexture | null }>,
      type: glCtx.UNSIGNED_SHORT as number,
      size: 2,
    };
    const mesh = fetchOk(dir + Hh.file, abortController.signal)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        ok();
        glCtx.bindVertexArray(h.vao);
        const vb = glCtx.createBuffer();
        const ib = glCtx.createBuffer();
        glCtx.bindBuffer(glCtx.ARRAY_BUFFER, vb);
        glCtx.bufferData(
          glCtx.ARRAY_BUFFER,
          new Uint8Array(buf, 0, Hh.vertexCount * 16),
          glCtx.STATIC_DRAW,
        );
        glCtx.enableVertexAttribArray(0);
        glCtx.vertexAttribPointer(0, 3, glCtx.UNSIGNED_SHORT, true, 16, 0);
        glCtx.enableVertexAttribArray(1);
        glCtx.vertexAttribPointer(1, 2, glCtx.BYTE, true, 16, 6);
        glCtx.enableVertexAttribArray(2);
        glCtx.vertexAttribPointer(2, 2, glCtx.HALF_FLOAT, false, 16, 8);
        glCtx.enableVertexAttribArray(3);
        glCtx.vertexAttribPointer(3, 4, glCtx.BYTE, true, 16, 12);
        glCtx.bindBuffer(glCtx.ELEMENT_ARRAY_BUFFER, ib);
        const n = Hh.indexCount;
        const wide = Hh.indexType === "uint32";
        glCtx.bufferData(
          glCtx.ELEMENT_ARRAY_BUFFER,
          wide ? new Uint32Array(buf, Hh.indexOffset, n) : new Uint16Array(buf, Hh.indexOffset, n),
          glCtx.STATIC_DRAW,
        );
        glCtx.bindVertexArray(null);
        h.type = wide ? glCtx.UNSIGNED_INT : glCtx.UNSIGNED_SHORT;
        h.size = wide ? 4 : 2;
      });

    const texs = Object.keys(Hh.materials).map((name) => {
      const m = Hh.materials[name]!;
      const t = {
        color: null as WebGLTexture | null,
        normal: null as WebGLTexture | null,
        orm: null as WebGLTexture | null,
      };
      h.mats[name] = t;
      return Promise.all([
        bitmap(dir + m.color, abortController.signal)
          .then(ok)
          .then((b) => {
            t.color = tex2d(b, true, true, true);
          }),
        bitmap(dir + m.normal, abortController.signal)
          .then(ok)
          .then((b) => {
            t.normal = tex2d(b, false, true, true);
          }),
        bitmap(dir + m.orm, abortController.signal)
          .then(ok)
          .then((b) => {
            t.orm = tex2d(b, false, true, true);
          }),
      ]);
    });

    return Promise.all([mesh, ...texs]).then(() => {
      ok();
      R.hero = h;
    });
  }

  function loadWorld(ok: <T>(v?: T) => T): Promise<void> {
    const w = {
      vao: glCtx.createVertexArray(),
      tex: {} as Record<string, WebGLTexture | null>,
      grey: pixel(150, 150, 150, 255),
      clear: pixel(0, 0, 0, 0),
      light: null as WebGLTexture | null,
    };
    const mesh = fetchOk(dir + Wd.file, abortController.signal)
      .then(inflateGzip)
      .then((buf) => {
        ok();
        const n = Wd.vertexCount;
        const m = Wd.indexCount;
        const bytes = new Uint8Array(buf);
        let at = 0;

        function plane<T extends Uint16Array | Int32Array | Uint32Array>(
          count: number,
          comps: number,
          make: (k: number) => T,
        ): T {
          const out = make(count * comps);
          for (let c = 0; c < comps; c++) {
            const p0 = at + c * 4 * count;
            const p1 = p0 + count;
            const p2 = p1 + count;
            const p3 = p2 + count;
            let acc = 0;
            for (let i = 0; i < count; i++) {
              const z =
                (bytes[p0 + i] ?? 0) |
                ((bytes[p1 + i] ?? 0) << 8) |
                ((bytes[p2 + i] ?? 0) << 16) |
                ((bytes[p3 + i] ?? 0) << 24);
              acc += (z >>> 1) ^ -(z & 1);
              out[i * comps + c] = acc;
            }
          }
          at += 4 * comps * count;
          return out;
        }

        const pq = plane(n, 3, (k) => new Uint16Array(k));
        const pos = new Float32Array(pq.length);
        const pk = Wd.posK;
        const pr = Wd.posReach / 32767.5;
        for (let i = 0; i < pos.length; i++) pos[i] = pk * Math.sinh(((pq[i] ?? 0) - 32767.5) * pr);
        const uvq = plane(n, 2, (k) => new Int32Array(k));
        const uv = new Float32Array(uvq.length);
        const stepSize = 1 / Wd.uvStep;
        for (let i = 0; i < uv.length; i++) uv[i] = (uvq[i] ?? 0) * stepSize;
        const lm = plane(n, 2, (k) => new Uint16Array(k));
        const color = bytes.subarray(at, at + n * 4);
        at += n * 4;
        const idx = plane(m, 1, (k) => new Uint32Array(k));

        glCtx.bindVertexArray(w.vao);
        const attrs: ReadonlyArray<readonly [ArrayBufferView, number, number, boolean]> = [
          [pos, 3, glCtx.FLOAT, false],
          [uv, 2, glCtx.FLOAT, false],
          [lm, 2, glCtx.UNSIGNED_SHORT, true],
          [color, 4, glCtx.UNSIGNED_BYTE, true],
        ];
        attrs.forEach(([arr, sz, type, norm], loc) => {
          glCtx.bindBuffer(glCtx.ARRAY_BUFFER, glCtx.createBuffer());
          glCtx.bufferData(glCtx.ARRAY_BUFFER, arr, glCtx.STATIC_DRAW);
          glCtx.enableVertexAttribArray(loc);
          glCtx.vertexAttribPointer(loc, sz, type, norm, 0, 0);
        });
        glCtx.bindBuffer(glCtx.ELEMENT_ARRAY_BUFFER, glCtx.createBuffer());
        glCtx.bufferData(glCtx.ELEMENT_ARRAY_BUFFER, idx, glCtx.STATIC_DRAW);
        glCtx.bindVertexArray(null);
      });

    const light = bitmap(dir + Wd.light.file, abortController.signal)
      .then(ok)
      .then((b) => {
        w.light = tex2d(b, false, false, false);
      });

    const names: Record<string, string> = {};
    for (const b of Wd.batches) {
      names[b.tex] = b.kind;
      if (b.tex2) names[b.tex2] = b.kind;
    }
    for (const name of Object.keys(names)) {
      bitmap(dir + name, abortController.signal)
        .then(ok)
        .then((b) => {
          w.tex[name] = tex2d(b, true, true, true, true);
          invalidate();
        })
        .catch(() => {});
    }

    return Promise.all([mesh, light]).then(() => {
      ok();
      R.world = w;
    });
  }

  async function setup() {
    const g = ++gen;
    R = { ready: false, hero: null, world: null };
    const tn = toneSrc(S.tone || [0.15, 0.5, 0.1, 0.2, 0.3, 4]);
    R.sky = compile(glCtx, SKY_VS, SKY_FS.replace(TONE, tn));
    R.worldP = compile(glCtx, WORLD_VS, WORLD_FS.replace(TONE, tn));
    R.shadowP = compile(glCtx, SHADOW_VS, SHADOW_FS);
    R.heroP = compile(glCtx, HERO_VS, HERO_FS.replace(TONE, tn));
    R.barP = compile(glCtx, BAR_VS, BAR_FS);
    R.vao = glCtx.createVertexArray();
    R.bar = glCtx.createTexture();
    glCtx.bindTexture(glCtx.TEXTURE_2D, R.bar);
    glCtx.texImage2D(
      glCtx.TEXTURE_2D,
      0,
      glCtx.RGBA,
      1,
      1,
      0,
      glCtx.RGBA,
      glCtx.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
    barDirty = Boolean(barSrc);

    const ok = <T>(b?: T): T => {
      if (lost || destroyed || g !== gen) {
        const closeable = b as unknown as { close?: () => void } | undefined;
        closeable?.close?.();
        throw new Error("stale");
      }
      return b as T;
    };

    const jobs: Array<Promise<void>> = [];
    jobs.push(
      bitmap(dir + E.spec, abortController.signal)
        .then((img) => specCube(img, g))
        .then((t) => {
          R.spec = t;
        }),
    );
    if (S.shadow) {
      jobs.push(
        bitmap(dir + S.shadow.file, abortController.signal)
          .then(ok)
          .then((b) => {
            R.shadow = tex2d(b, false, false);
          }),
      );
    }
    if (Hh) jobs.push(loadHero(ok));
    jobs.push(loadWorld(ok));

    await Promise.all(jobs);
    ok();
    R.ready = true;
    poster.style.opacity = "0";
    flat.hide();
    invalidate();
    if (spin) setTimeout(invalidate, Math.max(0, spinAt - performance.now()));
    opts.onReady?.();
  }

  function limitAt(yaw: number, pitch: number): number {
    const L = Wd?.limit;
    if (!L) return C.max;
    const n = L.yaw;
    const rows = L.dist.length;
    const fy = (((yaw / (2 * Math.PI)) * n) % n + n) % n;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const y1 = (y0 + 1) % n;
    const fp = clamp((pitch / RAD - L.pitch0) / L.pitchStep, 0, rows - 1);
    const p0 = Math.floor(fp);
    const tp = fp - p0;
    const p1 = Math.min(rows - 1, p0 + 1);
    const r0 = L.dist[p0] ?? [];
    const r1 = L.dist[p1] ?? [];
    return mix(mix(r0[y0] ?? C.max, r0[y1] ?? C.max, ty), mix(r1[y0] ?? C.max, r1[y1] ?? C.max, ty), tp);
  }

  function focusZ(d: number): number {
    return mix(C.barFocus, C.chest, clamp((d - C.min) / (C.far - C.min), 0, 1));
  }

  function barScaleAt(d: number): number {
    return B.scale[0] + B.scale[1] * Math.min(d, 800);
  }

  function editFov(): number {
    const ew = Math.max(20, edit.ext[2] - edit.ext[0]);
    const eh = Math.max(12, edit.ext[3] - edit.ext[1]);
    const s = clamp(Math.min((res.cssW * (res.cssW < 700 ? 0.8 : 0.44)) / ew, (res.cssH * 0.42) / eh), 3, 12);
    return clamp(2 * Math.atan((res.cssH * barScaleAt(C.min)) / (2 * C.min * s)), 8 * RAD, C.fov * RAD);
  }

  function camera() {
    const z = smooth(edit.z);
    const d0 = Math.min(cur.dist, lim || C.max);
    const dist = mix(d0, C.min, z);
    fovY = mix(C.fov * RAD, editFov(), z);
    focus[0] = C.focus[0];
    focus[1] = C.focus[1];
    focus[2] = mix(
      focusZ(d0),
      B.at[2] - ((edit.ext[1] + edit.ext[3] - 2 * B.anchor[1]) / 2) * barScaleAt(C.min),
      z,
    );
    const pitch = mix(cur.pitch, Math.min(cur.pitch, 14 * RAD), z);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cy = Math.cos(cur.yaw);
    const sy = Math.sin(cur.yaw);
    eye[0] = focus[0] + dist * cp * cy;
    eye[1] = focus[1] + dist * cp * sy;
    eye[2] = Math.max(6, focus[2] + dist * sp);
    fw[0] = focus[0] - eye[0];
    fw[1] = focus[1] - eye[1];
    fw[2] = focus[2] - eye[2];
    let l = Math.hypot(fw[0], fw[1], fw[2]) || 1;
    fw[0] /= l;
    fw[1] /= l;
    fw[2] /= l;
    rx[0] = fw[1];
    rx[1] = -fw[0];
    rx[2] = 0;
    l = Math.hypot(rx[0], rx[1]) || 1;
    rx[0] /= l;
    rx[1] /= l;
    uy[0] = rx[1] * fw[2] - rx[2] * fw[1];
    uy[1] = rx[2] * fw[0] - rx[0] * fw[2];
    uy[2] = rx[0] * fw[1] - rx[1] * fw[0];
    const s0 = opts.inset ? clamp(opts.inset() / Math.max(1, res.cssH), 0, 0.4) : 0;
    shift = mix(s0, opts.editShift ? opts.editShift() : 0.12, z);
    perspective(proj, fovY, res.w / Math.max(1, res.h), 4, 40000);
    proj[9] = -shift;
    lookAt(view, eye, rx, uy, fw);
    mul(vp, proj, view);
  }

  function step(dt: number): boolean {
    let moving = false;
    const since = (performance.now() - spinAt) / 1000;
    if (spin && !touched && !edit.on && since > 0) {
      spun += dt;
      to.yaw += dt * 0.1 * smooth(Math.min(1, since / 1.5));
      moving = true;
      if (spun > 30) spin = false;
    }
    const k = 1 - Math.exp(-dt * 12);
    for (const key of ["yaw", "pitch", "dist"] as const) {
      const d = to[key] - cur[key];
      if (Math.abs(d) > (key === "dist" ? 0.05 : 0.0005)) {
        cur[key] += d * k;
        moving = true;
      } else {
        cur[key] = to[key];
      }
    }
    const want = limitAt(cur.yaw, cur.pitch);
    if (!lim) lim = want;
    if (Math.abs(want - lim) > 0.05) {
      lim += (want - lim) * (1 - Math.exp(-dt * 8));
      moving = true;
    } else {
      lim = want;
    }
    const ez = edit.on ? 1 : 0;
    if (Math.abs(ez - edit.z) > 0.002) {
      edit.z = reduced ? ez : edit.z + (ez - edit.z) * (1 - Math.exp(-dt * 7));
      moving = true;
    } else {
      edit.z = ez;
    }
    return moving;
  }

  function uploadBar() {
    if (!barSrc || !R.bar) return;
    barDirty = false;
    glCtx.bindTexture(glCtx.TEXTURE_2D, R.bar);
    glCtx.pixelStorei(glCtx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    glCtx.texImage2D(glCtx.TEXTURE_2D, 0, glCtx.RGBA, glCtx.RGBA, glCtx.UNSIGNED_BYTE, barSrc);
    glCtx.pixelStorei(glCtx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    glCtx.generateMipmap(glCtx.TEXTURE_2D);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.LINEAR_MIPMAP_LINEAR);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.LINEAR);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
    glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
  }

  function draw() {
    const w = res.w;
    const h = res.h;
    glCtx.viewport(0, 0, w, h);
    camera();
    glCtx.depthMask(true);
    glCtx.clearColor(0.02, 0.02, 0.03, 1);
    glCtx.clear(glCtx.COLOR_BUFFER_BIT | glCtx.DEPTH_BUFFER_BIT);
    glCtx.disable(glCtx.DEPTH_TEST);
    glCtx.depthMask(false);
    glCtx.disable(glCtx.BLEND);
    glCtx.disable(glCtx.CULL_FACE);
    glCtx.bindVertexArray(R.vao ?? null);

    const tanY = Math.tan(fovY / 2);
    if (R.spec && R.sky) {
      const p = R.sky;
      glCtx.useProgram(p.p);
      glCtx.activeTexture(glCtx.TEXTURE0);
      glCtx.bindTexture(glCtx.TEXTURE_CUBE_MAP, R.spec);
      glCtx.uniform1i(p.u.uCube ?? null, 0);
      glCtx.uniform3fv(p.u.uR ?? null, rx);
      glCtx.uniform3fv(p.u.uU ?? null, uy);
      glCtx.uniform3fv(p.u.uF ?? null, fw);
      glCtx.uniform3f(p.u.uTan ?? null, (tanY * w) / Math.max(1, h), tanY, shift);
      glCtx.uniform1f(p.u.uGain ?? null, E.exposure);
      glCtx.drawArrays(glCtx.TRIANGLES, 0, 3);
    }

    glCtx.enable(glCtx.DEPTH_TEST);
    glCtx.depthFunc(glCtx.LEQUAL);
    glCtx.depthMask(true);

    if (R.world && R.worldP) {
      const wd = R.world;
      const p = R.worldP;
      let blending = false;
      glCtx.useProgram(p.p);
      glCtx.uniformMatrix4fv(p.u.uVP ?? null, false, vp);
      glCtx.uniform4f(
        p.u.uP ?? null,
        Wd.light.white,
        Wd.exposure,
        Wd.light.emissive,
        Wd.light.glass,
      );
      glCtx.uniform1i(p.u.uTex ?? null, 0);
      glCtx.uniform1i(p.u.uTex2 ?? null, 1);
      glCtx.uniform1i(p.u.uLight ?? null, 2);
      glCtx.activeTexture(glCtx.TEXTURE2);
      glCtx.bindTexture(glCtx.TEXTURE_2D, wd.light ?? null);
      glCtx.bindVertexArray(wd.vao);
      glCtx.cullFace(glCtx.BACK);

      for (const b of Wd.batches) {
        const kind = KINDS[b.kind] ?? 0;
        if (kind >= 3 && !blending) {
          blending = true;
          glCtx.enable(glCtx.BLEND);
          glCtx.blendFunc(glCtx.SRC_ALPHA, glCtx.ONE_MINUS_SRC_ALPHA);
          glCtx.depthMask(false);
          glCtx.enable(glCtx.POLYGON_OFFSET_FILL);
          glCtx.polygonOffset(-2, -2);
        }
        if (b.two || kind >= 3) glCtx.disable(glCtx.CULL_FACE);
        else glCtx.enable(glCtx.CULL_FACE);
        glCtx.activeTexture(glCtx.TEXTURE0);
        glCtx.bindTexture(glCtx.TEXTURE_2D, wd.tex[b.tex] ?? (kind >= 2 ? wd.clear : wd.grey));
        if (b.tex2) {
          glCtx.activeTexture(glCtx.TEXTURE1);
          glCtx.bindTexture(glCtx.TEXTURE_2D, wd.tex[b.tex2] ?? wd.grey);
        }
        glCtx.uniform1i(p.u.uKind ?? null, kind);
        glCtx.uniform1i(p.u.uHas2 ?? null, b.tex2 ? 1 : 0);
        glCtx.uniform3fv(p.u.uTint ?? null, b.tint);
        glCtx.uniform3fv(p.u.uTint2 ?? null, b.tint2 ?? b.tint);
        glCtx.drawElements(glCtx.TRIANGLES, b.count, glCtx.UNSIGNED_INT, b.first * 4);
      }
      glCtx.disable(glCtx.CULL_FACE);
      if (!blending) {
        glCtx.enable(glCtx.BLEND);
        glCtx.enable(glCtx.POLYGON_OFFSET_FILL);
        glCtx.polygonOffset(-2, -2);
        glCtx.depthMask(false);
      }
    } else {
      glCtx.enable(glCtx.BLEND);
      glCtx.depthMask(false);
    }

    glCtx.bindVertexArray(R.vao ?? null);
    if (R.shadow && R.shadowP && S.shadow) {
      const p = R.shadowP;
      glCtx.useProgram(p.p);
      glCtx.blendFunc(glCtx.ZERO, glCtx.ONE_MINUS_SRC_ALPHA);
      glCtx.activeTexture(glCtx.TEXTURE0);
      glCtx.bindTexture(glCtx.TEXTURE_2D, R.shadow);
      glCtx.uniform1i(p.u.uTex ?? null, 0);
      glCtx.uniformMatrix4fv(p.u.uVP ?? null, false, vp);
      glCtx.uniform4f(
        p.u.uRect ?? null,
        S.shadow.center[0] ?? 0,
        S.shadow.center[1] ?? 0,
        S.shadow.size[0] ?? 100,
        S.shadow.size[1] ?? 100,
      );
      const hp = (Hh && Hh.pos) || [0, 0, 0];
      const hy = (Hh && Hh.yaw) || 0;
      glCtx.uniform4f(p.u.uPlace ?? null, hp[0] ?? 0, hp[1] ?? 0, Math.cos(hy), Math.sin(hy));
      glCtx.uniform1f(p.u.uStrength ?? null, S.shadow.strength);
      glCtx.drawArrays(glCtx.TRIANGLE_STRIP, 0, 4);
    }
    glCtx.disable(glCtx.BLEND);
    glCtx.disable(glCtx.POLYGON_OFFSET_FILL);

    if (R.hero && R.heroP) {
      const hh = R.hero;
      const p = R.heroP;
      glCtx.depthMask(true);
      glCtx.depthFunc(glCtx.LESS);
      if (Hh.cull) {
        glCtx.enable(glCtx.CULL_FACE);
        glCtx.cullFace(glCtx.BACK);
      }
      glCtx.useProgram(p.p);
      glCtx.uniformMatrix4fv(p.u.uVP ?? null, false, vp);
      glCtx.uniformMatrix4fv(p.u.uModel ?? null, false, model);
      glCtx.uniformMatrix3fv(p.u.uRot ?? null, false, rot);
      glCtx.uniform3fv(p.u.uEye ?? null, eye);
      glCtx.uniform3fv(p.u.uSh ?? null, E.sh);
      glCtx.uniform3fv(p.u.uKeyDir ?? null, E.key.dir);
      glCtx.uniform3f(
        p.u.uKeyColor ?? null,
        (E.key.color[0] ?? 0) * E.keyGain,
        (E.key.color[1] ?? 0) * E.keyGain,
        (E.key.color[2] ?? 0) * E.keyGain,
      );
      glCtx.uniform3f(
        p.u.uLight ?? null,
        E.exposure,
        E.specLevels - 1,
        E.keyDiffuse === undefined ? 1 : E.keyDiffuse,
      );
      glCtx.uniform2f(
        p.u.uGloss ?? null,
        E.gloss === undefined ? 1 : E.gloss,
        E.roughMin === undefined ? 0.04 : E.roughMin,
      );
      const km = Math.max(E.key.color[0] ?? 0, E.key.color[1] ?? 0, E.key.color[2] ?? 0) || 1;
      const rim = (E.rim || 0) / km;
      if (E.rimColor) glCtx.uniform3fv(p.u.uRim ?? null, E.rimColor);
      else {
        glCtx.uniform3f(
          p.u.uRim ?? null,
          (E.key.color[0] ?? 0) * rim,
          (E.key.color[1] ?? 0) * rim,
          (E.key.color[2] ?? 0) * rim,
        );
      }
      glCtx.uniform1i(p.u.uColor ?? null, 0);
      glCtx.uniform1i(p.u.uNormal ?? null, 1);
      glCtx.uniform1i(p.u.uOrm ?? null, 2);
      glCtx.uniform1i(p.u.uSpec ?? null, 3);
      glCtx.activeTexture(glCtx.TEXTURE3);
      glCtx.bindTexture(glCtx.TEXTURE_CUBE_MAP, R.spec ?? null);
      glCtx.bindVertexArray(hh.vao);
      for (const sm of Hh.submeshes) {
        const t = hh.mats[sm.material];
        if (!t) continue;
        glCtx.activeTexture(glCtx.TEXTURE0);
        glCtx.bindTexture(glCtx.TEXTURE_2D, t.color);
        glCtx.activeTexture(glCtx.TEXTURE1);
        glCtx.bindTexture(glCtx.TEXTURE_2D, t.normal);
        glCtx.activeTexture(glCtx.TEXTURE2);
        glCtx.bindTexture(glCtx.TEXTURE_2D, t.orm);
        glCtx.drawElements(glCtx.TRIANGLES, sm.count, hh.type, sm.first * hh.size);
      }
      glCtx.bindVertexArray(R.vao ?? null);
      glCtx.disable(glCtx.CULL_FACE);
    }

    glCtx.disable(glCtx.DEPTH_TEST);
    glCtx.depthMask(false);

    if (barSrc && R.barP && R.bar) {
      if (barDirty) uploadBar();
      const p = R.barP;
      glCtx.useProgram(p.p);
      glCtx.enable(glCtx.BLEND);
      glCtx.blendFunc(glCtx.ONE, glCtx.ONE_MINUS_SRC_ALPHA);
      glCtx.activeTexture(glCtx.TEXTURE0);
      glCtx.bindTexture(glCtx.TEXTURE_2D, R.bar);
      glCtx.uniform1i(p.u.uTex ?? null, 0);
      glCtx.uniformMatrix4fv(p.u.uVP ?? null, false, vp);
      glCtx.uniform3f(p.u.uA ?? null, B.at[0], B.at[1], B.at[2]);
      glCtx.uniform3fv(p.u.uRx ?? null, rx);
      glCtx.uniform3fv(p.u.uUy ?? null, uy);
      const u = barScale();
      glCtx.uniform4f(
        p.u.uRect ?? null,
        (barRect[0] - B.anchor[0]) * u,
        (barRect[1] - B.anchor[1]) * u,
        barRect[2] * u,
        barRect[3] * u,
      );
      glCtx.drawArrays(glCtx.TRIANGLE_STRIP, 0, 4);
      glCtx.disable(glCtx.BLEND);
    }
    glCtx.bindVertexArray(null);
    opts.onFrame?.();
  }

  function invalidate() {
    if (!frame && visible && !lost && !destroyed) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    if (!R.ready || !visible || lost || destroyed) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    if (last) minDt = Math.min(minDt, now - last);
    if (dragging && last && now - last > Math.max(20, minDt * 1.4)) {
      if (++slow > 3 && res.scale > 0.55) {
        res.scale = Math.max(0.5, res.scale - 0.2);
        slow = 0;
        size();
      }
    } else {
      slow = 0;
    }
    last = now;
    const moving = step(dt);
    draw();
    if (moving || opts.animating?.()) invalidate();
    else if (!frame) {
      last = 0;
      if (res.scale < 1 && !dragging) {
        res.scale = 1;
        size();
        invalidate();
      }
    }
  }

  function size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = el.getBoundingClientRect();
    res.cssW = r.width;
    res.cssH = r.height;
    const w = Math.max(1, Math.round(r.width * dpr * res.scale));
    const h = Math.max(1, Math.round(r.height * dpr * res.scale));
    if (w !== res.w || h !== res.h) {
      res.w = canvas.width = w;
      res.h = canvas.height = h;
    }
  }

  const pointers = new Map<number, { x: number; y: number }>();
  let downAt: { x: number; y: number; moved: boolean } | null = null;
  let pinch = 0;
  let held: number | null = null;

  function stopSpin() {
    touched = true;
  }

  function zoom(f: number) {
    stopSpin();
    const top = Math.min(C.max, lim || C.max);
    if (edit.on) {
      if (f > 1.04) opts.onZoomOut?.();
      return;
    }
    if (f < 1 && to.dist <= C.min + 0.5 && opts.onZoomIn) {
      opts.onZoomIn();
      return;
    }
    to.dist = clamp(Math.min(to.dist, top) * f, C.min, top);
    invalidate();
  }

  function orbit(dx: number, dy: number) {
    const k = (2.6 / Math.max(240, res.cssH)) * mix(1, 0.45, edit.z);
    to.yaw -= dx * k;
    to.pitch = clamp(to.pitch + dy * k, C.pitchMin * RAD, C.pitchMax * RAD);
    stopSpin();
    invalidate();
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.button > 0) return;
    if (pointers.size === 0 && opts.onPress?.(e)) {
      held = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, moved: false };
    else {
      downAt = null;
      pinch = 0;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (held === e.pointerId) {
      opts.onHold?.(e);
      return;
    }
    const p = pointers.get(e.pointerId);
    if (!p) {
      opts.onHover?.(e);
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 1) {
      if (downAt && !downAt.moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 5) {
        return;
      }
      if (downAt) downAt.moved = true;
      dragging = true;
      canvas.classList.add("hv-drag");
      orbit(dx, e.pointerType === "touch" ? 0 : dy);
    } else if (pointers.size === 2) {
      const a = Array.from(pointers.values());
      const p0 = a[0];
      const p1 = a[1];
      if (p0 && p1) {
        const d = Math.hypot(p0.x - p1.x, p0.y - p1.y);
        if (pinch && d > 0) zoom(pinch / d);
        pinch = d;
      }
      orbit(0, dy / 2);
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (held === e.pointerId) {
      held = null;
      opts.onRelease?.(e);
      return;
    }
    const tap = Boolean(downAt && !downAt.moved && pointers.size === 1 && e.type === "pointerup");
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    if (pointers.size === 0) {
      dragging = false;
      canvas.classList.remove("hv-drag");
      invalidate();
    }
    downAt = null;
    if (tap) opts.onTap?.(e);
  };

  const onPointerLeave = () => {
    opts.onHover?.(null);
  };

  let wheelAt = 0;
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const stepVal = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    const now = performance.now();
    if (edit.on || to.dist <= C.min + 0.5) {
      if (now - wheelAt < 350) {
        wheelAt = now;
        return;
      }
      if (Math.abs(stepVal) < 12) return;
      wheelAt = now;
    }
    zoom(Math.exp(clamp(stepVal, -120, 120) * 0.0016));
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  function onHero(e: PointerEvent): boolean {
    if (!Hh) return false;
    const r = canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((e.clientY - r.top) / r.height) * 2 - shift;
    const tanY = Math.tan(fovY / 2);
    const tanX = (tanY * r.width) / r.height;
    const d = [
      (fw[0] ?? 0) + nx * tanX * (rx[0] ?? 0) + ny * tanY * (uy[0] ?? 0),
      (fw[1] ?? 0) + nx * tanX * (rx[1] ?? 0) + ny * tanY * (uy[1] ?? 0),
      (fw[2] ?? 0) + nx * tanX * (rx[2] ?? 0) + ny * tanY * (uy[2] ?? 0),
    ] as const;
    const p = Hh.pos ?? [0, 0, 0];
    const ox = (eye[0] ?? 0) - (p[0] ?? 0);
    const oy = (eye[1] ?? 0) - (p[1] ?? 0);
    const rad = Hh.radius;
    const a = d[0] * d[0] + d[1] * d[1];
    const b = 2 * (ox * d[0] + oy * d[1]);
    const c = ox * ox + oy * oy - rad * rad;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return false;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    const z = (eye[2] ?? 0) + d[2] * t - (p[2] ?? 0);
    return t > 0 && z > 0 && z < Hh.height;
  }

  function fitDist(): number {
    const free = res.cssH - (opts.inset ? opts.inset() : 0);
    return clamp((C.dist * res.cssH) / Math.max(free, res.cssH * 0.6), C.min, C.max);
  }

  function barScale(): number {
    return barScaleAt(
      Math.hypot((eye[0] ?? 0) - B.at[0], (eye[1] ?? 0) - B.at[1], (eye[2] ?? 0) - B.at[2]),
    );
  }

  function project(p: readonly [number, number, number]) {
    camera();
    const x = (vp[0] ?? 0) * p[0] + (vp[4] ?? 0) * p[1] + (vp[8] ?? 0) * p[2] + (vp[12] ?? 0);
    const y = (vp[1] ?? 0) * p[0] + (vp[5] ?? 0) * p[1] + (vp[9] ?? 0) * p[2] + (vp[13] ?? 0);
    const w = (vp[3] ?? 0) * p[0] + (vp[7] ?? 0) * p[1] + (vp[11] ?? 0) * p[2] + (vp[15] ?? 0);
    return {
      x: ((x / w + 1) / 2) * res.cssW,
      y: ((1 - y / w) / 2) * res.cssH,
      pxPerUnit: res.cssH / (2 * Math.tan(fovY / 2) * w),
    };
  }

  function barFrame(): BarFrame {
    const q = project(B.at);
    const s = q.pxPerUnit * barScale();
    return { x: q.x - B.anchor[0] * s, y: q.y - B.anchor[1] * s, s };
  }

  const ro = new ResizeObserver(() => {
    size();
    if (R.ready && !lost && visible) draw();
    invalidate();
  });
  ro.observe(el);

  let io: IntersectionObserver | null = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver((es) => {
      const entry = es[es.length - 1];
      visible = Boolean(entry?.isIntersecting) && !document.hidden;
      if (visible) invalidate();
    });
    io.observe(el);
  }

  const onVisibilityChange = () => {
    visible = !document.hidden;
    if (visible) invalidate();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    lost = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    poster.style.opacity = "1";
  };
  const onContextRestored = () => {
    lost = false;
    start();
  };
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);

  function fail(e: unknown) {
    if (lost || destroyed || (e instanceof Error && e.message === "stale")) return;
    R.ready = false;
    canvas.remove();
    poster.style.opacity = "1";
    flat.show();
    opts.onError?.(e);
  }

  function start() {
    size();
    placeHero();
    if (!touched) to.dist = cur.dist = fitDist();
    setup().catch(fail);
  }

  start();

  return {
    setBar(src, rect) {
      barSrc = src;
      barRect = rect;
      barDirty = true;
      flat.setBar(src, rect);
      invalidate();
    },
    invalidate,
    reset() {
      to.yaw =
        C.yaw * RAD + Math.round((cur.yaw - C.yaw * RAD) / (2 * Math.PI)) * 2 * Math.PI;
      to.pitch = C.pitch * RAD;
      to.dist = fitDist();
      stopSpin();
      invalidate();
    },
    barFrame,
    toBar(cx, cy) {
      const r = canvas.getBoundingClientRect();
      const f = barFrame();
      return [(cx - r.left - f.x) / f.s, (cy - r.top - f.y) / f.s];
    },
    onHero,
    edit(on, ext) {
      edit.on = Boolean(on);
      if (ext) edit.ext = ext;
      stopSpin();
      invalidate();
    },
    editing() {
      return edit.on;
    },
    moving() {
      return edit.z > 0.002 && edit.z < 0.998;
    },
    canvas,
    webgl: true,
    destroy() {
      destroyed = true;
      abortController.abort();
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      flat.destroy();
      canvas.remove();
      poster.remove();
    },
  };
}
