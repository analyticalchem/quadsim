import * as THREE from 'three';
import { DIM as D } from './dimensions.js';
import { VERT, FRAG, ION_VERT, ION_FRAG } from './shaders.js';
import { buildModel } from './model.js';
import { makePost } from './post.js';
import { fly, beam, speed, volts, axisVolts, RF_SET, rfLimit, START_EV } from './physics.js';
import { makeField, makeScale } from './field.js';
import { makeResolution } from './resolution.js';
import { makeCutaway, FIRST } from './cutaway.js';

const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search), pos = $('pos'), play = $('play');
const START = -30, TRAIL = 12, SLOW = 1.674, V3 = (r, g, b) => new THREE.Vector3(r, g, b);
const STEEL = V3(.68, .66, .63);                                // the rods
const TINT = { rods: null, steel: V3(.66, .65, .63), nickel: V3(.70, .655, .59), plate: V3(.34, .345, .36) };

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(72, 1, 0.03, 1200), post = makePost(renderer);

// ── Lighting image and metal texture ──
async function studioTexture() {
  const b = new Uint8Array(await (await fetch('assets/studio-512.rgbe')).arrayBuffer()), W = 512, H = 256, half = new Uint16Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { const s = Math.pow(2, b[i * 4 + 3] - 128) / 255; for (let c = 0; c < 3; c++) half[i * 4 + c] = THREE.DataUtils.toHalfFloat(Math.min(b[i * 4 + c] * s, 60)); half[i * 4 + 3] = 15360; }
  const t = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
const marks = new THREE.TextureLoader().load('assets/handling-marks.jpg');
marks.wrapS = marks.wrapT = THREE.RepeatWrapping; marks.anisotropy = 8;

// ── Materials: one set of shared uniforms ──
const shared = {
  uCam: { value: V3() }, uF0: { value: STEEL }, uRough: { value: 0.075 },
  uKey: { value: V3(6.4, 6.9, 7.6) }, uFill: { value: V3(2.5, 2.9, 3.6) }, uLow: { value: V3(1.25, .80, .48) },
  uWarm: { value: V3(3.0, 1.25, .42) }, uCool: { value: V3(.55, .95, 1.35) },
  uStudio: { value: null }, uMarks: { value: marks },
  uIon: { value: [0, 1, 2].map(() => new THREE.Vector4(0, 0, -999, 0)) }, uIonC: { value: [V3(.25, .60, 1.6), V3(.40, 1.5, .55), V3(1.7, .42, .14)] }
};
const defines = { SAMPLES: +(q.get('samples') || 8), BOUNCES: 3 };
const mk = (frag, own = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG[frag], defines: { ...defines }, uniforms: { ...shared, ...own }, side: THREE.DoubleSide });
const mats = {
  rod: mk('rod'), housing: mk('housing'), beyond: mk('beyond'), dark: mk('dark'),
  turned: (zone, rough, cx, cy, tint = 'rods') => mk('turned', { uC: { value: new THREE.Vector2(cx, cy) }, uR: { value: rough }, uZone: { value: zone }, uTint: TINT[tint] ? { value: TINT[tint] } : shared.uF0 })
};
scene.add(buildModel(mats));
const cutaway = makeCutaway(shared.uIonC.value, $('names'));

