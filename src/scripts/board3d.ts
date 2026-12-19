import { palette, pixels } from '../lib/spectra';
/**
 * Draws a circuit board live with WebGL 2 from the mesh that
 * design-assets/board-mesh.mjs builds out of the board's KiCad file.
 *
 * The board briefly turns on first view, turns when dragged, and pulls
 * apart into its layers when the "Explode" view is chosen. Without WebGL, or
 * if the mesh fails to load, the still render underneath stays in place.
 */

type Vec3 = [number, number, number];

interface Mesh {
  positions: Int16Array;
  meta: Uint8Array;
  indices: Uint32Array;
  map: Uint8Array;
  copper: Uint8Array;
  palette: Float32Array;
  mapW: number;
  mapH: number;
  /** board size in mm */
  w: number;
  h: number;
}

// Exaggerated spacing for inspection, in the same order as the mesh generator.
const THICKNESS = 1.6;
async function loadMesh(url: string): Promise<Mesh> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const head = new DataView(buf, 0, 32);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'PCB4') throw new Error('not a board mesh');
  const nv = head.getUint32(4, true);
  const ni = head.getUint32(8, true);
  const mapW = head.getUint32(12, true);
  const mapH = head.getUint32(16, true);
  const verts = new DataView(buf, 32, nv * 8);
  const positions = new Int16Array(nv * 3);
  const meta = new Uint8Array(nv * 2);
  for (let k = 0; k < nv; k++) {
    for (let a = 0; a < 3; a++) positions[k * 3 + a] = verts.getInt16(k * 8 + a * 2, true);
    meta[k * 2] = verts.getUint8(k * 8 + 6);
    meta[k * 2 + 1] = verts.getUint8(k * 8 + 7);
  }
  const iOff = 32 + nv * 8;
  return {
    positions, meta,
    palette: new Float32Array(buf,buf.byteLength-28*5*4),
    indices: new Uint32Array(buf.slice(iOff, iOff + ni * 4)),
    copper: new Uint8Array(buf, iOff + ni*4 + mapW*mapH*2, mapW*mapH*12),
    map: new Uint8Array(buf, iOff + ni * 4, mapW * mapH * 2),
    mapW, mapH,
    w: head.getFloat32(20, true),
    h: head.getFloat32(24, true),
  };
}

const VS = `#version 300 es
in vec3 aPos; in vec2 aMeta;
uniform mat4 uVP; uniform float uLift[9]; uniform float uAngle; uniform float uPush; uniform int uFocus;
out vec3 vPos; out vec3 vBoard; flat out int vMat; flat out int vLayer; out float vAo;
void main() {
  int layer = int(aMeta.x) / 16;
  vMat = int(aMeta.x) - layer * 16; vLayer = layer; vAo = aMeta.y / 255.0;
  vBoard = aPos / 300.0;
  if (layer>=7) vMat+=16;
  vec2 center=vec2(-64.,-24.5);
  bool knob=layer==8 && vBoard.z>16.;
  bool spindle=layer==6 && vBoard.z>=11.5 && distance(vBoard.xy,center)<3.1;
  if (knob || spindle) {
    vBoard.z-=uPush;
    float a=cos(uAngle), b=sin(uAngle);
    vBoard.xy=center+mat2(a,b,-b,a)*(vBoard.xy-center);
  }
  vPos = vBoard + vec3(0.0, 0.0, uLift[layer]);
  gl_Position = (uFocus<0 || layer==uFocus) && (layer<7 || uLift[7]<=0.)
    ? uVP * vec4(vPos, 1.0) : vec4(2.,2.,2.,1.);
}`;

