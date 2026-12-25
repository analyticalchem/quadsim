// The look. Every surface shares trace(), which follows a reflected ray through the exact geometry
// (four rods, the entrance plate, the front of the detector's can and the chamber) for up to three bounces.
import { DIM as D } from './dimensions.js';
const f = (n) => { const s = String(n); return /[.e]/.test(s) ? s : s + '.0'; };

export const VERT = /* glsl */`
varying vec3 vP, vN;
invariant gl_Position;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = vec3(w.xy, -w.z);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vN = vec3(n.xy, -n.z);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const COMMON = /* glsl */`
precision highp float;
#define PI 3.14159265
#define INF 1e9
const float RR = ${f(D.rodR)}, RD = ${f(D.rodD)}, RL = ${f(D.rodL)}, RH = ${f(D.housingR)};
const float FR = ${f(D.plate)}, BK = ${f(D.plateBack)}, CB = ${f(D.holeR)}, EX = ${f(D.exit)}, ER = ${f(D.exitR)}, EB = ${f(D.can)}, TIP = ${f(D.tip)}, EW = ${f(D.chamberEnd)};
uniform vec3 uCam, uF0, uKey, uFill, uLow, uWarm, uCool;
uniform float uRough;
uniform sampler2D uStudio, uMarks;
uniform vec4 uIon[3];
uniform vec3 uIonC[3];
varying vec3 vP, vN;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), g = fract(p); g = g*g*(3.-2.*g);
  return mix(mix(hash(i), hash(i+vec2(1,0)), g.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), g.x), g.y); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

vec3 lampColor(float k) { return k < .5 ? uFill : k < 1.5 ? uKey : uLow; }   // upper right, upper left, lower two

// The lit slots in the housing, averaged over a blur of width ws along the flight and wa around it.
float slotInt(float x) { return floor(x/25.)*17. + clamp(mod(x,25.)-4., 0., 17.); }
vec3 slots(vec3 p, float ws, float wa) {
  float a = mod(atan(p.y, p.x), 2.*PI), k = floor(a/(PI*.5));
  float d = abs(a - (k+.5)*PI*.5);
  float e = .012 + wa, m = smoothstep(.125+e, .125-e, d) * mix(1., .7, clamp(d/.12, 0., 1.));
  ws = max(ws, .5);
  return lampColor(k) * m * (slotInt(p.z+ws*.5) - slotInt(p.z-ws*.5)) / ws;
}
vec3 housing(vec3 p, float ws, float wa) {
  float in_ = smoothstep(BK, BK+6., p.z) * smoothstep(EW, EW-4., p.z);
  float ring = .75 + .25*noise(vec2(p.z*1.3, 3.));
  float a = mod(atan(p.y,p.x),2.*PI), k = floor(a/(PI*.5)), near = exp(-abs(a-(k+.5)*PI*.5)*3.2);
  vec3 wall = (vec3(.055,.060,.068) + lampColor(k)*.030*near + (uKey+uFill)*.006)*ring;
  return (slots(p, ws, wa) + wall) * in_ + vec3(.004);
}

float rod(vec3 o, vec3 d, vec2 c) {
  vec2 q = o.xy - c; float a = dot(d.xy,d.xy), b = dot(q,d.xy), h = b*b - a*(dot(q,q) - RR*RR);
  if (h < 0. || a < 1e-9 || b > 0.) return INF;
  float t = (-b - sqrt(h))/a, s = o.z + t*d.z;
  return (t < 1e-3 || s < 0. || s > RL) ? INF : t;
}
float tube(vec3 o, vec3 d, float r) {     // from inside
  float a = dot(d.xy,d.xy), b = dot(o.xy,d.xy), h = b*b - a*(dot(o.xy,o.xy) - r*r);
  return (h < 0. || a < 1e-9) ? INF : (-b + sqrt(h))/a;
}
vec3 plate(vec3 p, float lit) {            // bare steel plates, seen in reflections
  float r = length(p.xy), a = atan(p.y,p.x);
  vec3 l = uKey*pow(abs(cos(a-2.356)),6.) + uFill*pow(abs(cos(a-.785)),6.);
  return uF0*(l*.30 + .035)*smoothstep(-1.,9.,r)*lit + uF0*.02;
}
vec3 source(vec3 p) { float r = length(p.xy); return uWarm*(1.6*exp(-r*r*.6) + .16*smoothstep(CB,0.,r)); }
vec3 beyond(vec3 p) { float r = length(p.xy)/ER; return uCool*(.10 + 1.15*exp(-r*r*2.2)); }

