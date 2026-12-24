// Ion flights through the quadrupole, using fields solved for its real shape (rod-fields.js).
// Lengths in mm and times in microseconds. x points to the right-hand rod, y to the top rod, and s is the distance past the front of the rods.
//
// An ion starts at 2 eV in front of the entrance plate. The voltage on the axis pulls it in and speeds it up, while the
// quadrupole field builds up over about 8 mm. Past the rods, the exit plate and the detector pull it on.
// Left out: gas, space charge, and the small push along the flight that the RF gives an off-axis ion at the ends of the rods.
import { DIM } from './dimensions.js';
import { STEP, ENTRANCE, EXIT, RODS } from './rod-fields.js';
const ACC = 1.602176634e-19 / 1.66053907e-27 * 1e-6;            // mm/us^2 for 1 V/mm and m/z 1
export const RF_HZ = 1.1e6, TUNED = 100;                         // the RF voltage is set for this m/z
export const START_EV = 2, EXIT_V = -100, DETECTOR_V = -1500;
const OM = 2 * Math.PI * RF_HZ * 1e-6, UV = 0.1678399;           // U/V at the tip of the stability diagram

/** The RF amplitude (volts, zero to peak, on each rod) that passes m/z 100. */
export const RF_SET = (DIM.r0 / 10) ** 2 * RF_HZ ** 2 * 7.222e-12 * TUNED;
/** With no DC, the RF amplitude above which m/z m goes unstable (q = 0.908). Round rods make the field a little stronger than ideal. */
export const rfLimit = (m) => 0.908 * m * (DIM.r0 * OM) ** 2 / (4 * ACC * RODS[2]);
/**
 * DC voltage U and RF amplitude V on the rods. Percent tune: the DC-to-RF ratio as a percentage of its value at the tip.
 * At 0% there is no DC, and the quadrupole is an ion guide: it passes every mass with q below 0.908.
 */
export const volts = (tune, rf = RF_SET) => ({ V: rf, U: tune / 100 * UV * rf });
/** RF phase when the ions start. */
export const PHASE = 1.53;
/** Voltage on the left and right rods, t us after the ions start, measured from the axis voltage. The top and bottom rods have the opposite. */
export const rodVolts = (tune, t, rf, phase = PHASE) => { const { U, V } = volts(tune, rf); return U + V * Math.sin(OM * t + phase); };
/** Voltage of the axis between the rods, for an ion energy of eV there. */
export const axisVolts = (eV) => START_EV - eV;
/** Potential energy in eV of a +1 ion at (x, y) between the rods, at time t. The same for every mass. */
export function energy(x, y, tune, t, rf) {
  const r = Math.hypot(x, y) / DIM.r0, a = Math.atan2(y, x); let sum = 0;
  for (const n in RODS) sum += RODS[n] * r ** n * Math.cos(n * a);
  return rodVolts(tune, t, rf) * sum;
}
/** Speed in mm/us of an ion of mass m (singly charged) and energy eV. */
export const speed = (m, eV) => Math.sqrt(2 * eV * ACC / m);

// ── Tables along the axis, one row every STEP mm from the ions' start to the detector ──
const N = Math.round((DIM.boxEnd - DIM.birth) / STEP) + 1, inRow = ENTRANCE.common.length, outRow = Math.round((EXIT.from - DIM.birth) / STEP);
const STRENGTH = Float64Array.from({ length: N }, (_, i) => i < inRow ? ENTRANCE.strength[i] : i >= outRow ? EXIT.strength[i - outRow] : RODS[2]).map((v) => v / RODS[2]);
const slopes = (f, from, len) => {                               // first and second derivatives; zero outside the end's own array
  const d1 = new Float64Array(N), d2 = new Float64Array(N);
  for (let i = 1; i < len - 1; i++) { d1[from + i] = (f[i + 1] - f[i - 1]) / (2 * STEP); d2[from + i] = (f[i + 1] - 2 * f[i] + f[i - 1]) / STEP ** 2; }
  d1[from + len - 1] = from ? (f[len - 1] - f[len - 2]) / STEP : 0; d1[from] = from ? 0 : (f[1] - f[0]) / STEP; return [d1, d2];
};
const PULL = [slopes(ENTRANCE.common, 0, inRow), slopes(EXIT.common, outRow, EXIT.common.length), slopes(EXIT.plate, outRow, EXIT.plate.length), slopes(EXIT.detector, outRow, EXIT.detector.length)];
const axisField = new Map();
/** Slope and curvature of the voltage along the axis, for one axis voltage. */
function alongAxis(axis) {
  if (!axisField.has(axis)) {
    const w = [axis, axis, EXIT_V, DETECTOR_V], d1 = new Float64Array(N), d2 = new Float64Array(N);
    PULL.forEach(([a, b], k) => { for (let i = 0; i < N; i++) { d1[i] += w[k] * a[i]; d2[i] += w[k] * b[i]; } });
    axisField.set(axis, { d1, d2 });
  }
  return axisField.get(axis);
}

