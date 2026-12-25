// Ion flights through the quadrupole, using fields solved for its real shape (rod-fields.js).
// Lengths in mm and times in microseconds. x points to the right-hand rod, y to the top rod, and s is the distance past the front of the rods.
//
// An ion starts at 2 eV in front of the skimmer cone. The voltage on the axis pulls it in and speeds it up, while the
// quadrupole field builds up over about 10 mm. Past the rods, the exit plate and the detector pull it on.
// Left out: gas and space charge.
import { DIM } from './dimensions.js';
import { STEP, ENTRANCE, EXIT, RODS, MIDDLE } from './rod-fields.js';
const ACC = 1.602176634e-19 / 1.66053907e-27 * 1e-6;            // mm/us^2 for 1 V/mm and m/z 1
export const RF_HZ = 1.1e6, TUNED = 100;                         // the RF voltage is set for this m/z
export const START_EV = 2, EXIT_V = -100, DETECTOR_V = -1500;
const OM = 2 * Math.PI * RF_HZ * 1e-6, UV = 0.1678399;           // U/V at the tip of the stability diagram

/** The RF amplitude (volts, zero to peak, on each rod) that passes m/z 100. */
export const RF_SET = (DIM.r0 / 10) ** 2 * RF_HZ ** 2 * 7.222e-12 * TUNED;
/** With no DC, the RF amplitude above which m/z m goes unstable (q = 0.908). Round rods make the field a little stronger than ideal. */
export const rfLimit = (m) => 0.908 * m * (DIM.r0 * OM) ** 2 / (4 * ACC * MIDDLE[0]);
/**
 * DC voltage U and RF amplitude V on the rods. Percent tune: the DC-to-RF ratio as a percentage of its value at the tip.
 * At 0% there is no DC, and the quadrupole is an ion guide: it passes every mass with q below 0.908.
 */
export const volts = (tune, rf = RF_SET) => ({ V: rf, U: tune / 100 * UV * rf });
/** RF phase when the ions start. */
export const PHASE = 2.46;
/** Voltage on the left and right rods, t us after the ions start, measured from the axis voltage. The top and bottom rods have the opposite. */
export const rodVolts = (tune, t, rf, phase = PHASE) => { const { U, V } = volts(tune, rf); return U + V * Math.sin(OM * t + phase); };
/** Voltage of the axis between the rods, for an ion energy of eV there. */
export const axisVolts = (eV) => START_EV - eV;
/** Potential energy in eV of a +1 ion at (x, y) between the rods, at time t. The same for every mass. */
export function energy(x, y, tune, t, rf) {
  const r = Math.hypot(x, y) / DIM.r0, a = Math.atan2(y, x); let sum = 0;
  RODS.forEach(([h, e], i) => { sum += MIDDLE[i] * r ** (h + e) * Math.cos(h * a); });
  return rodVolts(tune, t, rf) * sum;
}
/** Speed in mm/us of an ion of mass m (singly charged) and energy eV. */
export const speed = (m, eV) => Math.sqrt(2 * eV * ACC / m);

// ── The fields at the two ends: how much of each shape there is at every slice, and how fast that changes along the flight ──
const slope = (f) => f.map((_, i) => (f[Math.min(i + 1, f.length - 1)] - f[Math.max(i - 1, 0)]) / ((Math.min(i + 1, f.length - 1) - Math.max(i - 1, 0)) * STEP));
const both = (rows) => rows.flatMap((f) => [Float64Array.from(f), Float64Array.from(slope(f))]);       // each shape's amounts, then its slopes
const FRONT_RODS = both(ENTRANCE.rods), BACK_RODS = both(EXIT.rods), LAST_IN = ENTRANCE.rods[0].length - 1, LAST_OUT = EXIT.rods[0].length - 1;
const steady = new Map();
/** The fields that don't change in time, for one axis voltage: at the front and at the back. */
function steadyFields(axis) {
  if (!steady.has(axis)) steady.set(axis, [both(ENTRANCE.axis.map((f) => f.map((v) => v * axis))),
    both(EXIT.axis.map((f, k) => f.map((v, i) => v * axis + EXIT.plate[k][i] * EXIT_V + EXIT.detector[k][i] * DETECTOR_V)))]);
  return steady.get(axis);
}

/**
 * Fly one ion. start: { x, y, vx, vy, vs, t, phase }: position and speed in front of the entrance plate, when it starts (us) and the RF phase at t = 0.
 * Calls each(t, x, y, s) after every step if given. Returns where and how it ended.
 */
