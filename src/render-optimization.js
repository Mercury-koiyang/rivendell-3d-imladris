import * as THREE from 'three';

export const COLOUR_DETAIL_LAYER = 3;

export function computeExportProfile(width, height, currentRatio, maxTextureSize = 16384, maxPixels = 40000000) {
  const w = Math.max(1, width), h = Math.max(1, height), ratio = currentRatio > 0 ? currentRatio : 1;
  const scale = Math.max(0.01, Math.min(Math.sqrt(10), maxTextureSize / w, maxTextureSize / h, Math.sqrt(maxPixels / (w * h))));
  return {
    scale,
    ss: scale / ratio,
    inputWidth: w * ratio,
    inputHeight: h * ratio,
    outputWidth: Math.round(w * scale),
    outputHeight: Math.round(h * scale),
  };
}

export class NormalDetailController {
  constructor(scene) {
    this.scene = scene;
    this.entries = [];
    this.sphere = new THREE.Sphere();
    this.stats = { candidates: 0, reduced: 0, shadowReduced: 0, colourReduced: 0 };
    scene.updateMatrixWorld(true);
    scene.traverse((mesh) => {
      if (!mesh.isMesh || mesh.layers.mask !== 1 || !mesh.geometry) return;
      let sphere;
      if (mesh.isInstancedMesh) {
        if (!mesh.boundingSphere) mesh.computeBoundingSphere();
        sphere = mesh.boundingSphere;
      } else {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        sphere = mesh.geometry.boundingSphere;
      }
      if (!sphere || !Number.isFinite(sphere.radius)) return;
      this.entries.push({ mesh, sphere: sphere.clone(), baseMask: mesh.layers.mask, castShadow: mesh.castShadow });
    });
  }

  update(camera, viewportHeight, minDiameterPixels = 18, minColourDiameterPixels = 0) {
    camera.updateMatrixWorld(true);
    const focalPixels = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5));
    let reduced = 0, candidates = 0, shadowReduced = 0, colourReduced = 0, shadowChanged = 0;
    for (const entry of this.entries) {
      const mesh = entry.mesh;
      if (!mesh.parent || !mesh.visible) continue;
      candidates++;
      this.sphere.copy(entry.sphere).applyMatrix4(mesh.matrixWorld);
      this.sphere.center.applyMatrix4(camera.matrixWorldInverse);
      const depth = -this.sphere.center.z;
      const referenceRadius = mesh.userData.normalReferenceRadius > 0
        ? Math.min(this.sphere.radius, mesh.userData.normalReferenceRadius * mesh.matrixWorld.getMaxScaleOnAxis())
        : this.sphere.radius;
      const diameter = depth < this.sphere.radius ? Infinity : focalPixels * referenceRadius * 2 / depth;
      const reduce = diameter < minDiameterPixels;
      const micro = diameter < minColourDiameterPixels;
      const mask = micro ? 1 << 4 : reduce ? (entry.baseMask & ~1) | (1 << COLOUR_DETAIL_LAYER) : entry.baseMask;
      if (mesh.layers.mask !== mask) mesh.layers.mask = mask;
      const castShadow = entry.castShadow && diameter >= Math.min(6, minDiameterPixels * 0.3);
      if (mesh.castShadow !== castShadow) { mesh.castShadow = castShadow; shadowChanged++; }
      if (entry.castShadow && !castShadow) shadowReduced++;
      if (micro) colourReduced++;
      else if (reduce) reduced++;
    }
    this.stats.candidates = candidates;
    this.stats.reduced = reduced;
    this.stats.shadowReduced = shadowReduced;
    this.stats.colourReduced = colourReduced;
    this.stats.shadowChanged = shadowChanged;
  }

  getStats() {
    return { ...this.stats, entries: this.entries.length };
  }
}
