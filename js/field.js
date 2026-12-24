// The potential energy surface across the rods, drawn as a live 3D plot with the ions on it.
// Left to right is z, bottom to top is y (front to back in the plot), and x is the direction of flight.
// The surface is a saddle: hills toward one pair of rods, valleys toward the other, swapping every half RF cycle.
import { DIM } from './dimensions.js';
import { rodVolts, volts } from './physics.js';
import { darkColor, brightColor } from './color.js';

const RINGS = 9, SECTORS = 48, YAW = 0.42, TILT = 0.6, cy = Math.cos(YAW), sy = Math.sin(YAW);
const IONS = ['#8cc0ff', '#8cf59a', '#ff9a5e'];
const FONT = '14px system-ui, -apple-system, "Segoe UI", sans-serif', text = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(0)} V`;

function fit(canvas, g) {
  const W = canvas.clientWidth, H = canvas.clientHeight, r = Math.min(devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(W * r) || canvas.height !== Math.round(H * r)) { canvas.width = Math.round(W * r); canvas.height = Math.round(H * r); }
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H); return { W, H };
}

/** canvas: where to draw. Returns draw({ tune, rf }, t, ions), with t in us after the ions start and ions as [{ x, y, hit }] in mm. */
const USUAL = (({ U, V }) => U + V)(volts(97));      // the highest voltage at the usual settings, drawn at the usual height
export function makeField(canvas) {
  const g = canvas.getContext('2d');
  return function draw({ tune, rf }, t, ions) {
    const { W, H } = fit(canvas, g); if (!W) return;
    const { U, V } = volts(tune, rf), now = rodVolts(tune, t, rf), a = now / USUAL, S = W * 0.33, up = 44;       // up: pixels per unit of h
    // x, y in units of r0; h is 1 at the usual highest voltage, so more RF makes higher hills
    const depth = (x, y) => y * cy - x * sy;
    const put = (x, y, h) => [W / 2 + S * (x * cy + y * sy), H * 0.5 - S * depth(x, y) * TILT - h * up];
    const energy = (x, y) => a * (x * x - y * y);
    const quads = [];
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SECTORS; j++) {
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([p, q]) => { const R = p / RINGS, th = q / SECTORS * 2 * Math.PI; return [R * Math.cos(th), R * Math.sin(th)]; });
      const mx = (c[0][0] + c[2][0]) / 2, my = (c[0][1] + c[2][1]) / 2;
      quads.push({ d: depth(mx, my), h: energy(mx, my), p: c.map(([x, y]) => put(x, y, energy(x, y))), spoke: j % 4 === 0 });
    }
    quads.sort((m, n) => n.d - m.d);
    g.lineJoin = 'round';
    for (const { h, p, spoke } of quads) {
      g.beginPath(); p.forEach((c, i) => g[i ? 'lineTo' : 'moveTo'](...c)); g.closePath();
      g.fillStyle = g.strokeStyle = darkColor(h * USUAL, U, V); g.lineWidth = 0.8; g.fill(); g.stroke();
      g.beginPath(); g.moveTo(...p[1]); g.lineTo(...p[2]); if (spoke) { g.moveTo(...p[0]); g.lineTo(...p[1]); }
      g.strokeStyle = 'rgba(255,255,255,.2)'; g.lineWidth = 1; g.stroke();
    }
    ions.forEach((ion, i) => {
      if (!ion) return;
      const x = ion.x / DIM.r0, y = ion.y / DIM.r0, [X, Y] = put(x, y, energy(x, y));
      g.beginPath(); g.arc(X, Y - 5, 6, 0, 7); g.lineWidth = 2;
      if (ion.hit) { g.strokeStyle = IONS[i]; g.stroke(); } else { g.fillStyle = IONS[i]; g.strokeStyle = '#101010'; g.stroke(); g.fill(); }
    });
    g.font = FONT; g.fillStyle = '#f2f1ee';
    const label = (name, v, X, Y, align) => { g.textAlign = align; g.fillText(name, X, Y); g.fillText(text(v), X, Y + 17); };
    label('Left', now, 0, H * 0.33, 'left'); label('Right', now, W, H * 0.84, 'right');
    label('Top', -now, W, H * 0.09, 'right'); label('Bottom', -now, 0, H * 0.9, 'left');
  };
}

/** The color scale: how far each pair of rods swings, with a marker at its voltage now.
 * top: the voltage at the ends of the scale. It stays fixed, so the bars get longer as the RF goes up. Returns draw({ tune, rf }, t). */
export function makeScale(canvas, top) {
  const g = canvas.getContext('2d');
  return function draw({ tune, rf }, t) {
    const { W } = fit(canvas, g); if (!W) return;
    const { U, V } = volts(tune, rf), now = rodVolts(tune, t, rf), high = U + V, most = Math.max(top, high), at = (v) => 6 + (W - 12) * (v + most) / (2 * most), share = Math.round(100 * (1 - Math.acos(U / V) / Math.PI));
    g.font = FONT; g.textAlign = 'left';
    [['Left, right', 1, share], ['Top, bottom', -1, 100 - share]].forEach(([name, sign, positive], row) => {
      const y = 21 + row * 44, from = sign > 0 ? U - V : -high, to = sign > 0 ? high : V - U, fill = g.createLinearGradient(at(from), 0, at(to), 0);
      for (let i = 0; i <= 40; i++) fill.addColorStop(i / 40, brightColor(from + (to - from) * i / 40, U, V));
      g.fillStyle = '#f2f1ee'; g.fillText(`${name}: positive ${positive}% of the time`, 0, y - 8);
      g.fillStyle = '#3a3937'; g.fillRect(at(-most), y, at(most) - at(-most), 10);
      g.fillStyle = fill; g.fillRect(at(from), y, at(to) - at(from), 10);
      g.fillStyle = '#101010'; g.fillRect(at(0) - 1, y - 2, 2, 14);
      g.beginPath(); g.arc(at(sign * now), y + 5, 6, 0, 7); g.fillStyle = '#fff'; g.strokeStyle = '#101010'; g.lineWidth = 2; g.stroke(); g.fill();
    });
    g.fillStyle = '#c9c7c1'; g.fillText('Pulls ions in', 0, 94); g.textAlign = 'center'; g.fillText('0', at(0), 94); g.textAlign = 'right'; g.fillText('Pushes ions away', W, 94);
  };
}
