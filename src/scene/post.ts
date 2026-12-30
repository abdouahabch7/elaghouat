import * as THREE from "three";
import { FSQ_VERT, SKY_SAMPLE, SUN_E } from "./atmosphere";
import { mulberry32 } from "./noise";

/* ---------------- tileable 3D Perlin-Worley noise for clouds ---------------- */
function cloudNoise() {
  const S = 64;
  const rnd = mulberry32(77);
  const grid = (n: number) => Float32Array.from({ length: n * n * n }, () => rnd());
  const value = (g: Float32Array, n: number, x: number, y: number, z: number) => {
    const fx = x * n, fy = y * n, fz = z * n;
    const ix = fx | 0, iy = fy | 0, iz = fz | 0;
    let tx = fx - ix, ty = fy - iy, tz = fz - iz;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
    const at = (a: number, b: number, c: number) => g[((c % n) * n + (b % n)) * n + (a % n)];
    const l = (a: number, b: number, t: number) => a + (b - a) * t;
    return l(
      l(l(at(ix, iy, iz), at(ix + 1, iy, iz), tx), l(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), tx), ty),
      l(l(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), tx), l(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), tx), ty),
      tz,
    );
  };
  const points = (n: number) => Float32Array.from({ length: n * n * n * 3 }, () => rnd());
  const worley = (p: Float32Array, n: number, x: number, y: number, z: number) => {
    const fx = x * n, fy = y * n, fz = z * n;
    const ix = fx | 0, iy = fy | 0, iz = fz | 0;
    let m = 1;
    for (let c = -1; c <= 1; c++)
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const cx = ix + a, cy = iy + b, cz = iz + c;
          const id = ((((cz + n) % n) * n + ((cy + n) % n)) * n + ((cx + n) % n)) * 3;
          const dx = cx + p[id] - fx, dy = cy + p[id + 1] - fy, dz = cz + p[id + 2] - fz;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < m) m = d;
        }
    return 1 - Math.sqrt(m);
  };
  const g4 = grid(4), g8 = grid(8), g16 = grid(16);
  const w4 = points(4), w8 = points(8), w16 = points(16);
  const data = new Uint8Array(S * S * S * 2);
  for (let k = 0; k < S; k++)
    for (let j = 0; j < S; j++)
      for (let i = 0; i < S; i++) {
        const x = i / S, y = j / S, z = k / S;
        const perlin = value(g4, 4, x, y, z) * 0.55 + value(g8, 8, x, y, z) * 0.3 + value(g16, 16, x, y, z) * 0.15;
        const wa = worley(w4, 4, x, y, z), wb = worley(w8, 8, x, y, z), wc = worley(w16, 16, x, y, z);
        const wf = wa * 0.625 + wb * 0.25 + wc * 0.125;
        const pw = Math.min(1, Math.max(0, (perlin - (1 - wf) * 0.45) / (1 - (1 - wf) * 0.45)));
        const id = (k * S * S + j * S + i) * 2;
        data[id] = Math.min(255, pw * 300);
        data[id + 1] = Math.min(255, (wb * 0.625 + wc * 0.375) * 255);
      }
  const t = new THREE.Data3DTexture(data, S, S, S);
  t.format = THREE.RGFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

const CLOUD_COMMON = /* glsl */ `
precision highp sampler3D;
uniform sampler3D tNoise;
uniform float uTime, uCoverage;
const float CB = 1500.0, CT = 2500.0;
float coverageAt(vec2 xz){
  float c = textureLod(tNoise, vec3(xz*0.000052 + vec2(0.13,0.57), 0.31), 0.0).r;
  float c2 = textureLod(tNoise, vec3(xz*0.00017, 0.73), 0.0).r;
  return smoothstep(0.86 - uCoverage*0.72, 1.08 - uCoverage*0.62, c*0.72 + c2*0.38);
}
`;

const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform mat4 uInvViewProj;
uniform vec3 uCam, uSun, uSunCol;
${SKY_SAMPLE}
${CLOUD_COMMON}