function flight(m, start, { tune = 97, rf = RF_SET, eV = 10 }, steps, each) {
  const { U, V } = volts(tune, rf), [frontEven, backEven] = steadyFields(axisVolts(eV)), k = ACC / m, h = 2 * Math.PI / OM / steps, r0 = DIM.r0, [M0, M1, M2, M3, M4] = MIDDLE;
  let { x, y, vx, vy, vs, t = 0, phase = PHASE } = start, s = DIM.birth, ax, ay, as;
  const force = (t, x, y, s) => {
    // Powers of (x + iy) / r0, as p and q, and the square of the distance from the axis, d
    const p = x / r0, q = y / r0, d = p * p + q * q, p2 = p * p - q * q, q2 = 2 * p * q, p4 = p2 * p2 - q2 * q2, q4 = 2 * p2 * q2, p5 = p4 * p - q4 * q, q5 = p4 * q + q4 * p;
    const p8 = p4 * p4 - q4 * q4, q8 = 2 * p4 * q4, p9 = p8 * p - q8 * q, q9 = p8 * q + q8 * p, rod = U + V * Math.sin(OM * t + phase), c = -k / r0;
    const front = (s - ENTRANCE.from) / STEP, back = (s - EXIT.from) / STEP;
    if (front >= LAST_IN && back <= 0) {                         // between the rods, away from their ends
      const g = 2 * (M0 + M1 * d + M2 * d * d), e = 2 * (M1 + 2 * M2 * d) * p2, w = c * rod;
      ax = w * (g * p + e * p + 6 * M3 * p5 + 10 * M4 * p9); ay = w * (e * q - g * q - 6 * M3 * q5 - 10 * M4 * q9); as = 0; return;
    }
    const near = front < LAST_IN, R = near ? FRONT_RODS : BACK_RODS, E = near ? frontEven : backEven, last = near ? LAST_IN : LAST_OUT;
    const at = Math.min(Math.max(near ? front : back, 0), last - .001), i = at | 0, u = at - i, get = (f) => f[i] + (f[i + 1] - f[i]) * u;
    const a0 = get(R[0]), a1 = get(R[2]), a2 = get(R[4]), a3 = get(R[6]), a4 = get(R[8]), g = 2 * (a0 + a1 * d + a2 * d * d), e = 2 * (a1 + 2 * a2 * d) * p2;
    const e1 = get(E[2]), e2 = get(E[4]), e3 = get(E[6]), e4 = get(E[8]), e5 = get(E[10]), e6 = get(E[12]), o = 2 * (e1 + 2 * e2 * d + 3 * e3 * d * d + e5 * p4), f = 4 * (e4 + e5 * d);
    const p3 = p2 * p - q2 * q, q3 = p2 * q + q2 * p, p7 = p4 * p3 - q4 * q3, q7 = p4 * q3 + q4 * p3, p6 = p3 * p3 - q3 * q3, p10 = p5 * p5 - q5 * q5;
    ax = c * (rod * (g * p + e * p + 6 * a3 * p5 + 10 * a4 * p9) + o * p + f * p3 + 8 * e6 * p7);
    ay = c * (rod * (e * q - g * q - 6 * a3 * q5 - 10 * a4 * q9) + o * q - f * q3 - 8 * e6 * q7);
    as = -k * (rod * ((get(R[1]) + get(R[3]) * d + get(R[5]) * d * d) * p2 + get(R[7]) * p6 + get(R[9]) * p10)
      + get(E[1]) + get(E[3]) * d + get(E[5]) * d * d + get(E[7]) * d * d * d + (get(E[9]) + get(E[11]) * d) * p4 + get(E[13]) * p8);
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
export function fly(m, from, options = {}, steps = 120) {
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
export const crowd = Array.from({ length: CROWD }, (_, i) => {
  const c = 1 - rnd() * (1 - CONE), d = Math.sqrt(1 - c * c), a = 2 * Math.PI * rnd();
  return { x: rnd() * .1 - .05, y: rnd() * .1 - .05, eV: 1.8 + .4 * rnd(), dx: d * Math.cos(a), dy: d * Math.sin(a), phase: 2 * Math.PI * (i + rnd()) / CROWD };
});
export function beam(m, options = {}) { let ok = 0; for (const c of crowd) if (flight(m, launch(m, c), options, 24).fate === 'through') ok++; return 100 * ok / CROWD; }

/** Theory, for checking the flights: is this mass stable in both directions between ideal rods of the same strength? (One-cycle transfer matrix, |trace| < 2.) */
export function stable(m, tune, rf) {
  const { U, V } = volts(tune, rf), k = 2 * ACC * MIDDLE[0] / (m * DIM.r0 ** 2), n = 400, h = 2 * Math.PI / OM / n, f = (t) => k * (U + V * Math.sin(OM * t));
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
