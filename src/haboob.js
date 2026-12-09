// Haboob: a monsoon night over Tempe on a fictional grid. Every frame is a pure function of film time t (0..100 s),
// so wall mode can split one storm across several devices that agree only on the clock.
// Map: window.CITY (OpenStreetMap + SRTM). Feeders, strikes, crews and customer counts are invented.
(() => {
'use strict';
const C = window.CITY, T = C.terrain;
const Q = new URLSearchParams(location.search);
const MANUAL = Q.has('manual');
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const LOOP = 100;
THREE.ColorManagement.enabled = false;

function H(x, z) {
  const fx = clamp((x - T.x0) / T.step, 0, T.nx - 1.001), fz = clamp((z - T.z0) / T.step, 0, T.nz - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, n = T.nx, h = T.h;
  const ha = h[j * n + i], hd = h[j * n + i + 1], hb = h[(j + 1) * n + i], hc = h[(j + 1) * n + i + 1];
  return u + v <= 1 ? ha + u * (hd - ha) + v * (hb - ha) : hc + (1 - u) * (hb - hc) + (1 - v) * (hd - hc);
}

// ---------- the fictional grid: 8 feeders as Voronoi cells, 5 lightning strikes ----------
const FEED = [
  ['LK-04', -2800, -950], ['UN-21', -930, -950], ['MC-03', 930, -950], ['DB-09', 2800, -950],
  ['AP-12', -2800, 950], ['RU-07', -930, 950], ['BW-16', 930, 950], ['SV-05', 2800, 950]].map(([id, x, z]) => ({ id, x, z, cust: [0, 0] }));
const nearestFeeder = (x, z) => { let b = 0, bd = 1e18; FEED.forEach((f, i) => { const d = (x - f.x) ** 2 + (z - f.z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
const ART = /^(primary|secondary|tertiary)$/;
const STRIKES = [[36, 1], [40.5, 4], [44, 6], [48.5, 2], [53, 5]].map(([t, f], k) => {
  const F = FEED[f], gx = F.x + (hash(k + 1) - .5) * 700, gz = F.z + (hash(k + 7) - .5) * 500;
  // fault sits on the nearest arterial; the crew drives in along that same street
  let best = null, bd = 1e18;
  for (const r of C.roads) if (ART.test(r.c)) r.p.forEach((v, i) => { const d = (v[0] - gx) ** 2 + (v[1] - gz) ** 2; if (d < bd) { bd = d; best = { r, i }; } });
  const P = best.r.p, far = best.i < P.length / 2 ? P.length - 1 : 0, path = [];
  for (let i = far; ; i += far > best.i ? -1 : 1) { path.push(P[i]); if (i === best.i) break; }
  if (path.length < 2) path.unshift([path[0][0] + 600, path[0][1] + 300]);
  const cum = [0]; for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const [x, z] = P[best.i];
  return { k, t, f, x, z, y: H(x, z), path, cum, tDisp: t + 3, tArr: t + 14, tIso: t + 17, tRep: t + 26 };
});
const strikeOf = []; STRIKES.forEach(s => strikeOf[s.f] = s);
const SEC_R = 650;
function slot(x, z) { const f = nearestFeeder(x, z), s = strikeOf[f]; return f * 2 + (s && Math.hypot(x - s.x, z - s.z) < SEC_R ? 1 : 0); }

// power and lamp warm-up per slot (feeder*2 + section). Recloser: two shots, then lockout.
function power(i, t) {
  const s = strikeOf[i >> 1]; if (!s) return 1; const d = t - s.t;
  if (d < 0) return 1; if (d < .35) return 0; if (d < .9) return 1; if (d < 1.2) return 0; if (d < 1.6) return 1;
  return t >= ((i & 1) ? s.tRep : s.tIso) ? 1 : 0;
}
function lastOn(i, t) { const s = strikeOf[i >> 1]; if (!s) return -1e9; let L = -1e9; for (const o of [s.t + .35, s.t + 1.2, (i & 1) ? s.tRep : s.tIso]) if (o <= t) L = o; return L; }

// lightning and cloud flashes
const flashShape = d => d < 0 || d > 1.6 ? 0 : d < .06 ? 1 : d < .13 ? .2 : d < .2 ? .85 : d < .3 ? .15 : d < .42 ? .65 : .3 * Math.exp(-(d - .42) * 7);
const CLOUDF = []; { let t = 27; let k = 0; while (t < 64) { t += 1.4 + hash(k * 3.3) * 2.8; CLOUDF.push({ t, x: (hash(k + 50) - .5) * 9000, z: (hash(k + 80) - .5) * 6000, a: .25 + hash(k + 9) * .3 }); k++; } }

// ---------- renderer & shared uniforms ----------
const coarse = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ antialias: !coarse, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shots') });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.25 : 1.75));
renderer.setSize(innerWidth, innerHeight);
$('view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#1a1f2c', 0.00012);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 5, 90000);

const U = {
  uT: { value: 0 }, uPow: { value: new Float32Array(17).fill(1) }, uWarm: { value: new Float32Array(17).fill(1) }, uLamp: { value: new Float32Array(17).fill(1) },
  uDusk: { value: 0 }, uLights: { value: 0 }, uAmb: { value: new THREE.Color() }, uSun: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(-1, .35, .45).normalize() }, uFlash: { value: 0 }, uFogCol: { value: new THREE.Color() }, uFogD: { value: .00012 },
  uStrikeP: { value: new THREE.Vector3() }, uStrikeI: { value: 0 }, uWet: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uCam: { value: new THREE.Vector3() },
  uRain: { value: 0 }, uA: { value: 0 }, uCloud: { value: 0 }, uGlow: { value: 1 }, uCloudP: { value: new THREE.Vector3() }, uCloudI: { value: 0 },
  uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uStars: { value: 0 }, uDustCol: { value: new THREE.Color() }, uDustLow: { value: new THREE.Color() }};
const FOG = 'uniform vec3 uFogCol; uniform float uFogD; varying float vFogZ; vec3 fogit(vec3 c){ return mix(c, uFogCol, 1.0 - exp(-uFogD*uFogD*vFogZ*vFogZ)); }';
const NOISE = `float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(hh(i), hh(i+vec2(1,0)), f.x), mix(hh(i+vec2(0,1)), hh(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < ${coarse ? 3 : 5}; i++){ s += a*vn(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }`;
const mat = (vs, fs, o = {}) => new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, fragmentShader: fs, ...o });

// sky dome + stars
const sky = new THREE.Mesh(new THREE.SphereGeometry(16000, 32, 16), mat(
  'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  'uniform vec3 uTop, uHor; uniform float uFlash, uLights, uCloud, uFarK; varying vec3 vP; void main(){ float y = clamp(normalize(vP).y, 0.0, 1.0); vec3 c = mix(uHor, uTop, pow(y, 0.45)); c += vec3(.5,.55,.75)*uFlash*(1.0-y*.6)*.6; c += vec3(.2,.1,.045)*uLights*pow(1.0 - y, 7.0)*(1.0 - .5*uCloud); gl_FragColor = vec4(c, 1.0); }',
  { side: THREE.BackSide, depthWrite: false }));
sky.renderOrder = -2; scene.add(sky);
{ const n = 1400, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const a = hash(i) * 6.283, e = Math.asin(.08 + hash(i + .5) * .92); p.set([Math.cos(a) * Math.cos(e) * 15000, Math.sin(e) * 15000, Math.sin(a) * Math.cos(e) * 15000], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const stars = new THREE.Points(g, mat('uniform float uPx; varying float vB; void main(){ vB = fract(sin(dot(position.xz, vec2(12.9,78.2)))*437.5); gl_PointSize = uPx*(1.0+vB*1.6); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    'uniform float uStars; varying float vB; void main(){ gl_FragColor = vec4(vec3(.8,.85,1.0)*uStars*(.35+.65*vB), 1.0); }', { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  stars.renderOrder = -1; sky.add(stars); }

// lights for the stock materials (terrain, water, parks)
const hemi = new THREE.HemisphereLight('#b9c4d8', '#7a5a3c', 1); scene.add(hemi);
const sunL = new THREE.DirectionalLight('#ffc48a', 1); sunL.position.copy(U.uSunDir.value); scene.add(sunL);
const strikeL = new THREE.PointLight('#9fb6ff', 0, 2600, 1.4); scene.add(strikeL);

// ---------- terrain: the slice in detail, then the real valley around it out to 56 km ----------
const V = window.VALLEY;
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const VHt = V ? new Int16Array(b64(V.h).buffer) : null, VLt = V ? b64(V.light) : null;
function VH(x, z) { if (!V) return 0; const n = V.n, fx = clamp((x - V.x0) / V.step, 0, n - 1.001), fz = clamp((z - V.z0) / V.step, 0, n - 1.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  return (VHt[j * n + i] * (1 - u) + VHt[j * n + i + 1] * u) * (1 - v) + (VHt[(j + 1) * n + i] * (1 - u) + VHt[(j + 1) * n + i + 1] * u) * v; }
const TX0 = T.x0, TX1 = T.x0 + (T.nx - 1) * T.step, TZ0 = T.z0, TZ1 = T.z0 + (T.nz - 1) * T.step;
const GH = (x, z) => x >= TX0 && x <= TX1 && z >= TZ0 && z <= TZ1 ? H(x, z) : VH(x, z);
// the valley's mile grid of arterials, lined up on two real section-line roads
const meanOf = (re, k) => { let s = 0, n = 0; for (const r of C.roads) if (re.test(r.n)) for (const p of r.p) { s += p[k]; n++; } return n ? s / n : 0; };
U.uGrid = { value: new THREE.Vector2(meanOf(/Rural Road$/, 0), meanOf(/University Drive$/, 1)) };
U.uFarK = { value: .3 };
const LIT = `uniform vec3 uAmb, uSun, uSunDir; uniform float uFlash, uLights, uGlow;
vec3 lit(vec3 base, vec3 n){ return base*(uAmb*(.8 + .2*n.y) + uSun*max(dot(n, uSunDir), 0.0)*.9 + vec3(.7,.78,1.)*uFlash*.55*max(n.y, .2)) + base*vec3(.5,.3,.15)*uLights*uGlow*.1; }
vec3 faceN(vec3 w){ return normalize(cross(dFdx(w), dFdy(w))); }`;
const VS_W = `varying vec3 vW; varying float vFogZ; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`;
{ const n = T.nx, m = T.nz, pos = new Float32Array(n * m * 3), col = new Float32Array(n * m * 3), idx = [];
  const lo = new THREE.Color('#b99a76'), hi = new THREE.Color('#7d5f48'), c = new THREE.Color();
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const k = j * n + i, h = T.h[k]; pos.set([T.x0 + i * T.step, h, T.z0 + j * T.step], k * 3); c.copy(lo).lerp(hi, clamp((h - 6) / 40, 0, 1)); col.set([c.r, c.g, c.b], k * 3); }
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = (j + 1) * n + i, cc = (j + 1) * n + i + 1, d = j * n + i + 1; idx.push(a, b, d, b, cc, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, mat(
    `attribute vec3 aCol; varying vec3 vC, vN, vW; varying float vFogZ; void main(){ vC = aCol; vN = normal; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${FOG} ${NOISE} ${LIT} varying vec3 vC, vN, vW;
     void main(){ float m = vn(vW.xz*.035)*.6 + vn(vW.xz*.11)*.4, g = vn(vW.xz/5.0); vec3 base = vC*(.8 + .32*m)*(.95 + .08*g);
       gl_FragColor = vec4(fogit(lit(base, normalize(vN))), 1.0); }`))); }
if (V) { const n = V.n, pos = new Float32Array(n * n * 3), li = new Float32Array(n * n), idx = [], st = coarse ? 2 : 1;
  const inside = (x, z) => x > TX0 && x < TX1 && z > TZ0 && z < TZ1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i, x = V.x0 + i * V.step, z = V.z0 + j * V.step, cx = clamp(x, TX0, TX1), cz = clamp(z, TZ0, TZ1), d = Math.hypot(x - cx, z - cz);
    let y = VHt[k]; if (d < 1500) y = lerp(H(cx, cz) - (d === 0 ? 6 : 1.5), y, sm(0, 1500, d)); pos.set([x, y, z], k * 3); li[k] = VLt[k] / 255; }
  for (let j = 0; j + st < n; j += st) for (let i = 0; i + st < n; i += st) { const x = V.x0 + i * V.step, z = V.z0 + j * V.step; if (inside(x, z) && inside(x + st * V.step, z + st * V.step)) continue;
    const a = j * n + i, b = a + n * st, c = b + st, d = a + st; idx.push(a, b, d, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aL', new THREE.BufferAttribute(li, 1)); g.setIndex(idx); g.computeVertexNormals();
  const valley = new THREE.Mesh(g, mat(
    `attribute float aL; varying float vL; varying vec3 vW, vN; varying float vFogZ; void main(){ vL = aL; vN = normal; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${NOISE} ${LIT} uniform vec3 uFogCol; uniform float uFogD, uFarK; uniform vec2 uGrid; varying float vL, vFogZ; varying vec3 vW, vN;
     void main(){ vec3 n = normalize(vN); float slope = 1.0 - n.y;
       vec3 base = mix(vec3(.66,.53,.4), vec3(.4,.3,.25), smoothstep(.06, .3, slope))*(.85 + .3*vn(vW.xz*.0012));
       float L = smoothstep(.1, .85, vL)*(1.0 - smoothstep(.1, .22, slope)), urb = smoothstep(.08, .5, vL)*(1.0 - smoothstep(.1, .22, slope));
       { float fw0 = max(fwidth(vW.x), fwidth(vW.z)); vec2 q0 = vW.xz/38.0; float rr = hh(floor(q0));
         vec3 roof = rr < .35 ? vec3(.62,.42,.33) : rr < .6 ? vec3(.78,.75,.7) : rr < .8 ? vec3(.6,.56,.5) : vec3(.38,.45,.3);
         float hood = vn(vW.xz*.0016); vec3 town = mix(mix(vec3(.6,.52,.44), vec3(.5,.5,.44), hood), roof, .55*(1.0 - clamp(fw0/30.0, 0.0, 1.0)))*(.88 + .24*vn(vW.xz*.006));
         vec2 g0 = abs(fract((vW.xz - uGrid)/1609.34 + .5) - .5)*1609.34; float w0 = max(14.0, fw0*1.2);
         float road = max(exp(-g0.x*g0.x/(w0*w0)), exp(-g0.y*g0.y/(w0*w0)))*(14.0/w0);
         base = mix(base, town, urb*.85)*(1.0 - .22*road*urb); }
       vec3 c = lit(base, n);
       float fw = max(fwidth(vW.x), fwidth(vW.z)), wl = max(12.0, fw*1.3);
       vec2 g = (vW.xz - uGrid)/1609.34, gd = abs(fract(g + .5) - .5)*1609.34, hd = abs(fract(g*2.0 + .5) - .5)*804.67;
       float near = 1.0 - clamp(fw/18.0, 0.0, 1.0), dz_ = pow(.5 + .5*cos(6.2832*vW.z/42.0), 10.0), dx_ = pow(.5 + .5*cos(6.2832*vW.x/42.0), 10.0);
       float lx = exp(-gd.x*gd.x/(wl*wl))*mix(1.0, dz_*2.2, near), lz = exp(-gd.y*gd.y/(wl*wl))*mix(1.0, dx_*2.2, near);
       float line = max(lx, lz)*(12.0/wl)*.6;
       float half_ = max(exp(-hd.x*hd.x/(wl*wl)), exp(-hd.y*hd.y/(wl*wl)))*(12.0/wl)*.3;
       vec2 q = vW.xz/34.0, cl = floor(q), f = fract(q) - (.2 + .6*vec2(hh(cl + .13), hh(cl + .71))); float r = hh(cl);
       float spk = mix(step(1.0 - .5*L, r)*exp(-dot(f, f)*160.0)*(.4 + .9*hh(cl + 4.4)), .025*L, clamp(fw/22.0, 0.0, 1.0));
       vec3 lc = mix(vec3(1.,.52,.2), vec3(1.,.86,.7), hh(floor(q) + 3.1));
       c += (vec3(1.,.6,.3)*line*1.3 + vec3(1.,.7,.45)*half_ + lc*spk*2.2 + vec3(1.,.5,.2)*.045)*L*uLights;
       float dz = vFogZ < 6000.0 ? vFogZ : 6000.0 + (vFogZ - 6000.0)*uFarK, k = uFogD; gl_FragColor = vec4(mix(c, uFogCol, 1.0 - exp(-k*k*dz*dz)), 1.0); }`));
  scene.add(valley); }

function Batch() { this.p = []; this.c = []; this.i = []; this.k = []; }
Batch.prototype.v = function (p, col, info, k) { this.p.push(p[0], p[1], p[2]); this.c.push(col.r, col.g, col.b); this.i.push(info[0], info[1], info[2], info[3]); if (k) this.k.push(k[0], k[1], k[2]); };
Batch.prototype.geo = function () { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.i, 4)); if (this.k.length) g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 3)); g.computeVertexNormals(); return g; };
function resample(p, step) { const o = [p[0]]; for (let i = 1; i < p.length; i++) { const [x0, z0] = p[i - 1], [x1, z1] = p[i], L = Math.hypot(x1 - x0, z1 - z0), k = Math.max(1, Math.ceil(L / step)); for (let t = 1; t <= k; t++) o.push([x0 + (x1 - x0) * t / k, z0 + (z1 - z0) * t / k]); } return o; }
function walkOf(p, step) { const q = resample(p, step), cum = [0]; for (let i = 1; i < q.length; i++) cum.push(cum[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); return { q, cum, L: cum[cum.length - 1] }; }
function at(w, s) { let j = 1; while (j < w.cum.length - 1 && w.cum[j] < s) j++; const a = w.q[j - 1], b = w.q[j], l = w.cum[j] - w.cum[j - 1] || 1, u = clamp((s - w.cum[j - 1]) / l, 0, 1);
  return [lerp(a[0], b[0], u), lerp(a[1], b[1], u), (b[0] - a[0]) / l, (b[1] - a[1]) / l]; }
function ribbon(b, p, w, lift, col, infoAt) {
  const q = resample(p, 14); if (q.length < 2) return; const L = [], R = [], I = [];
  for (let i = 0; i < q.length; i++) { const a = q[Math.max(0, i - 1)], c = q[Math.min(q.length - 1, i + 1)]; let dx = c[0] - a[0], dz = c[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const nx = -dz * w / 2, nz = dx * w / 2, x = q[i][0], z = q[i][1]; L.push([x + nx, Math.max(H(x + nx, z + nz), H(x, z)) + lift, z + nz]); R.push([x - nx, Math.max(H(x - nx, z - nz), H(x, z)) + lift, z - nz]); I.push(infoAt(x, z)); }
  for (let i = 0; i < q.length - 1; i++) { b.v(L[i], col, I[i]); b.v(R[i], col, I[i]); b.v(L[i + 1], col, I[i + 1]); b.v(R[i], col, I[i]); b.v(R[i + 1], col, I[i + 1]); b.v(L[i + 1], col, I[i + 1]); }
}
function flatPoly(b, ring, y, col, info, k) { const v = ring.map(([x, z]) => new THREE.Vector2(x, z)); if (v.length < 3) return;
  for (const t of THREE.ShapeUtils.triangulateShape(v, [])) for (const j of t) b.v([ring[j][0], y, ring[j][1]], col, info, k); }
const NOINFO = () => [0, 0, 0, 0];
const inPoly = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const lake = C.water.find(w => /Town Lake/.test(w.n));
const PARK_TREES = [];
{ const parks = new Batch(), grass = new THREE.Color('#5d7a45');
  C.parks.forEach((p, n) => { let lo = 1e9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of p.p) { lo = Math.min(lo, H(x, z)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    flatPoly(parks, p.p, lo + .25, grass, [0, 0, 0, 0]);
    const want = Math.min(60, Math.floor((x1 - x0) * (z1 - z0) / 900)); for (let k = 0, got = 0; k < want * 3 && got < want; k++) { const x = lerp(x0, x1, hash(n * 13.1 + k * .37)), z = lerp(z0, z1, hash(n * 7.7 + k * .91)); if (inPoly(x, z, p.p)) { PARK_TREES.push([x, z, 2.6 + hash(k + n) * 2, hash(k * 3.3 + n) < .5 ? 2 : 0]); got++; } } });
  scene.add(new THREE.Mesh(parks.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })));
  const water = new Batch(), wc = new THREE.Color('#1d4a63'), dry = new Batch(), wash = new THREE.Color('#bfa282');
  for (const p of C.water) { let lo = 1e9; for (const [x, z] of p.p) lo = Math.min(lo, H(x, z)); flatPoly(water, p.p, lo + .8, wc, [0, 0, 0, 0]); }
  for (const c of C.canals) { if (c.c === 'river') ribbon(dry, c.p, 46, .2, wash, NOINFO); else ribbon(water, c.p, c.c === 'canal' ? 14 : 4, .35, wc, NOINFO); }
  scene.add(new THREE.Mesh(dry.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  // water mirrors the sky, the lightning, and the lights on its banks
  scene.add(new THREE.Mesh(water.geo(), mat(`attribute vec3 aCol; ${VS_W.replace('void main(){', 'void main(){')}`,
    `${FOG} ${NOISE} uniform vec3 uHor, uTop, uCam; uniform float uFlash, uT, uLights, uWet; varying vec3 vW;
     void main(){ float r = fbm(vW.xz*.02 + vec2(uT*.08, uT*.05)); vec3 c = mix(vec3(.02,.05,.08), mix(uHor, uTop, .35), .55 + .3*r);
       vec3 e = normalize(vW - uCam); float st = fbm(vec2(vW.x*.12, vW.z*.004) + uT*.05);
       c += vec3(1.,.58,.26)*uLights*(.05*smoothstep(.55,.8,fbm(vW.xz*.05)) + .22*smoothstep(.55,.9,st)*smoothstep(-.05,-.5,e.y)) + vec3(.6,.7,1.)*uFlash*.8*(.6+.4*r);
       gl_FragColor = vec4(fogit(c), 1.0); }`, { side: THREE.DoubleSide }))); }

// ---------- roads: lanes, curbs and sidewalks; each lamp throws its own pool of light; bridges rise ----------
const RCLS = { residential: 0, unclassified: 0, tertiary: 1, secondary: 2, primary: 3, trunk: 4, motorway: 4 };
const LIFT = { motorway: .5, trunk: .48, primary: .45, secondary: .42, tertiary: .39, residential: .36, unclassified: .37 };
const SPACING = c => /motorway|trunk/.test(c) ? 60 : /residential|unclassified/.test(c) ? 55 : 42;
const bridgeLift = (r, s, L) => { if (!r.b) return 0; const ramp = Math.min(90, L / 3); return r.b * 7 * sm(0, ramp, s) * sm(0, ramp, L - s); };
const roadLift = r => LIFT[r.c.replace('_link', '')] || .36;
const LAMPS = [];
{ const P = [], A = [], Bv = [], push = (p, a, b) => { P.push(p[0], p[1], p[2]); A.push(a[0], a[1], a[2], a[3]); Bv.push(b[0], b[1], b[2]); };
  for (const r of C.roads) { const link = /_link/.test(r.c), cls = r.c.replace('_link', ''), rc = link ? 5 : (RCLS[cls] ?? 0), hw = r.w / 2, ww = rc <= 3 && !link ? 2.4 : 0, sp = SPACING(cls), e = hw + ww;
    const w = walkOf(r.p, 10); if (w.q.length < 2) continue; const Lf = [], Rt = [], I = [];
    for (let i = 0; i < w.q.length; i++) { const a = w.q[Math.max(0, i - 1)], c = w.q[Math.min(w.q.length - 1, i + 1)]; let dx = c[0] - a[0], dz = c[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const x = w.q[i][0], z = w.q[i][1], y0 = H(x, z), lf = roadLift(r) + bridgeLift(r, w.cum[i], w.L);
      Lf.push([x - dz * e, (r.b ? y0 : Math.max(H(x - dz * e, z + dx * e), y0)) + lf, z + dx * e]); Rt.push([x + dz * e, (r.b ? y0 : Math.max(H(x + dz * e, z - dx * e), y0)) + lf, z - dx * e]); I.push([slot(x, z), w.cum[i]]); }
    const b = [rc, r.o ? 1 : 0, sp];
    for (let i = 0; i < w.q.length - 1; i++) { const a0 = [I[i][0], I[i][1], e, hw], a1 = [I[i + 1][0], I[i + 1][1], e, hw], c0 = [I[i][0], I[i][1], -e, hw], c1 = [I[i + 1][0], I[i + 1][1], -e, hw];
      push(Lf[i], a0, b); push(Rt[i], c0, b); push(Lf[i + 1], a1, b); push(Rt[i], c0, b); push(Rt[i + 1], c1, b); push(Lf[i + 1], a1, b);
      if (r.b) for (const [E, aa, ab] of [[Lf, a0, a1], [Rt, c0, c1]]) { const p0 = E[i], p1 = E[i + 1], d0 = [p0[0], p0[1] - 1.7, p0[2]], d1 = [p1[0], p1[1] - 1.7, p1[2]], bb = [9, 0, sp];
        push(p0, aa, bb); push(d0, aa, bb); push(p1, ab, bb); push(d0, aa, bb); push(d1, ab, bb); push(p1, ab, bb); } }
    if (link) continue;
    for (let k = 0; (k + .5) * sp < w.L; k++) { const s = (k + .5) * sp, [x0, z0, dx, dz] = at(w, s), side = k % 2 ? 1 : -1, o = hw + 1.5, x = x0 - dz * side * o, z = z0 + dx * side * o, sd = hash(x * .37 + z * .11);
      LAMPS.push([x, H(x0, z0) + roadLift(r) + bridgeLift(r, s, w.L), z, slot(x, z), sd, sd < .3 ? 1 : 0, Math.atan2(dz, dx), side]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 4)); g.setAttribute('aB', new THREE.Float32BufferAttribute(Bv, 3));
  scene.add(new THREE.Mesh(g, mat(
    `attribute vec4 aA; attribute vec3 aB; uniform float uLamp[17]; varying float vL, vU, vX, vHW, vCls, vOne, vSp, vFogZ; varying vec3 vW;
     void main(){ vL = uLamp[int(aA.x+.5)]; vU = aA.y; vX = aA.z; vHW = aA.w; vCls = aB.x; vOne = aB.y; vSp = aB.z;
       vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${FOG} ${NOISE} uniform vec3 uAmb, uSun; uniform float uFlash, uWet; varying float vL, vU, vX, vHW, vCls, vOne, vSp; varying vec3 vW;
     float pool(float k){ float side = mod(k, 2.0) < .5 ? -1.0 : 1.0, du = vU - (k + .5)*vSp, dx = vX - side*(vHW + 1.5); return exp(-(du*du + dx*dx*1.4)/(vSp*vSp*.085)); }
     void main(){
       float ax = abs(vX), side = step(vHW, ax)*step(vCls, 3.5), grain = vn(vW.xz*.3)*.6 + vn(vW.xz*1.1)*.4;
       vec3 asph = vCls > 3.5 && vCls < 4.5 ? vec3(.29,.29,.3) : vCls < .5 ? vec3(.37,.36,.35) : vec3(.33,.33,.335);
       vec3 c = mix(asph*(.82 + .36*grain), vec3(.6,.58,.54)*(.9 + .2*grain), side);
       if (vCls > 8.5) c = vec3(.52,.5,.48);
       float fx = max(fwidth(vX), .015), lw = .08;
       c = mix(c, vec3(.78,.76,.72), (1.0 - smoothstep(.12, .12 + fx, abs(ax - vHW)))*step(vCls, 3.5)*(1.0 - smoothstep(.2, .6, fx)));
       float vis = (1.0 - smoothstep(.1, .4, fx))*(1.0 - side)*step(.5, vCls)*step(vCls, 5.5);
       if (vis > 0.0) {
         float xo = vOne > .5 ? vX + vHW : ax, k = xo/3.6, dl = abs(fract(k + .5) - .5)*3.6, li = floor(k + .5), nl = (vOne > .5 ? 2.0*vHW : vHW)/3.6;
         float lane = (1.0 - smoothstep(lw, lw + fx, dl))*step(.5, li)*step(li, nl - .7)*step(fract(vU/12.0), .25);
         float edge = 1.0 - smoothstep(lw, lw + fx, abs(ax - (vHW - .45)));
         float yel = vOne < .5 && vCls < 4.5 ? 1.0 - smoothstep(lw, lw + fx, abs(ax - .18)) : 0.0;
         c = mix(c, vec3(.88,.86,.82), max(lane, edge)*vis*.8); c = mix(c, vec3(.92,.72,.22), yel*vis*.85);
       }
       c *= uAmb + uSun*.6 + vec3(.8,.85,1.)*uFlash*.9;
       float k0 = floor(vU/vSp), pl = pool(k0 - 1.0) + pool(k0) + pool(k0 + 1.0), puddle = smoothstep(.45, .7, vn(vW.xz*.08)*.65 + vn(vW.xz*.23)*.35);
       c += vec3(1.,.55,.22)*vL*(.035 + .6*pl*(1.0 + uWet*(.5 + 1.3*puddle)) + uWet*.07*puddle);
       gl_FragColor = vec4(fogit(c), 1.0); }`, { side: THREE.DoubleSide }))); }

// ---------- buildings: houses with tile roofs, pools and porch lights; shops with signs; campus brick; carports ----------
const SLOT_CUST = new Float64Array(17);
const LIGHTS = { p: [], i: [] }, addLight = (x, y, z, s, ty, sd) => { LIGHTS.p.push(x, y, z); LIGHTS.i.push(s, ty, sd); };
const GLOW = { p: [], g: [] }, POOL = { p: [], a: [] }, TREES = [];
// nearest road, so a house knows its front from its back yard
const RG = new Map(), RGS = 60, rk = (x, z) => x * 100003 + z;
for (const r of C.roads) { if (/motorway/.test(r.c)) continue; for (let i = 1; i < r.p.length; i++) { const a = r.p[i - 1], b = r.p[i];
  for (let gx = Math.floor((Math.min(a[0], b[0]) - 40) / RGS); gx <= Math.floor((Math.max(a[0], b[0]) + 40) / RGS); gx++)
    for (let gz = Math.floor((Math.min(a[1], b[1]) - 40) / RGS); gz <= Math.floor((Math.max(a[1], b[1]) + 40) / RGS); gz++) { const k = rk(gx, gz); if (!RG.has(k)) RG.set(k, []); RG.get(k).push(a, b); } } }
function nearRoad(x, z) { const gx = Math.floor(x / RGS), gz = Math.floor(z / RGS); let best = null, bd = 1e18;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const L = RG.get(rk(gx + i, gz + j)); if (!L) continue;
    for (let k = 0; k < L.length; k += 2) { const a = L[k], b = L[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), px = a[0] + dx * u, pz = a[1] + dz * u, d = (x - px) ** 2 + (z - pz) ** 2; if (d < bd) { bd = d; best = [px, pz]; } } }
  return best; }
function obb(r) { let best = null;
  for (let i = 0; i < r.length; i++) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length], l = Math.hypot(x1 - x0, z1 - z0); if (l < .5) continue; const ux = (x1 - x0) / l, uz = (z1 - z0) / l;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const [x, z] of r) { const a = x * ux + z * uz, b = -x * uz + z * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0); if (!best || A < best.A) { const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; best = { A, ux, uz, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux, ha: (a1 - a0) / 2, hb: (b1 - b0) / 2 }; } }
  if (best && best.hb > best.ha) { [best.ha, best.hb] = [best.hb, best.ha]; [best.ux, best.uz] = [-best.uz, best.ux]; } return best; }
const OP = (o, a, b) => [o.cx + a * o.ux - b * o.uz, o.cz + a * o.uz + b * o.ux];
function glowRing(r, cx, cz, grow, s, ty, y) { const out = r.map(([x, z]) => { const dx = x - cx, dz = z - cz, l = Math.hypot(dx, dz) || 1; return [x + dx / l * grow, z + dz / l * grow]; });
  for (let i = 0; i < r.length; i++) { const j = (i + 1) % r.length, q = [[r[i], 1], [r[j], 1], [out[j], 0], [r[i], 1], [out[j], 0], [out[i], 0]];
    for (const [[x, z], a] of q) { GLOW.p.push(x, y(x, z), z); GLOW.g.push(s, a, ty); } } }
const BUILD = [...C.buildings];
// downtown Phoenix and Scottsdale on the horizon (illustrative massing at the real locations)
if (V) for (const [c, nT, hMax, rad] of [[V.phoenix, 34, 150, 1100], [V.scottsdale, 14, 48, 900]]) for (let k = 0; k < nT; k++) {
  const a = hash(k * 2.1 + c[0]) * 6.283, d = Math.sqrt(hash(k * 3.7 + c[1])) * rad, x = c[0] + Math.cos(a) * d, z = c[1] + Math.sin(a) * d, s = 16 + hash(k * 5.3) * 14, th = hash(k * .7) * 1.5;
  BUILD.push({ h: 18 + Math.pow(hash(k * 9.1 + c[0]), 2.2) * hMax, k: 11, far: 1, p: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [x + (u * Math.cos(th) - v * Math.sin(th)) * s, z + (u * Math.sin(th) + v * Math.cos(th)) * s]) }); }
{ const b = new Batch(), C3 = s => new THREE.Color(s);
  const STUCCO = ['#d8c3a2', '#cdb38e', '#e2d3ba', '#bfa585', '#d6b89a', '#c9a27f', '#e6dcc8', '#d2b48c'].map(C3), TILE = ['#8e4a33', '#9a5a3e', '#7b4636', '#a3653f', '#6d625a', '#857469', '#9b6b4b'].map(C3);
  const BRICK = ['#9c5b43', '#a96c4e', '#b48a66', '#8f5a45'].map(C3), METAL = ['#c9c6bd', '#bdb7aa', '#d4d1c8'].map(C3), glass = C3('#8fa0b2'), white = C3('#ece6da'), conc = C3('#a9a49b');
  const solar = C3('#1f2a3c'), canopy = C3('#d8d8d4'), panel = C3('#1c2638'), acCol = C3('#a3a39e'), rc = new THREE.Color();
  const wallsOf = (r, lo, top, col, s, seed, k, bot = lo - 1) => { let u = 0; for (let i = 0; i < r.length; i++) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length], L = Math.hypot(x1 - x0, z1 - z0);
    const A = [x0, bot, z0], B = [x1, bot, z1], Ct = [x1, top, z1], D = [x0, top, z0], ia = [s, seed, u, 0], ib = [s, seed, u + L, 0], kk = [k, lo, top];
    b.v(A, col, ia, kk); b.v(B, col, ib, kk); b.v(Ct, col, ib, kk); b.v(A, col, ia, kk); b.v(Ct, col, ib, kk); b.v(D, col, ia, kk); u += L; } };
  const box = (o, a, bb, y, wa, wb, h, col, s, kk) => { const P = (da, db, yy) => { const [x, z] = OP(o, a + da, bb + db); return [x, yy, z]; };
    const c = [P(-wa, -wb, y), P(wa, -wb, y), P(wa, wb, y), P(-wa, wb, y)], t = c.map(p => [p[0], y + h, p[2]]), inf = [s, 0, 0, 1];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.v(c[i], col, inf, kk); b.v(c[j], col, inf, kk); b.v(t[j], col, inf, kk); b.v(c[i], col, inf, kk); b.v(t[j], col, inf, kk); b.v(t[i], col, inf, kk); }
    b.v(t[0], col, inf, kk); b.v(t[1], col, inf, kk); b.v(t[2], col, inf, kk); b.v(t[0], col, inf, kk); b.v(t[2], col, inf, kk); b.v(t[3], col, inf, kk); };
  BUILD.forEach((bd, n) => { if (bd.h < 1) return;
    const r = bd.p; let lo = 1e9, cx = 0, cz = 0, area = 0;
    r.forEach(([x, z], i) => { lo = Math.min(lo, GH(x, z)); cx += x; cz += z; const [x2, z2] = r[(i + 1) % r.length]; area += x * z2 - x2 * z; });
    cx /= r.length; cz /= r.length; area = Math.abs(area) / 2;
    const k = bd.k ?? 0, s = bd.far ? 16 : slot(cx, cz), seed = hash(n * .713), pick = a => a[(n * 2654435761 >>> 0) % a.length], o = obb(r), kk = [k, lo, lo + bd.h];
    if (!bd.far && k !== 3 && k !== 9 && k !== 10) SLOT_CUST[s] += clamp(Math.round(area / 140), 1, 80);
    if (k === 1 && bd.h <= 7 && o) { // a house: stucco walls, a hipped tile roof (some flat), porch light, maybe a pool and solar panels
      const wallH = 2.8 + hash(n * 1.7) * .5, top = lo + wallH, flat = o.A > area * 1.55 || hash(n * 2.9) < .1;
      wallsOf(r, lo, top, pick(STUCCO), s, seed, 1);
      const nr = nearRoad(o.cx, o.cz); let fx = 0, fz = 1; if (nr) { fx = nr[0] - o.cx; fz = nr[1] - o.cz; const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l; }
      const ext = Math.abs(fx * o.ux + fz * o.uz) * o.ha + Math.abs(-fx * o.uz + fz * o.ux) * o.hb, px = -fz, pz = fx;
      if (flat) flatPoly(b, r, top + .3, rc.copy(pick(STUCCO)).multiplyScalar(.85), [s, seed, 0, 1], [1, lo, top]);
      else { const e = .5, A = o.ha + e, Bh = o.hb + e, rise = Bh * .42, R = Math.max(0, A - Bh), tile = pick(TILE), inf = [s, seed, 0, 1], k1 = [1, lo, top];
        const P = (a, bb, y) => { const [x, z] = OP(o, a, bb); return [x, y, z]; }, tri = (p, q, w, c = tile, kx = k1) => { b.v(p, c, inf, kx); b.v(q, c, inf, kx); b.v(w, c, inf, kx); };
        const p1 = P(-A, -Bh, top), p2 = P(A, -Bh, top), p3 = P(A, Bh, top), p4 = P(-A, Bh, top), r1 = P(-R, 0, top + rise), r2 = P(R, 0, top + rise);
        tri(p1, p2, r2); tri(p1, r2, r1); tri(p3, p4, r1); tri(p3, r1, r2); tri(p2, p3, r2); tri(p4, p1, r1);
        if (hash(n * 11.3) < .24 && A > 5) { const side = o.ux >= 0 ? 1 : -1; // the face that looks south
          const E1 = side > 0 ? p4 : p1, E2 = side > 0 ? p3 : p2, Q1 = r1, Q2 = r2, L3 = (a, c, t) => [lerp(a[0], c[0], t), lerp(a[1], c[1], t) + .22, lerp(a[2], c[2], t)];
          const at2 = (t, v) => L3(L3(E1, E2, t), L3(Q1, Q2, t), v), k20 = [20, lo, top];
          const q00 = at2(.22, .18), q10 = at2(.78, .18), q11 = at2(.72, .72), q01 = at2(.28, .72); tri(q00, q10, q11, panel, k20); tri(q00, q11, q01, panel, k20); } }
      if (hash(n * 4.3) < .75) addLight(o.cx + fx * (ext + .4), lo + 2.3, o.cz + fz * (ext + .4), s, 0, hash(n * 3.1));
      if (nr && hash(n * 5.9) < .32) { const bx = o.cx - fx * (ext + 5.5), bz = o.cz - fz * (ext + 5.5), y = H(bx, bz) + .14, c4 = [[-4, -2], [4, -2], [4, 2], [-4, 2]].map(([a, w]) => [bx + px * a + fx * w, bz + pz * a + fz * w]);
        for (const j of [0, 1, 2, 0, 2, 3]) { POOL.p.push(c4[j][0], y, c4[j][1]); POOL.a.push(s, hash(n * 6.7), j === 1 || j === 2 ? 1 : 0, j >= 2 ? 1 : 0); } }
      if (hash(n * 6.1) < .55) TREES.push([o.cx + fx * (ext + 4.5) + px * (hash(n * 7.3) - .5) * 8, o.cz + fz * (ext + 4.5) + pz * (hash(n * 7.3) - .5) * 8, 2.2 + hash(n * 8.1) * 1.6, (n % 3), s]);
      if (hash(n * 9.7) < .45) TREES.push([o.cx - fx * (ext + 10) + px * (hash(n * 3.9) - .5) * 10, o.cz - fz * (ext + 10) + pz * (hash(n * 3.9) - .5) * 10, 2.6 + hash(n * 2.2) * 1.8, ((n + 1) % 3), s]);
      return; }
    if ((k === 3 || k === 10) && Math.max(...r.map(([x, z]) => GH(x, z))) - lo > 2.5) return;
    if (k === 3 || k === 10) { // carports and gas-station canopies: a slab on posts, lit white underneath
      const y0 = lo + (k === 10 ? 5 : 2.9), y1 = y0 + (k === 10 ? .7 : .3), col = k === 10 ? canopy : area > 500 ? solar : conc;
      wallsOf(r, lo, y1, col, s, seed, k, y0); flatPoly(b, r, y1, col, [s, seed, 0, 1], [k, lo, y1]); flatPoly(b, r, y0, col, [s, seed, 0, 1], [k, lo, y1]);
      glowRing(r, cx, cz, k === 10 ? 14 : 6, s, k === 10 ? 1 : 0, (x, z) => H(x, z) + .3);
      if (k === 10) addLight(cx, y0 - .3, cz, s, 2, seed);
      return; }
    const top = lo + bd.h, tall = bd.h > 24;
    const col = tall ? glass : k === 6 ? pick(BRICK) : k === 5 ? pick(METAL) : k === 7 ? white : k === 9 ? conc : k === 8 ? white : pick(STUCCO);
    wallsOf(r, lo, top, col, s, seed, k);
    flatPoly(b, r, top - (k === 4 || k === 5 ? .7 : 0), rc.copy(col).multiplyScalar(k === 5 ? .95 : .78), [s, seed, 0, 1], kk);
    // rooftop air conditioners on the flat roofs
    if (!coarse && o && area > 220 && k !== 9 && k !== 8) { const want = Math.min(4, Math.floor(area / 500) + 1);
      for (let j = 0, got = 0; j < want * 4 && got < want; j++) { const a = (hash(n * 3.1 + j * .77) - .5) * 2 * (o.ha - 2), bb = (hash(n * 5.3 + j * 1.31) - .5) * 2 * (o.hb - 2), [x, z] = OP(o, a, bb);
        if (inPoly(x, z, r)) { box(o, a, bb, top - (k === 4 || k === 5 ? .7 : 0), .9, .7, 1.3, acCol, s, kk); got++; } } }
    if (tall) addLight(cx, top + 2, cz, s, 3, seed);
    if (k === 8 && o) for (const [a, bb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [x, z] = OP(o, a * o.ha, bb * o.hb); addLight(x, top + 16, z, s, 5, seed); }
    if (k === 2 || k === 5 || k === 12) { let u = 0; const stepL = k === 5 ? 28 : 11, floors = k === 2 ? Math.max(1, Math.round(bd.h / 3.6)) : 1; let cnt = 0;
      for (let i = 0; i < r.length && cnt < 40; i++) { const [x0, z0] = r[i], [x1, z1] = r[(i + 1) % r.length], L = Math.hypot(x1 - x0, z1 - z0);
        for (let d = stepL / 2; d < L && cnt < 40; d += stepL) { const x = lerp(x0, x1, d / L), z = lerp(z0, z1, d / L), ox = x - cx, oz = z - cz, ol = Math.hypot(ox, oz) || 1;
          for (let f = 0; f < floors; f++) { addLight(x + ox / ol * .6, lo + (k === 5 ? 5.5 : 2.6 + f * 3.6), z + oz / ol * .6, s, k === 5 ? 1 : 4, hash(u + d + f)); cnt++; } } u += L; } }
  });
  const bmesh = new THREE.Mesh(b.geo(), mat(
    `attribute vec4 aInfo; attribute vec3 aCol, aK; uniform float uPow[17]; varying vec3 vW, vC; varying float vU, vSeed, vRoof, vP, vFogZ, vK, vBase, vTop, vFar;
     void main(){ vP = uPow[int(aInfo.x+.5)]; vFar = step(15.5, aInfo.x); vSeed = aInfo.y; vU = aInfo.z; vRoof = aInfo.w; vC = aCol; vK = aK.x; vBase = aK.y; vTop = aK.z;
       vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${FOG} ${LIT} uniform vec3 uStrikeP, uCam; uniform float uT, uStrikeI;
     uniform float uFarK; varying vec3 vW, vC; varying float vU, vSeed, vRoof, vP, vK, vBase, vTop, vFar;
     float h1(float n){ return fract(sin(n)*43758.5453); }
     void main(){
       vec3 n = faceN(vW); vec3 c = lit(vC, n);
       float ds = distance(vW, uStrikeP); c += vC*vec3(.6,.75,1.)*uStrikeI*90000.0/(ds*ds + 90000.0);
       float k = floor(vK + .5), hb = vW.y - vBase;
       if (k == 20.0) { vec3 e = normalize(uCam - vW); c += uSun*pow(max(dot(reflect(-uSunDir, n), e), 0.0), 24.0)*.8 + vec3(.1,.15,.25)*.1; }
       if (vRoof < .5) {
         float fh = k == 1.0 ? 3.0 : 3.6, fy = hb/fh, fu = vU/3.1, cell = floor(fu)*1.7 + floor(fy)*31.3 + vSeed*911.0;
         float r = h1(cell), r2 = h1(cell + 5.1), far = clamp(max(fwidth(fu), fwidth(fy))*1.3, 0.0, 1.0);
         float inWin = step(.22, fract(fu))*step(fract(fu), .78)*step(.3, fract(fy))*step(fract(fy), .74);
         float on = step(r, k == 1.0 ? .7 : k == 5.0 ? .1 : k == 2.0 ? .55 : k == 4.0 ? .2 : k == 6.0 ? .32 : .38)*step(r2, uLights)*(k == 1.0 ? step(fy, 1.0) : 1.0);
         vec3 wc = mix(vec3(1.,.7,.4), vec3(.62,.78,1.), step(k == 6.0 || k == 11.0 ? .5 : .84, h1(cell + 2.3)));
         float glowK = k == 3.0 || k == 9.0 || k == 10.0 || k == 8.0 ? 0.0 : 1.0;
         c += wc*mix(inWin*on*1.3, .38*uLights*(k == 5.0 ? .2 : 1.0), far)*vP*glowK;
         float cand = step(h1(cell + 9.7), .035)*(1.0 - vP)*uLights*glowK;
         c += vec3(1.,.55,.22)*cand*mix(inWin, .04, far)*(.6 + .4*sin(uT*17.0 + r*40.0));
         if (k == 4.0 || (k == 5.0 && vTop - vBase > 7.0)) { // storefront glass at street level and a lit sign band under the parapet
           float g = step(.4, hb)*step(hb, 2.9)*step(.08, fract(vU/3.0))*(k == 4.0 ? 1.0 : 0.0);
           c = mix(c, vec3(.9,.92,.85)*(.25 + 1.1*uLights)*vP, g*(1.0 - far*.5));
           float band = step(vTop - 2.7, vW.y)*step(vW.y, vTop - 1.1), seg = floor(vU/15.0), here = step(.45, h1(seg + vSeed*77.0))*(k == 5.0 ? step(.7, h1(seg*1.3 + vSeed)) : 1.0);
           float letters = step(.38, h1(floor(vU*1.4) + floor((vW.y - vTop)*2.6)*7.1 + vSeed*13.0)), pc = h1(seg*2.1 + vSeed*5.0);
           vec3 sc = pc < .3 ? vec3(1.,.18,.14) : pc < .55 ? vec3(1.,.95,.88) : pc < .7 ? vec3(.3,.55,1.) : pc < .85 ? vec3(1.,.62,.18) : vec3(.3,1.,.5);
           c += sc*band*here*mix(letters, .5, far)*vP*(.15 + 1.5*uLights);
         }
         if (k == 9.0) { float slit = step(.4, fract(hb/3.2))*step(fract(hb/3.2), .85)*step(1.0, hb); c = mix(c, vec3(.05), slit*.7) + vec3(.8,.9,1.)*slit*.55*vP*uLights*(.6 + .4*h1(floor(vU/8.0) + floor(hb/3.2))); }
         if (k == 10.0) { float pc = h1(vSeed*31.0); c = mix(c, (pc < .33 ? vec3(1.,.15,.1) : pc < .66 ? vec3(.2,.45,1.) : vec3(.2,.85,.35))*(.4 + 1.2*uLights*vP), .85); }
       }
       float dz = vFar > .5 && vFogZ > 6000.0 ? 6000.0 + (vFogZ - 6000.0)*uFarK : vFogZ; gl_FragColor = vec4(mix(c, uFogCol, 1.0 - exp(-uFogD*uFogD*dz*dz)), 1.0);
     }`, { side: THREE.DoubleSide }));
  scene.add(bmesh); }

// pools: turquoise by day, lit from inside at night (illustrative: about a third of houses)
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(POOL.p, 3)); g.setAttribute('aP', new THREE.Float32BufferAttribute(POOL.a, 4));
  scene.add(new THREE.Mesh(g, mat(
    `attribute vec4 aP; uniform float uPow[17]; varying float vP, vS, vFogZ; varying vec2 vUv; varying vec3 vW;
     void main(){ vP = uPow[int(aP.x+.5)]; vS = aP.y; vUv = aP.zw; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${FOG} ${NOISE} uniform vec3 uAmb, uSun; uniform float uT, uLights, uFlash; varying float vP, vS; varying vec2 vUv; varying vec3 vW;
     void main(){ vec2 e = min(vUv, 1.0 - vUv); float rim = 1.0 - step(.07, min(e.x*2.0, e.y));
       float ca = fbm(vW.xz*.8 + uT*.4);
       vec3 c = vec3(.12,.5,.58)*(uAmb*1.3 + uSun*.7) + vec3(.1,.8,1.)*(.45 + .55*ca)*uLights*vP*step(vS, .72)*1.3 + vec3(.6,.7,1.)*uFlash*.3;
       c = mix(c, vec3(.75,.72,.66)*(uAmb + uSun*.6 + .05*uLights), rim);
       gl_FragColor = vec4(fogit(c), 1.0); }`, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))); }

