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
import { MORDOR_ZONES, BIRD_PRESETS } from './mordor-zones.js';
import { MINAS_TIRITH_ZONES, GONDOR_BIRD_PRESET } from './minas-tirith-zones.js';
import {
  MT as MT_CITY, tierRin as mtTierRin, anduinCenterX, anduinWaterY, inMinasTirithRect,
  RAMMAS_LOOP, GONDOR_EAST_LINK,
} from './minas-tirith-geo.js';
import {
  MORDOR_RECT, MORANNON, BARAD_DUR, ORODRUIN, SAMMATH, MORDOR_CENTRE, nurnenLake,
  TRAIL_ROUTES, SOUTH_MEADOW_APPROACH, MORDOR_LAVA_FLOWS, MORDOR_MARSH_POOLS,
  mordorAtmosphere, mordorWaterAt, lavaAt, mordorDomainAt,
} from './mordor-geo.js';
import { CombatManager } from './combat.js';
import { Aragorn } from './aragorn.js';
import { Gandalf } from './gandalf.js';
import { PartyManager } from './party.js';
import { RivendellAudio } from './audio.js';
import { NPCManager } from './npcs.js';
import { RuneReveal, tengwarHeaderSVG } from './runes.js';
import { NormalDetailController, computeExportProfile } from './render-optimization.js';
import { chooseCameraBoom } from './camera-collision.js';

const ALL_ZONES = [...ZONES, ...MORDOR_ZONES, ...MINAS_TIRITH_ZONES];
const ALL_BIRD_PRESETS = [...BIRD_PRESETS, GONDOR_BIRD_PRESET];
const MORDOR_ID_SET = new Set(MORDOR_ZONES.map(z => z.id));

const app = document.getElementById('app');
const loaderEl = document.getElementById('loader');

const renderer = new THREE.WebGLRenderer({
  antialias: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4e6c9);
scene.fog = new THREE.Fog(0xb9c9c7, 260, 4600);

const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 16000);

// Warm golden-hour sun + cool sky fill + soft green bounce (rich coloured pencil palette)
const hemi = new THREE.HemisphereLight(0xfff5e0, 0x748d5e, 1.24);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffd9a3, 1.95);
sun.position.set(-85, 108, 72);
sun.target.position.set(0, 8, -12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -76;
sun.shadow.camera.right = 76;
sun.shadow.camera.top = 78;
sun.shadow.camera.bottom = -78;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 320;
sun.shadow.camera.updateProjectionMatrix();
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
const world = buildWorld(scene, M, physics, T);
let aragorn = new Aragorn(T, scene);
const aragornInitialRig = aragorn;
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
let curAsh = 0, curMarsh = 0, curMorgul = 0, curGondor = 0, atmosphereSnap = true;
let toastTimer = null, toastEl = null;

function isAnyModalOpen() {
  return !!document.querySelector('dialog[open]');
}

function showToast(text) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'game-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:22;pointer-events:none;padding:7px 16px;background:rgba(24,18,12,0.88);color:#ffe2a4;border:1px solid rgba(231,196,122,0.8);border-radius:3px;font:600 12.5px Cinzel,serif;letter-spacing:0.5px;opacity:0;transition:opacity 0.25s ease;text-align:center;max-width:80vw;';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.style.opacity = '1';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (toastEl) toastEl.style.opacity = '0'; }, 3800);
}

const combat = new CombatManager({
  scene, physics, aragorn, runeReveal, audio, playerPos: pos,
  hooks: {
    onPlayerRespawn: () => {
      vy = 0; horizVX = 0; horizVZ = 0; onGround = true;
      aragorn.yaw = camYaw + Math.PI;
      aragorn.root.position.copy(pos);
      aragorn.root.rotation.y = aragorn.yaw;
      snapCamera();
      runeReveal.show({
        variant: 'elven', tengwar: 'Estel', title: 'Renewed Hope', sub: '重整旗鼓 · 希望重燃',
        lore: 'You rise again — liberated camps keep their White Tree banners and remain safe havens.（你已重整旗鼓：已解放的白树旗帜营地仍是安全港。）',
        hold: 3400,
      });
    },
    onCampLiberated: (c) => {
      runeReveal.show({
        variant: 'liberation', tengwar: 'White Tree', title: 'Camp Liberated', sub: `${c.nameEn} · ${c.nameZh}`,
        lore: `The Red Eye standard has fallen. Max HP increased (+10) and this camp is now your respawn haven.（魔眼旗帜倒下：生命上限 +10，此地成为你的重生营地。）`,
        hold: 5000,
      });
      refreshMapCards();
    },
    onKillHeal: (info) => {
      const el = document.getElementById('heal-float');
      const vig = document.getElementById('heal-vignette');
      const hpFill = document.getElementById('hp-fill');
      if (el) {
        el.textContent = `+${Math.max(1, Math.round(info.gained || info.amount))} HP`;
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
        clearTimeout(el._hideTimer);
        el._hideTimer = setTimeout(() => el.classList.remove('pop'), 1000);
      }
      if (vig) {
        vig.classList.add('active');
        clearTimeout(vig._t);
        vig._t = setTimeout(() => vig.classList.remove('active'), 100);
      }
      if (hpFill) {
        hpFill.classList.add('heal-glow');
        clearTimeout(hpFill._t);
        hpFill._t = setTimeout(() => hpFill.classList.remove('heal-glow'), 480);
      }
    },
    onToast: (text) => showToast(text),
  },
});

const gandalfRig = new Gandalf(T, scene);
gandalfRig.root.visible = false;
const party = new PartyManager({
  scene, physics, combat, pos,
  rigs: { aragorn: aragornInitialRig, gandalf: gandalfRig },
  onSwapRig: (rig, kind) => {
    aragorn = rig;
    combat.aragorn = rig;
    if (window.__RIVENDELL__) window.__RIVENDELL__.aragorn = rig;
  },
  onNotify: (text) => showToast(text),
  onStateChange: () => syncPartyUI(),
});
combat.hooks.onAllyDamage = (...args) => party.onAllyDamage(...args);
combat.hooks.onAllyKillHeal = (...args) => party.onAllyKillHeal(...args);
world.gondor?.setAllyPos?.(() => party.companionPosForGates());
window.__partyRef = party;
window.__party = party;

const HINT_L1_ARAGORN = '<kbd>G</kbd>Combo <kbd>R</kbd>Heavy <kbd>RMB</kbd>Guard/Parry';
const HINT_L2_ARAGORN = '<kbd>G×2→R</kbd>Cleave <kbd>R→G</kbd>Torch <kbd>X→G</kbd>Lunge';
const HINT_L1_GANDALF = '<kbd>G</kbd>Bolt <kbd>R</kbd>Anor Wave <kbd>RMB</kbd>Ward/Parry';
const HINT_L2_GANDALF = '<kbd>G→R</kbd>Surge <kbd>X→G</kbd>Glamdring <kbd>F</kbd>Radiance';

function syncPartyUI() {
  const isG = party.activeKind === 'gandalf';
  const nameEl = document.getElementById('hero-name-label');
  const roleEl = document.getElementById('hero-role-label');
  if (nameEl) nameEl.textContent = isG ? 'Gandalf' : 'Aragorn';
  if (roleEl) roleEl.textContent = isG ? 'White Wizard · 白袍巫师' : 'Ranger of the North · 游侠';
  const btnSw = document.getElementById('btn-hero-switch');
  if (btnSw) btnSw.innerHTML = `Hero: ${isG ? 'Aragorn' : 'Gandalf'} <kbd>K</kbd>`;
  const btnDuo = document.getElementById('btn-duo-mode');
  if (btnDuo) {
    btnDuo.setAttribute('aria-pressed', String(party.duo));
    btnDuo.classList.toggle('active', party.duo);
    btnDuo.innerHTML = party.duo ? `Duo: ON <kbd>Y</kbd>` : `Duo <kbd>Y</kbd>`;
  }
  const btnP2 = document.getElementById('btn-p2-human');
  if (btnP2) {
    btnP2.setAttribute('aria-pressed', String(party.p2Human));
    btnP2.classList.toggle('active', party.p2Human);
    btnP2.innerHTML = party.p2Human ? `P2: Keys <kbd>J</kbd>` : `P2: AI <kbd>J</kbd>`;
  }
  const allyStrip = document.getElementById('ally-strip');
  if (allyStrip) allyStrip.classList.toggle('hidden', !party.duo);
  const h1 = document.getElementById('hint-line-1'), h2 = document.getElementById('hint-line-2');
  if (h1) h1.innerHTML = isG ? HINT_L1_GANDALF : HINT_L1_ARAGORN;
  if (h2) h2.innerHTML = isG ? HINT_L2_GANDALF : HINT_L2_ARAGORN;
  const hp2 = document.getElementById('hint-p2-line');
  if (hp2) {
    hp2.classList.toggle('hidden', !party.p2Human);
    hp2.innerHTML = '<kbd>↑↓←→</kbd>P2 <kbd>Enter</kbd>Atk <kbd>RShift</kbd>Hvy <kbd>.</kbd>Ward <kbd>/</kbd>Roll';
  }
  const ws = document.getElementById('weapon-state');
  if (ws) {
    ws.textContent = isG
      ? (aragorn.beaconOn ? 'Gandalf · Staff Radiance ON (F)' : 'Gandalf · G Light Bolt / R Flame of Anor')
      : (aragorn.swordDrawn ? 'Andúril · G Combo / R Heavy' : 'Andúril sheathed (F)');
  }
}

document.getElementById('btn-hero-switch')?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!birdMode) party.switchHero();
});
document.getElementById('btn-duo-mode')?.addEventListener('click', (e) => {
  e.stopPropagation();
  party.toggleDuo();
});
document.getElementById('btn-p2-human')?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!birdMode) party.toggleP2Human();
});

function clampBirdTargetBounds() {
  birdTarget.x = THREE.MathUtils.clamp(birdTarget.x, -900, 2150);
  birdTarget.z = THREE.MathUtils.clamp(birdTarget.z, -700, 2500);
}

function applyBirdPreset(id, instant = false) {
  const p = ALL_BIRD_PRESETS.find(pp => pp.id === id);
  if (!p) return false;
  document.querySelectorAll('[data-bird-preset]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.birdPreset === id);
  });
  if (!birdMode) {
    birdYaw = p.yaw; birdPitch = p.pitch; birdDist = p.dist;
    birdTarget.set(p.target[0], p.target[1], p.target[2]);
    toggleBird(true);
    if (instant) { viewTransition = null; updateBirdCamera(1, true); }
    return true;
  }
  const fromPos = camera.position.clone();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const fromLook = fromPos.clone().addScaledVector(dir, Math.min(120, birdDist * 0.4));
  birdYaw = p.yaw; birdPitch = p.pitch; birdDist = p.dist;
  birdTarget.set(p.target[0], p.target[1], p.target[2]);
  if (instant) {
    viewTransition = null;
    updateBirdCamera(1, true);
  } else {
    viewTransition = { fromPos, fromLook, fromFov: camera.fov, t: 0 };
  }
  return true;
}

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
  clampBirdTargetBounds();
  const pose = birdCameraPose();
  let birdLift = 0;
  while (birdLift < 480 && physics.cameraPointBlocked(pose.position.x, pose.position.y, pose.position.z, 1.0)) {
    pose.position.y += 24;
    birdLift += 24;
  }
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
}

function toggleBird(force) {
  const enabled = typeof force === 'boolean' ? force : !birdMode;
  if (enabled === birdMode) return;
  if (combat) combat.resetTechniqueChain();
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
  party.syncVisibility(birdMode);
  if (combat) {
    combat.setBlock(false);
    combat.lockTarget = null;
  }
  if (birdMode) {
    runeReveal.clear();
    updateBirdHintTitle();
  }
  updateDistanceCulling();
}

