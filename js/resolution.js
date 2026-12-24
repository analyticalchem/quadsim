// Lowers the drawing resolution on devices that can't keep up, once a second while flying.
// Some things cap the frame rate no matter what is drawn: an iPad in Low Power Mode, or a window behind another one.
// If two steps down don't help, the resolution goes back to where it was.
export function makeResolution(scale = 1, floor = 0.35) {
  let run = null, capped = false;
  /** Give it the measured frames per second; it returns the scale to draw at. */
  return (fps) => {
    if (fps >= 48) { run = null; capped = false; return scale; }
    if (capped || scale <= floor) return scale;
    if (!run || fps > run.fps * 1.1) run = { scale, fps, steps: 0 };
    if (run.steps === 2) { capped = true; return scale = run.scale; }
    run.steps++;
    return scale = Math.max(floor, scale * Math.max(0.7, Math.sqrt(fps / 58)));
  };
}