vec3 ionGlow(vec3 o, vec3 d, float tmax, float blur) {
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) {
    vec3 l = uIon[i].xyz - o; float t = clamp(dot(l,d), 0., tmax); vec3 q = l - d*t;
    float bs = .30 + blur*t, bc = .30 + .02*t;
    float e = (q.z*q.z)/(bs*bs) + dot(q.xy,q.xy)/(bc*bc);
    c += uIonC[i]*uIon[i].w*(3.6*exp(-e)*.30/bs*bc/.30 + .07/(1.+e));
  }
  return c;
}

vec3 trace(vec3 o, vec3 d, float blur) {
  vec3 T = vec3(1.), L = vec3(0.); float far = 0.;
  for (int b = 0; b < BOUNCES; b++) {
    float t = tube(o,d,RH); int hit = 0; vec2 rc = vec2(0.);
    float x;
    x = rod(o,d,vec2( RD,0.)); if (x<t) { t=x; hit=1; rc=vec2( RD,0.); }
    x = rod(o,d,vec2(-RD,0.)); if (x<t) { t=x; hit=1; rc=vec2(-RD,0.); }
    x = rod(o,d,vec2(0., RD)); if (x<t) { t=x; hit=1; rc=vec2(0., RD); }
    x = rod(o,d,vec2(0.,-RD)); if (x<t) { t=x; hit=1; rc=vec2(0.,-RD); }
    if (d.z < -1e-5) { x = (BK-o.z)/d.z; if (x>1e-3 && x<t) { t=x; hit=3; } }
    if (d.z >  1e-5) {
      x = (EX-o.z)/d.z; if (x>1e-3 && x<t && length(o.xy+d.xy*x)<EB) { t=x; hit=4; }
      x = (EW-o.z)/d.z; if (x>1e-3 && x<t) { t=x; hit=5; }
    }
    L += T*ionGlow(o,d,t,blur);
    vec3 p = o + d*t; far += t;
    if (hit == 1) {
      vec3 n = vec3((p.xy-rc)/RR, 0.); float c = max(-dot(n,d),0.);
      T *= uF0 + (1.-uF0)*pow(1.-c,5.);
      o = p + n*2e-3; d = reflect(d,n); continue;
    }
    if (hit == 0) return L + T*housing(p, blur*far*2.2, .004*far);
    if (hit == 5) return L + T*plate(p,.5);
    float r = length(p.xy);
    if (hit == 3) return L + T*(r < CB ? source(p) : plate(p,1.));
    return L + T*(r < ER ? beyond(p) : plate(p,1.2));
  }
  return L + T*(uKey+uFill)*.05;
}

// The space in front of the entrance plate: the studio HDR image, with the orange glow of the source behind the camera.
vec3 studio(vec3 d, float rough) {
  vec2 uv = vec2(atan(d.x, d.z)/(2.*PI) + .5 + .12, asin(clamp(d.y,-1.,1.))/PI + .5);
  float lod = clamp(rough*9., 0., 7.);
  vec3 c = textureLod(uStudio, uv, lod).rgb;
  c = c/(1.+c*.12)*.95;
  return c + uWarm*(pow(max(-d.z,0.), mix(60., 8., rough))*.42);
}

// Inside the skimmer cone: the rods through the plate's hole, the source's glow through the tip, and a dim wall everywhere else.
vec3 cave(vec3 o, vec3 d, float blur) {
  if (d.z > 1e-4) { vec3 p = o + d*((FR-o.z)/d.z); if (length(p.xy) < CB) return trace(p + d*(BK-FR+.01)/d.z, d, blur); }
  float open = d.z < -1e-4 ? smoothstep(1.6, .3, length((o + d*((TIP-o.z)/d.z)).xy)) : 0.;
  return uWarm*(.03 + 1.2*open) + (uKey+uFill)*.022*(1.+.8*d.y);
}

