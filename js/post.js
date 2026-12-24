// Soft glow around bright things, then the film curve, vignette and a trace of grain.
import * as THREE from 'three';
import { VERT, POST_VERT, DOWN, UP, FINAL } from './shaders.js';
export function makePost(renderer) {
  const LV = 6, cam = new THREE.OrthographicCamera(), scene = new THREE.Scene();
  const tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  tri.frustumCulled = false; scene.add(tri);
  const m = (frag, u) => new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false });
  const V = () => ({ value: new THREE.Vector2() }), T = () => ({ value: null });
  const down = m(DOWN, { tSrc: T(), uPx: V(), uFirst: { value: 0 } }), up = m(UP, { tSrc: T(), tAdd: T(), uPx: V() });
  const fin = m(FINAL, { tSrc: T(), tBloom: T(), uExposure: { value: 1 }, uTime: { value: 0 }, uFade: { value: 1 }, uRes: V() });
  const rt = (samples = 0) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: samples > 0 });
  const main = rt(4), dn = Array.from({ length: LV }, () => rt()), us = Array.from({ length: LV - 1 }, () => rt());
  const pass = (mat, target) => { tri.material = mat; renderer.setRenderTarget(target); renderer.render(scene, cam); };
  // Depth first, so the costly surface shaders run only for what is actually visible.
  const depthOnly = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'void main() { gl_FragColor = vec4(0.); }', colorWrite: false, side: THREE.DoubleSide });
  return {
    uniforms: fin.uniforms,
    resize(w, h) { main.setSize(w, h); fin.uniforms.uRes.value.set(w, h); for (let i = 0; i < LV; i++) { const a = Math.max(2, w >> (i + 1)), b = Math.max(2, h >> (i + 1)); dn[i].setSize(a, b); if (us[i]) us[i].setSize(a, b); } },
    /** plain: skip the depth pass, for a scene with ordinary materials. */
    render(world, camera, plain = false) {
      renderer.setRenderTarget(main);
      if (plain) renderer.render(world, camera); else {
      const shown = world.children.filter((o) => o.isMesh && o.visible); shown.forEach((o) => { o.visible = false; });
      world.overrideMaterial = depthOnly; renderer.render(world, camera); world.overrideMaterial = null;
      shown.forEach((o) => { o.visible = true; });
      renderer.autoClear = false; renderer.render(world, camera); renderer.autoClear = true;
      }
      let src = main;
      for (let i = 0; i < LV; i++) { down.uniforms.tSrc.value = src.texture; down.uniforms.uPx.value.set(1 / src.width, 1 / src.height); down.uniforms.uFirst.value = i ? 0 : 1; pass(down, dn[i]); src = dn[i]; }
      for (let i = LV - 2; i >= 0; i--) { up.uniforms.tSrc.value = src.texture; up.uniforms.tAdd.value = dn[i].texture; up.uniforms.uPx.value.set(1 / src.width, 1 / src.height); pass(up, us[i]); src = us[i]; }
      fin.uniforms.tSrc.value = main.texture; fin.uniforms.tBloom.value = src.texture; pass(fin, null);
    }
  };
}
