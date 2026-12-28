import * as THREE from 'three';
import { mergeRigidGroup } from './minifig.js';

export const ORC_TYPES = {
  snaga: {
    label: 'Mordor Snaga', labelZh: '魔多小半兽人', scale: 0.86, hp: 38, speed: 4.7, windup: 0.65, recover: 0.7,
    reach: 2.1, arc: 1.5, damage: 8, score: 100, shield: false, bow: false, superArmor: false, faction: 'mordor',
    weapon: 'cleaver', skinColor: 0x7f8f4a, cloth: 0x5e4a32, legColor: 0x46392c, armorColor: 0x574c43, trimColor: 0x8c5a2b,
  },
  mordor_orc: {
    label: 'Mordor Orc Soldier', labelZh: '魔多兽人战士', scale: 1.0, hp: 65, speed: 4.1, windup: 0.8, recover: 0.85,
    reach: 2.4, arc: 1.7, damage: 12, score: 150, shield: true, bow: false, superArmor: false, faction: 'mordor',
    weapon: 'scimitar', skinColor: 0x6f8042, cloth: 0x3f3833, legColor: 0x3a2e25, armorColor: 0x50545a, trimColor: 0x9e3422,
  },
  bow_orc: {
    label: 'Mordor Bow-Orc', labelZh: '魔多弓箭半兽人', scale: 0.96, hp: 46, speed: 3.8, windup: 0.95, recover: 1.1,
    reach: 22, arc: 0.3, damage: 10, score: 150, shield: false, bow: true, superArmor: false, faction: 'mordor',
    weapon: 'bow', skinColor: 0x8b7c52, cloth: 0x4a3d30, legColor: 0x3d3229, armorColor: 0x5a4f43, trimColor: 0x9e3422,
  },
  morgul_uruk: {
    label: 'Morgul Uruk', labelZh: '魔古尔强兽人', scale: 1.12, hp: 115, speed: 3.4, windup: 0.95, recover: 0.95,
    reach: 2.7, arc: 1.8, damage: 17, score: 250, shield: true, bow: false, superArmor: true, faction: 'mordor',
    weapon: 'heavy', skinColor: 0x5d6b3d, cloth: 0x2e2e33, legColor: 0x2a2725, armorColor: 0x464b52, trimColor: 0x9e3422,
  },
  captain: {
    label: 'Uruk Captain', labelZh: '强兽人头目', scale: 1.2, hp: 240, speed: 3.6, windup: 1.15, recover: 1.1,
    reach: 3.1, arc: 2.0, damage: 24, score: 500, shield: false, bow: false, superArmor: true, faction: 'mordor',
    weapon: 'heavy', skinColor: 0x5a6738, cloth: 0x2b2624, legColor: 0x2b2522, armorColor: 0x3e434a, trimColor: 0xb13b24,
  },
  troll: {
    label: 'Armoured Troll', labelZh: '黑甲食人妖', scale: 1.85, hp: 420, speed: 2.6, windup: 1.35, recover: 2.0,
    reach: 5.5, arc: Math.PI * 2, damage: 28, score: 800, shield: false, bow: false, superArmor: true, troll: true, faction: 'mordor',
    weapon: 'club', skinColor: 0x6d685e, cloth: 0x3d342c, legColor: 0x3a322b, armorColor: 0x4e5156, trimColor: 0x8c5a2b,
  },
  gothmog: {
    label: 'Gothmog', labelZh: '勾斯魔格', scale: 1.24, hp: 480, speed: 3.7, windup: 1.05, recover: 1.05,
    reach: 3.2, arc: 2.0, damage: 24, score: 1200, shield: false, bow: false, superArmor: true, boss: true, faction: 'mordor',
    weapon: 'cleaver', skinColor: 0xc8b468, cloth: 0x342b26, legColor: 0x2e2723, armorColor: 0x55534f, trimColor: 0xa83222,
  },
  mouth_of_sauron: {
    label: 'Mouth of Sauron', labelZh: '索伦之口', scale: 1.15, hp: 520, speed: 4.0, windup: 0.95, recover: 0.85,
    reach: 3.0, arc: 1.8, damage: 26, score: 1500, shield: false, bow: false, superArmor: true, boss: true, faction: 'mordor',
    weapon: 'blackSword', skinColor: 0x8f7f68, cloth: 0x222024, legColor: 0x262224, armorColor: 0x3a3b40, trimColor: 0x8f6b3c, cloak: 0x211d22,
  },
};

