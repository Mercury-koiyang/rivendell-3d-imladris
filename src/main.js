import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel-decorative/latin-700.css';
import '@fontsource/medievalsharp/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-400-italic.css';

import * as THREE from 'three';
import { createTextures, createMaterials } from './textures.js';
import { SketchRenderer } from './sketch.js';
import {
  PhysicsWorld, riverCenterZ, riverHalfWidth, riverWaterY, waterSurfaceAt, WATER_Y, spurSDF,
  WATER_GRAPH, sampleWatercourse,
} from './physics.js';
import { streamChannelSpan, streamWaterY } from './watercourses.js';
import { buildWorld, ZONES } from './world.js';
import { Aragorn } from './aragorn.js';
import { RivendellAudio } from './audio.js';
import { NPCManager } from './npcs.js';
import { RuneReveal, tengwarHeaderSVG } from './runes.js';

const app = document.getElementById('app');
const loaderEl = document.getElementById('loader');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4e6c9);
scene.fog = new THREE.Fog(0xb9c9c7, 260, 3400);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 6000);

// Warm golden-hour sun + cool sky fill + soft green bounce (rich coloured pencil palette)
const hemi = new THREE.HemisphereLight(0xfff5e0, 0x748d5e, 1.24);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffd9a3, 1.95);
sun.position.set(-85, 108, 72);
sun.target.position.set(0, 8, -12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -88;
sun.shadow.camera.right = 88;
sun.shadow.camera.top = 90;
sun.shadow.camera.bottom = -90;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);

const skyFill = new THREE.DirectionalLight(0xdce9f5, 0.42);
skyFill.position.set(55, 70, -80);
scene.add(skyFill);

const T = createTextures();
for (const tex of Object.values(T)) tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
const M = createMaterials(T);
const physics = new PhysicsWorld();
const world = buildWorld(scene, M, physics);
const aragorn = new Aragorn(T, scene);
const sketch = new SketchRenderer(renderer, scene, camera);
sketch.mode = 0;
sketch.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());

const audio = new RivendellAudio();
const runeReveal = new RuneReveal(document.getElementById('rune-stage'));
const npcs = new NPCManager(scene, T, physics, document.getElementById('npc-labels'));

// -------------------------------------------------------------------------
// Player & camera state (proven controller with wall slide & sub-stepping)
// -------------------------------------------------------------------------
const pos = new THREE.Vector3(0, 4.8, 52);
let vy = 0, onGround = true;
let horizVX = 0, horizVZ = 0;
let camYaw = 0, camPitch = 0.08, camDist = 10.0, targetDist = 10.0;
let camSens = 1.0;
const smoothTarget = new THREE.Vector3(pos.x, pos.y + 1.65, pos.z);
const keys = new Set();
let birdMode = false;
let birdYaw = Math.PI * 29 / 18, birdPitch = 0.10, birdDist = 164;
const birdTarget = new THREE.Vector3(15, 44, 4);
let exploreCamera = null, viewTransition = null;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function birdCameraPose() {
  const cp = Math.cos(birdPitch);
  const x = birdTarget.x + Math.sin(birdYaw) * cp * birdDist;
  const z = birdTarget.z + Math.cos(birdYaw) * cp * birdDist;
  const y = birdTarget.y + Math.sin(birdPitch) * birdDist;
  const lift = Math.max(0, physics.heightAt(x, z) + 28 - y);
  return {
    position: new THREE.Vector3(x, y + lift, z),
    target: new THREE.Vector3(birdTarget.x, birdTarget.y + lift, birdTarget.z),
  };
}

function updateViewTransition(dt) {
  viewTransition.t = Math.min(1, viewTransition.t + dt / (reducedMotion ? 0.01 : 1.65));
  const t = viewTransition.t;
  const e = t * t * (3 - 2 * t);
  let toPos, toLook;
  if (birdMode) {
    const pose = birdCameraPose();
    toPos = pose.position;
    toLook = pose.target;
  } else {
    const transition = viewTransition;
    viewTransition = null;
    updateCamera(dt, true);
    toPos = camera.position.clone();
    toLook = smoothTarget.clone();
    viewTransition = transition;
  }
  camera.position.lerpVectors(viewTransition.fromPos, toPos, e);
  camera.position.y += Math.sin(e * Math.PI) * 36;
  camera.position.y = Math.max(camera.position.y, physics.heightAt(camera.position.x, camera.position.z) + 12);
  const look = viewTransition.fromLook.clone().lerp(toLook, e);
  camera.lookAt(look);
  camera.fov = THREE.MathUtils.lerp(viewTransition.fromFov, birdMode ? 58 : 56, e);
  camera.updateProjectionMatrix();
  if (t >= 1) viewTransition = null;
}

function updateBirdCamera(dt, instant) {
  birdTarget.y = Math.max(birdTarget.y, physics.heightAt(birdTarget.x, birdTarget.z) + 4);
  if (instant) {
    viewTransition = null;
    camera.fov = 58;
    camera.updateProjectionMatrix();
  } else if (viewTransition) {
    updateViewTransition(dt);
    return;
  }
  const speed = dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 60 : 27) * (birdDist / 160);
  const ix = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
  const iz = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
  birdTarget.x += (Math.cos(birdYaw) * ix - Math.sin(birdYaw) * iz) * speed;
  birdTarget.z += (-Math.sin(birdYaw) * ix - Math.cos(birdYaw) * iz) * speed;
  birdTarget.x = THREE.MathUtils.clamp(birdTarget.x, -560, 560);
  birdTarget.z = THREE.MathUtils.clamp(birdTarget.z, -560, 560);
  const pose = birdCameraPose();
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
}

function toggleBird(force) {
  const enabled = typeof force === 'boolean' ? force : !birdMode;
  if (enabled === birdMode) return;
  keys.clear();
  dragging = false;
  panDragging = false;
  if (document.pointerLockElement) document.exitPointerLock();
  closeNpcDialog();
  musicPanel.classList.add('hidden');
  const fromPos = camera.position.clone();
  const fromLook = new THREE.Vector3();
  camera.getWorldDirection(fromLook);
  fromLook.multiplyScalar(30).add(fromPos);
  if (enabled) {
    exploreCamera = { yaw: camYaw, pitch: camPitch, dist: camDist, targetDist, look: smoothTarget.clone() };
    birdMode = true;
    viewTransition = { fromPos, fromLook, fromFov: camera.fov, t: 0 };
  } else {
    birdMode = false;
    viewTransition = null;
    camYaw = exploreCamera.yaw; camPitch = exploreCamera.pitch;
    camDist = exploreCamera.dist; targetDist = exploreCamera.targetDist;
    smoothTarget.copy(exploreCamera.look);
    viewTransition = { fromPos, fromLook, fromFov: camera.fov, t: 0 };
  }
  document.getElementById('hud').classList.toggle('bird-view', birdMode);
  document.getElementById('bird-hint').classList.toggle('hidden', !birdMode);
  document.getElementById('btn-bird').setAttribute('aria-pressed', String(birdMode));
  document.getElementById('btn-bird').innerHTML = birdMode ? '◈ Return <kbd>C</kbd>' : '◈ Bird View <kbd>C</kbd>';
  aragorn.root.visible = !birdMode;
  if (birdMode) runeReveal.clear();
}

let mapDlg = document.getElementById('map-modal');
let helpDlg = document.getElementById('help-modal');

// Local water surface for player safety: actual graph water footprints (streams, pools, river edges) only,
// so dry rock shelves between waterfall ledges are never treated as deep water.
function localWaterLevel(x, z) {
  return waterSurfaceAt(x, z);
}

