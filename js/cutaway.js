// The cutaway: the same parts and the same three flights, seen from outside with the ions' paths drawn.
// The quarter between the top and right rods is taken out, and what was removed is drawn as faint glass, so an ion that
// hits a removed part still lands on something. The camera never moves; the picture is fitted to the space the panels leave free.
import * as THREE from 'three';
import { DIM as D } from './dimensions.js';
import { ION_VERT, ION_FRAG } from './shaders.js';

const PI = Math.PI, PLATE_R = D.plateR;
const TOP_CUT = -2.2;                         // the top rod is cut back past its middle, so the left rod shows
export const FIRST = -17;                     // where the cutaway's flight starts, mm from the front of the rods

const geometry = (pos, nor, idx) => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
};
/** Part of a cylinder's wall along the flight, from angle a0 to a1. */
function wall(cx, cy, r, a0, a1, s0, s1) {
  const n = 96, pos = [], nor = [], idx = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, c = Math.cos(a), q = Math.sin(a); for (const s of [s0, s1]) { pos.push(cx + r * c, cy + r * q, -s); nor.push(c, q, 0); } }
  for (let i = 0; i < n; i++) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  return geometry(pos, nor, idx);
}
/** A profile [[radius, s], ...] spun around the axis from angle a0 to a1. */
function spin(profile, a0, a1) {
  const n = 96, pos = [], idx = [], w = profile.length;
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; for (const [r, s] of profile) pos.push(r * Math.cos(a), r * Math.sin(a), -s); }
  for (let i = 0; i < n; i++) for (let j = 0; j < w - 1; j++) { const a = i * w + j, b = a + w; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** A flat strip along the flight between the points a and b: a cut face or a flat wall. */
function strip([ax, ay], [bx, by], s0, s1) {
  const l = Math.hypot(bx - ax, by - ay), n = [(by - ay) / l, (ax - bx) / l, 0];
  return geometry([ax, ay, -s0, ax, ay, -s1, bx, by, -s0, bx, by, -s1], [...n, ...n, ...n, ...n], [0, 1, 2, 1, 3, 2]);
}
/** A flat face across the flight. draw() adds the outline to the shape. */
function face(s, draw) { const p = new THREE.Shape(); draw(p); const g = new THREE.ShapeGeometry(p, 96); g.translate(0, 0, -s); return g; }

const PATH_VERT = /* glsl */`
attribute float time; uniform float uR; varying float vT; varying vec3 vN;
void main() { vT = time; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * uR, 1.); }`;
const PATH_FRAG = /* glsl */`
precision highp float; uniform vec3 uColor; uniform float uNow; varying float vT; varying vec3 vN;
void main() {                                 // bright as far as the ion has come, faint ahead of it
  float lit = .5 + .5*max(dot(normalize(vN), normalize(vec3(-.3,.8,.5))), 0.);
  gl_FragColor = vec4(uColor*lit, vT <= uNow ? 1. : .30);
}`;
const GLASS_VERT = /* glsl */`varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`;
const GLASS_FRAG = /* glsl */`precision highp float; varying vec3 vN, vV; void main() { float e = 1. - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(.30,.38,.48)*(.03 + .55*e*e*e), 1.); }`;

/** colors: one per ion. labels: the element that holds the parts' names. */
export function makeCutaway(colors, labels) {
  const scene = new THREE.Scene(), parts = new THREE.Group(), camera = new THREE.PerspectiveCamera(); scene.add(parts);
  scene.background = new THREE.Color(.018, .021, .026);

  // ── Materials ──
  const metal = (r, g, b, rough) => new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b), metalness: 1, roughness: rough, side: THREE.DoubleSide });
  const steel = metal(.68, .66, .63, .24), nickel = metal(.66, .60, .50, .38);
  const cut = new THREE.MeshStandardMaterial({ color: new THREE.Color(.13, .16, .20), metalness: 0, roughness: .75, side: THREE.DoubleSide });
  const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(.12, .34, .55), emissive: new THREE.Color(.02, .09, .16), roughness: .5, side: THREE.DoubleSide });
  const glass = new THREE.ShaderMaterial({ vertexShader: GLASS_VERT, fragmentShader: GLASS_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const add = (g, m) => parts.add(new THREE.Mesh(g, m)), ghost = (g) => { const m = new THREE.Mesh(g, glass); m.renderOrder = 1; scene.add(m); };

  // ── Rods: left and bottom whole, the right one without its upper half, the top one cut back past its middle ──
  const R = D.rodR, A = D.rodD, L = D.rodL, k = Math.acos(TOP_CUT / R), h = Math.sqrt(R * R - TOP_CUT * TOP_CUT);
  for (const [cx, cy, a0, a1] of [[-A, 0, 0, 2 * PI], [0, -A, 0, 2 * PI], [A, 0, PI, 2 * PI], [0, A, k, 2 * PI - k]]) {
    add(wall(cx, cy, R, a0, a1, 0, L), steel);
    for (const s of [0, L]) add(face(s, (p) => p.absarc(cx, cy, R, a0, a1, false)), steel);
  }
  add(strip([A - R, 0], [A + R, 0], 0, L), cut); add(strip([TOP_CUT, A - h], [TOP_CUT, A + h], 0, L), cut);
  ghost(wall(A, 0, R, 0, PI, 0, L)); ghost(wall(0, A, R, -k, k, 0, L));

  // ── Entrance plate: a disc with a quarter out ──
  const H = D.holeR, F = D.plate, B = D.plateBack;
  for (const s of [F, B]) add(face(s, (p) => { p.absarc(0, 0, PLATE_R, PI / 2, 2 * PI, false); p.absarc(0, 0, H, 2 * PI, PI / 2, true); }), nickel);
  for (const r of [H, PLATE_R]) add(wall(0, 0, r, PI / 2, 2 * PI, F, B), nickel);
  add(strip([H, 0], [PLATE_R, 0], F, B), cut); add(strip([0, H], [0, PLATE_R], F, B), cut);

  // ── Skimmer cone on the plate's front, a quarter out. Its cut faces lie in the planes of the plate's. ──
  const [out, inn] = D.cone();
  add(spin(out, PI / 2, 2 * PI), nickel); add(spin(inn, PI / 2, 2 * PI), nickel); add(spin([inn[0], out[0]], PI / 2, 2 * PI), nickel);
  for (const up of [false, true]) {
    const pos = [], nor = [], idx = [], n = out.length;
    out.forEach((o, i) => { for (const [r, s] of [o, inn[i]]) { pos.push(up ? 0 : r, up ? r : 0, -s); nor.push(up ? 1 : 0, up ? 0 : 1, 0); } });
    for (let i = 0; i < n - 1; i++) { const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    add(geometry(pos, nor, idx), cut);
  }

  // ── The round can around the detector, open at the back, a quarter out. The detector plate inside is whole. ──
  const O = D.can, I = D.canIn, E = D.exitR, X = D.exit, Y = D.exitBack, Z = D.canEnd;
  for (const [s, r0, r1] of [[X, E, O], [Y, E, I], [Z, I, O]]) add(face(s, (p) => { p.absarc(0, 0, r1, PI / 2, 2 * PI, false); p.absarc(0, 0, r0, 2 * PI, PI / 2, true); }), nickel);
  add(wall(0, 0, O, PI / 2, 2 * PI, X, Z), nickel); add(wall(0, 0, I, PI / 2, 2 * PI, Y, Z), nickel);
  add(wall(0, 0, E, PI / 2, 2 * PI, X, Y), nickel);
  for (const at of [(v) => [v, 0], (v) => [0, v]]) { add(strip(at(E), at(O), X, Y), cut); add(strip(at(I), at(O), Y, Z), cut); }
  for (const s of [D.detector, Z]) add(face(s, (p) => p.absarc(0, 0, D.detectorR, 0, 2 * PI, false)), plate);
  add(wall(0, 0, D.detectorR, 0, 2 * PI, D.detector, Z), plate);

  // ── Light ──
  const light = (c, power, x, y, s) => { const l = new THREE.DirectionalLight(new THREE.Color(...c), power); l.position.set(x, y, -s); l.target.position.set(0, 0, -40); scene.add(l, l.target); };
  light([1, .97, .92], 2.2, 60, 120, 10); light([.80, .90, 1], .9, 120, 20, 110); scene.environmentIntensity = .75;

  // ── Paths and ions ──
  const N = 900, SIDES = 8;
  const ions = colors.map((color) => {
    const c = color.clone().multiplyScalar(.8), g = new THREE.BufferGeometry(), idx = [];
    for (const [name, size] of [['position', 3], ['normal', 3], ['time', 1]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array((N + 1) * SIDES * size), size));
    for (let i = 0; i < N; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES; idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
    g.setIndex(idx);
    const line = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: PATH_VERT, fragmentShader: PATH_FRAG, uniforms: { uColor: { value: c }, uNow: { value: 0 }, uR: { value: .2 } }, transparent: true }));
    const dot = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: ION_VERT, fragmentShader: ION_FRAG, uniforms: { uColor: { value: color }, uPower: { value: 1 }, uSize: { value: 5 } }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false }));
    line.frustumCulled = dot.frustumCulled = false; line.renderOrder = 2; dot.renderOrder = 3; scene.add(line, dot);
    return { line, dot };
  });
  /** Draw new paths: one flight per ion, from physics.js, starting at time t0. */
  function setPaths(paths, t0) {
    paths.forEach((path, n) => {
      const { position: P, normal: M, time: T } = ions[n].line.geometry.attributes, at = (i) => { const [x, y, s] = path.at(t0 + (path.tEnd - t0) * i / N); return new THREE.Vector3(x, y, -s); };
      const pts = Array.from({ length: N + 1 }, (_, i) => at(i)), dir = new THREE.Vector3(), u = new THREE.Vector3(1, 0, 0), v = new THREE.Vector3();
      pts.forEach((p, i) => {
        dir.subVectors(pts[Math.min(i + 1, N)], pts[Math.max(i - 1, 0)]).normalize(); u.addScaledVector(dir, -u.dot(dir)).normalize(); v.crossVectors(dir, u);      // carry the tube's sides along without twisting
        for (let j = 0; j < SIDES; j++) {
          const a = 2 * PI * j / SIDES, c = Math.cos(a), q = Math.sin(a), k = i * SIDES + j;
          P.setXYZ(k, p.x, p.y, p.z); M.setXYZ(k, u.x * c + v.x * q, u.y * c + v.y * q, u.z * c + v.z * q); T.setX(k, t0 + (path.tEnd - t0) * i / N);
        }
      });
      P.needsUpdate = M.needsUpdate = T.needsUpdate = true;
    });
  }
  /** Which ions to draw: one true or false per ion. */
  const setShown = (shown) => ions.forEach(({ line, dot }, n) => { line.visible = dot.visible = shown[n]; });
  const toward = new THREE.Vector3();
  /** Put the ions where they are at time t. Each one stays where it lands. */
  function place(paths, t) {
    paths.forEach((path, n) => {
      const { line, dot } = ions[n], [x, y, s] = path.at(t);
      line.material.uniforms.uNow.value = t >= path.tEnd ? 1e9 : t;
      dot.position.set(x, y, -s); dot.position.addScaledVector(toward.subVectors(camera.position, dot.position).normalize(), .9);        // a little nearer, so a rod's surface doesn't slice it
    });
  }

  // ── Camera and names ──
  const names = [[0, PLATE_R, F, 'Entrance plate', 'above'], [0, O, (X + Z) / 2, 'Detector', 'above'], [0, -D.coneR * .6, (D.tip + D.plate) / 2, 'Skimmer cone', 'below'], [A, 0, L * .62, '', ''], [TOP_CUT, A, L * .40, '', '']].map(([x, y, s, text, side]) => {
    const el = document.createElement('span'); el.textContent = text; el.className = side; labels.append(el); return { at: new THREE.Vector3(x, y, -s), el };
  });
  /** With the DC off no rod is the positive one, so the names match the ones in the results. */
  const nameRods = (dc) => { names[3].el.textContent = dc ? 'Positive rod' : 'Right rod'; names[4].el.textContent = dc ? 'Negative rod' : 'Top rod'; };
  const corners = [];
  for (let i = 0; i < 24; i++) { const c = PLATE_R * Math.cos(i * PI / 12), q = PLATE_R * Math.sin(i * PI / 12); if (!(c > .1 && q > .1)) corners.push(new THREE.Vector3(c, q, -F)); }
  for (const s of [X, Z]) for (let i = 6; i <= 24; i++) corners.push(new THREE.Vector3(O * Math.cos(i * PI / 12), O * Math.sin(i * PI / 12), -s));
  for (const s of [0, L]) corners.push(new THREE.Vector3(A + R, 0, -s), new THREE.Vector3(TOP_CUT, A + R, -s), new THREE.Vector3(A + R, -R, -s), new THREE.Vector3(R, -A - R, -s));
  corners.push(new THREE.Vector3(0, 0, -FIRST));
  /** The model's outline as seen by the camera, turned by roll, in units of tan(angle). */
  function outlineAt(roll) {
    camera.position.set(155, 185, 12); camera.up.set(0, 1, 0); camera.lookAt(0, 0, -41); camera.rotateZ(roll); camera.updateMatrixWorld();
    const p = corners.map((c) => c.clone().applyMatrix4(camera.matrixWorldInverse)), x = p.map((c) => -c.x / c.z), y = p.map((c) => -c.y / c.z);
    return { roll, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
  }
  const flat = outlineAt(0), steep = outlineAt(-55 * PI / 180);      // steep: for tall, narrow windows such as phones
  /**
   * Fit the model into the largest free part of the window. panels: the rectangles it has to stay out of.
   * An off-center frustum does it, so the view of the model is the same at every size.
   */
  function fit(w, h, panels) {
    const edge = (list, lo, hi) => [...new Set(list.map((v) => Math.min(Math.max(v, lo), hi)))], pad = 16, head = 34; let best = null;
    const xs0 = edge([0, ...panels.map((p) => p.right)], 0, w), xs1 = edge([w, ...panels.map((p) => p.left)], 0, w), ys0 = edge([0, ...panels.map((p) => p.bottom)], 0, h), ys1 = edge([h, ...panels.map((p) => p.top)], 0, h);
    const consider = (l, r, t, b) => { for (const o of [flat, steep]) { const k = Math.min((r - l - 2 * pad) / (o.x1 - o.x0), (b - t - pad - head) / (o.y1 - o.y0)), score = o === steep ? k / 1.25 : k; if (k > 0 && (!best || score > best.score)) best = { k, score, o, l, r, t, b }; } };
    for (const l of xs0) for (const r of xs1) if (r > l) for (const t of ys0) for (const b of ys1) if (b > t && !panels.some((p) => p.left < r && p.right > l && p.top < b && p.bottom > t)) consider(l, r, t, b);
    if (!best) consider(0, w, 0, h);
    if (!best) return;
    const { k, o, l, r, t, b } = best, left = (o.x0 + o.x1) / 2 - (l + r) / 2 / k, top = (o.y0 + o.y1) / 2 + (t + head + b - pad) / 2 / k, near = 60;
    outlineAt(o.roll); camera.near = near; camera.far = 600;
    camera.projectionMatrix.makePerspective(left * near, (left + w / k) * near, top * near, (top - h / k) * near, near, camera.far); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const mm = k / camera.position.distanceTo(new THREE.Vector3(0, 0, -41));                   // pixels per millimeter
    for (const { line, dot } of ions) { line.material.uniforms.uR.value = Math.max(.17, 1.3 / mm); dot.material.uniforms.uSize.value = 6 * Math.max(.75, 5 / mm); }
    names.forEach(({ at, el }, i) => {
      el.hidden = i > 2 && mm < 4.5;                                                     // on a phone the rods are too thin to write on
      const p = at.clone().project(camera), half = el.offsetWidth / 2 + 4;
      el.style.left = `${Math.min(Math.max((p.x + 1) / 2 * w, half), w - half)}px`; el.style.top = `${(1 - p.y) / 2 * h}px`;
    });
  }
  return { scene, camera, setPaths, setShown, place, fit, nameRods, light(studio) { studio.mapping = THREE.EquirectangularReflectionMapping; scene.environment = studio; } };
}