// light spilling out from under carports and gas canopies
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(GLOW.p, 3)); g.setAttribute('aG', new THREE.Float32BufferAttribute(GLOW.g, 3));
  scene.add(new THREE.Mesh(g, mat(
    `attribute vec3 aG; uniform float uPow[17], uLights; varying vec3 vC; varying float vFogZ;
     void main(){ float p = uPow[int(aG.x+.5)]; vC = (aG.z > .5 ? vec3(1.,.98,.92)*.75 : vec3(.85,.9,1.)*.28)*aG.y*aG.y*p*uLights;
       vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `uniform float uFogD; varying vec3 vC; varying float vFogZ; void main(){ gl_FragColor = vec4(vC*exp(-uFogD*uFogD*vFogZ*vFogZ), 1.0); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }))); }

// ---------- street lamps: sodium (warms pink to orange) and LED (instant white), on real poles ----------
{ const pos = [], inf = []; for (const l of LAMPS) { pos.push(l[0], l[1] + 9, l[2]); inf.push(l[3], l[4], l[5]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aI', new THREE.Float32BufferAttribute(inf, 3));
  scene.add(new THREE.Points(g, mat(
    `attribute vec3 aI; uniform float uPow[17], uWarm[17], uDusk, uPx; varying float vB; varying vec3 vC; varying float vFogZ;
     void main(){ int i = int(aI.x+.5); float p = uPow[i];
       float dusk = clamp((uDusk - aI.y*5.0)/6.0, 0.0, 1.0), w = min(uWarm[i], dusk);
       if (aI.z > .5) { w = step(.01, dusk); vC = vec3(.85,.9,1.); } else vC = mix(vec3(.95,.3,.42), vec3(1.,.58,.2), smoothstep(.0, 1., w));
       vB = p*(aI.z > .5 ? w : .12 + .88*w)*step(.001, dusk);
       vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z; gl_PointSize = uPx*clamp(6500.0/vFogZ, 2.6, 16.0)*step(.01, vB);
       gl_Position = projectionMatrix*mv; }`,
    `${FOG} varying float vB; varying vec3 vC; void main(){ vec2 q = gl_PointCoord - .5; float d = dot(q, q)*4.0; float a = (exp(-d*5.0) + .5*exp(-d*40.0))*vB;
       a *= exp(-uFogD*uFogD*vFogZ*vFogZ*.7); gl_FragColor = vec4(vC*a, 1.0); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
}

// ---------- porch lights, wall packs, canopy LEDs, apartment walkways, red beacons, stadium lights ----------
if (V) for (const [x, z] of V.towers) addLight(x, VH(x, z) + 150, z, 16, 3, hash(x));
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(LIGHTS.p, 3)); g.setAttribute('aI', new THREE.Float32BufferAttribute(LIGHTS.i, 3));
  const pts = new THREE.Points(g, mat(
    `attribute vec3 aI; uniform float uPow[17], uLights, uT, uPx; varying vec3 vC; varying float vFogZ, vB, vFar;
     void main(){ int ty = int(aI.y+.5); float p = uPow[int(aI.x+.5)], on = p*smoothstep(aI.z*.6, aI.z*.6 + .15, uLights), sz = 1.0; vec3 c = vec3(1.,.78,.5);
       if (ty == 1) { c = vec3(1.,.55,.22); sz = 1.2; } else if (ty == 2) { c = vec3(.9,.95,1.); sz = 1.6; } else if (ty == 3) { c = vec3(1.,.12,.06); on = step(.55, fract(uT*.7 + aI.z))*step(.05, uLights); sz = 1.5; }
       else if (ty == 4) { sz = .75; c = vec3(1.,.82,.6); } else if (ty == 5) { c = vec3(.95,.97,1.); sz = 3.2; }
       vB = on; vC = c; vFar = step(15.5, aI.x); vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z;
       gl_PointSize = uPx*sz*clamp(2400.0/vFogZ, ty == 3 ? 2.2 : .9, 9.0)*step(.01, on); gl_Position = projectionMatrix*mv; }`,
    `uniform float uFogD, uFarK; varying vec3 vC; varying float vFogZ, vB, vFar; void main(){ vec2 q = gl_PointCoord - .5; float d = dot(q, q)*4.0, a = (exp(-d*6.0) + .6*exp(-d*40.0))*vB;
       float dz = vFar > .5 && vFogZ > 6000.0 ? 6000.0 + (vFogZ - 6000.0)*uFarK : vFogZ; a *= exp(-uFogD*uFogD*dz*dz*.6); gl_FragColor = vec4(vC*a, 1.0); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts); }

// ---------- traffic signals at the arterial crossings: flashing red on battery when their feeder is dark ----------
{ const art = C.roads.filter(r => ART.test(r.c) && !r.b && r.p.length > 1), G = new Map(), cs = 150, hits = [];
  art.forEach((r, ri) => { for (let i = 1; i < r.p.length; i++) { const a = r.p[i - 1], b = r.p[i];
    for (let gx = Math.floor(Math.min(a[0], b[0]) / cs); gx <= Math.floor(Math.max(a[0], b[0]) / cs); gx++) for (let gz = Math.floor(Math.min(a[1], b[1]) / cs); gz <= Math.floor(Math.max(a[1], b[1]) / cs); gz++) { const k = rk(gx, gz); if (!G.has(k)) G.set(k, []); G.get(k).push([ri, a, b]); } } });
  for (const L of G.values()) for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const [ra, a, b] = L[i], [rb, c, d] = L[j]; if (ra === rb || (art[ra].n && art[ra].n === art[rb].n)) continue;
    const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(den) < 1e-6) continue;
    const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) { const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (!hits.some(h => Math.hypot(h[0] - x, h[1] - z) < 50)) hits.push([x, z]); } }
  const pos = [], inf = []; hits.forEach(([x, z], k) => { const s = slot(x, z), y = H(x, z) + 6.5; [[1, 1, 0], [-1, -1, 0], [-1, 1, 1], [1, -1, 1]].forEach(([a, b, gp]) => { pos.push(x + a * 11, y, z + b * 11); inf.push(s, hash(k * 1.37), gp); }); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(inf, 3));
  scene.add(new THREE.Points(g, mat(
    `attribute vec3 aS; uniform float uPow[17], uT, uPx, uLights; varying vec3 vC; varying float vFogZ;
     void main(){ float p = uPow[int(aS.x+.5)], ph = mod(uT + aS.y*14.0 + aS.z*7.0, 14.0);
       vec3 c = ph < 6.0 ? vec3(.25,1.,.6) : ph < 7.0 ? vec3(1.,.72,.1) : vec3(1.,.1,.06);
       if (p < .5) c = vec3(1.,.1,.06)*step(.5, fract(uT + aS.y));
       vC = c*(.35 + .65*uLights); vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z; gl_PointSize = uPx*clamp(1700.0/vFogZ, 1.2, 6.0); gl_Position = projectionMatrix*mv; }`,
    `uniform float uFogD; varying vec3 vC; varying float vFogZ; void main(){ vec2 q = gl_PointCoord - .5; float a = exp(-dot(q, q)*14.0)*exp(-uFogD*uFogD*vFogZ*vFogZ*.7); gl_FragColor = vec4(vC*a, 1.0); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))); }

// ---------- palms, desert trees, saguaros (placement illustrative; species are what Tempe plants) ----------
const PALMS = [];
{ const lined = /Mill Avenue|Rio Salado|University Drive|Rural Road|Apache|Scottsdale Road|Priest|Lakeshore|Veterans|McClintock|College Avenue|Tempe Town Lake/;
  C.roads.forEach((r, ri) => { if (!(lined.test(r.n) || (ART.test(r.c) && hash(ri * 7.7) < .3)) || r.b) return; const w = walkOf(r.p, 10), sp = /Mill Avenue/.test(r.n) ? 15 : 24, off = r.w / 2 + 3.4;
    for (let s = sp / 2; s < w.L; s += sp) { if (!/Mill Avenue/.test(r.n) && hash(s * .13 + ri) < .25) continue; const [x0, z0, dx, dz] = at(w, s); for (const sd of [-1, 1]) PALMS.push([x0 - dz * sd * off, z0 + dx * sd * off]); } });
  if (lake) for (let i = 0; i < lake.p.length; i++) { const [x0, z0] = lake.p[i], [x1, z1] = lake.p[(i + 1) % lake.p.length], L = Math.hypot(x1 - x0, z1 - z0); let mx = 0, mz = 0; lake.p.forEach(p => { mx += p[0]; mz += p[1]; }); mx /= lake.p.length; mz /= lake.p.length;
    for (let d = 10; d < L; d += 30) { const x = lerp(x0, x1, d / L), z = lerp(z0, z1, d / L), ox = x - mx, oz = z - mz, l = Math.hypot(ox, oz) || 1; PALMS.push([x + ox / l * 12, z + oz / l * 12]); } } }
const PMAX = coarse ? 1800 : 3600; if (PALMS.length > PMAX) { const k = PALMS.length / PMAX; for (let i = 0; i < PMAX; i++) PALMS[i] = PALMS[Math.floor(i * k)]; PALMS.length = PMAX; }
const CHUNKS = [];
const instMat = fs => mat(
    `attribute vec3 aT; uniform float uLamp[17]; varying vec3 vW, vT; varying float vFogZ, vY, vLm; attribute float aPart; varying float vPart;
     void main(){ vT = aT; vPart = aPart; vY = position.y; vLm = uLamp[int(aT.x+.5)]; vec4 w = modelMatrix*instanceMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${FOG} ${LIT} varying vec3 vW, vT; varying float vY, vLm, vPart; ${fs}`);
function chunks(items, geo, material, maxD, place) { const cell = 600, groups = new Map(), m4 = new THREE.Matrix4();
  items.forEach((it, i) => { const k = rk(Math.floor(it[0] / cell), Math.floor(it[1] / cell)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  for (const idx of groups.values()) { const g = geo.clone(), at3 = new THREE.InstancedBufferAttribute(new Float32Array(idx.length * 3), 3); g.setAttribute('aT', at3);
    const m = new THREE.InstancedMesh(g, material, idx.length); let cx = 0, cz = 0;
    idx.forEach((i, j) => { const a = place(items[i], i, m4); m.setMatrixAt(j, m4); at3.setXYZ(j, a[0], a[1], a[2]); cx += items[i][0]; cz += items[i][1]; });
    m.computeBoundingSphere(); scene.add(m); CHUNKS.push({ m, x: cx / idx.length, z: cz / idx.length, d: maxD + 430 }); } }
const PARTGEO = parts => { const P = [], A = []; for (const [g, id] of parts) { const ng = g.index ? g.toNonIndexed() : g; P.push(...ng.attributes.position.array); for (let i = 0; i < ng.attributes.position.count; i++) A.push(id); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1)); return g; };
{ // Washingtonia fan palm: tall bare trunk, a brown skirt of dead fronds, a green crown
  const fronds = []; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, ca = Math.cos(a), sa = Math.sin(a), g = new THREE.BufferGeometry(), P = (r, y, w) => [ca * r - sa * w, y, sa * r + ca * w];
    g.setAttribute('position', new THREE.Float32BufferAttribute([...P(0, 17.3, 0), ...P(1.9, 17.6, .55), ...P(1.9, 17.6, -.55), ...P(1.9, 17.6, .55), ...P(3.3, 16.5, 0), ...P(1.9, 17.6, -.55)], 3)); fronds.push([g, 2]); }
  const geo = PARTGEO([[new THREE.CylinderGeometry(.24, .34, 17, 4, 1, true).translate(0, 8.5, 0), 0], [new THREE.CylinderGeometry(.85, .5, 2.2, 5, 1, true).translate(0, 16, 0), 1], ...fronds]);
  const palmMat = instMat(`void main(){ vec3 base = vPart < .5 ? vec3(.42,.36,.3) : vPart < 1.5 ? vec3(.45,.33,.2) : vec3(.33,.42,.22)*(.8 + .4*vT.y);
      vec3 c = lit(base, faceN(vW)*(vPart > 1.5 ? 1.0 : 1.0)); c += base*vec3(1.,.55,.25)*vLm*(vPart < .5 ? .9*(1.0 - vY/18.0) : .35);
      gl_FragColor = vec4(fogit(c), 1.0); }`);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  chunks(PALMS, geo, palmMat, 3200, ([x, z], i, m4) => { const k = .78 + hash(i * 1.3) * .45; e.set((hash(i * 2.1) - .5) * .06, hash(i * 3.3) * 6.28, (hash(i * 4.4) - .5) * .06); q.setFromEuler(e); m4.compose(p.set(x, H(x, z), z), q, sc.set(k, k, k)); return [slot(x, z), hash(i * 5.5), 0]; }); }
{ // mesquite, palo verde and ash: low rounded canopies
  const all = [...TREES, ...PARK_TREES.map(([x, z, r, v]) => [x, z, r, v, slot(x, z)])], N = coarse ? Math.min(all.length, 2500) : all.length;
  const geo = PARTGEO([[new THREE.IcosahedronGeometry(1, 0), 0]]);
  const treeMat = instMat(`void main(){ vec3 base = vT.y < .5 ? vec3(.24,.3,.16) : vT.y < 1.5 ? vec3(.4,.48,.24) : vec3(.27,.35,.22);
      vec3 c = lit(base*(.85 + .3*fract(vW.x*.37 + vW.z*.11)), faceN(vW)) + base*vec3(1.,.55,.25)*vLm*.25; gl_FragColor = vec4(fogit(c), 1.0); }`);
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), pick = Array.from({ length: N }, (_, i) => all[Math.floor(i * all.length / N)]);
  chunks(pick, geo, treeMat, 2000, ([x, z, r, v, s], i, m4) => { q.setFromAxisAngle(p.set(0, 1, 0), hash(i) * 6.28); m4.compose(p.set(x, H(x, z) + r * .55 + 1.4, z), q, sc.set(r, r * .62, r)); return [s, v, 0]; }); }
{ // saguaros on Hayden Butte
  const pk = C.peaks.find(p => /Hayden/.test(p.n)); if (pk) { const [px, pz] = pk.p, top = H(px, pz), S = [];
    for (let k = 0; k < 400 && S.length < 90; k++) { const a = hash(k * 1.9) * 6.283, d = 30 + hash(k * 2.7) * 360, x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d; if (H(x, z) > top * .25 + 4) S.push([x, z]); }
    const arm = (s, y) => new THREE.CylinderGeometry(.22, .22, 2.4, 6).translate(s * 1.1, y, 0), elbow = (s, y) => new THREE.CylinderGeometry(.2, .2, 1.1, 6).rotateZ(Math.PI / 2).translate(s * .6, y, 0);
    const geo = PARTGEO([[new THREE.CylinderGeometry(.32, .36, 8, 7).translate(0, 4, 0), 0], [arm(1, 5.6), 0], [elbow(1, 4.4), 0], [arm(-1, 4.9), 0], [elbow(-1, 3.7), 0]]);
    const q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    chunks(S, geo, instMat(`void main(){ vec3 c = lit(vec3(.3,.4,.24), faceN(vW)); gl_FragColor = vec4(fogit(c), 1.0); }`), 2600, ([x, z], i, m4) => { const k = .7 + hash(i * 3.1) * .6; q.setFromAxisAngle(p.set(0, 1, 0), hash(i * 7.1) * 6.28); m4.compose(p.set(x, H(x, z) - .3, z), q, sc.set(k, k, k)); return [0, 0, 0]; });
    // the gold A on the butte's south face
    const A = [[-9, 0], [-5.2, 0], [1.6, 21], [-1.6, 21], [5.2, 0], [9, 0], [1.6, 21], [-1.6, 21], [-4.6, 6.5], [4.6, 6.5], [3.4, 10.2], [-3.4, 10.2]], Aq = [[0, 1, 2, 0, 2, 3], [4, 5, 6, 4, 6, 7], [8, 9, 10, 8, 10, 11]];
    const ap = []; for (const quad of Aq) for (const j of quad) { const [a, h] = A[j], x = px + a * 1.2, z = pz + 125 - h * 1.2; ap.push(x, H(x, z) + .8, z); }
    const ag = new THREE.BufferGeometry(); ag.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3));
    scene.add(new THREE.Mesh(ag, mat(VS_W, `${FOG} uniform vec3 uAmb, uSun; uniform float uLights, uFlash; void main(){ vec3 c = vec3(1.,.76,.2)*(uAmb*1.4 + uSun*.8 + .55*uLights + uFlash*.6); gl_FragColor = vec4(fogit(c), 1.0); }`,
      { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }))); } }

// lamp poles with a mast arm reaching over the road
{ const geo = PARTGEO([[new THREE.CylinderGeometry(.12, .15, 9, 3, 1, true).translate(0, 4.5, 0), 0], [new THREE.CylinderGeometry(.08, .08, 2.2, 3, 1, true).rotateZ(Math.PI / 2).translate(1.1, 8.9, 0), 0]]);
  const qq = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
  chunks(LAMPS.map(l => [l[0], l[2], l]), geo, instMat(`void main(){ gl_FragColor = vec4(fogit(lit(vec3(.34,.34,.35), faceN(vW))), 1.0); }`), 1500, ([, , l], i, m4) => {
    qq.setFromAxisAngle(up, Math.atan2(l[7] * Math.cos(l[6]), l[7] * Math.sin(l[6]))); m4.compose(pv.set(l[0], l[1], l[2]), qq, one); return [0, 0, 0]; }); }

// ---------- traffic: car bodies with headlights one way and tail lights the other ----------
const cars = [];
{ const ways = C.roads.filter(r => /^(motorway|trunk|primary|secondary)$/.test(r.c) && r.p.length > 1).map(r => { const w = walkOf(r.p, 20); return { ...w, r, o: r.o, c: r.c, y0: roadLift(r) }; }).filter(w => w.L > 120);
  const total = ways.reduce((a, w) => a + w.L, 0); let k = 0;
  for (const w of ways) { const n = Math.max(1, Math.round(w.L / total * (coarse ? 500 : 900))); for (let i = 0; i < n; i++, k++) { const dir = w.o ? 1 : (hash(k * 1.9) < .5 ? 1 : -1); cars.push({ w, off: hash(k * 3.1) * w.L, v: (w.c === 'motorway' ? 26 : 14) * (.8 + hash(k * 5.7) * .4) * dir, lane: dir * (2.2 + (hash(k * 8.3) < .5 ? 0 : 3.4)) }); } } }
const carGeo = new THREE.BufferGeometry(); carGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cars.length * 3), 3)); carGeo.setAttribute('aD', new THREE.Float32BufferAttribute(cars.map(c => c.v > 0 ? 1 : 0), 1));
scene.add(new THREE.Points(carGeo, mat(
  `attribute float aD; uniform float uPx, uLights; varying vec3 vC; varying float vFogZ; void main(){ vC = aD > .5 ? vec3(1.,.95,.8) : vec3(1.,.12,.08)*.8; vC *= .25 + .75*uLights;
     vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z; gl_PointSize = uPx*clamp(3000.0/vFogZ, 1.5, 9.0); gl_Position = projectionMatrix*mv; }`,
  `${FOG} varying vec3 vC; void main(){ vec2 q = gl_PointCoord - .5; float a = exp(-dot(q,q)*14.0); a *= exp(-uFogD*uFogD*vFogZ*vFogZ*.8); gl_FragColor = vec4(vC*a, 1.0); }`,
  { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
const carBodies = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 1.35, 4.6).translate(0, .68, 0), mat(
  `attribute vec3 aT; varying vec3 vW, vT; varying float vFogZ; void main(){ vT = aT; vec4 w = modelMatrix*instanceMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
  `${FOG} ${LIT} varying vec3 vW, vT; void main(){ gl_FragColor = vec4(fogit(lit(vT, faceN(vW)) + vT*.12*uLights), 1.0); }`), cars.length);
{ const at3 = new THREE.InstancedBufferAttribute(new Float32Array(cars.length * 3), 3), PALC = ['#e8e8e8', '#202226', '#8a8d92', '#5b5f66', '#9b1e1e', '#1f3c6e', '#c9c3b5', '#2e4a3a'].map(c => new THREE.Color(c));
  cars.forEach((c, i) => { const p = PALC[Math.floor(hash(i * 9.9) * PALC.length)]; at3.setXYZ(i, p.r, p.g, p.b); }); carBodies.geometry.setAttribute('aT', at3); carBodies.frustumCulled = false; scene.add(carBodies); }
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pv = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
function placeCars(t) { const a = carGeo.attributes.position.array, slow = 1 - .55 * sm(18, 26, t) * (1 - sm(40, 60, t));
  cars.forEach((c, i) => { const w = c.w; let s = ((c.off + c.v * t * slow) % w.L + w.L) % w.L; let j = 1; while (j < w.cum.length - 1 && w.cum[j] < s) j++;
    const u = (s - w.cum[j - 1]) / (w.cum[j] - w.cum[j - 1] || 1), p0 = w.q[j - 1], p1 = w.q[j], dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1;
    const x = lerp(p0[0], p1[0], u) - dz / l * c.lane, z = lerp(p0[1], p1[1], u) + dx / l * c.lane, y = H(x, z) + w.y0 + bridgeLift(w.r, s, w.L);
    const hd = c.v > 0 ? 1 : -1, fx = x + dx / l * 2.4 * hd, fz = z + dz / l * 2.4 * hd;
    a[i * 3] = fx; a[i * 3 + 1] = y + .9; a[i * 3 + 2] = fz;
    _q.setFromAxisAngle(_up, Math.atan2(dx, dz)); _m4.compose(_pv.set(x, y, z), _q, _one); carBodies.setMatrixAt(i, _m4); });
  carGeo.attributes.position.needsUpdate = true; carBodies.instanceMatrix.needsUpdate = true; }

// ---------- arrivals into Sky Harbor over Town Lake (runways 26 and 25L; held on the ground during the storm) ----------
const PLANES = { geo: new THREE.BufferGeometry(), n: 8 };
{ PLANES.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PLANES.n * 4 * 3), 3)); PLANES.geo.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(PLANES.n * 4 * 4), 4));
  const pl = new THREE.Points(PLANES.geo, mat(
    `attribute vec4 aC; uniform float uPx; varying vec4 vC; varying float vFogZ; void main(){ vC = aC; vec4 mv = modelViewMatrix*vec4(position,1.0); vFogZ = -mv.z; gl_PointSize = uPx*aC.w*clamp(9000.0/vFogZ, 1.4, 14.0)*step(.01, aC.w); gl_Position = projectionMatrix*mv; }`,
    `uniform float uFogD; varying vec4 vC; varying float vFogZ; void main(){ vec2 q = gl_PointCoord - .5; float d = dot(q, q)*4.0, a = exp(-d*5.0) + .5*exp(-d*40.0); a *= exp(-uFogD*uFogD*vFogZ*vFogZ*.35); gl_FragColor = vec4(vC.rgb*a, 1.0); }`,
    { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); pl.frustumCulled = false; scene.add(pl); }
const RWY = [[-7766, -1630], [-8045, -787]], APPR = [.9986, -.0523];
function placePlanes(t) { const P = PLANES.geo.attributes.position.array, A = PLANES.geo.attributes.aC.array, vis = (1 - sm(15, 19, t)) + sm(80, 86, t), base = V ? VH(RWY[0][0], RWY[0][1]) : 0;
  for (let i = 0; i < PLANES.n; i++) { const rw = RWY[i % 2], d = 36000 - ((t * 72 + i * 4500 + (i % 2) * 2200) % 36000), x = rw[0] + APPR[0] * d, z = rw[1] + APPR[1] * d, y = base + 15 + (d + 300) * .0524;
    const lights = [[x - APPR[0] * 8, y - 2, z - APPR[1] * 8, 1, .97, .9, 2.6 * vis * sm(36000, 20000, d)], [x - APPR[1] * 17, y, z + APPR[0] * 17, 1, .1, .08, .9 * vis], [x + APPR[1] * 17, y, z - APPR[0] * 17, .1, 1, .3, .9 * vis], [x, y + 3, z, 1, .15, .1, 1.3 * vis * (Math.sin(t * 6 + i) > .6 ? 1 : 0)]];
    lights.forEach((l, j) => { P.set(l.slice(0, 3), (i * 4 + j) * 3); A.set(l.slice(3), (i * 4 + j) * 4); }); }
  PLANES.geo.attributes.position.needsUpdate = PLANES.geo.attributes.aC.needsUpdate = true; }

// ---------- the haboob: three billowing walls of dust rolling north-west ----------
const DUSTDIR = new THREE.Vector2(-.8, -.6);
const walls = [0, 380, 950].map((lag, k) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(22000, 1900 * (1 + k * .2), 1, 1), mat(
    `varying vec2 vUv; varying float vZ; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `${NOISE} uniform float uT, uA, uFlash, uGlow; uniform vec3 uDustCol, uDustLow; varying vec2 vUv; varying float vZ;
     void main(){ float k = ${k.toFixed(1)};
       vec2 p = vec2(vUv.x*22.0 + k*3.1, vUv.y*2.2);
       float f = fbm(p + vec2(uT*.05, -uT*.11));
       float crest = .42 + .3*fbm(vec2(vUv.x*7.0 + k*5.0 + uT*.03, uT*.04 + k)) + .12*fbm(vec2(vUv.x*48.0 + k, uT*.15 - vUv.y*3.0));
       float body = smoothstep(crest + .015, crest - .1, vUv.y);
       float a = body*(.6 + .4*f)*uA*smoothstep(0.0, .1, vUv.x)*smoothstep(1.0, .9, vUv.x)*(1.0 - k*.18)*smoothstep(250.0, 1400.0, vZ)*smoothstep(.03, .22, vUv.y);
       float rim = smoothstep(crest - .12, crest, vUv.y);
       vec3 c = mix(uDustLow*(.6 + .6*uGlow), uDustCol, smoothstep(0.0, .6, vUv.y))*(.65 + .6*f) + vec3(.35,.22,.14)*rim*(.5 + .5*f) + vec3(1.,.75,.5)*uFlash*.35;
       gl_FragColor = vec4(c, a); }`,
    { transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  m.rotation.y = Math.atan2(DUSTDIR.x, DUSTDIR.y); m.userData.lag = lag; m.renderOrder = 3 - k; scene.add(m); return m; });

// ---------- storm clouds, rain, lightning ----------
const clouds = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), mat(
  `varying vec3 vW; varying float vFogZ; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix*w; vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
  `${NOISE} uniform float uT, uCloud, uFlash, uGlow, uLights, uCloudI; uniform vec3 uCloudP, uHor; varying vec3 vW; varying float vFogZ;
   void main(){ float f = fbm(vW.xz*.00022 + vec2(uT*.006, uT*.004)); float a = uCloud*smoothstep(.25, .65, f);
     vec3 c = vec3(.05,.055,.07) + vec3(.35,.2,.1)*uGlow*uLights*.22 + vec3(.6,.65,.95)*uFlash*.7*f;
     c += vec3(.75,.8,1.)*uCloudI*exp(-distance(vW.xz, uCloudP.xz)/1600.0)*f*2.0;
     a *= 1.0 - smoothstep(14000.0, 24000.0, vFogZ); gl_FragColor = vec4(mix(c, uHor, smoothstep(6000.0, 20000.0, vFogZ)*.6), a); }`,
  { transparent: true, depthWrite: false, side: THREE.DoubleSide }));
clouds.rotation.x = -Math.PI / 2; clouds.position.y = 1650; scene.add(clouds);
{ const n = coarse ? 7000 : 14000, a = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) { const x = (hash(i * 1.1) - .5) * 1600, y = hash(i * 2.3) * 900, z = (hash(i * 3.7) - .5) * 1600; a.set([x, y, z, 0, x, y, z, 1], i * 8); }
  const g = new THREE.BufferGeometry(); g.setAttribute('aR', new THREE.BufferAttribute(a, 4)); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  const rain = new THREE.LineSegments(g, mat(
    `attribute vec4 aR; uniform float uT; uniform vec3 uCam; varying float vFogZ, vE;
     void main(){ float y = mod(aR.y - uT*140.0, 900.0); vec3 p = vec3(uCam.x + aR.x, uCam.y - 520.0 + y, uCam.z + aR.z) + aR.w*vec3(-6.0, 22.0, -4.0);
       vE = aR.w; vec4 mv = viewMatrix*vec4(p,1.0); vFogZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
    `uniform float uRain, uFlash; varying float vFogZ, vE; void main(){ float a = uRain*.32*(1.0 - smoothstep(300.0, 1100.0, vFogZ))*(.4 + .6*vE);
       gl_FragColor = vec4(vec3(.55,.62,.75)*(.5 + uFlash*1.8), a); }`, { transparent: true, depthWrite: false }));
  rain.frustumCulled = false; scene.add(rain); }

function boltPoints(k, s) {
  let pts = [[s.x + (hash(k + 3) - .5) * 900, 1650, s.z + (hash(k + 4) - .5) * 900], [s.x, s.y + 12, s.z]], sd = k * 97;
  for (let d = 0; d < 6; d++) { const o = []; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * .3;
      o.push(a, [(a[0] + b[0]) / 2 + (hash(sd++) - .5) * L, (a[1] + b[1]) / 2 + (hash(sd++) - .5) * L * .3, (a[2] + b[2]) / 2 + (hash(sd++) - .5) * L]); } o.push(pts[pts.length - 1]); pts = o; }
  const segs = []; for (let i = 0; i < pts.length - 1; i++) segs.push([pts[i], pts[i + 1], 1]);
  for (let br = 0; br < 4; br++) { let p = pts[8 + Math.floor(hash(sd++) * 30)]; for (let j = 0; j < 9; j++) { const q = [p[0] + (hash(sd++) - .5) * 90, p[1] - 30 - hash(sd++) * 50, p[2] + (hash(sd++) - .5) * 90]; segs.push([p, q, .45]); p = q; } }
  return segs;
}
const BOLTS = STRIKES.map((s, k) => boltPoints(k, s));
const boltGeo = new THREE.BufferGeometry(), BMAX = 2 * 6 * 200;
boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BMAX * 3), 3)); boltGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(BMAX * 3), 3));
const boltMesh = new THREE.Mesh(boltGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
boltMesh.frustumCulled = false; scene.add(boltMesh);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
function drawBolt(segs, inten) {
  const P = boltGeo.attributes.position.array, Cc = boltGeo.attributes.color.array; let n = 0;
  if (segs && inten > .02) for (const pass of [[26, .2, .28, .7], [5, 1, 1, 1]]) for (const [a, b, w] of segs) { if (n + 6 > BMAX) break;
    _a.fromArray(a); _b.fromArray(b); _d.subVectors(_b, _a); _v.subVectors(camera.position, _a); _s.crossVectors(_d, _v).normalize().multiplyScalar(pass[0] * w * .5);
    const q = [[_a.x - _s.x, _a.y - _s.y, _a.z - _s.z], [_a.x + _s.x, _a.y + _s.y, _a.z + _s.z], [_b.x + _s.x, _b.y + _s.y, _b.z + _s.z], [_b.x - _s.x, _b.y - _s.y, _b.z - _s.z]];
    for (const k of [0, 1, 2, 0, 2, 3]) { P.set(q[k], n * 3); Cc.set([pass[1] * inten * w, pass[2] * inten * w, pass[3] * inten * w], n * 3); n++; } }
  boltGeo.setDrawRange(0, n); boltGeo.attributes.position.needsUpdate = boltGeo.attributes.color.needsUpdate = true;
}
// transformer flash at the strike, and the fault marker on the ground
const zap = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#5fe8ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(.25, 'rgba(160,240,255,.8)'); g.addColorStop(1, 'rgba(0,120,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })() }));
scene.add(zap);
const rings = STRIKES.map(s => { const m = new THREE.Mesh(new THREE.RingGeometry(SEC_R - 14, SEC_R, 96), new THREE.MeshBasicMaterial({ color: '#ff5a3c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.set(s.x, s.y + 30, s.z); scene.add(m); return m; });

// crews: amber beacons driving in along the faulted street
const crewGeo = new THREE.BufferGeometry(); crewGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STRIKES.length * 3), 3)); crewGeo.setAttribute('aOn', new THREE.BufferAttribute(new Float32Array(STRIKES.length), 1));
const crewPts = new THREE.Points(crewGeo, mat(
  `attribute float aOn; uniform float uPx; varying float vOn; void main(){ vOn = aOn; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = uPx*clamp(9000.0/-mv.z, 6.0, 30.0)*step(.01, aOn); gl_Position = projectionMatrix*mv; }`,
  `varying float vOn; void main(){ vec2 q = gl_PointCoord - .5; float d = dot(q,q)*4.0; float a = (exp(-d*4.0)*.8 + exp(-d*30.0))*vOn; gl_FragColor = vec4(vec3(1.,.62,.1)*a, 1.0); }`,
  { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
crewPts.frustumCulled = false; scene.add(crewPts);
function crewAt(s, t) { if (t < s.tDisp || t > s.tRep + 5) return null; const u = sm(s.tDisp, s.tArr, t) * s.cum[s.cum.length - 1]; let j = 1; while (j < s.cum.length - 1 && s.cum[j] < u) j++;
  const p0 = s.path[j - 1], p1 = s.path[j], f = (u - s.cum[j - 1]) / (s.cum[j] - s.cum[j - 1] || 1), x = lerp(p0[0], p1[0], f), z = lerp(p0[1], p1[1], f); return [x, H(x, z) + 6, z]; }

// ---------- director: a camera path through the night (Catmull-Rom over keys) ----------
// [t, azimuth deg (0 = camera south of target), distance, height, target x, target z]
const KEYS = [[0, -115, 5200, 1150, -300, 0], [5, -40, 900, 140, -2900, 150], [10, -5, 720, 115, -2500, -330], [15, -60, 1500, 330, -1900, -700], [21, -133, 2900, 560, 500, 300], [30, -126, 2000, 330, 300, 150],
  [37, -95, 2300, 520, -400, -300], [45, -45, 2500, 620, -200, 0], [53, 5, 2300, 640, 300, 200], [60, 40, 1900, 2500, 0, 0],
  [70, 70, 1400, 3500, 0, 0], [80, 105, 2400, 2400, 0, 0], [91, 150, 4200, 1300, 0, -100], [100, 210, 4600, 1350, 0, 0]];
function cr(p0, p1, p2, p3, u) { return .5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u); }
function director(t) { let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] <= t) i++;
  const k0 = KEYS[Math.max(0, i - 1)], k1 = KEYS[i], k2 = KEYS[i + 1], k3 = KEYS[Math.min(KEYS.length - 1, i + 2)], u = clamp((t - k1[0]) / (k2[0] - k1[0]), 0, 1);
  return [1, 2, 3, 4, 5].map(j => cr(k0[j], k1[j], k2[j], k3[j], u)); }
const look = { yaw: 0, pitch: 0, zoom: 1, idle: 99 };

// ---------- story text ----------
const fmt = n => n.toLocaleString('en-US');
const STRIKE_CUST = STRIKES.map(s => SLOT_CUST[s.f * 2] + SLOT_CUST[s.f * 2 + 1]);
const EVENTS = [[3, 'Sunset. 109°F at the airport today, dew points climbing'], [9, 'Dust storm warning: wall of dust moving north-west at 35 mph'],
  [21, 'Haboob over Tempe. Visibility under a quarter mile'], [31, 'Monsoon cell collapsing over the dust'], [89, 'All feeders restored. The storm moves east']];
STRIKES.forEach((s, k) => { const id = FEED[s.f].id;
  EVENTS.push([s.t + 1.7, `${id}: lightning strike, recloser 2 shots, locked out. ${fmt(STRIKE_CUST[k])} customers`, 'bad'],
    [s.tDisp, `Troubleshooter dispatched to ${id}`], [s.tIso, `${id}: fault isolated, ${fmt(SLOT_CUST[s.f * 2])} back by switching`, 'ok'],
    [s.tRep, `${id}: span repaired, all customers restored`, 'ok']); });
EVENTS.sort((a, b) => a[0] - b[0]);
// narration: [start s, length s, caption]; audio/narration.mp3 is one 100 s track voiced locally (Kokoro), lines at these times
const NARR = [[0.4, 5.76, "Tempe, Arizona. Seven-thirty on a summer evening, and it's still a hundred and nine degrees."], [6.9, 6.64, "Monsoon season. To the south-east, a storm is collapsing, and its cold air races out along the ground."], [14.0, 7.3, "It lifts dry soil from the farm fields and desert between Tucson and Phoenix, and drives it north-west, toward the Valley."], [22.0, 6.44, "A haboob: a wall of dust thousands of feet high. On the freeways, drivers can lose the road in seconds."], [30.0, 5.0, "The dust can carry Valley fever spores. And right behind it, the storm breaks open."], [38.0, 8.82, "Lightning hits a power line. A device called a recloser cuts the power, and tries it again, twice. When the fault is still there, it locks out."], [47.3, 1.54, "Another line. And another."], [54.5, 8.6, "Five lines down in about an hour. Almost nineteen thousand customers in the dark, on a night when air conditioning is a matter of safety."], [64, 7.72, "Crews drive each line until they find the fault. They open switches on both sides of it, and the rest of the line comes back first."], [73, 3.66, "Then they rebuild the broken span itself, in the wind and the rain."], [80, 2.03, "Street by street, the lights return."], [84.6, 7.35, "By one-thirty, the storm has moved east, and the dust has settled across the Valley, on cars, pools and power lines."], [92.8, 5.71, "Every customer is back. Most of Tempe will sleep through it. The people who brought the power back won't."]];
const cueAt = (t, pad = 0) => NARR.find(c => t >= c[0] - pad && t < c[0] + c[1] + pad);
const clockAt = t => { const m = 19 * 60 + 30 + t * 4, h = Math.floor(m / 60) % 24, mm = Math.floor(m % 60); return `${(h + 11) % 12 + 1}:${String(mm).padStart(2, '0')} ${h >= 12 && h < 24 ? 'PM' : 'AM'}`; };
const phaseAt = t => t < 9 ? 'Dusk' : t < 31 ? 'Dust storm' : t < 56 ? 'Monsoon storm' : t < 86 ? 'Restoration' : 'All clear';
function status(f, t) { const s = strikeOf[f]; if (!s || t < s.t) return ['Energized', '']; const d = t - s.t;
  if (d < 1.6) return ['Reclosing', 'warn']; if (t < s.tDisp) return ['Locked out', 'bad']; if (t < s.tArr) return ['Crew en route', 'bad']; if (t < s.tIso) return ['Patrolling', 'bad'];
  if (t < s.tRep) return ['Partly restored', 'warn']; return ['Restored', 'ok']; }

// ---------- HUD ----------
const board = $('board'); FEED.forEach((f, i) => { const r = document.createElement('div'); r.className = 'hb-row'; r.innerHTML = `<b>${f.id}</b><span></span>`; board.appendChild(r); f.row = r; });
const tags = STRIKES.map(s => { const d = document.createElement('div'); d.className = 'hb-tag'; $('tags').appendChild(d); return d; });
const places = [];
{ const lake = C.water.find(w => /Town Lake/.test(w.n)); if (lake) { let x = 0, z = 0; lake.p.forEach(p => { x += p[0]; z += p[1]; }); places.push(['Tempe Town Lake', x / lake.p.length, z / lake.p.length]); }
  for (const p of C.peaks) places.push([p.n, p.p[0], p.p[1]]);
  if (V) { places.push(['Downtown Phoenix', V.phoenix[0], V.phoenix[1], 300], ['South Mountain', V.towers[0][0], V.towers[0][1], 330]); } }
const placeEls = places.map(([n]) => { const d = document.createElement('div'); d.className = 'hb-place'; d.textContent = n; $('tags').appendChild(d); return d; });
const _p = new THREE.Vector3();
function pin(el, x, y, z, show) { _p.set(x, y, z).project(camera); const vis = show && _p.z < 1 && Math.abs(_p.x) < 1.1 && Math.abs(_p.y) < 1.1;
  el.style.display = vis ? '' : 'none'; if (vis) el.style.transform = `translate(${(_p.x * .5 + .5) * innerWidth}px, ${(-_p.y * .5 + .5) * innerHeight}px)`; }

// ---------- sound: wind, rain, a drone, thunder delayed by distance, a chime per restore ----------
const AU = { ctx: null };
// one mix graph, built for live play (AudioContext) and for the downloadable films (OfflineAudioContext)
function buildMix(ctx, dest) {
  const M = { ctx }, out = M.out = ctx.createGain(); out.gain.value = .9; out.connect(dest);
  const nb = M.nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); let r = 12345; for (let i = 0; i < d.length; i++) { r = (r * 16807) % 2147483647; d[i] = r / 1073741823.5 - 1; }
  const loop = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(out); s.start(); return { g, fl }; };
  M.wind = loop('bandpass', 380, .6); M.rain = loop('highpass', 1800, .3);
  M.drone = ctx.createGain(); M.drone.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; M.drone.connect(lp).connect(out);
  M.osc = [55, 82.41, 130.81, 164.81].map((f, i) => { const o = ctx.createOscillator(); o.type = i % 2 ? 'triangle' : 'sine'; o.frequency.value = f; o.detune.value = (i - 1.5) * 6; o.connect(M.drone); o.start(); return o; });
  return M;
}
function thunderAt(M, at, dist) { const ctx = M.ctx, t0 = at + clamp(dist / 343 * .3, .05, 4);
  const s = ctx.createBufferSource(); s.buffer = M.nb; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(900, t0); fl.frequency.exponentialRampToValueAtTime(90, t0 + 3.5);
  const g = ctx.createGain(), v = clamp(2600 / (dist + 600), .25, 1.4); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + .04); g.gain.exponentialRampToValueAtTime(v * .35, t0 + .6); g.gain.exponentialRampToValueAtTime(.001, t0 + 4.5);
  s.connect(fl).connect(g).connect(M.out); s.start(t0); s.stop(t0 + 4.6); }
function chimeAt(M, t0, hi) { const ctx = M.ctx; for (const f of hi ? [880, 1318.5] : [659.3, 987.8]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.06, t0 + .02); g.gain.exponentialRampToValueAtTime(.0005, t0 + 2.2); o.connect(g).connect(M.out); o.start(t0); o.stop(t0 + 2.3); } }
function levelsAt(M, t, at, fx, duck) { const set = (p, v) => p.setTargetAtTime(v, at, .25);
  const dust = sm(12, 24, t) * (1 - sm(34, 46, t)), rain = sm(33, 38, t) * (1 - sm(70, 86, t));
  set(M.wind.g.gain, .05 + dust * .55 + rain * .15); set(M.wind.fl.frequency, 300 + dust * 260 + Math.sin(t * .9) * 60); set(M.rain.g.gain, rain * .22);
  set(M.drone.gain, .05 + .05 * sm(30, 40, t)); set(M.out.gain, !fx ? 0 : duck ? .42 : .9); M.osc[2].frequency.setTargetAtTime(t > 84 ? 138.59 : 130.81, at, .8); }
function startAudio() {
  if (AU.ctx) return; const ctx = new (window.AudioContext || window.webkitAudioContext)(); Object.assign(AU, buildMix(ctx, ctx.destination)); AU.ctx = ctx;
  if (!S.fx) AU.out.gain.value = 0;
  AU.vo = ctx.createGain(); AU.vo.gain.value = 1; AU.vo.connect(ctx.destination);
  fetch('audio/narration.mp3').then(r => r.ok ? r.arrayBuffer() : Promise.reject(r.status)).then(b => ctx.decodeAudioData(b)).then(b => { AU.narr = b; }).catch(() => {});
}
function thunder(dist) { if (AU.ctx) thunderAt(AU, AU.ctx.currentTime, dist); }
function chime(hi) { if (AU.ctx) chimeAt(AU, AU.ctx.currentTime, hi); }
function audioLevels(t) { if (AU.ctx) levelsAt(AU, t, AU.ctx.currentTime, S.fx, AU.src && cueAt(t, .3)); }
// the director's camera at t, without the viewer's drag (thunder delay and loudness in the offline mix)
function camAt(t) { const [az, dist, h, tx, tz] = director(t), A = az * Math.PI / 180; return new THREE.Vector3(tx + Math.sin(A) * dist, H(tx, tz) + Math.max(60, h), tz + Math.cos(A) * dist); }
// the whole 100 s soundtrack as a mono 16-bit WAV, for the downloadable films
async function renderMix(fx, voice) {
  const SR = 44100, ctx = new OfflineAudioContext(1, SR * LOOP, SR), M = buildMix(ctx, ctx.destination);
  if (voice) { const b = await (await fetch('audio/narration.mp3')).arrayBuffer(), nb = await ctx.decodeAudioData(b), s = ctx.createBufferSource(); s.buffer = nb; s.connect(ctx.destination); s.start(0); }
  for (let t = 0; t < LOOP; t += .05) levelsAt(M, t, t, fx, voice && cueAt(t, .3));
  if (fx) { STRIKES.forEach(s => { thunderAt(M, s.t, camAt(s.t).distanceTo(_v.set(s.x, s.y, s.z))); chimeAt(M, s.tIso, false); chimeAt(M, s.tRep, true); });
    for (const c of CLOUDF) thunderAt(M, c.t, 5000 + hash(c.t) * 3000); }
  const d = (await ctx.startRendering()).getChannelData(0), n = d.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i])) * 32767, true);
  let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s);
}

// ---------- one frame, purely from t ----------
const cA = new THREE.Color(), cB = new THREE.Color(), cTmp = new THREE.Color();
const mixc = (out, pairs) => { out.setRGB(0, 0, 0); let w = 0; for (const [c, k] of pairs) { if (k <= 0) continue; out.r += c.r * k; out.g += c.g * k; out.b += c.b * k; w += k; } if (w) out.multiplyScalar(1 / w); return out; };
const COL = s => new THREE.Color(s);
const SKY = { duskT: COL('#3a4566'), duskH: COL('#e8955a'), nightT: COL('#06090f'), nightH: COL('#1c2130'), dustT: COL('#2a1b10'), dustH: COL('#6a4426'), stormT: COL('#04060a'), stormH: COL('#121821'), clearT: COL('#03050b'), clearH: COL('#18203a') };
const FOGC = { night: COL('#1a1f2c'), dust: COL('#5a3b22'), storm: COL('#10151d'), dusk: COL('#c08a62') };
let prevT = -1, WALL = null;
const S = { t: 0, out: 0, fps: 0 };

function frame(t) {
  t = ((t % LOOP) + LOOP) % LOOP; S.t = t; U.uT.value = t;
  const dusk = 1 - sm(4, 16, t), clear = sm(84, 94, t);
  const dustSky = sm(14, 26, t) * (1 - sm(34, 46, t)), storm = sm(30, 40, t) * (1 - sm(76, 90, t));
  // grid state
  let out = 0, glow = 0, tot = 0;
  for (let i = 0; i < 16; i++) { const p = power(i, t), w = clamp((t - lastOn(i, t)) / 5, 0, 1); U.uPow.value[i] = p; U.uWarm.value[i] = w; U.uLamp.value[i] = p * Math.min(w, clamp((t - 5) / 6, 0, 1)) * .8 + p * .2 * sm(4, 8, t);
    if (!p) out += SLOT_CUST[i]; tot += SLOT_CUST[i]; glow += p * SLOT_CUST[i]; }
  S.out = out; U.uGlow.value = glow / tot;
  U.uLights.value = sm(2, 13, t); U.uDusk.value = t - 4;
  // lightning
  let fl = 0, si = 0, bolt = null, bi = 0, zapI = 0, zs = null;
  STRIKES.forEach((s, k) => { const d = t - s.t, f = flashShape(d); if (f > fl) { fl = f; zs = s; } if (d >= 0 && d < .45 && (d < .08 || (d > .13 && d < .21) || (d > .3 && d < .42))) { bolt = BOLTS[k]; bi = flashShape(d); } if (d > .04 && d < .7) { zapI = Math.max(zapI, (1 - d / .7) * (.7 + .3 * Math.sin(d * 90))); zs = s; } });
  let cf = 0, cp = null; for (const c of CLOUDF) { const f = flashShape(t - c.t) * c.a; if (f > cf) { cf = f; cp = c; } }
  U.uFlash.value = Math.max(fl, cf * .6); U.uCloudI.value = cf; if (cp) U.uCloudP.value.set(cp.x, 0, cp.z);
  if (zs) { U.uStrikeP.value.set(zs.x, zs.y + 10, zs.z); strikeL.position.set(zs.x, zs.y + 60, zs.z); zap.position.set(zs.x, zs.y + 12, zs.z); }
  U.uStrikeI.value = Math.max(fl, zapI * .5); strikeL.intensity = U.uStrikeI.value * 6;
  zap.material.opacity = zapI; zap.scale.setScalar(60 + zapI * 220); zap.visible = zapI > .01;
  drawBolt(bolt, bi);
  // sky, fog, light
  mixc(U.uTop.value, [[SKY.duskT, dusk], [SKY.nightT, (1 - dusk) * (1 - dustSky) * (1 - storm) * (1 - clear)], [SKY.dustT, dustSky], [SKY.stormT, storm], [SKY.clearT, clear]]);
  mixc(U.uHor.value, [[SKY.duskH, dusk], [SKY.nightH, (1 - dusk) * (1 - dustSky) * (1 - storm) * (1 - clear)], [SKY.dustH, dustSky], [SKY.stormH, storm], [SKY.clearH, clear]]);
  U.uStars.value = clear * (1 - U.uCloud.value) + (1 - dusk) * .25 * (1 - sm(9, 16, t));
  const amb = lerp(.07, .55, dusk), sunI = 1 - sm(0, 11, t);
  U.uAmb.value.setRGB(amb * (.95 + .12 * dusk) + dustSky * .05, amb * (.95 - .02 * dusk), amb * (1.15 - .38 * dusk)); U.uSun.value.setRGB(1.1 * sunI, .72 * sunI, .45 * sunI);
  hemi.intensity = amb * 2.2 + U.uFlash.value * 1.8; sunL.intensity = sunI * 1.6;
  U.uCloud.value = storm; U.uRain.value = sm(33, 37, t) * (1 - sm(72, 84, t)); U.uWet.value = sm(36, 46, t) * (1 - sm(92, 100, t) * .6);
  // the dust wall and what it does to the air around the camera
  const front = lerp(-9500, 9000, clamp((t - 6) / 36, 0, 1));
  U.uA.value = sm(6, 10, t) * (1 - sm(36, 44, t)); U.uDustCol.value.copy(FOGC.dust).lerp(COL('#b5875c'), dusk * .8); U.uDustLow.value.set('#c0703a');
  for (const w of walls) { const s = front - w.userData.lag; w.position.set(DUSTDIR.x * s, 520 * w.scale.y + (w.geometry.parameters.height / 2 - 650), DUSTDIR.y * s); }
  // director camera (or the viewer's drag)
  const [az, dist, h, tx, tz] = director(t); look.idle += 1 / 60; const back = sm(4, 8, look.idle), yaw = look.yaw * (1 - back), pitch = look.pitch * (1 - back), z = lerp(look.zoom, 1, back);
  const A = (az * Math.PI / 180) + yaw, D = dist * z, hh = Math.max(60, h * z + pitch * 900);
  camera.position.set(tx + Math.sin(A) * D, H(tx, tz) + hh, tz + Math.cos(A) * D); camera.lookAt(tx, H(tx, tz) + 40, tz); U.uCam.value.copy(camera.position);
  const inside = sm(-2200, 300, front - (camera.position.x * DUSTDIR.x + camera.position.z * DUSTDIR.y)) * (1 - sm(34, 48, t));
  const fogD = lerp(lerp(lerp(.00011, .00016, dusk), .00026, storm * (1 - sm(56, 64, t))), .00105, inside);
  mixc(U.uFogCol.value, [[FOGC.dusk, dusk], [FOGC.night, (1 - dusk) * (1 - storm)], [FOGC.storm, storm], [FOGC.dust, inside * 3]]);
  U.uFogCol.value.lerp(cTmp.setRGB(.75, .8, 1), U.uFlash.value * .35); U.uFogD.value = fogD; scene.fog.color.copy(U.uFogCol.value); scene.fog.density = fogD; U.uFarK.value = lerp(.3, 1, Math.max(dustSky, inside, storm * .9));
  sky.position.copy(camera.position); clouds.position.x = camera.position.x; clouds.position.z = camera.position.z;
  placeCars(t); placePlanes(t);
  carBodies.visible = camera.position.y - H(camera.position.x, camera.position.z) < 520;
  { const cx = camera.position.x, cy = camera.position.y - 380, cz = camera.position.z; for (const c of CHUNKS) c.m.visible = (cx - c.x) ** 2 + cy * cy + (cz - c.z) ** 2 < c.d * c.d; }
  // crews and fault rings
  const cp2 = crewGeo.attributes.position.array, con = crewGeo.attributes.aOn.array;
  STRIKES.forEach((s, k) => { const p = crewAt(s, t); if (p) { cp2.set(p, k * 3); con[k] = (Math.sin(t * 14 + k) > -.2 ? 1 : .25); } else con[k] = 0;
    const r = rings[k], on = t > s.t + 1.6 && t < s.tRep + 4; r.visible = on; if (on) { const ok = t >= s.tRep; r.material.color.set(ok ? '#3ecf8e' : t >= s.tIso ? '#f2b53c' : '#ff5a3c');
      r.material.opacity = ok ? 1 - (t - s.tRep) / 4 : .55 + .45 * Math.sin(t * 5); r.scale.setScalar(ok ? 1 + (t - s.tRep) * .05 : 1); } });
  crewGeo.attributes.position.needsUpdate = crewGeo.attributes.aOn.needsUpdate = true;
  renderer.render(scene, camera);
  hud(t);
  // sound cues on crossings (not on scrubs or loop wraps)
  if (AU.ctx && prevT >= 0 && t > prevT && t - prevT < 1) { STRIKES.forEach(s => { if (prevT < s.t && t >= s.t) thunder(camera.position.distanceTo(_v.set(s.x, s.y, s.z))); if (prevT < s.tIso && t >= s.tIso) chime(false); if (prevT < s.tRep && t >= s.tRep) chime(true); });
    for (const c of CLOUDF) if (prevT < c.t && t >= c.t) thunder(5000 + hash(c.t) * 3000); }
  audioLevels(t); prevT = t;
}

let lastHud = '';
function hud(t) {
  const showHud = !WALL || WALL.tile === 1;
  $('h-clock').textContent = clockAt(t); $('h-phase').textContent = phaseAt(t); $('h-out').textContent = fmt(S.out); $('h-out').parentElement.classList.toggle('bad', S.out > 0);
  FEED.forEach((f, i) => { const [s, c] = status(i, t); const sp = f.row.lastChild; if (sp.textContent !== s) sp.textContent = s; f.row.className = 'hb-row ' + c; });
  const ev = EVENTS.filter(e => e[0] <= t).slice(-4), key = ev.map(e => e[0]).join();
  if (key !== lastHud) { lastHud = key; $('ticker').innerHTML = ev.map(e => `<li class="${e[2] || ''}"><time>${clockAt(e[0])}</time>${e[1]}</li>`).join(''); }
  STRIKES.forEach((s, k) => { const on = t > s.t + 1.6 && t < s.tRep + 4, el = tags[k]; if (on) { const [st, c] = status(s.f, t); el.className = 'hb-tag ' + c; el.innerHTML = `<b>${FEED[s.f].id}</b> ${st}`; } pin(el, s.x, s.y + 140, s.z, on && showHud); });
  places.forEach(([n, x, z, up], i) => pin(placeEls[i], x, GH(x, z) + (up || 60), z, showHud && (t < 30 || t > 86)));
  const cue = S.voice && cueAt(t, .15), ct = cue ? cue[2] : ''; if ($('cap').dataset.t !== ct) { $('cap').dataset.t = ct; $('cap').textContent = ct; $('cap').classList.toggle('on', !!cue); }
  if (!$('scrub').matches(':active')) $('scrub').value = t;
  { const ls = STRIKES.find(s => t > s.t + 1.6 && t < s.tIso), id = ls ? FEED[ls.f].id : '';
    if ($('rc-open').dataset.f !== id) { $('rc-open').dataset.f = id; $('rc-open').textContent = id ? `${id} locked out · see inside the recloser` : ''; }
    $('rc-open').hidden = !id || !!WALL || !$('rcbox').hidden; }
  const fin = sm(93, 96, t) * (1 - sm(99.2, 100, t)); $('endcard').style.opacity = fin; $('endcard').hidden = fin < .01; document.body.classList.toggle('fin', fin > .01);
}

// ---------- time, controls, wall mode ----------
let playing = false, t0 = performance.now(), base = 0, paused = false;
const now = () => WALL ? (Date.now() / 1000 + WALL.nudge) % LOOP : paused ? base : base + (performance.now() - t0) / 1000;
function seek(t) { base = t; t0 = performance.now(); prevT = -1; frame(t); }
function start() { $('cover').hidden = true; document.body.classList.add('on'); playing = true; setMix(S.mix); seek(Q.has('t') ? +Q.get('t') : 0); }
let fc = 0, ft = performance.now();
// a device that can't keep up steps down: first resolution, then far trees and poles
let lite = 0, slow = 0; S.lite = 0;
function stepDown() { lite++; S.lite = lite; if (lite === 1) { renderer.setPixelRatio(Math.max(.7, renderer.getPixelRatio() * .7)); U.uPx.value = renderer.getPixelRatio(); size(); } else if (lite === 2) CHUNKS.forEach(c => c.d *= .5); }
// keep the voice track on the film clock: (re)start it at t whenever it drifts, the film is scrubbed, paused or loops
// four mixes: narration + storm sound, storm sound only, narration only, silent (captions stay on except with storm sound only)
const MIXES = { both: 'Narration + storm', storm: 'Storm sound only', voice: 'Narration only', silent: 'Silent, captions' };
function setMix(m) { if (!MIXES[m]) m = 'both'; S.mix = m; S.fx = m === 'both' || m === 'storm'; S.narr = m === 'both' || m === 'voice'; S.voice = m !== 'storm';
  if (!S.narr) voiceStop(); $('mix').value = m; document.querySelectorAll('#mixpick [data-m]').forEach(b => b.setAttribute('aria-checked', b.dataset.m === m));
  if (!playing) return;
  if (m === 'silent') { if (AU.ctx && AU.ctx.state === 'running') AU.ctx.suspend(); return; }
  if (!AU.ctx) startAudio(); else if (AU.ctx.state !== 'running') AU.ctx.resume(); if (AU.out) AU.out.gain.value = S.fx ? .9 : 0; }
S.mix = Q.has('novoice') ? 'storm' : Q.get('mix') || 'both';
function voiceStop() { if (AU.src) { try { AU.src.stop(); } catch (e) {} AU.src = null; } }
let vLast = 0;
function voiceSync(t, running) {
  const ctx = AU.ctx, want = running && S.narr && AU.narr && ctx && ctx.state === 'running' && (!WALL || WALL.tile === 1) && t < LOOP - .2;
  if (!want) { voiceStop(); return; }
  const pos = AU.src ? ctx.currentTime - AU.vT0 + AU.vOff : -1;
  if (AU.src && Math.abs(pos - t) < .3) return;
  const n = performance.now(); if (AU.src && n - vLast < 400) return; vLast = n;
  voiceStop(); const s = ctx.createBufferSource(); s.buffer = AU.narr; s.connect(AU.vo); s.start(0, t); AU.src = s; AU.vT0 = ctx.currentTime; AU.vOff = t;
  s.onended = () => { if (AU.src === s) AU.src = null; };
}
function loop() { requestAnimationFrame(loop); if (!playing) return; frame(now()); const tv = now(); voiceSync(((tv % LOOP) + LOOP) % LOOP, !paused); fc++; const n = performance.now();
  if (n - ft > 1000) { S.fps = Math.round(fc * 1000 / (n - ft)); fc = 0; ft = n; if (!Q.has('shots') && lite < 2 && n - t0 > 2500) { slow = S.fps < 22 ? slow + 1 : 0; if (slow >= 2) { slow = 0; stepDown(); } } } }
function size() { renderer.setSize(innerWidth, innerHeight); if (WALL) { camera.aspect = (innerWidth * WALL.c) / (innerHeight * WALL.r); const i = WALL.tile - 1; camera.setViewOffset(innerWidth * WALL.c, innerHeight * WALL.r, (i % WALL.c) * innerWidth, Math.floor(i / WALL.c) * innerHeight, innerWidth, innerHeight); } else { camera.clearViewOffset(); camera.aspect = innerWidth / innerHeight; } camera.updateProjectionMatrix(); }
addEventListener('resize', size);

$('play').onclick = () => start();
document.querySelectorAll('#mixpick [data-m]').forEach(b => b.onclick = () => setMix(b.dataset.m));
$('mix').onchange = e => setMix(e.target.value);
// downloads: the four films, saved through the artifact's downloads capability (a plain link off claude.ai)
let DL;
const dlCap = () => DL !== undefined ? Promise.resolve(DL) : (window.claude && claude.use ? claude.use('downloads').catch(() => null) : Promise.resolve(false)).then(d => DL = d);
let dlFrom = null;
function openDl() { dlFrom = $('cover').hidden ? 'film' : 'cover'; if (dlFrom === 'film' && !paused) $('pause').click(); $('cover').hidden = true; $('dlpick').hidden = false; $('dl-status').textContent = ''; dlCap(); }
$('dl-open').onclick = openDl; $('dl').onclick = openDl;
$('dl-back').onclick = () => { $('dlpick').hidden = true; if (dlFrom === 'cover') $('cover').hidden = false; };
fetch('video/films.json').then(r => r.ok ? r.json() : null).then(j => { if (j) document.querySelectorAll('#dl-list [data-f]').forEach(b => { const m = j[b.dataset.f]; if (m) b.querySelector('i').textContent = (m / 1e6).toFixed(1) + ' MB'; }); }).catch(() => {});
document.querySelectorAll('#dl-list [data-f]').forEach(b => b.onclick = async () => {
  const st = $('dl-status'), f = b.dataset.f; if (b.getAttribute('aria-busy') === 'true') return; b.setAttribute('aria-busy', 'true'); st.textContent = 'Getting ' + f + '…';
  try {
    const d = await dlCap();
    if (d === null) { st.textContent = 'Saving files isn’t available in this view. Open the film on claude.ai in a browser to download it.'; return; }
    const r = await fetch('video/' + f); if (!r.ok) throw { code: 'missing' }; const blob = await r.blob();
    if (d === false) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); st.textContent = 'Saved ' + f + '.'; return; }
    await d.save({ filename: f, data: blob }); st.textContent = 'Saved ' + f + '.';
  } catch (e) { const c = e && e.code;
    st.textContent = c === 'declined' ? 'Not saved.' : c === 'rate_limited' ? 'Another save is still open. Try again in a moment.' : c === 'host_unavailable' ? 'This app can’t save files. Open the film in a browser or on a computer.' : c === 'missing' ? 'That file didn’t load. Try again.' : 'Couldn’t save the file here.'; }
  finally { b.removeAttribute('aria-busy'); }
});
if (Q.has('film')) document.body.classList.add('film');
setMix(S.mix);
$('pause').onclick = () => { if (WALL) return; if (paused) { paused = false; t0 = performance.now(); } else { base = now(); paused = true; } $('pause').textContent = paused ? 'Play' : 'Pause'; };
$('scrub').oninput = e => { base = +e.target.value; t0 = performance.now(); prevT = -1; if (paused) frame(base); };
// the recloser cutaway: opens over the film when a feeder is locked out, paused underneath, resumed on close
let rcPaused = false;
$('rc-open').onclick = () => { const id = $('rc-open').dataset.f || 'UN-21'; rcPaused = !paused; if (!paused) $('pause').click();
  $('rc-title').textContent = `Inside the recloser on ${id}`; $('rc-frame').src = `recloser/index.html?seq=permanent&shots=2&notour&view=hero&feeder=${encodeURIComponent(id)}`;
  $('rcbox').hidden = false; $('rc-open').hidden = true; $('rc-close').focus(); };
$('rc-close').onclick = () => { $('rcbox').hidden = true; $('rc-frame').src = 'about:blank'; if (rcPaused && paused) $('pause').click(); rcPaused = false; };
addEventListener('keydown', e => { if (e.code === 'Escape' && !$('rcbox').hidden) { e.preventDefault(); $('rc-close').click(); return; }
  if (e.code === 'Space' && playing && $('rcbox').hidden) { e.preventDefault(); $('pause').click(); } });
// drag to look around; the director takes the camera back after a few seconds
{ let drag = null; const v = $('view');
  v.addEventListener('pointerdown', e => { if (WALL) return; drag = { x: e.clientX, y: e.clientY, yaw: look.yaw, pitch: look.pitch }; look.idle = 0; v.setPointerCapture(e.pointerId); });
  v.addEventListener('pointermove', e => { if (!drag) return; look.yaw = drag.yaw - (e.clientX - drag.x) * .006; look.pitch = clamp(drag.pitch - (e.clientY - drag.y) * .003, -.5, 1.2); look.idle = 0; });
  v.addEventListener('pointerup', () => drag = null); v.addEventListener('pointercancel', () => drag = null);
  v.addEventListener('wheel', e => { if (WALL) return; look.zoom = clamp(look.zoom * (1 + e.deltaY * .001), .35, 1.8); look.idle = 0; }, { passive: true }); }

// wall: same page on several devices laid edge to edge; each draws its tile of one shared camera, timed by the clock
const LAYOUTS = [[2, 1], [3, 1], [4, 1], [2, 2], [3, 2]];
let pick = LAYOUTS[0];
function drawWallPicker() {
  $('w-layouts').innerHTML = LAYOUTS.map(([c, r]) => `<button class="hb-chip ${c === pick[0] && r === pick[1] ? 'on' : ''}" data-l="${c}x${r}">${c} × ${r}</button>`).join('');
  $('w-tiles').style.gridTemplateColumns = `repeat(${pick[0]}, 1fr)`;
  $('w-tiles').innerHTML = Array.from({ length: pick[0] * pick[1] }, (_, i) => `<button data-t="${i + 1}">${i + 1}</button>`).join('');
  $('w-layouts').querySelectorAll('button').forEach(b => b.onclick = () => { pick = b.dataset.l.split('x').map(Number); drawWallPicker(); });
  $('w-tiles').querySelectorAll('button').forEach(b => b.onclick = () => enterWall(pick[0], pick[1], +b.dataset.t));
}
function enterWall(c, r, tile) {
  WALL = { c, r, tile, nudge: 0 }; try { history.replaceState(null, '', `#wall-${c}x${r}-${tile}`); } catch (e) { location.hash = `wall-${c}x${r}-${tile}`; }
  document.body.classList.add('wall'); document.body.classList.toggle('wall-lead', tile === 1); $('wallpick').hidden = true; $('cover').hidden = true; document.body.classList.add('on'); size(); playing = true; setMix(S.mix);
  const n = $('tile-no'); n.textContent = tile; n.hidden = false; setTimeout(() => n.hidden = true, 4000);
  try { navigator.wakeLock && navigator.wakeLock.request('screen').catch(() => {}); } catch (e) {}
}
$('wall').onclick = () => { $('wallpick').hidden = false; drawWallPicker(); };
$('w-back').onclick = () => { $('wallpick').hidden = true; };
$('tile-no').onclick = () => { if (WALL) { WALL.nudge += .1; } };
{ const m = /^#wall-(\d)x(\d)-(\d)$/.exec(location.hash); if (m) { $('cover').hidden = true; $('wallpick').hidden = false; pick = [+m[1], +m[2]]; drawWallPicker(); $('w-resume').hidden = false; $('w-resume').textContent = `Rejoin as screen ${m[3]} of ${m[1]} × ${m[2]}`; $('w-resume').onclick = () => enterWall(+m[1], +m[2], +m[3]); } }

size();
frame(Q.has('t') ? +Q.get('t') : 1.5);
if (!MANUAL) loop();
window.hb = { scene, renderer, camera, seek: t => { playing = true; $('cover').hidden = true; document.body.classList.add('on'); seek(t); }, state: () => ({ ...S, strikes: STRIKES.length, customers: SLOT_CUST.reduce((a, b) => a + b, 0), cars: cars.length }), wall: (c, r, i) => enterWall(c, r, i), frame, setMix, renderMix,
  voice: () => ({ loaded: !!AU.narr, ctx: AU.ctx && AU.ctx.state, playing: !!AU.src, pos: AU.src ? AU.ctx.currentTime - AU.vT0 + AU.vOff : null, film: ((now() % LOOP) + LOOP) % LOOP, cap: $('cap').textContent, duck: AU.out && AU.out.gain.value }) };
})();