function updateCamera(dt, instant = false) {
  if (birdMode) { updateBirdCamera(dt, instant); return; }
  if (instant) {
    viewTransition = null;
    camera.fov = 56;
    camera.updateProjectionMatrix();
  } else if (viewTransition) {
    updateViewTransition(dt);
    return;
  }
  const goalTarget = new THREE.Vector3(pos.x, pos.y + 1.68, pos.z);
  if (instant) smoothTarget.copy(goalTarget);
  else smoothTarget.lerp(goalTarget, Math.min(1, dt * 14));

  targetDist = Math.max(1.4, Math.min(26, targetDist));
  camDist += (targetDist - camDist) * (instant ? 1 : Math.min(1, dt * 10));

  const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
  const dirX = Math.sin(camYaw) * cp, dirY = sp, dirZ = Math.cos(camYaw) * cp;

  let freeFrac = 1.0;
  const steps = 32;
  const isPointBlocked = (x, y, z) => (physics.cameraPointBlocked ? physics.cameraPointBlocked(x, y, z, 0.32) : physics.pointBlocked(x, y, z, 0.32));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    const px = smoothTarget.x + dirX * camDist * f;
    const py = smoothTarget.y + dirY * camDist * f;
    const pz = smoothTarget.z + dirZ * camDist * f;
    const camWater = waterSurfaceAt(px, pz);
    if (isPointBlocked(px, py, pz) || (camWater !== null && py < camWater + 0.7)) {
      freeFrac = Math.max(0, (i - 1) / steps);
      break;
    }
  }

  const d = freeFrac < 1 ? camDist * freeFrac : Math.max(0.7, camDist);
  camera.position.set(smoothTarget.x + dirX * d, smoothTarget.y + dirY * d, smoothTarget.z + dirZ * d);
  if (d < 5.0 && d > 0.5) {
    const sh = (5.0 - d) * 0.12;
    const sx = camera.position.x + Math.cos(camYaw) * sh, sz = camera.position.z - Math.sin(camYaw) * sh;
    if (!isPointBlocked(sx, camera.position.y, sz)) { camera.position.x = sx; camera.position.z = sz; }
  }
  const groundLift = Math.max(0, physics.heightAt(camera.position.x, camera.position.z) + 0.45 - camera.position.y);
  camera.position.y += groundLift;
  if (isPointBlocked(camera.position.x, camera.position.y, camera.position.z)) {
    const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z;
    for (let f = 0.85; f >= 0; f -= 0.15) {
      const tx = smoothTarget.x + (ox - smoothTarget.x) * f, ty = smoothTarget.y + (oy - smoothTarget.y) * f, tz = smoothTarget.z + (oz - smoothTarget.z) * f;
      if (!isPointBlocked(tx, ty, tz)) { camera.position.set(tx, ty, tz); break; }
    }
  }
  camera.lookAt(smoothTarget.x, smoothTarget.y + 0.05 + groundLift, smoothTarget.z);
}

function snapCamera() {
  smoothTarget.set(pos.x, pos.y + 1.68, pos.z);
  updateCamera(1, true);
}

function stepPlayer(dt) {
  if (birdMode) { aragorn.update(dt, 0, false, onGround); return; }
  const anyDialog = mapDlg.open || helpDlg.open;
  let ix = 0, iz = 0;
  if (!anyDialog) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  }
  const mag = Math.hypot(ix, iz);
  let wx = 0, wz = 0;
  if (mag > 0) {
    ix /= mag; iz /= mag;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
    wx = fx * iz + rx * ix;
    wz = fz * iz + rz * ix;
  }

  const sprinting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && mag > 0;
  let targetSpeed = mag > 0 ? (sprinting ? 9.0 : 4.6) : 0;
  const playerWater = localWaterLevel(pos.x, pos.z);
  if (playerWater !== null && pos.y < playerWater + 0.05 && physics.heightAt(pos.x, pos.z) < playerWater - 0.15) targetSpeed *= 0.62;

  const accel = targetSpeed > Math.hypot(horizVX, horizVZ) ? 18 : 14;
  const blend = Math.min(1, dt * accel);
  horizVX += (wx * targetSpeed - horizVX) * blend;
  horizVZ += (wz * targetSpeed - horizVZ) * blend;

  const tryMove = (dx, dz) => {
    const nx = pos.x + dx, nz = pos.z + dz;
    const tg = physics.heightAt(nx, nz);
    if (onGround && tg - pos.y > 0.72) return false;
    // Deep-water safety only inside actual water footprints (shallow ford slab and dry ledges stay walkable)
    const sup = physics.supportAt(nx, nz, pos.y, 0.68);
    const localWater = waterSurfaceAt(nx, nz);
    if (localWater !== null && sup < localWater - 1.25 && tg < localWater - 1.25) return false;
    return true;
  };

  let mx = horizVX * dt, mz = horizVZ * dt;
  if (!tryMove(mx, mz)) {
    if (tryMove(mx, 0)) mz = 0;
    else if (tryMove(0, mz)) mx = 0;
    else { mx = 0; mz = 0; }
  }

  const preHX = pos.x + mx, preHZ = pos.z + mz;
  const candidate = new THREE.Vector3(preHX, pos.y, preHZ);
  physics.resolveHorizontal(candidate, 0.36, 1.82);
  const pushX = candidate.x - preHX, pushZ = candidate.z - preHZ;
  const pLen2 = pushX * pushX + pushZ * pushZ;
  if (pLen2 > 1e-8) {
    const dot = horizVX * pushX + horizVZ * pushZ;
    if (dot < 0) { horizVX -= (dot / pLen2) * pushX; horizVZ -= (dot / pLen2) * pushZ; }
  }
  if (onGround && physics.heightAt(candidate.x, candidate.z) - pos.y > 0.85) {
    candidate.x = pos.x; candidate.z = pos.z;
  }

  if (!anyDialog && onGround && keys.has('Space')) { vy = 8.4; onGround = false; }

  const refY = pos.y;
  vy -= 22.5 * dt;
  candidate.y = pos.y + vy * dt;
  const ground = physics.supportAt(candidate.x, candidate.z, refY, onGround ? 0.68 : 0.2);

  if (candidate.y <= ground + 0.02 && vy <= 0) {
    candidate.y = ground; vy = 0; onGround = true;
  } else if (onGround && vy <= 0 && candidate.y - ground > 0 && candidate.y - ground < 0.42) {
    candidate.y = ground; vy = 0;
  } else {
    onGround = false;
  }

  if (physics.rockCapsuleFree && physics.rockCapsuleFree(pos.x, pos.y, pos.z, 0.36, 1.82) && !physics.rockCapsuleFree(candidate.x, candidate.y, candidate.z, 0.36, 1.82)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) * 0.5;
      const mx = pos.x + (candidate.x - pos.x) * mid, my = pos.y + (candidate.y - pos.y) * mid, mz = pos.z + (candidate.z - pos.z) * mid;
      if (physics.rockCapsuleFree(mx, my, mz, 0.36, 1.82)) lo = mid; else hi = mid;
    }
    candidate.set(pos.x + (candidate.x - pos.x) * lo, pos.y + (candidate.y - pos.y) * lo, pos.z + (candidate.z - pos.z) * lo);
    vy = Math.min(0, vy);
    horizVX *= 0.5; horizVZ *= 0.5;
  }

  const fallWaterRef = localWaterLevel(candidate.x, candidate.z);
  const groundBelow = physics.heightAt(candidate.x, candidate.z);
  if ((fallWaterRef !== null && candidate.y < fallWaterRef - 3.0 && groundBelow < fallWaterRef - 0.5) || candidate.y < riverWaterY(candidate.x) - 24) {
    candidate.set(0, 4.8, 52); vy = 0; onGround = true;
  }

  pos.copy(candidate);

  const speed = Math.hypot(horizVX, horizVZ);
  if (speed > 0.25 && mag > 0) {
    const targetYaw = Math.atan2(horizVX, horizVZ);
    let diff = targetYaw - aragorn.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    aragorn.yaw += diff * Math.min(1, dt * 11);
  } else if (aragorn.swordDrawn && document.pointerLockElement === canvas) {
    const targetYaw = camYaw + Math.PI;
    let diff = targetYaw - aragorn.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    aragorn.yaw += diff * Math.min(1, dt * 6);
  }

  aragorn.root.position.copy(pos);
  aragorn.root.rotation.y = aragorn.yaw;
  aragorn.update(dt, speed, sprinting, onGround);
}

// -------------------------------------------------------------------------
// Zones, Tengwar rune reveal on discovery
// -------------------------------------------------------------------------
const zoneNameEl = document.getElementById('zone-name');
const zoneZhEl = document.getElementById('zone-zh');
const zoneSubEl = document.getElementById('zone-sub');
const visited = new Set();
const sortedZones = [...ZONES].sort((a, b) => b.priority - a.priority);
let currentZone = null;
let lastWaterDistance = 80, waterProxTimer = 0;

function updateWaterProximity() {
  const s = sampleWatercourse(pos.x, pos.z);
  const d = s ? Math.max(0, s.distance - s.width * 0.5) : 140;
  lastWaterDistance = d;
  audio.setWaterProximity(d);
}

function zoneSharedEvidenceText(z) {
  return `Text source: ${z.source} · Layout basis: ${z.evidenceLabel || 'Reconstruction choice'} · Reconstruction note: ${z.reconNote || 'Placement details reconstructed.'}`;
}

function zoneRuneLore(z) {
  const textPart = z.loreIsParaphrase ? `Paraphrase: ${z.loreEn}` : `“${z.loreEn}”`;
  return `${textPart} — ${zoneSharedEvidenceText(z)}`;
}

function zoneMatches(z, p) {
  if (z.yMin !== undefined && p.y < z.yMin) return false;
  if (z.yMax !== undefined && p.y > z.yMax) return false;
  if (z.box) return p.x >= z.box[0] && p.x <= z.box[1] && p.z >= z.box[2] && p.z <= z.box[3];
  if (z.circle) {
    const dx = p.x - z.circle[0], dz = p.z - z.circle[1];
    return dx * dx + dz * dz <= z.circle[2] * z.circle[2];
  }
  return false;
}

