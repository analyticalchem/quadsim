// Checks physics.js against quadrupole theory, and that the page's examples do what they say.  Run: node look-test/check-physics.mjs
// (Flights are also compared ion by ion with a separate field solver; see the project notes.)
import { fly, beam, stable, volts, energy, speed, axisVolts, RF_SET, rfLimit } from './js/physics.js';
import { DIM } from './js/dimensions.js';
let bad = 0; const check = (ok, text) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); };
const FROM = { x: .006, y: -.027, dx: .06, dy: -.012 }, M = [95, 100, 105];          // the same start for every ion, as in main.js
const show = (p) => `${p.m}: ${p.fate}${p.fate === 'through' ? '' : ' ' + p.end.toFixed(0) + ' mm'}`;

console.log('The settings are the page\'s defaults');
const { U, V } = volts(97); check(Math.abs(V - 139.82) < .01 && Math.abs(U / V / .97 - .16784) < 1e-5, `RF ${V.toFixed(2)} V, DC ${U.toFixed(2)} V at 97% tune, axis ${axisVolts(10)} V`);
const p100 = fly(100, { x: 0, y: 0 }), mid = (p100.at(9)[2] - p100.at(8)[2]); check(Math.abs(mid / speed(100, 10) - 1) < .01, `an ion on the axis speeds up from 2 to 10 eV: ${mid.toFixed(2)} mm/us between the rods`);

console.log('\nFiner time steps give the same answer');
for (const m of M) for (const o of [{}, { eV: 30 }, { eV: 50 }]) { const a = fly(m, FROM, o), b = fly(m, FROM, o, 480); check(a.fate === b.fate && Math.abs(a.end - b.end) < .6, `${show(a)} ${JSON.stringify(o)}`); }

console.log('\nThe examples in the page do what they say');
for (const [name, o, want] of [['97% tune', {}, 'positive through negative'], ['92% tune', { tune: 92 }, 'positive through through'], ['fast ions', { eV: 30 }, 'positive through through'],
  ['ion guide', { tune: 0 }, 'through through through'], ['guide, high RF', { tune: 0, rf: 175 }, 'positive through through']]) {
  const r = M.map((m) => fly(m, FROM, o)); check(r.map((p) => p.fate).join(' ') === want, `${name.padEnd(15)}` + r.map((p) => `${show(p)}, beam ${beam(p.m, o).toFixed(0)}%`).join(' | '));
}

console.log('\nThe slope of the energy surface gives the push the ions feel between the rods');
for (const m of M) {
  const p = fly(m, FROM, {}, 240), dt = 1 / 1.1 / 240, d = 1e-4, acc = 1.602176634e-19 / (m * 1.66053907e-27) * 1e-6; let worst = 0, most = 0;
  for (let t = dt; t < p.tEnd - .05; t += dt) {
    if (p.at(t)[2] < 8 || p.at(t)[2] > 70) continue;             // away from the ends, where the field changes along the flight too
    const [x, y] = p.at(t), a = p.at(t - dt), b = p.at(t + dt), seen = [(a[0] + b[0] - 2 * x) / dt ** 2, (a[1] + b[1] - 2 * y) / dt ** 2];
    const slope = [-(energy(x + d, y, 97, t) - energy(x - d, y, 97, t)) / (2 * d) * acc, -(energy(x, y + d, 97, t) - energy(x, y - d, 97, t)) / (2 * d) * acc];
    seen.forEach((w, i) => { worst = Math.max(worst, Math.abs(w - slope[i])); most = Math.max(most, Math.abs(w)); });
  }
  check(worst / most < .02, `m/z ${m}: largest difference ${(100 * worst / most).toFixed(2)}% of the strongest push`);
}

console.log('\nIon guide: the lines on the RF slider');
for (const m of M) {
  const L = rfLimit(m), below = Math.floor((L - 1) * 2) / 2, above = Math.ceil(L * 2) / 2 + 1, E = Array.from({ length: 9 }, (_, i) => 5 * (i + 2));
  const all = (rf, test) => E.every((eV) => test(fly(m, FROM, { tune: 0, rf, eV }).fate));
  check(stable(m, 0, L - .3) && !stable(m, 0, L + .3) && all(below, (f) => f === 'through') && all(above, (f) => /tive/.test(f)), `m/z ${m}, line at ${L.toFixed(1)} V: through at ${below} V and hits a rod at ${above} V, at every ion energy`);
}
console.log('\nBeam reaching the detector (%) at 97% tune');
for (const eV of [10, 20, 30, 50]) console.log(`${String(eV).padStart(4)} eV  ` + [95, 98, 99, 100, 101, 102, 104, 105].map((m) => `${m}: ${beam(m, { eV }).toFixed(0).padStart(3)}`).join('  '));
console.log(bad ? `\n${bad} check(s) failed` : '\nAll checks passed'); process.exitCode = bad ? 1 : 0;