/**
 * Fly one ion. start: { x, y, vx, vy, vs, t, phase }: position and speed in front of the entrance plate, when it starts (us) and the RF phase at t = 0.
 * Calls each(t, x, y, s) after every step if given. Returns where and how it ended.
 */
function flight(m, start, { tune = 97, rf = RF_SET, eV = 10 }, steps, each) {
  const { U, V } = volts(tune, rf), { d1, d2 } = alongAxis(axisVolts(eV)), k = ACC / m, h = 2 * Math.PI / OM / steps, r0 = DIM.r0, A2 = 2 * RODS[2], A6 = 6 * RODS[6], A10 = 10 * RODS[10];
  let { x, y, vx, vy, vs, t = 0, phase = PHASE } = start, s = DIM.birth, ax, ay, as;
  const force = (t, x, y, s) => {
    const i = Math.min(Math.max((s - DIM.birth) / STEP, 0), N - 1.001), a = i | 0, g = i - a, mix = (f) => f[a] + (f[a + 1] - f[a]) * g;
    // The slope of the rods' field: the sum of n A[n] (r / r0)^(n - 1), worked out with complex powers of (x + iy) / r0
    const p = x / r0, q = y / r0, p2 = p * p - q * q, q2 = 2 * p * q, p4 = p2 * p2 - q2 * q2, q4 = 2 * p2 * q2, p5 = p4 * p - q4 * q, q5 = p4 * q + q4 * p;
    const p8 = p4 * p4 - q4 * q4, q8 = 2 * p4 * q4, p9 = p8 * p - q8 * q, q9 = p8 * q + q8 * p;
    const f = -k * mix(STRENGTH) * (U + V * Math.sin(OM * t + phase)) / r0, l = k * mix(d2) / 2;
    ax = f * (A2 * p + A6 * p5 + A10 * p9) + l * x; ay = -f * (A2 * q + A6 * q5 + A10 * q9) + l * y; as = -k * mix(d1);
  };
  const end = (fate) => ({ fate, t, x, y, s });
  for (let n = 0; n < 60 * steps * 4; n++) {
    force(t, x, y, s); const a1 = ax, b1 = ay, c1 = as;
    force(t + h / 2, x + h / 2 * vx, y + h / 2 * vy, s + h / 2 * vs); const a2 = ax, b2 = ay, c2 = as;
    force(t + h / 2, x + h / 2 * vx + h * h / 4 * a1, y + h / 2 * vy + h * h / 4 * b1, s + h / 2 * vs + h * h / 4 * c1); const a3 = ax, b3 = ay, c3 = as;
    force(t + h, x + h * vx + h * h / 2 * a2, y + h * vy + h * h / 2 * b2, s + h * vs + h * h / 2 * c2);
    const was = s;
    x += h * vx + h * h / 6 * (a1 + a2 + a3); y += h * vy + h * h / 6 * (b1 + b2 + b3); s += h * vs + h * h / 6 * (c1 + c2 + c3);
    vx += h / 6 * (a1 + 2 * a2 + 2 * a3 + ax); vy += h / 6 * (b1 + 2 * b2 + 2 * b3 + ay); vs += h / 6 * (c1 + 2 * c2 + 2 * c3 + as); t += h;
    if (each) each(t, x, y, s);
    const r = Math.hypot(x, y);
    if (s < DIM.birth) return end('front');
    if (r > DIM.holeR && s > DIM.plate && was < DIM.plateBack) return end('front');
    if (s > 0 && s < DIM.rodL && r > DIM.r0 * .98) { const hit = hitRod(x, y); if (hit) return end(hit); }
    if (s >= DIM.exit && was < DIM.exitBack && r > DIM.exitR) return end('plate');
    if (s >= DIM.detector) { s = DIM.detector; return end(r < DIM.detectorR ? 'through' : 'plate'); }
  }
  return end('plate');
}
const hitRod = (x, y) => Math.hypot(Math.abs(x) - DIM.rodD, y) < DIM.rodR ? 'positive' : Math.hypot(x, Math.abs(y) - DIM.rodD) < DIM.rodR ? 'negative' : null;