function updateZone(allowReveal = true) {
  const found = sortedZones.find(z => zoneMatches(z, pos)) || null;
  currentZone = found;
  if (found) {
    zoneNameEl.textContent = found.nameEn;
    zoneZhEl.textContent = found.nameZh;
    zoneSubEl.textContent = found.subZh;
    if (!visited.has(found.id)) {
      visited.add(found.id);
      if (allowReveal) {
        runeReveal.show({
          tengwar: found.tengwar,
          title: found.nameEn,
          sub: `${found.nameZh} · ${found.subZh}`,
          lore: zoneRuneLore(found),
          hold: 5600,
        });
      }
    }
  } else {
    zoneNameEl.textContent = 'Valley of Imladris';
    zoneZhEl.textContent = '幽谷山林';
    zoneSubEl.textContent = '迷雾与飞瀑之间的隐秘之地';
  }
}

function teleportToZone(zone, reveal = true) {
  if (birdMode) toggleBird(false);
  viewTransition = null;
  pos.set(zone.spawn[0], zone.spawn[1], zone.spawn[2]);
  const support = physics.supportAt(pos.x, pos.z, pos.y + 1.2, 1.6);
  pos.y = Math.max(pos.y, support);
  updateWaterProximity();
  vy = 0; horizVX = 0; horizVZ = 0;
  camYaw = zone.camYaw; camPitch = zone.camPitch; targetDist = zone.camDist; camDist = zone.camDist;
  aragorn.yaw = camYaw + Math.PI;
  aragorn.root.position.copy(pos);
  aragorn.root.rotation.y = aragorn.yaw;
  onGround = true;
  keys.clear();
  snapCamera();
  visited.add(zone.id);
  updateZone(false);
  closeNpcDialog();
  if (reveal) {
    runeReveal.show({
      tengwar: zone.tengwar,
      title: zone.nameEn,
      sub: `${zone.nameZh} · ${zone.subZh}`,
      lore: zoneRuneLore(zone),
      hold: 4800,
    });
  }
}

// Initial spawn placement
{
  const z0 = ZONES[0];
  pos.set(z0.spawn[0], z0.spawn[1], z0.spawn[2]);
  pos.y = physics.supportAt(pos.x, pos.z, pos.y + 1, 1.2);
  aragorn.yaw = Math.PI;
  aragorn.root.position.copy(pos);
  aragorn.root.rotation.y = aragorn.yaw;
  snapCamera();
  updateZone(false);
  updateWaterProximity();
}

// -------------------------------------------------------------------------
// NPC dialogue & lore interactables
// -------------------------------------------------------------------------
const npcDialogEl = document.getElementById('npc-dialog');
const interactPromptEl = document.getElementById('interact-prompt');
let activeNpc = null;
let dialogTimer = 0;

function closeNpcDialog() {
  npcDialogEl.classList.add('hidden');
  activeNpc = null;
}

document.getElementById('npc-close').addEventListener('click', closeNpcDialog);

function openNpcDialog(npc) {
  activeNpc = npc;
  dialogTimer = 11.5;
  npcs.startTalking(npc);
  document.getElementById('npc-tengwar').innerHTML = tengwarHeaderSVG(npc.tengwar, 360, 0.78);
  document.getElementById('npc-name').textContent = npc.nameEn;
  document.getElementById('npc-role').textContent = `${npc.role || 'Of Rivendell'} · ${npc.nameZh}`;
  document.getElementById('npc-elvish').textContent = `“${npc.elvish}”`;
  document.getElementById('npc-line-en').textContent = `“${npc.lineEn}”`;
  document.getElementById('npc-line-zh').textContent = npc.lineZh;
  document.getElementById('npc-source').textContent = npc.source;
  npcDialogEl.classList.remove('hidden');
}

function nearestPoi() {
  for (const p of world.interactables) {
    const d = Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z);
    if (d < p.radius && Math.abs(p.pos.y - pos.y) < 3.2) return p;
  }
  return null;
}

function chimeBell() {
  try {
    const ctx = audio.ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    for (const [f, g, dur] of [[528, 0.07, 3.2], [792, 0.04, 2.6], [1056, 0.025, 2.2]]) {
      const o = ctx.createOscillator(), gn = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      gn.gain.setValueAtTime(0.0001, now);
      gn.gain.linearRampToValueAtTime(g, now + 0.03);
      gn.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      o.connect(gn); gn.connect(ctx.destination);
      o.start(now); o.stop(now + dur + 0.1);
    }
  } catch (_) {}
}

function interact() {
  if (birdMode || mapDlg.open || helpDlg.open) return;
  const npc = npcs.findNearest(pos, 3.9);
  if (npc) {
    if (activeNpc === npc && !npcDialogEl.classList.contains('hidden')) closeNpcDialog();
    else { openNpcDialog(npc); playSoftChimeIfAudio(); }
    return;
  }
  const poi = nearestPoi();
  if (poi) {
    chimeBell();
    if (poi.kind === 'ring') {
      runeReveal.show({
        tengwar: 'Ash nazg durbatuluk',
        title: 'The One Ring',
        sub: '至尊魔戒 · 魔戒大会之中心',
        lore: 'Ash nazg durbatulûk, ash nazg gimbatul, ash nazg thrakatulûk agh burzum-ishi krimpatul.（魔戒铭文：至尊戒，驭众戒，魔戒引众戒，禁锢众戒黑暗中。）',
        hold: 7200,
      });
    } else if (poi.kind === 'narsil') {
      runeReveal.show({
        tengwar: 'Narsil',
        title: 'Shards of Narsil',
        sub: '纳熙尔圣剑的碎片 · 伊熙尔杜之剑',
        lore: '“Renewed shall be blade that was broken, the crownless again shall be king.” — 重铸断剑之日，无冕者加冕为王。',
        hold: 6800,
      });
    } else {
      runeReveal.show({
        tengwar: 'Mabar',
        title: 'The Elven Forge',
        sub: '精灵锻造坊与军械库 · 重铸安督利尔之地',
        lore: '“From the ashes a fire shall be woken, a light from the shadows shall spring.” — 余烬之中将苏醒烈火，阴影之中将跃出光明。',
        hold: 6200,
      });
    }
  }
}

function playSoftChimeIfAudio() {
  // Gentle feedback chime (Web Audio allowed on user key gesture)
  chimeBell();
}

// -------------------------------------------------------------------------
// UI wiring
// -------------------------------------------------------------------------
const btnMusic = document.getElementById('btn-music');
const btnMusicMenu = document.getElementById('btn-music-menu');
const musicPanel = document.getElementById('music-panel');

function openModal(dlg, triggerBtn) {
  if (document.pointerLockElement) document.exitPointerLock();
  keys.clear();
  musicPanel.classList.add('hidden');
  btnMusicMenu.setAttribute('aria-expanded', 'false');
  if (!dlg.open) {
    dlg.dataset.returnFocus = triggerBtn?.id || '';
    dlg.showModal();
    if (dlg === mapDlg) drawWorldOverview();
  }
}

for (const dlg of [mapDlg, helpDlg]) {
  dlg.addEventListener('close', () => keys.clear());
  dlg.addEventListener('click', (e) => {
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
  });
}

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => {
    const d = document.getElementById(btn.dataset.close);
    if (d && d.open) d.close();
  });
});

const mapList = document.getElementById('map-list');
for (const z of ZONES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'map-item';
  b.innerHTML = `<strong>${z.nameEn}</strong><span class="m-zh">${z.nameZh}</span><span class="m-desc">${z.subZh}</span><span class="m-desc">${zoneSharedEvidenceText(z)}</span>`;
  b.addEventListener('click', () => { mapDlg.close(); teleportToZone(z, true); });
  mapList.appendChild(b);
}
const mapIntroEl = document.querySelector('#map-modal .modal-intro');
if (mapIntroEl) {
  mapIntroEl.textContent = `${ZONES.length} destinations — cards and runes show Text source separately from Layout basis (Film observation / Book derivation / Reconstruction choice) and Reconstruction note. Shared river, tributaries and pools come from the watercourse graph; click any card to travel.`;
}

// Shared watercourse samples for BOTH map modes (main river, stream channels, pools, falls)
const MAP_RIVER = (() => {
  const riverEdges = WATER_GRAPH.edges.filter(e => e.kind === 'river');
  let xMin = Infinity, xMax = -Infinity;
  for (const e of riverEdges) {
    const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
    xMin = Math.min(xMin, a.p[0], b.p[0]); xMax = Math.max(xMax, a.p[0], b.p[0]);
  }
  const out = [];
  for (let x = xMax; x >= xMin + 0.01; x -= 8) {
    const xx = Math.max(xMin, x);
    const s = sampleWatercourse(xx, riverCenterZ(xx));
    const y = s ? s.waterY : riverWaterY(xx);
    const z = s ? s.point[2] : riverCenterZ(xx);
    const hw = s ? s.width * 0.5 : riverHalfWidth(xx);
    out.push({ x: xx, y, z, waterY: y, halfWidth: hw });
  }
  return out;
})();