const _matCache = new Map();

const hex = (v) => `#${new THREE.Color(v).getHexString()}`;

function drawRedEye(ctx, cx, cy, rx, ry, faded = false) {
  ctx.save();
  ctx.globalAlpha = faded ? 0.45 : 0.95;
  ctx.fillStyle = '#1b1310';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 1.32, ry * 1.45, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = faded ? '#b54a24' : '#e8531e';
  ctx.beginPath();
  ctx.moveTo(cx - rx, cy);
  ctx.quadraticCurveTo(cx, cy - ry * 1.7, cx + rx, cy);
  ctx.quadraticCurveTo(cx, cy + ry * 1.7, cx - rx, cy);
  ctx.fill();
  ctx.fillStyle = '#ffb02e';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.62, ry * 0.78, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#140d0a';
  ctx.beginPath();
  ctx.ellipse(cx, cy, Math.max(2, rx * 0.13), ry * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function makeFaceTexture(spec, typeKey) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex(spec.skinColor);
  ctx.fillRect(0, 0, 512, 256);

  if (typeKey === 'mouth_of_sauron') {
    ctx.fillStyle = 'rgba(12,10,12,0.78)';
    ctx.fillRect(170, 20, 172, 216);
    ctx.fillStyle = 'rgba(178,160,132,0.38)';
    ctx.fillRect(236, 150, 40, 8);
  } else {
    const isBig = typeKey === 'troll' || typeKey === 'gothmog' || typeKey === 'captain';
    ctx.strokeStyle = 'rgba(28,24,16,0.34)';
    ctx.lineWidth = 4;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(256 + sx * (34 + i * 8), 132 + i * 8);
        ctx.lineTo(256 + sx * (62 + i * 6), 128 + i * 11);
        ctx.stroke();
      }
    }
    // Scars
    ctx.strokeStyle = 'rgba(52,34,26,0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(214, 104); ctx.lineTo(222, 142); ctx.stroke();
    if (typeKey === 'gothmog' || typeKey === 'troll') {
      ctx.beginPath(); ctx.moveTo(288, 96); ctx.lineTo(278, 146); ctx.stroke();
    }
    // Glowing amber-orange slanted almond eyes
    for (const sx of [-1, 1]) {
      const ex = 256 + sx * 26, ey = 111;
      const glow = ctx.createRadialGradient(ex, ey, 2, ex, ey, 22);
      glow.addColorStop(0, 'rgba(255,196,64,0.95)');
      glow.addColorStop(0.5, 'rgba(255,122,24,0.55)');
      glow.addColorStop(1, 'rgba(255,110,20,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(ex, ey, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb22e';
      ctx.beginPath();
      ctx.moveTo(ex - 11, ey + sx * 2.5);
      ctx.quadraticCurveTo(ex, ey - 8, ex + 11, ey - sx * 2.5);
      ctx.quadraticCurveTo(ex, ey + 7, ex - 11, ey + sx * 2.5);
      ctx.fill();
      ctx.fillStyle = '#170f0a';
      ctx.beginPath(); ctx.ellipse(ex, ey, 2.8, 4.6, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Heavy furrowed brow lines
    ctx.strokeStyle = '#221b12';
    ctx.lineCap = 'round';
    ctx.lineWidth = isBig ? 11 : 8;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(256 + sx * 10, typeKey === 'troll' ? 98 : 95);
      ctx.lineTo(256 + sx * 44, typeKey === 'troll' ? 91 : 92);
      ctx.stroke();
    }
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(248, 84); ctx.lineTo(247, 104); ctx.moveTo(264, 84); ctx.lineTo(265, 104); ctx.stroke();
    // Mouth shadow + jagged ivory tusks from lower jaw
    ctx.fillStyle = '#241710';
    ctx.beginPath();
    ctx.moveTo(232, 164); ctx.quadraticCurveTo(256, 176, 280, 164); ctx.lineTo(276, 178); ctx.quadraticCurveTo(256, 186, 236, 178);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#efe5c4';
    const tusks = isBig ? [[234, 170, 9, 26], [278, 170, 9, 26], [247, 172, 6, 14], [265, 172, 6, 14]] : [[237, 170, 8, 24], [275, 170, 8, 24]];
    for (const [tx, ty, tw, th] of tusks) {
      ctx.beginPath();
      ctx.moveTo(tx - tw / 2, ty);
      ctx.lineTo(tx + (tx < 256 ? 3 : -3), ty - th);
      ctx.lineTo(tx + tw / 2, ty);
      ctx.closePath(); ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeTorsoTexture(spec, typeKey) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  const leather = spec.leather || 0x4b3525;
  ctx.fillStyle = hex(spec.cloth);
  ctx.fillRect(0, 0, 512, 256);

  // Riveted scale-mail chevrons
  ctx.strokeStyle = hex(spec.armorColor);
  ctx.lineWidth = 3;
  for (let y = 16; y < 186; y += 16) {
    for (let x = 8; x < 512; x += 18) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 9, y + 8); ctx.lineTo(x + 18, y); ctx.stroke();
      ctx.fillStyle = 'rgba(190,196,200,0.28)';
      ctx.fillRect(x + 7, y + 2, 3, 3);
    }
  }
  if (typeKey === 'snaga') {
    // Fur patches for snaga
    ctx.fillStyle = '#6a563e';
    ctx.beginPath();
    ctx.moveTo(24, 20); ctx.lineTo(92, 20);
    for (let x = 92; x > 24; x -= 11) ctx.lineTo(x - 5, 74 + (x % 17));
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(288, 18); ctx.lineTo(356, 18);
    for (let x = 356; x > 288; x -= 11) ctx.lineTo(x - 5, 70 + (x % 15));
    ctx.closePath(); ctx.fill();
  }
  // Cross belts
  ctx.strokeStyle = hex(leather);
  ctx.lineWidth = 18;
  ctx.beginPath(); ctx.moveTo(34, 12); ctx.lineTo(214, 186); ctx.moveTo(478, 12); ctx.lineTo(298, 186); ctx.stroke();
  ctx.strokeStyle = 'rgba(30,20,12,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(34, 12); ctx.lineTo(214, 186); ctx.moveTo(478, 12); ctx.lineTo(298, 186); ctx.stroke();

  // Red Eye chest emblem (snaga only faint/none; never White Hand)
  if (typeKey !== 'snaga') drawRedEye(ctx, 128, 104, 26, 15, typeKey === 'troll' || typeKey === 'bow_orc');
  else if (typeKey === 'snaga') drawRedEye(ctx, 164, 152, 11, 7, true);
  // Back emblem small mark on back half (center 384)
  if (typeKey === 'morgul_uruk') drawRedEye(ctx, 384, 92, 18, 11, true);

  // Leather belt & buckle
  ctx.fillStyle = hex(leather);
  ctx.fillRect(0, 196, 512, 28);
  ctx.fillStyle = hex(spec.trimColor);
  ctx.fillRect(111, 193, 34, 32);
  ctx.fillStyle = '#2d241c';
  ctx.fillRect(118, 200, 20, 18);
  ctx.fillStyle = 'rgba(210,190,150,0.35)';
  for (const x of [40, 76, 176, 212, 300, 336, 428, 464]) ctx.fillRect(x, 206, 6, 6);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function makeLegTexture(spec) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hex(spec.legColor);
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 6; y < 128; y += 14) ctx.fillRect(0, y, 128, 3);
  ctx.fillStyle = hex(spec.cloth);
  ctx.globalAlpha = 0.35;
  ctx.fillRect(18, 0, 10, 128);
  ctx.fillRect(96, 0, 10, 128);
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeShieldTexture(spec) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  const rings = ['#55595f', '#484c52', '#60656c', '#43474d', '#565b61'];
  for (let r = 126; r >= 4; r -= 9) {
    ctx.fillStyle = rings[(r / 9) % rings.length | 0];
    ctx.beginPath(); ctx.arc(128, 128, r, 0, Math.PI * 2); ctx.fill();
  }
  // Rust streaks & scratches
  ctx.strokeStyle = 'rgba(112,66,34,0.42)';
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39996, r0 = 40 + (i * 17 % 70);
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0);
    ctx.lineTo(128 + Math.cos(a) * (r0 + 26), 128 + Math.sin(a) * (r0 + 26) + 12);
    ctx.stroke();
  }
  ctx.fillStyle = '#8b9096';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112, 4.5, 0, Math.PI * 2); ctx.fill();
  }
  drawRedEye(ctx, 128, 128, 62, 38, false);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function getPalette(spec, typeKey) {
  const key = JSON.stringify([typeKey, spec.skinColor, spec.cloth, spec.legColor, spec.armorColor, spec.trimColor, spec.cloak || 0]);
  if (_matCache.has(key)) return _matCache.get(key);
  const plastic = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05, ...extra });
  const darkIron = typeKey === 'morgul_uruk' || typeKey === 'captain' ? 0x3c4046 : typeKey === 'mouth_of_sauron' ? 0x1e1f24 : 0x4b4f55;
  const bareSkin = typeKey === 'troll' || typeKey === 'gothmog';
  const M = {
    face: plastic(0xffffff, { map: makeFaceTexture(spec, typeKey), roughness: 0.52 }),
    print: plastic(0xffffff, { map: makeTorsoTexture(spec, typeKey), roughness: 0.5 }),
    legs: plastic(0xffffff, { map: makeLegTexture(spec), roughness: 0.56 }),
    skin: plastic(spec.skinColor, { roughness: 0.52 }),
    boot: plastic(0x28211b, { roughness: 0.55 }),
    cloth: plastic(spec.cloth, { roughness: 0.56 }),
    sleeve: plastic(bareSkin ? spec.skinColor : spec.cloth, { roughness: 0.5 }),
    armor: plastic(spec.armorColor, { metalness: 0.38, roughness: 0.46 }),
    helm: plastic(darkIron, { metalness: 0.46, roughness: 0.42 }),
    iron: plastic(0x676c73, { metalness: 0.5, roughness: 0.4 }),
    blade: plastic(0xaab1b8, { metalness: 0.58, roughness: 0.3 }),
    darkBlade: plastic(0x2a2d33, { metalness: 0.55, roughness: 0.32 }),
    leather: plastic(spec.leather || 0x4b3525, { roughness: 0.55 }),
    trim: plastic(spec.trimColor, { metalness: 0.3, roughness: 0.45 }),
    wood: plastic(0x5e4229, { roughness: 0.62 }),
    hair: plastic(0x211a14, { roughness: 0.7 }),
    ivory: plastic(0xe9dfc0, { roughness: 0.4 }),
    cape: plastic(spec.cloak || spec.cloth || 0x26222a, { side: THREE.DoubleSide, roughness: 0.62 }),
    shieldFace: new THREE.MeshBasicMaterial({ map: makeShieldTexture(spec) }),
  };
  _matCache.set(key, M);
  return M;
}

