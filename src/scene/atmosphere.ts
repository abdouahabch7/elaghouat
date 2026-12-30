import * as THREE from "three";

export const SUN_E = 13;
const RG = 6360e3;
const RA = 6460e3;
const BR = [5.8e-6, 13.5e-6, 33.1e-6];
const BM = 4.5e-6;
const BO = [0.65e-6, 1.88e-6, 0.085e-6];
const MIE_TURB = 3.0;

export const FSQ_VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Shared GLSL: lookup into the sky-view LUT */
export const SKY_SAMPLE = /* glsl */ `
uniform sampler2D tSky;
vec3 skyColor(vec3 d){
  float el = asin(clamp(d.y, -1.0, 1.0));
  float v = 0.5 + 0.5 * sign(el) * sqrt(abs(el) / 1.5707963);
  float u = atan(d.z, d.x) / 6.2831853 + 0.5;
  return textureLod(tSky, vec2(u, v), 0.0).rgb;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec3 uSun;
const float RG = ${RG.toFixed(1)}; const float RA = ${RA.toFixed(1)};
const vec3 BR = vec3(${BR.join(",")});
const float BM = ${BM};
const float TURB = ${MIE_TURB.toFixed(2)};
const vec3 BO = vec3(${BO.join(",")});

float raySphere(vec3 ro, vec3 rd, float r){
  float b = dot(ro, rd); float c = dot(ro, ro) - r*r; float h = b*b - c;
  if (h < 0.0) return -1.0; h = sqrt(h); return -b + h;
}
vec3 dens(float h){ return vec3(exp(-h/8000.0), exp(-h/1300.0), max(0.0, 1.0 - abs(h-25000.0)/15000.0)); }

vec3 scatter(vec3 rd){
  vec3 ro = vec3(0.0, RG + 800.0, 0.0);
  float tMax = raySphere(ro, rd, RA);
  float b = dot(ro, rd); float c = dot(ro,ro) - RG*RG; float h = b*b - c;
  bool ground = false;
  if (h > 0.0 && -b - sqrt(h) > 0.0) { tMax = -b - sqrt(h); ground = true; }
  const int N = 40;
  float mu = dot(rd, uSun);
  float pr = 3.0/(16.0*3.14159) * (1.0 + mu*mu);
  float g = 0.76;
  float pm = 3.0/(8.0*3.14159) * ((1.0-g*g)*(1.0+mu*mu)) / ((2.0+g*g)*pow(1.0+g*g-2.0*g*mu, 1.5));
  vec3 od = vec3(0.0); vec3 L = vec3(0.0);
  float prev = 0.0;
  for (int i=0;i<N;i++){
    float f = (float(i)+1.0)/float(N); float t = f*f*tMax; float dt = t - prev;
    vec3 p = ro + rd*(prev + dt*0.5); prev = t;
    float alt = max(0.0, length(p) - RG);
    vec3 d = dens(alt);
    od += d*dt;
    float tl = raySphere(p, uSun, RA);
    vec3 odl = vec3(0.0);
    float shadow = 1.0;
    float st = tl/8.0;
    for (int j=0;j<8;j++){
      vec3 q = p + uSun*(float(j)+0.5)*st;
      float a = length(q) - RG;
      if (a < 0.0) { shadow = 0.0; break; }
      odl += dens(a)*st;
    }
    vec3 T = exp(-(BR*(od.x+odl.x) + vec3(BM*TURB*1.1)*(od.y+odl.y) + BO*(od.z+odl.z)));
    vec3 Tv = exp(-(BR*od.x + vec3(BM*TURB*1.1)*od.y + BO*od.z));
    L += shadow * T * (BR*d.x*pr + vec3(BM*TURB)*d.y*pm) * dt;
    // cheap multiple-scattering term
    float ms = smoothstep(-0.15, 0.35, uSun.y);
    L += Tv * (BR*d.x + vec3(BM*TURB)*d.y*0.6) * dt * vec3(0.5,0.62,0.85) * 0.028 * ms;
  }
  L *= ${SUN_E.toFixed(1)};
  if (ground) {
    vec3 T = exp(-(BR*od.x + vec3(BM*TURB*1.1)*od.y));
    L += T * vec3(0.3,0.2,0.12) * ${SUN_E.toFixed(1)} * max(uSun.y, 0.0) / 3.14159;
  }
  return L;
}

void main(){
  float v = vUv.y*2.0 - 1.0;
  float el = sign(v) * v*v * 1.5707963;
  float az = (vUv.x - 0.5) * 6.2831853;
  vec3 rd = vec3(cos(el)*cos(az), sin(el), cos(el)*sin(az));
  vec3 c = scatter(rd);
  // faint moonlit floor so the night is never pure black
  c += vec3(0.0025, 0.0036, 0.0075);
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Colour of direct sunlight after atmospheric extinction (matches the LUT) */
export function sunTransmittance(sunY: number) {
  const y = Math.max(sunY, 0.005);
  const zen = Math.acos(Math.min(1, y));
  const am = 1 / (y + 0.50572 * Math.pow(96.07995 - (zen * 180) / Math.PI, -1.6364));
  const vis = THREE.MathUtils.smoothstep(sunY, -0.03, 0.04);
  return new THREE.Color(
    ...([0, 1, 2].map((i) => Math.exp(-(BR[i] * 8000 + BM * MIE_TURB * 1.1 * 1300 + BO[i] * 15000) * am * 0.93) * vis) as [number, number, number]),
  );
}

export function sunDirection(hour: number) {
  // Laghouat, 33.8° N, early autumn 1852
  const lat = (33.8 * Math.PI) / 180;
  const dec = (-4 * Math.PI) / 180;
  const H = ((hour - 12) * 15 * Math.PI) / 180;
  const alt = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  const east = -Math.cos(dec) * Math.sin(H);
  const north = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H);
  const az = Math.atan2(east, north);
  return new THREE.Vector3(Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az));
}

export class Sky {
  target = new THREE.WebGLRenderTarget(384, 192, {
    type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, depthBuffer: false,
  });
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat = new THREE.ShaderMaterial({
    vertexShader: FSQ_VERT, fragmentShader: SKY_FRAG, uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) } },
    depthTest: false, depthWrite: false,
  });
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(50, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { tSky: { value: this.target.texture } },
        vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: `varying vec3 vD; ${SKY_SAMPLE}
          void main(){ vec3 d = normalize(vD); vec3 c = skyColor(d);
          // bounce light from the sunlit desert floor
          gl_FragColor = vec4(c, 1.0); }`,
      }),
    );
    this.envScene.add(dome);
  }

  update(sun: THREE.Vector3) {
    this.mat.uniforms.uSun.value.copy(sun);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(null);
    this.env?.dispose();
    this.env = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    return this.env.texture;
  }
}