float density(vec3 p, bool detail){
  float h = (p.y - CB)/(CT - CB);
  if (h < 0.0 || h > 1.0) return 0.0;
  p.xz += vec2(uTime*9.0, uTime*3.0);
  float cov = coverageAt(p.xz);
  if (cov <= 0.0) return 0.0;
  float shape = textureLod(tNoise, p*0.00058, 0.0).r;
  float prof = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.25 + 0.3*cov, h);
  float d = shape*prof - (1.0 - cov)*0.62;
  if (d <= 0.0) return 0.0;
  if (detail) {
    float e = textureLod(tNoise, p*0.0033 + vec3(0.0, uTime*0.004, 0.0), 0.0).g;
    d -= (1.0 - e) * 0.2 * (1.0 - d);
  }
  return clamp(d*2.6, 0.0, 1.0);
}
float hg(float mu, float g){ return (1.0-g*g)/(12.566*pow(1.0+g*g-2.0*g*mu, 1.5)); }

void main(){
  vec4 w = uInvViewProj * vec4(vUv*2.0-1.0, 1.0, 1.0);
  vec3 rd = normalize(w.xyz/w.w - uCam);
  if (rd.y < 0.012 || uCoverage <= 0.01) { gl_FragColor = vec4(0.0,0.0,0.0,1.0); return; }
  // curved cloud shell so the deck meets the horizon naturally
  const float R = 120000.0;
  float b = (R + uCam.y)*rd.y;
  float t0 = -b + sqrt(b*b + (R+CB)*(R+CB) - (R+uCam.y)*(R+uCam.y));
  float t1 = -b + sqrt(b*b + (R+CT)*(R+CT) - (R+uCam.y)*(R+uCam.y));
  float len = min(t1 - t0, 5200.0);
  const int N = 44;
  float dt = len/float(N);
  float jit = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))));
  float t = t0 + dt*jit;
  float mu = dot(rd, uSun);
  float phase = mix(hg(mu, 0.72), hg(mu, -0.2), 0.45) + 0.02;
  vec3 amb = skyColor(vec3(0.0,1.0,0.0))*0.9 + skyColor(normalize(vec3(uSun.x,0.15,uSun.z)))*0.35;
  vec3 sunL = uSunCol * ${SUN_E.toFixed(1)};
  float T = 1.0; vec3 L = vec3(0.0);
  float wsum = 0.0, tsum = 0.0;
  for (int i=0;i<N;i++){
    vec3 p = uCam + rd*t;
    p.y = length(vec3(rd.x*t, R + uCam.y + rd.y*t, rd.z*t)) - R;
    float d = density(p, true);
    if (d > 0.002) {
      float od = 0.0; float ls = 60.0; vec3 q = p;
      for (int j=0;j<5;j++){ q += uSun*ls; od += density(q, false)*ls; ls *= 1.6; }
      float sigma = 0.011;
      float beer = exp(-od*sigma) + 0.35*exp(-od*sigma*0.2);
      float powder = 1.0 - exp(-d*5.0)*0.6;
      float hh = clamp((p.y-CB)/(CT-CB), 0.0, 1.0);
      vec3 S = sunL*beer*phase*powder*1.5 + amb*(0.45 + 0.75*hh);
      float a = 1.0 - exp(-d*sigma*dt);
      L += T*a*S;
      wsum += T*a; tsum += t*T*a;
      T *= 1.0 - a;
      if (T < 0.02) break;
    }
    t += dt;
  }
  float dist = wsum > 0.0 ? tsum/wsum : t0;
  float fog = 1.0 - exp(-dist/21000.0);
  vec3 sk = skyColor(rd);
  L = mix(L, sk*(1.0-T), fog);
  float fade = smoothstep(0.012, 0.07, rd.y);
  gl_FragColor = vec4(L*fade, mix(1.0, T, fade));
}
`;

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth, tCloud;
uniform mat4 uInvViewProj, uViewProj;
uniform vec3 uCam, uSun, uSunCol;
uniform float uAtmo, uAO, uNear, uFar;
uniform vec2 uRes;
${SKY_SAMPLE}
${CLOUD_COMMON}

vec3 worldAt(vec2 uv){
  float d = textureLod(tDepth, uv, 0.0).r;
  vec4 w = uInvViewProj * vec4(uv*2.0-1.0, d*2.0-1.0, 1.0);
  return w.xyz/w.w;
}

void main(){
  float depth = textureLod(tDepth, vUv, 0.0).r;
  vec4 nw = uInvViewProj * vec4(vUv*2.0-1.0, 1.0, 1.0);
  vec3 rd = normalize(nw.xyz/nw.w - uCam);
  vec3 col = texture2D(tColor, vUv).rgb;
  bool sky = depth >= 1.0;
  vec3 wp = worldAt(vUv);
  vec3 dd = dFdx(wp), de = dFdy(wp);
  vec3 sunT = uSunCol;

  if (sky) {
    vec3 sd = vec3(rd.x, max(rd.y, 0.0), rd.z);
    col = skyColor(normalize(sd));
    float mu = dot(rd, uSun);
    col += sunT * 160.0 * smoothstep(0.99996, 0.999985, mu);
    col += sunT * pow(max(mu,0.0), 900.0) * 1.6;
    // stars at dusk and dawn
    float night = smoothstep(0.02, -0.08, uSun.y);
    if (night > 0.0) {
      vec3 q = floor(rd*520.0);
      float h = fract(sin(dot(q, vec3(12.9898,78.233,45.164)))*43758.5453);
      col += night * step(0.9975, h) * vec3(0.5,0.55,0.65) * smoothstep(0.0,0.25,rd.y) * fract(h*91.0);
    }
    vec4 c = texture2D(tCloud, vUv);
    col = col*c.a + c.rgb;
  } else {
    float dist = length(wp - uCam);
    // screen-space ambient occlusion
    if (uAO > 0.0 && dist < 420.0) {
      vec3 ddx = dd, ddy = de;
      vec3 l = worldAt(vUv - vec2(1.0/uRes.x,0.0)), dn = worldAt(vUv - vec2(0.0,1.0/uRes.y));
      if (length(wp-l) < length(ddx)) ddx = wp-l;
      if (length(wp-dn) < length(ddy)) ddy = wp-dn;
      vec3 n = normalize(cross(ddx, ddy));
      if (dot(n, uCam-wp) < 0.0) n = -n;
      float radius = 1.7;
      float rpx = clamp(radius / (dist*0.9), 0.004, 0.09);
      float rot = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))))*6.2831853;
      float occ = 0.0;
      for (int i=0;i<12;i++){
        float f = (float(i)+0.5)/12.0;
        float a = rot + float(i)*2.39996;
        vec2 o = vec2(cos(a), sin(a)*uRes.x/uRes.y) * rpx * sqrt(f);
        vec3 s = worldAt(vUv + o) - wp;
        float l2 = dot(s,s);
        occ += max(0.0, dot(n, s)/sqrt(l2+1e-4) - 0.12) * smoothstep(radius*radius*3.0, radius*radius*0.4, l2);
      }
      float ao = clamp(1.0 - occ/12.0*2.0, 0.0, 1.0);
      col *= mix(1.0, ao*0.82+0.18, uAO * smoothstep(420.0, 250.0, dist));
    }
    // cloud shadows drifting over the land
    if (uCoverage > 0.01 && uSun.y > 0.03) {
      vec2 p = wp.xz + uSun.xz/uSun.y * (CB + 300.0 - wp.y) + vec2(uTime*9.0, uTime*3.0);
      col *= 1.0 - coverageAt(p) * 0.42;
    }
    // aerial perspective: height-dependent haze with inscattering
    if (uAtmo > 0.0) {
      float H = 420.0;
      float dy = rd.y*dist/H;
      float integ = abs(dy) > 1e-3 ? (1.0-exp(-dy))/dy : 1.0;
      float dust = exp(-max(uCam.y,0.0)/H) * dist * integ;
      float od = dust * 0.00013 + dist*0.000018;
      vec3 ext = exp(-od*vec3(0.85,1.0,1.22) * uAtmo);
      vec3 hz = skyColor(normalize(vec3(rd.x, 0.035, rd.z)));
      vec3 zen = skyColor(normalize(vec3(rd.x, 0.45, rd.z)));
      vec3 ins = mix(zen, hz, 0.72);
      float mu = max(dot(rd, uSun), 0.0);
      ins += uSunCol * pow(mu, 7.0) * 0.55 * smoothstep(-0.02, 0.15, uSun.y);
      col = col*ext + ins*(1.0-ext);
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const MOTION_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth;
uniform mat4 uInvViewProj, uPrevViewProj;
uniform float uStrength;
void main(){
  float d = textureLod(tDepth, vUv, 0.0).r;
  vec4 w = uInvViewProj * vec4(vUv*2.0-1.0, d*2.0-1.0, 1.0);
  w /= w.w;
  vec4 pc = uPrevViewProj * w;
  vec2 prev = pc.xy/pc.w*0.5 + 0.5;
  vec2 vel = (vUv - prev) * uStrength;
  float l = length(vel);
  if (l > 0.07) vel *= 0.07/l;
  if (l < 0.0004 || pc.w <= 0.0) { gl_FragColor = texture2D(tColor, vUv); return; }
  float jit = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))));
  vec3 c = vec3(0.0);
  const int N = 16;
  for (int i=0;i<N;i++){
    float t = (float(i)+jit)/float(N) - 0.5;
    c += texture2D(tColor, clamp(vUv + vel*t, 0.001, 0.999)).rgb;
  }
  gl_FragColor = vec4(c/float(N), 1.0);
}
`;