// Metal with fine grooves: highlights smear along T (across the grooves) and stay sharp the other way.
vec3 metal(vec3 P, vec3 N, vec3 V, vec3 T, float g, float around, vec3 F0, float rough, int zone) {
  float w = fwidth(g)*1.4, scr = 0.;
  float fr = 5.; float am = .34;
  for (int i = 0; i < 4; i++) { scr += (noise(vec2(g*fr, around*1.6+float(i)*7.))-.5)*am*smoothstep(.55,.12,w*fr); fr *= 3.1; am *= .75; }
  float j = ign(gl_FragCoord.xy), blur = rough*2./float(SAMPLES);
  vec3 L = vec3(0.);
  for (int i = 0; i < SAMPLES; i++) {
    float u = (float(i)+j)/float(SAMPLES)*2.-1.;
    float tilt = rough*(u + u*u*u*.9) + scr*.085;
    vec3 n = normalize(N + T*tilt), r = reflect(-V,n);
    if (dot(r,N) < 0.) r = reflect(r,N);
    float c = max(dot(n,V),0.);
    vec3 F = F0 + (1.-F0)*pow(1.-c,5.);
    vec3 o = P + N*2e-3;
    L += F*(zone == 0 ? trace(o,r,blur) : zone == 1 ? studio(r,rough) : cave(o,r,blur));
  }
  return L/float(SAMPLES);
}
float marks(vec2 uv) { return texture2D(uMarks, uv).r; }
`;

export const FRAG = {
  rod: COMMON + /* glsl */`
uniform vec2 uC;
void main() {
  vec3 V = normalize(uCam - vP), N = normalize(vN);
  vec2 c0 = abs(vP.x)>abs(vP.y) ? vec2(-sign(vP.x),0.) : vec2(0.,-sign(vP.y));      // toward the axis
  float a = atan(N.x*-c0.y+N.y*c0.x, dot(N.xy,c0)), m = marks(vec2(vP.z/52., a/(2.*PI)*.8 + c0.x*.31 + c0.y*.13));
  float edge = smoothstep(.45,.0,min(vP.z, RL-vP.z));
  vec3 F0 = uF0*(1. - .10*m);
  vec3 c = metal(vP, N, V, vec3(0.,0.,1.), vP.z, a, F0, uRough*(.5+1.2*m) + edge*.1, 0);
  gl_FragColor = vec4(c, 1.);
}`,
  // Turned plates and rod end faces. uC is the center its grooves circle. uZone: 0 sees the chamber, 1 the space in front of the plate, 2 the inside of the cone.
  turned: COMMON + /* glsl */`
uniform vec2 uC; uniform float uR, uZone; uniform vec3 uTint;
void main() {
  vec3 V = normalize(uCam - vP), N = normalize(vN);
  if (dot(N,V) < 0.) N = -N;
  vec2 q = vP.xy - uC; float r = length(q);
  vec3 B = r > 1e-4 ? vec3(-q.y,q.x,0.)/r : vec3(1.,0.,0.), T = normalize(cross(B,N));
  float m = marks(vP.xy/27. + vP.z/57.);
  float g = abs(N.z) > .9 ? r : vP.z*1.15;
  int zone = int(uZone + .5);
  vec3 c = metal(vP, N, V, T, g, (q.x*1.7+q.y*1.1)/max(r,1e-3)*.7, uTint*(1.-.12*m), uR*(.6+.9*m), zone);
  if (zone == 1) c *= abs(N.z) < .97 && vP.z < FR ? mix(1.15, .6, smoothstep(TIP, FR, vP.z)) : mix(.45, 1., smoothstep(${f(D.coneR)}, ${f(D.coneR + 4)}, r));     // shade where the cone meets the plate
  gl_FragColor = vec4(c, 1.);
}`,
  housing: COMMON + /* glsl */`
float panel(vec2 q, vec2 b, float r) { q = abs(q)-b+r; return length(max(q,0.)) + min(max(q.x,q.y),0.) - r; }
void main() {                                           // frosted windows with a machined frame around each
  float a = mod(atan(vP.y,vP.x),2.*PI), k = floor(a/(PI*.5)), u = (a-(k+.5)*PI*.5)*RH, v = mod(vP.z,25.)-12.5;
  float d = panel(vec2(u,v), vec2(3.7,8.5), 1.6), w = max(fwidth(vP.z), .02)*1.2;
  float in_ = smoothstep(BK, BK+1., vP.z);
  float ring = .8 + .2*noise(vec2(vP.z*5.,3.)) + .12*(noise(vec2(vP.z*23.,8.))-.5);
  vec3 lamp = lampColor(k);
  vec3 wall = (vec3(.055,.060,.068) + lamp*.075*exp(-max(d,0.)*.42) + (uKey+uFill)*.006)*ring;
  float frame = smoothstep(1.15+w,1.15-w,d)*smoothstep(-w,w,d), lipIn = smoothstep(.45,.0,abs(d-.12)), lipOut = smoothstep(.3,.0,abs(d-1.0));
  wall = mix(wall, (vec3(.10)+lamp*.10)*(1.+2.2*lipIn+.8*lipOut), frame);
  float glow = .80 + .20*smoothstep(0.,-3.2,d); glow *= .96+.04*noise(vec2(u,v)*3.);
  vec3 c = mix(wall, lamp*glow*.62, smoothstep(w,-w,d))*in_;
  c += ionGlow(vP*.98, vec3(0.,0.,1.), .01, 0.)*.2;
  gl_FragColor = vec4(c, 1.);
}`,
  beyond: COMMON + /* glsl */`
