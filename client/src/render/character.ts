import * as THREE from "three";

/** Blockout character: a capsule with a brass "nose" showing which way it faces (+X). */
export function createCharacter(color: number): { object: THREE.Group; dispose(): void } {
  const body = new THREE.CapsuleGeometry(0.35, 0.9, 4, 12);
  body.translate(0, 0.8, 0);
  const nose = new THREE.BoxGeometry(0.25, 0.15, 0.2);
  nose.translate(0.33, 1.25, 0);
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const noseMat = new THREE.MeshLambertMaterial({ color: 0xb08d57 });
  const object = new THREE.Group();
  object.add(new THREE.Mesh(body, bodyMat), new THREE.Mesh(nose, noseMat));
  return {
    object,
    dispose() {
      body.dispose();
      nose.dispose();
      bodyMat.dispose();
      noseMat.dispose();
    },
  };
}