/** Starting state from a position (mm), a direction (fractions of the speed toward x and y) and an energy (eV). */
export function launch(m, { x, y, dx = 0, dy = 0, eV = START_EV, t = 0, phase = PHASE }) {
  const v = speed(m, eV); return { x, y, vx: v * dx, vy: v * dy, vs: v * Math.sqrt(1 - dx * dx - dy * dy), t, phase };
}
/**
 * Path of one ion. Returns its fate, when (tEnd) and where (end, mm past the front of the rods) it ended, and at(t): [x, y, s] at any time.
 * Before the start it flies straight; after the end it stays where it hit.
 */
export function fly(m, from, options = {}, steps = 60) {
  const o = launch(m, from), T = [o.t ?? 0], X = [o.x], Y = [o.y], S = [DIM.birth];
  const { fate, t, s } = flight(m, o, options, steps, (t, x, y, s) => { T.push(t); X.push(x); Y.push(y); S.push(s); });
  S[S.length - 1] = s;                                           // the last step runs past the detector's face; the ion stops on it
  const last = T.length - 1, h = last ? T[1] - T[0] : 1, swing = Math.max(...X.map((x, i) => Math.hypot(x, Y[i])));
  const at = (t) => {
    const i = (t - T[0]) / h; if (i <= 0) return [X[0] + o.vx * (t - T[0]), Y[0] + o.vy * (t - T[0]), S[0] + o.vs * (t - T[0])];
    if (i >= last) return [X[last], Y[last], S[last]];
    const a = Math.floor(i), g = i - a; return [X, Y, S].map((f) => f[a] + (f[a + 1] - f[a]) * g);
  };
  return { m, fate, tEnd: t, end: s, swing, at };
}

/** Percentage of a whole beam that reaches the detector. The beam: 0.05 mm around the axis, 1.8 to 2.2 eV, a 5 degree cone, every RF phase. */
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, CONE = Math.cos(5 * Math.PI / 180), CROWD = 400;
const crowd = Array.from({ length: CROWD }, (_, i) => {
  const c = 1 - rnd() * (1 - CONE), d = Math.sqrt(1 - c * c), a = 2 * Math.PI * rnd();
  return { x: rnd() * .1 - .05, y: rnd() * .1 - .05, eV: 1.8 + .4 * rnd(), dx: d * Math.cos(a), dy: d * Math.sin(a), phase: 2 * Math.PI * (i + rnd()) / CROWD };
});
export function beam(m, options = {}) { let ok = 0; for (const c of crowd) if (flight(m, launch(m, c), options, 24).fate === 'through') ok++; return 100 * ok / CROWD; }

/** Theory, for checking the flights: is this mass stable in both directions between ideal rods of the same strength? (One-cycle transfer matrix, |trace| < 2.) */
export function stable(m, tune, rf) {
  const { U, V } = volts(tune, rf), k = 2 * ACC * RODS[2] / (m * DIM.r0 ** 2), n = 400, h = 2 * Math.PI / OM / n, f = (t) => k * (U + V * Math.sin(OM * t));
  return [1, -1].every((g) => {
    let tr = 0;
    [[1, 0], [0, OM]].forEach(([u, w], j) => {
      for (let i = 0; i < n; i++) {
        const f0 = -g * f(i * h), f1 = -g * f((i + .5) * h), f2 = -g * f((i + 1) * h), a = f0 * u, b = f1 * (u + h / 2 * w), c = f1 * (u + h / 2 * w + h * h / 4 * a), d = f2 * (u + h * w + h * h / 2 * b);
        u += h * w + h * h / 6 * (a + b + c); w += h / 6 * (a + 2 * b + 2 * c + d);
      }
      tr += j ? w / OM : u;
    });
    return Math.abs(tr) < 2;
  });
}