// ── Ions ──
// Every ion starts from the same point, in the same direction, at the same moment and with the same energy, so mass is the only
// difference between them. The start is inside the whole beam in physics.js. gap only draws them apart along
// the flight, so they can be told apart; each one's sideways position is still the true one for that moment, so the three can be
// compared with each other and with the energy surface.
const FROM = { x: .006, y: -.027, dx: .06, dy: -.012 };
const IONS = [{ m: 95, gap: 2.5, show: true }, { m: 100, gap: 0, show: true }, { m: 105, gap: -2, show: true }];
const NORMAL = { dc: true, tune: 97, rf: RF_SET, eV: 10 }, beamIn = { ...NORMAL };
/** What the physics needs. With the DC off, the tune is 0%. */
const options = () => ({ tune: beamIn.dc ? beamIn.tune : 0, rf: beamIn.rf, eV: beamIn.eV });
function fateText({ fate, end, tEnd, at }) {
  if (fate === 'through') return 'reaches the detector';
  if (fate === 'plate' || fate === 'front') return `hits the ${fate === 'plate' ? 'exit' : 'entrance'} plate`;
  const [x, y] = at(tEnd), side = fate === 'positive' ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'bottom' : 'top');
  return `hits ${beamIn.dc ? 'a ' + fate : 'the ' + side} rod at ${Math.round(end)}\u00a0mm`;           // without DC, no rod is the positive one
}
// ── Time ──
// The flight runs on time (us since the ions started), because the ions speed up on the way in. The camera follows an ion of m/z 100 on the axis.
const state = { t: 0, playing: false, speed: 1, outside: false };       // outside: showing the cutaway
let clock = null;
/** Set up the clock for the beam's energy, staying at distance s (or going to the start). */
function setClock(s) {
  const lead = fly(100, { x: 0, y: 0 }, options()), at = (t) => lead.at(t)[2];
  const when = (s) => { if (s <= D.birth) return (s - D.birth) / speed(100, START_EV); let a = 0, b = lead.tEnd; for (let i = 0; i < 40; i++) { const c = (a + b) / 2; if (at(c) < s) a = c; else b = c; } return b; };
  // The end: a microsecond after the last ion lands, so its arrival can be seen
  clock = { at, when, start: when(state.outside ? FIRST : START), end: Math.max(lead.tEnd, ...IONS.map((ion) => ion.path.tEnd)) + 1 };
  if (state.outside) cutaway.setPaths(IONS.map((ion) => ion.path), clock.start);
  pos.min = clock.start; pos.max = clock.end; pos.step = .01; state.t = s === null ? clock.start : Math.max(clock.start, when(Math.min(s, D.detector)));
}
let beamTimer = 0;
/** Move a slider's handle and the filled part of its track. */
const setRange = (el, v) => { el.value = v; el.style.setProperty('--f', (el.value - el.min) / (el.max - el.min)); };
// A line on the RF slider for each ion, where it goes unstable without DC. The CSS puts it exactly where the handle's center would be.
const rf = $('rf'), dots = document.querySelectorAll('#results i');
IONS.forEach(({ m }, i) => {
  const line = document.createElement('i'); line.textContent = m;
  line.style.setProperty('--at', (rfLimit(m) - rf.min) / (rf.max - rf.min)); line.style.setProperty('--c', dots[i].style.getPropertyValue('--c'));
  $('lines').append(line);
});
$('limitText').textContent = IONS.map(({ m }) => `m/z ${m}: ${rfLimit(m).toFixed(1)} volts.`).join(' ');
/** Change the mode, tune, RF or energy: recompute the three paths at once, and the whole-beam figures once the slider rests. */
function setBeam(change) {
  const s = clock ? clock.at(state.t) : null; Object.assign(beamIn, change); const o = options();
  document.querySelector(`[name=mode][value=${beamIn.dc ? 'filter' : 'guide'}]`).checked = true;
  setRange($('tune'), beamIn.tune); $('tune').disabled = !beamIn.dc; $('tuneOut').textContent = beamIn.dc ? beamIn.tune.toFixed(1) + '%' : 'DC off';
  setRange($('rf'), o.rf); $('limits').hidden = beamIn.dc; $('rfOut').textContent = `${o.rf.toFixed(1)} V`;
  setRange($('ev'), o.eV); $('evOut').textContent = `${o.eV} eV`; $('axis').textContent = `${String(axisVolts(o.eV)).replace('-', '−')} V`;
  IONS.forEach((ion, i) => { ion.path = fly(ion.m, FROM, o); $('fate' + i).textContent = fateText(ion.path); $('pct' + i).textContent = '…'; });
  setClock(s); cutaway.nameRods(beamIn.dc);
  clearTimeout(beamTimer);
  const next = (i) => { beamTimer = setTimeout(() => { $('pct' + i).textContent = Math.round(beam(IONS[i].m, options())) + '%'; if (i < 2) next(i + 1); }, i ? 20 : 220); };
  next(0); dirty = true;
}
const EXAMPLES = { sharp: {}, loose: { tune: 92 }, few: { eV: 30 }, guide: { dc: false }, high: { dc: false, rf: 175 } };
IONS.forEach((ion, i) => {
  ion.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: ION_VERT, fragmentShader: ION_FRAG, uniforms: { uColor: { value: shared.uIonC.value[i] }, uPower: { value: 1 }, uSize: { value: 0.42 * 6 } }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false }));
  ion.mesh.frustumCulled = false; scene.add(ion.mesh);
});
function placeIons() {
  IONS.forEach((ion, i) => {
    let p = 1; const after = (state.t - ion.path.tEnd) * 4.4;                     // flare and fade where it hit
    if (after > 0) { p = Math.max(0, 1 - after / 9); p = p * p * (1 + 2.2 * Math.exp(-after * 1.6)); }
    if (!ion.show) p = 0;
    let [x, y, at] = ion.path.at(state.t); at += ion.gap * Math.min(1, Math.max(0, (D.detector - at) / 6));
    ion.mesh.position.set(x, y, -at); ion.mesh.visible = p > 0.002; ion.mesh.material.uniforms.uPower.value = p;
    shared.uIon.value[i].set(x, y, at, p * THREE.MathUtils.smoothstep(at, D.plateBack - .5, D.plateBack + 3));
  });
}