// A soft overhead box light and a darker floor give reflections in metal.
// KiCad zone masks are stored in B.Cu, In2.Cu, In1.Cu order.
// Pixel centres match D1 … D128 on the PCB. Nearby surfaces pick up some
// light from each package. Keep it on the components as the board opens.
const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vBoard; flat in int vMat; flat in int vLayer; in float vAo;
uniform vec3 uEye;  uniform vec2 uSize; uniform float uExplode;
uniform vec3 uBase[28]; uniform vec2 uFinish[28]; uniform vec3 uPixels[128];
uniform sampler2D uShade; uniform sampler2D uCopper;
out vec4 frag;
const vec3 uKey = normalize(vec3(-.42,.52,.74));
const vec3 uFill = normalize(vec3(.6,-.5,.35));
vec3 studio(vec3 r) {
  float box = smoothstep(0.55, 0.9, r.z) * (0.6 + 0.4 * smoothstep(-0.2, 0.6, dot(r.xy, normalize(uKey.xy))));
  return mix(vec3(0.08), vec3(0.75), smoothstep(-0.3, 0.7, r.z)) + 2.2 * box;
}
void main() {
  vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
  vec3 v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0) n = -n;
  vec3 base = uBase[vMat];
  if (vLayer<3 && vMat==1) {
    vec3 pours=texture(uCopper, vBoard.xy/uSize+.5).rgb;
    vec3 color = vLayer==2 ? vec3(.008,.235,.242)
               : vLayer==1 ? vec3(.83,.355,.044) : vec3(.047,.105,.21);
    base=mix(vec3(.015,.018,.028),color,pours[vLayer]);
  }
  if (vLayer==3 && vMat==2) base=mix(base,vec3(.38,.184,.054),uExplode);
  if (vLayer<3 && vMat==2) base=vec3(.61,.33,.12);
  float metal = uFinish[vMat].x, shine = uFinish[vMat].y;
  float key = 1.0, sky = vAo;
  if (vLayer == 3 && n.z > 0.9 && vBoard.z > -0.01 && vBoard.z < 0.06) {
    vec2 s = texture(uShade, vBoard.xy / uSize + 0.5).rg;
    key = mix(s.r, 1.0, uExplode); sky = mix(s.g, 1.0, uExplode);
  }
  vec3 h = normalize(uKey + v);
  float diff = max(dot(n, uKey), 0.0) * key;
  float fill = max(dot(n, uFill), 0.0) * 0.28;
  vec3 amb = mix(vec3(0.20, 0.21, 0.20), vec3(0.50, 0.53, 0.55), n.z * 0.5 + 0.5) * (0.35 + 0.65 * sky);
  float spec = pow(max(dot(n, h), 0.0), shine) * key * (shine + 8.0) / 25.0;
  float fres = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 col;
  if (metal > 0.5) {
    vec3 env = studio(reflect(-v, n)) * (0.4 + 0.6 * sky);
    col = base * (0.25 * amb + 0.35 * diff + env * 0.7) + base * spec * 1.1;
  } else {
    col = base * (amb + diff * 1.05 + fill) + vec3(0.05 + 0.18 * fres) * spec * key + 0.03 * fres * sky
      + vec3(0.03) * pow(max(dot(n, h), 0.0), 5.0) * key;
  }
  vec2 grid = (vBoard.xy - vec2(-27.5,36.0)) / vec2(8.,-10.);
  ivec2 cell = ivec2(clamp(floor(grid+.5),vec2(0.),vec2(15.,7.)));
  vec2 local = (grid-vec2(cell))*vec2(8.,10.);
  float d = length(local);
  if (vMat==19) {
    float shade=length(vBoard.xy-vec2(-61.,-27.5));
    col*=mix(.34,1.,smoothstep(9.,17.,shade));
    col*=.88+.14*smoothstep(-100.,100.,vBoard.x);
  }
  if (vMat==22 || (d<6.0 && vLayer>=3 && vLayer<7)) {
    vec3 hue = uPixels[cell.y*16+cell.x];
    float level = max(hue.r,max(hue.g,hue.b));
    bool on = level>0.;
    if (vMat==22) {
      vec2 q=abs(local)-vec2(1.64,1.89);
      float r=length(max(q,0.))+min(max(q.x,q.y),0.);
      float lens=1.-smoothstep(.88,1.18,r);
      float sheen=dot(reflect(-v,n),normalize(vec3(.6,.45,.66)));
      col=vec3(.003,.006,.012)+vec3(.06,.07,.08)*smoothstep(.935,1.,sheen);
      col+=vec3(.014,.018,.025)*lens;
      if (on) col+=clamp(1.-(vPos.z-vBoard.z)*.28,0.,1.)*
        (hue*(1.55*lens+.78*exp(-d*d*.093))+vec3(.25*level)*exp(-d*d*.26));
    } else if (vMat==12) {
      if (on) col = hue * (2.1+.7*(1.-d*.42)) + vec3(.84*level*exp(-d*d*.72));
      else {
        col *= .30;
        if (abs(local.x)<.45 && abs(local.y)<.63) col *= .2;
        col += vec3(.085)*smoothstep(1.6,2.2,d);
      }
    } else if(on) {
      if(vMat==13) col = col*.26+hue*.96;
      else col += hue*.44*exp(-d*d*.109)*(vLayer==5 ? 1. : 1.-uExplode);
    } else if(vMat==13) col*=.54;
  }
  col = col / (1.0 + col * 0.18);
  frag = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}`;

/** The board's shadow on the floor: a soft box below it, offset away from the key light. */
const SHADOW_VS = `#version 300 es
in vec2 aXY; uniform mat4 uVP; uniform float uZ; out vec2 vXY;
void main() { vXY = aXY; gl_Position = uVP * vec4(aXY, uZ, 1.0); }`;
const SHADOW_FS = `#version 300 es
precision highp float;
in vec2 vXY; uniform vec2 uHalf;  uniform float uFade; out vec4 frag;
float box(vec2 p, float r) { vec2 d = abs(p) - uHalf + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
void main() {
  float fall = 1.0 - smoothstep(-18.0, 20.0, box(vXY - vec2(.42,-.52)*11./.74, 5.0));
  float contact = 1.0 - smoothstep(-22.0, 5.0, box(vXY, 5.0));
  float a = (0.16 * fall + 0.22 * contact) * uFade;
  frag = vec4(0.0, 0.0, 0.0, a);
}`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type);
    if (!s) throw new Error('shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

export async function mountBoard(root: HTMLElement): Promise<void> {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas');
  const url = root.dataset['mesh'];
  if (!canvas || !url) return;
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
  if (!gl || typeof DecompressionStream === 'undefined') return;

  const mesh = await loadMesh(url);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---- GPU resources ----
  const prog = program(gl, VS, FS);
  const shadowProg = program(gl, SHADOW_VS, SHADOW_FS);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = (data: ArrayBufferView, target: number = gl.ARRAY_BUFFER) => {
    gl.bindBuffer(target, gl.createBuffer());
    gl.bufferData(target, data, gl.STATIC_DRAW);
  };
  buffer(mesh.positions);
  const aPos = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 3, gl.SHORT, false, 0, 0);
  buffer(mesh.meta);
  const aMeta = gl.getAttribLocation(prog, 'aMeta');
  gl.enableVertexAttribArray(aMeta);
  gl.vertexAttribPointer(aMeta, 2, gl.UNSIGNED_BYTE, false, 0, 0);
  buffer(mesh.indices, gl.ELEMENT_ARRAY_BUFFER);

  const shadowVao = gl.createVertexArray();
  gl.bindVertexArray(shadowVao);
  const R = 230;
  buffer(new Float32Array([-R, -R, R, -R, R, R, -R, -R, R, R, -R, R]));
  const aXY = gl.getAttribLocation(shadowProg, 'aXY');
  gl.enableVertexAttribArray(aXY);
  gl.vertexAttribPointer(aXY, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  // Bind shadow and zone maps to distinct units. A missing copper texture
  // silently samples black on all three planes in WebGL.
  for (const [unit,format,channels,size,pixels] of [
    [gl.TEXTURE0, gl.RG8, gl.RG, 1, mesh.map],
    [gl.TEXTURE1, gl.RGB8, gl.RGB, 2, mesh.copper],
  ] as const) {
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, format, mesh.mapW*size, mesh.mapH*size, 0, channels, gl.UNSIGNED_BYTE, pixels);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const edge of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,edge,gl.CLAMP_TO_EDGE);
  }

  const u = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);
  gl.useProgram(prog);
  gl.uniform1i(u(prog,'uCopper'),1);
  const uLift = u(prog,'uLift');
  const uAngle = u(prog, 'uAngle'), uPush = u(prog, 'uPush');
  const uFocus = u(prog,'uFocus');
  gl.uniform2f(u(prog, 'uSize'), mesh.w, mesh.h);
  gl.uniform3fv(u(prog, 'uBase'), mesh.palette.subarray(0,84));
  gl.uniform2fv(u(prog, 'uFinish'), mesh.palette.subarray(84));
  gl.uniform1i(u(prog, 'uShade'), 0);
  const uPixels = u(prog, 'uPixels[0]');
  const mode = document.querySelector<HTMLSelectElement>('#mode')!;
  const rgb = new Float32Array(128*3);
  const colors = palette.map(([g,r,b])=>[r!/24,g!/24,b!/24]);
  const dial = root.querySelector<HTMLButtonElement>('.dial')!;
  const phase = document.querySelector<HTMLInputElement>('#phase')!;
  const uVP = u(prog, 'uVP');
  const uEye = u(prog, 'uEye');
  const uExplode = u(prog, 'uExplode');
  const sVP = u(shadowProg, 'uVP');
  const sZ = u(shadowProg, 'uZ');
  const sFade = u(shadowProg, 'uFade');
  gl.useProgram(shadowProg);
  gl.uniform2f(u(shadowProg, 'uHalf'), mesh.w / 2, mesh.h / 2);
  gl.enable(gl.DEPTH_TEST);

  // ---- view state ----
  const view = { yaw: -119, pitch: 46, explode: 0, target: 0, sway: !still.matches && !dial.matches(':active,:focus') && dial.value==='0', t0: performance.now() };
  const labels = [...root.querySelectorAll<HTMLButtonElement>('[data-layer]')];
  const gap = root.querySelector<HTMLInputElement>('#board-gap')!;
  const lift = root.querySelector<HTMLInputElement>('#part-gap')!;
  const message = root.querySelector<HTMLElement>('.inspection')!;
  const railBox = root.querySelector<HTMLElement>('.rail')!;
  let focus = -1;
  // Tight bounds for the isolated controller, RGB array or chip passives.
  const bounds = Array.from({length:9}, () => [Infinity,-Infinity,Infinity,-Infinity,Infinity,-Infinity]);
  for(let i=0;i<mesh.meta.length/2;i++) {
    const box = bounds[mesh.meta[i*2]! >> 4]!;
    for(let j=0;j<3;j++) {
      const point = mesh.positions[i*3+j]! / 300;
      box[j*2] = Math.min(box[j*2]!,point);
      box[j*2+1] = Math.max(box[j*2+1]!,point);
    }
  }

  function frame(now: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas!.clientWidth * dpr);
    const h = Math.round(canvas!.clientHeight * dpr);
    if (canvas!.width !== w || canvas!.height !== h) { canvas!.width = w; canvas!.height = h; }
    if (!w || !h) return;
    gl!.viewport(0, 0, w, h);

    const yaw = view.yaw + (view.sway ? 12 * Math.sin(Math.PI * Math.min(1, (now - view.t0) / 2400)) : 0);
    const e = view.explode;
    // The four stops are Case (-2), Open (-1), PCB (0) and Explode (1).
    const smooth=(x:number)=>x*x*(3-2*x);
    const ease = smooth(Math.max(0,e));
    const shell = smooth(Math.min(1,Math.max(0,-e)));
    const open = smooth(Math.min(1,e+2))*shell;
    const travel = 72*open+300*(1-shell);
    const solo = focus !== -1;
    const layers = solo ? 0 : ease * gap.valueAsNumber/100;
    const parts = solo ? 0 : ease * lift.valueAsNumber/100;
    const spread = Math.max(layers,parts);
    const z = [0,36*layers,72*layers,108*layers];
    for (const travel of [32,57,82]) z.push(z[3]!+travel*parts);
    z.push(e<0 ? -travel : 1,travel);
    const a = ((yaw + spread*10 + open*6) * Math.PI) / 180;
    const p = (view.pitch * (1-.62*spread-.49*open) * Math.PI) / 180;
    const dist = 430 + 145*spread;
    const halfW=mesh.w/2+5*shell, halfH=mesh.h/2+5*shell;
    const box = bounds[focus] ?? [-halfW,halfW,-halfH,halfH,-3-6*shell-72*open,21.5+2.5*shell+72*open+z[6]!];
    const target: Vec3 = [(box[0]!+box[1]!)/2,(box[2]!+box[3]!)/2,(box[4]!+box[5]!)/2];
    // Direct column-major view projection. With Z up, the three basis rows
    // are right, up and the axis toward the camera. The fit below supplies
    // the field of view. The depth coefficients keep the 80…1200 clip range.
    const c = Math.cos(a), s = Math.sin(a), cp = Math.cos(p), sp = Math.sin(p);
    const eye: Vec3 = [target[0]+dist*cp*c, target[1]+dist*cp*s, target[2]+dist*sp];
    const vp = new Float32Array(16);
    const row = (i:number,x:number,y:number,z:number) => {
      vp[i]=x; vp[i+4]=y; vp[i+8]=z;
      vp[i+12]=-(x*eye[0]+y*eye[1]+z*eye[2]);
    };
    row(0,-s*h/w,c*h/w,0);
    row(1,-sp*c,-sp*s,cp);
    row(3,-cp*c,-cp*s,-sp);
    for(let i=2;i<16;i+=4) vp[i]=vp[i+1]! * 8/7;
    vp[14]=vp[14]! - 1200/7;

    // Fit the eight corners in clip space. Include the header pins, can tops,
    // and the increasing gap between the ground plane and components.
    let left = 1, right = -1, top = -1, bottom = 1;
    for (const x of [box[0]!,box[1]!]) for (const y of [box[2]!,box[3]!]) {
      for (const z of [box[4]!,box[5]!]) {
        const dot = (i: number) => vp[i]! * x + vp[i+4]! * y + vp[i+8]! * z + vp[i+12]!;
        const u = dot(0)/dot(3), v = dot(1)/dot(3);
        left = Math.min(left,u); right = Math.max(right,u);
        top = Math.max(top,v); bottom = Math.min(bottom,v);
      }
    }
    const rail = ease * Math.min(.4, (railBox.offsetWidth+6)*dpr/w);
    const zoom = 2 * Math.min((.935-rail)/(right-left), .866/(top-bottom));
    for (let i=0; i<16; i+=4) {
      vp[i] = zoom * vp[i]! - (zoom*(right+left)/2 + rail) * vp[i+3]!;
      vp[i+1] = zoom * vp[i+1]! - (zoom*(top+bottom)/2 - .032) * vp[i+3]!;
    }

    // Project SW1's cap with the very same matrix as the mesh. The first
    // touch can also land on its pre-rendered position before WebGL loads.
    if (view.target===-2) {
      const project = (i:number) => -64*vp[i]! - 24.5*vp[i+4]! + (21+travel)*vp[i+8]! + vp[i+12]!;
      const depth = project(3);
      dial.style.left = (50+50*project(0)/depth)+'%';
      dial.style.top = (50-50*project(1)/depth)+'%';
      dial.style.width = (1300*zoom*h/w/depth)+'%';
    }
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);

    // the floor shadow first, blended over the page, without writing depth
    const floor = -THICKNESS - 11 - 72*open;
    gl!.useProgram(shadowProg);
    gl!.uniformMatrix4fv(sVP, false, vp);
    gl!.uniform1f(sZ, floor);
    gl!.uniform1f(sFade, solo && focus>=4 ? 0 : 1 - 0.55 * spread);
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    gl!.depthMask(false);
    gl!.bindVertexArray(shadowVao);
    gl!.drawArrays(gl!.TRIANGLES, 0, 6);
    gl!.depthMask(true);
    gl!.disable(gl!.BLEND);

    gl!.useProgram(prog);
    gl!.uniformMatrix4fv(uVP, false, vp);
    gl!.uniform3fv(uEye, eye);
    const leds=pixels(mode.selectedIndex,phase.valueAsNumber);
    for (let i=0;i<leds.length;i++) rgb.set(colors[leds[i]!]!,i*3);
    gl!.uniform3fv(uPixels,rgb);
    gl!.uniform1fv(uLift, z);
    gl!.uniform1f(uAngle,-Number(dial.value)*Math.PI/12);
    gl!.uniform1f(uPush,dial.matches(':active') ? .5 : 0);
    gl!.uniform1i(uFocus, focus);
    gl!.uniform1f(uExplode, solo ? 1 : parts);
    gl!.bindVertexArray(vao);
    gl!.drawElements(gl!.TRIANGLES, mesh.indices.length, gl!.UNSIGNED_INT, 0);
  }

  function inspect(group: number): void {
    focus = group;
    root.dataset['focus'] = String(group);
    for (const el of labels) {
      const selected = Number(el.dataset['layer']) === group;
      el.setAttribute('aria-pressed', String(selected));
      if (selected) message.textContent = el.title;
    }
  }

  // ---- animation: runs only while something moves and the board is on screen ----
  let raf = 0;
  let onScreen = true;
  let inView = true;
  let last = performance.now();
  const moving = () => view.sway || Math.abs(view.explode - view.target) > 1e-3;
  const tick = (now: number) => {
    raf = 0;
    // Elapsed time keeps the separation responsive even if GPU frames are sparse.
    const dt = Math.max(0, now - last);
    last = now;
    const step = still.matches ? 3 : dt / 460;
    view.explode += Math.sign(view.target - view.explode) * Math.min(step, Math.abs(view.target - view.explode));
    if (now - view.t0 >= 2400) view.sway = false;
    frame(now);
    if (onScreen && moving()) raf = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  };
  new IntersectionObserver(([entry]) => {
    inView = !!entry?.isIntersecting;
    onScreen = inView && document.visibilityState === 'visible';
    if (onScreen) wake();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => { onScreen = inView && document.visibilityState === 'visible'; if (onScreen) wake(); });
  new ResizeObserver(() => wake()).observe(canvas);
  still.addEventListener('change', () => { view.sway = !still.matches && view.sway; wake(); });

  // ---- input: drag to turn; the view radios pull the layers apart ----
  phase.addEventListener('input', wake);
  const stopSway = () => {
    if (view.sway) {
      // keep the angle the sway had reached, so the board does not jump
      view.yaw += 12 * Math.sin(Math.PI * Math.min(1, (performance.now() - view.t0) / 2400));
      view.sway = false;
    }
  };
  dial.addEventListener('pointerdown', () => { stopSway(); wake(); });
  dial.addEventListener('lostpointercapture', wake);
  dial.addEventListener('keydown', stopSway);
  let drag: { x: number; y: number; id: number } | null = null;
  canvas.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    drag = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
    canvas.setPointerCapture(ev.pointerId);
    stopSway();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    view.yaw -= (ev.clientX - drag.x) * 0.45;
    view.pitch = Math.min(80, Math.max(12, view.pitch + (ev.clientY - drag.y) * 0.3));
    drag.x = ev.clientX;
    drag.y = ev.clientY;
    wake();
  });
  const end = (ev: PointerEvent) => { if (drag?.id === ev.pointerId) drag = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  const reset = () => {
    view.sway = false;
    inspect(-1);
    gap.value = lift.value = '100';
    view.yaw = -119;
    view.pitch = 46;
    wake();
  };
  root.querySelector('.reset')?.addEventListener('click', reset);
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    switch (ev.key) {
      case 'Home': reset(); break;
      case 'ArrowLeft': view.yaw += 10; break;
      case 'ArrowRight': view.yaw -= 10; break;
      case 'ArrowUp': view.pitch = Math.min(80, view.pitch + 5); break;
      case 'ArrowDown': view.pitch = Math.max(12, view.pitch - 5); break;
      default: return;
    }
    view.sway = false;
    ev.preventDefault();
    wake();
  });

  const radios = [...root.querySelectorAll<HTMLInputElement>('input[name="pcb-view"]')];
  const choose = () => {
    last = performance.now();
    view.target = radios.findIndex(r => r.checked)-2;
    if (view.target===1 && !gap.valueAsNumber && !lift.valueAsNumber) gap.value = lift.value = '100';
    inspect(-1);
    wake();
  };
  for (const el of labels) {
    el.disabled = false;
    el.addEventListener('click', () => {
      stopSway();
      const next = Number(el.dataset['layer']);
      inspect(next === focus ? -1 : next);
      wake();
    });
  }
  for (const el of [gap, lift]) {
    el.disabled = false;
    el.addEventListener('input', () => {
      stopSway();
      inspect(-1);
      view.explode = view.target;
      wake();
    });
  }
  radios.forEach(r => r.addEventListener('change', () => {
    stopSway();
    choose();
  }));
  choose();
  view.explode = view.target;
  if (view.target!==-2) view.sway = false;

  frame(performance.now());
  root.dataset['live'] = '';
  // If the GPU context is lost (a phone reclaiming memory), go back to the
  // rendered still rather than leaving an empty stage.
  canvas.addEventListener('webglcontextlost', () => {
    view.sway = false;
    cancelAnimationFrame(raf);
    inspect(-1);
    for(const el of [...labels,gap,lift]) el.disabled = true;
    delete root.dataset['live'];
    root.dataset['unavailable'] = '';
    root.dispatchEvent(new Event('spectra-fallback'));
  }, { once:true });
  wake();
}
