import * as THREE from 'three';
import { buildOrcMinifig, ORC_TYPES } from './orc-minifig.js';
import { TechniqueTracker, TECHNIQUE_INFO } from './combat-techniques.js';
import {
  CAMPS,
  SPECIAL_SPAWNS,
  mordorTargetHeight,
  lavaAt,
  mordorWaterAt,
  mordorPlayableClamp,
} from './mordor-geo.js';

const PI2 = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hash01(n) {
  let x = (n | 0) + 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function angleDiff(a, b) {
  let d = (b - a) % PI2;
  if (d > Math.PI) d -= PI2;
  if (d < -Math.PI) d += PI2;
  return d;
}

const DEFAULT_W1 = ['snaga', 'snaga', 'snaga', 'snaga', 'mordor_orc', 'mordor_orc'];
const DEFAULT_W2 = ['snaga', 'snaga', 'mordor_orc', 'mordor_orc', 'mordor_orc', 'bow_orc', 'bow_orc'];
const wave3 = (nameEn, nameZh, types = ['morgul_uruk', 'morgul_uruk', 'mordor_orc', 'mordor_orc', 'bow_orc']) => [
  ...types, { type: 'captain', nameEn, nameZh },
];

export const CAMP_WAVE_DEFS = {
  mordor: [DEFAULT_W1, DEFAULT_W2, wave3('Uruk Captain', '强兽人头目')],
  slag_camp: [DEFAULT_W1, DEFAULT_W2, wave3('Slag-hill Uruk Captain', '渣山强兽人头目')],
  udun_camp: [DEFAULT_W1, DEFAULT_W2, wave3('Uruk Captain of Udun', '乌顿强兽人头目', ['morgul_uruk', 'morgul_uruk', 'mordor_orc', 'mordor_orc', 'bow_orc'])],
  isen_camp: [
    ['snaga', 'snaga', 'mordor_orc', 'mordor_orc', 'bow_orc'],
    ['mordor_orc', 'mordor_orc', 'morgul_uruk', 'mordor_orc', 'bow_orc', 'bow_orc'],
    wave3('Iron-mouth Uruk Captain', '铁颚门强兽人头目', ['morgul_uruk', 'morgul_uruk', 'bow_orc', 'bow_orc']),
  ],
  gorgoroth_camp: [DEFAULT_W1, DEFAULT_W2, wave3('Gorgoroth Pit-Chief', '戈埚洛斯坑主')],
  road_camp: [DEFAULT_W1, [...DEFAULT_W2, 'morgul_uruk'], wave3('Forge-Camp Chieftain', '锻造营头领')],
  barad_camp: [
    ['mordor_orc', 'mordor_orc', 'mordor_orc', 'bow_orc'],
    ['morgul_uruk', 'morgul_uruk', 'mordor_orc', 'bow_orc', 'bow_orc'],
    wave3('Uruk Captain of Barad-dur', '巴拉督尔强兽人头目', ['morgul_uruk', 'morgul_uruk', 'bow_orc', 'mordor_orc']),
  ],
  morgul_camp: [
    ['snaga', 'snaga', 'snaga', 'mordor_orc', 'mordor_orc'],
    ['morgul_uruk', 'morgul_uruk', 'mordor_orc', 'bow_orc', 'bow_orc'],
    wave3('Morgul Uruk Captain', '魔古尔强兽人队长', ['morgul_uruk', 'morgul_uruk', 'morgul_uruk', 'bow_orc']),
  ],
};

const WAVE_SIZE = [8, 10, 10];
const WAVE_REINFORCEMENTS = ['mordor_orc', 'morgul_uruk', 'bow_orc', 'snaga'];
for (const waves of Object.values(CAMP_WAVE_DEFS)) {
  for (let w = 0; w < waves.length; w++) {
    const list = waves[w];
    while (list.length < WAVE_SIZE[w]) {
      const type = WAVE_REINFORCEMENTS[(list.length + w) % WAVE_REINFORCEMENTS.length];
      if (w === 2) list.splice(list.length - 1, 0, type);
      else list.push(type);
    }
  }
}

function distSqPointSegment(px, py, pz, ax, ay, az, bx, by, bz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const len2 = abx * abx + aby * aby + abz * abz;
  let t = len2 > 1e-8 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / len2 : 0;
  t = clamp(t, 0, 1);
  const dx = px - (ax + abx * t), dy = py - (ay + aby * t), dz = pz - (az + abz * t);
  return dx * dx + dy * dy + dz * dz;
}

function makeRedEyeBannerTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3a1714';
  ctx.fillRect(0, 0, 256, 384);
  ctx.fillStyle = '#2a100e';
  for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 6, 384);
  ctx.strokeStyle = '#7d5b36';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 236, 364);
  ctx.fillStyle = '#1b100c';
  ctx.beginPath(); ctx.ellipse(128, 172, 92, 72, 0, 0, PI2); ctx.fill();
  ctx.fillStyle = '#d9481f';
  ctx.beginPath();
  ctx.moveTo(44, 172); ctx.quadraticCurveTo(128, 66, 212, 172); ctx.quadraticCurveTo(128, 278, 44, 172); ctx.fill();
  ctx.fillStyle = '#ff9d2e';
  ctx.beginPath(); ctx.ellipse(128, 172, 46, 62, 0, 0, PI2); ctx.fill();
  ctx.fillStyle = '#140b08';
  ctx.beginPath(); ctx.ellipse(128, 172, 11, 64, 0, 0, PI2); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeWhiteTreeBannerTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 384;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#202a3c';
  ctx.fillRect(0, 0, 256, 384);
  ctx.strokeStyle = '#c8cbd2';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 236, 364);
  ctx.strokeStyle = '#f0f2ee';
  ctx.fillStyle = '#f0f2ee';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(128, 300); ctx.lineTo(128, 160); ctx.stroke();
  ctx.lineWidth = 5;
  const branches = [[-70, -90], [70, -90], [-56, -120], [56, -120], [-34, -140], [34, -140]];
  for (const [bx, by] of branches) {
    ctx.beginPath(); ctx.moveTo(128, 200 + (Math.abs(bx) < 40 ? -20 : 0)); ctx.lineTo(128 + bx * 0.6, 165 + by * 0.4); ctx.lineTo(128 + bx, 150 + by * 0.5); ctx.stroke();
    ctx.beginPath(); ctx.arc(128 + bx, 150 + by * 0.5, 7, 0, PI2); ctx.fill();
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI;
    ctx.beginPath(); ctx.arc(128 + Math.cos(a) * 34, 296 + Math.sin(a) * 10, 5, 0, PI2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSectorGeometry(arc) {
  if (arc >= PI2 - 0.05) {
    const g = new THREE.CircleGeometry(1, 40);
    g.rotateX(-Math.PI / 2);
    return g;
  }
  const steps = 28;
  const positions = [0, 0, 0];
  for (let i = 0; i <= steps; i++) {
    const a = -arc / 2 + (i / steps) * arc;
    positions.push(Math.sin(a), 0, Math.cos(a));
  }
  const idx = [];
  for (let i = 1; i <= steps; i++) idx.push(0, i + 1, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeSlashArcGeometry() {
  // Narrow blade-glint streak with 4-component vertex alpha tapering cleanly to zero at both tips.
  const rMid = 2.35, arc = 2.35, steps = 32;
  const positions = [], uvs = [], colors = [];
  const p = (r, a, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
  const widthAt = (t) => (0.014 + Math.sin(Math.PI * t) * 0.11);
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps, t1 = (i + 1) / steps;
    const a0 = -arc / 2 + t0 * arc, a1 = -arc / 2 + t1 * arc;
    const w0 = widthAt(t0), w1 = widthAt(t1);
    const a = p(rMid - w0, a0, -0.01), b = p(rMid + w0, a0, 0.01), d = p(rMid - w1, a1, -0.01), e = p(rMid + w1, a1, 0.01);
    positions.push(...a, ...d, ...b, ...b, ...d, ...e);
    uvs.push(t0, 0, t1, 0, t0, 1, t0, 1, t1, 0, t1, 1);
    const c0 = Math.pow(Math.sin(Math.PI * t0), 0.85), c1 = Math.pow(Math.sin(Math.PI * t1), 0.85);
    colors.push(1, 1, 1, c0, 1, 1, 1, c1, 1, 1, 1, c0, 1, 1, 1, c0, 1, 1, 1, c1, 1, 1, 1, c1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.computeVertexNormals();
  return g;
}

export class CombatManager {
  constructor({ scene, physics, aragorn, runeReveal, audio, playerPos, hooks = {}, noVisuals = false, rigFactory = null } = {}) {
    this.scene = scene || new THREE.Scene();
    this.physics = physics || null;
    this.aragorn = aragorn || { root: new THREE.Group(), swordDrawn: false, yaw: Math.PI };
    this.runeReveal = runeReveal || null;
    this.audio = audio || null;
    this.playerPos = playerPos || new THREE.Vector3(0, 0, 0);
    this.hooks = hooks || {};
    this.noVisuals = !!noVisuals;
    this._customRigFactory = !!rigFactory;
    this.rigFactory = rigFactory || ((typeKey, overrides = {}) => buildOrcMinifig(typeKey, overrides));

    this.playerHp = 120;
    this.maxHpBonus = 0;
    this.killHealRatio = 0.5;
    this.hpRegenRatioPerSec = 0.03;
    this.killHealCount = 0;
    this.lastKillHealGained = 0;
    this.totalRegenHp = 0;
    this.heroKind = 'aragorn';
    this.playerStamina = 100;
    this.maxStamina = 100;
    this.kills = 0;
    this.runes = 0;
    this.score = 0;
    this.shieldsBroken = 0;
    this.parries = 0;
    this.heavyHits = 0;
    this.lightHits = 0;
    this.deaths = 0;

    this.enemies = [];
    this.defeatedSpawnIds = new Set();
    this.bricks = [];
    this.studs = [];
    this.projectiles = [];

    this.lockTarget = null;
    this.boss = null;
    this.inCombat = false;
    this.lastSafePos = this.playerPos.clone();
    this.vignette = 0;
    this.lowHpPulse = 0;
    this.shake = 0;
    this.lavaCooldown = 0;
    this.staminaDelay = 0;
    this.lastDamageTakenAt = -99;
    this.parryTimer = 0;
    this.blocking = false;
    this.blockPressedAt = -99;
    this.comboIndex = 0;
    this.comboWindow = 0;
    this.techniques = new TechniqueTracker();
    this.techniqueId = null;
    this.techniqueTimer = 0;
    this.queuedTechnique = null;
    this.rollTimer = 0;
    this.rollDirX = 0;
    this.rollDirZ = 1;
    this.rollDuration = 0.52;
    this.swingCounter = 0;
    this.currentSwing = null;
    this.playerDownTimer = 0;
    this.simClock = 0;
    this.queuedLight = false;
    this.lastCamYaw = 0;
    this.hurtInvuln = 0;
    this.guardBreakStun = 0;
    this.hurtTiltTimer = 0;
    this.lastLiberatedCamp = null;

    this._nextEnemyId = 1;
    this._spawnCounter = 0;
    this._lungeX = 0;
    this._lungeZ = 0;
    this._rigPool = new Map();
    this._pooledRigTotal = 0;
    this._brickMats = new Map();
    this._sfxCtx = null;
    this._sfxGain = null;
    this._noiseBuf = null;
    this._sfxLast = new Map();
    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._upVec = new THREE.Vector3(0, 1, 0);
    this._prevPlayerX = this.playerPos.x;
    this._prevPlayerZ = this.playerPos.z;
    this._playerVelX = 0;
    this._playerVelZ = 0;
    this._projectileSlots = [];
    this._slashPool = [];
    this._shockwaves = [];
    this._sectorGeoCache = new Map();
    this._sparkCursor = 0;
    this._sparks = [];

    if (this.aragorn.freezeTimer === undefined) this.aragorn.freezeTimer = 0;
    if (this.aragorn.rollDuration === undefined) this.aragorn.rollDuration = 0.52;
    if (this.aragorn.parryFlash === undefined) this.aragorn.parryFlash = 0;

    // Camp banner standards
    this.campPropsGroup = new THREE.Group();
    this.campPropsGroup.name = 'Mordor camp standards';
    this.scene.add(this.campPropsGroup);

    const useCanvasBanners = !this.noVisuals && typeof document !== 'undefined';
    const redMat = new THREE.MeshBasicMaterial({
      color: useCanvasBanners ? 0xffffff : 0x8e2419,
      map: useCanvasBanners ? makeRedEyeBannerTexture() : null,
      side: THREE.DoubleSide,
    });
    const whiteMat = new THREE.MeshBasicMaterial({
      color: useCanvasBanners ? 0xffffff : 0xe6e2d4,
      map: useCanvasBanners ? makeWhiteTreeBannerTexture() : null,
      side: THREE.DoubleSide,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2e2a27, roughness: 0.65, metalness: 0.35 });
    const flameBlueMat = new THREE.MeshBasicMaterial({ color: 0x4da6ff, transparent: true, opacity: 0.85, depthWrite: false });
    const flameGoldMat = new THREE.MeshBasicMaterial({ color: 0xffd36e, transparent: true, opacity: 0.95, depthWrite: false });
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide });

    this.camps = CAMPS.map((c) => {
      const [bx, bz] = c.banner;
      const gy = mordorTargetHeight(bx, bz);
      const standardMeshGroup = new THREE.Group();
      standardMeshGroup.name = `standard-${c.id}`;
      this.campPropsGroup.add(standardMeshGroup);

      const topplePivot = new THREE.Group();
      topplePivot.position.set(bx, gy, bz);
      standardMeshGroup.add(topplePivot);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 7.5, 8), poleMat);
      pole.position.y = 3.75;
      topplePivot.add(pole);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.12, 0.12), poleMat);
      cross.position.y = 7.15;
      topplePivot.add(cross);

      const clothGeo = new THREE.PlaneGeometry(2.6, 3.6);
      clothGeo.translate(0, -1.8, 0);
      const redBannerMesh = new THREE.Mesh(clothGeo, redMat);
      redBannerMesh.position.set(0, 7.1, 0);
      redBannerMesh.visible = true;
      topplePivot.add(redBannerMesh);
      const whiteBannerMesh = new THREE.Mesh(clothGeo, whiteMat);
      whiteBannerMesh.position.set(0, 7.1, 0);
      whiteBannerMesh.visible = false;
      topplePivot.add(whiteBannerMesh);

      const bannerRing = new THREE.Mesh(new THREE.RingGeometry(2.5, 3.0, 36), ringMat.clone());
      bannerRing.rotation.x = -Math.PI / 2;
      bannerRing.position.set(bx, gy + 0.16, bz);
      bannerRing.layers.set(2);
      bannerRing.visible = false;
      this.campPropsGroup.add(bannerRing);

      const fireGroup = new THREE.Group();
      fireGroup.position.set(bx + 3.0, gy, bz + 1.8);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32 - i * 0.06, 0.9 - i * 0.12, 6), i === 1 ? flameGoldMat : flameBlueMat);
        cone.position.set((i - 1) * 0.22, 0.42, (i % 2) * 0.12);
        cone.layers.set(2);
        fireGroup.add(cone);
      }
      fireGroup.visible = false;
      standardMeshGroup.add(fireGroup);

      return {
        id: c.id,
        nameEn: c.nameEn,
        nameZh: c.nameZh,
        faction: c.faction,
        x: c.x,
        z: c.z,
        r: c.r,
        bannerPos: new THREE.Vector3(bx, gy, bz),
        state: 'contested',
        wave: 0,
        totalWaves: 3,
        waveTimer: 0,
        started: false,
        standardHits: 0,
        standardMeshGroup,
        bannerCloth: redBannerMesh,
        topplePivot,
        fireGroup,
        whiteBannerMesh,
        redBannerMesh,
        bannerRing,
        enemiesSpawnedCount: 0,
        killsInCamp: 0,
        _wavePending: false,
        _unfurlT: 1,
        _libT: 99,
      };
    });

    // Pre-allocated brick debris pool (150 meshes, non-crimson palette)
    this._brickGeos = [
      new THREE.BoxGeometry(0.3, 0.22, 0.36),
      new THREE.BoxGeometry(0.2, 0.38, 0.22),
      new THREE.CylinderGeometry(0.16, 0.16, 0.24, 10),
      new THREE.BoxGeometry(0.42, 0.1, 0.28),
    ];
    const defaultBrickMat = new THREE.MeshStandardMaterial({ color: 0x6b7076, roughness: 0.5, metalness: 0.2 });
    this._brickPool = [];
    for (let i = 0; i < 150; i++) {
      const mesh = new THREE.Mesh(this._brickGeos[0], defaultBrickMat);
      mesh.visible = false;
      mesh.castShadow = true;
      this._brickPool.push({ mesh, active: false, entry: null, seq: 0 });
    }
    this._brickSeq = 0;

    // Pre-allocated gold stud / rune shard pool (100 meshes)
    const studGeo = new THREE.OctahedronGeometry(0.22, 0);
    const studMat = new THREE.MeshStandardMaterial({ color: 0xf6c445, emissive: 0x5a3b05, roughness: 0.3, metalness: 0.6 });
    this._studPool = [];
    for (let i = 0; i < 100; i++) {
      const mesh = new THREE.Mesh(studGeo, studMat);
      mesh.visible = false;
      this._studPool.push({ mesh, active: false });
    }

    // Arrow projectile pool (24 meshes)
    const arrowGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6);
    arrowGeo.rotateX(Math.PI / 2);
    const arrowMat = new THREE.MeshStandardMaterial({ color: 0xc7b28a, emissive: 0x3a2410, roughness: 0.4, metalness: 0.5 });
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(arrowGeo, arrowMat);
      mesh.visible = false;
      this._projectileSlots.push({ mesh, active: false });
    }

    // Spark / dust particle InstancedMesh pool (260 instances, 1 draw call)
    this._sparkMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.09, 0.09, 0.32),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }),
      260,
    );
    this._sparkMesh.frustumCulled = false;
    this._sparkMesh.layers.set(2);
    this._sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 260; i++) {
      this._sparkMesh.setMatrixAt(i, zeroM);
      this._sparkMesh.setColorAt(i, new THREE.Color(0xffe2a8));
      this._sparks.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, scale: 1, gravity: 14, drag: 1.5 });
    }
    this._sparkMesh.instanceMatrix.needsUpdate = true;
    if (this._sparkMesh.instanceColor) this._sparkMesh.instanceColor.needsUpdate = true;
    if (!this.noVisuals) this.scene.add(this._sparkMesh);

    // Slash arc ribbons (6 pooled)
    const slashGeo = makeSlashArcGeometry();
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xdcecff, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(slashGeo, mat);
      mesh.visible = false;
      mesh.layers.set(2);
      if (!this.noVisuals) this.scene.add(mesh);
      this._slashPool.push({ mesh, t: 0, active: false });
    }
    this._slashCursor = 0;

    // Troll ground-slam shockwave rings (2 pooled)
    const shockGeo = new THREE.RingGeometry(0.86, 1.0, 40);
    shockGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff5a26, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(shockGeo, mat);
      mesh.visible = false;
      mesh.layers.set(2);
      if (!this.noVisuals) this.scene.add(mesh);
      this._shockwaves.push({ mesh, t: 0, active: false, maxR: 5.5 });
    }
    this._shockCursor = 0;

    // Attack telegraph pool (16 groups, sector + bow line)
    this._telegraphs = [];
    this._unitCircleGeo = makeSectorGeometry(PI2);
    if (!this.noVisuals) {
      for (let i = 0; i < 16; i++) {
        const group = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
        const sector = new THREE.Mesh(this._unitCircleGeo, mat);
        sector.layers.set(2);
        const lineMat = new THREE.MeshBasicMaterial({ color: 0xe04524, transparent: true, opacity: 0.24, depthWrite: false });
        const bowLine = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), lineMat);
        bowLine.layers.set(2);
        group.add(sector, bowLine);
        group.visible = false;
        sector.visible = false;
        bowLine.visible = false;
        this.scene.add(group);
        this._telegraphs.push({ group, sector, bowLine, mat, lineMat });
      }
    }

    // DOM overlay for enemy HP tags, windup alerts and lock-on diamond
    this.hpTags = [];
    this.alerts = [];
    this.lockMarker = null;
    this.labelLayer = null;
    if (!this.noVisuals && typeof document !== 'undefined') {
      let layer = document.getElementById('enemy-labels');
      if (!layer) {
        layer = document.createElement('div');
        layer.id = 'enemy-labels';
        document.body.appendChild(layer);
      }
      layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:14;overflow:hidden;';
      this.labelLayer = layer;
      for (let i = 0; i < 14; i++) {
        const el = document.createElement('div');
        el.className = 'enemy-tag';
        el.style.cssText = 'left:0;top:0;position:absolute;display:none;will-change:transform;';
        const inner = document.createElement('div');
        inner.style.cssText = 'position:relative;left:-26px;width:52px;text-align:center;';
        const name = document.createElement('span');
        name.className = 'enemy-name';
        name.style.cssText = 'font:600 10px Cinzel,serif;color:#f2dfb8;text-shadow:0 1px 3px #000,0 0 4px rgba(0,0,0,0.85);display:block;white-space:nowrap;margin:0 0 2px -22px;width:96px;';
        const track = document.createElement('div');
        track.style.cssText = 'width:48px;height:5px;background:rgba(18,12,10,0.85);border:1px solid rgba(220,190,130,0.55);border-radius:2px;overflow:hidden;';
        const fill = document.createElement('div');
        fill.className = 'enemy-hp-fill';
        fill.style.cssText = 'display:block;height:100%;width:100%;background:#b33924;';
        track.appendChild(fill);
        inner.appendChild(name);
        inner.appendChild(track);
        el.appendChild(inner);
        layer.appendChild(el);
        this.hpTags.push({ el, nameEl: name, fillEl: fill });
      }
      for (let i = 0; i < 20; i++) {
        const el = document.createElement('div');
        el.className = 'enemy-alert';
        el.textContent = '!';
        el.style.cssText = 'left:0;top:0;position:absolute;display:none;width:22px;height:22px;line-height:22px;text-align:center;font:bold 15px Cinzel,serif;color:#ffe3a3;background:#b3261b;border:2px solid #f2c66d;transform:rotate(45deg);border-radius:3px;box-shadow:0 0 8px rgba(255,60,20,0.6);';
        layer.appendChild(el);
        this.alerts.push(el);
      }
      const lm = document.createElement('div');
      lm.className = 'lock-diamond';
      lm.style.cssText = 'left:0;top:0;position:absolute;display:none;width:26px;height:26px;border:2.5px solid #ffd76a;transform:rotate(45deg);box-shadow:0 0 10px rgba(255,200,80,0.65),inset 0 0 6px rgba(255,200,80,0.45);';
      layer.appendChild(lm);
      this.lockMarker = lm;
    }
  }

  get playerMaxHp() {
    return 120 + this.maxHpBonus;
  }

  isInvulnerable() {
    const elapsed = this.rollDuration - this.rollTimer;
    if (this.rollTimer > 0 && elapsed >= 0.06 && elapsed <= 0.36) return true;
    return this.hurtInvuln > 0;
  }

  // ---------------- Player input actions ----------------

  _ensureSwordDrawn() {
    if (!this.aragorn.swordDrawn) this.aragorn.toggleSword?.();
    this.aragorn.swordDrawn = true;
  }

  _resolveAttackYaw(camYaw, maxAssistDist = 4.5, coneDeg = 65) {
    const px = this.playerPos.x, pz = this.playerPos.z;
    let dirYaw = camYaw + Math.PI;
    const lt = this.lockTarget;
    if (lt && !lt._dead && lt.hp > 0) {
      const d = Math.hypot(lt.pos.x - px, lt.pos.z - pz);
      if (d <= 8 && d > 0.05) dirYaw = Math.atan2(lt.pos.x - px, lt.pos.z - pz);
    } else {
      const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
      let best = null, bestD = maxAssistDist;
      for (const e of this.enemies) {
        if (e._dead || e.hp <= 0) continue;
        const dx = e.pos.x - px, dz = e.pos.z - pz;
        const d = Math.hypot(dx, dz);
        if (d > bestD || d < 1e-4) continue;
        const dot = (dx * fx + dz * fz) / d;
        if (dot >= Math.cos(coneDeg * Math.PI / 180)) { best = e; bestD = d; }
      }
      if (best) {
        const targetYaw = Math.atan2(best.pos.x - px, best.pos.z - pz);
        dirYaw += angleDiff(dirYaw, targetYaw) * 0.65;
      }
    }
    return dirYaw;
  }

  lightAttack(camYaw = this.lastCamYaw, opts = {}) {
    if (typeof camYaw === 'number' && Number.isFinite(camYaw)) this.lastCamYaw = camYaw;
    else camYaw = this.lastCamYaw;
    if (this.playerDownTimer > 0 || this.guardBreakStun > 0) return false;
    if (this.rollTimer > 0.22) {
      const queued = this.techniques.recordLight(this.heroKind, this.simClock);
      if (queued === 'strider_lunge' || queued === 'glamdring_lunge') {
        this.queuedTechnique = queued;
        return true;
      }
      return false;
    }
    if (this.currentSwing) {
      if (this.currentSwing.kind === 'heavy' && this.currentSwing.t / this.currentSwing.dur <= 0.45) {
        const queued = this.techniques.recordLight(this.heroKind, this.simClock);
        if (queued === 'weathertop_torch') {
          this.queuedTechnique = queued;
          return true;
        }
        return false;
      }
      if (this.currentSwing.t / this.currentSwing.dur > 0.45) {
        this.queuedLight = true;
        return true;
      }
      return false;
    }
    const previousBoltAt = this.techniques.boltAt;
    const technique = this.techniques.recordLight(this.heroKind, this.simClock);
    if (technique) return this._performTechnique(technique, camYaw);
    if (this.heroKind === 'gandalf') {
      const result = this.castHeroBolt({ casterId: 'player', yaw: camYaw, pitch: opts.pitch, originPos: this.playerPos, healerId: 'player' });
      if (!result.cast) this.techniques.boltAt = previousBoltAt;
      return result;
    }
    const step = this.comboWindow > 0 ? (this.comboIndex + 1) % 3 : 0;
    return this._startLightSwing(step, camYaw);
  }

  _startLightSwing(step, camYaw) {
    this._ensureSwordDrawn();
    const dirYaw = this._resolveAttackYaw(camYaw);
    const table = [
      { dur: 0.42, activeStart: 0.12, activeEnd: 0.24, damage: 26, reach: 2.6, arc: 1.66, lunge: 1.5, knockback: 2.5 },
      { dur: 0.46, activeStart: 0.14, activeEnd: 0.26, damage: 30, reach: 2.8, arc: 2.0, lunge: 1.5, knockback: 2.5 },
      { dur: 0.58, activeStart: 0.20, activeEnd: 0.34, damage: 46, reach: 3.2, arc: 2.53, lunge: 1.2, knockback: 8.5 },
    ];
    const row = table[clamp(step, 0, 2)];
    this.currentSwing = {
      id: ++this.swingCounter,
      kind: 'light',
      step,
      t: 0,
      dur: row.dur,
      activeStart: row.activeStart,
      activeEnd: row.activeEnd,
      damage: row.damage,
      reach: row.reach,
      arc: row.arc,
      lunge: row.lunge,
      knockback: row.knockback,
      dirYaw,
      hitSet: new Set(),
      didSweepBanner: false,
      didSpawnArc: false,
    };
    this.comboIndex = step;
    this.comboWindow = 0.78;
    this.queuedLight = false;
    this.blocking = false;
    this.aragorn.blockActive = false;
    this.aragorn.yaw = dirYaw;
    if (this.aragorn.root) this.aragorn.root.rotation.y = dirYaw;
    this.aragorn.attackKind = 'light';
    this.aragorn.comboStep = step;
    this.aragorn.attackDuration = row.dur;
    this.aragorn.attackTimer = row.dur;
    this._sfx('swing');
    return true;
  }

  heavyAttack(camYaw = this.lastCamYaw, opts = {}) {
    if (typeof camYaw === 'number' && Number.isFinite(camYaw)) this.lastCamYaw = camYaw;
    else camYaw = this.lastCamYaw;
    if (this.playerDownTimer > 0 || this.rollTimer > 0.1 || this.guardBreakStun > 0) return false;
    if (this.currentSwing) {
      if (this.currentSwing.kind === 'light' && this.currentSwing.step >= 1
        && (this.playerStamina >= 25 || this._nearBreakableBanner(4.5))) {
        const queued = this.techniques.recordHeavy(this.heroKind, this.simClock);
        if (queued === 'kings_cleave') {
          this.queuedTechnique = queued;
          return true;
        }
      }
      return false;
    }
    if (this.heroKind === 'gandalf' && (this._heavyCds?.get('player') || 0) > 0) {
      return this.castHeroShockwave({ casterId: 'player', originPos: this.playerPos, cooldown: 1.65, damage: 92, radius: 12.5, healerId: 'player' });
    }
    const technique = this.techniques.recordHeavy(this.heroKind, this.simClock);
    if (technique) return this._performTechnique(technique, camYaw);
    if (this.heroKind === 'gandalf') {
      return this.castHeroShockwave({ casterId: 'player', originPos: this.playerPos, cooldown: 1.65, damage: 92, radius: 12.5, healerId: 'player' });
    }
    return this._startHeavySwing(camYaw);
  }

  _startHeavySwing(camYaw, spec = {}) {
    const nearBanner = this._nearBreakableBanner(4.5) !== null;
    const cost = spec.cost ?? 25;
    if (!nearBanner && this.playerStamina < cost) return false;
    if (!nearBanner) {
      this.playerStamina -= cost;
      this.staminaDelay = 0.55;
    }
    this._ensureSwordDrawn();
    const dirYaw = this._resolveAttackYaw(camYaw);
    this.currentSwing = {
      id: ++this.swingCounter,
      kind: 'heavy',
      step: spec.step || 0,
      technique: spec.technique || null,
      t: 0,
      dur: spec.dur || 0.66,
      activeStart: spec.activeStart ?? 0.34,
      activeEnd: spec.activeEnd ?? 0.52,
      damage: spec.damage || 68,
      reach: spec.reach || 3.4,
      arc: spec.arc || 3.5,
      lunge: spec.lunge ?? 2.2,
      knockback: spec.knockback || 7.5,
      dirYaw,
      hitSet: new Set(),
      didSweepBanner: false,
      didSpawnArc: false,
    };
    this.techniques.recordHeavyStarted(this.simClock);
    this.comboWindow = 0;
    this.queuedLight = false;
    this.queuedTechnique = null;
    this.blocking = false;
    this.aragorn.blockActive = false;
    this.aragorn.yaw = dirYaw;
    if (this.aragorn.root) this.aragorn.root.rotation.y = dirYaw;
    this.aragorn.attackKind = 'heavy';
    this.aragorn.comboStep = spec.step || 0;
    this.aragorn.attackDuration = this.currentSwing.dur;
    this.aragorn.attackTimer = this.currentSwing.dur;
    if (spec.technique) this._setTechnique(spec.technique);
    this._sfx('heavySwing');
    return true;
  }

  _setTechnique(id) {
    const info = TECHNIQUE_INFO[id];
    if (!info) return;
    this.techniqueId = id;
    this.techniqueTimer = 1.65;
    this.hooks.onToast?.(`${info.nameEn} · ${info.nameZh}  [${info.input}]`);
  }

  _performTechnique(id, camYaw) {
    if (id === 'anor_surge') {
      const result = this.castHeroShockwave({ casterId: 'player', originPos: this.playerPos, cooldown: 2.4, damage: 116, radius: 14, healerId: 'player' });
      if (result.cast) this._setTechnique(id);
      return result;
    }
    if (id === 'blinding_radiance') return this.castBlindingRadiance();
    if (id === 'weathertop_torch') return this.castWeathertopTorch(camYaw);
    if (id === 'glamdring_lunge') return this.castGlamdringLunge(camYaw);
    const specs = {
      kings_cleave: { damage: 96, dur: 0.72, activeStart: 0.30, activeEnd: 0.54, reach: 4.1, arc: 4.2, lunge: 2.8, knockback: 10.5 },
      ranger_counter: { damage: 82, dur: 0.46, activeStart: 0.10, activeEnd: 0.28, reach: 3.8, arc: 1.7, lunge: 3.2, knockback: 9, cost: 0 },
      strider_lunge: { damage: 58, dur: 0.42, activeStart: 0.08, activeEnd: 0.24, reach: 3.8, arc: 1.8, lunge: 5.0, knockback: 6, cost: 0 },
    };
    const spec = specs[id];
    if (!spec) return false;
    this.rollTimer = 0;
    this.aragorn.rollTimer = 0;
    return this._startHeavySwing(camYaw, { ...spec, technique: id });
  }

  _showTorchProp() {
    if (this.noVisuals) return;
    if (!this._torchProp) {
      const group = new THREE.Group();
      const wood = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.68, 7), new THREE.MeshStandardMaterial({ color: 0x604027, roughness: 0.95 }));
      wood.position.y = 0.15;
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.34, 8), new THREE.MeshBasicMaterial({ color: 0xffa33c }));
      flame.position.y = 0.58;
      group.add(wood, flame);
      group.rotation.z = -0.24;
      group.position.set(0, 0.03, 0.08);
      this._torchProp = group;
    }
    this.aragorn.armL?.hand?.add(this._torchProp);
    this._torchProp.visible = true;
    this._torchTimer = 0.65;
    this.aragorn.attackKind = 'torch';
    this.aragorn.attackDuration = 0.55;
    this.aragorn.attackTimer = 0.55;
  }

  _hideTorchProp() {
    if (this._torchProp) this._torchProp.visible = false;
    this._torchTimer = 0;
  }

  _updateTorchProp(dt) {
    if (this._torchTimer > 0) {
      this._torchTimer = Math.max(0, this._torchTimer - dt);
      if (this._torchTimer <= 0) this._hideTorchProp();
    }
  }

  castWeathertopTorch(camYaw) {
    if (this.playerDownTimer > 0) return false;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), cone = Math.cos(Math.PI / 5);
    let hits = 0;
    for (const e of [...this.enemies]) {
      if (e._dead || e.hp <= 0) continue;
      const dx = e.pos.x - this.playerPos.x, dz = e.pos.z - this.playerPos.z, d = Math.hypot(dx, dz);
      if (d > 5.2 || Math.abs(e.pos.y - this.playerPos.y) > 2.6) continue;
      const dot = d > 1e-4 ? (dx * fx + dz * fz) / d : 1;
      if (dot < cone) continue;
      this.damageEnemy(e, 34, { finisher: true, dirX: dx / (d || 1), dirZ: dz / (d || 1), knockback: 4, healerId: 'player' });
      hits++;
    }
    this._burst(this.playerPos.x + fx * 1.4, this.playerPos.y + 1.0, this.playerPos.z + fz * 1.4, 30, [0xffd07a, 0xff9d3c, 0xffefbd], 5.2, 4.4, 1.0);
    this._showTorchProp();
    this._setTechnique('weathertop_torch');
    this._sfx('heavySwing');
    return hits >= 0;
  }

  castBlindingRadiance() {
    this._ensureMagicPools();
    if ((this._heavyCds.get('blinding_radiance') || 0) > 0) return false;
    this._heavyCds.set('blinding_radiance', 3.0);
    for (const e of this.enemies) {
      if (e._dead || e.hp <= 0) continue;
      const d = Math.hypot(e.pos.x - this.playerPos.x, e.pos.z - this.playerPos.z);
      if (d > 9 || Math.abs(e.pos.y - this.playerPos.y) > 6) continue;
      e.state = 'stagger';
      e.stateT = 0;
      e.staggerDur = 2.2;
      e.freezeTimer = 0.18;
      e.slowTimer = Math.max(e.slowTimer || 0, 2.2);
    }
    this._spawnMagicWaveVisual(this.playerPos.x, this.playerPos.y, this.playerPos.z, 9, 0.55, 0xd8f2ff);
    this._burst(this.playerPos.x, this.playerPos.y + 1.1, this.playerPos.z, 46, [0xffffff, 0xd8f2ff, 0xffe8a8], 7.5, 7.5, 1.1);
    this._setTechnique('blinding_radiance');
    this._sfx('magicWave');
    return true;
  }

  castGlamdringLunge(camYaw) {
    if (this.playerDownTimer > 0) return false;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw), yaw = Math.atan2(fx, fz);
    this._movePlayerXZ(fx * 2.4, fz * 2.4);
    this.allyMeleeStrike({ casterId: 'player', originPos: this.playerPos, yaw, damage: 64, heavy: true, finisher: true, reach: 4.2, healerId: 'player' });
    this.rollTimer = 0;
    this.aragorn.rollTimer = 0;
    this.aragorn.yaw = yaw;
    if (typeof this.aragorn.glamdringLunge === 'function') this.aragorn.glamdringLunge();
    else {
      this.aragorn.attackKind = 'glamdring';
      this.aragorn.attackDuration = 0.58;
      this.aragorn.attackTimer = 0.58;
    }
    this._setTechnique('glamdring_lunge');
    this._sfx('heavySwing');
    return true;
  }

  tryDodge(dx = 0, dz = 0) {
    if (this.rollTimer > 0 || this.playerDownTimer > 0 || this.playerStamina < 20) return false;
    let len = Math.hypot(dx, dz);
    if (len < 0.05) {
      dx = Math.sin(this.aragorn.yaw ?? Math.PI);
      dz = Math.cos(this.aragorn.yaw ?? Math.PI);
      len = Math.hypot(dx, dz) || 1;
    }
    this.rollDirX = dx / len;
    this.rollDirZ = dz / len;
    this.playerStamina -= 20;
    this.staminaDelay = 0.55;
    this.rollTimer = this.rollDuration;
    this.blocking = false;
    this.currentSwing = null;
    this.queuedLight = false;
    this.queuedTechnique = null;
    this.aragorn.attackTimer = 0;
    this.aragorn.blockActive = false;
    this.aragorn.rollTimer = this.rollDuration;
    this.aragorn.rollDuration = this.rollDuration;
    this._burst(this.playerPos.x, this.playerPos.y + 0.18, this.playerPos.z, 14, [0xa89e8c, 0xc4bba8, 0x8b8478], 2.4, 2.2, 1.3);
    this.techniques.recordDodge(this.simClock);
    return true;
  }

  setBlock(active) {
    active = !!active;
    if (active && (this.rollTimer > 0 || this.playerDownTimer > 0)) return;
    if (active && !this.blocking) {
      this.parryTimer = 0.18;
      this.blockPressedAt = this.simClock;
    }
    this.blocking = active;
    this.aragorn.blockActive = active;
  }

  toggleLockOn(camYaw = this.lastCamYaw) {
    if (this.lockTarget && !this.lockTarget._dead && this.lockTarget.hp > 0) {
      this.lockTarget = null;
      return false;
    }
    this.lockTarget = null;
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    let best = null, bestScore = Infinity;
    for (const e of this.enemies) {
      if (e._dead || e.hp <= 0) continue;
      const dx = e.pos.x - this.playerPos.x, dz = e.pos.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 16) continue;
      const dot = dist > 1e-4 ? (dx * fx + dz * fz) / dist : 0;
      const score = dist - 6 * dot;
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (!best) return false;
    this.lockTarget = best;
    return true;
  }

  getLockTargetInfo() {
    if (!this.lockTarget || this.lockTarget._dead || this.lockTarget.hp <= 0) return null;
    const p = this.lockTarget.pos;
    return { x: p.x, y: p.y + this.lockTarget.labelHeight * 0.55, z: p.z };
  }

  getMovementOverride() {
    if (this.rollTimer > 0) {
      const progress = clamp(1 - this.rollTimer / this.rollDuration, 0, 1);
      const speed = 15 * Math.sin(Math.PI * progress);
      return { direct: true, vx: this.rollDirX * speed, vz: this.rollDirZ * speed, speedScale: 0 };
    }
    if (this.playerDownTimer > 0) {
      return { direct: true, vx: 0, vz: 0, speedScale: 0 };
    }
    if (this.guardBreakStun > 0) {
      return { direct: false, speedScale: 0.2 };
    }
    if (this.blocking) {
      return { direct: false, speedScale: 0.38 };
    }
    if (this.currentSwing) {
      return { direct: false, speedScale: this.currentSwing.kind === 'heavy' ? 0.25 : 0.55 };
    }
    return null;
  }

  resetTechniqueChain() {
    this.techniques.reset();
    this.currentSwing = null;
    this.queuedLight = false;
    this.queuedTechnique = null;
    this.comboWindow = 0;
    this.comboIndex = 0;
    this.techniqueId = null;
    this.techniqueTimer = 0;
    this._hideTorchProp?.();
    this.aragorn.resetGlamdring?.();
  }

  notifyTeleport(pos = null) {
    this.resetTechniqueChain();
    if (pos && typeof pos.x === 'number' && pos !== this.playerPos) {
      this.playerPos.copy(pos);
    }
    this.currentSwing = null;
    this.queuedLight = false;
    this.queuedTechnique = null;
    this.techniques.reset();
    this.techniqueId = null;
    this.techniqueTimer = 0;
    this.comboWindow = 0;
    this.rollTimer = 0;
    this.aragorn.rollTimer = 0;
    this.aragorn.attackTimer = 0;
    this.setBlock(false);
    this.lockTarget = null;
    this.parryTimer = 0;
    this.shake = 0;
    this._prevPlayerX = this.playerPos.x;
    this._prevPlayerZ = this.playerPos.z;
    if (lavaAt(this.playerPos.x, this.playerPos.z) === null) this.lastSafePos.copy(this.playerPos);
    if (this.hpTags) for (const t of this.hpTags) t.el.style.display = 'none';
  }

  // ---------------- Damage & shields ----------------

  damagePlayer(amount, sourcePos = null, kind = 'melee', attacker = null, targetId = 'player') {
    if (targetId !== 'player') {
      if (typeof this.hooks.onAllyDamage === 'function') return this.hooks.onAllyDamage(targetId, amount, sourcePos, kind, attacker);
      return { result: 'ignored', damage: 0 };
    }
    if (this.playerDownTimer > 0) return { result: 'down', damage: 0 };
    amount = Math.max(0, Number(amount) || 0);
    if (kind !== 'lava' && this.isInvulnerable()) {
      this._burst(this.playerPos.x, this.playerPos.y + 1.0, this.playerPos.z, 8, [0xfff2c8, 0xffd76a], 3.2, 2.4, 0.8);
      return { result: 'dodged', damage: 0 };
    }

    let frontal = true;
    if (sourcePos) {
      const vx = sourcePos.x - this.playerPos.x, vz = sourcePos.z - this.playerPos.z;
      const len = Math.hypot(vx, vz);
      if (len > 1e-4) {
        const yaw = this.aragorn.yaw ?? Math.PI;
        frontal = (vx * Math.sin(yaw) + vz * Math.cos(yaw)) / len > -0.1;
      }
    }

    if (frontal && kind !== 'lava' && this.parryTimer > 0) {
      this.parries++;
      this.techniques.recordParry(this.simClock);
      this.parryTimer = 0;
      this.aragorn.parryFlash = 0.25;
      this.playerStamina = Math.min(this.maxStamina, this.playerStamina + 15);
      const mx = sourcePos ? (this.playerPos.x + sourcePos.x) * 0.5 : this.playerPos.x;
      const mz = sourcePos ? (this.playerPos.z + sourcePos.z) * 0.5 : this.playerPos.z;
      this._burst(mx, this.playerPos.y + 1.15, mz, 34, [0xfff7dc, 0xffe08a, 0xffc23d], 6.5, 5.5, 1.2);
      this._sfx('parry');
      this.shake += 0.6;
      if (attacker && !attacker._dead && attacker.hp > 0) {
        attacker.state = 'stagger';
        attacker.stateT = 0;
        attacker.staggerDur = 1.6;
        attacker.freezeTimer = 0.1;
        attacker.slowTimer = 0.6;
      }
      if (this.heroKind === 'gandalf') this._wizardParryLightBurst();
      this.hurtInvuln = 0.25;
      return { result: 'parried', damage: 0 };
    }

    if (frontal && this.blocking && kind !== 'lava') {
      if (this.playerStamina >= 15) {
        this.playerStamina = Math.max(0, this.playerStamina - 20);
        this.staminaDelay = 0.55;
        const chip = amount * 0.2;
        this.playerHp = Math.max(0, this.playerHp - chip);
        this.lastDamageTakenAt = this.simClock;
        this.vignette = Math.min(1, this.vignette + 0.2);
        this._burst(this.playerPos.x, this.playerPos.y + 1.05, this.playerPos.z, 12, [0xffe6a3, 0xd6dde6], 4.2, 3.2, 0.9);
        this._sfx('block');
        this.shake += 0.25;
        this.hurtInvuln = 0.18;
        if (this.playerHp <= 0) return { ...this._startDefeat(), damage: chip };
        return { result: 'blocked', damage: chip };
      }
      // Guard break when stamina depleted
      this.playerStamina = 0;
      this.blocking = false;
      this.aragorn.blockActive = false;
      this.guardBreakStun = 0.7;
      this.hurtInvuln = 0.4;
    }

    const dmg = amount;
    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.lastDamageTakenAt = this.simClock;
    this.vignette = Math.min(1, this.vignette + 0.65);
    this.shake += 0.35;
    this.hurtInvuln = kind === 'lava' ? 0 : 0.35;
    this.hurtTiltTimer = 0.3;
    if (sourcePos && kind !== 'lava') {
      const dx = this.playerPos.x - sourcePos.x, dz = this.playerPos.z - sourcePos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) this._movePlayerXZ((dx / d) * 0.8, (dz / d) * 0.8);
    }
    this._sfx('hit');
    if (this.playerHp <= 0) {
      return { ...this._startDefeat(), damage: dmg };
    }
    return { result: 'hit', damage: dmg };
  }

  _startDefeat() {
    this.deaths++;
    this.playerDownTimer = 1.5;
    this.currentSwing = null;
    this.queuedLight = false;
    this.queuedTechnique = null;
    this.techniques.reset();
    this.techniqueId = null;
    this.techniqueTimer = 0;
    this._hideTorchProp?.();
    this.aragorn.resetGlamdring?.();
    this.blocking = false;
    this.lockTarget = null;
    this.rollTimer = 0;
    this.parryTimer = 0;
    this.aragorn.blockActive = false;
    this.aragorn.attackTimer = 0;
    this.aragorn.rollTimer = 0;
    return { result: 'defeated' };
  }

  _breakShield(e, dirX = 0, dirZ = 1) {
    e.shielded = false;
    if (e.rig?.shield) e.rig.shield.visible = false;
    this.shieldsBroken++;
    let sx = e.pos.x + Math.sin(e.yaw) * 0.4, sy = e.pos.y + 1.1, sz = e.pos.z + Math.cos(e.yaw) * 0.4;
    if (e.rig?.shield) {
      e.rig.shield.updateWorldMatrix(true, false);
      e.rig.shield.getWorldPosition(this._tmpV2);
      sx = this._tmpV2.x; sy = this._tmpV2.y; sz = this._tmpV2.z;
    }
    const mats = this._brickPalette(e.spec);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI2;
      this._spawnBrick(mats[i % 2 === 0 ? 4 : 8] || mats[4], sx, sy, sz,
        Math.cos(a) * (2 + hash01(e.id + i) * 2) + dirX * 3, 4.5 + hash01(e.id * 7 + i) * 3, Math.sin(a) * 2.5 + dirZ * 3,
        i % 2, 1.05);
    }
    this._burst(sx, sy, sz, 28, [0xffe8b0, 0xffb84d, 0xd8dee6], 6.5, 5.5, 1.1);
    this._sfx('shieldBreak');
    e.state = 'stagger';
    e.stateT = 0;
    e.staggerDur = 1.8;
    e.freezeTimer = 0.09;
  }

  damageEnemy(e, amount, opts = {}) {
    if (!e || e.hp <= 0 || e._dead) return { killed: false, damageDealt: 0, shieldBroken: false, blocked: false };
    amount = Math.max(0, Number(amount) || 0);
    const heavy = !!opts.heavy;
    const finisher = !!opts.finisher;
    e.aggro = true;

    let dirX = opts.dirX, dirZ = opts.dirZ;
    if (!Number.isFinite(dirX) || !Number.isFinite(dirZ) || Math.hypot(dirX, dirZ) < 1e-4) {
      dirX = e.pos.x - this.playerPos.x;
      dirZ = e.pos.z - this.playerPos.z;
      const dl = Math.hypot(dirX, dirZ);
      if (dl > 1e-4) { dirX /= dl; dirZ /= dl; } else { dirX = Math.sin(e.yaw); dirZ = Math.cos(e.yaw); }
    } else {
      const dl = Math.hypot(dirX, dirZ);
      dirX /= dl; dirZ /= dl;
    }

    const pdx = this.playerPos.x - e.pos.x, pdz = this.playerPos.z - e.pos.z;
    const pdist = Math.hypot(pdx, pdz);
    const dot = pdist > 1e-4 ? (pdx * Math.sin(e.yaw) + pdz * Math.cos(e.yaw)) / pdist : 1;
    const frontal = dot > 0.15;

    if (e.shielded && frontal) {
      if (heavy) {
        this._breakShield(e, dirX, dirZ);
        const res = this._applyDamageToEnemy(e, amount, opts, dirX, dirZ, true);
        return { ...res, shieldBroken: true, blocked: false };
      }
      if (!finisher) {
        const actual = amount * 0.25;
        e.hp -= actual;
        e.knockVX += dirX * 0.8;
        e.knockVZ += dirZ * 0.8;
        this.lightHits++;
        this._burst(e.pos.x, e.pos.y + 1.15 * e.spec.scale, e.pos.z, 7, [0xd9e0e6, 0xffe3a3], 3.2, 2.6, 0.7);
        this._sfx('block');
        let killed = false;
        if (e.hp <= 0) { this._killEnemy(e, dirX, dirZ, opts); killed = true; }
        return { killed, damageDealt: actual, shieldBroken: false, blocked: true };
      }
      // Light finisher (combo step 2) smashes through shield block and staggers
      e.state = 'stagger';
      e.stateT = 0;
      e.staggerDur = 0.7;
      const res = this._applyDamageToEnemy(e, amount, opts, dirX, dirZ, true, true);
      return { ...res, shieldBroken: false, blocked: false };
    }

    return { ...this._applyDamageToEnemy(e, amount, opts, dirX, dirZ, false), shieldBroken: false, blocked: false };
  }

  _applyDamageToEnemy(e, amount, opts, dirX, dirZ, keepStagger = false, forceStagger = false) {
    const heavy = !!opts.heavy;
    e.hp -= amount;
    e.hurtTilt = 0.25;
    const kb = Number.isFinite(opts.knockback) ? opts.knockback : (heavy ? 6.5 : 2.2);
    e.knockVX = dirX * kb;
    e.knockVZ = dirZ * kb;
    e.freezeTimer = heavy ? 0.085 : 0.045;
    // Victim-only hit pause: aragorn.freezeTimer intentionally left untouched (0) so player combos never desync.
    if (!keepStagger && (!e.spec.superArmor || heavy || opts.finisher || opts.parryStun || forceStagger)) {
      e.state = 'stagger';
      e.stateT = 0;
      e.staggerDur = opts.parryStun ? 1.6 : heavy ? 0.95 : (opts.finisher || forceStagger) ? 0.7 : 0.38;
      if (opts.parryStun) e.slowTimer = Math.max(e.slowTimer || 0, 0.6);
    }
    this._burst(
      e.pos.x - dirX * 0.2, e.pos.y + 1.15 * e.spec.scale, e.pos.z - dirZ * 0.2,
      heavy ? 20 : 12, [0xffe2a8, 0xffb84d, 0xf4f0e4, 0xff8a3d], heavy ? 5.6 : 4.4, 4.4, heavy ? 1.25 : 1.0,
    );
    this._sfx('hit');
    if (heavy) this.heavyHits++; else this.lightHits++;
    let killed = false;
    if (e.hp <= 0) {
      this._killEnemy(e, dirX, dirZ, opts);
      killed = true;
    }
    return { killed, damageDealt: amount, shieldBroken: false, blocked: false };
  }

  _brickPalette(spec) {
    const key = `${spec.skinColor}|${spec.cloth}|${spec.legColor}|${spec.armorColor}|${spec.trimColor}`;
    let p = this._brickMats.get(key);
    if (!p) {
      const std = (color, metalness = 0.1, roughness = 0.5) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
      // Strictly non-crimson debris materials (no blood-red parts)
      p = [
        std(spec.skinColor),
        std(spec.cloth),
        std(spec.legColor),
        std(spec.armorColor, 0.3, 0.45),
        std(0x6b7076, 0.4, 0.42),
        std(0x6b4b2e),
        std(0xb8bfc4, 0.55, 0.32),
        std(0x7d5b38, 0.25, 0.5),
        std(0x8a6238, 0.2, 0.55),
      ];
      this._brickMats.set(key, p);
    }
    return p;
  }

  _spawnBrick(mat, x, y, z, vx, vy, vz, geoIdx = 0, scale = 1) {
    let slot = this._brickPool.find((s) => !s.active);
    if (!slot) {
      // Recycle oldest (lowest remaining life) active brick
      let oldestIdx = 0;
      for (let i = 1; i < this.bricks.length; i++) if (this.bricks[i].life < this.bricks[oldestIdx].life) oldestIdx = i;
      const old = this.bricks[oldestIdx];
      slot = old._slot;
      this._releaseBrickAt(oldestIdx);
    }
    slot.active = true;
    slot.seq = ++this._brickSeq;
    const mesh = slot.mesh;
    mesh.geometry = this._brickGeos[geoIdx % this._brickGeos.length];
    mesh.material = mat;
    mesh.position.set(x, y, z);
    mesh.rotation.set(hash01(this._brickSeq * 3) * 3, hash01(this._brickSeq * 5) * 3, 0);
    mesh.scale.setScalar(scale);
    mesh.visible = true;
    this.scene.add(mesh);
    const entry = {
      mesh,
      vel: new THREE.Vector3(vx, vy, vz),
      angVel: new THREE.Vector3((hash01(this._brickSeq * 11) - 0.5) * 16, (hash01(this._brickSeq * 13) - 0.5) * 16, (hash01(this._brickSeq * 17) - 0.5) * 16),
      life: 4.8,
      maxLife: 4.8,
      baseScale: scale,
      grounded: false,
      bounced: 0,
      soundDone: false,
      _slot: slot,
    };
    slot.entry = entry;
    this.bricks.push(entry);
    return entry;
  }

  _releaseBrickAt(index) {
    const b = this.bricks[index];
    b._slot.active = false;
    b._slot.entry = null;
    b.mesh.visible = false;
    b.mesh.removeFromParent();
    this.bricks.splice(index, 1);
  }

  _applyKillHeal(opts = {}) {
    const ratio = Number.isFinite(this.killHealRatio) ? this.killHealRatio : 0.5;
    const heal = this.playerMaxHp * ratio;
    if (opts.healerId && opts.healerId !== 'player') {
      if (typeof this.hooks.onAllyKillHeal === 'function') this.hooks.onAllyKillHeal(opts.healerId, heal);
      this.killHealCount++;
      return heal;
    }
    if (this.playerDownTimer <= 0 && this.playerHp > 0) {
      const before = this.playerHp;
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + heal);
      const gained = this.playerHp - before;
      this.killHealCount++;
      this.lastKillHealGained = gained;
      if (gained > 0) {
        this._burst(this.playerPos.x, this.playerPos.y + 1.0, this.playerPos.z, 12, [0xbdf59a, 0xedffe0, 0xffe8a3], 1.5, 3.6, 0.55);
        if (typeof this.hooks.onKillHeal === 'function') this.hooks.onKillHeal({ gained, amount: heal, hp: this.playerHp, maxHp: this.playerMaxHp });
      }
    }
    return heal;
  }

  _killEnemy(e, dirX = 0, dirZ = 1, opts = {}) {
    if (e._dead) return;
    e.hp = 0;
    e._dead = true;
    if (e.spawnId) this.defeatedSpawnIds.add(e.spawnId);
    const idx = this.enemies.indexOf(e);
    if (idx >= 0) this.enemies.splice(idx, 1);
    if (this.lockTarget === e) this.lockTarget = null;
    if (this.boss === e) this.boss = null;
    this.kills++;
    this.score += e.spec.score || 0;
    if (e.campId) {
      const camp = this.camps.find((c) => c.id === e.campId);
      if (camp) camp.killsInCamp++;
    }
    this._applyKillHeal(opts);

    // Non-gory brick scatter
    const mats = this._brickPalette(e.spec);
    const brickCount = 8 + Math.floor(hash01(e.id * 41 + this.kills) * 3);
    for (let i = 0; i < brickCount; i++) {
      const seed = e.id * 97 + i * 13 + this.kills * 13;
      const a = (i / brickCount) * PI2 + hash01(seed) * 0.8;
      const spd = 2 + hash01(seed + 1) * 3.5;
      const up = 5 + hash01(seed + 2) * 5;
      const mat = mats[i % mats.length];
      this._spawnBrick(
        mat,
        e.pos.x + (hash01(seed + 3) - 0.5) * 0.4,
        e.pos.y + 0.6 + hash01(seed + 4) * 1.1 * e.spec.scale,
        e.pos.z + (hash01(seed + 5) - 0.5) * 0.4,
        Math.cos(a) * spd + dirX * 2.2,
        up,
        Math.sin(a) * spd + dirZ * 2.2,
        i % this._brickGeos.length,
        (0.85 + hash01(seed + 6) * 0.45) * Math.min(1.6, e.spec.scale),
      );
    }

    // Gold studs / rune shards
    const studCount = e.boss ? 16 : e.type === 'captain' ? 10 : 5;
    for (let i = 0; i < studCount; i++) {
      const seed = e.id * 131 + i * 29;
      const a = (i / studCount) * PI2 + hash01(seed) * 0.5;
      const slot = this._studPool.find((s) => !s.active) || this._studPool[0];
      if (slot.active) {
        const oldIdx = this.studs.findIndex((s) => s._slot === slot);
        if (oldIdx >= 0) this._releaseStudAt(oldIdx);
      }
      slot.active = true;
      const mesh = slot.mesh;
      mesh.visible = true;
      mesh.position.set(e.pos.x, e.pos.y + 1.0, e.pos.z);
      this.scene.add(mesh);
      this.studs.push({
        mesh,
        pos: new THREE.Vector3(e.pos.x, e.pos.y + 1.0, e.pos.z),
        vel: new THREE.Vector3(Math.cos(a) * (2.2 + hash01(seed + 1) * 2), 4 + hash01(seed + 2) * 3, Math.sin(a) * (2.2 + hash01(seed + 3) * 2)),
        age: 0,
        collected: false,
        value: 10,
        bounced: false,
        _slot: slot,
      });
    }

    this._releaseRig(e);
    this._burst(e.pos.x, e.pos.y + 1.0, e.pos.z, 16, [0xffe2a8, 0xf4f0e4, 0xffb84d], 3.8, 4.5, 1.1);
    this._sfx('clack');

    // Canon morale rout: orcs flee when isolated or when a dominating captain/boss falls
    for (const other of this.enemies) {
      if (other._dead || other.hp <= 0) continue;
      const d = Math.hypot(other.pos.x - e.pos.x, other.pos.z - e.pos.z);
      const isRoutLeader = e.boss || e.type === 'captain';
      if (other.type === 'snaga' && d < 16 && hash01(other.id * 31 + e.id * 17 + this.kills) < 0.3) {
        other.state = 'flee'; other.stateT = 0; other.fleeDur = 2.0;
      } else if (isRoutLeader && d < 22 && (other.type === 'snaga' || other.type === 'mordor_orc')) {
        other.state = 'flee'; other.stateT = 0; other.fleeDur = 3.0;
      }
    }
  }

  _releaseStudAt(index) {
    const s = this.studs[index];
    s._slot.active = false;
    s.collected = true;
    s.mesh.visible = false;
    s.mesh.removeFromParent();
    this.studs.splice(index, 1);
  }

  _despawnEnemy(e) {
    if (!e || e._dead) return;
    e._dead = true;
    const idx = this.enemies.indexOf(e);
    if (idx >= 0) this.enemies.splice(idx, 1);
    if (this.lockTarget === e) this.lockTarget = null;
    if (this.boss === e) this.boss = null;
    this._releaseRig(e);
  }

  // ---------------- Enemy spawn & rig pool ----------------

  _defaultStubRig(typeKey, overrides = {}) {
    const spec = { ...ORC_TYPES[typeKey], ...overrides };
    const root = new THREE.Group();
    const hips = new THREE.Group();
    const torso = new THREE.Group();
    const head = new THREE.Object3D();
    const mkLimb = (px, py) => { const g = new THREE.Group(); g.position.set(px, py, 0); return g; };
    const legLg = mkLimb(0.125, -0.05), legRg = mkLimb(-0.125, -0.05);
    const armLsh = mkLimb(0.33, 0.46), armRsh = mkLimb(-0.33, 0.46);
    const armLel = new THREE.Group(), armRel = new THREE.Group();
    const armLhand = new THREE.Group(), armRhand = new THREE.Group();
    armLsh.add(armLel, armLhand);
    armRsh.add(armRel, armRhand);
    torso.add(armLsh, armRsh, head);
    hips.add(legLg, legRg, torso);
    root.add(hips);
    const weapon = new THREE.Group();
    armRhand.add(weapon);
    const shield = spec.shield ? new THREE.Group() : null;
    if (shield) armLsh.add(shield);
    return {
      root, hips, torso, head,
      legL: { g: legLg, knee: new THREE.Group() },
      legR: { g: legRg, knee: new THREE.Group() },
      armL: { sh: armLsh, el: armLel, hand: armLhand },
      armR: { sh: armRsh, el: armRel, hand: armRhand },
      cape: null, shield, weapon, scabbard: null, sword: weapon,
      baseScale: spec.scale, baseHipY: 0.92, spec,
    };
  }

  _acquireRig(typeKey, spec, overrides) {
    let pool = this._rigPool.get(typeKey);
    if (!pool) { pool = []; this._rigPool.set(typeKey, pool); }
    let rig = pool.pop() || null;
    if (rig) this._pooledRigTotal--;
    if (!rig) {
      rig = this.noVisuals && !this._customRigFactory ? this._defaultStubRig(typeKey, overrides) : this.rigFactory(typeKey, overrides);
    }
    rig.root.scale.setScalar(rig.baseScale ?? spec.scale);
    rig.root.visible = true;
    rig.root.rotation.set(0, 0, 0);
    if (rig.hips) {
      rig.hips.rotation.set(0, 0, 0);
      rig.hips.position.y = rig.baseHipY ?? 0.92;
    }
    for (const obj of [rig.torso, rig.head, rig.legL?.g, rig.legL?.knee, rig.legR?.g, rig.legR?.knee, rig.armL?.sh, rig.armL?.el, rig.armL?.hand, rig.armR?.sh, rig.armR?.el, rig.armR?.hand]) {
      if (obj && obj.rotation) obj.rotation.set(0, 0, 0);
    }
    if (rig.shield) rig.shield.visible = !!spec.shield;
    if (rig.weapon) rig.weapon.visible = true;
    return rig;
  }

  _releaseRig(e) {
    const rig = e.rig;
    if (!rig) return;
    rig.root.visible = false;
    rig.root.removeFromParent();
    if (!this._rigPool.has(e.type)) this._rigPool.set(e.type, []);
    const pool = this._rigPool.get(e.type);
    if (pool.length < 24 && this._pooledRigTotal < 120) {
      pool.push(rig);
      this._pooledRigTotal++;
    } else {
      // Overflow: dispose per-rig geometries only; cached materials/textures remain shared.
      const seen = new Set();
      rig.root.traverse((o) => {
        if (o.isMesh && o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
      });
    }
  }

  spawnEnemy(typeKey, a, b, c, d) {
    if (!Object.prototype.hasOwnProperty.call(ORC_TYPES, typeKey)) {
      throw new Error(`Unknown orc type: ${typeKey}`);
    }
    let x = 0, y, z = 0, opts = {};
    if (typeof a === 'number') {
      x = a; y = b; z = c; opts = d || {};
    } else if (a && typeof a === 'object') {
      if (typeof a.x === 'number') { x = a.x; y = a.y; z = a.z; opts = { ...a, ...(b || {}) }; }
      else opts = a;
    }
    if (typeof opts.x === 'number' && typeof a !== 'number') { x = opts.x; z = opts.z ?? z; }
    if (opts.pos && opts.pos.x !== undefined) { x = opts.pos.x; z = opts.pos.z; y = opts.pos.y ?? y; }

    const specOverrides = { ...(opts.overrides || opts.specOverrides || {}) };
    const spec = { ...ORC_TYPES[typeKey], ...specOverrides };
    const id = this._nextEnemyId++;
    const numIndex = this._spawnCounter++;

    if (!Number.isFinite(y)) {
      if (!opts.campId && this.physics?.heightAt) {
        const h = this.physics.heightAt(x, z);
        if (Number.isFinite(h)) y = h;
      }
      if (!Number.isFinite(y)) {
        const gy0 = mordorTargetHeight(x, z);
        let gy = gy0;
        if (this.physics?.supportAt) {
          const sup = this.physics.supportAt(x, z, gy0 + 1.0, 0.9);
          if (Number.isFinite(sup) && Math.abs(sup - gy0) < 1.8) gy = sup;
        }
        y = gy;
      }
    }

    const rigOverrides = { ...specOverrides };
    const rig = this._acquireRig(typeKey, spec, rigOverrides);
    const post = opts.post ? { x: opts.post.x, z: opts.post.z } : { x, z };
    const yaw = Number.isFinite(opts.yaw) ? opts.yaw : 0;
    rig.root.position.set(x, y, z);
    rig.root.rotation.y = yaw;
    rig.root.userData.enemyId = id;
    rig.root.userData.orcType = typeKey;
    rig.root.visible = true;
    this.scene.add(rig.root);

    const e = {
      id,
      numIndex,
      type: typeKey,
      spec,
      nameEn: opts.nameEn || specOverrides.nameEn || spec.nameEn || spec.label,
      nameZh: opts.nameZh || specOverrides.nameZh || spec.nameZh || spec.labelZh,
      title: opts.title || specOverrides.title || null,
      rig,
      root: rig.root,
      pos: new THREE.Vector3(x, y, z),
      yaw,
      hp: spec.hp,
      maxHp: spec.hp,
      shielded: !!spec.shield,
      state: opts.state || 'idle',
      stateT: 0,
      windupDur: spec.windup,
      strikeYaw: yaw,
      didStrike: false,
      attackCooldown: opts.attackCooldown ?? 0.25,
      freezeTimer: 0,
      slowTimer: 0,
      hurtTilt: 0,
      walkPhase: hash01(id * 7919) * PI2,
      velX: 0,
      velZ: 0,
      knockVX: 0,
      knockVZ: 0,
      campId: opts.campId ?? null,
      post,
      spawnPos: { x, z },
      leashRadius: opts.leashRadius ?? (opts.campId ? 95 : 52),
      indoorBox: opts.indoorBox || null,
      isSpecial: !!opts.isSpecial,
      spawnId: opts.spawnId || null,
      boss: opts.boss !== undefined ? !!opts.boss : !!spec.boss,
      superArmor: !!spec.superArmor,
      hasWeapon: true,
      aggro: !!opts.aggro,
      staggerDur: 0.45,
      fleeDur: 2.0,
      labelHeight: 2.1 * spec.scale,
      aimPoint: null,
      _losTimer: 0,
      _losOk: true,
      _moveAmt: 0,
    };
    this.enemies.push(e);
    return e;
  }

  // ---------------- Ground / physics helpers ----------------

  _supportY(x, z, refY, stepUp = 0.75) {
    if (this.physics?.supportAt) {
      const s = this.physics.supportAt(x, z, refY, stepUp);
      if (Number.isFinite(s)) return s;
    }
    if (this.physics?.heightAt) {
      const h = this.physics.heightAt(x, z);
      if (Number.isFinite(h)) return h;
    }
    return refY - 0.8;
  }

  _movePlayerXZ(dx, dz) {
    const p = this.playerPos;
    const nx = p.x + dx, nz = p.z + dz;
    this._tmpV.set(p.x, p.y, p.z);
    if (this.physics?.moveHorizontal) {
      this.physics.moveHorizontal(this._tmpV, dx, dz, 0.36, 1.82, 0.08);
    } else if (this.physics?.resolveHorizontal) {
      this._tmpV.set(nx, p.y, nz);
      this.physics.resolveHorizontal(this._tmpV, 0.36, 1.82);
    }
    mordorPlayableClamp(this._tmpV);
    if (Math.hypot(this._tmpV.x - nx, this._tmpV.z - nz) > 6) return;
    // Soft body separation so lunges slide around enemies instead of phasing through shield lines
    for (const e of this.enemies) {
      if (e._dead || e.hp <= 0 || !e.spec) continue;
      if (Math.abs(p.y - e.pos.y) >= 2.0) continue;
      const minR = 0.45 + 0.42 * e.spec.scale;
      const ox = this._tmpV.x - e.pos.x, oz = this._tmpV.z - e.pos.z;
      const od = Math.hypot(ox, oz);
      if (od < minR) {
        const ux = od > 1e-4 ? ox / od : -Math.sin(e.yaw), uz = od > 1e-4 ? oz / od : -Math.cos(e.yaw);
        this._tmpV.x = e.pos.x + ux * minR;
        this._tmpV.z = e.pos.z + uz * minR;
      }
    }
    const separationX = this._tmpV.x - p.x, separationZ = this._tmpV.z - p.z;
    if (Math.hypot(separationX, separationZ) > 1e-7 && this.physics?.moveHorizontal) {
      this._tmpV.set(p.x, p.y, p.z);
      this.physics.moveHorizontal(this._tmpV, separationX, separationZ, 0.36, 1.82, 0.08);
      mordorPlayableClamp(this._tmpV);
    } else if (this.physics?.resolveHorizontal) {
      this.physics.resolveHorizontal(this._tmpV, 0.36, 1.82, 0.08);
    }
    p.x = this._tmpV.x;
    p.z = this._tmpV.z;
  }

  _moveEnemyStep(e, mx, mz, dtEff) {
    const ex = e.pos.x, ez = e.pos.z, ey = e.pos.y;
    let nx = ex + mx, nz = ez + mz;
    if (e.indoorBox) {
      const [x0, x1, z0, z1] = e.indoorBox;
      nx = clamp(nx, x0, x1);
      nz = clamp(nz, z0, z1);
    }
    const tryPos = (tx, tz) => {
      if (e.indoorBox) {
        const [x0, x1, z0, z1] = e.indoorBox;
        tx = clamp(tx, x0, x1); tz = clamp(tz, z0, z1);
      }
      this._tmpV.set(ex, ey, ez);
      if (this.physics?.moveHorizontal) {
        this.physics.moveHorizontal(this._tmpV, tx - ex, tz - ez, 0.38 * e.spec.scale, 1.7 * e.spec.scale, 0.1);
      } else if (this.physics?.resolveHorizontal) {
        this._tmpV.set(tx, ey, tz);
        this.physics.resolveHorizontal(this._tmpV, 0.38 * e.spec.scale, 1.7 * e.spec.scale);
      }
      const rx = this._tmpV.x, rz = this._tmpV.z;
      if (e.indoorBox) {
        const [x0, x1, z0, z1] = e.indoorBox;
        if (rx < x0 || rx > x1 || rz < z0 || rz > z1) return false;
      }
      const gy = this._supportY(rx, rz, ey + 0.8, 0.75);
      if (gy - ey > 0.75 || ey - gy > 2.5) return false;
      if (lavaAt(rx, rz) !== null || mordorWaterAt(rx, rz) !== null) return false;
      e.pos.x = rx; e.pos.z = rz;
      e.pos.y += (gy - e.pos.y) * Math.min(1, dtEff * 18);
      return true;
    };
    if (!tryPos(nx, nz)) {
      if (!tryPos(nx, ez)) tryPos(ex, nz);
    }
  }

  _respawnPoint() {
    const c = this.lastLiberatedCamp;
    if (c && c.state === 'liberated') {
      const rx = c.bannerPos.x + 5.5, rz = c.bannerPos.z + 4;
      const groundY = mordorTargetHeight(rx, rz);
      const ry = this._supportY(rx, rz, groundY + 2, 4);
      return { x: rx, y: ry, z: rz };
    }
    const gy = this._supportY(0, 52, 7, 2);
    return { x: 0, y: gy, z: 52 };
  }

  // ---------------- Camps, waves & liberation ----------------

  _campWindupKey(e) {
    return e.campId || (e.isSpecial ? 'sentinels' : 'misc');
  }

  _groundForCampSpawn(c, x, z) {
    const gy0 = mordorTargetHeight(x, z);
    if (lavaAt(x, z) !== null || mordorWaterAt(x, z) !== null) return null;
    let gy = gy0;
    if (this.physics?.supportAt) {
      const sup = this.physics.supportAt(x, z, gy0 + 1.0, 0.8);
      if (Number.isFinite(sup) && Math.abs(sup - gy0) < 1.8) gy = sup;
    }
    if (Math.abs(gy - mordorTargetHeight(c.x, c.z)) > 14) {
      // Pull inward toward camp centre if candidate landed on cliff edge/chasm
      const ix = c.x + (x - c.x) * 0.55, iz = c.z + (z - c.z) * 0.55;
      const igy = mordorTargetHeight(ix, iz);
      if (lavaAt(ix, iz) === null && mordorWaterAt(ix, iz) === null) return { x: ix, z: iz, y: igy };
    }
    return { x, z, y: gy };
  }

  _spawnCampWave(c, waveNum) {
    const defs = CAMP_WAVE_DEFS[c.id] || CAMP_WAVE_DEFS.mordor;
    const list = defs[clamp(waveNum, 1, 3) - 1] || [];
    const spawned = [];
    const baseAng = (hash01(c.wave * 17 + c.x | 0) * 0.4) + waveNum * 0.7;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const typeKey = typeof item === 'string' ? item : item.type;
      if (!ORC_TYPES[typeKey]) continue;
      let spot = null;
      for (let attempt = 0; attempt < 10; attempt++) {
        const ang = baseAng + (i / list.length) * PI2 + attempt * 0.63;
        const rad = c.r * (0.62 + (attempt % 3) * 0.08);
        let sx = c.x + Math.cos(ang) * rad, sz = c.z + Math.sin(ang) * rad;
        // Keep spawn >= 6m from player so enemies never spawn inside player face
        const dpx = sx - this.playerPos.x, dpz = sz - this.playerPos.z;
        const dp = Math.hypot(dpx, dpz);
        if (dp < 6) {
          const inv = dp > 1e-4 ? 1 / dp : 1;
          sx = this.playerPos.x + (dpx * inv || 1) * 6.5;
          sz = this.playerPos.z + (dpz * inv || 0) * 6.5;
        }
        spot = this._groundForCampSpawn(c, sx, sz);
        if (spot && Math.hypot(spot.x - this.playerPos.x, spot.z - this.playerPos.z) >= 5) break;
        spot = null;
      }
      if (!spot) spot = { x: c.x + 6 + i, z: c.z + 6, y: mordorTargetHeight(c.x + 6 + i, c.z + 6) };
      const nameEn = typeof item === 'object' ? item.nameEn : undefined;
      const nameZh = typeof item === 'object' ? item.nameZh : undefined;
      const yaw = Math.atan2(this.playerPos.x - spot.x, this.playerPos.z - spot.z);
      const e = this.spawnEnemy(typeKey, spot.x, spot.y, spot.z, {
        campId: c.id,
        nameEn,
        nameZh,
        yaw,
        aggro: true,
        state: 'chase',
        post: { x: c.x, z: c.z },
      });
      spawned.push(e);
    }
    c.wave = waveNum;
    c.enemiesSpawnedCount += spawned.length;
    this._sfx('warHorn');
    return spawned;
  }

  _nearBreakableBanner(maxDist = 4.5) {
    for (const c of this.camps) {
      if (c.state !== 'guards_broken') continue;
      const d = Math.hypot(this.playerPos.x - c.bannerPos.x, this.playerPos.z - c.bannerPos.z);
      if (d < maxDist && Math.abs(this.playerPos.y - c.bannerPos.y) < 6) return c;
    }
    return null;
  }

  _nearCampByState(states, maxDist = 5) {
    for (const c of this.camps) {
      if (!states.includes(c.state)) continue;
      const d = Math.hypot(this.playerPos.x - c.bannerPos.x, this.playerPos.z - c.bannerPos.z);
      if (d < maxDist && Math.abs(this.playerPos.y - c.bannerPos.y) < 6) return c;
    }
    return null;
  }

  getPrompt() {
    const c = this._nearCampByState(['guards_broken', 'liberated', 'contested'], 5);
    if (!c) return null;
    if (c.state === 'guards_broken') return 'E · Destroy the Red Eye Standard · 摧毁魔眼旗帜';
    if (c.state === 'liberated') return 'E · Rest at Liberated Camp (Full Heal) · 解放营地休整回血';
    return null;
  }

  interact() {
    const c = this._nearCampByState(['guards_broken', 'liberated'], 5);
    if (!c) return false;
    if (c.state === 'guards_broken') {
      this._liberateCamp(c);
      return true;
    }
    this.playerHp = this.playerMaxHp;
    this.playerStamina = this.maxStamina;
    this._burst(c.bannerPos.x + 3, c.bannerPos.y + 0.8, c.bannerPos.z + 1.8, 18, [0xffd76a, 0x8fd0ff, 0xfff3d0], 2.4, 3.2, 1.1);
    this._sfx('stud');
    this.hooks.onToast?.('Rested at liberated camp · 营地休整完毕');
    return true;
  }

  _liberateCamp(c) {
    if (!c || c.state === 'liberated') return false;
    c.state = 'liberated';
    c.bannerRing.visible = false;
    c.redBannerMesh.visible = false;
    c.whiteBannerMesh.visible = true;
    c.whiteBannerMesh.scale.set(1, 0.2, 1);
    c.fireGroup.visible = true;
    c._unfurlT = 0;
    c._libT = 0;
    c._wavePending = false;
    c.waveTimer = 0;

    this.maxHpBonus += 10;
    this.playerHp = this.playerMaxHp;
    this.playerStamina = this.maxStamina;
    this.lastLiberatedCamp = c;

    for (const e of [...this.enemies]) {
      if (e.campId === c.id && !e.boss) this._despawnEnemy(e);
    }
    this._burst(c.bannerPos.x, c.bannerPos.y + 4.2, c.bannerPos.z, 44, [0xffe58a, 0xffffff, 0xffc95a], 5.5, 6.5, 1.5);
    this._sfx('warHorn');
    this._sfx('stud');
    this.hooks.onCampLiberated?.(c);
    return true;
  }

  revisitCamp(campId) {
    void campId;
    return false;
  }

  _updateCamps(dt, opts, paused) {
    for (const c of this.camps) {
      // Banner ambient motion & liberation unfurl
      if (!this.noVisuals || true) {
        c.redBannerMesh.rotation.y = Math.sin(this.simClock * 1.4 + c.x) * 0.11;
        c.whiteBannerMesh.rotation.y = Math.sin(this.simClock * 1.2 + c.z) * 0.09;
        c.bannerRing.rotation.z = this.simClock * 0.6;
        c.bannerRing.material.opacity = 0.5 + 0.25 * Math.sin(this.simClock * 3.2);
        if (c.state === 'liberated') {
          c._unfurlT = Math.min(1, c._unfurlT + dt);
          const k = 0.2 + 0.8 * (c._unfurlT < 0.6 ? c._unfurlT / 0.6 : 1);
          c.whiteBannerMesh.scale.y = k;
          c._libT += dt;
          c.topplePivot.rotation.z = c._libT < 1.4 ? Math.sin(c._libT * 14) * 0.05 * (1 - c._libT / 1.4) : 0;
          c.fireGroup.visible = true;
          c.fireGroup.children.forEach((f, i) => {
            f.scale.y = 0.85 + 0.25 * Math.sin(this.simClock * 9 + i * 2.1);
          });
        } else {
          c.fireGroup.visible = false;
        }
      }

      const distC = Math.hypot(this.playerPos.x - c.x, this.playerPos.z - c.z);
      const campAlive = this.enemies.filter((e) => e.campId === c.id && !e._dead).length;
      if (distC > 135 && !(c.started && campAlive > 0)) continue;

      if (paused || this.playerDownTimer > 0) continue;

      if (c.state === 'contested') {
        if (!c.started && distC < 72) {
          c.started = true;
          c.wave = 1;
          c._wavePending = false;
          c.waveTimer = 0;
          this._spawnCampWave(c, 1);
          continue;
        }
        if (c.started && c.wave >= 1 && campAlive === 0) {
          if (c.wave < c.totalWaves) {
            if (!c._wavePending) {
              c._wavePending = true;
              c.waveTimer = 1.6;
            } else {
              c.waveTimer -= dt;
              if (c.waveTimer <= 0) {
                c._wavePending = false;
                c.waveTimer = 0;
                c.wave++;
                this._spawnCampWave(c, c.wave);
              }
            }
          } else if (c.wave === 3) {
            c.state = 'guards_broken';
            c.bannerRing.visible = true;
            c._wavePending = false;
            this.hooks.onToast?.('Guards broken — destroy the Red Eye standard! · 守军已溃，摧毁魔眼旗帜！');
            this._sfx('warHorn');
          }
        }
      }
    }
  }

  // ---------------- Special sentinel spawns ----------------

  _updateSentinels(paused) {
    if (paused || this.playerDownTimer > 0) return;
    for (const sp of SPECIAL_SPAWNS) {
      if (this.defeatedSpawnIds.has(sp.id)) continue;
      const distP = Math.hypot(this.playerPos.x - sp.x, this.playerPos.z - sp.z);
      const alive = this.enemies.some((e) => e.spawnId === sp.id);
      if (alive || distP >= 95) continue;
      const groundEst = mordorTargetHeight(sp.x, sp.z);
      let gy = groundEst;
      if (this.physics?.supportAt) {
        const sup = this.physics.supportAt(sp.x, sp.z, sp.refY + 4, 5);
        if (Number.isFinite(sup) && Math.abs(sup - groundEst) <= 20) gy = sup;
      }
      const specOverrides = {};
      if (sp.id === 'shagrat') specOverrides.hp = 320;
      if (sp.id === 'gorbag') specOverrides.hp = 290;
      const indoorBox = sp.id === 'gothmog' ? [1300, 1372, 1218, 1292] : null;
      const e = this.spawnEnemy(sp.type, sp.x, gy, sp.z, {
        spawnId: sp.id,
        nameEn: sp.nameEn,
        nameZh: sp.nameZh,
        title: sp.title,
        isSpecial: true,
        boss: !!ORC_TYPES[sp.type].boss,
        overrides: specOverrides,
        post: { x: sp.x, z: sp.z },
        leashRadius: indoorBox ? 28 : 52,
        indoorBox,
        yaw: hash01(sp.x | 0) * PI2,
      });
      e.spec = { ...e.spec, ...specOverrides };
      e.maxHp = e.spec.hp;
      e.hp = e.spec.hp;
      e.pos.set(sp.x, gy, sp.z);
    }
  }

  // ---------------- Player swing progression ----------------

  _updatePlayerSwing(dt, opts) {
    const sw = this.currentSwing;
    if (!sw || this.playerDownTimer > 0) return;
    if (opts.modalOpen || opts.birdMode || opts.dialogueOpen) return;

    const prevT = sw.t;
    sw.t += dt;

    // Forward lunge during active window
    if (sw.t >= sw.activeStart - 0.05 && sw.t <= sw.activeEnd && sw.lunge) {
      const span = Math.max(0.05, sw.activeEnd - (sw.activeStart - 0.05));
      const speed = sw.lunge / span;
      this._movePlayerXZ(Math.sin(sw.dirYaw) * speed * dt, Math.cos(sw.dirYaw) * speed * dt);
    }
    void prevT;

    if (!sw.didSpawnArc && sw.t >= sw.activeStart) {
      sw.didSpawnArc = true;
      this._spawnSlashArc(sw.kind, sw.step, sw.dirYaw);
    }

    if (sw.t >= sw.activeStart && sw.t <= sw.activeEnd) {
      const fx = Math.sin(sw.dirYaw), fz = Math.cos(sw.dirYaw);
      for (const e of [...this.enemies]) {
        if (e._dead || e.hp <= 0 || sw.hitSet.has(e)) continue;
        const dx = e.pos.x - this.playerPos.x, dz = e.pos.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > sw.reach + 0.35) continue;
        if (Math.abs(e.pos.y - this.playerPos.y) >= 2.6) continue;
        const targetAng = Math.atan2(dx, dz);
        if (dist > 0.45 && Math.abs(angleDiff(sw.dirYaw, targetAng)) > sw.arc * 0.5) continue;
        sw.hitSet.add(e);
        this.damageEnemy(e, sw.damage, {
          heavy: sw.kind === 'heavy',
          finisher: sw.kind === 'light' && sw.step === 2,
          dirX: dist > 1e-4 ? dx / dist : fx,
          dirZ: dist > 1e-4 ? dz / dist : fz,
          knockback: sw.knockback || (sw.kind === 'heavy' ? 7.5 : 2.5),
        });
      }

      if (sw.kind === 'heavy' && !sw.didSweepBanner) {
        for (const c of this.camps) {
          if (c.state !== 'guards_broken') continue;
          const bx = c.bannerPos.x - this.playerPos.x, bz = c.bannerPos.z - this.playerPos.z;
          const bd = Math.hypot(bx, bz);
          if (bd >= 4.5 || Math.abs(c.bannerPos.y - this.playerPos.y) >= 6) continue;
          const bang = Math.atan2(bx, bz);
          if (bd > 1.6 && Math.abs(angleDiff(sw.dirYaw, bang)) > sw.arc * 0.5) continue;
          sw.didSweepBanner = true;
          c.standardHits++;
          this._burst(c.bannerPos.x, c.bannerPos.y + 1.4, c.bannerPos.z, 22, [0xffd97a, 0xff9d3c, 0xf4f0e4], 4.8, 4.2, 1.0);
          this._sfx('shieldBreak');
          this.shake += 0.3;
          if (c.standardHits >= 2) this._liberateCamp(c);
          break;
        }
      }
    }

    if (sw.t >= sw.dur) {
      this.currentSwing = null;
      const technique = this.queuedTechnique;
      const q = this.queuedLight;
      this.queuedTechnique = null;
      this.queuedLight = false;
      if (technique) this._performTechnique(technique, this.lastCamYaw);
      else if (q) this.lightAttack(this.lastCamYaw);
    }
  }

  _spawnSlashArc(kind, step, dirYaw) {
    if (!this._slashPool.length) return;
    const item = this._slashPool[this._slashCursor];
    this._slashCursor = (this._slashCursor + 1) % this._slashPool.length;
    item.active = true;
    item.t = 0;
    item.mesh.visible = true;
    item.mesh.position.set(this.playerPos.x, this.playerPos.y + (kind === 'heavy' ? 1.35 : 1.2 + step * 0.1), this.playerPos.z);
    item.mesh.rotation.set(step === 1 ? -0.18 : kind === 'heavy' ? 0.32 : 0.12, dirYaw, step === 2 ? -0.2 : 0.1);
    item.mesh.scale.setScalar(kind === 'heavy' ? 1.22 : 1 + step * 0.08);
    item.mesh.material.color.setHex(kind === 'heavy' ? 0xffe0a8 : step === 2 ? 0xf4f8ff : 0xd6e8ff);
    item.mesh.material.opacity = 0.85;
    if (!item.mesh.parent && this.scene) this.scene.add(item.mesh);
  }

  // ---------------- Enemy AI ----------------

  _tokensAvailable(e, budget) {
    const k = this._campWindupKey(e);
    return budget.global < 3 && (budget.groups.get(k) || 0) < 2;
  }

  _enterWindup(e, budget) {
    budget.global++;
    const k = this._campWindupKey(e);
    budget.groups.set(k, (budget.groups.get(k) || 0) + 1);
    e.state = 'windup';
    e.stateT = 0;
    e.windupDur = e.spec.windup;
    e.didStrike = false;
    e.aggro = true;
    e.strikeYaw = Math.atan2(this.playerPos.x - e.pos.x, this.playerPos.z - e.pos.z);
  }

  _bowLineOfSight(e) {
    if (typeof this.physics?.cameraPointBlocked !== 'function') return true;
    const x0 = e.pos.x, y0 = e.pos.y + 1.3, z0 = e.pos.z;
    const x1 = this.playerPos.x, y1 = this.playerPos.y + 1.1, z1 = this.playerPos.z;
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      if (this.physics.cameraPointBlocked(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, 0.1)) return false;
    }
    return true;
  }

  _updateAI(dt, opts) {
    const budget = { global: 0, groups: new Map() };
    for (const e of this.enemies) {
      if (e.state === 'windup' || e.state === 'strike') {
        budget.global++;
        const k = this._campWindupKey(e);
        budget.groups.set(k, (budget.groups.get(k) || 0) + 1);
      }
    }

    for (const e of [...this.enemies]) {
      if (e._dead || e.hp <= 0) continue;
      const tPos = this._selectEnemyTargetPos(e);
      const px = tPos.x, pz = tPos.z;
      const distP = Math.hypot(px - e.pos.x, pz - e.pos.z);

      // Distant sentinels despawn back to dormant and respawn fresh later
      if (e.isSpecial && distP > 180) {
        this._despawnEnemy(e);
        continue;
      }

      if (e._respawnCalm > 0) e._respawnCalm = Math.max(0, e._respawnCalm - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.hurtTilt = Math.max(0, e.hurtTilt - dt * 1.6);

      if (e.freezeTimer > 0) {
        e.freezeTimer -= dt;
        continue;
      }

      let dtEff = dt;
      if (e.slowTimer > 0) {
        e.slowTimer = Math.max(0, e.slowTimer - dt);
        dtEff = dt * 0.45;
      }
      e.stateT += dtEff;

      // Knockback displacement (damped) + separation from neighbours
      let sepX = 0, sepZ = 0;
      for (const other of this.enemies) {
        if (other === e || other._dead || other.hp <= 0) continue;
        const ox = e.pos.x - other.pos.x, oz = e.pos.z - other.pos.z;
        const od = Math.hypot(ox, oz);
        if (od < 0.95 && od > 1e-4) {
          const push = (1 - od / 0.95) * 3.2;
          sepX += (ox / od) * push;
          sepZ += (oz / od) * push;
        }
      }
      e.knockVX *= Math.exp(-dt * 8);
      e.knockVZ *= Math.exp(-dt * 8);
      const kbx = e.knockVX * dt + sepX * dt, kbz = e.knockVZ * dt + sepZ * dt;
      if (Math.abs(kbx) + Math.abs(kbz) > 1e-5) this._moveEnemyStep(e, kbx, kbz, dtEff);

      const dx = px - e.pos.x, dz = pz - e.pos.z;
      const dist = distP;
      const distToPost = Math.hypot(e.pos.x - e.post.x, e.pos.z - e.post.z);
      const speed = e.spec.speed;

      const turnToward = (targetYaw, rate = 10) => {
        e.yaw += angleDiff(e.yaw, targetYaw) * Math.min(1, dtEff * rate);
      };

      switch (e.state) {
        case 'idle':
        case 'patrol': {
          const aggroRange = e.spec.bow ? 34 : 27;
          const campActive = e.campId ? this.camps.some((c) => c.id === e.campId && c.started && c.state === 'contested') : false;
          const calm = e._respawnCalm > 0;
          if (!calm && (distP < aggroRange || (e.aggro && (campActive || distP < 55)) || (campActive && distP < 80))) {
            e.state = 'chase'; e.stateT = 0; e.aggro = true;
          } else if (distToPost > 2.5) {
            e.state = 'return'; e.stateT = 0;
          } else if (distP < 14) {
            turnToward(Math.atan2(dx, dz), 2.5);
          }
          e._moveAmt += (0 - e._moveAmt) * Math.min(1, dt * 8);
          break;
        }
        case 'return': {
          const rx = e.post.x - e.pos.x, rz = e.post.z - e.pos.z;
          const rd = Math.hypot(rx, rz);
          e.hp = Math.min(e.maxHp, e.hp + 15 * dtEff);
          if (rd < 2) {
            e.state = 'idle'; e.stateT = 0; e.hp = e.maxHp;
            e._moveAmt *= 0.5;
          } else {
            const vx = (rx / rd) * speed, vz = (rz / rd) * speed;
            this._moveEnemyStep(e, vx * dtEff, vz * dtEff, dtEff);
            turnToward(Math.atan2(rx, rz), 9);
            e._moveAmt = Math.min(1, e._moveAmt + dt * 5);
          }
          break;
        }
        case 'chase': {
          if (distP < 34 || e.campId) e.aggro = true;
          const targetYaw = Math.atan2(dx, dz);
          turnToward(targetYaw, 9);

          if (e.isSpecial && Math.hypot(px - e.post.x, pz - e.post.z) > (e.indoorBox ? 28 : 52)) {
            e.state = 'return'; e.stateT = 0; e.aggro = false;
            break;
          }
          if (e.campId && distToPost > e.leashRadius) {
            e.state = 'return'; e.stateT = 0;
            break;
          }

          let mvX = 0, mvZ = 0;
          if (e.spec.bow) {
            if (dist < 11 && dist > 1e-3) {
              mvX = -(dx / dist) * speed * 0.85;
              mvZ = -(dz / dist) * speed * 0.85;
            } else if (dist >= 11 && dist <= 26) {
              e._losTimer -= dtEff;
              if (e._losTimer <= 0) {
                e._losTimer = 0.25;
                e._losOk = this._bowLineOfSight(e);
              }
              if (e.attackCooldown <= 0 && e._losOk && this._tokensAvailable(e, budget)) {
                this._enterWindup(e, budget);
                break;
              }
              const strafe = Math.sin(e.id * 1.7) >= 0 ? 1 : -1;
              mvX = (-dz / dist) * speed * 0.35 * strafe;
              mvZ = (dx / dist) * speed * 0.35 * strafe;
            } else {
              mvX = (dx / (dist || 1)) * speed;
              mvZ = (dz / (dist || 1)) * speed;
            }
          } else {
            const trigger = e.spec.reach * 0.92;
            if (dist <= trigger && e.attackCooldown <= 0 && this._tokensAvailable(e, budget)) {
              this._enterWindup(e, budget);
              break;
            }
            if (dist > trigger * 0.9) {
              const baseAng = Math.atan2(dx, dz);
              const spread = ((e.numIndex % 5) - 2) * 0.24 * clamp((dist - 3.5) / 12, 0, 1);
              mvX = Math.sin(baseAng + spread) * speed;
              mvZ = Math.cos(baseAng + spread) * speed;
              // Pack circling when global tokens are saturated near player
              if (budget.global >= 3 && dist >= 3.2 && dist <= 8) {
                const circleDir = e.id % 2 === 0 ? 1 : -1;
                const tx = -dz / (dist || 1) * circleDir, tz = dx / (dist || 1) * circleDir;
                const radial = (dist - 4.8) * 0.6;
                mvX = tx * speed * 0.65 + (dx / (dist || 1)) * radial;
                mvZ = tz * speed * 0.65 + (dz / (dist || 1)) * radial;
              }
            } else {
              // In range but cooling down or tokens full: circle/strafe around target
              const circleDir = e.id % 2 === 0 ? 1 : -1;
              const tang = (-dz / (dist || 1)) * circleDir * speed * 0.42;
              const tangZ = (dx / (dist || 1)) * circleDir * speed * 0.42;
              mvX = tang; mvZ = tangZ;
            }
          }
          if (mvX !== 0 || mvZ !== 0) {
            this._moveEnemyStep(e, mvX * dtEff, mvZ * dtEff, dtEff);
            e._moveAmt += (1 - e._moveAmt) * Math.min(1, dt * 8);
            if (!e.spec.bow && !(e.state === 'windup')) e.yaw += angleDiff(e.yaw, Math.atan2(dx, dz)) * Math.min(1, dtEff * 8);
          } else {
            e._moveAmt *= 0.85;
          }
          break;
        }
        case 'windup': {
          const remaining = e.windupDur - e.stateT;
          if (remaining > 0.18) {
            const ty = Math.atan2(dx, dz);
            e.yaw += angleDiff(e.yaw, ty) * Math.min(1, dtEff * 12);
            e.strikeYaw = e.yaw;
          }
          e._moveAmt *= 0.8;
          if (e.stateT >= e.windupDur) {
            e.state = 'strike';
            e.stateT = 0;
            e.didStrike = false;
            e.yaw = e.strikeYaw;
            e.aimPoint = {
              x: px + clamp(this._playerVelX, -14, 14) * 0.18,
              y: tPos.y + 1.0,
              z: pz + clamp(this._playerVelZ, -14, 14) * 0.18,
            };
          }
          break;
        }
        case 'strike': {
          if (e.stateT >= 0.04 && !e.didStrike) {
            e.didStrike = true;
            this._performEnemyStrike(e);
          }
          e._moveAmt *= 0.8;
          if (e.stateT >= 0.16) {
            e.state = 'recover';
            e.stateT = 0;
            e.attackCooldown = e.spec.recover + 0.35;
          }
          break;
        }
        case 'recover': {
          e._moveAmt *= 0.85;
          if (e.stateT >= e.spec.recover) {
            e.state = 'chase';
            e.stateT = 0;
          }
          break;
        }
        case 'stagger': {
          e._moveAmt *= 0.8;
          if (e.stateT >= (e.staggerDur || 0.45)) {
            e.state = 'chase';
            e.stateT = 0;
          }
          break;
        }
        case 'flee': {
          const fx = distP > 1e-4 ? -dx / distP : 1, fz = distP > 1e-4 ? -dz / distP : 0;
          this._moveEnemyStep(e, fx * speed * 1.15 * dtEff, fz * speed * 1.15 * dtEff, dtEff);
          e.yaw += angleDiff(e.yaw, Math.atan2(fx, fz)) * Math.min(1, dtEff * 10);
          e._moveAmt = 1;
          if (e.stateT >= (e.fleeDur || 2.0)) {
            e.state = 'chase'; e.stateT = 0;
          }
          break;
        }
        default:
          e.state = 'idle'; e.stateT = 0;
          break;
      }

      e.root.position.copy(e.pos);
      e.root.rotation.y = e.yaw;
    }
  }

  _performEnemyStrike(e) {
    const sx = Math.sin(e.strikeYaw), sz = Math.cos(e.strikeYaw);
    const tObj = this._heroTargetById(e._targetHeroId || 'player');
    const tp = tObj ? tObj.pos : this.playerPos;
    if (e.spec.bow) {
      const ox = e.pos.x, oy = e.pos.y + 1.25, oz = e.pos.z;
      const aim = e.aimPoint || { x: tp.x, y: tp.y + 1.0, z: tp.z };
      let dx = aim.x - ox, dy = aim.y - oy, dz = aim.z - oz;
      const d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      const speed = 28;
      this._spawnArrow(e, ox, oy, oz, dx * speed, dy * speed, dz * speed, e.spec.damage || 10);
      this._sfx('swing');
      return;
    }
    if (e.spec.troll) {
      this._spawnShockwave(e.pos.x + sx * 2.0, e.pos.y + 0.16, e.pos.z + sz * 2.0, e.spec.reach);
      this.shake += 0.8;
      for (const h of this._heroTargetsList()) {
        const hDown = h.id === 'player' ? this.playerDownTimer > 0 : !!h.down;
        if (hDown) continue;
        const hx = h.pos.x - (e.pos.x + sx * 2.0), hz = h.pos.z - (e.pos.z + sz * 2.0);
        const groundUnder = this.physics?.heightAt ? this.physics.heightAt(h.pos.x, h.pos.z) : e.pos.y;
        const jumpedOver = h.pos.y - groundUnder > 1.15;
        if (Math.hypot(hx, hz) <= e.spec.reach && !jumpedOver) {
          this.damagePlayer(e.spec.damage, e.pos, 'slam', e, h.id);
        }
      }
      return;
    }
    const dx = tp.x - e.pos.x, dz = tp.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const tDown = tObj && tObj.id !== 'player' ? !!tObj.down : this.playerDownTimer > 0;
    const inArc = dist < 0.45 || Math.abs(angleDiff(e.strikeYaw, Math.atan2(dx, dz))) <= e.spec.arc * 0.5;
    if (dist <= e.spec.reach + 0.35 && inArc && Math.abs(tp.y - e.pos.y) < 2.4 && !tDown) {
      this.damagePlayer(e.spec.damage, e.pos, 'melee', e, tObj ? tObj.id : 'player');
    } else {
      this._burst(e.pos.x + sx * 1.4, e.pos.y + 0.4, e.pos.z + sz * 1.4, 5, [0xb5ab99, 0x968d7e], 1.8, 1.2, 0.7);
    }
  }

  _spawnArrow(e, x, y, z, vx, vy, vz, damage) {
    let slot = this._projectileSlots.find((s) => !s.active);
    if (!slot) {
      const old = this.projectiles[0];
      if (old) {
        this._deactivateArrow(old, true);
        slot = this._projectileSlots.find((s) => !s.active);
      }
    }
    if (!slot) return;
    slot.active = true;
    const mesh = slot.mesh;
    mesh.position.set(x, y, z);
    mesh.visible = true;
    mesh.lookAt(x + vx, y + vy, z + vz);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      pos: mesh.position.clone(),
      vel: new THREE.Vector3(vx, vy, vz),
      life: 2.6,
      damage,
      fromEnemy: true,
      startPos: new THREE.Vector3(x, y, z),
      attacker: e,
      _slot: slot,
    });
  }

  _deactivateArrow(p, removeOnly = false) {
    p._slot.active = false;
    p.mesh.visible = false;
    p.mesh.removeFromParent();
    const idx = this.projectiles.indexOf(p);
    if (idx >= 0) this.projectiles.splice(idx, 1);
    void removeOnly;
  }

  _updateProjectiles(dt) {
    for (const p of [...this.projectiles]) {
      p.life -= dt;
      if (p.life <= 0) { this._deactivateArrow(p); continue; }
      const ox = p.pos.x, oy = p.pos.y, oz = p.pos.z;
      p.vel.y -= 3.5 * dt;
      const nx = ox + p.vel.x * dt, ny = oy + p.vel.y * dt, nz = oz + p.vel.z * dt;

      if (this.physics?.cameraPointBlocked) {
        const mx = (ox + nx) * 0.5, my = (oy + ny) * 0.5, mz = (oz + nz) * 0.5;
        if (this.physics.cameraPointBlocked(nx, ny, nz, 0.05) || this.physics.cameraPointBlocked(mx, my, mz, 0.05)) {
          this._burst(nx, ny, nz, 5, [0xffd97a, 0xd8dee6], 2, 2, 0.6);
          this._deactivateArrow(p);
          continue;
        }
      }

      let arrowHit = false;
      for (const h of this._heroTargetsList()) {
        const hDown = h.id === 'player' ? this.playerDownTimer > 0 : !!h.down;
        if (hDown) continue;
        const cy = h.pos.y + 1.0;
        const d2 = distSqPointSegment(h.pos.x, cy, h.pos.z, ox, oy, oz, nx, ny, nz);
        if (d2 <= 0.62 * 0.62) {
          this.damagePlayer(p.damage, p.startPos, 'arrow', p.attacker, h.id);
          this._burst(nx, ny, nz, 6, [0xffe2a8, 0xffb84d], 2.5, 2.5, 0.6);
          this._deactivateArrow(p);
          arrowHit = true;
          break;
        }
      }
      if (arrowHit) continue;

      p.pos.set(nx, ny, nz);
      p.mesh.position.copy(p.pos);
      if (Math.hypot(p.vel.x, p.vel.y, p.vel.z) > 0.01) {
        this._tmpV.set(nx + p.vel.x, ny + p.vel.y, nz + p.vel.z);
        p.mesh.lookAt(this._tmpV);
      }
    }
  }

  _spawnShockwave(x, y, z, radius) {
    const item = this._shockwaves[this._shockCursor];
    this._shockCursor = (this._shockCursor + 1) % this._shockwaves.length;
    item.active = true;
    item.t = 0;
    item.maxR = radius;
    item.mesh.position.set(x, y, z);
    item.mesh.scale.set(0.4, 1, 0.4);
    item.mesh.material.opacity = 0.85;
    item.mesh.visible = true;
    if (!item.mesh.parent && this.scene) this.scene.add(item.mesh);
  }

  // ---------------- Debris, studs, sparks & visual animation ----------------

  _updateDebrisAndStuds(dt) {
    for (let i = this.bricks.length - 1; i >= 0; i--) {
      const b = this.bricks[i];
      b.life -= dt;
      if (b.life <= 0) { this._releaseBrickAt(i); continue; }
      const m = b.mesh;
      if (!b.grounded) {
        b.vel.y -= 20 * dt;
        m.position.x += b.vel.x * dt;
        m.position.y += b.vel.y * dt;
        m.position.z += b.vel.z * dt;
        m.rotation.x += b.angVel.x * dt;
        m.rotation.y += b.angVel.y * dt;
        m.rotation.z += b.angVel.z * dt;
        const gy = this._supportY(m.position.x, m.position.z, m.position.y + 0.6, 1.0) + 0.12 * b.baseScale;
        if (m.position.y <= gy && b.vel.y < 0) {
          m.position.y = gy;
          b.bounced++;
          b.vel.y = -b.vel.y * 0.26;
          b.vel.x *= 0.55;
          b.vel.z *= 0.55;
          b.angVel.multiplyScalar(0.5);
          if (!b.soundDone) { b.soundDone = true; this._sfx('clack'); }
          if (b.bounced >= 3 || Math.abs(b.vel.y) < 0.9) b.grounded = true;
        }
      } else {
        b.angVel.set(0, 0, 0);
      }
      if (b.life < 0.5) m.scale.setScalar(Math.max(0.001, b.baseScale * (b.life / 0.5)));
    }

    for (let i = this.studs.length - 1; i >= 0; i--) {
      const s = this.studs[i];
      s.age += dt;
      if (s.age > 0.45) {
        const tx = this.playerPos.x, ty = this.playerPos.y + 1.0, tz = this.playerPos.z;
        const dx = tx - s.pos.x, dy = ty - s.pos.y, dz = tz - s.pos.z;
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        if (d < 1.15) {
          this.runes += 1;
          this._burst(s.pos.x, s.pos.y, s.pos.z, 4, [0xffe58a, 0xf6c445], 1.6, 1.8, 0.7);
          this._sfx('stud');
          this._releaseStudAt(i);
          continue;
        }
        const speed = s.age > 8 ? 40 : 9 + (s.age - 0.45) * 22;
        const k = Math.min(1, dt * 14);
        s.vel.x += ((dx / d) * speed - s.vel.x) * k;
        s.vel.y += ((dy / d) * speed - s.vel.y) * k;
        s.vel.z += ((dz / d) * speed - s.vel.z) * k;
      } else {
        s.vel.y -= 18 * dt;
      }
      s.pos.addScaledVector(s.vel, dt);
      const gy = this._supportY(s.pos.x, s.pos.z, s.pos.y + 0.4, 0.6) + 0.2;
      if (s.pos.y < gy) {
        s.pos.y = gy;
        if (!s.bounced) { s.vel.y = Math.abs(s.vel.y) * 0.35; s.bounced = true; }
        else s.vel.y = Math.max(0, s.vel.y);
      }
      s.mesh.position.copy(s.pos);
      s.mesh.rotation.y += dt * 4.5;
    }

    for (const item of this._slashPool) {
      if (!item.active) continue;
      item.t += dt;
      if (item.t >= 0.22) {
        item.active = false;
        item.mesh.visible = false;
      } else {
        const k = item.t / 0.22;
        item.mesh.material.opacity = 0.85 * (1 - k);
        item.mesh.scale.multiplyScalar(1 + dt * 1.4);
      }
    }

    for (const sw of this._shockwaves) {
      if (!sw.active) continue;
      sw.t += dt;
      if (sw.t >= 0.45) {
        sw.active = false;
        sw.mesh.visible = false;
      } else {
        const k = sw.t / 0.45;
        const r = 0.4 + (sw.maxR - 0.4) * Math.sqrt(k);
        sw.mesh.scale.set(r, 1, r);
        sw.mesh.material.opacity = 0.85 * (1 - k);
      }
    }

    this._updateSparks(dt);
  }

  _burst(x, y, z, count, colors, spread = 4, up = 4, scale = 1) {
    for (let i = 0; i < count; i++) {
      const idx = this._sparkCursor;
      this._sparkCursor = (this._sparkCursor + 1) % this._sparks.length;
      const p = this._sparks[idx];
      const seed = this._sparkCursor * 31 + Math.floor(this.simClock * 1000) % 997;
      const a = hash01(seed + i * 7) * PI2;
      const r = (0.35 + hash01(seed + i * 11) * 0.65) * spread;
      p.active = true;
      p.x = x + (hash01(seed + i) - 0.5) * 0.25;
      p.y = y + (hash01(seed + i * 3) - 0.5) * 0.25;
      p.z = z + (hash01(seed + i * 5) - 0.5) * 0.25;
      p.vx = Math.cos(a) * r;
      p.vy = up * (0.35 + hash01(seed + i * 13) * 0.9);
      p.vz = Math.sin(a) * r;
      p.life = 0.45 + hash01(seed + i * 17) * 0.45;
      p.maxLife = p.life;
      p.scale = scale * (0.7 + hash01(seed + i * 19) * 0.7);
      p.gravity = 13;
      p.colorHex = colors[(i + idx) % colors.length];
      this._sparkMesh.setColorAt(idx, new THREE.Color(p.colorHex));
    }
    if (this._sparkMesh.instanceColor) this._sparkMesh.instanceColor.needsUpdate = true;
  }

  _updateSparks(dt) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3(), scl = new THREE.Vector3(), vel = new THREE.Vector3();
    let dirty = false;
    for (let i = 0; i < this._sparks.length; i++) {
      const p = this._sparks[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        m.makeScale(0, 0, 0);
        this._sparkMesh.setMatrixAt(i, m);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const fade = clamp(p.life / (p.maxLife * 0.5), 0, 1);
      pos.set(p.x, p.y, p.z);
      vel.set(p.vx, p.vy, p.vz);
      if (vel.lengthSq() > 0.01) {
        vel.normalize();
        q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), vel);
      }
      const s = p.scale * (0.4 + 0.6 * fade);
      scl.set(s * 0.58, s * 0.58, s * 1.05);
      m.compose(pos, q, scl);
      this._sparkMesh.setMatrixAt(i, m);
    }
    if (dirty) this._sparkMesh.instanceMatrix.needsUpdate = true;
  }

  _poseEnemy(e, dt, paused) {
    const rig = e.rig;
    if (!rig) return;
    const t = this.simClock + e.walkPhase;
    const moveAmt = e._moveAmt || 0;
    const swinging = e.state === 'walk' || moveAmt > 0.05;
    if (!paused && swinging) e.walkPhase += dt * (5 + e.spec.speed * 1.8);

    if (rig.legL?.g) rig.legL.g.rotation.x = Math.sin(e.walkPhase) * 0.48 * moveAmt;
    if (rig.legR?.g) rig.legR.g.rotation.x = -Math.sin(e.walkPhase) * 0.48 * moveAmt;
    if (rig.hips) rig.hips.position.y = (rig.baseHipY ?? 0.92) + Math.abs(Math.cos(e.walkPhase)) * 0.035 * moveAmt;

    let rArmX = -0.25 + Math.sin(e.walkPhase) * 0.32 * moveAmt;
    let rArmZ = -0.06;
    let lArmX = 0.15 - Math.sin(e.walkPhase) * 0.3 * moveAmt;
    let lArmZ = 0.08;
    let torsoY = 0;
    let torsoX = 0.08;

    switch (e.state) {
      case 'windup': {
        const k = clamp(e.stateT / Math.max(0.05, e.windupDur), 0, 1);
        if (e.spec.bow) {
          rArmX = -1.45; rArmZ = -0.2;
          lArmX = -1.5; lArmZ = 0.1;
          torsoY = -0.25;
        } else {
          rArmX = -0.6 - 1.85 * k;
          rArmZ = -0.35 - 0.35 * k;
          lArmX = e.shielded ? -0.75 : -0.4;
          torsoY = -0.4 * k;
          torsoX = -0.06;
        }
        break;
      }
      case 'strike': {
        const k = clamp(e.stateT / 0.14, 0, 1);
        if (e.spec.bow) { rArmX = -1.4; lArmX = -1.45; rArmZ = -0.1 + k * 0.4; }
        else { rArmX = -2.45 + k * 1.85; rArmZ = -0.7 + k * 0.85; torsoY = -0.4 + k * 0.9; }
        break;
      }
      case 'recover':
        rArmX = -0.55; rArmZ = -0.15;
        break;
      case 'stagger':
        torsoX = -0.34 - 0.1 * Math.sin(t * 18);
        rArmX = -0.9; lArmX = -0.8;
        break;
      case 'flee':
        rArmX = -2.4 + Math.sin(t * 18) * 0.5;
        lArmX = -2.4 + Math.cos(t * 18) * 0.5;
        torsoX = 0.18;
        break;
      default:
        if (e.shielded) { lArmX = -0.52; lArmZ = 0.12; }
        break;
    }

    if (e.hurtTilt > 0 && e.state !== 'stagger') {
      torsoX -= 0.28 * (e.hurtTilt / 0.25);
    }

    if (rig.armR?.sh) { rig.armR.sh.rotation.x = rArmX; rig.armR.sh.rotation.z = rArmZ; }
    if (rig.armL?.sh) { rig.armL.sh.rotation.x = lArmX; rig.armL.sh.rotation.z = lArmZ; }
    if (rig.armR?.el) rig.armR.el.rotation.x = -0.25;
    if (rig.armL?.el) rig.armL.el.rotation.x = e.spec.bow ? -0.3 : -0.2;
    if (rig.torso) { rig.torso.rotation.x = torsoX; rig.torso.rotation.y = torsoY; }
    if (rig.shield) rig.shield.visible = !!e.shielded;
    rig.root.position.copy(e.pos);
    rig.root.rotation.y = e.yaw;
  }

  _getSectorGeo(arc) {
    if (arc >= PI2 - 0.05) return this._unitCircleGeo;
    const key = arc.toFixed(1);
    let g = this._sectorGeoCache.get(key);
    if (!g) {
      const rounded = Math.max(0.4, Math.round(parseFloat(key) * 10) / 10);
      g = makeSectorGeometry(rounded);
      this._sectorGeoCache.set(key, g);
    }
    return g;
  }

  _updateTelegraphs(opts) {
    if (this.noVisuals || !this._telegraphs.length) return;
    let used = 0;
    if (!opts.birdMode && !opts.modalOpen) {
      for (const e of this.enemies) {
        if (used >= this._telegraphs.length) break;
        if (e._dead || e.hp <= 0 || e.state !== 'windup') continue;
        const dP = Math.hypot(e.pos.x - this.playerPos.x, e.pos.z - this.playerPos.z);
        if (dP > 48) continue;
        const item = this._telegraphs[used++];
        item.group.visible = true;
        const pulse = 0.5 + 0.5 * Math.sin(this.simClock * Math.PI * 2 * 1.5);
        if (e.spec.bow) {
          item.sector.visible = false;
          item.bowLine.visible = true;
          const ax = e.aimPoint?.x ?? this.playerPos.x, az = e.aimPoint?.z ?? this.playerPos.z;
          const x0 = e.pos.x, z0 = e.pos.z;
          const gy0 = typeof this.physics?.heightAt === 'function' ? this.physics.heightAt(x0, z0) : e.pos.y;
          const gy1 = typeof this.physics?.heightAt === 'function' ? this.physics.heightAt(ax, az) : this.playerPos.y;
          const y0 = gy0 + 0.14, y1 = gy1 + 0.14;
          const len = Math.hypot(ax - x0, y1 - y0, az - z0);
          item.bowLine.position.set((x0 + ax) * 0.5, (y0 + y1) * 0.5, (z0 + az) * 0.5);
          item.bowLine.scale.set(0.5, 0.03, Math.max(0.1, len));
          item.bowLine.lookAt(ax, y1, az);
          item.lineMat.opacity = 0.1 + 0.06 * pulse;
        } else {
          item.bowLine.visible = false;
          item.sector.visible = true;
          item.sector.geometry = this._getSectorGeo(e.spec.arc);
          if (e.spec.troll) {
            item.sector.position.set(e.pos.x + Math.sin(e.strikeYaw) * 2.0, e.pos.y + 0.14, e.pos.z + Math.cos(e.strikeYaw) * 2.0);
            item.sector.scale.set(e.spec.reach, 1, e.spec.reach);
          } else {
            item.sector.position.set(e.pos.x, e.pos.y + 0.14, e.pos.z);
            item.sector.scale.set(e.spec.reach, 1, e.spec.reach);
          }
          item.sector.rotation.set(0, e.strikeYaw, 0);
          item.mat.opacity = 0.22 + 0.14 * pulse;
        }
      }
    }
    for (let i = used; i < this._telegraphs.length; i++) this._telegraphs[i].group.visible = false;
  }

  _updateLabels(camera, opts) {
    if (this.noVisuals || !this.labelLayer || typeof window === 'undefined') return;
    if (opts.birdMode || !camera) {
      for (const t of this.hpTags) t.el.style.display = 'none';
      for (const a of this.alerts) a.style.display = 'none';
      if (this.lockMarker) this.lockMarker.style.display = 'none';
      return;
    }
    camera.updateMatrixWorld();
    const w = opts.width || window.innerWidth || 1280, h = opts.height || window.innerHeight || 720;
    const project = (wx, wy, wz) => {
      const v = this._tmpV.set(wx, wy, wz).project(camera);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    };

    const near = [];
    const winding = [];
    for (const e of this.enemies) {
      if (e._dead || e.hp <= 0) continue;
      const dP = Math.hypot(e.pos.x - this.playerPos.x, e.pos.z - this.playerPos.z);
      if (dP < 22 || e.hp < e.maxHp) near.push([dP, e]);
      if (e.state === 'windup' && dP < 45) winding.push(e);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < this.hpTags.length; i++) {
      const tag = this.hpTags[i];
      const entry = near[i];
      if (!entry) { tag.el.style.display = 'none'; continue; }
      const e = entry[1];
      const pt = project(e.pos.x, e.pos.y + e.labelHeight, e.pos.z);
      if (!pt) { tag.el.style.display = 'none'; continue; }
      tag.nameEl.textContent = e.nameEn;
      tag.fillEl.style.width = `${clamp((e.hp / e.maxHp) * 100, 0, 100).toFixed(1)}%`;
      tag.el.style.display = 'block';
      tag.el.style.transform = `translate3d(${pt[0].toFixed(1)}px, ${pt[1].toFixed(1)}px, 0)`;
    }

    for (let i = 0; i < this.alerts.length; i++) {
      const el = this.alerts[i];
      const e = winding[i];
      if (!e) { el.style.display = 'none'; continue; }
      const pt = project(e.pos.x, e.pos.y + e.labelHeight + 0.55, e.pos.z);
      if (!pt) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      el.style.transform = `translate3d(${(pt[0] - 11).toFixed(1)}px, ${(pt[1] - 11).toFixed(1)}px, 0) rotate(45deg)`;
    }

    if (this.lockMarker) {
      const lt = this.lockTarget;
      const pt = lt && lt.hp > 0 && !lt._dead ? project(lt.pos.x, lt.pos.y + lt.labelHeight * 0.5, lt.pos.z) : null;
      if (pt) {
        this.lockMarker.style.display = 'block';
        this.lockMarker.style.transform = `translate3d(${(pt[0] - 13).toFixed(1)}px, ${(pt[1] - 13).toFixed(1)}px, 0) rotate(45deg)`;
      } else this.lockMarker.style.display = 'none';
    }
  }

  _heroTargetsList() {
    const list = [{ id: 'player', pos: this.playerPos, hp: this.playerHp, down: this.playerDownTimer > 0 }];
    if (Array.isArray(this.heroTargets)) {
      for (const h of this.heroTargets) if (h && h.pos) list.push(h);
    }
    return list;
  }

  _heroTargetById(id) {
    if (!id || id === 'player') return { id: 'player', pos: this.playerPos, down: this.playerDownTimer > 0 };
    const list = Array.isArray(this.heroTargets) ? this.heroTargets : [];
    return list.find((h) => h && h.id === id) || { id: 'player', pos: this.playerPos, down: this.playerDownTimer > 0 };
  }

  _selectEnemyTargetPos(e) {
    const list = this._heroTargetsList();
    if (list.length <= 1) { e._targetHeroId = 'player'; return this.playerPos; }
    let best = null, bestScore = Infinity;
    for (const h of list) {
      const hDown = h.id === 'player' ? this.playerDownTimer > 0 : !!h.down || (Number.isFinite(h.hp) && h.hp <= 0);
      if (hDown) continue;
      const d = Math.hypot(h.pos.x - e.pos.x, h.pos.z - e.pos.z);
      const score = d - (h.id === e._targetHeroId ? 5 : 0);
      if (score < bestScore) { bestScore = score; best = h; }
    }
    if (!best) { e._targetHeroId = 'player'; return this.playerPos; }
    e._targetHeroId = best.id;
    return best.pos;
  }

  spawnSlashAt(origin, yaw, kind = 'light', step = 0) {
    if (!this._slashPool.length || this.noVisuals) return;
    const item = this._slashPool[this._slashCursor];
    this._slashCursor = (this._slashCursor + 1) % this._slashPool.length;
    item.active = true; item.t = 0;
    item.mesh.visible = true;
    item.mesh.position.set(origin.x, origin.y + (kind === 'heavy' ? 1.35 : 1.2), origin.z);
    item.mesh.rotation.set(kind === 'heavy' ? 0.32 : 0.12, yaw, 0.1);
    item.mesh.scale.setScalar(kind === 'heavy' ? 1.2 : 1.0);
    item.mesh.material.color.setHex(kind === 'heavy' ? 0xffe0a8 : 0xd6e8ff);
    item.mesh.material.opacity = 0.85;
    if (!item.mesh.parent && this.scene) this.scene.add(item.mesh);
  }

  _ensureMagicPools() {
    if (this._boltPool) return;
    this._boltPool = [];
    this._boltCds = new Map();
    this._heavyCds = new Map();
    const coreGeo = new THREE.SphereGeometry(0.27, 10, 8);
    const glowGeo = new THREE.SphereGeometry(0.72, 12, 8);
    for (let i = 0; i < 32; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0xfff8de }));
      core.layers.set(0); core.castShadow = false;
      const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({
        color: 0xffd66e, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.layers.set(2); glow.castShadow = false;
      group.add(core, glow);
      group.visible = false;
      this._boltPool.push({
        active: false, group, glow, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        life: 0, damage: 30, casterId: 'player', healerId: 'player', homing: false, targetEnemy: null, trailT: 0,
      });
    }
    this._wavePool = [];
    const ringGeo = new THREE.RingGeometry(0.84, 1.0, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const pillarGeo = new THREE.CylinderGeometry(1, 1.35, 1, 20, 1, true);
    for (let i = 0; i < 6; i++) {
      const group = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xffe9ad, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      const pillar = new THREE.Mesh(pillarGeo, new THREE.MeshBasicMaterial({
        color: 0xfff3c4, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      ring.layers.set(2); pillar.layers.set(2);
      group.add(ring, pillar);
      group.visible = false;
      this._wavePool.push({ active: false, group, ring, pillar, t: 0, dur: 0.55, maxR: 12, baseY: 0 });
    }
  }

  _pickMagicAim(originPos, yaw = 0, pitch = -0.05, lockTarget = null, maxRange = 56, coneDeg = 28) {
    const from = new THREE.Vector3(originPos.x, originPos.y + 1.52, originPos.z);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let targetEnemy = null;
    if (lockTarget && !lockTarget._dead && lockTarget.hp > 0) {
      const ld = Math.hypot(lockTarget.pos.x - originPos.x, lockTarget.pos.z - originPos.z);
      if (ld <= maxRange * 1.25) targetEnemy = lockTarget;
    }
    if (!targetEnemy) {
      let bestScore = Infinity;
      const cosCone = Math.cos((coneDeg * Math.PI) / 180);
      for (const e of this.enemies) {
        if (e._dead || e.hp <= 0) continue;
        const dx = e.pos.x - originPos.x, dz = e.pos.z - originPos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.6 || d > maxRange) continue;
        const dot = (dx * fx + dz * fz) / d;
        if (dot < cosCone) continue;
        const angle = Math.acos(clamp(dot, -1, 1));
        const score = angle * 36 + d * 0.14;
        if (score < bestScore) { bestScore = score; targetEnemy = e; }
      }
    }
    let targetPoint;
    if (targetEnemy) {
      targetPoint = new THREE.Vector3(targetEnemy.pos.x, targetEnemy.pos.y + 1.05 * (targetEnemy.spec?.scale || 1), targetEnemy.pos.z);
    } else {
      const cp = Math.cos(pitch ?? -0.05), sp = Math.sin(pitch ?? -0.05);
      targetPoint = new THREE.Vector3(from.x + fx * cp * maxRange, from.y + sp * maxRange, from.z + fz * cp * maxRange);
    }
    const dir = targetPoint.clone().sub(from).normalize();
    return { from, dir, targetEnemy };
  }

  castHeroBolt({ casterId = 'player', yaw = this.lastCamYaw, pitch = -0.05, originPos = null, damage = 34, speed = 64, healerId = 'player', cooldown = 0.3, lockTarget = undefined, homing = false, cooldownScale = 1 } = {}) {
    this._ensureMagicPools();
    const cd = this._boltCds.get(casterId) || 0;
    if (cd > 0) return { cast: false, cooldown: true };
    if (casterId === 'player' && (this.playerDownTimer > 0 || this.rollTimer > 0.25 || this.guardBreakStun > 0)) return { cast: false, busy: true };
    this._boltCds.set(casterId, cooldown * cooldownScale);
    const origin = originPos || this.playerPos;
    const lt = lockTarget !== undefined ? lockTarget : (casterId === 'player' ? this.lockTarget : null);
    const { from, dir, targetEnemy } = this._pickMagicAim(origin, yaw, pitch, lt);
    let slot = this._boltPool.find((s) => !s.active);
    if (!slot) {
      slot = this._boltPool.reduce((a, b) => (a.life < b.life ? a : b));
    }
    slot.active = true;
    slot.pos.copy(from);
    slot.vel.copy(dir).multiplyScalar(speed);
    slot.life = 1.55;
    slot.damage = damage;
    slot.casterId = casterId;
    slot.healerId = healerId;
    slot.homing = !!homing || (casterId === 'player' && !!lt);
    slot.targetEnemy = targetEnemy;
    slot.trailT = 0;
    slot.group.position.copy(slot.pos);
    if (!this.noVisuals && !slot.group.parent) this.scene.add(slot.group);
    slot.group.visible = true;

    if (casterId === 'player') {
      this.aragorn.swordDrawn = true;
      this.aragorn.attackKind = 'bolt';
      this.aragorn.attackDuration = 0.3;
      this.aragorn.attackTimer = 0.3;
      this.aragorn.yaw = Math.atan2(dir.x, dir.z);
    }
    this._burst(from.x, from.y, from.z, 5, [0xfff6d0, 0xffd97a], 1.4, 1.8, 0.55);
    this._sfx('magicBolt');
    return { cast: true, target: targetEnemy || null };
  }

  _deactivateMagicBolt(b) {
    b.active = false;
    b.group.visible = false;
    if (b.group.parent) b.group.parent.remove(b.group);
  }

  _tickMagicCooldowns(dt) {
    if (!this._boltCds) return;
    for (const [k, v] of this._boltCds) {
      const nv = v - dt;
      if (nv <= 0) this._boltCds.delete(k); else this._boltCds.set(k, nv);
    }
    for (const [k, v] of this._heavyCds) {
      const nv = v - dt;
      if (nv <= 0) this._heavyCds.delete(k); else this._heavyCds.set(k, nv);
    }
  }

  _updateMagicBolts(simDt) {
    if (!this._boltPool || simDt <= 0) return;
    for (const b of this._boltPool) {
      if (!b.active) continue;
      b.life -= simDt;
      if (b.life <= 0) { this._deactivateMagicBolt(b); continue; }
      if (b.homing && b.targetEnemy && !b.targetEnemy._dead && b.targetEnemy.hp > 0) {
        const tp = new THREE.Vector3(b.targetEnemy.pos.x, b.targetEnemy.pos.y + 1.05 * (b.targetEnemy.spec?.scale || 1), b.targetEnemy.pos.z);
        const speed = b.vel.length();
        const want = tp.sub(b.pos).normalize().multiplyScalar(speed);
        b.vel.lerp(want, Math.min(1, simDt * 6)).normalize().multiplyScalar(speed);
      }
      const ox = b.pos.x, oy = b.pos.y, oz = b.pos.z;
      const nx = ox + b.vel.x * simDt, ny = oy + b.vel.y * simDt, nz = oz + b.vel.z * simDt;
      let hit = false;
      const dirLen = Math.hypot(b.vel.x, b.vel.z) || 1;
      const dirX = b.vel.x / dirLen, dirZ = b.vel.z / dirLen;
      for (const f of [0.25, 0.5, 0.75, 1]) {
        const sx = ox + (nx - ox) * f, sy = oy + (ny - oy) * f, sz = oz + (nz - oz) * f;
        for (const e of [...this.enemies]) {
          if (e._dead || e.hp <= 0) continue;
          const sc = e.spec?.scale || 1;
          if (Math.hypot(e.pos.x - sx, e.pos.z - sz) <= 0.85 * sc + 0.35 && Math.abs((e.pos.y + 1.0 * sc) - sy) <= 1.7 * sc) {
            this.damageEnemy(e, b.damage, { finisher: true, dirX, dirZ, knockback: 4.2, healerId: b.healerId });
            this._burst(sx, sy, sz, 16, [0xfff7dc, 0xffe08a, 0xbfe6ff], 4.4, 4.2, 0.9);
            this._sfx('hit');
            this._deactivateMagicBolt(b);
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
      if (hit) continue;

      let envHit = false;
      if (this.physics) {
        if (this.physics.cameraPointBlocked && this.physics.cameraPointBlocked(nx, ny, nz, 0.08)) envHit = true;
        else if (this.physics.heightAt && ny < this.physics.heightAt(nx, nz)) envHit = true;
      }
      if (envHit) {
        this._burst(nx, ny, nz, 10, [0xffe8a8, 0xfff6d6], 2.8, 3, 0.7);
        this._deactivateMagicBolt(b);
        continue;
      }
      b.pos.set(nx, ny, nz);
      b.group.position.set(nx, ny, nz);
      b.trailT -= simDt;
      if (b.trailT <= 0) {
        b.trailT = 0.06;
        if (!this.noVisuals) this._burst(nx, ny, nz, 1, [0xffe8a8], 0.3, 0.4, 0.42);
      }
      if (b.glow) b.glow.scale.setScalar(1 + 0.15 * Math.sin(this.simClock * 30));
    }
  }

  _spawnMagicWaveVisual(cx, cy, cz, maxR, dur = 0.55, colorHex = 0xffe9ad) {
    this._ensureMagicPools();
    if (this.noVisuals) return;
    let slot = this._wavePool.find((s) => !s.active) || this._wavePool[0];
    slot.active = true; slot.t = 0; slot.dur = dur; slot.maxR = maxR; slot.baseY = cy;
    slot.ring.material.color.setHex(colorHex);
    slot.pillar.material.color.setHex(colorHex);
    slot.group.position.set(cx, cy + 0.08, cz);
    slot.ring.scale.set(1, 1, 1);
    slot.pillar.scale.set(1, 1, 1);
    slot.group.visible = true;
    if (!slot.group.parent) this.scene.add(slot.group);
  }

  castHeroShockwave({ casterId = 'player', originPos = null, cooldown = 1.65, damage = 92, radius = 12.5, healerId = 'player' } = {}) {
    this._ensureMagicPools();
    const cd = this._heavyCds.get(casterId) || 0;
    if (cd > 0) return { cast: false, cooldown: true, hitCount: 0 };
    if (casterId === 'player' && (this.playerDownTimer > 0 || this.guardBreakStun > 0)) return { cast: false, busy: true, hitCount: 0 };
    this._heavyCds.set(casterId, cooldown);
    const o = originPos || this.playerPos;
    let hitCount = 0;
    for (const e of [...this.enemies]) {
      if (e._dead || e.hp <= 0) continue;
      const dx = e.pos.x - o.x, dz = e.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d <= radius && Math.abs(e.pos.y - o.y) < 9) {
        const nx = d > 1e-4 ? dx / d : 0, nz = d > 1e-4 ? dz / d : 1;
        this.damageEnemy(e, damage, { heavy: true, finisher: true, knockback: 11.5, dirX: nx, dirZ: nz, healerId });
        hitCount++;
      }
    }
    this._spawnMagicWaveVisual(o.x, o.y, o.z, radius, 0.58, 0xffe6a0);
    this._burst(o.x, o.y + 1.1, o.z, 36, [0xfff7dc, 0xffd97a, 0xbfe6ff], 7.2, 7.5, 1.2);
    if (casterId === 'player') {
      this.currentSwing = null; this.queuedLight = false;
      this.aragorn.swordDrawn = true;
      this.aragorn.attackKind = 'shockwave';
      this.aragorn.attackDuration = 0.58;
      this.aragorn.attackTimer = 0.58;
      this.shake = Math.max(this.shake, 0.6);
    } else {
      this.shake = Math.max(this.shake, 0.22);
    }
    this._sfx('magicWave');
    return { cast: true, hitCount };
  }

  _wizardParryLightBurst() {
    const o = this.playerPos;
    for (const e of [...this.enemies]) {
      if (e._dead || e.hp <= 0) continue;
      const dx = e.pos.x - o.x, dz = e.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d <= 8.5) {
        this.damageEnemy(e, 28, { heavy: true, dirX: dx / (d || 1), dirZ: dz / (d || 1), knockback: 8, healerId: 'player' });
      }
    }
    this._spawnMagicWaveVisual(o.x, o.y, o.z, 8.5, 0.4, 0xd8f2ff);
  }

  _updateMagicFx(dt) {
    if (!this._wavePool || dt <= 0) return;
    for (const w of this._wavePool) {
      if (!w.active) continue;
      w.t += dt;
      if (w.t >= w.dur) {
        w.active = false; w.group.visible = false;
        if (w.group.parent) w.group.parent.remove(w.group);
        continue;
      }
      const k = w.t / w.dur;
      const ease = 1 - (1 - k) * (1 - k);
      const r = Math.max(0.2, w.maxR * ease);
      w.ring.scale.set(r, 1, r);
      w.ring.material.opacity = Math.pow(1 - k, 1.3) * 0.85;
      const h = Math.max(0.3, 9 * (1 - k * 0.8));
      w.pillar.scale.set(r * 0.52, h, r * 0.52);
      w.pillar.position.y = h * 0.5;
      w.pillar.material.opacity = Math.pow(1 - k, 2) * 0.36;
    }
  }

  allyMeleeStrike({ casterId = 'hero2', originPos = null, yaw = 0, damage = 30, heavy = false, finisher = false, reach = 3.8, healerId = null } = {}) {
    const o = originPos || this.playerPos;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let hit = 0;
    for (const e of [...this.enemies]) {
      if (e._dead || e.hp <= 0) continue;
      const dx = e.pos.x - o.x, dz = e.pos.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d > reach + 0.5 || d < 1e-4) continue;
      const dot = (dx * fx + dz * fz) / d;
      if (dot < 0.15 && d > 1.2) continue;
      this.damageEnemy(e, damage, { heavy, finisher: heavy || finisher, dirX: dx / d, dirZ: dz / d, knockback: heavy ? 7 : 2.6, healerId: healerId || casterId });
      hit++;
    }
    this.spawnSlashAt(o, yaw, heavy ? 'heavy' : 'light', heavy ? 0 : 1);
    if (hit > 0) this._sfx('hit'); else this._sfx('swing');
    return hit;
  }

  getHUDState() {
    const b = this.boss;
    const bossInfo = b && b.hp > 0 && !b._dead ? { nameEn: b.nameEn, nameZh: b.nameZh, hp: b.hp, maxHp: b.maxHp } : null;
    let nearC = null, nearD = Infinity;
    for (const c of this.camps) {
      const d = Math.hypot(this.playerPos.x - c.x, this.playerPos.z - c.z);
      if (d <= c.r + 45 && d < nearD) { nearD = d; nearC = c; }
    }
    let campSummary = null;
    if (nearC) {
      campSummary = {
        id: nearC.id,
        nameEn: nearC.nameEn,
        nameZh: nearC.nameZh,
        state: nearC.state,
        wave: nearC.wave,
        totalWaves: nearC.totalWaves,
        alive: this.enemies.filter((e) => e.campId === nearC.id).length,
        liberated: nearC.state === 'liberated',
        canRevisit: false,
      };
    }
    const technique = this.techniqueTimer > 0 && TECHNIQUE_INFO[this.techniqueId]
      ? { id: this.techniqueId, ...TECHNIQUE_INFO[this.techniqueId] }
      : null;
    return {
      technique,
      hp: this.playerHp,
      maxHp: this.playerMaxHp,
      killHealRatio: this.killHealRatio,
      hpRegenRatioPerSec: this.hpRegenRatioPerSec,
      killHeals: this.killHealCount,
      stamina: this.playerStamina,
      maxStamina: this.maxStamina,
      kills: this.kills,
      runes: this.runes,
      score: this.score,
      shieldsBroken: this.shieldsBroken,
      parries: this.parries,
      inCombat: this.inCombat,
      lockOn: !!(this.lockTarget && this.lockTarget.hp > 0),
      boss: bossInfo,
      camp: campSummary,
      nearbyCamp: campSummary,
      nearestCamp: campSummary,
    };
  }

  // ---------------- Procedural WebAudio SFX ----------------

  _sfx(kind) {
    try {
      if (typeof window === 'undefined') return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this._sfxCtx) {
        this._sfxCtx = new AC();
        this._sfxGain = this._sfxCtx.createGain();
        this._sfxGain.gain.value = 0.32;
        this._sfxGain.connect(this._sfxCtx.destination);
        const sr = this._sfxCtx.sampleRate;
        this._noiseBuf = this._sfxCtx.createBuffer(1, sr, sr);
        const data = this._noiseBuf.getChannelData(0);
        let seed = 12345;
        for (let i = 0; i < sr; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data[i] = (seed / 2147483648) - 1;
        }
      }
      const ctx = this._sfxCtx;
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      const minGap = { swing: 0.08, heavySwing: 0.12, hit: 0.05, shieldBreak: 0.08, parry: 0.1, block: 0.08, clack: 0.06, stud: 0.06, warHorn: 3.5, magicBolt: 0.08, magicWave: 0.25 }[kind] ?? 0.05;
      const last = this._sfxLast.get(kind) ?? -99;
      if (now - last < minGap) return;
      this._sfxLast.set(kind, now);

      const tone = (type, f0, f1, t0, dur, vol) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f0, t0);
        if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g); g.connect(this._sfxGain);
        o.start(t0); o.stop(t0 + dur + 0.02);
      };
      const noise = (filterType, f0, f1, t0, dur, vol, q = 1.4) => {
        const src = ctx.createBufferSource(), filt = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = this._noiseBuf;
        filt.type = filterType; filt.Q.value = q;
        filt.frequency.setValueAtTime(f0, t0);
        if (f1) filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(filt); filt.connect(g); g.connect(this._sfxGain);
        src.start(t0, (now * 0.37) % 0.5); src.stop(t0 + dur + 0.02);
      };

      switch (kind) {
        case 'swing': noise('bandpass', 900, 300, now, 0.14, 0.55, 1.2); break;
        case 'heavySwing': noise('bandpass', 500, 140, now, 0.25, 0.7, 1.1); break;
        case 'hit':
          tone('sine', 160, 60, now, 0.1, 0.7);
          tone('triangle', 900, 640, now, 0.08, 0.28);
          break;
        case 'shieldBreak':
          noise('lowpass', 3200, 600, now, 0.3, 0.8, 0.8);
          tone('triangle', 620, 380, now, 0.3, 0.4);
          tone('triangle', 910, 540, now, 0.28, 0.3);
          tone('sine', 1380, 700, now, 0.25, 0.22);
          break;
        case 'magicBolt':
          tone('sine', 880, 1560, now, 0.18, 0.32);
          tone('triangle', 1320, 1980, now, 0.14, 0.18);
          break;
        case 'magicWave':
          tone('sine', 220, 52, now, 0.55, 0.8);
          tone('triangle', 440, 110, now, 0.45, 0.4);
          noise('lowpass', 1400, 180, now, 0.5, 0.55, 0.9);
          break;
        case 'parry':
          tone('sine', 1240, 1230, now, 0.45, 0.45);
          tone('triangle', 1860, 1840, now, 0.4, 0.3);
          tone('sine', 2790, 2760, now, 0.35, 0.22);
          break;
        case 'block':
          tone('triangle', 520, 380, now, 0.15, 0.45);
          tone('triangle', 770, 600, now, 0.13, 0.3);
          break;
        case 'clack':
          noise('bandpass', 1500, 800, now, 0.035, 0.6, 2.2);
          noise('bandpass', 1850, 900, now + 0.035, 0.03, 0.45, 2.2);
          tone('triangle', 420, 240, now, 0.04, 0.2);
          break;
        case 'stud':
          tone('sine', 1320, 1760, now, 0.09, 0.24);
          break;
        case 'warHorn':
          tone('sawtooth', 110, 108, now, 1.1, 0.26);
          tone('sawtooth', 165, 162, now + 0.04, 1.05, 0.18);
          tone('triangle', 220, 218, now + 0.08, 0.9, 0.14);
          break;
        default: break;
      }
    } catch (_) {
      // Audio must never break combat logic
    }
  }

  // ---------------- Main update ----------------

  update(dt, simTime = 0, playerPos = null, camera = null, opts = {}) {
    if (simTime && typeof simTime === 'object' && !simTime.isVector3) {
      opts = simTime || {};
      simTime = opts.simTime ?? 0;
      playerPos = opts.playerPos || null;
      camera = opts.camera || null;
    }
    opts = opts || {};
    dt = Number(dt) || 0;
    if (dt <= 0) return;
    dt = Math.min(dt, 0.1);

    if (this.playerHp > 0 && this.playerDownTimer <= 0 && this.playerHp < this.playerMaxHp) {
      const regenAmt = this.playerMaxHp * this.hpRegenRatioPerSec * dt;
      const beforeRegen = this.playerHp;
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + regenAmt);
      this.totalRegenHp += this.playerHp - beforeRegen;
    }

    if (playerPos && playerPos.isVector3 && playerPos !== this.playerPos) this.playerPos = playerPos;
    if (typeof opts.camYaw === 'number') this.lastCamYaw = opts.camYaw;

    this.simClock += dt;
    const paused = !!(opts.birdMode || opts.modalOpen || opts.dialogueOpen);
    const px0 = this.playerPos.x, pz0 = this.playerPos.z;
    if (dt > 1e-5) {
      const vx = (px0 - this._prevPlayerX) / dt, vz = (pz0 - this._prevPlayerZ) / dt;
      this._playerVelX += (clamp(vx, -20, 20) - this._playerVelX) * 0.4;
      this._playerVelZ += (clamp(vz, -20, 20) - this._playerVelZ) * 0.4;
    }
    this._prevPlayerX = px0;
    this._prevPlayerZ = pz0;

    // Environmental lava damage (non-blockable)
    if (!paused && this.playerDownTimer <= 0 && this.lavaCooldown <= 0) {
      const lv = lavaAt(this.playerPos.x, this.playerPos.z);
      if (lv !== null && this.playerPos.y < lv + 0.45) {
        this.lavaCooldown = 0.65;
        this.damagePlayer(18, null, 'lava', null);
      }
    }

    // Camp lifecycle & sentinel lazy spawn
    this._updateCamps(dt, opts, paused);
    this._updateSentinels(paused);

    // Defeat fall & respawn
    let justRespawned = false;
    if (this.playerDownTimer > 0) {
      this.playerDownTimer -= dt;
      if (this.playerDownTimer <= 0) {
        this.playerDownTimer = 0;
        justRespawned = true;
        const rp = this._respawnPoint();
        this.playerPos.set(rp.x, rp.y, rp.z);
        this.playerHp = this.playerMaxHp;
        this.playerStamina = this.maxStamina;
        this.vignette = 0;
        this.shake = 0;
        this.hurtInvuln = 1.0;
        this.lastSafePos.copy(this.playerPos);
        this._prevPlayerX = this.playerPos.x;
        this._prevPlayerZ = this.playerPos.z;
        for (const e of this.enemies) {
          e.state = 'idle';
          e.stateT = 0;
          e.aggro = false;
          e._respawnCalm = 2.5;
          e.knockVX = 0; e.knockVZ = 0;
          const hx = e.isSpecial ? e.post.x : e.spawnPos.x;
          const hz = e.isSpecial ? e.post.z : e.spawnPos.z;
          e.pos.x = hx; e.pos.z = hz;
          e.pos.y = this._supportY(hx, hz, e.pos.y + 1.0, 1.2);
          e.root.position.copy(e.pos);
        }
        this.hooks.onPlayerRespawn?.(this.playerPos);
      }
    }

    if (!paused && this.playerDownTimer <= 0) {
      if (justRespawned) {
        // Skip AI/swing simulation on the exact respawn frame so de-aggro takes effect cleanly
      } else {
      // Stamina recovery outside drain delay
      this.staminaDelay = Math.max(0, this.staminaDelay - dt);
      if (this.staminaDelay <= 0 && this.playerStamina < this.maxStamina) {
        this.playerStamina = Math.min(this.maxStamina, this.playerStamina + (this.blocking ? 10 : 28) * dt);
      }
      this.guardBreakStun = Math.max(0, this.guardBreakStun - dt);

      this._updatePlayerSwing(dt, opts);
      this._updateAI(dt, opts);
      this._updateProjectiles(dt);
      }
    }

    this._tickMagicCooldowns(dt);
    this._updateMagicBolts(paused ? 0 : dt);
    this._updateMagicFx(dt);
    this._updateTorchProp(dt);

    // Decrement player combat timers after AI/impact checks so fresh parry & i-frame windows apply on their input frame
    if (this.parryTimer > 0) this.parryTimer = Math.max(0, this.parryTimer - dt);
    if (this.rollTimer > 0) this.rollTimer = Math.max(0, this.rollTimer - dt);
    if (this.queuedTechnique === 'strider_lunge' || this.queuedTechnique === 'glamdring_lunge') {
      if (this.rollTimer <= 0.22) {
        const queued = this.queuedTechnique;
        this.queuedTechnique = null;
        this._performTechnique(queued, this.lastCamYaw);
      }
    }
    if (this.hurtInvuln > 0) this.hurtInvuln = Math.max(0, this.hurtInvuln - dt);
    if (this.lavaCooldown > 0) this.lavaCooldown = Math.max(0, this.lavaCooldown - dt);
    if (this.comboWindow > 0) this.comboWindow = Math.max(0, this.comboWindow - dt);
    if (this.techniqueTimer > 0) this.techniqueTimer = Math.max(0, this.techniqueTimer - dt);
    if (this.hurtTiltTimer > 0) this.hurtTiltTimer = Math.max(0, this.hurtTiltTimer - dt);

    this.aragorn.rollTimer = this.rollTimer;
    this.aragorn.rollDuration = this.rollDuration;
    this.aragorn.blockActive = !!(this.blocking && this.rollTimer <= 0 && this.playerDownTimer <= 0);
    if (this.aragorn.parryFlash > 0) this.aragorn.parryFlash = Math.max(0, this.aragorn.parryFlash - dt);

    this.vignette = Math.max(0, this.vignette - dt * 0.85);
    this.shake *= Math.exp(-dt * 9);
    if (this.shake < 1e-4) this.shake = 0;
    const hpFrac = this.playerHp / Math.max(1, this.playerMaxHp);
    this.lowHpPulse = hpFrac < 0.3 && this.playerDownTimer <= 0 ? (0.3 - hpFrac) / 0.3 * (0.6 + 0.4 * Math.sin(this.simClock * 5)) : 0;

    // Track boss HP bar target & in-combat flag
    this.boss = null;
    let bossScore = -Infinity;
    let inCombat = false;
    for (const e of this.enemies) {
      if (e._dead || e.hp <= 0) continue;
      const d = Math.hypot(e.pos.x - this.playerPos.x, e.pos.z - this.playerPos.z);
      const fighting = e.aggro || e.state === 'chase' || e.state === 'windup' || e.state === 'strike';
      if (fighting && d < 35 && (e.state === 'windup' || e.state === 'strike' || e.state === 'chase' || e.state === 'stagger')) {
        inCombat = true;
      }
      if (d < 32 && fighting && (e.boss || e.type === 'captain' || e.isSpecial)) {
        const sc = (e.boss ? 1000 : e.isSpecial ? 300 : 0) - d;
        if (sc > bossScore) { bossScore = sc; this.boss = e; }
      }
      if (this.playerDownTimer <= 0 && !(e._respawnCalm > 0) && e.state !== 'flee' && e.state !== 'return' && d < 18 && !e.aggro && e.state === 'idle') {
        e.aggro = true;
      }
    }
    this.inCombat = inCombat;

    if (this.lockTarget && (this.lockTarget._dead || this.lockTarget.hp <= 0 || Math.hypot(this.lockTarget.pos.x - this.playerPos.x, this.lockTarget.pos.z - this.playerPos.z) > 22)) {
      this.lockTarget = null;
    }

    this._updateDebrisAndStuds(dt);

    for (const e of this.enemies) this._poseEnemy(e, dt, paused);
    this._updateTelegraphs(opts);
    this._updateLabels(camera, opts);
    void simTime;
  }
}