// ── Camera: on a fixed line behind the three ions ──
const look = new THREE.Vector3();
function placeCamera() {
  // A little above and left of the axis, so the three sit apart; on the axis while passing through the cone and the entrance plate's hole.
  // It never follows the ions sideways: all the motion on screen is theirs.
  const c = Math.min(clock.at(state.t), D.exit + 3) - TRAIL, k = THREE.MathUtils.smoothstep(c, D.plateBack + .5, 12);
  camera.position.set(-1.1 * k, 1.9 * k, -c); look.set(-.45 * k, .45 * k, -(c + 30));
  // Come in from the upper left, and line up with the cone's hole just before it.
  const off = 1 - THREE.MathUtils.smootherstep(c, START - TRAIL, D.tip - 3), ox = -24 * off, oy = 15 * off;
  if (off > 0) { camera.position.x += ox; camera.position.y += oy; look.set(ox * .12, oy * .12, -THREE.MathUtils.lerp(c + 30, D.tip, Math.min(1, off * 3))); }
  camera.lookAt(look);
  shared.uCam.value.set(camera.position.x, camera.position.y, -camera.position.z);
  const camS = -camera.position.z;
  post.uniforms.uExposure.value = THREE.MathUtils.lerp(.95, 1.12, THREE.MathUtils.smoothstep(camS, D.plate, 4));
  placeIons();
}
// Where the flight is. Screen readers get all of these from the slider; on screen, only the distance between the rods shows.
const where = (s) => s < D.tip ? 'Toward the skimmer cone' : s < D.plate ? 'Through the skimmer cone' : s < 0 ? 'Entering the rods' : s < D.rodL ? `Between the rods: ${Math.round(s)} of ${D.rodL} mm` : s < D.detector ? 'Leaving the rods' : 'At the detector';

// ── Size, with the resolution stepping down on slower devices ──
let scale = +(q.get('scale') || 1), dirty = true; const adapt = makeResolution(scale);
function resize() {
  const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio || 1, 2) * scale;
  renderer.setPixelRatio(1); renderer.setSize(Math.round(w * r), Math.round(h * r), false);
  post.resize(Math.round(w * r), Math.round(h * r)); camera.aspect = w / h; camera.fov = camera.aspect < 1 ? 88 : 72; camera.updateProjectionMatrix(); fitCutaway(); dirty = true;
}
/** Fit the cutaway into the space the panels leave free. */
function fitCutaway() {
  if (!state.outside) return;
  cutaway.fit(innerWidth, innerHeight, ['results', 'field', 'beam', 'bar'].map((id) => $(id).getBoundingClientRect())); dirty = true;
}
const panels = new ResizeObserver(fitCutaway); for (const id of ['results', 'field', 'beam', 'bar']) panels.observe($(id));

// ── The two views: the flight behind the ions, and the cutaway from outside ──
const LABEL = { flight: $('view').getAttribute('aria-label'), cutaway: 'A cutaway of the quadrupole from outside: the skimmer cone on the entrance plate, the four rods and the detector, with the path of each ion drawn. Where each ion ends is in the table.' };
let fieldWasOpen = false;
function setView(outside) {
  if (outside === state.outside) return;
  const t = state.t; state.outside = outside;
  // On all but the widest windows the energy plot would leave the cutaway little room, so it closes, and comes back with the flight
  if (outside) { fieldWasOpen = $('field').open; if (innerWidth < 1500) $('field').open = false; } else if (fieldWasOpen) $('field').open = true;
  $('swap').textContent = outside ? 'Flight view' : 'Cutaway view'; $('view').setAttribute('aria-label', outside ? LABEL.cutaway : LABEL.flight); $('names').hidden = !outside;
  setClock(0); state.t = Math.min(Math.max(t, clock.start), clock.end); fitCutaway(); dirty = true;
}
$('swap').onclick = () => setView(!state.outside);

// ── Clear view: hides everything but the controls along the bottom, and gives the picture the whole window ──
let clear = false;
function setClear(on) { clear = on; document.body.classList.toggle('clear', on); $('panels').textContent = on ? 'Show panels' : 'Hide panels'; fitCutaway(); dirty = true; }
$('panels').onclick = () => setClear(!clear);
let last = 0, acc = 0, frames = 0;
addEventListener('resize', resize);