function updateBirdHintTitle() {
  const tEl = document.getElementById('bird-title'), sEl = document.getElementById('bird-subtitle');
  if (!tEl || !sEl) return;
  if (inMinasTirithRect(birdTarget.x, birdTarget.z)) {
    applyBrandRealm('gondor');
    tEl.textContent = 'Minas Tirith · The White City';
    sEl.textContent = '米那斯提利斯七层白城 · 明多陆安与安都因 · GONDOR';
  } else if (Math.abs(birdTarget.x - 768) < 25 && Math.abs(birdTarget.z - 428) < 25) {
    applyBrandRealm('wilderland');
    tEl.textContent = 'Two Realms · Imladris to Mordor';
    sEl.textContent = '两境同框 · 自幽谷至魔多 · TWO REALMS PANORAMA';
  } else if (birdTarget.x > 750 && birdTarget.z > 650) {
    applyBrandRealm(mordorAtmosphere(birdTarget.x, birdTarget.z).morgul > 0.35 ? 'morgul' : 'mordor');
    tEl.textContent = 'Mordor · Land of Shadow';
    sEl.textContent = '魔多 · 黑土地与魔眼之地 · CINEMATIC MORDOR';
  } else if (birdTarget.x + birdTarget.z > 320) {
    applyBrandRealm('wilderland');
    tEl.textContent = 'The Road to Mordor';
    sEl.textContent = '东南远征走廊 · THE SOUTHEAST CORRIDOR';
  } else {
    applyBrandRealm('rivendell');
    tEl.textContent = 'The Valley of Imladris';
    sEl.textContent = '瑞文戴尔 · 电影式鸟瞰 · CINEMATIC OVERLOOK';
  }
}

let mapDlg = document.getElementById('map-modal');
let helpDlg = document.getElementById('help-modal');

// Local water surface for player safety: actual graph water footprints (streams, pools, river edges) only,
// so dry rock shelves between waterfall ledges are never treated as deep water.
function localWaterLevel(x, z) {
  if (inMinasTirithRect(x, z) && Math.abs(x - anduinCenterX(z)) <= MT_CITY.anduinHalfW + 1.5) return anduinWaterY(z);
  const w = waterSurfaceAt(x, z);
  if (w !== null) return w;
  const mw = mordorWaterAt(x, z);
  return mw !== null ? mw : null;
}

const cameraGoal = new THREE.Vector3();
function cameraWaterBlock(x, y, z) {
  const water = localWaterLevel(x, z);
  return water !== null && y < water + 0.7;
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
  const lockInfo = combat?.getLockTargetInfo?.();
  if (!instant && lockInfo && !dragging) {
    const desiredYaw = Math.atan2(pos.x - lockInfo.x, pos.z - lockInfo.z);
    let diff = desiredYaw - camYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    camYaw += diff * Math.min(1, dt * 3.2);
  }

  const inInterior = currentZone?.id === 'sammath_naur' || currentZone?.id === 'barad_dur_halls' || currentZone?.id === 'shelob_lair';
  if (inInterior) camPitch = THREE.MathUtils.clamp(camPitch, -0.24, 0.52);

  const goalTarget = new THREE.Vector3(pos.x, pos.y + 1.68, pos.z);
  if (instant) smoothTarget.copy(goalTarget);
  else smoothTarget.lerp(goalTarget, Math.min(1, dt * 14));

  targetDist = Math.max(1.4, Math.min(inInterior ? 18 : 26, targetDist));
  camDist += (targetDist - camDist) * (instant ? 1 : Math.min(1, dt * 10));

  const boom = chooseCameraBoom(physics, smoothTarget, camYaw, camPitch, camDist, 0.32, cameraWaterBlock, cameraGoal, goalTarget);
  smoothTarget.copy(boom.pivot);
  camera.position.copy(boom.position);
  aragorn.root.visible = !birdMode && boom.distance >= 0.85;
  camera.lookAt(boom.pivot.x, boom.pivot.y + 0.05, boom.pivot.z);
}

function snapCamera() {
  smoothTarget.set(pos.x, pos.y + 1.68, pos.z);
  updateCamera(1, true);
}

function stepPlayer(dt) {
  aragorn.combatPaused = isAnyModalOpen() || !!activeNpc;
  if (birdMode) { aragorn.combatPaused = false; aragorn.update(dt, 0, false, onGround); return; }
  const anyDialog = isAnyModalOpen() || combat.playerDownTimer > 0;
  let ix = 0, iz = 0;
  if (!anyDialog) {
    const p1Arrows = !party.p2Human;
    if (keys.has('KeyW') || (p1Arrows && keys.has('ArrowUp'))) iz += 1;
    if (keys.has('KeyS') || (p1Arrows && keys.has('ArrowDown'))) iz -= 1;
    if (keys.has('KeyD') || (p1Arrows && keys.has('ArrowRight'))) ix += 1;
    if (keys.has('KeyA') || (p1Arrows && keys.has('ArrowLeft'))) ix -= 1;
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

  const ov = combat.getMovementOverride();
  const lockInfo = combat.getLockTargetInfo?.() || null;
  const sprinting = !ov && (keys.has('ShiftLeft') || (!party.p2Human && keys.has('ShiftRight'))) && mag > 0;
  let targetSpeed = mag > 0 ? (sprinting ? 9.0 : 4.6) : 0;
  const playerWater = localWaterLevel(pos.x, pos.z);
  if (playerWater !== null && pos.y < playerWater + 0.05 && physics.heightAt(pos.x, pos.z) < playerWater - 0.15) targetSpeed *= 0.62;

  if (ov && ov.direct) {
    horizVX = ov.vx; horizVZ = ov.vz;
  } else {
    targetSpeed *= ov?.speedScale ?? 1;
    const accel = targetSpeed > Math.hypot(horizVX, horizVZ) ? 18 : 14;
    const blend = Math.min(1, dt * accel);
    horizVX += (wx * targetSpeed - horizVX) * blend;
    horizVZ += (wz * targetSpeed - horizVZ) * blend;
  }

  const tryMove = (dx, dz) => {
    const nx = pos.x + dx, nz = pos.z + dz;
    const sup = physics.supportAt(nx, nz, pos.y, 0.68);
    if (onGround && sup - pos.y > 0.72) return false;
    const localWater = localWaterLevel(nx, nz);
    if (localWater !== null && sup < localWater - 1.25 && physics.heightAt(nx, nz) < localWater - 1.25) return false;
    return true;
  };

  let mx = horizVX * dt, mz = horizVZ * dt;
  if (!tryMove(mx, mz)) {
    if (tryMove(mx, 0)) mz = 0;
    else if (tryMove(0, mz)) mx = 0;
    else { mx = 0; mz = 0; }
  }

  const preHX = pos.x + mx, preHZ = pos.z + mz;
  const candidate = new THREE.Vector3(pos.x, pos.y, pos.z);
  physics.moveHorizontal(candidate, mx, mz, 0.36, 1.82, 0.08);
  const pushX = candidate.x - preHX, pushZ = candidate.z - preHZ;
  const pLen2 = pushX * pushX + pushZ * pushZ;
  if (pLen2 > 1e-8) {
    const dot = horizVX * pushX + horizVZ * pushZ;
    if (dot < 0) { horizVX -= (dot / pLen2) * pushX; horizVZ -= (dot / pLen2) * pushZ; }
  }
  if (onGround && physics.supportAt(candidate.x, candidate.z, pos.y, 0.68) - pos.y > 0.85) {
    candidate.x = pos.x; candidate.z = pos.z;
  }

  if (!anyDialog && onGround && keys.has('Space') && !combat.blocking && !(combat.rollTimer > 0)) { vy = 8.4; onGround = false; }

  const refY = pos.y;
  vy -= 22.5 * dt;
  candidate.y = pos.y + vy * dt;
  const verticalContact = physics.resolveVertical(candidate, pos.y, vy, 0.36, 1.82);
  if (verticalContact.hitCeiling) vy = verticalContact.velocityY;
  const ground = physics.supportAt(candidate.x, candidate.z, refY, onGround ? 0.68 : 0.2);

  if (candidate.y <= ground + 0.02 && vy <= 0) {
    candidate.y = ground; vy = 0; onGround = true;
  } else if (onGround && vy <= 0 && candidate.y - ground > 0 && candidate.y - ground < 0.42) {
    candidate.y = ground; vy = 0;
  } else {
    onGround = false;
  }

  if (verticalContact.hitFloor) { vy = 0; onGround = true; }

  if (physics.rockCapsuleFree && physics.rockCapsuleFree(pos.x, pos.y, pos.z, 0.36, 1.82, 0.08) && !physics.rockCapsuleFree(candidate.x, candidate.y, candidate.z, 0.36, 1.82, 0.08)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) * 0.5;
      const mx2 = pos.x + (candidate.x - pos.x) * mid, my2 = pos.y + (candidate.y - pos.y) * mid, mz2 = pos.z + (candidate.z - pos.z) * mid;
      if (physics.rockCapsuleFree(mx2, my2, mz2, 0.36, 1.82, 0.08)) lo = mid; else hi = mid;
    }
    candidate.set(pos.x + (candidate.x - pos.x) * lo, pos.y + (candidate.y - pos.y) * lo, pos.z + (candidate.z - pos.z) * lo);
    vy = Math.min(0, vy);
    horizVX *= 0.5; horizVZ *= 0.5;
  }

  // Lava contact is handled by CombatManager (returns to lastSafePos with 12 damage); deep-water reset
  // applies only inside legacy Bruinen valley water footprints or if falling out of the world below y=-120.
  const fallWaterRef = localWaterLevel(candidate.x, candidate.z);
  const groundBelow = physics.heightAt(candidate.x, candidate.z);
  const inLegacyBasin = candidate.x < 180 && candidate.z < 190 && Math.hypot(candidate.x, candidate.z + 15) < 620;
  const legacyDrown = inLegacyBasin && fallWaterRef !== null && candidate.y < fallWaterRef - 3.0 && groundBelow < fallWaterRef - 0.5;
  const legacyRiverFall = inLegacyBasin && candidate.y < riverWaterY(candidate.x) - 24;
  if (legacyDrown || legacyRiverFall || candidate.y < -120) {
    if (inLegacyBasin) candidate.set(0, 4.8, 52);
    else if (combat.lastSafePos && Number.isFinite(combat.lastSafePos.x)) candidate.copy(combat.lastSafePos);
    else candidate.set(0, 4.8, 52);
    vy = 0; onGround = true;
  }

  pos.copy(candidate);

  const speed = Math.hypot(horizVX, horizVZ);
  if (combat.rollTimer > 0) {
    if (Math.hypot(combat.rollDirX, combat.rollDirZ) > 0.05) aragorn.yaw = Math.atan2(combat.rollDirX, combat.rollDirZ);
  } else if (combat.currentSwing) {
    aragorn.yaw = combat.currentSwing.dirYaw;
  } else if (lockInfo && combat.lockTarget && combat.lockTarget.hp > 0 && (aragorn.swordDrawn || combat.inCombat)) {
    aragorn.yaw = Math.atan2(lockInfo.x - pos.x, lockInfo.z - pos.z);
  } else if (speed > 0.25 && mag > 0) {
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

  aragorn.defeatTimer = combat.playerDownTimer;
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
const sortedZones = [...ALL_ZONES].sort((a, b) => b.priority - a.priority);
let lastBrandRealm = '';
let currentZone = null;
let lastWaterDistance = 80, waterProxTimer = 0;

function updateWaterProximity() {
  const s = sampleWatercourse(pos.x, pos.z);
  let d = s ? Math.max(0, s.distance - s.width * 0.5) : 140;
  if (inMinasTirithRect(pos.x, pos.z)) d = Math.min(d, Math.max(0, Math.abs(pos.x - anduinCenterX(pos.z)) - MT_CITY.anduinHalfW));
  lastWaterDistance = d;
  audio.setWaterProximity(d);
}

function zoneSharedEvidenceText(z) {
  return `Text source: ${z.source} · Layout basis: ${z.evidenceLabel || 'Reconstruction choice'} · Reconstruction note: ${z.reconNote || 'Placement details reconstructed.'}`;
}

function zoneRuneLore(z) {
  const textPart = z.loreIsParaphrase ? z.loreEn : `“${z.loreEn}”`;
  const zhPart = z.loreZh ? ` · ${z.loreZh}` : '';
  return `${textPart}${zhPart} — ${zoneSharedEvidenceText(z)}`;
}

function zoneMatches(z, p) {
  if (z.yMin !== undefined && p.y < z.yMin) return false;
  if (z.yMax !== undefined && p.y > z.yMax) return false;
  if (z.box) {
    if (z.rotY) {
      const dx = p.x - (z.box[0] + z.box[1]) * 0.5, dz = p.z - (z.box[2] + z.box[3]) * 0.5;
      const c = Math.cos(z.rotY), s = Math.sin(z.rotY);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return Math.abs(lx) <= (z.box[1] - z.box[0]) * 0.5 && Math.abs(lz) <= (z.box[3] - z.box[2]) * 0.5;
    }
    return p.x >= z.box[0] && p.x <= z.box[1] && p.z >= z.box[2] && p.z <= z.box[3];
  }
  if (z.circle) {
    const dx = p.x - z.circle[0], dz = p.z - z.circle[1];
    return dx * dx + dz * dz <= z.circle[2] * z.circle[2];
  }
  if (z.ring) {
    const r = Math.hypot(p.x - z.ring[0], p.z - z.ring[1]);
    return r >= z.ring[2] && r <= z.ring[3];
  }
  if (z.sector) {
    const dx = p.x - z.sector[0], dz = p.z - z.sector[1], r = Math.hypot(dx, dz);
    if (r < z.sector[2] || r > z.sector[3]) return false;
    let da = Math.atan2(dz, dx) - z.sector[4];
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    return Math.abs(da) <= z.sector[5];
  }
  if (z.lineBox) {
    const L = z.lineBox, dx = L.bx - L.ax, dz = L.bz - L.az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p.x - L.ax) * dx + (p.z - L.az) * dz) / l2));
    const px = L.ax + dx * t - p.x, pz = L.az + dz * t - p.z;
    return px * px + pz * pz <= L.halfWidth * L.halfWidth;
  }
  return false;
}