const MAP_STREAMS = WATER_GRAPH.edges.filter(e => e.kind === 'stream').map((e) => {
  const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
  const [t0, t1] = streamChannelSpan(a, b);
  const pts = [];
  const N = 12;
  for (let i = 0; i <= N; i++) {
    const t = t0 + (t1 - t0) * (i / N);
    pts.push([a.p[0] + (b.p[0] - a.p[0]) * t, streamWaterY(a, b, t), a.p[2] + (b.p[2] - a.p[2]) * t]);
  }
  return { id: e.id, width: e.width, a: [a.p[0], a.p[1], a.p[2]], b: [b.p[0], b.p[1], b.p[2]], pts };
});

const MAP_POOLS = Object.values(WATER_GRAPH.nodes).filter(n => n && n.radius > 0)
  .map(n => ({ id: n.id, x: n.p[0], y: n.p[1], z: n.p[2], radius: n.radius }));
const MAP_FALLS = WATER_GRAPH.edges.filter(e => e.kind === 'fall').map((e) => {
  const a = WATER_GRAPH.nodes[e.from], b = WATER_GRAPH.nodes[e.to];
  return { id: e.id, ax: a.p[0], az: a.p[2], bx: b.p[0], bz: b.p[2] };
});

function drawWatercoursesOnMap(c, project, scale) {
  const colLow = new THREE.Color(0x286f8c), colHigh = new THREE.Color(0x7fd0d0), tmp = new THREE.Color();

  // Main Bruinen ribbon from shared samples, shaded by riverWaterY drop across the valley span
  for (let i = 0; i < MAP_RIVER.length - 1; i++) {
    const a = MAP_RIVER[i], b = MAP_RIVER[i + 1];
    const [ax0, ay0] = project(a.x, a.z - a.halfWidth);
    const [bx0, by0] = project(b.x, b.z - b.halfWidth);
    const [bx1, by1] = project(b.x, b.z + b.halfWidth);
    const [ax1, ay1] = project(a.x, a.z + a.halfWidth);
    const t = Math.max(0, Math.min(1, (a.waterY - riverWaterY(-200)) / (riverWaterY(200) - riverWaterY(-200))));
    tmp.lerpColors(colLow, colHigh, t);
    c.fillStyle = tmp.getStyle();
    c.beginPath(); c.moveTo(ax0, ay0); c.lineTo(bx0, by0); c.lineTo(bx1, by1); c.lineTo(ax1, ay1); c.closePath(); c.fill();
  }
  c.strokeStyle = '#3c6670'; c.lineWidth = 1.1;
  c.beginPath();
  MAP_RIVER.forEach((s, i) => { const [x, y] = project(s.x, s.z - s.halfWidth); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
  for (let i = MAP_RIVER.length - 1; i >= 0; i--) { const [x, y] = project(MAP_RIVER[i].x, MAP_RIVER[i].z + MAP_RIVER[i].halfWidth); c.lineTo(x, y); }
  c.closePath(); c.stroke();

  // Dashed fall connections between channel lips and receiving pools (graph edges)
  c.save();
  c.setLineDash([2.5, 2.5]);
  c.strokeStyle = 'rgba(96,158,168,0.78)'; c.lineWidth = 1.1;
  c.beginPath();
  for (const f of MAP_FALLS) { const [ax, ay] = project(f.ax, f.az); const [bx, by] = project(f.bx, f.bz); c.moveTo(ax, ay); c.lineTo(bx, by); }
  c.stroke();
  c.restore();

  // Tributary stream channels from shared graph spans and Task 4 water-elevation profile
  for (const st of MAP_STREAMS) {
    const lw = Math.max(scale < 0.6 ? 2.1 : 1.4, st.width * scale * 0.85);
    for (const [col, wMul] of [['#4c7d86', 1.35], ['#79b2b8', 1.0]]) {
      c.strokeStyle = col; c.lineWidth = lw * wMul; c.lineJoin = 'round'; c.lineCap = 'round';
      c.beginPath();
      st.pts.forEach((p, i) => { const [px, py] = project(p[0], p[2]); if (i === 0) c.moveTo(px, py); else c.lineTo(px, py); });
      c.stroke();
    }
    c.strokeStyle = 'rgba(121,178,184,0.75)'; c.lineWidth = Math.max(1.0, lw * 0.55);
    c.beginPath();
    const [ax, ay] = project(st.a[0], st.a[2]), [p0x, p0y] = project(st.pts[0][0], st.pts[0][2]);
    c.moveTo(ax, ay); c.lineTo(p0x, p0y);
    const [bx, by] = project(st.b[0], st.b[2]), [pnx, pny] = project(st.pts[st.pts.length - 1][0], st.pts[st.pts.length - 1][2]);
    c.moveTo(pnx, pny); c.lineTo(bx, by);
    c.stroke();
  }

  // Receiving basins and plunge pools from graph pool radii
  for (const p of MAP_POOLS) {
    const [px, py] = project(p.x, p.z);
    c.beginPath(); c.arc(px, py, Math.max(2.4, p.radius * scale), 0, Math.PI * 2);
    c.fillStyle = 'rgba(86,156,166,0.95)'; c.fill();
    c.strokeStyle = '#3c6870'; c.lineWidth = 0.9; c.stroke();
  }
}

function getMapModel() {
  const ov = document.getElementById('world-overview'), mini = miniCanvas;
  const build = (W, H, project) => ({
    width: W, height: H,
    river: MAP_RIVER.map(s => { const [px, py] = project(s.x, s.z); return { x: s.x, y: s.y, z: s.z, waterY: s.waterY, px, py }; }),
    streams: MAP_STREAMS.map(st => ({ id: st.id, width: st.width, points: st.pts.map(p => project(p[0], p[2])) })),
    pools: MAP_POOLS.map(p => { const [px, py] = project(p.x, p.z); return { id: p.id, x: p.x, z: p.z, radius: p.radius, px, py }; }),
    destinations: ZONES.map(z => { const [px, py] = project(z.spawn[0], z.spawn[2]); return { id: z.id, nameEn: z.nameEn, wx: z.spawn[0], wz: z.spawn[2], px, py }; }),
    player: (() => { const [px, py] = project(pos.x, pos.z); return { x: pos.x, y: pos.y, z: pos.z, px, py }; })(),
  });
  const scale = Math.min((ov.width - 40) / 1180, (ov.height - 40) / 1180);
  return {
    overview: build(ov.width, ov.height, (x, z) => [ov.width / 2 + x * scale, ov.height / 2 + (z + 15) * scale]),
    minimap: {
      ...build(mini.width, mini.height, w2m),
      labels: MINI_LABEL_LAYOUT.map(l => ({ text: l.text, x: l.x, y: l.y, w: l.w, h: l.h })),
      markers: MINI_MARKERS.map(m => ({ id: m.id, x: m.x, y: m.y, r: m.r })),
    },
  };
}

function drawWorldOverview(target = document.getElementById('world-overview')) {
  if (!target) return;
  const c = target.getContext('2d'), W = target.width, H = target.height;
  const scale = Math.min((W - 40) / 1180, (H - 40) / 1180);
  const project = (x, z) => [W / 2 + x * scale, H / 2 + (z + 15) * scale];
  c.save();
  c.fillStyle = '#e9dfc5'; c.fillRect(0, 0, W, H);
  const low = new THREE.Color(0xd6d9b8), high = new THREE.Color(0x91a4a2);
  for (let x = -600; x <= 600; x += 40) {
    for (let z = -600; z <= 600; z += 40) {
      const y = physics.heightAt(x, z);
      const col = low.clone().lerp(high, THREE.MathUtils.clamp(y / 580, 0, 1));
      const wl = waterSurfaceAt(x, z);
      if (wl !== null && y < wl - 0.4) col.set(0x8da9a8);
      const [px, py] = project(x, z);
      c.fillStyle = col.getStyle();
      c.fillRect(px - 20 * scale, py - 20 * scale, 40 * scale + 0.5, 40 * scale + 0.5);
    }
  }

  const trail = world.landscape.stats.pathEndpoints.slice(0,-1);
  c.beginPath();
  trail.forEach((p,i) => { const [x,y] = project(p[0],p[2]); if(i===0)c.moveTo(x,y);else c.lineTo(x,y); });
  c.strokeStyle = '#725332'; c.lineWidth = 2.0; c.lineJoin = 'round'; c.stroke();
  c.strokeStyle = 'rgba(113,91,48,0.58)'; c.lineWidth = 1.1; c.setLineDash([5,5]);
  c.beginPath(); c.arc(...project(0,-15), 520 * scale, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);

  drawWatercoursesOnMap(c, project, scale);

  const labelOrder = ['north_falls','west_ford','pine_approach','lower_valley','high_garden','east_porch','bilbo_room','forge','council','hall','south_overlook'];
  const labelItems = [];
  if (W > 400) {
    c.font = '600 10px Cinzel, serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const placed = [{ x: 12, y: 12, w: 228, h: 46 }];
    const overlaps = (a, b) => a.x - 4 < b.x + b.w + 4 && a.x + a.w + 4 > b.x - 4 && a.y - 4 < b.y + b.h + 4 && a.y + a.h + 4 > b.y - 4;
    for (const id of labelOrder) {
      const z = ZONES.find(zz => zz.id === id);
      if (!z) continue;
      const [dx, dy] = project(z.spawn[0], z.spawn[2]);
      const tw = c.measureText(z.nameEn).width, th = 12;
      const cands = [
        [10, -12], [-tw - 10, -12], [12, 14], [-tw - 12, 16], [-tw / 2 - 6, -30], [-tw / 2 - 6, 28],
        [24, -46], [24, 40], [-tw - 28, -44], [-tw - 28, 44], [54, -58], [54, 56], [-tw - 60, -58], [-tw - 60, 58],
        [84, -18], [84, 22], [-tw - 96, -18], [-tw - 96, 22], [16, -82], [16, 76], [-tw - 20, -86], [-tw - 20, 86],
      ];
      const fits = (boxRect) => {
        if (boxRect.x < 8 || boxRect.x + tw > W - 8 || boxRect.y < 10 || boxRect.y + th > H - 8) return false;
        if (placed.some(p => overlaps(boxRect, p))) return false;
        const onRiver = MAP_RIVER.some(rs => {
          const [rx, ry] = project(rs.x, rs.z);
          return Math.abs(rx - (boxRect.x + tw / 2)) < tw / 2 + 12 && Math.abs(ry - (boxRect.y + th / 2)) < th / 2 + 10;
        });
        if (onRiver) return false;
        return !ZONES.some(zz => {
          const [dx2, dy2] = project(zz.spawn[0], zz.spawn[2]);
          return dx2 >= boxRect.x - 6 && dx2 <= boxRect.x + tw + 6 && dy2 >= boxRect.y - 6 && dy2 <= boxRect.y + th + 6;
        });
      };
      let chosenPos = null;
      for (const [ox, oy] of cands) {
        const boxRect = { x: dx + ox, y: dy + oy - 10, w: tw, h: th };
        if (fits(boxRect)) { chosenPos = [ox, oy]; break; }
      }
      for (let r = 52; r <= 280 && !chosenPos; r += 22) {
        for (let k = 0; k < 24; k++) {
          const a = (k / 24) * Math.PI * 2;
          const ox = Math.cos(a) * r, oy = Math.sin(a) * r * 0.7;
          const boxRect = { x: dx + ox, y: dy + oy - 10, w: tw, h: th };
          if (fits(boxRect)) { chosenPos = [ox, oy]; break; }
        }
      }
      if (chosenPos) {
        const [ox, oy] = chosenPos;
        placed.push({ x: dx + ox, y: dy + oy - 10, w: tw, h: th });
        labelItems.push({ name: z.nameEn, tw, x: dx, y: dy, lx: dx + ox, ly: dy + oy });
      }
    }
    c.strokeStyle = 'rgba(91,70,38,0.48)'; c.lineWidth = 0.8;
    for (const it of labelItems) {
      c.beginPath(); c.moveTo(it.x, it.y); c.lineTo(it.lx + (it.lx >= it.x ? 0 : it.tw), it.ly - 3); c.stroke();
    }
  }
  for (const z of ZONES) {
    const [x,y] = project(z.spawn[0],z.spawn[2]);
    c.fillStyle = visited.has(z.id) ? '#a2672d' : '#665b41';
    c.strokeStyle = 'rgba(247,235,201,0.85)'; c.lineWidth = 0.8;
    c.beginPath(); c.arc(x,y, W > 400 ? 3.2 : 2.0,0,Math.PI*2); c.fill(); c.stroke();
  }
  if (W > 400) {
    c.font = '600 10px Cinzel, serif'; c.fillStyle = '#3b3021';
    for (const it of labelItems) {
      c.lineWidth = 3.2; c.strokeStyle = 'rgba(243,232,205,0.92)';
      c.strokeText(it.name, it.lx, it.ly);
      c.fillText(it.name, it.lx, it.ly);
    }
    // River elevation profile inset using the same shared river samples
    const bx = 14, by = 14, bw = 226, bh = 42;
    c.fillStyle = 'rgba(246,237,216,0.92)'; c.fillRect(bx, by, bw, bh);
    c.strokeStyle = '#8b7149'; c.lineWidth = 0.9; c.strokeRect(bx, by, bw, bh);
    c.font = '600 9px Cinzel, serif'; c.fillStyle = '#3b3021';
    c.fillText(`Bruinen fall E→W  ${r0Label()}`, bx + 7, by + 11);
    c.strokeStyle = '#2f7484'; c.lineWidth = 1.8;
    c.beginPath();
    MAP_RIVER.forEach((s, i) => {
      const px = bx + 8 + (i / (MAP_RIVER.length - 1)) * (bw - 16);
      const py = by + 36 - ((s.waterY - rNProfileY()) / (r0ProfileY() - rNProfileY())) * 18;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    });
    c.stroke();
  }
  const [px,py] = project(pos.x,pos.z);
  const dx = Math.sin(aragorn.yaw), dz = Math.cos(aragorn.yaw), s = W > 400 ? 8 : 5;
  c.fillStyle = '#813e21'; c.strokeStyle = '#f7ebc9'; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(px+dx*s,py+dz*s); c.lineTo(px-dx*s-dz*s*0.5,py-dz*s+dx*s*0.5); c.lineTo(px-dx*s+dz*s*0.5,py-dz*s-dx*s*0.5); c.closePath(); c.fill(); c.stroke();
  c.strokeStyle = 'rgba(91,65,34,0.6)'; c.lineWidth = 1.5; c.strokeRect(1,1,W-2,H-2);
  c.restore();
}
const r0ProfileY = () => MAP_RIVER[0].waterY;
const rNProfileY = () => MAP_RIVER[MAP_RIVER.length - 1].waterY;
const r0Label = () => `${MAP_RIVER[0].waterY.toFixed(1)}m → ${MAP_RIVER[MAP_RIVER.length - 1].waterY.toFixed(1)}m`;

function syncMusicBtn() {
  btnMusic.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
  btnMusic.textContent = audio.enabled ? '♪ Music: On' : '♪ Music: Off';
}

async function toggleMusic() {
  await audio.toggle();
  syncMusicBtn();
}

btnMusic.addEventListener('click', toggleMusic);
btnMusicMenu.addEventListener('click', () => {
  const hidden = musicPanel.classList.toggle('hidden');
  btnMusicMenu.setAttribute('aria-expanded', hidden ? 'false' : 'true');
});
document.getElementById('music-vol').addEventListener('input', (e) => audio.setVolume(Number(e.target.value) / 100));

const audioFileInput = document.getElementById('audio-file');
document.getElementById('btn-audio-file').addEventListener('click', () => audioFileInput.click());
audioFileInput.addEventListener('change', async () => {
  const f = audioFileInput.files?.[0];
  if (!f) return;
  try {
    await audio.loadLocalFile(f);
    document.getElementById('music-track-name').textContent = `Track: ${audio.fileName}`;
    syncMusicBtn();
  } catch (err) {
    console.error(err);
    document.getElementById('music-track-name').textContent = 'Playback failed — try mp3 / ogg / wav';
  }
});
document.getElementById('btn-builtin').addEventListener('click', async () => {
  audio.setBuiltinMode();
  document.getElementById('music-track-name').textContent = 'Track: Original elven harp & river echoes';
  if (audio.enabled) await audio.setEnabled(true);
  syncMusicBtn();
});

const STYLE_NAMES = ['Colour Pencil', 'Graphite Pencil', 'Line Art', 'Colour 3D'];
function cycleStyle() {
  sketch.mode = (sketch.mode + 1) % 4;
  document.getElementById('btn-style').textContent = `Style: ${STYLE_NAMES[sketch.mode]}`;
}
document.getElementById('btn-style').addEventListener('click', cycleStyle);
document.getElementById('btn-bird').addEventListener('click', () => toggleBird());
document.getElementById('btn-map').addEventListener('click', (e) => openModal(mapDlg, e.currentTarget));
document.getElementById('btn-help').addEventListener('click', (e) => openModal(helpDlg, e.currentTarget));

document.getElementById('set-hatch').addEventListener('input', (e) => { sketch.uniforms.uHatch.value = Number(e.target.value) / 100; });
document.getElementById('set-edge').addEventListener('input', (e) => { sketch.uniforms.uEdge.value = Number(e.target.value) / 100; });
document.getElementById('set-wobble').addEventListener('input', (e) => { sketch.uniforms.uWobble.value = Number(e.target.value) / 100; });
document.getElementById('set-camsens').addEventListener('input', (e) => { camSens = Number(e.target.value) / 100; });

let quality = 'high';
const qualityLabels = { high: 'Detail: High', ultra: 'Detail: Ultra 10×', balanced: 'Detail: Balanced' };
function setQuality(name) {
  if (!qualityLabels[name]) return quality;
  quality = name;
  const ratio = name === 'ultra' ? Math.min(2, Math.max(1.5, window.devicePixelRatio || 1))
    : name === 'high' ? Math.min(1.5, Math.max(1.25, window.devicePixelRatio || 1)) : 1;
  renderer.setPixelRatio(ratio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  sketch.ss = name === 'ultra' ? Math.sqrt(10) / ratio : name === 'high' ? 1.4 : 1.1;
  sketch.maxPixels = name === 'ultra' ? 34000000 : name === 'high' ? 10000000 : 6000000;
  if (name !== 'balanced' && sun.shadow.mapSize.x !== 2048) {
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  sketch.setSize(window.innerWidth * ratio, window.innerHeight * ratio);
  const btn = document.getElementById('btn-quality');
  btn.innerHTML = `${qualityLabels[name]} <kbd>Q</kbd>`;
  btn.setAttribute('aria-pressed', String(name === 'ultra'));
  btn.title = name === 'ultra' ? 'Ultra · 10× pixel sampling + 4× MSAA. P saves a 10× pixel PNG.' : 'High detail · Q cycles High / Ultra 10× / Balanced';
  adapted = false; lowFpsTime = 0;
  return quality;
}
document.getElementById('btn-quality').addEventListener('click', () => {
  setQuality(quality === 'high' ? 'ultra' : quality === 'ultra' ? 'balanced' : 'high');
});

function savePhoto() {
  const oldRatio = renderer.getPixelRatio(), oldSS = sketch.ss, oldMax = sketch.maxPixels;
  let url;
  try {
    const exportRatio = Math.sqrt(10);
    renderer.setPixelRatio(exportRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    sketch.ss = 1;
    sketch.maxPixels = 40000000;
    sketch.setSize(window.innerWidth * exportRatio, window.innerHeight * exportRatio);
    url = sketch.captureDataURL();
  } finally {
    renderer.setPixelRatio(oldRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    sketch.ss = oldSS; sketch.maxPixels = oldMax;
    sketch.setSize(window.innerWidth * oldRatio, window.innerHeight * oldRatio);
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = `rivendell-coloured-pencil-10x-${Date.now()}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
document.getElementById('btn-photo').addEventListener('click', savePhoto);
document.getElementById('btn-reset').addEventListener('click', () => {
  helpDlg.close();
  teleportToZone(ZONES[0], true);
});

// -------------------------------------------------------------------------
// Input
// -------------------------------------------------------------------------
let dragging = false, panDragging = false, lastX = 0, lastY = 0, dragMoved = 0;

canvas.addEventListener('contextmenu', (e) => { if (birdMode) e.preventDefault(); });
canvas.addEventListener('pointerdown', (e) => {
  if ((e.button !== 0 && !(birdMode && e.button === 2)) || mapDlg.open || helpDlg.open) return;
  if (birdMode && e.button === 2) {
    panDragging = true;
    lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  musicPanel.classList.add('hidden');
  btnMusicMenu.setAttribute('aria-expanded', 'false');
  if (document.pointerLockElement === canvas) {
    if (aragorn.swordDrawn) aragorn.attack();
    return;
  }
  dragging = true;
  lastX = e.clientX; lastY = e.clientY; dragMoved = 0;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  const k = 0.0034 * camSens;
  if (birdMode && (dragging || panDragging)) {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    if (panDragging) {
      const speed = 0.1 * (birdDist / 160);
      birdTarget.x += (-Math.cos(birdYaw) * dx - Math.sin(birdYaw) * dy) * speed;
      birdTarget.z += (Math.sin(birdYaw) * dx - Math.cos(birdYaw) * dy) * speed;
      birdTarget.x = THREE.MathUtils.clamp(birdTarget.x, -560, 560);
      birdTarget.z = THREE.MathUtils.clamp(birdTarget.z, -560, 560);
    } else {
      birdYaw -= dx * 0.005 * camSens;
      birdPitch = THREE.MathUtils.clamp(birdPitch - dy * 0.004 * camSens, 0.10, 1.47);
    }
    updateBirdCamera(0, true);
  } else if (document.pointerLockElement === canvas) {
    camYaw -= e.movementX * k;
    camPitch = Math.max(-0.32, Math.min(1.25, camPitch - e.movementY * k * 0.85));
  } else if (dragging) {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY; dragMoved += Math.abs(dx) + Math.abs(dy);
    camYaw -= dx * 0.0052 * camSens;
    camPitch = Math.max(-0.32, Math.min(1.25, camPitch - dy * 0.0042 * camSens));
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (panDragging) panDragging = false;
  if (dragging) {
    dragging = false;
    if (!birdMode && dragMoved < 5 && document.pointerLockElement !== canvas) {
      try {
        const p = canvas.requestPointerLock?.();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  }
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
});

canvas.addEventListener('pointercancel', () => { dragging = false; panDragging = false; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (birdMode) {
    birdDist = THREE.MathUtils.clamp(birdDist * Math.exp(e.deltaY * 0.0011), 35, 950);
    updateBirdCamera(0, true);
  } else {
    targetDist = Math.max(1.4, Math.min(26, targetDist * (1 + e.deltaY * 0.0011)));
  }
}, { passive: false });

const reticle = document.getElementById('reticle');
document.addEventListener('pointerlockchange', () => {
  reticle.classList.toggle('on', document.pointerLockElement === canvas);
  keys.clear();
});

window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.code === 'KeyM' && mapDlg.open) { mapDlg.close(); return; }
  if (e.code === 'KeyH' && helpDlg.open) { helpDlg.close(); return; }
  if (mapDlg.open || helpDlg.open) return;

  if (!e.repeat) {
    switch (e.code) {
      case 'KeyB': toggleMusic(); return;
      case 'KeyC': toggleBird(); return;
      case 'KeyV': cycleStyle(); return;
      case 'KeyQ': setQuality(quality === 'high' ? 'ultra' : quality === 'ultra' ? 'balanced' : 'high'); return;
      case 'KeyM': openModal(mapDlg, document.getElementById('btn-map')); return;
      case 'KeyH': openModal(helpDlg, document.getElementById('btn-help')); return;
      case 'KeyE': interact(); return;
      case 'KeyF': {
        if (birdMode) return;
        const drawn = aragorn.toggleSword();
        document.getElementById('weapon-state').textContent = drawn ? 'Andúril drawn · Click or G' : 'Andúril sheathed';
        return;
      }
      case 'KeyG': if (!birdMode) aragorn.attack(); return;
      case 'KeyP': savePhoto(); return;
      case 'Escape':
        closeNpcDialog();
        musicPanel.classList.add('hidden');
        btnMusicMenu.setAttribute('aria-expanded', 'false');
        return;
      default: break;
    }
  }

  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
    e.preventDefault();
    keys.add(e.code);
  }
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); dragging = false; panDragging = false; });
window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  sketch.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());
});

// -------------------------------------------------------------------------
// Parchment minimap (English labels)
// -------------------------------------------------------------------------
const miniCanvas = document.getElementById('minimap');
const mctx = miniCanvas.getContext('2d');
const baseMap = document.createElement('canvas');
baseMap.width = 230; baseMap.height = 230;
const MINI_S = 1.06;
const w2m = (wx, wz) => [115 + (wx - 6) * MINI_S, 115 + (wz + 9) * MINI_S];
const MINI_LABEL_SPECS = [];

{
  const c = baseMap.getContext('2d');
  c.fillStyle = '#efe4cb';
  c.fillRect(0, 0, 230, 230);

  // Mountain contour flourishes
  c.strokeStyle = 'rgba(110,92,62,0.3)';
  c.lineWidth = 1;
  for (let r = 12; r < 120; r += 13) {
    c.beginPath();
    for (let i = 0; i <= 36; i++) {
      const a = Math.PI + (i / 36) * Math.PI;
      const x = 115 + Math.cos(a) * r * 1.25 + Math.sin(i * 3 + r) * 1.5;
      const y = 38 + Math.sin(a) * -r * 0.22 + Math.cos(i * 2) * 1.4;
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
  }

  // Shared graph river, tributaries and pools (same samples as world overview)
  drawWatercoursesOnMap(c, w2m, MINI_S);

  // Palace spur rock outline (sample contour via grid marching squares-lite: draw rounded blobs)
  c.fillStyle = '#dccbae';
  c.strokeStyle = '#5c4932'; c.lineWidth = 1.3;
  const blob = (x, z, rx, rz) => {
    const [mx, my] = w2m(x, z);
    c.beginPath(); c.ellipse(mx, my, rx * MINI_S, rz * MINI_S, 0, 0, Math.PI * 2);
    c.fill(); c.stroke();
  };
  blob(-10, -30, 28, 22);
  blob(9, -11, 23, 18);
  blob(-14, -11, 12, 11);
  blob(0, 8, 18, 10);
  blob(28, 1, 7, 10);

  // Buildings footprints in terracotta tint
  const drawFoot = (x0, z0, w, d, label, color = '#d89872') => {
    const [mx, my] = w2m(x0, z0);
    c.fillStyle = color;
    c.fillRect(mx, my, w * MINI_S, d * MINI_S);
    c.strokeStyle = '#4b3422'; c.lineWidth = 1.2;
    c.strokeRect(mx, my, w * MINI_S, d * MINI_S);
    if (label) MINI_LABEL_SPECS.push({ text: label, ax: mx + w * MINI_S / 2, ay: my + d * MINI_S / 2 });
  };

  // South bridge & East bridge rectangles
  drawFoot(-3.6, 14.2, 7.2, 31.8, '', '#cbb594');
  drawFoot(31.5, 1, 16.5, 6, '', '#cbb594');
  drawFoot(0, -2, 36, 16, '', '#dccbb0');
  drawFoot(-22, -20, 18, 18, 'Fire');
  drawFoot(-4, -22, 24, 20, 'Hall');
  drawFoot(-30.5, -38.5, 11, 11, '', '#c99574');
  drawFoot(20, -15.2, 30, 6.4, 'Gallery', '#e0b18d');
  drawFoot(53, -7, 14, 12, 'Forge', '#c98c68');
  drawFoot(23.7, 6.9, 7.0, 4.6, '', '#e3c19e');

  // Council ring circle
  {
    const [mx, my] = w2m(4, -37);
    c.beginPath(); c.arc(mx, my, 7.4 * MINI_S, 0, Math.PI * 2);
    c.fillStyle = '#eadcc2'; c.fill(); c.stroke();
    MINI_LABEL_SPECS.push({ text: 'Council', ax: mx, ay: my });
  }
  // Real zone gazebo circles from ZONES metadata (lower pavilion and bridge gazebo)
  for (const id of ['gazebo', 'bridge_gazebo']) {
    const gz = ZONES.find(z => z.id === id);
    if (!gz?.circle) continue;
    const [mx, my] = w2m(gz.circle[0], gz.circle[1]);
    c.beginPath(); c.arc(mx, my, gz.circle[2] * MINI_S, 0, Math.PI * 2);
    c.fillStyle = 'rgba(239,230,208,0.85)'; c.fill(); c.stroke();
  }
  void spurSDF;

  // Frame & compass rose
  c.strokeStyle = '#3c2e1c'; c.lineWidth = 2; c.strokeRect(3, 3, 224, 224);
  c.beginPath();
  c.moveTo(212, 28); c.lineTo(212, 11); c.lineTo(208, 16);
  c.moveTo(212, 11); c.lineTo(216, 16);
  c.stroke();
  c.font = '700 10px Cinzel, serif';
  c.fillText('N', 212, 40);
}

const MINI_LABEL_FONT = '700 9px Cinzel, Georgia, serif';
const MINI_MARKERS = ZONES.map((z) => {
  const [x, y] = w2m(z.spawn[0], z.spawn[2]);
  return { id: z.id, x, y, r: 2.5 };
});

const MINI_LABEL_LAYOUT = (() => {
  const newZoneLabels = [['bilbo_room', 'Bilbo'], ['high_garden', 'Garden'], ['east_porch', 'Porch']]
    .map(([id, text]) => {
      const z = ZONES.find(zz => zz.id === id);
      if (!z) return null;
      const [ax, ay] = w2m(z.spawn[0], z.spawn[2]);
      return { text, ax, ay };
    }).filter(Boolean);
  const specs = [...newZoneLabels, ...MINI_LABEL_SPECS];
  const c = baseMap.getContext('2d');
  c.font = MINI_LABEL_FONT;
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  const compassBox = { x: 198, y: 8, w: 28, h: 36 };
  const rectsOverlap = (a, b, gap = 0) => !(a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y);
  const placed = [];
  const layout = [];
  for (const s of specs) {
    const w = Math.ceil(c.measureText(s.text).width) + 1, h = 10;
    const fits = (box) => {
      if (box.x < 6 || box.y < 6 || box.x + box.w > 224 || box.y + box.h > 224) return false;
      if (rectsOverlap(box, compassBox, 1)) return false;
      if (placed.some(p => rectsOverlap(box, p, 2))) return false;
      for (const mk of MINI_MARKERS) {
        const nx = Math.max(box.x, Math.min(box.x + box.w, mk.x));
        const ny = Math.max(box.y, Math.min(box.y + box.h, mk.y));
        if (Math.hypot(mk.x - nx, mk.y - ny) < 3.8) return false;
      }
      return true;
    };
    const candidates = [
      [-w / 2, 12], [-w / 2, -21], [9, -5], [-w - 9, -5], [-w / 2, -32], [-w / 2, 22],
      [18, -16], [-w - 20, -16], [18, 8], [-w - 20, 8], [-w / 2, -44], [-w / 2, 34],
      [28, -26], [-w - 30, -26], [28, 18], [-w - 30, 18],
    ].map(([ox, oy]) => ({ x: s.ax + ox, y: s.ay + oy, w, h }));
    for (let r = 14; r <= 110; r += 7) {
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        candidates.push({ x: s.ax + Math.cos(a) * r - w / 2, y: s.ay + Math.sin(a) * r * 0.75 - h / 2, w, h });
      }
    }
    const chosen = candidates.find(fits);
    if (chosen) {
      placed.push(chosen);
      layout.push({ text: s.text, x: chosen.x, y: chosen.y, w: chosen.w, h: chosen.h, ax: s.ax, ay: s.ay });
    }
  }
  return layout;
})();

function compassText() {
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  const ang = Math.atan2(fx, -fz) * 180 / Math.PI;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  const idx = Math.round(((ang % 360) + 360) % 360 / 45) % 8;
  return `${dirs[idx]} ${arrows[idx]}`;
}

function drawMinimap() {
  if (Math.hypot(pos.x, pos.z + 15) > 165) { drawWorldOverview(miniCanvas); return; }
  mctx.drawImage(baseMap, 0, 0);
  mctx.strokeStyle = 'rgba(74,56,30,0.42)'; mctx.lineWidth = 0.8;
  for (const l of MINI_LABEL_LAYOUT) {
    const nx = Math.max(l.x, Math.min(l.x + l.w, l.ax)), ny = Math.max(l.y, Math.min(l.y + l.h, l.ay));
    if (Math.hypot(l.ax - nx, l.ay - ny) > 5) {
      mctx.beginPath(); mctx.moveTo(l.ax, l.ay); mctx.lineTo(nx, ny); mctx.stroke();
    }
  }
  for (const mk of MINI_MARKERS) {
    if (mk.x < 4 || mk.x > 226 || mk.y < 4 || mk.y > 226) continue;
    if (visited.has(mk.id)) {
      mctx.fillStyle = '#a2672d';
      mctx.beginPath(); mctx.arc(mk.x, mk.y, 2.2, 0, Math.PI * 2); mctx.fill();
    } else {
      mctx.strokeStyle = 'rgba(70,48,24,0.78)'; mctx.lineWidth = 1.0;
      mctx.beginPath(); mctx.arc(mk.x, mk.y, 1.9, 0, Math.PI * 2); mctx.stroke();
    }
  }
  mctx.font = MINI_LABEL_FONT; mctx.textAlign = 'left'; mctx.textBaseline = 'alphabetic';
  for (const l of MINI_LABEL_LAYOUT) {
    const ly = l.y + l.h - 2;
    mctx.lineWidth = 2.0; mctx.strokeStyle = 'rgba(243,233,209,0.9)';
    mctx.strokeText(l.text, l.x, ly);
    mctx.fillStyle = '#24180c';
    mctx.fillText(l.text, l.x, ly);
  }
  const [px, py] = w2m(pos.x, pos.z);
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  mctx.strokeStyle = 'rgba(50,35,20,0.5)'; mctx.lineWidth = 1.2;
  mctx.beginPath();
  mctx.moveTo(px, py); mctx.lineTo(px + fx * 18 - fz * 9, py + fz * 18 + fx * 9);
  mctx.moveTo(px, py); mctx.lineTo(px + fx * 18 + fz * 9, py + fz * 18 - fx * 9);
  mctx.stroke();
  const dx = Math.sin(aragorn.yaw), dz = Math.cos(aragorn.yaw);
  mctx.fillStyle = '#7a3b18'; mctx.strokeStyle = '#fff4d6'; mctx.lineWidth = 1.5;
  mctx.beginPath();
  mctx.moveTo(px + dx * 8, py + dz * 8);
  mctx.lineTo(px - dx * 5 - dz * 5, py - dz * 5 + dx * 5);
  mctx.lineTo(px - dx * 2, py - dz * 2);
  mctx.lineTo(px - dx * 5 + dz * 5, py - dz * 5 - dx * 5);
  mctx.closePath(); mctx.fill(); mctx.stroke();
}

// -------------------------------------------------------------------------
// Main loop & debug API
// -------------------------------------------------------------------------
const weaponStateEl = document.getElementById('weapon-state');
const posStateEl = document.getElementById('pos-state');
const fpsStateEl = document.getElementById('fps-state');
const compassLabel = document.getElementById('compass-label');

function updateHudText() {
  posStateEl.textContent = `Explored ${visited.size}/${ZONES.length}`;
  weaponStateEl.textContent = aragorn.swordDrawn ? 'Andúril drawn · Click or G' : 'Andúril sheathed';
  compassLabel.textContent = compassText();

  const near = birdMode ? null : npcs.findNearest(pos, 3.9);
  const poi = near || birdMode ? null : nearestPoi();
  if (near) {
    interactPromptEl.textContent = `E · Speak with ${near.nameEn}（交谈）`;
    interactPromptEl.classList.remove('hidden');
  } else if (poi) {
    const names = { ring: 'Inspect the One Ring（查看魔戒）', narsil: 'Inspect Narsil（查看纳熙尔碎片）', forge: 'Inspect the Forge（查看锻造台）' };
    interactPromptEl.textContent = `E · ${names[poi.kind]}`;
    interactPromptEl.classList.remove('hidden');
  } else {
    interactPromptEl.classList.add('hidden');
  }
}

let zoneTimer = 0, hudTimer = 0, fpsAccum = 0, fpsFrames = 0, fpsValue = 60, lowFpsTime = 0, adapted = false;
let lastTime = performance.now(), simTime = 0, paused = false;

function frame(now) {
  if (paused) { lastTime = now; requestAnimationFrame(frame); return; }
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.25, Math.max(0.001, rawDt));
  simTime += dt;

  let rem = dt;
  while (rem > 1e-5) { const h = Math.min(1 / 60, rem); stepPlayer(h); rem -= h; }
  updateCamera(Math.min(dt, 0.05), false);

  world.update(simTime, dt, pos, camera);
  npcs.update(dt, simTime, pos, camera, window.innerWidth, window.innerHeight, false);

  if (activeNpc && !npcDialogEl.classList.contains('hidden')) {
    dialogTimer -= dt;
    if (dialogTimer <= 0) closeNpcDialog();
  }

  zoneTimer += dt;
  if (zoneTimer > 0.25) { zoneTimer = 0; updateZone(true); }
  waterProxTimer += dt;
  if (waterProxTimer > 0.12) { waterProxTimer = 0; updateWaterProximity(); }

  hudTimer += dt;
  if (hudTimer > 0.1) {
    hudTimer = 0;
    drawMinimap();
    updateHudText();
    fpsStateEl.textContent = `${fpsValue.toFixed(0)} fps`;
  }

  fpsAccum += rawDt; fpsFrames++;
  if (fpsAccum >= 1.0) {
    fpsValue = fpsFrames / fpsAccum;
    fpsAccum = 0; fpsFrames = 0;
    if (fpsValue < 22) lowFpsTime++; else lowFpsTime = 0;
    if (quality === 'balanced' && lowFpsTime >= 3 && !adapted) {
      adapted = true;
      sketch.ss = 0.9;
      sketch.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }

  sketch.render();
  renderedFrames++;
  if (!openingShown && renderedFrames >= 2) {
    openingShown = true;
    loaderEl.classList.add('done');
    runeReveal.show({
      tengwar: 'Imladris',
      title: 'Rivendell',
      sub: '幽谷 · 大海以东最后安居之家',
      lore: '“In all the days of the Third Age, after the fall of Gil-galad, Master Elrond abode in Imladris…” — The Silmarillion',
      hold: 6600,
    });
  }
  requestAnimationFrame(frame);
}

let renderedFrames = 0;
let openingShown = false;
setQuality('high');
requestAnimationFrame(frame);

window.__RIVENDELL__ = {
  THREE, scene, camera, renderer, sketch, physics, aragorn, pos, keys, zones: ZONES, npcs, audio, runeReveal, world,
  teleportById: (id) => {
    const z = ZONES.find(zz => zz.id === id);
    if (z) teleportToZone(z, false);
    return !!z;
  },
  setCamera: (yaw, pitch, dist) => { camYaw = yaw; camPitch = pitch; if (dist) targetDist = dist; updateCamera(1, true); },
  setPaused: (p) => { paused = p; },
  toggleBird,
  setQuality,
  getMapModel,
  drawMaps: () => { drawWorldOverview(); drawMinimap(); },
  setBirdCamera: (yaw = birdYaw, pitch = birdPitch, dist = birdDist, target = null) => {
    if (!birdMode) toggleBird(true);
    birdYaw = yaw; birdPitch = THREE.MathUtils.clamp(pitch, 0.10, 1.47); birdDist = THREE.MathUtils.clamp(dist, 35, 950);
    if (target) birdTarget.set(target[0], target[1], target[2]);
    updateBirdCamera(1, true);
  },
  renderNow: () => {
    updateZone(false);
    drawMinimap();
    updateHudText();
    npcs.updateLabels(camera, window.innerWidth, window.innerHeight);
    world.update(simTime, 0, pos, camera);
    fpsStateEl.textContent = `${fpsValue.toFixed(0)} fps`;
    sketch.render();
  },
  placeCamera: (playerArr, camArr, lookArr) => {
    pos.set(playerArr[0], playerArr[1], playerArr[2]);
    const sup = physics.supportAt(pos.x, pos.z, pos.y + 1.5, 2.0);
    pos.y = Math.max(pos.y, sup);
    aragorn.root.position.copy(pos);
    aragorn.root.rotation.y = aragorn.yaw;
    camera.position.set(camArr[0], camArr[1], camArr[2]);
    camera.lookAt(lookArr[0], lookArr[1], lookArr[2]);
    npcs.update(0.016, simTime, pos, camera, window.innerWidth, window.innerHeight, true);
    window.__RIVENDELL__.renderNow();
  },
  talkToNpc: (id) => {
    const npc = npcs.npcs.find(n => n.id === id);
    if (!npc) return false;
    openNpcDialog(npc);
    return true;
  },
  closeDialog: closeNpcDialog,
  interact,
  step: (dt = 1 / 60, n = 1) => {
    for (let i = 0; i < n; i++) { simTime += dt; stepPlayer(dt); npcs.update(dt, simTime, pos, camera, 1280, 720, true); }
    updateCamera(dt, true);
    updateZone(false);
  },
  getState: () => ({
    pos: [pos.x, pos.y, pos.z],
    zone: currentZone?.id || null,
    visited: visited.size,
    onGround, mode: sketch.mode, view: birdMode ? 'bird' : 'explore', transitioning: !!viewTransition, birdDist, birdYaw, birdPitch, music: audio.enabled,
    waterDistance: lastWaterDistance, ambienceGain: audio.ambBus?.gain?.value ?? 0,
    nearNpc: npcs.findNearest(pos, 3.9)?.id || null,
    dialogOpen: !npcDialogEl.classList.contains('hidden'),
    runeActive: document.getElementById('rune-stage').classList.contains('active'),
    fps: fpsValue, passStats: sketch.lastStats || null,
    quality, sampleRatio: sketch.rtColor.width * sketch.rtColor.height / (window.innerWidth * window.innerHeight), samples: sketch.rtColor.samples,
    cameraFar: camera.far, fogDensity: scene.fog.density ?? 0, fogNear: scene.fog.near ?? null, fogFar: scene.fog.far ?? null,
    terrainMatched: !!physics.groundSampler,
    playableRadius: world.landscape.stats.playableRadius, terrainRadius: world.landscape.stats.terrainRadius,
    worldAreaKm2: Math.PI * world.landscape.stats.playableRadius ** 2 / 1000000,
    forestInstances: world.landscape.stats.forestInstances,
    exportSize: [Math.round(window.innerWidth * Math.sqrt(10)), Math.round(window.innerHeight * Math.sqrt(10))],
  }),
};