void main() {                                           // the detector plate
  float r = length(vP.xy);
  vec3 c = uCool*(1.5*exp(-r*r*.10) + .22*smoothstep(12.,3.,r)*(.7+.3*cos(r*4.)));
  gl_FragColor = vec4(c, 1.);
}`,
  dark: COMMON + /* glsl */`void main() { gl_FragColor = vec4(uF0*.012, 1.); }`
};

export const ION_VERT = /* glsl */`
varying vec2 vUv; uniform float uSize;
void main() { vUv = position.xy*2.; vec4 c = modelViewMatrix*vec4(0.,0.,0.,1.); c.xy += position.xy*2.*uSize; gl_Position = projectionMatrix*c; }`;
export const ION_FRAG = /* glsl */`
precision highp float; varying vec2 vUv; uniform vec3 uColor; uniform float uPower;
void main() {
  float r = length(vUv)*6.; if (r > 6.) discard;
  float z = sqrt(max(0.,1.-r*r)), body = smoothstep(1.,1.-fwidth(r)*1.5,r);
  vec3 n = vec3(vUv*6., z);
  float lit = max(dot(n, normalize(vec3(-.5,.75,.55))),0.), rim = pow(1.-z,2.5);
  vec3 c = uColor*(.38 + .55*lit + .55*rim) + vec3(1.)*pow(max(dot(reflect(vec3(0.,0.,-1.),n), normalize(vec3(-.5,.75,.55))),0.),40.)*1.6;
  float halo = (.30/(1.+r*r*.9))*smoothstep(6.,1.,r)*(1.-body);
  float a = min(uPower,1.);
  gl_FragColor = vec4((c*body + uColor*halo)*uPower, body*a);
}`;

export const POST_VERT = `varying vec2 vUv; void main() { vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,0.,1.); }`;
export const DOWN = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o) { vec3 c = min(texture2D(tSrc, vUv+o*uPx).rgb, vec3(40.)); if (uFirst > .5) { float l = max(c.r,max(c.g,c.b)); c *= smoothstep(.7,2.2,l); c /= 1.+l*.08; } return c; }
void main() { vec3 c = s(vec2(0.))*4. + s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.)); gl_FragColor = vec4(c/8., 1.); }`;
export const UP = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc, tAdd; uniform vec2 uPx;
vec3 s(vec2 o) { return texture2D(tSrc, vUv+o*uPx).rgb; }
void main() {
  vec3 c = (s(vec2(-1.,0.))+s(vec2(1.,0.))+s(vec2(0.,1.))+s(vec2(0.,-1.)))*2. + s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)) + s(vec2(0.))*4.;
  gl_FragColor = vec4(c/16.*.95 + texture2D(tAdd, vUv).rgb, 1.);
}`;
export const FINAL = /* glsl */`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc, tBloom; uniform float uExposure, uTime, uFade; uniform vec2 uRes;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
vec3 aces(vec3 v) {     // Stephen Hill's fit of the ACES film curve
  v = mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
  vec3 a = v*(v+.0245786)-.000090537, b = v*(.983729*v+.4329510)+.238081;
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b), 0., 1.);
}
void main() {
  vec2 q = vUv-.5; float d = dot(q,q);
  vec3 c = vec3(texture2D(tSrc, vUv+q*d*.006).r, texture2D(tSrc, vUv).g, texture2D(tSrc, vUv-q*d*.006).b);
  c += texture2D(tBloom, vUv).rgb*.085;
  c *= uExposure*(1.-smoothstep(.10,.62,d)*.62)*uFade;
  c = aces(c);
  c = mix(12.92*c, 1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055, step(.0031308,c));
  c += (h(vUv*uRes+fract(uTime)*61.)-.5)*.016;
  gl_FragColor = vec4(c, 1.);
}`;