// ── Controls ──
const setPlaying = (on) => { if (on && state.t >= clock.end) state.t = clock.start; state.playing = on; play.textContent = on ? 'Pause' : 'Fly'; dirty = true; };
play.onclick = () => setPlaying(!state.playing);
pos.oninput = () => { state.t = +pos.value; dirty = true; };
$('speed').onchange = (e) => { state.speed = +e.target.value; };
$('tune').oninput = (e) => setBeam({ tune: +e.target.value });
$('rf').oninput = (e) => { const v = +e.target.value; setBeam({ rf: Math.abs(v - RF_SET) < .25 ? RF_SET : v }); };       // the slider's steps miss the exact starting voltage
document.querySelectorAll('[name=mode]').forEach((r) => { r.onchange = () => setBeam({ dc: r.value === 'filter' }); });
document.querySelectorAll('.show').forEach((box, i) => { box.checked = true; box.onchange = () => { IONS[i].show = box.checked; cutaway.setShown(IONS.map((ion) => ion.show)); dirty = true; }; });      // each m/z can be turned off
$('ev').oninput = (e) => setBeam({ eV: +e.target.value });
$('example').onchange = (e) => {
  if (!e.target.value) return;
  setBeam({ ...NORMAL, ...EXAMPLES[e.target.value] }); state.t = clock.start; setPlaying(true);
};
document.querySelectorAll('#beam input').forEach((c) => c.addEventListener('input', () => { $('example').value = ''; }));
addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.target.closest?.('button, select, summary, input:not([type=range])')) { e.preventDefault(); setPlaying(!state.playing); } });

// ── Energy surface: every ion at the same moment ──
const drawField = makeField($('surface')), highest = volts(+$('tune').max, +$('rf').max), drawScale = makeScale($('scale'), highest.U + highest.V);
function updateField() {
  if (clear || !$('field').open) return;
  const { t } = state;
  drawScale(options(), t);
  drawField(options(), t, IONS.map(({ path, show }) => { if (!show) return null; const [x, y, s] = path.at(t); return s < 0 || (path.fate === 'through' && s > D.rodL) ? null : { x, y, hit: t >= path.tEnd }; }));
}
$('field').ontoggle = () => { dirty = true; };
if (matchMedia('(max-width: 700px)').matches) for (const id of ['beam', 'field']) { $(id).open = false; $(id).name = 'panels'; }      // phones: closed at first, then one at a time

function draw(now = 0) {
  if (state.outside) { cutaway.place(IONS.map((ion) => ion.path), state.t); post.uniforms.uExposure.value = 1; } else placeCamera();
  updateField(); setRange(pos, state.t); const w = where(clock.at(state.t)), shown = w.startsWith('Between') ? w : ''; if ($('where').textContent !== shown) $('where').textContent = shown;
  pos.setAttribute('aria-valuetext', w); post.uniforms.uTime.value = now * .001; if (state.outside) post.render(cutaway.scene, cutaway.camera, true); else post.render(scene, camera);
}
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - last) / 1000, .1); last = now;
  if (state.playing) {
    state.t += SLOW * state.speed * dt;       // same slow motion at every energy, so faster ions look faster
    if (state.t >= clock.end) { state.t = clock.end; setPlaying(false); }
    acc += dt; frames++;
    if (acc > 1) { const fps = frames / acc; $('fps').textContent = `${Math.round(fps)} fps, ${renderer.domElement.width} × ${renderer.domElement.height}`; acc = frames = 0; if (!q.has('scale')) { const next = adapt(fps); if (next !== scale) { scale = next; resize(); } } }
  } else { acc = frames = 0; }
  if (state.playing || dirty) { dirty = false; draw(now); }
}
studioTexture().then((t) => {
  shared.uStudio.value = t; cutaway.light(t);
  const from = (name, id, usual) => { if (!+q.get(name)) return usual; $(id).value = q.get(name); return +$(id).value; };        // the slider keeps it to its own range and steps
  setBeam({ dc: q.get('dc') !== '0', tune: from('tune', 'tune', NORMAL.tune), rf: from('rf', 'rf', RF_SET), eV: from('ev', 'ev', NORMAL.eV) });
  if (q.has('view') ? q.get('view') === 'cutaway' : matchMedia('(prefers-reduced-motion: reduce)').matches) { setView(true); state.t = clock.end; }       // still, with the whole paths
  if (q.has('s')) state.t = clock.when(+q.get('s')); resize(); setClear(q.get('panels') === '0'); $('loading').remove(); requestAnimationFrame(tick);
}).catch((e) => { $('loading').textContent = 'The 3D view could not start: ' + e.message; });
marks.onUpdate = () => { dirty = true; }; THREE.DefaultLoadingManager.onLoad = () => { dirty = true; };
window.look = { state, setClear, cutaway, setView, shared, post, scene, camera, renderer, IONS, draw, setBeam, beamIn, setS(s) { state.t = clock.when(s); draw(); } };
