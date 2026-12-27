import * as THREE from 'three';
import { boxGeo, cylGeo } from './textures.js';

const css = value => `#${new THREE.Color(value).getHexString()}`;

function printTexture(cfg, face = false) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const ctx = c.getContext('2d');
  if (face) {
    ctx.fillStyle = '#f2c64e';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#30271b';
    ctx.fillStyle = '#30271b';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    const eyeY = cfg.id === 'arwen' ? 116 : 111;
    for (const x of [230, 282]) {
      ctx.beginPath(); ctx.ellipse(x, eyeY, 8, 10, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff8d9';
      ctx.beginPath(); ctx.arc(x - 2, eyeY - 3, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#30271b';
    }
    ctx.lineWidth = cfg.beard === 'long' ? 13 : 7;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(256 + side * 15, 88 + (cfg.id === 'aragorn' ? 4 : 0));
      ctx.quadraticCurveTo(256 + side * 28, 80, 256 + side * 43, 90);
      ctx.stroke();
    }
    if (cfg.beard === 'long') {
      ctx.strokeStyle = '#f0eee2';
      ctx.lineWidth = 16;
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(256 + side * 12, 92); ctx.lineTo(256 + side * 46, 85); ctx.stroke();
      }
    }
    ctx.strokeStyle = '#30271b'; ctx.lineWidth = 6;
    ctx.beginPath();
    if (cfg.id === 'arwen') {
      ctx.moveTo(245, 166); ctx.quadraticCurveTo(256, 172, 267, 166);
    } else {
      ctx.moveTo(245, 164); ctx.quadraticCurveTo(256, cfg.beard ? 162 : 171, 269, 163);
    }
    ctx.stroke();
    if (cfg.id === 'aragorn' || cfg.beard === 'short') {
      ctx.fillStyle = 'rgba(65,48,28,0.52)';
      for (let i = 0; i < 75; i++) {
        const x = 220 + (i * 37 % 73), y = 177 + (i * 13 % 25);
        ctx.fillRect(x, y, 2, 3);
      }
    }
  } else {
    const cloth = cfg.robed ? (cfg.robeColor || cfg.cloth) : cfg.cloth;
    const trim = cfg.trim || 0xd7bd7a;
    ctx.fillStyle = css(cloth || 0x668398); ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = css(trim); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(79, 12); ctx.lineTo(128, 57); ctx.lineTo(177, 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(92, 8); ctx.lineTo(128, 42); ctx.lineTo(164, 8); ctx.stroke();
    ctx.strokeStyle = 'rgba(45,34,22,0.35)'; ctx.lineWidth = 3;
    for (const x of [40, 216, 297, 472]) {
      ctx.beginPath(); ctx.moveTo(x, 20); ctx.lineTo(x, 240); ctx.stroke();
    }
    ctx.fillStyle = css(cfg.leather || 0x5e4631);
    ctx.fillRect(0, 194, 512, 28);
    ctx.fillStyle = css(trim); ctx.fillRect(113, 195, 30, 26);
    ctx.fillStyle = '#3d3125'; ctx.fillRect(120, 201, 16, 14);
    if (cfg.id === 'aragorn') {
      ctx.strokeStyle = '#4e3725'; ctx.lineWidth = 20;
      ctx.beginPath(); ctx.moveTo(55, 20); ctx.lineTo(204, 186); ctx.moveTo(201, 20); ctx.lineTo(52, 186); ctx.stroke();
      ctx.strokeStyle = '#b99c64'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(55, 20); ctx.lineTo(204, 186); ctx.moveTo(201, 20); ctx.lineTo(52, 186); ctx.stroke();
      ctx.fillStyle = '#d9ded9';
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        ctx.beginPath(); ctx.moveTo(128 + Math.cos(a) * 20, 90 + Math.sin(a) * 20); ctx.lineTo(128 + Math.cos(a + 0.35) * 8, 90 + Math.sin(a + 0.35) * 8); ctx.lineTo(128 + Math.cos(a + 0.7) * 20, 90 + Math.sin(a + 0.7) * 20); ctx.closePath(); ctx.fill();
      }
    } else if (cfg.id === 'smith') {
      ctx.fillStyle = '#74523a'; ctx.fillRect(65, 60, 126, 126);
      ctx.strokeStyle = '#c8a57a'; ctx.lineWidth = 4; ctx.strokeRect(72, 70, 112, 114);
      ctx.beginPath(); ctx.moveTo(80, 61); ctx.lineTo(70, 13); ctx.moveTo(176, 61); ctx.lineTo(186, 13); ctx.stroke();
    } else if (cfg.helm) {
      ctx.strokeStyle = '#d4dcd8'; ctx.lineWidth = 7;
      for (const y of [65, 87, 109, 131]) {
        ctx.beginPath(); ctx.moveTo(74, y); ctx.lineTo(128, y + 19); ctx.lineTo(182, y); ctx.stroke();
      }
    } else {
      ctx.strokeStyle = css(trim); ctx.lineWidth = 3;
      for (const x of [66, 190]) {
        ctx.beginPath(); ctx.moveTo(x, 78); ctx.quadraticCurveTo(x - 18, 102, x, 128); ctx.quadraticCurveTo(x + 18, 150, x, 171); ctx.stroke();
      }
      ctx.fillStyle = css(trim);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(128, 82 + i * 26, 4, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.strokeStyle = css(trim); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(323, 15); ctx.quadraticCurveTo(384, 46, 445, 15); ctx.stroke();
    ctx.fillStyle = css(cfg.gem || trim);
    ctx.beginPath(); ctx.arc(128, 47, 7, 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function torsoGeometry() {
  const positions = [], uvs = [];
  const quad = (points, uv = [[0, 0], [0.5, 0], [0.5, 1], [0, 1]]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      positions.push(...points[i]); uvs.push(...uv[i]);
    }
  };
  const by = 0.065, ty = 0.54, bx = 0.225, tx = 0.305, z = 0.166;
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

export function mergeRigidGroup(group) {
  for (const child of [...group.children]) if (child.isGroup) mergeRigidGroup(child);
  const buckets = new Map();
  for (const child of [...group.children]) {
    if (!child.isMesh) continue;
    child.updateMatrix();
    const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(key)) g.deleteAttribute(key);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(child.matrix);
    group.remove(child);
    if (!buckets.has(child.material)) buckets.set(child.material, []);
    buckets.get(child.material).push(g);
  }
  for (const [mat, geometries] of buckets) {
    const positions = [], normals = [], uvs = [];
    for (const g of geometries) {
      positions.push(...g.attributes.position.array);
      normals.push(...g.attributes.normal.array);
      uvs.push(...g.attributes.uv.array);
      g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }
}

export function buildMinifig(T, cfg = {}) {
  const root = new THREE.Group();
  root.name = cfg.nameEn || 'Aragorn · LEGO minifigure';
  root.userData.figureStyle = 'LEGO minifig';
  root.scale.setScalar(cfg.scale || 1);
  const hipHeight = cfg.shortLegs ? 0.76 : 0.94;
  const legLength = cfg.shortLegs ? 0.66 : 0.90;
  const plastic = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.43, metalness: 0.03, ...extra });
  const M = {
    skin: plastic(0xffffff, { map: printTexture(cfg, true) }),
    yellow: plastic(0xf2c64e),
    cloth: plastic(cfg.cloth || 0x738a64),
    legs: plastic(cfg.robed ? (cfg.robeColor || cfg.cloth) : (cfg.legColor || 0x5c5846)),
    hair: plastic(cfg.hair || 0x4a3527),
    trim: plastic(cfg.trim || 0xd9bc70, { metalness: 0.38, roughness: 0.35 }),
    leather: plastic(cfg.leather || 0x62452d),
    silver: plastic(0xdce5e5, { metalness: 0.5, roughness: 0.28 }),
    wood: plastic(0x725333),
    gem: plastic(cfg.gem || 0x70b9b8, { metalness: 0.15 }),
    page: plastic(0xeadab4),
    print: plastic(0xffffff, { map: printTexture(cfg) }),
    cape: plastic(cfg.cloak || cfg.cloth || 0x4f6947, { side: THREE.DoubleSide, map: T.pleats }),
  };
  const mesh = (geo, mat, parent, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const hips = new THREE.Group();
  hips.position.y = hipHeight;
  root.add(hips);
  mesh(boxGeo(0.48, 0.17, 0.32, 0.5), M.legs, hips, 0, -0.025, 0);
  mesh(boxGeo(0.50, 0.055, 0.34, 0.5), M.leather, hips, 0, 0.064, 0);
  mesh(boxGeo(0.066, 0.046, 0.02, 0.5), M.trim, hips, 0, 0.065, 0.18);
  const leg = x => {
    const g = new THREE.Group();
    g.position.set(x, -0.04, 0);
    hips.add(g);
    const knee = new THREE.Group();
    knee.position.y = -legLength * 0.5;
    g.add(knee);
    mesh(boxGeo(0.215, legLength * 0.5, 0.30, 0.5), M.legs, g, 0, -legLength * 0.25, 0);
    mesh(boxGeo(0.212, legLength * 0.5 - 0.02, 0.30, 0.5), M.legs, knee, 0, -legLength * 0.25 + 0.01, 0);
    mesh(boxGeo(0.217, 0.105, 0.40, 0.5), M.leather, knee, 0, -legLength * 0.5 + 0.052, 0.05);
    return { g, knee };
  };
  const legL = leg(0.123), legR = leg(-0.123);
  const torso = new THREE.Group();
  torso.position.y = 0.02;
  hips.add(torso);
  mesh(torsoGeometry(), M.print, torso);
  mesh(cylGeo(0.083, 0.083, 0.07, 24), M.yellow, torso, 0, 0.555, 0);

  const arm = x => {
    const sh = new THREE.Group();
    sh.position.set(x, 0.45, 0);
    torso.add(sh);
    mesh(cylGeo(0.09, 0.087, 0.245, 16), M.cloth, sh, 0, -0.12, 0);
    const el = new THREE.Group();
    el.position.y = -0.24;
    sh.add(el);
    mesh(cylGeo(0.087, 0.066, 0.17, 16), M.cloth, el, 0, -0.075, 0);
    mesh(cylGeo(0.067, 0.067, 0.07, 16), M.yellow, el, 0, -0.167, 0);
    const hand = new THREE.Group();
    hand.position.y = -0.215;
    el.add(hand);
    mesh(new THREE.TorusGeometry(0.064, 0.025, 10, 24, Math.PI * 1.48), M.yellow, hand, 0, 0, 0, 0, 0, 0.2);
    return { sh, el, hand };
  };
  const armL = arm(0.335), armR = arm(-0.335);
  const head = new THREE.Group();
  head.position.y = 0.55;
  torso.add(head);
  const face = mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.34, 40, 1, true), M.skin, head, 0, 0.20, 0);
  face.rotation.y = Math.PI;
  mesh(cylGeo(0.204, 0.204, 0.022, 32), M.yellow, head, 0, 0.378, 0);
  mesh(cylGeo(0.07, 0.07, 0.045, 24), M.yellow, head, 0, 0.412, 0);
  mesh(cylGeo(0.194, 0.194, 0.024, 32), M.yellow, head, 0, 0.025, 0);

  if (!cfg.helm && cfg.hat !== 'wizard') {
    const cap = mesh(new THREE.SphereGeometry(0.227, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.56), M.hair, head, 0, 0.296, -0.015);
    cap.scale.set(1, 0.70, 1.02);
    const long = cfg.longHair || cfg.id === 'aragorn';
    mesh(new THREE.CylinderGeometry(0.218, long ? 0.244 : 0.216, long ? 0.52 : 0.23, 32, 1, true, 0.67, Math.PI * 2 - 1.34), M.hair, head, long ? 0.12 : 0.263, -0.006);
    const fringe = mesh(new THREE.SphereGeometry(0.16, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), M.hair, head, -0.081, 0.30, 0.105);
    fringe.scale.set(0.80, 0.65, 0.68); fringe.rotation.z = -0.2;
    if (cfg.curlyHair) {
      for (let i = 0; i < 10; i++) {
        const a = 0.7 + i / 9 * (Math.PI * 2 - 1.4);
        mesh(new THREE.SphereGeometry(0.048, 10, 8), M.hair, head, Math.sin(a) * 0.213, 0.273, Math.cos(a) * 0.213);
      }
    }
  }
  if (cfg.circlet) {
    mesh(new THREE.TorusGeometry(0.211, 0.012, 8, 36), M.trim, head, 0, 0.294, 0, Math.PI / 2);
    mesh(new THREE.OctahedronGeometry(0.025, 0), M.gem, head, 0, 0.294, 0.222);
  }
  if (cfg.helm) {
    const helm = mesh(new THREE.SphereGeometry(0.23, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), M.silver, head, 0, 0.28, 0);
    helm.scale.y = 0.85;
    mesh(new THREE.CylinderGeometry(0.222, 0.23, 0.31, 28, 1, true, 0.65, Math.PI * 2 - 1.3), M.silver, head, 0, 0.18, 0);
    mesh(boxGeo(0.036, 0.10, 0.43, 0.5), M.silver, head, 0, 0.464, -0.015);
    mesh(boxGeo(0.024, 0.18, 0.038, 0.5), M.silver, head, 0, 0.18, 0.212);
  }
  if (cfg.beard === 'long') {
    mesh(new THREE.CylinderGeometry(0.165, 0.036, 0.39, 6), M.hair, head, 0, -0.027, 0.16).scale.z = 0.62;
    mesh(boxGeo(0.25, 0.043, 0.048, 0.5), M.hair, head, 0, 0.107, 0.21);
    for (const x of [-0.073, 0, 0.073]) mesh(boxGeo(0.008, 0.28, 0.013, 0.5), M.trim, head, x, -0.04, 0.225);
  } else if (cfg.beard === 'short') {
    mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.16, 8, 1, true, 0.55, Math.PI * 2 - 1.1), M.hair, head, 0, 0.04, 0);
  }
  if (cfg.hat === 'wizard') {
    mesh(new THREE.CylinderGeometry(0.345, 0.36, 0.039, 36), M.cloth, head, 0, 0.391, -0.008, -0.06);
    const hatPoints = [[0.21, 0], [0.185, 0.13], [0.13, 0.31], [0.073, 0.49], [0.038, 0.58], [0.008, 0.65]].map(p => new THREE.Vector2(...p));
    mesh(new THREE.LatheGeometry(hatPoints, 32), M.cloth, head, 0, 0.40, -0.025, 0, 0, -0.07);
    mesh(new THREE.TorusGeometry(0.205, 0.017, 8, 32), M.leather, head, 0, 0.427, -0.018, Math.PI / 2);
  }

  const cape = new THREE.Group();
  torso.add(cape);
  if (cfg.cloak !== null) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.23, 0.51, -0.18, 0.23, 0.51, -0.18, 0.35, -0.55, -0.28, -0.35, -0.55, -0.28], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]); g.computeVertexNormals();
    mesh(g, M.cape, cape);
    mesh(boxGeo(0.44, 0.07, 0.075, 0.5), M.cape, cape, 0, 0.51, -0.18);
  }
  root.userData.cape = cape;

  if (cfg.prop === 'staff') {
    mesh(cylGeo(0.024, 0.028, 2.35, 12), M.wood, armR.hand, 0, -0.025, 0);
    mesh(new THREE.OctahedronGeometry(0.07, 0), M.gem, armR.hand, 0, 1.17, 0);
    mesh(new THREE.TorusGeometry(0.079, 0.018, 8, 20), M.wood, armR.hand, 0, 1.16, 0);
  } else if (cfg.prop === 'hammer') {
    mesh(cylGeo(0.023, 0.023, 0.48, 12), M.wood, armR.hand, 0, 0, 0.18, Math.PI / 2);
    mesh(boxGeo(0.23, 0.13, 0.13, 0.5), M.silver, armR.hand, 0, 0, 0.44);
  } else if (cfg.prop === 'book') {
    const book = new THREE.Group(); torso.add(book);
    book.position.set(0, 0.21, 0.33); book.rotation.x = -0.48;
    mesh(boxGeo(0.40, 0.026, 0.31, 0.5), M.leather, book, 0, -0.018, 0);
    mesh(boxGeo(0.192, 0.025, 0.29, 0.5), M.page, book, -0.096, 0, 0, 0, 0, 0.13);
    mesh(boxGeo(0.192, 0.025, 0.29, 0.5), M.page, book, 0.096, 0, 0, 0, 0, -0.13);
  } else if (cfg.prop === 'spear') {
    mesh(cylGeo(0.022, 0.025, 2.70, 12), M.wood, armR.hand, 0, 0.18, 0);
    mesh(new THREE.ConeGeometry(0.065, 0.34, 4), M.silver, armR.hand, 0, 1.70, 0);
    mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.042, 28), M.cape, armL.el, 0.07, -0.16, 0.18, Math.PI / 2);
    mesh(new THREE.TorusGeometry(0.28, 0.015, 8, 28), M.trim, armL.el, 0.07, -0.16, 0.205);
    mesh(new THREE.SphereGeometry(0.064, 12, 8), M.trim, armL.el, 0.07, -0.16, 0.223).scale.z = 0.45;
  }
  if (cfg.prop === 'bow' || cfg.id === 'aragorn') {
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.48, 0), new THREE.Vector3(0, 0, -0.16), new THREE.Vector3(0, 0.48, 0));
    mesh(new THREE.TubeGeometry(curve, 24, 0.018, 8), M.wood, torso, -0.025, 0.20, -0.27, 0, 0, -0.60);
    mesh(cylGeo(0.058, 0.046, 0.55, 12), M.leather, torso, -0.08, 0.18, -0.25, 0, 0, 0.35);
    mesh(cylGeo(0.061, 0.061, 0.028, 16), M.trim, torso, -0.18, 0.44, -0.25, 0, 0, 0.35);
  }

  let scabbard = null, sword = null;
  if (cfg.id === 'aragorn') {
    scabbard = new THREE.Group(); hips.add(scabbard);
    scabbard.position.set(0.29, 0.04, -0.01); scabbard.rotation.set(-0.22, 0, -0.18);
    mesh(cylGeo(0.032, 0.022, 1.04, 10), M.leather, scabbard, 0, -0.52, 0).scale.z = 0.58;
    mesh(cylGeo(0.039, 0.039, 0.058, 12), M.silver, scabbard, 0, -0.03, 0);
    sword = new THREE.Group(); root.add(sword);
    mesh(boxGeo(0.31, 0.035, 0.062, 0.5), M.silver, sword, 0, 0.065, 0);
    mesh(cylGeo(0.022, 0.022, 0.16, 12), M.leather, sword, 0, -0.027, 0);
    mesh(new THREE.SphereGeometry(0.034, 16, 10), M.silver, sword, 0, -0.119, 0);
    mesh(boxGeo(0.062, 0.81, 0.025, 0.5), M.silver, sword, 0, 0.493, 0);
    mesh(new THREE.ConeGeometry(0.044, 0.15, 4), M.silver, sword, 0, 0.97, 0, 0, Math.PI / 4);
    mesh(boxGeo(0.012, 0.75, 0.028, 0.5), M.trim, sword, 0, 0.50, 0);
  }
  mergeRigidGroup(root);
  if (sword) root.remove(sword);
  return { root, hips, torso, head, legL, legR, armL, armR, skirt: null, cape, scabbard, sword, baseScale: cfg.scale || 1, baseHipY: hipHeight };
}