function variantForZone(z) {
  if (!z) return 'elven';
  if (z.realm === 'mordor') return 'mordor';
  if (z.realm === 'morgul') return 'morgul';
  if (z.realm === 'gondor') return 'liberation';
  return 'elven';
}

function applyBrandRealm(realmKey) {
  if (realmKey === lastBrandRealm) return;
  lastBrandRealm = realmKey;
  const kicker = document.getElementById('brand-kicker');
  const title = document.getElementById('brand-title');
  const sub = document.getElementById('brand-sub');
  const miniRealm = document.getElementById('minimap-realm');
  if (realmKey === 'mordor') {
    kicker.textContent = 'MORDOR · THE BLACK LAND OF SHADOW';
    title.innerHTML = 'Mordor <span id="brand-realm">Gorgoroth</span>';
    sub.textContent = '魔多 · 黑土地（彩铅素描世界）';
    if (miniRealm) miniRealm.textContent = 'Mordor';
  } else if (realmKey === 'morgul') {
    kicker.textContent = 'EPHEL DÚATH · MORGUL VALE';
    title.innerHTML = 'Morgul <span id="brand-realm">Vale</span>';
    sub.textContent = '魔古尔山谷 · 苍白尸光之地';
    if (miniRealm) miniRealm.textContent = 'Ephel Dúath';
  } else if (realmKey === 'gondor') {
    kicker.textContent = 'GONDOR · THE WHITE CITY OF THE KINGS';
    title.innerHTML = 'Minas Tirith <span id="brand-realm">Anórien</span>';
    sub.textContent = '刚铎 · 米那斯提利斯七层白城（彩铅素描世界）';
    if (miniRealm) miniRealm.textContent = 'Minas Tirith';
  } else if (realmKey === 'wilderland') {
    kicker.textContent = 'WILDERLAND · ROAD TO THE BLACK LAND';
    title.innerHTML = 'Wilderland <span id="brand-realm">Road</span>';
    sub.textContent = '荒原行旅 · 通往魔多的东南古道';
    if (miniRealm) miniRealm.textContent = 'Wilderland';
  } else {
    kicker.textContent = 'IMLADRIS · LAST HOMELY HOUSE EAST OF THE SEA';
    title.innerHTML = 'Rivendell <span id="brand-realm">Imladris</span>';
    sub.textContent = '幽谷 · 瑞文戴尔（彩铅素描世界）';
    if (miniRealm) miniRealm.textContent = 'Imladris';
  }
}

function updateZone(allowReveal = true) {
  const found = sortedZones.find(z => zoneMatches(z, pos)) || null;
  currentZone = found;
  if (found) {
    zoneNameEl.textContent = found.nameEn;
    zoneZhEl.textContent = found.nameZh;
    zoneSubEl.textContent = found.subZh;
    applyBrandRealm(found.realm || 'rivendell');
    if (!visited.has(found.id)) {
      visited.add(found.id);
      if (allowReveal) {
        runeReveal.show({
          tengwar: found.tengwar,
          title: found.nameEn,
          sub: `${found.nameZh} · ${found.subZh}`,
          lore: zoneRuneLore(found),
          variant: variantForZone(found),
          glyph: found.realm === 'mordor' ? 'cirth' : 'tengwar',
          hold: 5600,
        });
      }
    }
  } else {
    const m = mordorAtmosphere(pos.x, pos.z);
    if (mordorDomainAt(pos.x, pos.z) || m.ash > 0.25) {
      zoneNameEl.textContent = m.marsh > 0.4 ? 'Marshes of the Vale' : m.ash > 0.4 ? 'Outer Mordor' : 'Southern Slopes';
      zoneZhEl.textContent = m.marsh > 0.4 ? '泽地荒沼' : m.ash > 0.4 ? '魔多外缘' : '南山坡地';
      zoneSubEl.textContent = m.ash > 0.4 ? '黑门与灰烬群山之间' : '魔多东南古道沿线';
      applyBrandRealm(m.marsh > 0.4 || m.ash > 0.25 ? 'mordor' : 'wilderland');
    } else {
      zoneNameEl.textContent = 'Valley of Imladris';
      zoneZhEl.textContent = '幽谷山林';
      zoneSubEl.textContent = '迷雾与飞瀑之间的隐秘之地';
      applyBrandRealm('rivendell');
    }
  }
}

