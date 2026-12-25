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

export function buildModel(mat) {
  const g = new THREE.Group(), add = (geo, m, s = 0) => { const k = new THREE.Mesh(geo, m); k.position.z = -s; g.add(k); return k; };

  // Four plain round rods with flat ends.
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const cx = x * D.rodD, cy = y * D.rodD, face = mat.turned(0, 0.10, cx, cy);
    add(lathe([[D.rodR, 0], [D.rodR, D.rodL]], cx, cy, 160), mat.rod);
    for (const s of [0, D.rodL]) add(lathe([[0.001, s], [D.rodR, s]], cx, cy), face);
  }

  // Entrance plate: a disc that closes the chamber, with a round hole as wide as the inside of the skimmer cone on its front.
  const front = mat.turned(1, 0.13, 0, 0, 'nickel'), [out, inn] = D.cone();
  add(lathe([[D.coneR, D.plate], [D.housingR, D.plate]], 0, 0, 160), front);
  add(lathe([[D.housingR, D.plate], [D.housingR, D.plateBack]], 0, 0, 160), front);
  add(lathe([[D.holeR, D.plate], [D.holeR, D.plateBack]], 0, 0, 128), mat.turned(2, 0.16, 0, 0, 'nickel'));
  add(lathe([[D.holeR, D.plateBack], [D.housingR, D.plateBack]], 0, 0, 128), mat.turned(0, 0.22, 0, 0, 'nickel'));
  add(lathe(out, 0, 0, 160), mat.turned(1, 0.24, 0, 0, 'nickel')); add(lathe([inn[0], out[0]], 0, 0, 96), front); add(lathe(inn, 0, 0, 160), mat.turned(2, 0.16, 0, 0, 'nickel'));

  // The round can around the detector: a front plate with a round hole, a thin wall, and the detector plate inside.
  const plate = mat.turned(0, 0.2, 0, 0, 'nickel');
  add(lathe([[D.exitR, D.exit], [D.can, D.exit]], 0, 0, 128), plate);
  add(lathe([[D.exitR, D.exit], [D.exitR, D.exitBack]], 0, 0, 96), plate);
  add(lathe([[D.can, D.exit], [D.can, D.canEnd]], 0, 0, 128), plate); add(lathe([[D.canIn, D.exitBack], [D.canIn, D.canEnd]], 0, 0, 128), mat.dark);
  add(new THREE.CircleGeometry(D.detectorR, 64), mat.beyond, D.detector);

  // Only for the picture: the lit chamber around it all.
  add(lathe([[D.housingR, D.plateBack], [D.housingR, D.chamberEnd]], 0, 0, 256), mat.housing);
  add(lathe([[0.001, D.chamberEnd], [D.housingR, D.chamberEnd]], 0, 0, 128), mat.turned(0, 0.3, 0, 0, 'plate'));
  return g;
}