const DOWN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
void main(){
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel*vec2(-1,-1)).rgb; c += texture2D(tSrc, vUv + uTexel*vec2(1,-1)).rgb;
  c += texture2D(tSrc, vUv + uTexel*vec2(-1,1)).rgb;  c += texture2D(tSrc, vUv + uTexel*vec2(1,1)).rgb;
  c *= 0.25;
  if (uThresh > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= max(0.0, l - uThresh)/max(l, 1e-4); c = min(c, vec3(12.0)); }
  gl_FragColor = vec4(c, 1.0);
}
`;
const UP_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb*4.0;
  c += (texture2D(tSrc, vUv+uTexel*vec2(1,0)).rgb + texture2D(tSrc, vUv-uTexel*vec2(1,0)).rgb
      + texture2D(tSrc, vUv+uTexel*vec2(0,1)).rgb + texture2D(tSrc, vUv-uTexel*vec2(0,1)).rgb)*2.0;
  c += texture2D(tSrc, vUv+uTexel).rgb + texture2D(tSrc, vUv-uTexel).rgb
     + texture2D(tSrc, vUv+uTexel*vec2(1,-1)).rgb + texture2D(tSrc, vUv+uTexel*vec2(-1,1)).rgb;
  gl_FragColor = vec4(c/16.0, 1.0);
}
`;

