// Builds the parts from dimensions.js. The flight runs toward -z, so a point at distance s sits at z = -s.
import * as THREE from 'three';
import { DIM as D } from './dimensions.js';

// Spin a profile [[radius, s], ...] around an axis parallel to the flight. Split the profile for a hard edge.
function lathe(profile, cx = 0, cy = 0, seg = 96) {
  const pos = [], nor = [], idx = [], n = profile.length;
  const seglen = profile.map((p, i) => i ? [p[0] - profile[i - 1][0], p[1] - profile[i - 1][1]] : null);
  profile.forEach(([r, s], i) => {
    const a = seglen[i] || seglen[i + 1], b = seglen[i + 1] || seglen[i];
    const la = Math.hypot(...a), lb = Math.hypot(...b);
    let nr = a[1] / la + b[1] / lb, ns = -(a[0] / la + b[0] / lb); const l = Math.hypot(nr, ns) || 1; nr /= l; ns /= l;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg * Math.PI * 2, c = Math.cos(t), q = Math.sin(t);
      pos.push(cx + r * c, cy + r * q, -s); nor.push(nr * c, nr * q, -ns);
    }
  });
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

/** A flat square plate with a round hole, facing the ions. half: half its width. */
function squarePlate(half, hole) {
  const shape = new THREE.Shape([[-half, -half], [half, -half], [half, half], [-half, half]].map((p) => new THREE.Vector2(...p)));
  if (hole) shape.holes.push(new THREE.Path().absarc(0, 0, hole, 0, Math.PI * 2, true));
  return new THREE.ShapeGeometry(shape, 96);
}

export function buildModel(mat) {
  const g = new THREE.Group(), add = (geo, m, s = 0) => { const k = new THREE.Mesh(geo, m); k.position.z = -s; g.add(k); return k; };

  // Four plain round rods with flat ends.
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cx = x * D.rodD, cy = y * D.rodD, face = mat.turned(0, 0.10, cx, cy);
    add(lathe([[D.rodR, 0], [D.rodR, D.rodL]], cx, cy, 160), mat.rod);
    for (const s of [0, D.rodL]) add(lathe([[0.001, s], [D.rodR, s]], cx, cy), face);
  }

  // Entrance plate: flat, with one round hole. Its field is worked out as if it had no edges, so it reaches past the edges of the view.
  add(lathe([[D.holeR, D.plate], [900, D.plate]], 0, 0, 160), mat.turned(1, 0.13, 0, 0, 'nickel'));
  add(lathe([[D.holeR, D.plate], [D.holeR, D.plateBack]], 0, 0, 96), mat.turned(1, 0.2, 0, 0, 'nickel'));
  add(lathe([[D.holeR, D.plateBack], [D.housingR, D.plateBack]], 0, 0, 128), mat.turned(0, 0.22, 0, 0, 'nickel'));

  // The square box around the detector: a front plate with a round hole, four thin walls, and the detector plate inside.
  const plate = mat.turned(0, 0.2, 0, 0, 'nickel'), depth = D.boxEnd - D.exit;
  add(squarePlate(D.box, D.exitR), plate, D.exit);
  add(lathe([[D.exitR, D.exit], [D.exitR, D.exitBack]], 0, 0, 96), plate);
  for (let k = 0; k < 4; k++) for (const [at, m] of [[D.box, plate], [D.boxIn, mat.dark]]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(depth, 2 * at), m), turn = new THREE.Group();
    w.rotation.y = Math.PI / 2; w.position.set(at, 0, -(D.exit + depth / 2)); turn.rotation.z = k * Math.PI / 2; turn.add(w); g.add(turn);
  }
  add(new THREE.CircleGeometry(D.detectorR, 64), mat.beyond, D.detector);

  // Only for the picture: the lit chamber around it all.
  add(lathe([[D.housingR, D.plateBack], [D.housingR, D.chamberEnd]], 0, 0, 256), mat.housing);
  add(lathe([[0.001, D.chamberEnd], [D.housingR, D.chamberEnd]], 0, 0, 128), mat.turned(0, 0.3, 0, 0, 'plate'));
  return g;
}
