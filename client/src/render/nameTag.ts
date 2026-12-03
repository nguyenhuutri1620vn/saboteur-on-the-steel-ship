import * as THREE from "three";

/** A camera-facing name label drawn on a small canvas texture. */
export function createNameTag(name: string): { sprite: THREE.Sprite; dispose(): void } {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "rgba(16, 24, 28, 0.7)";
    ctx.beginPath();
    ctx.roundRect(4, 8, 248, 48, 14);
    ctx.fill();
    ctx.fillStyle = "#f1e6d2";
    ctx.font = "600 30px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(name, 128, 33, 236);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.6, 0.4, 1);
  return {
    sprite,
    dispose() {
      texture.dispose();
      material.dispose();
    },
  };
}