const GRADE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tBloom;
uniform float uExposure, uTime, uGrade, uBloom;
uniform int uLook;
uniform vec2 uRes;

vec3 aces(vec3 x){
  const mat3 i = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 o = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  x = i*x;
  vec3 a = x*(x+0.0245786)-0.000090537;
  vec3 b = x*(0.983729*x+0.4329510)+0.238081;
  return clamp(o*(a/b), 0.0, 1.0);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }

void main(){
  vec2 cc = vUv - 0.5;
  float r2 = dot(cc,cc);
  vec2 ca = cc * r2 * 0.0045 * uGrade;
  vec3 c;
  c.r = texture2D(tColor, vUv - ca).r;
  c.g = texture2D(tColor, vUv).g;
  c.b = texture2D(tColor, vUv + ca).b;
  // gentle unsharp mask for crisp masonry
  vec2 px = 1.0/uRes;
  vec3 blur = (texture2D(tColor, vUv+vec2(px.x,0)).rgb + texture2D(tColor, vUv-vec2(px.x,0)).rgb
             + texture2D(tColor, vUv+vec2(0,px.y)).rgb + texture2D(tColor, vUv-vec2(0,px.y)).rgb)*0.25;
  c = max(c + clamp(c - blur, -0.08, 0.08)*0.35, 0.0);
  c += texture2D(tBloom, vUv).rgb * uBloom;
  c = aces(c * uExposure);
  c = pow(c, vec3(1.0/2.2));

  if (uGrade > 0.0) {
    float l = dot(c, vec3(0.2126,0.7152,0.0722));
    vec3 g = c;
    if (uLook == 0) {            // Orientalist: warm light, cool shadows
      g += vec3(-0.018, 0.002, 0.03) * (1.0 - smoothstep(0.0, 0.55, l));
      g *= mix(vec3(1.0), vec3(1.05, 1.005, 0.92), smoothstep(0.35, 1.0, l));
      g = mix(vec3(dot(g, vec3(0.2126,0.7152,0.0722))), g, 1.1);
      g = mix(g, g*g*(3.0-2.0*g), 0.22);
    } else if (uLook == 1) {     // Natural
      g = mix(g, g*g*(3.0-2.0*g), 0.1);
    } else if (uLook == 2) {     // Bleached desert noon
      g = mix(vec3(l), g, 0.72);
      g = g*0.93 + 0.055;
      g *= vec3(1.03, 1.0, 0.95);
    } else {                     // Albumen print, 1850s
      float m = smoothstep(0.02, 0.98, pow(l, 0.95));
      g = mix(vec3(0.13,0.075,0.04), vec3(0.97,0.9,0.76), m);
      float blot = hash(floor(vUv*uRes/3.0));
      g -= step(0.9993, blot)*0.35;
    }
    float vig = smoothstep(0.85, 0.18, r2 * (uLook == 3 ? 1.9 : 1.15));
    g *= mix(uLook == 3 ? 0.35 : 0.68, 1.0, vig);
    g += (hash(vUv*uRes + fract(uTime)*100.0) - 0.5) * (uLook == 3 ? 0.085 : 0.022);
    c = mix(c, g, uGrade);
  }
  c += (hash(vUv*uRes*1.37) - 0.5)/255.0;
  gl_FragColor = vec4(c, 1.0);
}
`;

const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: FSQ_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });

export class Post {
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private scene = new THREE.Scene();
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  sceneRT!: THREE.WebGLRenderTarget;
  private cloudRT!: THREE.WebGLRenderTarget;
  private compRT!: THREE.WebGLRenderTarget;
  private mbRT!: THREE.WebGLRenderTarget;
  private bloom: THREE.WebGLRenderTarget[] = [];
  private prevViewProj = new THREE.Matrix4();
  private viewProj = new THREE.Matrix4();
  private invViewProj = new THREE.Matrix4();
  private first = true;
  /** forget the previous frame, e.g. after the camera jumps */
  cut() {
    this.first = true;
  }

  shared: Record<string, THREE.IUniform>;
  cloud: THREE.ShaderMaterial;
  comp: THREE.ShaderMaterial;
  motion: THREE.ShaderMaterial;
  grade: THREE.ShaderMaterial;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;

  constructor(private r: THREE.WebGLRenderer, skyTex: THREE.Texture, common: Record<string, THREE.IUniform>) {
    this.scene.add(this.quad);
    const noise = cloudNoise();
    this.shared = {
      tSky: { value: skyTex }, tNoise: { value: noise }, uTime: common.uTime, uSun: common.uSun, uSunCol: common.uSunCol,
      uCoverage: { value: 0.46 }, uCam: { value: new THREE.Vector3() }, uInvViewProj: { value: this.invViewProj },
    };
    const s = this.shared;
    this.cloud = pass(CLOUD_FRAG, { ...s });
    this.comp = pass(COMPOSITE_FRAG, {
      ...s, tColor: { value: null }, tDepth: { value: null }, tCloud: { value: null },
      uViewProj: { value: this.viewProj }, uAtmo: { value: 1 }, uAO: { value: 1 },
      uNear: { value: 1 }, uFar: { value: 1 }, uRes: { value: new THREE.Vector2() },
    });
    this.motion = pass(MOTION_FRAG, {
      tColor: { value: null }, tDepth: { value: null }, uInvViewProj: s.uInvViewProj,
      uPrevViewProj: { value: this.prevViewProj }, uStrength: { value: 0 },
    });
    this.grade = pass(GRADE_FRAG, {
      tColor: { value: null }, tBloom: { value: null }, uExposure: { value: 1 }, uTime: common.uTime,
      uGrade: { value: 1 }, uLook: { value: 0 }, uBloom: { value: 0.11 }, uRes: { value: new THREE.Vector2() },
    });
    this.down = pass(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0 } });
    this.up = pass(UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }, {
      blending: THREE.AdditiveBlending, transparent: true,
    });
  }

  setSize(w: number, h: number, samples: number) {
    [this.sceneRT, this.cloudRT, this.compRT, this.mbRT, ...this.bloom].forEach((t) => t?.dispose());
    const hf = { type: THREE.HalfFloatType, depthBuffer: false };
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h, THREE.FloatType);
    this.cloudRT = new THREE.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), hf);
    this.compRT = new THREE.WebGLRenderTarget(w, h, hf);
    this.mbRT = new THREE.WebGLRenderTarget(w, h, hf);
    this.bloom = Array.from({ length: 5 }, (_, i) => new THREE.WebGLRenderTarget(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), hf));
    this.comp.uniforms.uRes.value.set(w, h);
    this.grade.uniforms.uRes.value.set(w, h);
    this.first = true;
  }

  private draw(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, shutter: number) {
    const r = this.r;
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.invViewProj.copy(this.viewProj).invert();
    this.shared.uCam.value.copy(camera.position);
    if (this.first) this.prevViewProj.copy(this.viewProj);
    this.first = false;

    r.setRenderTarget(this.sceneRT);
    r.clear();
    r.render(scene, camera);

    this.draw(this.cloud, this.cloudRT);

    this.comp.uniforms.tColor.value = this.sceneRT.texture;
    this.comp.uniforms.tDepth.value = this.sceneRT.depthTexture;
    this.comp.uniforms.tCloud.value = this.cloudRT.texture;
    this.draw(this.comp, this.compRT);

    let current = this.compRT.texture;
    if (shutter > 0) {
      this.motion.uniforms.tColor.value = current;
      this.motion.uniforms.tDepth.value = this.sceneRT.depthTexture;
      this.motion.uniforms.uStrength.value = shutter;
      this.draw(this.motion, this.mbRT);
      current = this.mbRT.texture;
    }

    // bloom pyramid
    let src = current;
    let sw = this.compRT.width, sh = this.compRT.height;
    this.bloom.forEach((t, i) => {
      this.down.uniforms.tSrc.value = src;
      this.down.uniforms.uTexel.value.set(0.75 / sw, 0.75 / sh);
      this.down.uniforms.uThresh.value = i === 0 ? 1.6 : 0;
      this.draw(this.down, t);
      src = t.texture;
      sw = t.width;
      sh = t.height;
    });
    r.autoClear = false;
    for (let i = this.bloom.length - 1; i > 0; i--) {
      this.up.uniforms.tSrc.value = this.bloom[i].texture;
      this.up.uniforms.uTexel.value.set(1 / this.bloom[i].width, 1 / this.bloom[i].height);
      this.draw(this.up, this.bloom[i - 1]);
    }
    r.autoClear = true;

    this.grade.uniforms.tColor.value = current;
    this.grade.uniforms.tBloom.value = this.bloom[0].texture;
    this.draw(this.grade, null);
    this.prevViewProj.copy(this.viewProj);
  }
}