function teleportToZone(zone, reveal = true) {
  if (birdMode) toggleBird(false);
  runeReveal.clear();
  viewTransition = null;
  pos.set(zone.spawn[0], zone.spawn[1], zone.spawn[2]);
  const support = physics.supportAt(pos.x, pos.z, pos.y + 0.8, 1.2);
  pos.y = Number.isFinite(support) ? support : pos.y;
  atmosphereSnap = true;
  combat.notifyTeleport(pos);
  combat.setBlock(false);
  world.gondor?.openNearbyGates?.(pos);
  updateWaterProximity();
  vy = 0; horizVX = 0; horizVZ = 0;
  camYaw = zone.camYaw; camPitch = zone.camPitch; targetDist = zone.camDist; camDist = zone.camDist;
  aragorn.yaw = camYaw + Math.PI;
  aragorn.root.position.copy(pos);
  aragorn.root.rotation.y = aragorn.yaw;
  onGround = true;
  keys.clear();
  snapCamera();
  updateDistanceCulling();
  updateAtmosphere(0);
  visited.add(zone.id);
  updateZone(false);
  closeNpcDialog();
  party.onPlayerTeleported(pos);
  if (reveal) {
    runeReveal.show({
      tengwar: zone.tengwar,
      title: zone.nameEn,
      sub: `${zone.nameZh} · ${zone.subZh}`,
      lore: zoneRuneLore(zone),
      variant: variantForZone(zone),
      glyph: zone.realm === 'mordor' ? 'cirth' : 'tengwar',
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

function poiVerticalTolerance(p) {
  return p.yTol ?? (p.kind === 'gate' || p.kind === 'mordor_lore' ? 8 : 3.2);
}

function nearestPoi(refPos = pos, extraRadius = 0) {
  let best = null, bestD = Infinity;
  for (const p of world.interactables) {
    const d = Math.hypot(p.pos.x - refPos.x, p.pos.z - refPos.z);
    const dy = Math.abs(p.pos.y - refPos.y);
    if (d < p.radius + extraRadius && dy < poiVerticalTolerance(p) + extraRadius * 0.35 && d < bestD) {
      best = p; bestD = d;
    }
  }
  return best;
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

function triggerPoiAction(poi) {
  if (typeof poi.action === 'function') {
    const res = poi.action();
    shadowDirty = true;
    if (poi.triggerTerror || poi.id === 'palantir') audio.triggerTerrorDrop?.();
    if (res && typeof res === 'object' && res.lore) {
      runeReveal.show({
        tengwar: res.tengwar || 'Mordor',
        title: res.title || poi.label || 'Lore',
        sub: res.sub || '',
        lore: res.lore,
        variant: res.variant || 'mordor',
        glyph: (res.variant || 'mordor') === 'mordor' ? 'cirth' : 'tengwar',
        hold: 6400,
      });
    }
    return;
  }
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

function interact() {
  if (isAnyModalOpen()) return;
  if (party.tryReviveNear(pos)) return;
  if (birdMode) {
    const ref = birdTarget;
    let best = null, bestD = Infinity;
    for (const p of world.interactables) {
      if (p.kind !== 'gate' && p.kind !== 'mordor_lore' && p.kind !== 'gondor_lore') continue;
      const d = Math.hypot(p.pos.x - ref.x, p.pos.z - ref.z);
      if (d < p.radius + 60 && d < bestD) { best = p; bestD = d; }
    }
    if (best) { triggerPoiAction(best); }
    return;
  }
  if (combat.getPrompt() && combat.interact()) return;
  if (!combat.inCombat) {
    const npc = npcs.findNearest(pos, 3.9);
    if (npc) {
      if (activeNpc === npc && !npcDialogEl.classList.contains('hidden')) closeNpcDialog();
      else { openNpcDialog(npc); playSoftChimeIfAudio(); }
      return;
    }
  }
  const poi = nearestPoi();
  if (poi) triggerPoiAction(poi);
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
  if (combat) combat.resetTechniqueChain();
  if (document.pointerLockElement) document.exitPointerLock();
  keys.clear();
  musicPanel.classList.add('hidden');
  btnMusicMenu.setAttribute('aria-expanded', 'false');
  if (combat) combat.setBlock(false);
  if (!dlg.open) {
    dlg.dataset.returnFocus = triggerBtn?.id || '';
    dlg.showModal();
    if (dlg === mapDlg) { refreshMapCards(); drawWorldOverview(); }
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
let currentMapScope = 'all';
const mapCardEntries = [];
const escapeHtmlLocal = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
for (const z of ALL_ZONES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `map-item realm-${z.realm || 'rivendell'}`;
  b.dataset.zoneId = z.id;
  const tag = z.evidenceType === 'film' ? 'Film' : z.evidenceType === 'book' ? 'Book' : 'Reconstruction';
  const realmTag = z.realm === 'gondor' ? 'Gondor' : z.realm === 'mordor' ? 'Mordor' : z.realm === 'morgul' ? 'Morgul Vale' : z.realm === 'wilderland' ? 'Wilderland' : 'Imladris';
  b.innerHTML = `<strong>${escapeHtmlLocal(z.nameEn)}</strong><span class="m-zh">${escapeHtmlLocal(z.nameZh)}</span><span class="m-desc">${escapeHtmlLocal(z.subZh)}</span><span class="m-tag">${tag}</span><span class="m-tag">${realmTag}</span><span class="m-desc">${escapeHtmlLocal(zoneSharedEvidenceText(z))}</span>`;
  b.addEventListener('click', () => { mapDlg.close(); teleportToZone(z, true); });
  mapList.appendChild(b);
  mapCardEntries.push({ zone: z, btn: b });
}

function refreshMapCards() {
  for (const { zone, btn } of mapCardEntries) {
    const show = currentMapScope === 'all'
      || (currentMapScope === 'rivendell' && !zone.realm)
      || (currentMapScope === 'mordor' && MORDOR_ID_SET.has(zone.id))
      || (currentMapScope === 'gondor' && zone.realm === 'gondor');
    btn.style.display = show ? '' : 'none';
  }
}

document.querySelectorAll('[data-map-scope]').forEach(btn => {
  btn.addEventListener('click', () => {
    currentMapScope = btn.dataset.mapScope;
    document.querySelectorAll('[data-map-scope]').forEach(b => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    const cap = document.getElementById('overview-caption');
    if (cap) {
      if (currentMapScope === 'rivendell') cap.innerHTML = 'IMLADRIS VALLEY · 520 m EXPLORABLE CORE <span>瑞文戴尔山谷总览</span>';
      else if (currentMapScope === 'mordor') cap.innerHTML = 'MORDOR & EPHEL DÚATH · LAVA, FORTRESSES & CAMPS <span>魔多要塞、熔岩与战营（实时旗帜状态）</span>';
      else if (currentMapScope === 'gondor') cap.innerHTML = 'GONDOR & MINAS TIRITH · THE SEVEN CIRCLES <span>刚铎与米那斯提利斯七层白城</span>';
      else cap.innerHTML = 'MIDDLE-EARTH CORRIDOR · RIVENDELL NW → MORDOR SE (~135°) <span>双境连续压缩走廊</span>';
    }
    refreshMapCards();
    drawWorldOverview();
  });
});

const mapIntroEl = document.querySelector('#map-modal .modal-intro');
if (mapIntroEl) {
  mapIntroEl.textContent = `${ALL_ZONES.length} destinations (${ZONES.length} Rivendell + ${MORDOR_ZONES.length} Mordor corridor + ${MINAS_TIRITH_ZONES.length} Gondor / Minas Tirith) — every card separates Text source from Layout basis (Film observation / Book derivation / Reconstruction choice) and Reconstruction note. Mordor lies SE (~135°) of Rivendell; Minas Tirith stands WSW of Minas Morgul facing east over Pelennor and Anduin. Walk or click any card to travel.`;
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

function overviewView(scope, W, H) {
  const bounds = scope === 'rivendell'
    ? { x0: -580, x1: 580, z0: -580, z1: 580 }
    : scope === 'mordor'
      ? { x0: 430, x1: 1820, z0: 660, z1: 2420 }
      : scope === 'gondor'
        ? { x0: -760, x1: 760, z0: 1080, z1: 2180 }
        : { x0: -800, x1: 2150, z0: -550, z1: 2550 };
  const cx = (bounds.x0 + bounds.x1) * 0.5, cz = (bounds.z0 + bounds.z1) * 0.5;
  const scale = Math.min((W - 48) / (bounds.x1 - bounds.x0), (H - 48) / (bounds.z1 - bounds.z0));
  return { bounds, cx, cz, scale, project: (x, z) => [W / 2 + (x - cx) * scale, H / 2 + (z - cz) * scale] };
}

const overviewBaseCache = new Map();

function drawMordorFeaturesOnMap(c, project, scale) {
  // Sea of Nurnen distant lake
  {
    const [lx, ly] = project(nurnenLake.x, nurnenLake.z);
    c.save();
    c.beginPath(); c.ellipse(lx, ly, nurnenLake.rx * scale, nurnenLake.rz * scale, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(83,122,133,0.85)'; c.fill();
    c.strokeStyle = '#3c6069'; c.lineWidth = 1.2; c.stroke();
    c.restore();
  }
  // Marsh pools
  for (const p of MORDOR_MARSH_POOLS) {
    const [px, py] = project(p.x, p.z);
    c.beginPath(); c.ellipse(px, py, Math.max(1.5, p.rx * scale), Math.max(1.2, p.rz * scale), 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(78,112,116,0.85)'; c.fill();
  }
  // Lava and Morgulduin channels
  for (const f of MORDOR_LAVA_FLOWS) {
    const isLava = f.kind === 'lava';
    const lw = Math.max(isLava ? 2.2 : 1.8, f.width * scale * 0.65);
    for (const [col, mult] of isLava ? [['#a83820', 1.25], ['#e4782e', 0.62]] : [['#5f9482', 1.2], ['#9bcbb6', 0.55]]) {
      c.strokeStyle = col; c.lineWidth = lw * mult; c.lineJoin = 'round'; c.lineCap = 'round';
      c.beginPath();
      f.points.forEach((p, i) => { const [x, y] = project(p[0], p[1]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
      c.stroke();
    }
  }
  // Continuous road network (points are [x, z, y] triples)
  for (const [routeId, pts] of Object.entries(TRAIL_ROUTES)) {
    c.save();
    if (routeId !== 'main') c.setLineDash([5, 4]);
    c.strokeStyle = routeId === 'main' ? '#6d4a2b' : '#8b6438';
    c.lineWidth = routeId === 'main' ? 2.2 : 1.7;
    c.lineJoin = 'round';
    c.beginPath();
    pts.forEach((p, i) => { const [x, y] = project(p[0], p[1]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.stroke();
    c.restore();
  }
  c.strokeStyle = '#6d4a2b'; c.lineWidth = 1.8;
  c.beginPath();
  SOUTH_MEADOW_APPROACH.forEach((p, i) => { const [x, y] = project(p[0], p[1]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
  c.stroke();

  // Fortress walls on map
  c.strokeStyle = '#2d2420'; c.lineCap = 'butt';
  c.lineWidth = Math.max(2.5, 8 * scale);
  c.beginPath();
  let [ax, ay] = project(822, 920), [bx, by] = project(940, 920);
  c.moveTo(ax, ay); c.lineTo(bx, by);
  [ax, ay] = project(980, 920); [bx, by] = project(1098, 920);
  c.moveTo(ax, ay); c.lineTo(bx, by);
  c.stroke();
  c.lineWidth = 2;
  c.beginPath();
  [ax, ay] = project(880, 1150); [bx, by] = project(1040, 1150);
  c.moveTo(ax, ay); c.lineTo(bx, by);
  c.stroke();

  // Mountain range chevrons (atlas style)
  const ridges = [
    [[1090, 860], [1650, 865]], [[835, 900], [828, 1600]], [[860, 1710], [1550, 1708]],
    [[150, 195], [310, 315]],
  ];
  c.strokeStyle = 'rgba(88,66,42,0.65)'; c.lineWidth = 1.1;
  for (const [a, b] of ridges) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(3, Math.floor(len / 48));
    for (let i = 0; i <= n; i++) {
      const t = i / n, wx = a[0] + (b[0] - a[0]) * t, wz = a[1] + (b[1] - a[1]) * t;
      const [mx, my] = project(wx, wz);
      c.beginPath(); c.moveTo(mx - 4, my + 3); c.lineTo(mx, my - 4); c.lineTo(mx + 4, my + 3); c.stroke();
    }
  }
}

function drawGondorFeaturesOnMap(c, project, scale) {
  c.save();
  c.fillStyle = 'rgba(72,134,158,0.92)';
  c.strokeStyle = '#2c5c72'; c.lineWidth = 1.2;
  c.beginPath();
  for (let z = 1140; z <= 2100; z += 15) {
    const [x, y] = project(anduinCenterX(z) - MT_CITY.anduinHalfW, z);
    if (z === 1140) c.moveTo(x, y); else c.lineTo(x, y);
  }
  for (let z = 2100; z >= 1140; z -= 15) {
    const [x, y] = project(anduinCenterX(z) + MT_CITY.anduinHalfW, z);
    c.lineTo(x, y);
  }
  c.closePath(); c.fill(); c.stroke();

  for (let k = 1; k <= 7; k++) {
    const [cx, cy] = project(MT_CITY.cx, MT_CITY.cz);
    c.beginPath(); c.arc(cx, cy, (mtTierRin(k) + 5) * scale, 0, Math.PI * 2);
    c.fillStyle = k % 2 ? 'rgba(232,228,218,0.92)' : 'rgba(212,208,198,0.92)';
    c.fill();
    c.strokeStyle = '#7b766c'; c.lineWidth = Math.max(1.2, 4.5 * scale); c.stroke();
  }

  c.strokeStyle = '#8a8272'; c.lineWidth = 2; c.setLineDash([4, 3]);
  c.beginPath();
  RAMMAS_LOOP.forEach((p, i) => { const [x, y] = project(p[0], p[1]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
  c.closePath(); c.stroke();
  c.setLineDash([]);
  c.strokeStyle = '#8b6438'; c.lineWidth = 1.8;
  for (const line of [GONDOR_EAST_LINK, [[312, MT_CITY.cz], [515, MT_CITY.cz]]]) {
    c.beginPath();
    line.forEach((p, i) => { const [x, y] = project(p[0], p[1]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
    c.stroke();
  }

  c.strokeStyle = 'rgba(74,72,82,0.75)'; c.lineWidth = 1.3;
  for (let z = 1340; z <= 1900; z += 46) {
    const [mx, my] = project(-475 - 30 * Math.sin(z * 0.01), z);
    c.beginPath(); c.moveTo(mx - 6, my + 4); c.lineTo(mx, my - 6); c.lineTo(mx + 6, my + 4); c.stroke();
  }
  c.restore();
}

function getMapModel() {
  const ov = document.getElementById('world-overview'), mini = miniCanvas;
  const ovView = overviewView(currentMapScope, ov.width, ov.height);
  const build = (W, H, project) => ({
    width: W, height: H,
    river: MAP_RIVER.map(s => { const [px, py] = project(s.x, s.z); return { x: s.x, y: s.y, z: s.z, waterY: s.waterY, px, py }; }),
    streams: MAP_STREAMS.map(st => ({ id: st.id, width: st.width, points: st.pts.map(p => project(p[0], p[2])) })),
    pools: MAP_POOLS.map(p => { const [px, py] = project(p.x, p.z); return { id: p.id, x: p.x, z: p.z, radius: p.radius, px, py }; }),
    destinations: ALL_ZONES.map(z => { const [px, py] = project(z.spawn[0], z.spawn[2]); return { id: z.id, nameEn: z.nameEn, wx: z.spawn[0], wz: z.spawn[2], px, py }; }),
    player: (() => { const [px, py] = project(pos.x, pos.z); return { x: pos.x, y: pos.y, z: pos.z, px, py }; })(),
  });
  return {
    overview: {
      ...build(ov.width, ov.height, ovView.project),
      scope: currentMapScope,
      camps: combat.camps.map(c => { const [px, py] = ovView.project(c.x, c.z); return { id: c.id, state: c.state, wx: c.x, wz: c.z, px, py }; }),
      bounds: ovView.bounds,
    },
    minimap: {
      ...build(mini.width, mini.height, w2m),
      labels: MINI_LABEL_LAYOUT.map(l => ({ text: l.text, x: l.x, y: l.y, w: l.w, h: l.h })),
      markers: MINI_MARKERS.map(m => ({ id: m.id, x: m.x, y: m.y, r: m.r })),
    },
  };
}

function buildOverviewBase(W, H, scope, view) {
  const key = `${scope}|${W}x${H}`;
  if (overviewBaseCache.has(key)) return overviewBaseCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), b = view.bounds, scale = view.scale;
  c.fillStyle = '#eadfc5'; c.fillRect(0, 0, W, H);
  const low = new THREE.Color(0xd2d6b4), high = new THREE.Color(0x9aa9a4), rock = new THREE.Color(0x9ba39a);
  const ochre = new THREE.Color(0xd3c092), ashC = new THREE.Color(0xb29886), marshC = new THREE.Color(0xa4bab3), morgC = new THREE.Color(0xb4c9ae);
  const tmp = new THREE.Color();
  const step = scope === 'all' ? 34 : scope === 'mordor' ? 15 : 20;
  for (let wx = b.x0; wx <= b.x1; wx += step) {
    for (let wz = b.z0; wz <= b.z1; wz += step) {
      const y = physics.heightAt(wx, wz), m = mordorAtmosphere(wx, wz);
      tmp.copy(low).lerp(high, THREE.MathUtils.clamp(y / 520, 0, 1));
      if (y > 150) tmp.lerp(rock, Math.min(1, (y - 150) / 320));
      tmp.lerp(ochre, Math.min(0.85, m.desolate * 0.45 + m.ash * 0.2));
      tmp.lerp(marshC, m.marsh * 0.85);
      tmp.lerp(ashC, m.ash * 0.9);
      tmp.lerp(morgC, m.morgul * 0.8);
      const wl = localWaterLevel(wx, wz);
      if (wl !== null && y < wl - 0.4) tmp.set(0x8da9a8);
      const [px, py] = view.project(wx, wz);
      c.fillStyle = tmp.getStyle();
      c.fillRect(px - step * scale * 0.5 - 0.3, py - step * scale * 0.5 - 0.3, step * scale + 0.7, step * scale + 0.7);
    }
  }
  if (overviewBaseCache.size > 6) overviewBaseCache.clear();
  overviewBaseCache.set(key, cv);
  return cv;
}

function drawWorldOverview(target = document.getElementById('world-overview'), scopeOverride = null) {
  if (!target) return;
  const scope = scopeOverride || currentMapScope;
  const c = target.getContext('2d'), W = target.width, H = target.height;
  const view = overviewView(scope, W, H), { scale, project } = view;
  c.save();
  c.drawImage(buildOverviewBase(W, H, scope, view), 0, 0);

  const trail = world.landscape.stats.pathEndpoints.slice(0, -1);
  c.beginPath();
  trail.forEach((p, i) => { const [x, y] = project(p[0], p[2]); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); });
  c.strokeStyle = '#725332'; c.lineWidth = 2.0; c.lineJoin = 'round'; c.stroke();

  drawWatercoursesOnMap(c, project, scale);
  if (scope !== 'gondor') drawMordorFeaturesOnMap(c, project, scale);
  drawGondorFeaturesOnMap(c, project, scale);

  c.strokeStyle = 'rgba(113,91,48,0.58)'; c.lineWidth = 1.1; c.setLineDash([5, 5]);
  c.beginPath(); c.arc(...project(0, -15), 520 * scale, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = 'rgba(140,62,36,0.55)';
  c.beginPath(); c.arc(...project(MORDOR_CENTRE.x, MORDOR_CENTRE.z), MORDOR_CENTRE.r * scale, 0, Math.PI * 2); c.stroke();
  c.setLineDash([]);

  const labelOrder = scope === 'rivendell'
    ? ['north_falls', 'west_ford', 'pine_approach', 'lower_valley', 'high_garden', 'east_porch', 'bilbo_room', 'forge', 'council', 'hall', 'south_overlook']
    : scope === 'mordor'
      ? ['dead_marshes', 'dagorlad', 'slag_hills', 'morannon', 'udun', 'isenmouthe', 'gorgoroth', 'saurons_road', 'barad_dur', 'orodruin', 'minas_morgul', 'cirith_ungol', 'shelob_lair', 'sea_of_nurnen_vista']
      : scope === 'gondor'
        ? ['pelennor_fields', 'osgiliath_ruins', 'osgiliath_bridge', 'harlond', 'mounds_mundburg', 'rammas_east_gate', 'great_gate_mt', 'old_guesthouse', 'smithy_third', 'archives_fourth', 'houses_of_healing_mt', 'fen_hollen_mt', 'hallows', 'citadel_gate_mt', 'court_of_fountain', 'tower_ecthelion_mt', 'merethrond_mt']
        : ['south_overlook', 'hall', 'council', 'north_falls', 'misty_saddle', 'brown_lands', 'emyn_muil', 'dead_marshes', 'dagorlad', 'morannon', 'udun', 'isenmouthe', 'barad_dur', 'orodruin', 'minas_morgul', 'cirith_ungol', 'great_gate_mt', 'court_of_fountain', 'osgiliath_bridge'];
  const labelItems = [];
  if (W > 400) {
    c.font = '600 11px Cinzel, serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const placed = [{ x: 10, y: 10, w: 246, h: 44 }];
    const overlaps = (a, b) => a.x - 4 < b.x + b.w + 4 && a.x + a.w + 4 > b.x - 4 && a.y - 4 < b.y + b.h + 4 && a.y + a.h + 4 > b.y - 4;
    for (const id of labelOrder) {
      const z = ALL_ZONES.find(zz => zz.id === id);
      if (!z) continue;
      const [dx, dy] = project(z.spawn[0], z.spawn[2]);
      if (dx < 0 || dx > W || dy < 0 || dy > H) continue;
      const label = z.nameEn;
      const tw = c.measureText(label).width, th = 12;
      const cands = [
        [10, -12], [-tw - 10, -12], [12, 14], [-tw - 12, 16], [-tw / 2 - 6, -30], [-tw / 2 - 6, 28],
        [24, -46], [24, 40], [-tw - 28, -44], [-tw - 28, 44], [54, -58], [54, 56], [-tw - 60, -58], [-tw - 60, 58],
        [84, -18], [84, 22], [-tw - 96, -18], [-tw - 96, 22], [16, -82], [16, 76], [-tw - 20, -86], [-tw - 20, 86],
      ];
      const fits = (boxRect) => {
        if (boxRect.x < 8 || boxRect.x + tw > W - 8 || boxRect.y < 10 || boxRect.y + th > H - 8) return false;
        if (placed.some(p => overlaps(boxRect, p))) return false;
        return !ALL_ZONES.some(zz => {
          const [dx2, dy2] = project(zz.spawn[0], zz.spawn[2]);
          return dx2 >= boxRect.x - 5 && dx2 <= boxRect.x + tw + 5 && dy2 >= boxRect.y - 5 && dy2 <= boxRect.y + th + 5;
        });
      };
      let chosenPos = null;
      for (const [ox, oy] of cands) {
        const boxRect = { x: dx + ox, y: dy + oy - 10, w: tw, h: th };
        if (fits(boxRect)) { chosenPos = [ox, oy]; break; }
      }
      for (let r = 52; r <= 280 && !chosenPos; r += 20) {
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
        labelItems.push({ name: label, tw, x: dx, y: dy, lx: dx + ox, ly: dy + oy, mordor: z.realm === 'mordor' || z.realm === 'morgul' });
      }
    }
    c.strokeStyle = 'rgba(91,70,38,0.48)'; c.lineWidth = 0.8;
    for (const it of labelItems) {
      c.beginPath(); c.moveTo(it.x, it.y); c.lineTo(it.lx + (it.lx >= it.x ? 0 : it.tw), it.ly - 3); c.stroke();
    }
  }

  for (const z of ALL_ZONES) {
    const [x, y] = project(z.spawn[0], z.spawn[2]);
    if (x < -5 || x > W + 5 || y < -5 || y > H + 5) continue;
    c.fillStyle = visited.has(z.id) ? '#a2672d' : '#665b41';
    c.strokeStyle = 'rgba(247,235,201,0.88)'; c.lineWidth = 0.9;
    c.beginPath(); c.arc(x, y, W > 400 ? 3.2 : 2.0, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  // Live camp banner markers
  for (const camp of combat.camps) {
    const [x, y] = project(camp.x, camp.z);
    if (x < 0 || x > W || y < 0 || y > H) continue;
    c.save();
    if (camp.state === 'liberated') {
      c.fillStyle = '#2f7a46'; c.strokeStyle = '#f4ffe8'; c.lineWidth = 1.5;
      c.beginPath(); c.arc(x, y, 6.2, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = '#eaffdf'; c.fillRect(x - 1, y - 4, 2, 8);
    } else {
      c.fillStyle = camp.state === 'guards_broken' ? '#d8962b' : '#a62618';
      c.strokeStyle = '#fff1d2'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(x, y - 6.5); c.lineTo(x + 6, y); c.lineTo(x, y + 6.5); c.lineTo(x - 6, y); c.closePath(); c.fill(); c.stroke();
    }
    c.restore();
  }

  if (W > 400) {
    c.font = '600 11px Cinzel, serif'; c.textAlign = 'left';
    for (const it of labelItems) {
      c.lineWidth = 3.4; c.strokeStyle = 'rgba(247,238,216,0.94)';
      c.strokeText(it.name, it.lx, it.ly);
      c.fillStyle = it.mordor ? '#5a2116' : '#3b3021';
      c.fillText(it.name, it.lx, it.ly);
    }
    // Legend / info inset
    const bx = 12, by = 12, bw = 238, bh = 40;
    c.fillStyle = 'rgba(248,239,218,0.93)'; c.fillRect(bx, by, bw, bh);
    c.strokeStyle = '#8b7149'; c.lineWidth = 0.9; c.strokeRect(bx, by, bw, bh);
    c.font = '600 10px Cinzel, serif'; c.fillStyle = '#3b3021';
    c.fillText(scope === 'rivendell' ? 'Imladris Valley · North ↑' : 'Middle-earth Corridor · North ↑', bx + 8, by + 13);
    c.font = '11px Cormorant Garamond, serif'; c.fillStyle = '#59432b';
    c.fillText('◆ Camp  ● Liberated  Red line: Lava  ▬ Morannon', bx + 8, by + 30);

    // Scale bar
    const barWorld = scope === 'rivendell' ? 100 : scope === 'mordor' ? 100 : 300;
    const barPx = barWorld * scale, sx = W - barPx - 26, sy = H - 18;
    c.strokeStyle = '#3b2c1c'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(sx, sy - 4); c.lineTo(sx, sy); c.lineTo(sx + barPx, sy); c.lineTo(sx + barPx, sy - 4); c.stroke();
    c.font = '600 10px Cinzel, serif'; c.fillStyle = '#3b2c1c'; c.textAlign = 'center';
    c.fillText(`${barWorld} m`, sx + barPx / 2, sy - 7);
    c.textAlign = 'left';
  }

  const [px, py] = project(pos.x, pos.z);
  const dx = Math.sin(aragorn.yaw), dz = Math.cos(aragorn.yaw), s = W > 400 ? 9 : 6;
  c.fillStyle = '#8d2f1c'; c.strokeStyle = '#f7ebc9'; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(px + dx * s, py + dz * s); c.lineTo(px - dx * s - dz * s * 0.55, py - dz * s + dx * s * 0.55); c.lineTo(px - dx * s + dz * s * 0.55, py - dz * s - dx * s * 0.55); c.closePath(); c.fill(); c.stroke();
  c.strokeStyle = 'rgba(91,65,34,0.6)'; c.lineWidth = 1.5; c.strokeRect(1, 1, W - 2, H - 2);
  c.restore();
}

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
  document.getElementById('music-track-name').textContent = audio.musicMode === 'mordor'
    ? 'Track: Original Mordor war-drum & brass soundscape'
    : audio.musicMode === 'gondor'
      ? 'Track: Original Gondor brass horns & field drums'
      : 'Track: Original built-in score (elven, Gondor & Mordor realms)';
  if (!audio.enabled) await audio.setEnabled(true);
  syncMusicBtn();
});

const musicModeSel = document.getElementById('music-mode');
if (musicModeSel) {
  musicModeSel.addEventListener('change', () => {
    audio.setMusicMode(musicModeSel.value);
    document.getElementById('music-track-name').textContent = musicModeSel.value === 'mordor'
      ? 'Track: Original Mordor war-drum & brass soundscape'
      : musicModeSel.value === 'elven'
        ? 'Track: Original elven harp, choir & river echoes'
        : musicModeSel.value === 'gondor'
          ? 'Track: Original Gondor brass horns & field drums'
          : 'Track: Auto by realm (Elven ↔ Gondor horns ↔ Mordor march)';
  });
}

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
  sketch.normalScale = name === 'ultra' ? 0.78 : name === 'high' ? 0.58 : 0.45;
  sketch.maxPixels = name === 'ultra' ? 34000000 : name === 'high' ? 10000000 : 6000000;
  const shadowSize = name === 'ultra' ? 4096 : name === 'high' ? 2048 : 1536;
  if (sun.shadow.mapSize.x !== shadowSize) {
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  renderer.shadowMap.needsUpdate = true;
  shadowDirty = true;
  sketch.setSize(window.innerWidth * ratio, window.innerHeight * ratio);
  const btn = document.getElementById('btn-quality');
  btn.innerHTML = `${qualityLabels[name]} <kbd>Q</kbd>`;
  btn.setAttribute('aria-pressed', String(name === 'ultra'));
  btn.title = name === 'ultra' ? 'Ultra · 10× pixel sampling + 4× MSAA. P saves a 10× pixel PNG.' : 'High detail · Q cycles High / Ultra 10× / Balanced';
  adapted = false; lowFpsTime = 0;
  updateDistanceCulling();
  return quality;
}
document.getElementById('btn-quality').addEventListener('click', () => {
  setQuality(quality === 'high' ? 'ultra' : quality === 'ultra' ? 'balanced' : 'high');
});

function savePhoto() {
  const width = window.innerWidth, height = window.innerHeight;
  const oldRatio = renderer.getPixelRatio(), oldSS = sketch.ss, oldMax = sketch.maxPixels;
  const profile = computeExportProfile(width, height, oldRatio, renderer.capabilities.maxTextureSize);
  let url;
  try {
    renderer.setPixelRatio(profile.scale);
    renderer.setSize(width, height);
    sketch.ss = profile.ss;
    sketch.maxPixels = Number.POSITIVE_INFINITY;
    sketch.setSize(profile.inputWidth, profile.inputHeight);
    url = sketch.captureDataURL();
  } finally {
    renderer.setPixelRatio(oldRatio);
    renderer.setSize(width, height);
    sketch.ss = oldSS; sketch.maxPixels = oldMax;
    sketch.setSize(width * oldRatio, height * oldRatio);
  }
  const areaRatio = profile.scale * profile.scale;
  const pixelLabel = areaRatio.toFixed(areaRatio >= 9.995 ? 0 : 2);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rivendell-coloured-pencil-${pixelLabel}x-${Date.now()}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (areaRatio < 9.995) showToast(`PNG exported at ${pixelLabel}× pixels · GPU-safe limit`);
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

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (isAnyModalOpen()) return;
  if (e.button !== 0 && e.button !== 2) return;
  if (birdMode) {
    if (e.button === 2) {
      panDragging = true;
      lastX = e.clientX; lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
      return;
    }
  }
  musicPanel.classList.add('hidden');
  btnMusicMenu.setAttribute('aria-expanded', 'false');

  if (!birdMode) {
    if (e.button === 2) {
      e.preventDefault();
      combat.setBlock(true);
      return;
    }
    if (e.shiftKey) {
      combat.heavyAttack(camYaw);
      return;
    }
    if (document.pointerLockElement === canvas) {
      combat.lightAttack(camYaw);
      return;
    }
  }

  if (e.button !== 0) return;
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
      clampBirdTargetBounds();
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
  if (e.button === 2) combat.setBlock(false);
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

canvas.addEventListener('pointercancel', () => { dragging = false; panDragging = false; combat.setBlock(false); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (birdMode) {
    birdDist = THREE.MathUtils.clamp(birdDist * Math.exp(e.deltaY * 0.0011), 35, 1800);
    updateBirdCamera(0, true);
  } else {
    targetDist = Math.max(1.4, Math.min(26, targetDist * (1 + e.deltaY * 0.0011)));
  }
}, { passive: false });

const reticle = document.getElementById('reticle');
document.addEventListener('pointerlockchange', () => {
  reticle.classList.toggle('on', document.pointerLockElement === canvas);
  keys.clear();
  combat.setBlock(false);
});

document.querySelectorAll('[data-bird-preset]').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    applyBirdPreset(btn.dataset.birdPreset, false);
  });
});
const campRevisitBtn = document.getElementById('btn-camp-revisit');
if (campRevisitBtn) {
  campRevisitBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const st = combat.getHUDState();
    const id = st.camp?.id || combat.lastLiberatedCamp?.id;
    if (id) showToast('Camp secured permanently — defeated enemies do not return · 营地已永久解放，敌军不会复活');
  });
}

function dodgeDirectionFromInput() {
  let ix = 0, iz = 0;
  const p1Arrows = !party.p2Human;
  if (keys.has('KeyW') || (p1Arrows && keys.has('ArrowUp'))) iz += 1;
  if (keys.has('KeyS') || (p1Arrows && keys.has('ArrowDown'))) iz -= 1;
  if (keys.has('KeyD') || (p1Arrows && keys.has('ArrowRight'))) ix += 1;
  if (keys.has('KeyA') || (p1Arrows && keys.has('ArrowLeft'))) ix -= 1;
  if (ix === 0 && iz === 0) return [-Math.sin(camYaw), -Math.cos(camYaw)];
  const l = Math.hypot(ix, iz); ix /= l; iz /= l;
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  return [fx * iz + rx * ix, fz * iz + rz * ix];
}

window.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
  if (e.code === 'KeyM' && mapDlg.open) { mapDlg.close(); return; }
  if (e.code === 'KeyH' && helpDlg.open) { helpDlg.close(); return; }
  if (isAnyModalOpen()) return;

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
        if (birdMode || combat.currentSwing) return;
        if (party.activeKind === 'gandalf') {
          const on = aragorn.toggleSword();
          document.getElementById('weapon-state').textContent = on ? 'Gandalf · Staff Radiance ON (F)' : 'Gandalf · G Light Bolt / R Flame of Anor';
          return;
        }
        const drawn = aragorn.toggleSword();
        document.getElementById('weapon-state').textContent = drawn ? 'Andúril drawn · G Combo' : 'Andúril sheathed';
        return;
      }
      case 'KeyG':
        e.preventDefault();
        if (!birdMode) {
          const f = camera.getWorldDirection(new THREE.Vector3());
          combat.lightAttack(Math.atan2(-f.x, -f.z), { pitch: Math.asin(THREE.MathUtils.clamp(f.y, -0.95, 0.95)) });
        }
        return;
      case 'KeyR':
        e.preventDefault();
        if (!birdMode) combat.heavyAttack(camYaw);
        return;
      case 'KeyX':
      case 'AltLeft':
        e.preventDefault();
        if (!birdMode) {
          const [dx, dz] = dodgeDirectionFromInput();
          combat.tryDodge(dx, dz);
        }
        return;
      case 'Tab':
        e.preventDefault();
        if (!birdMode) combat.toggleLockOn(camYaw);
        return;
      case 'Digit1': applyBirdPreset('imladris'); return;
      case 'Digit2': applyBirdPreset('mordor_vista'); return;
      case 'Digit3': applyBirdPreset('black_gate'); return;
      case 'Digit4': applyBirdPreset('two_realms'); return;
      case 'Digit5': applyBirdPreset('minas_tirith'); return;
      case 'KeyP': savePhoto(); return;
      case 'KeyK': if (!birdMode) party.switchHero(); return;
      case 'KeyY': if (!birdMode) party.toggleDuo(); return;
      case 'KeyJ': if (!birdMode) party.toggleP2Human(); return;
      case 'Escape':
        closeNpcDialog();
        combat.setBlock(false);
        musicPanel.classList.add('hidden');
        btnMusicMenu.setAttribute('aria-expanded', 'false');
        return;
      default: break;
    }
  }

  if (party.p2Human && party.setP2Key(e.code, true, e.repeat)) {
    e.preventDefault();
    return;
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
    e.preventDefault();
    keys.add(e.code);
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  party.setP2Key(e.code, false);
});
window.addEventListener('blur', () => { keys.clear(); party.clearP2Keys(); dragging = false; panDragging = false; combat.setBlock(false); });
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
  const vyaw = birdMode ? birdYaw : camYaw;
  const fx = -Math.sin(vyaw), fz = -Math.cos(vyaw);
  const deg = (((Math.atan2(fx, -fz) * 180 / Math.PI) % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const arrows = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  const idx = Math.round(deg / 45) % 8;
  return `${dirs[idx]} ${arrows[idx]} ${Math.round(deg)}°`;
}

let localAtlasCanvas = null, localAtlasView = null;

function drawLocalRegionalMinimap() {
  if (!localAtlasCanvas) {
    localAtlasCanvas = document.createElement('canvas');
    localAtlasCanvas.width = 2100; localAtlasCanvas.height = 2100;
    drawWorldOverview(localAtlasCanvas, 'all');
    localAtlasView = overviewView('all', localAtlasCanvas.width, localAtlasCanvas.height);
  }
  const av = localAtlasView, scale = av.scale;
  const rx = birdMode ? birdTarget.x : pos.x, rz = birdMode ? birdTarget.z : pos.z;
  const atlasPx = (wx) => localAtlasCanvas.width / 2 + (wx - av.cx) * scale;
  const atlasPy = (wz) => localAtlasCanvas.height / 2 + (wz - av.cz) * scale;
  const spanWorld = mordorDomainAt(rx, rz) || mordorAtmosphere(rx, rz).ash > 0.2 ? 560 : 680;
  const sw = Math.min(localAtlasCanvas.width, spanWorld * scale);
  const sh = Math.min(localAtlasCanvas.height, spanWorld * scale);
  const sx = THREE.MathUtils.clamp(atlasPx(rx) - sw / 2, 0, localAtlasCanvas.width - sw);
  const sy = THREE.MathUtils.clamp(atlasPy(rz) - sh / 2, 0, localAtlasCanvas.height - sh);
  mctx.drawImage(localAtlasCanvas, sx, sy, sw, sh, 0, 0, miniCanvas.width, miniCanvas.height);
  const toMini = (wx, wz) => [((atlasPx(wx) - sx) / sw) * miniCanvas.width, ((atlasPy(wz) - sy) / sh) * miniCanvas.height];

  // Live camp markers & player heading cone on top of cached map
  for (const camp of combat.camps) {
    const [x, y] = toMini(camp.x, camp.z);
    if (x < 0 || x > miniCanvas.width || y < 0 || y > miniCanvas.height) continue;
    mctx.fillStyle = camp.state === 'liberated' ? '#2f7a46' : camp.state === 'guards_broken' ? '#d8962b' : '#a62618';
    mctx.strokeStyle = '#fff2d2'; mctx.lineWidth = 1.3;
    mctx.beginPath(); mctx.arc(x, y, 4.2, 0, Math.PI * 2); mctx.fill(); mctx.stroke();
  }
  const [px, py] = toMini(rx, rz);
  const viewYaw = birdMode ? birdYaw : camYaw;
  const fx = -Math.sin(viewYaw), fz = -Math.cos(viewYaw);
  if (birdMode) {
    const mr = document.getElementById('minimap-realm');
    if (mr) mr.textContent = inMinasTirithRect(rx, rz) ? 'Minas Tirith' : rx > 700 ? 'Mordor' : 'Wilderland';
  }
  mctx.strokeStyle = 'rgba(40,28,16,0.55)'; mctx.lineWidth = 1.2;
  mctx.beginPath();
  mctx.moveTo(px, py); mctx.lineTo(px + fx * 24 - fz * 11, py + fz * 24 + fx * 11);
  mctx.moveTo(px, py); mctx.lineTo(px + fx * 24 + fz * 11, py + fz * 24 - fx * 11);
  mctx.stroke();
  const dx = birdMode ? -Math.sin(viewYaw) : Math.sin(aragorn.yaw), dz = birdMode ? -Math.cos(viewYaw) : Math.cos(aragorn.yaw);
  mctx.fillStyle = birdMode ? '#2e6f8e' : '#7a3b18'; mctx.strokeStyle = '#fff4d6'; mctx.lineWidth = 1.5;
  mctx.beginPath();
  mctx.moveTo(px + dx * 8, py + dz * 8);
  mctx.lineTo(px - dx * 5 - dz * 5, py - dz * 5 + dx * 5);
  mctx.lineTo(px - dx * 5 + dz * 5, py - dz * 5 - dx * 5);
  mctx.closePath(); mctx.fill(); mctx.stroke();
  mctx.strokeStyle = '#3c2e1c'; mctx.lineWidth = 2; mctx.strokeRect(2, 2, miniCanvas.width - 4, miniCanvas.height - 4);
}

function updateMiniRealmTitle() {
  const mr = document.getElementById('minimap-realm');
  if (!mr) return;
  const rx = birdMode ? birdTarget.x : pos.x, rz = birdMode ? birdTarget.z : pos.z;
  if (inMinasTirithRect(rx, rz)) { mr.textContent = 'Minas Tirith'; return; }
  const atm = mordorAtmosphere(rx, rz);
  if (atm.morgul > 0.3) mr.textContent = 'Morgul Vale';
  else if (atm.ash > 0.25 || (rx > 860 && rz > 760)) mr.textContent = 'Mordor';
  else if (Math.hypot(rx, rz + 15) < 175) mr.textContent = 'Imladris';
  else mr.textContent = 'Wilderland';
}

function drawMinimap() {
  const refX = birdMode ? birdTarget.x : pos.x, refZ = birdMode ? birdTarget.z : pos.z;
  if (Math.hypot(refX, refZ + 15) >= 165) { drawLocalRegionalMinimap(); updateMiniRealmTitle(); return; }
  updateMiniRealmTitle();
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
  const mYaw = birdMode ? birdYaw : camYaw;
  const fx = -Math.sin(mYaw), fz = -Math.cos(mYaw);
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

const hpFillEl = document.getElementById('hp-fill'), hpChipEl = document.getElementById('hp-chip'), hpTextEl = document.getElementById('hp-text');
const stamFillEl = document.getElementById('stam-fill'), stamTextEl = document.getElementById('stam-text');
const campWidgetEl = document.getElementById('camp-widget'), campNameEl = document.getElementById('camp-name');
const campStateEl = document.getElementById('camp-state'), campWaveEl = document.getElementById('camp-wave');
const killCountEl = document.getElementById('kill-count'), runeCountEl = document.getElementById('rune-count');
const bossWrapEl = document.getElementById('boss-bar-wrap'), bossNameEl = document.getElementById('boss-name'), bossFillEl = document.getElementById('boss-fill');
const revisitBtnEl = document.getElementById('btn-camp-revisit'), vignetteEl = document.getElementById('damage-vignette');

function updateHudText() {
  const st = combat.getHUDState();
  posStateEl.textContent = `Explored ${visited.size}/${ALL_ZONES.length}` + (combat.kills > 0 ? ` · Felled ${combat.kills}` : '');
  if (st.technique) {
    weaponStateEl.textContent = `${st.technique.nameEn} · ${st.technique.nameZh} [${st.technique.input}]`;
  } else if (party.activeKind === 'gandalf') {
    weaponStateEl.textContent = aragorn.beaconOn ? 'Gandalf · Staff Radiance ON (F)' : 'Gandalf · G Light Bolt / R Flame of Anor';
  } else {
    weaponStateEl.textContent = aragorn.swordDrawn ? 'Andúril · G Combo / R Heavy' : 'Andúril sheathed (F)';
  }
  if (party.duo) {
    const comp = party.companion, mH = combat.playerMaxHp;
    const an = document.getElementById('ally-name'), at = document.getElementById('ally-hp-text'), af = document.getElementById('ally-hp-fill');
    if (an) an.textContent = `${comp.nameEn} · ${comp.down ? 'DOWN · 倒地' : party.p2Human ? 'P2' : 'AI Companion'}`;
    if (at) at.textContent = `${Math.ceil(comp.hp)} / ${mH}`;
    if (af) af.style.width = `${Math.max(0, Math.min(100, comp.hp / mH * 100))}%`;
  }
  compassLabel.textContent = compassText();

  const hpPct = THREE.MathUtils.clamp(st.hp / st.maxHp * 100, 0, 100);
  if (hpFillEl) hpFillEl.style.width = `${hpPct}%`;
  if (hpChipEl) hpChipEl.style.width = `${hpPct}%`;
  if (hpTextEl) hpTextEl.textContent = `${Math.ceil(st.hp)} / ${st.maxHp}`;
  const regenTag = document.getElementById('regen-tag');
  if (regenTag) regenTag.classList.toggle('active', st.hp < st.maxHp - 0.05 && st.hp > 0);
  if (stamFillEl) stamFillEl.style.width = `${THREE.MathUtils.clamp(st.stamina / st.maxStamina * 100, 0, 100)}%`;
  if (stamTextEl) stamTextEl.textContent = `${Math.round(st.stamina)}`;

  const mHere = mordorAtmosphere(pos.x, pos.z);
  const showCamp = !!(st.camp || st.inCombat || st.boss || mHere.ash > 0.22 || mHere.morgul > 0.3) && !inMinasTirithRect(pos.x, pos.z);
  if (campWidgetEl) campWidgetEl.classList.toggle('hidden', !showCamp);
  if (showCamp) {
    const c = st.camp;
    if (campNameEl) campNameEl.textContent = c ? c.nameEn : (st.boss ? st.boss.nameEn : 'Skirmish in Mordor');
    if (campStateEl) {
      const state = c ? c.state : 'hostile';
      campStateEl.className = 'camp-badge' + (state === 'liberated' ? ' liberated' : state === 'guards_broken' ? ' broken' : '');
      campStateEl.textContent = state === 'liberated' ? 'Liberated · 已解放' : state === 'guards_broken' ? 'Guards Broken · 破营' : state === 'contested' ? 'Contested · 交战中' : 'Sauron’s Domain · 魔多疆域';
    }
    if (campWaveEl) campWaveEl.textContent = c && c.wave > 0 && c.state === 'contested' ? `Wave ${c.wave}/${c.totalWaves} · ${c.alive}` : '';
    if (killCountEl) killCountEl.textContent = String(st.kills);
    if (runeCountEl) runeCountEl.textContent = String(st.runes);
    if (revisitBtnEl) revisitBtnEl.classList.toggle('hidden', !c?.canRevisit);
  }
  if (bossWrapEl) bossWrapEl.classList.toggle('hidden', !st.boss);
  if (st.boss) {
    if (bossNameEl) bossNameEl.textContent = `${st.boss.nameEn} · ${st.boss.nameZh || ''}`;
    if (bossFillEl) bossFillEl.style.width = `${THREE.MathUtils.clamp(st.boss.hp / st.boss.maxHp * 100, 0, 100)}%`;
  }
  if (vignetteEl) {
    const lowHp = st.hp < st.maxHp * 0.28 ? 0.42 : 0;
    vignetteEl.style.opacity = String(Math.min(0.85, Math.max(combat.vignette || 0, lowHp)));
  }

  if (birdMode) updateBirdHintTitle();

  const downAlly = birdMode ? null : party.nearDownedAlly(pos);
  const cPrompt = birdMode || downAlly ? null : combat.getPrompt();
  const near = birdMode || downAlly || cPrompt || combat.inCombat ? null : npcs.findNearest(pos, 3.9);
  const poi = near || downAlly || birdMode || cPrompt ? null : nearestPoi();
  if (downAlly) {
    interactPromptEl.textContent = `E · Revive ${downAlly.nameEn} · 扶起${downAlly.nameZh}`;
    interactPromptEl.classList.remove('hidden');
  } else if (cPrompt) {
    interactPromptEl.textContent = cPrompt;
    interactPromptEl.classList.remove('hidden');
  } else if (near) {
    interactPromptEl.textContent = `E · Speak with ${near.nameEn}（交谈）`;
    interactPromptEl.classList.remove('hidden');
  } else if (poi) {
    const legacyNames = { ring: 'Inspect the One Ring · 查看魔戒', narsil: 'Inspect Narsil · 查看纳熙尔碎片', forge: 'Inspect the Forge · 查看锻造台' };
    interactPromptEl.textContent = `E · ${poi.label || legacyNames[poi.kind] || 'Inspect · 查看'}`;
    interactPromptEl.classList.remove('hidden');
  } else {
    interactPromptEl.classList.add('hidden');
  }
}

const cFogRiv = new THREE.Color(0xb9c9c7), cFogAsh = new THREE.Color(0x524049), cFogMarsh = new THREE.Color(0x5b7475), cFogMorg = new THREE.Color(0x4b6f5b);
const cFogWork = new THREE.Color(), cHemiWork = new THREE.Color();
const cHemiAsh = new THREE.Color(0xffc2aa), cGroundAsh = new THREE.Color(0x4e4458), cSunAsh = new THREE.Color(0xff9b62), cSkyFillAsh = new THREE.Color(0xb8d2f2);

function updateAtmosphere(dt) {
  const rx = birdMode ? birdTarget.x : pos.x, rz = birdMode ? birdTarget.z : pos.z;
  const m = mordorAtmosphere(rx, rz);
  if (atmosphereSnap || dt <= 0) {
    curAsh = m.ash; curMarsh = m.marsh; curMorgul = m.morgul; curGondor = m.gondor || 0;
    atmosphereSnap = false;
  } else {
    const k = Math.min(1, dt * 1.8);
    curAsh += (m.ash - curAsh) * k;
    curMarsh += (m.marsh - curMarsh) * k;
    curMorgul += (m.morgul - curMorgul) * k;
    curGondor += ((m.gondor || 0) - curGondor) * k;
  }

  cFogWork.copy(cFogRiv).lerp(cFogMarsh, Math.min(1, curMarsh * 0.85));
  cFogWork.lerp(cFogMorg, Math.min(0.85, curMorgul * 0.8));
  cFogWork.lerp(cFogAsh, curAsh);
  scene.fog.color.copy(cFogWork);
  scene.background.copy(cFogWork);
  scene.fog.near = 260 + curAsh * 70 - curMarsh * 115;
  scene.fog.far = 4600 - curAsh * 400 - curMarsh * 1650;

  const skyU = world.landscape.skyUniforms;
  if (skyU) {
    skyU.uAsh.value = curAsh;
    skyU.uMarsh.value = Math.max(curMarsh, curMorgul * 0.5);
  }
  hemi.color.copy(cHemiWork.setHex(0xfff5e0)).lerp(cHemiAsh, curAsh * 0.85);
  hemi.groundColor.setHex(0x8f8878).lerp(cGroundAsh, curAsh);
  hemi.intensity = 1.24 + curAsh * 0.14;
  sun.color.setHex(0xffd9a3).lerp(cSunAsh, curAsh);
  sun.intensity = 1.95 - curAsh * 0.78;
  skyFill.color.setHex(0xdce9f5).lerp(cSkyFillAsh, curAsh);
  skyFill.intensity = 0.42 + curAsh * 0.56;

  sketch.uniforms.uAsh.value = curAsh;
  sketch.uniforms.uMarsh.value = Math.max(curMarsh, curMorgul * 0.5);
  aragorn.setBladeGlow(0.05 + curAsh * 0.62);
  audio.setMordorMix(curAsh * (1 - curMorgul * 0.3));
  audio.setGondorMix(curGondor);

  const inRivShadowAnchor = !birdMode && Math.hypot(pos.x, pos.z + 15) < 150;
  if (inRivShadowAnchor) {
    sun.position.set(-85, 108, 72);
    sun.target.position.set(0, 8, -12);
  } else {
    const fx = Math.round((birdMode ? birdTarget.x : pos.x) / 4) * 4;
    const fy = Math.round((birdMode ? birdTarget.y : pos.y) / 4) * 4;
    const fz = Math.round((birdMode ? birdTarget.z : pos.z) / 4) * 4;
    sun.target.position.set(fx, fy, fz);
    sun.position.set(fx - 85, fy + 100, fz + 84);
  }
  sun.target.updateMatrixWorld();
}

const distanceCulledMeshes = [];
let normalDetail;
scene.updateMatrixWorld(true);
scene.traverse((o) => {
  if (!o.isMesh || !(o.userData.maxViewDistance > 0)) return;
  if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
  if (!o.geometry.boundingSphere) return;
  const center = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
  distanceCulledMeshes.push({ mesh: o, cx: center.x, cy: center.y, cz: center.z, r: o.geometry.boundingSphere.radius, maxD: o.userData.maxViewDistance });
});
normalDetail = new NormalDetailController(scene);

function updateDistanceCulling() {
  const cam = camera.position;
  for (let i = 0; i < distanceCulledMeshes.length; i++) {
    const c = distanceCulledMeshes[i];
    const d = Math.hypot(cam.x - c.cx, (cam.y - c.cy) * 0.6, cam.z - c.cz) - c.r;
    c.mesh.visible = d < c.maxD;
  }
  const normalPixels = birdMode ? (quality === 'ultra' ? 26 : quality === 'high' ? 42 : 54) : (quality === 'ultra' ? 12 : quality === 'high' ? 18 : 24);
  const colourPixels = birdMode ? (quality === 'ultra' ? 1.4 : quality === 'high' ? 2.2 : 2.8) : 0;
  normalDetail.update(camera, window.innerHeight, normalPixels, colourPixels);
  if (normalDetail.stats.shadowChanged > 0) shadowDirty = true;
}

let zoneTimer = 0, hudTimer = 0, cullTimer = 0, fpsAccum = 0, fpsFrames = 0, fpsValue = 60, lowFpsTime = 0, adapted = false;
let lastTime = performance.now(), simTime = 0, paused = false;
let shadowTimer = 0, shadowDirty = true;
const lastShadowAnchor = new THREE.Vector3(Infinity, Infinity, Infinity);

function updateShadowScheduling(dt) {
  shadowTimer += dt;
  if (sun.target.position.distanceToSquared(lastShadowAnchor) > 0.01) {
    lastShadowAnchor.copy(sun.target.position);
    shadowDirty = true;
  }
  const interval = birdMode ? 1 / 6 : 1 / 12;
  if (shadowDirty || shadowTimer >= interval) {
    renderer.shadowMap.needsUpdate = true;
    shadowTimer = 0;
    shadowDirty = false;
  }
}

function stepSimulation(dt, advanceNpcs = true) {
  simTime += dt;
  let rem = dt;
  while (rem > 1e-5) { const h = Math.min(1 / 60, rem); stepPlayer(h); rem -= h; }
  party.update(dt, { camYaw, camPitch, birdMode, paused: isAnyModalOpen() || !npcDialogEl.classList.contains('hidden') });
  combat.update(dt, simTime, pos, camera, {
    camYaw, birdMode, modalOpen: isAnyModalOpen(), dialogueOpen: !npcDialogEl.classList.contains('hidden'),
  });
  if (advanceNpcs) npcs.update(dt, simTime, pos, camera, window.innerWidth, window.innerHeight, false);
}

function frame(now) {
  if (paused) { lastTime = now; requestAnimationFrame(frame); return; }
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.25, Math.max(0.001, rawDt));
  if (rawDt > 0.5) combat.resetTechniqueChain();

  stepSimulation(dt, true);
  updateAtmosphere(dt);
  updateCamera(Math.min(dt, 0.05), false);

  world.update(simTime, dt, pos, camera, { birdMode });
  updateShadowScheduling(dt);

  if (activeNpc && !npcDialogEl.classList.contains('hidden')) {
    dialogTimer -= dt;
    if (dialogTimer <= 0) closeNpcDialog();
  }

  zoneTimer += dt;
  if (zoneTimer > 0.25) { zoneTimer = 0; updateZone(true); }
  waterProxTimer += dt;
  if (waterProxTimer > 0.12) { waterProxTimer = 0; updateWaterProximity(); }
  cullTimer += dt;
  if (cullTimer > 0.45) { cullTimer = 0; updateDistanceCulling(); }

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
      sun.shadow.mapSize.set(1536, 1536);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      renderer.shadowMap.needsUpdate = true;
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
  THREE, scene, camera, renderer, sketch, physics, aragorn, pos, keys,
  zones: ALL_ZONES, rivendellZones: ZONES, mordorZones: MORDOR_ZONES, gondorZones: MINAS_TIRITH_ZONES,
  npcs, audio, runeReveal, world, combat, party, gandalf: gandalfRig, normalDetail,
  teleportById: (id) => {
    const z = ALL_ZONES.find(zz => zz.id === id);
    if (z) teleportToZone(z, false);
    return !!z;
  },
  teleportToZone: (zoneOrId, reveal = true) => {
    const z = typeof zoneOrId === 'string' ? ALL_ZONES.find(zz => zz.id === zoneOrId) : zoneOrId;
    if (!z) return false;
    teleportToZone(z, reveal);
    return true;
  },
  setMapScope: (scope) => {
    const btn = document.querySelector(`[data-map-scope="${scope}"]`);
    if (!btn) return false;
    btn.click();
    return currentMapScope === scope;
  },
  applyBirdPreset,
  getCombat: () => combat.getHUDState(),
  setCamera: (yaw, pitch, dist) => { camYaw = yaw; camPitch = pitch; if (dist) targetDist = dist; updateCamera(1, true); },
  setPaused: (p) => { paused = p; lastTime = performance.now(); },
  toggleBird,
  setQuality,
  getMapModel,
  drawMaps: () => { drawWorldOverview(); drawMinimap(); },
  setBirdCamera: (yaw = birdYaw, pitch = birdPitch, dist = birdDist, target = null) => {
    if (!birdMode) toggleBird(true);
    birdYaw = yaw; birdPitch = THREE.MathUtils.clamp(pitch, 0.10, 1.47); birdDist = THREE.MathUtils.clamp(dist, 35, 1800);
    if (target) birdTarget.set(target[0], target[1], target[2]);
    clampBirdTargetBounds();
    updateBirdCamera(1, true);
  },
  renderNow: () => {
    updateAtmosphere(0);
    updateDistanceCulling();
    updateZone(false);
    drawMinimap();
    updateHudText();
    npcs.updateLabels(camera, window.innerWidth, window.innerHeight);
    world.update(simTime, 0, pos, camera, { birdMode });
    updateShadowScheduling(0);
    fpsStateEl.textContent = `${fpsValue.toFixed(0)} fps`;
    camera.updateMatrixWorld(true);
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
    atmosphereSnap = true;
    updateAtmosphere(0);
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
    for (let i = 0; i < n; i++) {
      stepSimulation(dt, true);
      updateAtmosphere(dt);
      world.update(simTime, dt, pos, camera, { birdMode });
    }
    updateCamera(dt, true);
    updateZone(false);
    drawMinimap();
    updateHudText();
  },
  getState: () => ({
    heroKind: party.activeId, duo: party.duo, p2Human: party.p2Human, beaconOn: !!aragorn.beaconOn, party: party.getSummary(),
    pos: [pos.x, pos.y, pos.z],
    zone: currentZone?.id || null,
    visited: visited.size,
    zoneCount: ALL_ZONES.length,
    onGround, mode: sketch.mode, view: birdMode ? 'bird' : 'explore', transitioning: !!viewTransition, birdDist, birdYaw, birdPitch, music: audio.enabled,
    waterDistance: lastWaterDistance, ambienceGain: audio.ambBus?.gain?.value ?? 0,
    nearNpc: npcs.findNearest(pos, 3.9)?.id || null,
    dialogOpen: !npcDialogEl.classList.contains('hidden'),
    runeActive: document.getElementById('rune-stage').classList.contains('active'),
    fps: fpsValue, passStats: sketch.lastStats || null,
    quality, sampleRatio: sketch.rtColor.width * sketch.rtColor.height / (window.innerWidth * window.innerHeight), samples: sketch.rtColor.samples,
    normalSize: [sketch.rtNormal.width, sketch.rtNormal.height], detailLod: normalDetail.getStats(), shadowSize: sun.shadow.mapSize.x,
    cameraFar: camera.far, fogDensity: scene.fog.density ?? 0, fogNear: scene.fog.near ?? null, fogFar: scene.fog.far ?? null,
    terrainMatched: !!physics.groundSampler,
    playableRadius: world.landscape.stats.playableRadius, terrainRadius: world.landscape.stats.terrainRadius,
    worldAreaKm2: Math.PI * world.landscape.stats.playableRadius ** 2 / 1000000,
    forestInstances: world.landscape.stats.forestInstances,
    exportSize: [Math.round(window.innerWidth * Math.sqrt(10)), Math.round(window.innerHeight * Math.sqrt(10))],
    ash: curAsh, marsh: curMarsh, morgul: curMorgul, gondorMix: curGondor, compass: compassText(), musicMode: audio.musicMode, mordorMix: audio.mordorMix, gondorAudioMix: audio.gondorMix,
    whiteTreeBlooming: world.gondor?.whiteTreeState?.blooming ?? false,
    morannonGate: world.mordor?.outerWorks?.gateState?.openAngle ?? 0,
    baradGate: world.mordor?.fortresses?.baradGateState?.openAngle ?? 0,
    combat: {
      hp: combat.playerHp, maxHp: combat.playerMaxHp, stamina: combat.playerStamina,
      kills: combat.kills, runes: combat.runes, score: combat.score, shieldsBroken: combat.shieldsBroken, parries: combat.parries,
      enemies: combat.enemies.length, bricks: combat.bricks.length, projectiles: combat.projectiles.length,
      camps: combat.camps.map(c => ({ id: c.id, state: c.state, wave: c.wave })),
    },
  }),
};
