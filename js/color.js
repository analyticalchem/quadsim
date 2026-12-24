// The push and pull colors of the energy plot. w is the energy in eV of a +1 ion (at a rod, that is the rod's voltage);
// U is the DC and V the RF amplitude.
// The gradient has two parts, split at V - U, because that is as far as a rod pair ever goes against its own DC:
//   0 to V - U       gray to amber (push) or sky blue (pull), rising fast near zero so the sign is easy to see
//   V - U to V + U   on to red (push) or violet (pull)
// So red only ever shows by the positive rods, and violet only by the negative rods.
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
function ramp(w, U, V, [zero, amber, red, sky, violet]) {
  const size = Math.abs(w), split = V - U, near = w > 0 ? amber : sky, far = w > 0 ? red : violet;
  if (size <= split || U < 1e-6) return mix(zero, near, Math.min(1, size / split) ** 0.6);       // no DC: the first part only
  return mix(near, far, Math.min(1, (size - split) / (2 * U)) ** 0.7);
}
const rgb = (c) => `rgb(${c.map(Math.round)})`;

/** For the energy surface. Kept dark, because it can flip faster than 3 times a second. */
const DARK = [[60, 58, 62], [134, 80, 15], [163, 32, 15], [28, 95, 150], [96, 52, 192]];
export const darkColor = (w, U, V) => rgb(ramp(w, U, V, DARK));
/** For the color scale. */
const BRIGHT = [[150, 148, 146], [240, 160, 50], [226, 48, 30], [70, 160, 235], [122, 72, 240]];
export const brightColor = (w, U, V) => rgb(ramp(w, U, V, BRIGHT));