function torsoGeometry() {
  const positions = [], uvs = [];
  const quad = (points, uv = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      positions.push(...points[i]); uvs.push(...uv[i]);
    }
  };
  const by = 0.04, ty = 0.56, bx = 0.235, tx = 0.31, z = 0.172;
  quad([[-bx, by, z], [bx, by, z], [tx, ty, z], [-tx, ty, z]]);
  quad([[bx, by, -z], [-bx, by, -z], [-tx, ty, -z], [tx, ty, -z]], [[0.5, 0], [1, 0], [1, 1], [0.5, 1]]);
  quad([[bx, by, z], [bx, by, -z], [tx, ty, -z], [tx, ty, z]], [[0.495, 0], [0.505, 0], [0.505, 1], [0.495, 1]]);
  quad([[-bx, by, -z], [-bx, by, z], [-tx, ty, z], [-tx, ty, -z]], [[0.495, 0], [0.505, 0], [0.505, 1], [0.495, 1]]);
  quad([[-tx, ty, z], [-tx, ty, -z], [tx, ty, -z], [tx, ty, z]], [[0.48, 0], [0.52, 0], [0.52, 1], [0.48, 1]]);
  quad([[bx, by, -z], [bx, by, z], [-bx, by, z], [-bx, by, -z]], [[0.48, 0], [0.52, 0], [0.52, 1], [0.48, 1]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

export function buildBossLabel(spec) {
  return spec.nameEn || spec.label;
}

export function buildOrcMinifig(typeKey, overrides = {}) {
  if (!Object.prototype.hasOwnProperty.call(ORC_TYPES, typeKey)) {
    throw new Error(`Unknown orc type: ${typeKey}`);
  }
  const spec = { ...ORC_TYPES[typeKey], ...overrides };
  const M = getPalette(spec, typeKey);

  const root = new THREE.Group();
  root.name = spec.nameEn || spec.label;
  root.userData.orcType = typeKey;
  root.userData.figureStyle = 'LEGO orc minifig';
  root.scale.setScalar(spec.scale);

  const addMesh = (parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const baseHipY = 0.92;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);
  addMesh(hips, box(0.48, 0.16, 0.32), M.cloth, 0, -0.02, 0);
  addMesh(hips, box(0.5, 0.055, 0.34), M.leather, 0, 0.06, 0);
  addMesh(hips, box(0.07, 0.05, 0.02), M.iron, 0, 0.06, 0.175);

  const makeLeg = (x) => {
    const g = new THREE.Group();
    g.position.set(x, -0.05, 0);
    hips.add(g);
    addMesh(g, box(0.21, 0.42, 0.28), M.legs, 0, -0.21, 0);
    addMesh(g, box(0.2, 0.4, 0.28), M.legs, 0, -0.62, 0);
    addMesh(g, box(0.215, 0.11, 0.36), M.boot, 0, -0.84, 0.04);
    mergeRigidGroup(g);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    g.add(knee);
    return { g, knee };
  };
  const legL = makeLeg(0.125);
  const legR = makeLeg(-0.125);

  const torso = new THREE.Group();
  torso.position.y = 0.03;
  hips.add(torso);
  addMesh(torso, torsoGeometry(), M.print);
  addMesh(torso, box(0.075, 0.58, 0.352), M.leather, 0.02, 0.29, 0, 0, 0, 0.52);

  // Pauldrons & spikes
  const heavyShoulders = typeKey === 'morgul_uruk' || typeKey === 'captain' || typeKey === 'gothmog' || typeKey === 'troll';
  if (heavyShoulders) {
    const trollish = typeKey === 'troll';
    const pw = trollish ? 0.28 : 0.22;
    for (const side of [1, -1]) {
      const bigSide = typeKey === 'gothmog' ? side === 1 : true;
      const s = bigSide ? 1 : 0.68;
      addMesh(torso, box(pw * s, 0.13 * s, 0.34), M.armor, side * 0.3, 0.53, 0, 0, 0, -side * 0.28);
      const spikes = typeKey === 'troll' ? 4 : 2;
      for (let i = 0; i < spikes; i++) {
        addMesh(torso, new THREE.ConeGeometry((trollish ? 0.045 : 0.034) * s, (trollish ? 0.22 : 0.16) * s, 4), M.iron,
          side * (0.28 + i * 0.03), 0.64 + i * 0.015, -0.1 + i * (0.2 / Math.max(1, spikes - 1)), 0, 0, -side * 0.35);
      }
      if (typeKey === 'gothmog' && !bigSide) {
        addMesh(torso, box(0.18, 0.1, 0.3), M.leather, -0.3, 0.52, 0, 0, 0, 0.22);
      }
    }
  } else if (typeKey !== 'snaga') {
    addMesh(torso, box(0.2, 0.1, 0.32), M.armor, -0.28, 0.52, 0, 0, 0, 0.25);
  }

  // Head built directly inside torso so mergeRigidGroup bakes it
  const headY = 0.72;
  addMesh(torso, new THREE.CylinderGeometry(0.085, 0.09, 0.08, 16), M.skin, 0, 0.565, 0);
  const face = addMesh(torso, new THREE.CylinderGeometry(0.205, 0.2, 0.32, 24, 1, true), M.face, 0, headY, 0);
  face.rotation.y = Math.PI;
  addMesh(torso, new THREE.CylinderGeometry(0.2, 0.2, 0.024, 20), M.skin, 0, headY + 0.16, 0);
  // Pointed orc ears
  for (const side of [1, -1]) {
    addMesh(torso, new THREE.ConeGeometry(0.05, 0.16, 4), M.skin, side * 0.225, headY + 0.01, 0, 0, 0, -side * 1.28, 1, 1, 0.5);
  }

  if (typeKey === 'snaga') {
    addMesh(torso, new THREE.SphereGeometry(0.212, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.48), M.hair, 0, headY + 0.08, -0.015, 0, 0, 0, 1, 0.75, 1);
    addMesh(torso, new THREE.TorusGeometry(0.206, 0.016, 6, 20), M.leather, 0, headY + 0.11, 0, Math.PI / 2);
    addMesh(torso, new THREE.ConeGeometry(0.035, 0.12, 5), M.hair, 0, headY + 0.28, -0.03, -0.4);
  } else if (typeKey === 'mordor_orc' || typeKey === 'bow_orc') {
    addMesh(torso, new THREE.SphereGeometry(0.225, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), M.helm, 0, headY + 0.04, 0);
    addMesh(torso, box(0.34, 0.22, 0.035), M.helm, 0, headY - 0.06, -0.205, 0.26);
    addMesh(torso, box(0.04, 0.2, 0.03), M.helm, 0, headY - 0.015, 0.212);
  } else if (typeKey === 'morgul_uruk' || typeKey === 'captain') {
    addMesh(torso, new THREE.SphereGeometry(0.232, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), M.helm, 0, headY + 0.045, 0);
    for (const side of [1, -1]) {
      addMesh(torso, box(0.04, 0.21, 0.17), M.helm, side * 0.2, headY - 0.05, 0.07, 0, side * -0.2);
    }
    addMesh(torso, box(0.04, 0.15, 0.36), M.iron, 0, headY + 0.25, 0);
    if (typeKey === 'captain') {
      for (const side of [1, -1]) {
        addMesh(torso, new THREE.ConeGeometry(0.06, 0.36, 6), M.ivory, side * 0.27, headY + 0.2, 0, 0, 0, -side * 0.82);
      }
    } else {
      for (const side of [1, -1]) {
        addMesh(torso, new THREE.ConeGeometry(0.04, 0.18, 5), M.iron, side * 0.22, headY + 0.19, 0, 0, 0, -side * 0.7);
      }
    }
  } else if (typeKey === 'gothmog') {
    addMesh(torso, new THREE.SphereGeometry(0.228, 16, 8, 0, Math.PI, 0, Math.PI * 0.58), M.helm, 0.055, headY + 0.045, 0, 0.12, Math.PI * 0.5, -0.28);
    addMesh(torso, box(0.18, 0.12, 0.04), M.iron, 0.09, headY + 0.11, 0.2, 0, 0, -0.25);
  } else if (typeKey === 'mouth_of_sauron') {
    addMesh(torso, new THREE.CylinderGeometry(0.224, 0.212, 0.36, 16, 1, true), M.helm, 0, headY + 0.02, 0);
    addMesh(torso, new THREE.CylinderGeometry(0.1, 0.226, 0.44, 8), M.helm, 0, headY + 0.38, 0);
    addMesh(torso, box(0.03, 0.3, 0.03), M.iron, 0, headY + 0.04, 0.22);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addMesh(torso, new THREE.ConeGeometry(0.026, 0.34, 5), M.helm, Math.sin(a) * 0.13, headY + 0.66, Math.cos(a) * 0.13, 0, 0, -Math.sin(a) * 0.12);
    }
    // Flared black cape baked into torso merge
    addMesh(torso, box(0.56, 0.72, 0.025), M.cape, 0, 0.2, -0.235, -0.12);
    addMesh(torso, box(0.66, 0.24, 0.025), M.cape, 0, -0.12, -0.275, -0.2);
  } else if (typeKey === 'troll') {
    addMesh(torso, box(0.44, 0.08, 0.08), M.helm, 0, headY + 0.12, 0.19, 0.12);
    addMesh(torso, new THREE.SphereGeometry(0.23, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.44), M.helm, 0, headY + 0.1, -0.02);
    for (const side of [1, -1]) {
      addMesh(torso, new THREE.ConeGeometry(0.036, 0.17, 5), M.ivory, side * 0.13, headY - 0.11, 0.195, -0.18);
    }
  }

  if (typeKey === 'bow_orc') {
    addMesh(torso, new THREE.CylinderGeometry(0.075, 0.065, 0.44, 8), M.leather, -0.13, 0.38, -0.22, 0, 0, 0.22);
    for (let i = 0; i < 3; i++) {
      addMesh(torso, new THREE.CylinderGeometry(0.011, 0.011, 0.28, 5), M.wood, -0.15 - i * 0.025, 0.68 + (i % 2) * 0.03, -0.23, 0, 0, 0.22);
    }
  }

  mergeRigidGroup(torso);
  const head = new THREE.Object3D();
  head.position.y = headY;
  torso.add(head);

  const makeArm = (x) => {
    const sh = new THREE.Group();
    sh.position.set(x, 0.46, 0);
    torso.add(sh);
    addMesh(sh, new THREE.CylinderGeometry(0.085, 0.078, 0.22, 12), M.sleeve, 0, -0.11, 0);
    addMesh(sh, new THREE.CylinderGeometry(0.076, 0.066, 0.15, 12), M.sleeve, 0, -0.26, 0);
    addMesh(sh, new THREE.CylinderGeometry(0.062, 0.06, 0.08, 12), M.skin, 0, -0.36, 0);
    const el = new THREE.Group();
    el.position.y = -0.2;
    sh.add(el);
    mergeRigidGroup(sh);
    const hand = new THREE.Group();
    hand.position.set(0, -0.37, 0);
    sh.add(hand);
    return { sh, el, hand };
  };
  const armL = makeArm(0.33);
  const armR = makeArm(-0.33);

  let shield = null;
  if (spec.shield) {
    shield = new THREE.Group();
    shield.position.set(0.08, -0.28, 0.18);
    armL.sh.add(shield);
    addMesh(shield, new THREE.CylinderGeometry(0.33, 0.33, 0.06, 20), M.iron, 0, 0, 0, Math.PI / 2);
    addMesh(shield, new THREE.TorusGeometry(0.33, 0.024, 6, 20), M.helm, 0, 0, 0.015);
    addMesh(shield, new THREE.SphereGeometry(0.075, 10, 6), M.iron, 0, 0, 0.03);
    addMesh(shield, new THREE.CircleGeometry(0.305, 24), M.shieldFace, 0, 0, 0.045);
    mergeRigidGroup(shield);
  }

  const weapon = new THREE.Group();
  armR.hand.add(weapon);
  const wType = spec.weapon;
  if (wType === 'cleaver') {
    addMesh(weapon, new THREE.CylinderGeometry(0.028, 0.028, 0.26, 8), M.wood, 0, 0.04, 0);
    addMesh(weapon, box(0.17, 0.04, 0.05), M.iron, 0, 0.17, 0);
    addMesh(weapon, box(0.13, 0.5, 0.035), M.blade, 0.02, 0.42, 0);
    addMesh(weapon, box(0.13, 0.16, 0.035), M.blade, 0.04, 0.73, 0, 0, 0, -0.5);
  } else if (wType === 'scimitar') {
    addMesh(weapon, new THREE.CylinderGeometry(0.027, 0.027, 0.24, 8), M.leather, 0, 0.04, 0);
    addMesh(weapon, box(0.18, 0.035, 0.05), M.iron, 0, 0.17, 0);
    addMesh(weapon, box(0.1, 0.26, 0.03), M.blade, 0, 0.3, 0);
    addMesh(weapon, box(0.095, 0.26, 0.03), M.blade, 0, 0.53, 0.045, -0.2);
    addMesh(weapon, box(0.085, 0.25, 0.03), M.blade, 0, 0.75, 0.13, -0.42);
    addMesh(weapon, box(0.022, 0.56, 0.033), M.iron, -0.02, 0.45, 0.02, -0.12);
  } else if (wType === 'heavy') {
    addMesh(weapon, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), M.wood, 0, 0.04, 0);
    addMesh(weapon, box(0.14, 0.78, 0.045), M.blade, 0.02, 0.56, 0);
    addMesh(weapon, box(0.15, 0.2, 0.045), M.blade, 0.06, 0.99, 0, 0, 0, -0.55);
    addMesh(weapon, box(0.03, 0.62, 0.05), M.darkBlade, -0.02, 0.55, 0);
  } else if (wType === 'bow') {
    addMesh(weapon, new THREE.TorusGeometry(0.44, 0.024, 6, 18, Math.PI * 1.15), M.wood, -0.14, 0.2, 0, 0, 0, -Math.PI * 0.575 + 0.18);
    addMesh(weapon, new THREE.CylinderGeometry(0.008, 0.008, 0.86, 4), M.iron, 0.02, 0.2, 0);
  } else if (wType === 'club') {
    addMesh(weapon, new THREE.CylinderGeometry(0.13, 0.06, 1.5, 8), M.wood, 0, 0.62, 0);
    addMesh(weapon, new THREE.CylinderGeometry(0.135, 0.125, 0.08, 8), M.iron, 0, 1.15, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addMesh(weapon, new THREE.ConeGeometry(0.03, 0.12, 4), M.iron, Math.cos(a) * 0.13, 1.28, Math.sin(a) * 0.13, 0, 0, -Math.PI / 2);
      weapon.children[weapon.children.length - 1].rotation.set(Math.sin(a) * Math.PI / 2, 0, -Math.cos(a) * Math.PI / 2);
    }
  } else if (wType === 'blackSword') {
    addMesh(weapon, new THREE.CylinderGeometry(0.028, 0.03, 0.3, 8), M.darkBlade, 0, 0.05, 0);
    addMesh(weapon, box(0.3, 0.045, 0.06), M.iron, 0, 0.21, 0, 0, 0, 0.14);
    addMesh(weapon, box(0.1, 0.96, 0.032), M.darkBlade, 0, 0.7, 0);
    addMesh(weapon, box(0.024, 0.82, 0.036), M.iron, 0, 0.66, 0);
    addMesh(weapon, box(0.1, 0.18, 0.032), M.darkBlade, 0, 1.24, 0);
  }
  mergeRigidGroup(weapon);
  weapon.rotation.set(0, wType === 'bow' ? Math.PI * 0.5 : 0, Math.PI);

  return {
    root,
    hips,
    torso,
    head,
    legL,
    legR,
    armL,
    armR,
    cape: null,
    shield,
    weapon,
    scabbard: null,
    sword: weapon,
    baseScale: spec.scale,
    baseHipY: 0.92,
    spec,
  };
}
