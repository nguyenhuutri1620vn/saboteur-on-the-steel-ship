import * as THREE from "three";

/** Minimal M0 scene: one rotating box, proving WebGL works on the device. */
export function createScene(canvas: HTMLCanvasElement): { dispose(): void } {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x10181c);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 1.5, 4);
  camera.lookAt(0, 0, 0);

  const geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
  const material = new THREE.MeshStandardMaterial({ color: 0xb08d57, metalness: 0.6, roughness: 0.4 });
  const box = new THREE.Mesh(geometry, material);
  scene.add(box);

  const light = new THREE.DirectionalLight(0xffd9a0, 2.5);
  light.position.set(3, 4, 2);
  scene.add(light, new THREE.AmbientLight(0x3a8c8c, 0.6));

  const resize = (): void => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  renderer.setAnimationLoop((timeMs) => {
    box.rotation.set(timeMs * 0.0004, timeMs * 0.0007, 0);
    renderer.render(scene, camera);
  });

  return {
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener("resize", resize);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
