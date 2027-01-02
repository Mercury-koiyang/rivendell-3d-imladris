import * as THREE from 'three';

const ORBIT_OFFSETS = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI * 0.75, -Math.PI * 0.75, Math.PI];

function safePivot(physics, desired, fallback, pad, extraPointBlocked) {
  const blocked = (v) => physics.cameraPointBlocked(v.x, v.y, v.z, pad)
    || !!(extraPointBlocked && extraPointBlocked(v.x, v.y, v.z));
  const pivot = desired.clone();
  if (!blocked(pivot)) return pivot;
  if (fallback) {
    pivot.copy(fallback);
    if (!blocked(pivot)) return pivot;
  }
  for (const drop of [0.18, 0.36, 0.54, 0.72, 0.96]) {
    pivot.copy(desired); pivot.y -= drop;
    if (!blocked(pivot)) return pivot;
  }
  for (const radius of [0.4, 0.8]) {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      pivot.copy(desired);
      pivot.x += Math.cos(a) * radius;
      pivot.z += Math.sin(a) * radius;
      pivot.y -= 0.36;
      if (!blocked(pivot)) return pivot;
    }
  }
  pivot.copy(desired); pivot.y -= 0.96;
  return pivot;
}

export function chooseCameraBoom(physics, desiredPivot, yaw, pitch, distance, pad = 0.32, extraPointBlocked = null, out = null, fallbackPivot = null) {
  const pivot = safePivot(physics, desiredPivot, fallbackPivot, pad, extraPointBlocked);
  const position = out || new THREE.Vector3();
  const goal = new THREE.Vector3();
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  let bestDistance = -1, bestYaw = yaw;
  for (const offset of ORBIT_OFFSETS) {
    const candidateYaw = yaw + offset;
    goal.set(pivot.x + Math.sin(candidateYaw) * cp * distance, pivot.y + sp * distance, pivot.z + Math.cos(candidateYaw) * cp * distance);
    const safeDistance = distance * physics.cameraSweep(pivot, goal, pad, extraPointBlocked);
    if (safeDistance > bestDistance) {
      bestDistance = safeDistance; bestYaw = candidateYaw;
      position.copy(pivot).lerpVectors(pivot, goal, distance > 0 ? safeDistance / distance : 0);
    }
    if (safeDistance >= Math.min(1.4, distance)) return { position, pivot, distance: safeDistance, yaw: candidateYaw };
  }
  if (bestDistance < 0.001) {
    position.y += 0.25;
    if (physics.cameraPointBlocked(position.x, position.y, position.z, pad)) position.copy(pivot);
  }
  return { position, pivot, distance: Math.max(0, bestDistance), yaw: bestYaw };
}
