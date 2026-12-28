import * as THREE from 'three';

const bannerCache = new Map();
const materialsCache = new WeakMap();
const fallbackOwner = {};

function drawStar(ctx, cx, cy, rOuter, rInner) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function drawWeave(ctx, w, h) {
  for (let x = 0; x < w; x += 2) {
    const a = 0.04 + 0.05 * (0.5 + 0.5 * Math.sin(x * 0.71));
    ctx.fillStyle = x % 4 === 0 ? `rgba(255,240,225,${a * 0.55})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(x, 0, 1, h);
  }
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(0, y, w, 1);
  }
}

function drawRedEyeBanner(canvas) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#191314';
  ctx.fillRect(0, 0, w, h);
  drawWeave(ctx, w, h);

  ctx.strokeStyle = '#6e1b16';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.strokeStyle = '#9a2a1c';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  const cx = w / 2, cy = h * 0.52;

  // Nine crown rays above the eye.
  for (let i = -4; i <= 4; i++) {
    const a = -Math.PI / 2 + i * 0.24;
    const r0 = 54, r1 = i === 0 ? 118 : (Math.abs(i) % 2 === 1 ? 104 : 92);
    const bx = cx + Math.cos(a) * r0, by = cy - 12 + Math.sin(a) * r0 * 0.78;
    const tx = cx + Math.cos(a) * r1, ty = cy - 12 + Math.sin(a) * r1 * 0.82;
    const px = -Math.sin(a), py = Math.cos(a);
    ctx.fillStyle = i % 2 === 0 ? '#b8321a' : '#8e2214';
    ctx.beginPath();
    ctx.moveTo(bx + px * 7, by + py * 5);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - px * 7, by - py * 5);
    ctx.closePath();
    ctx.fill();
  }

  // Fiery almond eye glow.
  const glow = ctx.createRadialGradient(cx, cy, 6, cx, cy, 78);
  glow.addColorStop(0, 'rgba(255,110,30,0.55)');
  glow.addColorStop(0.55, 'rgba(180,32,14,0.28)');
  glow.addColorStop(1, 'rgba(60,8,4,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx - 64, cy);
  ctx.quadraticCurveTo(cx, cy - 48, cx + 64, cy);
  ctx.quadraticCurveTo(cx, cy + 48, cx - 64, cy);
  ctx.closePath();
  const iris = ctx.createLinearGradient(cx - 64, cy, cx + 64, cy);
  iris.addColorStop(0, '#8f160c');
  iris.addColorStop(0.3, '#e84314');
  iris.addColorStop(0.5, '#ff9d2e');
  iris.addColorStop(0.7, '#e84314');
  iris.addColorStop(1, '#8f160c');
  ctx.fillStyle = iris;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#d63a16';
  ctx.stroke();

  // Black vertical slit pupil.
  ctx.beginPath();
  ctx.moveTo(cx, cy - 30);
  ctx.quadraticCurveTo(cx + 11, cy, cx, cy + 30);
  ctx.quadraticCurveTo(cx - 11, cy, cx, cy - 30);
  ctx.closePath();
  ctx.fillStyle = '#12090a';
  ctx.fill();
  ctx.restore();
}

function drawBranch(ctx, x, y, len, angle, width, depth) {
  if (depth <= 0 || len < 4) return;
  const x2 = x + Math.cos(angle) * len, y2 = y + Math.sin(angle) * len;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + Math.cos(angle + 0.12) * len * 0.5, y + Math.sin(angle + 0.12) * len * 0.5, x2, y2);
  ctx.stroke();
  drawBranch(ctx, x2, y2, len * 0.74, angle - 0.42, width * 0.7, depth - 1);
  drawBranch(ctx, x2, y2, len * 0.78, angle + 0.06, width * 0.72, depth - 1);
  if (depth >= 2) drawBranch(ctx, x2, y2, len * 0.68, angle + 0.46, width * 0.62, depth - 1);
}

function drawWhiteTreeBanner(canvas) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.fillStyle = '#1b2822';
  ctx.fillRect(0, 0, w, h);
  drawWeave(ctx, w, h);

  ctx.strokeStyle = '#cfd8d0';
  ctx.lineWidth = 10;
  ctx.strokeRect(7, 7, w - 14, h - 14);
  ctx.strokeStyle = '#eef3ee';
  ctx.lineWidth = 2;
  ctx.strokeRect(17, 17, w - 34, h - 34);

  ctx.strokeStyle = '#e4ece4';
  ctx.fillStyle = '#e4ece4';
  ctx.lineCap = 'round';

  // Seven stars in an arc above the crown.
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.12 + (0.76 * i) / 6);
    const sx = w / 2 - Math.cos(a) * 86, sy = 126 - Math.sin(a) * 56;
    drawStar(ctx, sx, sy, 8.5, 3.6);
  }

  // Trunk.
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(w / 2, 308);
  ctx.quadraticCurveTo(w / 2 - 3, 260, w / 2, 210);
  ctx.stroke();

  // Roots.
  for (const [dx, dy] of [[-38, 14], [-20, 20], [20, 20], [38, 14]]) {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(w / 2, 304);
    ctx.quadraticCurveTo(w / 2 + dx * 0.5, 310, w / 2 + dx, 308 + dy);
    ctx.stroke();
  }

  // Branching crown.
  drawBranch(ctx, w / 2, 222, 38, -Math.PI / 2 - 0.62, 6, 5);
  drawBranch(ctx, w / 2, 222, 42, -Math.PI / 2, 6.5, 5);
  drawBranch(ctx, w / 2, 222, 38, -Math.PI / 2 + 0.62, 6, 5);
  drawBranch(ctx, w / 2, 238, 30, -Math.PI / 2 - 1.02, 5, 4);
  drawBranch(ctx, w / 2, 238, 30, -Math.PI / 2 + 1.02, 5, 4);
}

export function makeBannerTexture(kind) {
  const key = kind === 'whiteTree' ? 'whiteTree' : 'redEye';
  if (bannerCache.has(key)) return bannerCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  if (key === 'whiteTree') drawWhiteTreeBanner(canvas);
  else drawRedEyeBanner(canvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  bannerCache.set(key, tex);
  return tex;
}

export function createMordorMaterials(T) {
  const owner = (T && (typeof T === 'object' || typeof T === 'function')) ? T : fallbackOwner;
  if (materialsCache.has(owner)) return materialsCache.get(owner);
  const tex = T || {};
  const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...opts });

  const mats = {
    basalt: std({ color: 0x5e5b60, roughness: 0.9, map: tex.rock || tex.cliffRock || null }),
    darkRock: std({ color: 0x46444c, roughness: 0.94, map: tex.rock || null }),
    obsidian: std({ color: 0x35303b, roughness: 0.48, metalness: 0.18 }),
    iron: std({ color: 0x5c6268, roughness: 0.42, metalness: 0.6 }),
    darkIron: std({ color: 0x43474d, roughness: 0.5, metalness: 0.55 }),
    rustIron: std({ color: 0x8a5236, roughness: 0.68, metalness: 0.35 }),
    bronzeDark: std({ color: 0x8f6b3c, roughness: 0.5, metalness: 0.55 }),
    darkTimber: std({ color: 0x5e422c, roughness: 0.88, map: tex.wood || tex.bark || null }),
    hide: std({ color: 0x826548, roughness: 0.92 }),
    ashStone: std({ color: 0x8a8178, roughness: 0.9, map: tex.stone || null }),
    slateCrag: std({ color: 0x77818a, roughness: 0.9, map: tex.cliffRock || null }),
    slag: std({ color: 0x454146, roughness: 0.95, map: tex.rock || null }),
    ochreEarth: std({ color: 0x9b7747, roughness: 0.95 }),
    morgulStone: std({ color: 0xa8b5aa, roughness: 0.78, map: tex.stone || null }),
    paleBridge: std({ color: 0xd4d8cc, roughness: 0.7 }),
    morgulGlow: new THREE.MeshBasicMaterial({ color: 0x9ff0b4 }),
    morgulMist: new THREE.MeshBasicMaterial({
      color: 0x9fe8c0, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
    }),
    emberGlow: new THREE.MeshBasicMaterial({ color: 0xff7b26 }),
    flameCore: new THREE.MeshBasicMaterial({ color: 0xffd16a }),
    lavaCrack: new THREE.MeshBasicMaterial({ color: 0xffa43a }),
    friendlyFlame: new THREE.MeshBasicMaterial({ color: 0x8fd8ff }),
    redEyeBanner: new THREE.MeshStandardMaterial({
      map: makeBannerTexture('redEye'), side: THREE.DoubleSide, roughness: 0.85,
    }),
    whiteTreeBanner: new THREE.MeshStandardMaterial({
      map: makeBannerTexture('whiteTree'), side: THREE.DoubleSide, roughness: 0.85,
    }),
    bone: std({ color: 0xd0c3a5, roughness: 0.85 }),
    corpseWisp: new THREE.MeshBasicMaterial({
      color: 0xd6fff0, transparent: true, opacity: 0.85, depthWrite: false,
    }),
  };

  materialsCache.set(owner, mats);
  return mats;
}
