import * as THREE from 'three';
import { boxGeo, cylGeo } from './textures.js';
import { buildLandscape, LANDMARKS } from './landscape.js';
import { addGreatBeech, addForgeRockwork, carvedTreeColumn } from './architecture-detail.js';
import { buildElvenTower, TOWER_LEVELS } from './tower.js';
import { BOOK_SPACES, buildBookInteriors } from './interiors.js';
import { buildMordorTerrain } from './mordor-terrain.js';
import { createMordorMaterials } from './mordor-materials.js';
import { buildMinasTirithWorld } from './minas-tirith-world.js';
import { buildMordorOuterWorks } from './mordor-gate.js';
import { buildMordorFortresses } from './mordor-fortresses.js';
import {
  terrainHeight, riverCenterZ, riverHalfWidth, FORD_Y, PAL_Y,
  waterSurfaceAt, WATER_GRAPH, LOWER_PAVILION_SHELF,
} from './physics.js';

const V3 = THREE.Vector3;

function compose(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new V3(x, y, z), q, new V3(sx, sy, sz));
  return m;
}

function localToWorld(cx, cz, ry, lx, lz) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function sr(n) {
  const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

class StaticBatcher {
  constructor(scene) {
    this.scene = scene;
    this.buckets = new Map();
  }

  put(geo, mat, matrix) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (matrix) g.applyMatrix4(matrix);
    let b = this.buckets.get(mat);
    if (!b) { b = []; this.buckets.set(mat, b); }
    b.push(g);
  }

  build() {
    const meshes = [];
    for (const [mat, geos] of this.buckets) {
      let total = 0;
      for (const g of geos) total += g.attributes.position.count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let o = 0;
      for (const g of geos) {
        const n = g.attributes.position.count;
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        uv.set(g.attributes.uv.array, o * 2);
        o += n;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      meshes.push(m);
    }
    this.buckets.clear();
    return meshes;
  }
}

function archCurve(L, archH, segs = 14) {
  const pts = [];
  const half = Math.max(2, segs / 2);
  const cL = new THREE.QuadraticBezierCurve3(new V3(-L / 2, 0, 0), new V3(-L * 0.2, archH * 1.04, 0), new V3(0, archH, 0));
  const cR = new THREE.QuadraticBezierCurve3(new V3(0, archH, 0), new V3(L * 0.2, archH * 1.04, 0), new V3(L / 2, 0, 0));
  for (let i = 0; i <= half; i++) pts.push(cL.getPoint(i / half));
  for (let i = 1; i <= half; i++) pts.push(cR.getPoint(i / half));
  return pts;
}

// Exact circular arc from (-L/2, 0) through (0, archH) to (L/2, 0); archH = L/2 is a true semicircle.
function roundArchCurve(L, archH, segs = 22) {
  const a = L / 2, h = Math.max(0.2, archH);
  const R = (a * a + h * h) / (2 * h);
  const cy = h - R;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const x = -a + (2 * a * i) / segs;
    const y = cy + Math.sqrt(Math.max(0, R * R - x * x));
    pts.push(new V3(x, y, 0));
  }
  return pts;
}

const MAIN_BRIDGE_A = new V3(0, 4.8, 46);
const MAIN_BRIDGE_B = new V3(0, PAL_Y, 17.3);
const EAST_BRIDGE_A = new V3(31.5, PAL_Y, 4);
const EAST_BRIDGE_B = new V3(48.0, 6.0, 4);

function bridgeDeckY(A, Bp, t) {
  return A.y + (Bp.y - A.y) * t + 0.65 * Math.sin(t * Math.PI);
}

function sweepArch(points, depthZ, thick) {
  const n = points.length;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x, ty = next.y - prev.y;
    const tl = Math.hypot(tx, ty) || 1;
    const nx = -ty / tl, ny = tx / tl;
    const hw = thick / 2, hz = depthZ / 2;
    pos.push(
      p.x + nx * hw, p.y + ny * hw, -hz,
      p.x + nx * hw, p.y + ny * hw, hz,
      p.x - nx * hw, p.y - ny * hw, hz,
      p.x - nx * hw, p.y - ny * hw, -hz,
    );
    const s = (i / (n - 1)) * 6;
    uv.push(s, 0, s, 0.3, s, 0.6, s, 1);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(a + k, a + k2, b + k, a + k2, b + k2, b + k);
    }
  }
  idx.push(0, 2, 1, 0, 3, 2);
  const e = (n - 1) * 4;
  idx.push(e, e + 1, e + 2, e, e + 2, e + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeWaterMaterial(isBasin = false) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPlayer: { value: new THREE.Vector2(999, 999) },
      uBasin: { value: isBasin ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vWorld;
      uniform float uTime;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * 0.7 + uTime * 2.2) * 0.04 + cos(wp.z * 1.1 + uTime * 1.8) * 0.03;
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      varying vec3 vWorld;
      uniform float uTime;
      uniform vec2 uPlayer;
      uniform float uBasin;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec3 deep = vec3(0.14, 0.38, 0.44);
        vec3 mid = vec3(0.26, 0.58, 0.60);
        float n = noise(vec2(vWorld.x * 0.35 - uTime * 1.4, vWorld.z * 0.8));
        vec3 base = mix(deep, mid, n * 0.7 + 0.3);
        float streak = smoothstep(0.84, 0.96, noise(vec2(vWorld.x * 0.25 - uTime * 2.0, vWorld.z * 2.2)));
        float edge = abs(vUv.y - 0.5) * 2.0;
        float foam = uBasin > 0.5 ? smoothstep(0.86, 0.98, sin(length(vWorld.xz) * 6.0 - uTime * 4.0)) * 0.32
                                 : (smoothstep(0.86, 0.99, edge) * 0.6 + streak * 0.55);
        base = mix(base, vec3(0.95, 0.98, 0.97), clamp(foam, 0.0, 0.85));
        float pd = length(vWorld.xz - uPlayer);
        if (pd < 5.5) {
          float r = sin(pd * 9.0 - uTime * 8.0) * exp(-pd * 0.55);
          base = mix(base, vec3(0.95, 0.98, 0.98), smoothstep(0.65, 0.95, r));
        }
        gl_FragColor = vec4(pow(max(base, vec3(0.0)), vec3(2.2)), 1.0);
      }
    `,
  });
}

export const ZONES = [
  {
    id: 'south_overlook', nameEn: 'Forest Overlook', nameZh: '南林观景台',
    tengwar: 'Taur edhel', subZh: '越过苍泉河峡谷仰望宫堡全景的最佳位置',
    loreEn: 'Pine-trees grew on the top of the valley, and the house of Elrond lay hidden among waterfalls and beech woods.',
    loreZh: '“松树长在峡谷顶上，埃尔隆德之家隐没在瀑布与山毛榉林之间。”', source: 'The Hobbit · A Short Rest',
    spawn: [0, 4.8, 52], camYaw: 0, camPitch: 0.08, camDist: 10.0,
    box: [-14, 14, 44, 59], priority: 3,
  },
  {
    id: 'bridge', nameEn: 'Bridge of the Bruinen', nameZh: '苍泉河大桥',
    tengwar: 'Bruinen', subZh: '石拱跨过轰鸣的苍泉河，连接南岸山径与宫堡前庭',
    loreEn: 'The river ran swiftly between steep rocky banks; Rivendell was a refuge against the Shadow.',
    loreZh: '苍泉河在陡峭岩岸间奔涌；瑞文戴尔是抵御黑暗的庇护所。', source: 'The Fellowship of the Ring',
    spawn: [0, bridgeDeckY(MAIN_BRIDGE_A, MAIN_BRIDGE_B, (MAIN_BRIDGE_A.z - 30) / (MAIN_BRIDGE_A.z - MAIN_BRIDGE_B.z)), 30], camYaw: 0, camPitch: 0.16, camDist: 9,
    box: [-3.8, 3.8, 14, 46], priority: 7,
  },
  {
    id: 'forecourt', nameEn: 'Fountain Forecourt', nameZh: '星纹喷泉前庭',
    tengwar: 'Imladris', subZh: '弧形柱廊与连续圆拱石基环抱的星纹喷泉前庭',
    loreEn: 'Merely to be there was a cure for weariness, fear, and sadness.',
    loreZh: '“仅仅身处此地，便能治愈疲倦、恐惧与悲伤。”', source: 'The Fellowship of the Ring · Many Meetings',
    spawn: [4, 8.0, 11], camYaw: 0.25, camPitch: 0.18, camDist: 8.5,
    box: [-18, 18, -1.8, 14], priority: 5,
  },
  {
    id: 'gazebo', nameEn: 'Lattice Dome Gazebo', nameZh: '蕾丝穹顶凉亭',
    tengwar: 'Tumnor', subZh: '高台阳台下方的岩台凉亭，镂空穹顶与长石阶相连',
    loreEn: 'Below Frodo’s balcony, a latticed pavilion rests on its own rock shelf above the deep valley.',
    loreZh: '“在弗罗多阳台下方，蕾丝穹顶凉亭立在临深谷的独立岩台上。”', source: 'Film level relationship · reconstruction shelf',
    spawn: [-24.2, 2.0, 10.9], camYaw: 2.4, camPitch: 0.18, camDist: 7.5,
    circle: [-25.5, 9.5, 5.2], priority: 9,
  },
  {
    id: 'hall', nameEn: 'The Last Homely House', nameZh: '最后安居之家 · 大厅',
    tengwar: 'Imladris', subZh: '细柱高拱、长桌烛台与伊熙尔杜战索伦壁画',
    loreEn: 'The house of Elrond was a refuge for the weary and the oppressed, and a treasury of good counsel and wise lore.',
    loreZh: '“埃尔隆德之家是疲倦者与受压迫者的庇护所，是良言与智慧的宝库。”', source: 'The Silmarillion / LotR Appendix',
    spawn: [9, 8.0, -6], camYaw: 0.1, camPitch: 0.14, camDist: 8,
    box: [-4, 20, -22, -2], priority: 10,
  },
  {
    id: 'fire', nameEn: 'Hall of Fire', nameZh: '火焰大厅',
    tengwar: 'Orod naur', subZh: '炉火长明，甘道夫与比尔博在炉边讲故事',
    loreEn: 'I sit beside the fire and think of all that I have seen of meadow-flowers and butterflies in summers that have been.',
    loreZh: '“我坐在炉火旁回想，回想曾见过的草甸鲜花与蝴蝶，以及那些逝去的夏日。”', source: 'The Fellowship of the Ring · Many Meetings',
    spawn: [-13, 8.0, -8], camYaw: 1.35, camPitch: 0.14, camDist: 7.5,
    box: [-22, -4, -20, -2], priority: 11,
  },
  {
    id: 'council', nameEn: 'Council Ring of Elrond', nameZh: '埃尔隆德议事环坛',
    tengwar: 'Conuion Elrond', subZh: '雕花屏风、石像与古树根围合的白石座环与魔戒小台',
    loreEn: 'You have been summoned here to answer the threat of Mordor. The Ring must be destroyed.',
    loreZh: '“召集诸位来此，是为了回应魔多的威胁。这枚魔戒必须被销毁。”', source: 'The Fellowship of the Ring · Council of Elrond',
    spawn: [4, 8.0, -29.8], camYaw: 0.1, camPitch: 0.2, camDist: 10,
    circle: [4, -37, 7.4], priority: 8,
  },
  {
    id: 'tower_ground', nameEn: 'Tower · Lower Hall', nameZh: '高塔 · 一层休憩厅',
    tengwar: 'Minas Imladris', subZh: '石砌高塔底层的书墙、贵妃榻与烛台',
    loreEn: 'Contrast of masonry, dark-brown rafters and bookshelves with gold flourishes fills Elrond’s tower rooms.',
    loreZh: '石砌墙体、深棕椽条与镶金书架构成高塔温暖的底层空间。', source: 'Inspired by LEGO 10316 Section 1',
    spawn: [-25, 8.0, -31], camYaw: 2.8, camPitch: 0.16, camDist: 6.5,
    box: [-30, -20, -38, -28], yMax: 11, priority: 13,
  },
  {
    id: 'frodo_room', nameEn: "Frodo's Bedroom", nameZh: '弗罗多的卧室',
    tengwar: 'Frodo', subZh: '白色床褥与床头石雕像，墙上挂着带框壁画',
    loreEn: 'You are in the house of Elrond. And it is ten o’clock in the morning, on October the twenty-fourth, if you want to know.',
    loreZh: '“你现在是在埃尔隆德之家。如果你想问的话，现在是十月二十四日上午十点。”', source: 'Gandalf · The Fellowship of the Ring',
    spawn: [-26, TOWER_LEVELS.bedroomY, -32], camYaw: -1.2, camPitch: 0.16, camDist: 5.8,
    box: [-30, -20, -38, -28], yMin: 11, yMax: 16.8, priority: 13,
  },
  {
    id: 'study', nameEn: "Elrond's Study", nameZh: '埃尔隆德书房',
    tengwar: 'Elrond', subZh: '主楼图书与书写区，卷轴、地图、书桌与烛台',
    loreEn: 'Elrond was a master of lore; here were kept the memories of Númenor and the elder days.',
    loreZh: '埃尔隆德精通古史学识，这里珍藏着努门诺尔与远古时代的记忆。', source: 'LEGO 10316 · Elrond’s Study',
    spawn: [0, 8.0, -13.5], camYaw: -0.6, camPitch: 0.16, camDist: 6,
    box: [-3, 2, -20, -12], yMax: 10.5, priority: 15,
  },
  {
    id: 'frodo_balcony', nameEn: 'The High Balcony', nameZh: '凯尔特纹高台阳台',
    tengwar: 'Talan', subZh: '西侧高台阳台的交织栏杆外，正对下方蕾丝穹顶与深谷飞瀑',
    loreEn: 'From the interlaced balcony Frodo gazed across latticed domes, bridges and falling water.',
    loreZh: '站在交织花纹的阳台上，弗罗多望见镂空穹顶、廊桥与飞瀑。', source: 'Movie balcony relationship · west bedroom terrace reconstruction',
    spawn: [-36.0, TOWER_LEVELS.bedroomY, -25.0], camYaw: -2.846, camPitch: 0.24, camDist: 7.0,
    box: [-37.7, -29.7, -33.2, -24.2], yMin: 11.5, yMax: 15.5, priority: 14,
  },
  {
    id: 'tower_terrace', nameEn: 'Tower High Terrace', nameZh: '高塔顶层外台',
    tengwar: 'Orod', subZh: '高塔北门外的高处平台，背后是直落的高崖瀑布',
    loreEn: 'High above the roofs, the wind carries the cool spray of the falls.',
    loreZh: '高过屋顶之上，山风带来瀑布的清冷水汽。', source: 'Rivendell cliffs',
    spawn: [-21, TOWER_LEVELS.terraceY, -40], camYaw: -2.4, camPitch: 0.18, camDist: 6.5,
    box: [-26, -14, -43, -39.2], yMin: 16, priority: 14,
  },
  {
    id: 'viaduct', nameEn: 'Arched Sky Gallery', nameZh: '双层长拱廊桥',
    tengwar: 'Rath telpe', subZh: '架在峡谷与树冠之上的双层拱廊，镂空花纹栏杆外皆是风景',
    loreEn: 'Long open galleries on slender columns stride across the ravine above falling water.',
    loreZh: '修长的柱廊大桥跨过支谷与树冠，瀑布在脚下流淌。', source: 'Rivendell film still · Arcaded viaduct',
    spawn: [32, 8.0, -12], camYaw: -Math.PI / 2, camPitch: 0.14, camDist: 8,
    box: [20.5, 50.5, -15.2, -8.8], priority: 8,
  },
  {
    id: 'east_bridge', nameEn: 'Fellowship Bridge', nameZh: '精灵石桥',
    tengwar: 'Iant', subZh: '横跨东侧支谷的石拱桥，通往锻造坊与桥畔凉亭',
    loreEn: 'Across this bridge Aragorn and Arwen walked, and the fellowship set out toward the mountains.',
    loreZh: '阿拉贡与阿尔玟曾漫步在这座桥上，护戒队也从这里走向群山。', source: 'Film bridge scene · LEGO 10316 bridge',
    spawn: [40, bridgeDeckY(EAST_BRIDGE_A, EAST_BRIDGE_B, (40 - EAST_BRIDGE_A.x) / (EAST_BRIDGE_B.x - EAST_BRIDGE_A.x)), 4], camYaw: -Math.PI / 2, camPitch: 0.16, camDist: 8,
    box: [31, 48.5, 1, 7], priority: 9,
  },
  {
    id: 'forge', nameEn: 'Elven Forge & Armoury', nameZh: '精灵锻造坊与军械库',
    tengwar: 'Mabar', subZh: '锻炉、铁砧、风箱与满架剑矛盾牌，铁匠正在锤炼兵刃',
    loreEn: 'In the elven smithy and armoury, blades are forged and tempered; the shards of Narsil were kept in Rivendell.',
    loreZh: '在精灵锻造坊与军械库里锤炼剑刃；纳熙尔圣剑的碎片也曾珍藏于此。', source: 'LEGO 10316 Section 3 · Forge & Armoury',
    spawn: [61, 2.2, 2], camYaw: -2.6, camPitch: 0.18, camDist: 7.5,
    box: [52, 68, -8, 6], priority: 10,
  },
  {
    id: 'bridge_gazebo', nameEn: "Arwen's Bridge Gazebo", nameZh: '阿尔玟桥畔凉亭',
    tengwar: 'Arwen', subZh: '石桥畔的尖顶凉亭，阿尔玟在此眺望流水',
    loreEn: 'The pavilion beside the bridge where Arwen and Aragorn spoke of the Evenstar.',
    loreZh: '桥畔凉亭里，阿尔玟与阿拉贡曾谈起暮星与命运的抉择。', source: 'The Two Towers / LEGO 10316 Gazebo',
    spawn: [53, 6.0, 11], camYaw: -0.5, camPitch: 0.16, camDist: 7,
    circle: [54, 14, 6.5], priority: 10,
  },
  {
    id: 'pine_approach', nameEn: 'Pine-rim Approach', nameZh: '松林高坡入谷径',
    tengwar: 'Taur onod', subZh: '沿白石曲折小径，从高处的松林走向隐秘山谷',
    loreEn: 'Pine-trees grew on the top of the valley, and a steep zig-zag path led down into the hidden vale.',
    loreZh: '谷顶生长着松树，陡峭的曲折小径通向隐秘谷地。', source: 'The Hobbit · A Short Rest',
    spawn: [LANDMARKS.pineApproach[0], terrainHeight(...LANDMARKS.pineApproach) + 0.18, LANDMARKS.pineApproach[1]],
    camYaw: -0.75, camPitch: 0.2, camDist: 11, circle: [...LANDMARKS.pineApproach, 18], priority: 6,
  },
  {
    id: 'west_ford', nameEn: 'Ford of the Loudwater', nameZh: '苍泉河浅滩',
    tengwar: 'Athrad', subZh: '苍泉河浅石渡口，仰望远处隐秘的精灵之家',
    loreEn: 'The Loudwater ran between steep banks, and a shallow ford crossed the river near Rivendell.',
    loreZh: '苍泉河在陡峭两岸间奔流，近幽谷处有一处可涉水而过的浅滩。', source: 'The Fellowship of the Ring · Flight to the Ford',
    spawn: [LANDMARKS.westFord[0], FORD_Y, LANDMARKS.westFord[1]],
    camYaw: 1.0, camPitch: 0.18, camDist: 12, circle: [...LANDMARKS.westFord, 26], priority: 6,
  },
  {
    id: 'north_falls', nameEn: 'High Falls Headwall', nameZh: '高崖飞瀑源台',
    tengwar: 'Orod naur', subZh: '瀑布源头的山岩高台，远眺整片隐秘谷地',
    loreEn: 'A high rocky ledge looks across the hidden valley and its falling waters.',
    loreZh: '高处岩台俯瞰幽谷与飞瀑，是观察整片山谷的天然露台。', source: 'Film-inspired northern headwall',
    spawn: [LANDMARKS.northFalls[0], terrainHeight(...LANDMARKS.northFalls) + 0.18, LANDMARKS.northFalls[1]],
    camYaw: Math.PI, camPitch: 0.3, camDist: 16, circle: [...LANDMARKS.northFalls, 18], priority: 6,
  },
  {
    id: 'lower_valley', nameEn: 'Lower Valley Riverwalk', nameZh: '下游河谷步道',
    tengwar: 'Nandor', subZh: '沿下游河谷的林地步道，回望山崖间的瑞文戴尔',
    loreEn: 'A quiet riverwalk through the wooded lower valley, beneath the terraces of the Last Homely House.',
    loreZh: '沿下游河谷的林地步道漫步，仰望最后安居之家的层层露台。', source: 'Expanded landscape · Tolkien geography',
    spawn: [LANDMARKS.lowerValley[0], terrainHeight(...LANDMARKS.lowerValley) + 0.18, LANDMARKS.lowerValley[1]],
    camYaw: -1.8, camPitch: 0.16, camDist: 12, circle: [...LANDMARKS.lowerValley, 20], priority: 6,
  },
];

const BOOK_ZONE_META = {
  high_garden: {
    nameZh: '高花园', tengwar: 'Talan Loth', subZh: '沿通道经多段石阶抵达的临崖高花园，俯瞰苍泉河陡峭河岸',
    loreEn: 'Sam led him along passages and many steps into a high garden above the steep bank of the river.',
    loreZh: '山姆领他穿过走廊、沿着多级台阶来到高于陡峭河岸的高花园。', source: 'Book derivation · FotR Many Meetings; layout and steps reconstructed',
    loreIsParaphrase: true, reconNote: 'Three ascending stair flights from the y=8 passage terrace (text describes descending steps).',
    camYaw: -1.25, camPitch: 0.2, camDist: 9.5, priority: 12,
  },
  east_porch: {
    nameZh: '东向游廊', tengwar: 'Lond Rhunen', subZh: '朝东敞开的石拱游廊，越过深谷仰望东面高山',
    loreEn: 'He found his friends sitting in a porch on the side of the house looking east.',
    loreZh: '他发现朋友们正坐在屋侧一座朝东敞开的游廊里。', source: 'Book derivation · FotR Many Meetings (“looking east”); porch geometry reconstructed',
    reconNote: 'Porch bay geometry and eave heights reconstructed on the high garden east edge.',
    camYaw: -Math.PI / 2, camPitch: 0.1, camDist: 5.2, priority: 15,
  },
  bilbo_room: {
    nameZh: '比尔博的花园小室', tengwar: 'Bilbo', subZh: '朝南向花园开门的小室，深窗台、书稿与炉火温暖',
    loreEn: 'It opened on to the gardens and looked south across the ravine of the Bruinen.',
    loreZh: '小室通向花园，向南眺望苍泉河峡谷。', source: 'Book derivation · FotR Many Meetings & The Ring Goes South; room layout/hearth placement reconstructed',
    reconNote: 'Small room plan, hearth location and sill dimensions reconstructed from chapter cues.',
    camYaw: Math.PI, camPitch: 0.2, camDist: 2.7, priority: 17,
  },
};

for (const s of BOOK_SPACES) {
  const m = BOOK_ZONE_META[s.id];
  ZONES.push({
    id: s.id, nameEn: s.nameEn, nameZh: m.nameZh, tengwar: m.tengwar, subZh: m.subZh,
    loreEn: m.loreEn, loreZh: m.loreZh, source: m.source,
    loreIsParaphrase: !!m.loreIsParaphrase, reconNote: m.reconNote || '',
    spawn: [...s.spawn], camYaw: m.camYaw, camPitch: m.camPitch, camDist: m.camDist,
    box: Array.from(s.bounds), yMin: s.floorY - 1.0, yMax: s.floorY + 2.1, priority: m.priority,
  });
}

const ZONE_EVIDENCE_TYPE = {
  south_overlook: 'film', bridge: 'film', forecourt: 'film', gazebo: 'film', hall: 'book', fire: 'book',
  council: 'film', tower_ground: 'reconstruction', frodo_room: 'reconstruction', study: 'reconstruction',
  frodo_balcony: 'film', tower_terrace: 'reconstruction', viaduct: 'film', east_bridge: 'film', forge: 'reconstruction',
  bridge_gazebo: 'film', pine_approach: 'book', west_ford: 'book', north_falls: 'film', lower_valley: 'reconstruction',
  high_garden: 'book', east_porch: 'book', bilbo_room: 'book',
};
const EVIDENCE_LABELS = { film: 'Film observation', book: 'Book derivation', reconstruction: 'Reconstruction choice' };
const ZONE_RECON_NOTES = {
  south_overlook: 'Terrace and rail layout placed for the film overlook angle.',
  bridge: 'Bridge height and parapet design reconstruction; text bridge is narrower.',
  forecourt: 'Courtyard paving and fountain extents reconstructed.',
  gazebo: 'Pavilion placed on a reconstructed shelf below balcony height.',
  hall: 'Book dining furniture placed inside existing Great Hall shell; positions reconstructed.',
  fire: 'Existing hearth hall layout; carven pillar and seating positions reconstructed.',
  council: 'Ring geometry and seat placement approximate the film composition.',
  tower_ground: 'Room plan and furniture arrangement are reconstruction choices.',
  frodo_room: 'Bedroom layout combines film/set cues; furniture positions reconstructed.',
  study: 'Study location inside hall and furnishing plan reconstructed.',
  frodo_balcony: 'Balcony placed on west bedroom terrace level to frame lower pavilion.',
  tower_terrace: 'High lantern terrace layout reconstructed from tower architecture.',
  viaduct: 'Span length, bay rhythm and deck height reconstructed from film silhouette.',
  east_bridge: 'Bridge span and approach geometry reconstructed from film crossing.',
  forge: 'Exterior forge position and working-court layout are reconstruction choices.',
  bridge_gazebo: 'Gazebo position and lattice plan reconstructed near the film bridge.',
  pine_approach: 'Switchback alignment and marker placement follow terrain reconstruction.',
  west_ford: 'Ford shelf and stone positions reconstructed around sloping river level.',
  north_falls: 'Headwall viewpoint placement reconstructed for source cascades.',
  lower_valley: 'Riverwalk path placement is an expanded-landscape reconstruction.',
};
for (const z of ZONES) {
  z.evidenceType = ZONE_EVIDENCE_TYPE[z.id] || 'reconstruction';
  z.evidenceLabel = EVIDENCE_LABELS[z.evidenceType];
  z.reconNote = z.reconNote || ZONE_RECON_NOTES[z.id] || 'Placement details reconstructed.';
}

export function buildWorld(scene, M, physics, T = null) {
  let B = new StaticBatcher(scene);
  const footprints = [];
  const waterUniforms = [];
  const fireMeshes = [];
  const forgeFlames = [];
  let fireLight = null, forgeLight = null;
  const extraFireLights = [];
  const details = {
    roofStyle: 'diamond-slate',
    supportArcades: [],
    rearHallLevels: [],
    // Reserved public slot populated by Task 5's buildBookInteriors; no book rooms are fabricated here.
    bookRooms: [],
    bridgePiers: [],
  };

  const addFootRect = (x, z, w, d, rotY = 0) => footprints.push({ kind: 'rect', x, z, hw: w / 2, hd: d / 2, c: Math.cos(rotY), s: Math.sin(rotY) });
  const addFootCircle = (x, z, r) => footprints.push({ kind: 'circle', x, z, r });
  const clearOfBuildings = (x, z, margin = 2) => {
    for (const f of footprints) {
      if (f.kind === 'circle') {
        if (Math.hypot(x - f.x, z - f.z) < f.r + margin) return false;
      } else {
        const dx = x - f.x, dz = z - f.z;
        const lx = dx * f.c - dz * f.s, lz = dx * f.s + dz * f.c;
        if (Math.abs(lx) < f.hw + margin && Math.abs(lz) < f.hd + margin) return false;
      }
    }
    if (Math.abs(z - riverCenterZ(x)) < riverHalfWidth(x) + 3.5) return false;
    return true;
  };

  const box = (w, h, d, mat, x, y, z, ry = 0, rx = 0, rz = 0, tile = 3) =>
    B.put(boxGeo(w, h, d, tile), mat, compose(x, y, z, ry, rx, rz));
  const boxBottom = (w, h, d, mat, x, yBottom, z, ry = 0, tile = 3) =>
    box(w, h, d, mat, x, yBottom + h / 2, z, ry, 0, 0, tile);
  const cyl = (rt, rb, h, mat, x, yBottom, z, seg = 16, tile = 3, sx = 1, sz = 1) =>
    B.put(cylGeo(rt, rb, h, seg, tile), mat, compose(x, yBottom + h / 2, z, 0, 0, 0, sx, 1, sz));
  const solidBox = (w, h, d, mat, x, yBottom, z, ry = 0, tile = 3, collide = true) => {
    boxBottom(w, h, d, mat, x, yBottom, z, ry, tile);
    if (collide) physics.addBox(x, yBottom, z, w, h, d, ry);
  };

  function buildBatchedGroup(name, fn) {
    const group = new THREE.Group();
    group.name = name;
    scene.add(group);
    const gb = new StaticBatcher(group);
    const prev = B;
    B = gb;
    try { fn(group); } finally { B = prev; gb.build(); }
    return group;
  }

  function orientedQuad(a, b, c, d, hint, mat, tile = 3) {
    const u = b.clone().sub(a), v = c.clone().sub(a);
    const n = u.cross(v);
    const order = n.dot(hint) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    const g = new THREE.BufferGeometry();
    const pos = [], uv = [];
    for (const p of order) pos.push(p.x, p.y, p.z);
    uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    B.put(g, mat, new THREE.Matrix4());
  }

  function slabBetween(x0, y0, z0, x1, y1, z1, width, thick, mat, tile = 3) {
    const a = new V3(x0, y0, z0), b = new V3(x1, y1, z1);
    const f = b.clone().sub(a);
    const len = f.length();
    if (len < 0.01) return;
    f.normalize();
    const right = new V3(0, 1, 0).cross(f).normalize();
    const up = f.clone().cross(right).normalize();
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const m = new THREE.Matrix4().makeBasis(right, up, f);
    m.setPosition(mid.x - up.x * thick / 2, mid.y - up.y * thick / 2, mid.z - up.z * thick / 2);
    B.put(boxGeo(width, thick, len, tile), mat, m);
  }

  function slopedRail(x0, z0, y0, x1, z1, y1, collide = true) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const ry = Math.atan2(x1 - x0, z1 - z0);
    slabBetween(x0, y0 + 1.06, z0, x1, y1 + 1.06, z1, 0.2, 0.13, M.paleStone, 2);
    slabBetween(x0, y0 + 0.12, z0, x1, y1 + 0.12, z1, 0.18, 0.14, M.trim, 2);
    const posts = Math.max(2, Math.round(L / 2.0));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      box(0.14, 1.08, 0.14, M.paleStone, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + 0.54, z0 + (z1 - z0) * t, ry);
    }
    if (collide) {
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs, t1 = (i + 1) / segs;
        const ya = y0 + (y1 - y0) * t0, yb = y0 + (y1 - y0) * t1;
        const sx = x0 + (x1 - x0) * (t0 + t1) * 0.5, sz = z0 + (z1 - z0) * (t0 + t1) * 0.5;
        const minY = Math.min(ya, yb), maxY = Math.max(ya, yb) + 1.12;
        physics.addBox(sx, minY - 0.05, sz, 0.24, maxY - minY + 0.05, L / segs + 0.04, ry);
      }
    }
  }

  function stairs(x0, z0, y0, x1, z1, y1, width, withRails = true, supportGround = false) {
    const dx = x1 - x0, dz = z1 - z0;
    const L = Math.hypot(dx, dz), H = y1 - y0;
    const rotY = Math.atan2(dx, dz);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const N = Math.max(2, Math.round(Math.abs(H) / 0.17));
    for (let i = 0; i < N; i++) {
      const lz = -L / 2 + ((i + 0.5) / N) * L;
      const sy = y0 + ((i + 1) / N) * H;
      const [wx, wz] = localToWorld(cx, cz, rotY, 0, lz);
      box(width, 0.26, L / N + 0.06, M.paleStone, wx, sy - 0.13, wz, rotY, 0, 0, 2.5);
    }
    slabBetween(x0, y0 - 0.15, z0, x1, y1 - 0.15, z1, width - 0.15, 0.5, M.stone, 4);
    physics.addRamp(cx, cz, width, L, y0, y1, rotY);
    addFootRect(cx, cz, width + 1.4, L + 1.4, rotY);

    if (supportGround) {
      const piers = Math.max(2, Math.ceil(L / 2.8));
      for (let i = 0; i < piers; i++) {
        const t0 = i / piers, t1 = (i + 1) / piers, tm = (t0 + t1) / 2;
        const px = x0 + dx * tm, pz = z0 + dz * tm;
        const segMinY = Math.min(y0 + H * t0, y0 + H * t1);
        const pierTop = segMinY - 0.72;
        const gh = terrainHeight(px, pz) - 0.8;
        if (pierTop - gh > 0.4) {
          const ph = pierTop - gh;
          boxBottom(width - 0.4, ph, L / piers, M.stone, px, gh, pz, rotY, 4);
          physics.addBox(px, gh, pz, width - 0.4, ph, L / piers, rotY);
        }
      }
    }

    if (withRails) {
      const ux = Math.cos(rotY), uz = -Math.sin(rotY);
      const inset = Math.min(1.2, L * 0.16);
      const tA = inset / L, tB = (L - inset) / L;
      const ax = x0 + dx * tA, az = z0 + dz * tA, ay = y0 + H * tA;
      const bx = x0 + dx * tB, bz = z0 + dz * tB, by = y0 + H * tB;
      for (const side of [-1, 1]) {
        const ox = ux * side * (width / 2 + 0.05), oz = uz * side * (width / 2 + 0.05);
        slopedRail(ax + ox, az + oz, ay, bx + ox, bz + oz, by, true);
      }
    }
  }

  function elvenColumn(x, yBase, z, height, r = 0.34, collide = true) {
    boxBottom(r * 3.4, 0.15, r * 3.4, M.plainStone, x, yBase, z, 0, 1.5);
    cyl(r * 1.45, r * 1.7, 0.2, M.paleStone, x, yBase + 0.15, z, 14, 1.5);
    const shaftH = height - 1.55;
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push(new THREE.Vector2(r * (1.0 - 0.25 * Math.pow(t, 1.15) + 0.05 * Math.sin(t * Math.PI)), yBase + 0.35 + t * shaftH));
    }
    const lg = new THREE.LatheGeometry(pts, 16);
    const luv = lg.attributes.uv;
    for (let i = 0; i < luv.count; i++) luv.setXY(i, luv.getX(i) * (2 * Math.PI * r) / 2.2, luv.getY(i) * shaftH / 4);
    B.put(lg, M.paleStone, compose(x, 0, z));
    const capY = yBase + height - 0.95;
    B.put(new THREE.TorusGeometry(r * 0.8, r * 0.1, 6, 16), M.trim, compose(x, capY, z, 0, Math.PI / 2));
    const bell = new THREE.LatheGeometry([
      new THREE.Vector2(r * 0.76, capY),
      new THREE.Vector2(r * 1.05, capY + 0.38),
      new THREE.Vector2(r * 1.8, capY + 0.82),
    ], 12);
    B.put(bell, M.trim, compose(x, 0, z));
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4;
      B.put(new THREE.ConeGeometry(r * 0.46, 0.92, 4), M.paleStone,
        compose(x + Math.cos(a) * r * 1.05, capY + 0.45, z + Math.sin(a) * r * 1.05, -a + Math.PI / 4, 0, 0, 0.35, 1, 1.3));
    }
    boxBottom(r * 3.6, 0.16, r * 3.6, M.paleStone, x, yBase + height - 0.16, z, 0, 1.5);
    if (collide) physics.addCylinder(x, z, r * 1.28, yBase, yBase + height);
  }

  function archBetween(x0, z0, x1, z1, ySpring, archH, depth = 0.5, thick = 0.34, mat = M.paleStone) {
    const dx = x1 - x0, dz = z1 - z0;
    const L = Math.hypot(dx, dz);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ry = Math.atan2(-dz, dx);
    B.put(sweepArch(archCurve(L - thick * 0.4, archH, 14), depth, thick), mat, compose(cx, ySpring, cz, ry));
    B.put(sweepArch(archCurve(L + thick * 0.9, archH + thick * 0.95, 14), depth * 0.75, thick * 0.32), M.trim, compose(cx, ySpring, cz, ry));
  }

  // Slender baluster railing
  function railing(x0, z0, x1, z1, yBase, height = 1.1, collide = true) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 0.25) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ry = Math.atan2(-dz, dx);
    box(L, 0.1, 0.26, M.paleStone, cx, yBase + height - 0.05, cz, ry, 0, 0, 2);
    box(L, 0.12, 0.3, M.stone, cx, yBase + 0.06, cz, ry, 0, 0, 2);
    const n = Math.max(1, Math.floor(L / 0.75));
    const c = Math.cos(ry), s = -Math.sin(ry);
    for (let i = 0; i < n; i++) {
      const tm = -L / 2 + ((i + 0.5) / n) * L;
      cyl(0.05, 0.07, height - 0.2, M.paleStone, cx + tm * c, yBase + 0.12, cz + tm * s, 8, 1.5);
    }
    if (collide) physics.addBox(cx, yBase, cz, L, height, 0.28, ry);
  }

  // Celtic interlace / Gothic filigree railing (thin lattice bars -> intricate pencil lacework)
  function celticRailing(x0, z0, x1, z1, yBase, height = 1.16, collide = true) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 0.2) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ry = Math.atan2(-dz, dx);
    // Top & bottom rails
    box(L, 0.11, 0.24, M.paleStone, cx, yBase + height - 0.055, cz, ry, 0, 0, 2);
    box(L, 0.13, 0.28, M.trim, cx, yBase + 0.065, cz, ry, 0, 0, 2);
    const ux = dx / L, uz = dz / L;
    // Interlaced diagonal ribbons crossing in diamond knots + small arches
    const bays = Math.max(1, Math.round(L / 1.1));
    const bayW = L / bays;
    for (let i = 0; i < bays; i++) {
      const t0 = -L / 2 + i * bayW, t1 = t0 + bayW, tm = (t0 + t1) / 2;
      // Crossed curved lattice ribs forming interwoven loops
      const a1 = new V3(cx + ux * (t0 + 0.06), yBase + 0.14, cz + uz * (t0 + 0.06));
      const a2 = new V3(cx + ux * tm, yBase + height * 0.72, cz + uz * tm);
      const a3 = new V3(cx + ux * (t1 - 0.06), yBase + 0.14, cz + uz * (t1 - 0.06));
      const b1 = new V3(cx + ux * (t0 + 0.06), yBase + height * 0.62, cz + uz * (t0 + 0.06));
      const b2 = new V3(cx + ux * tm, yBase + 0.22, cz + uz * tm);
      const b3 = new V3(cx + ux * (t1 - 0.06), yBase + height * 0.62, cz + uz * (t1 - 0.06));
      slabBetween(a1.x, a1.y, a1.z, a2.x, a2.y, a2.z, 0.075, 0.065, M.paleStone, 1);
      slabBetween(a2.x, a2.y, a2.z, a3.x, a3.y, a3.z, 0.075, 0.065, M.paleStone, 1);
      slabBetween(b1.x, b1.y, b1.z, b2.x, b2.y, b2.z, 0.075, 0.065, M.paleStone, 1);
      slabBetween(b2.x, b2.y, b2.z, b3.x, b3.y, b3.z, 0.075, 0.065, M.paleStone, 1);
      // Small pointed tracery arch above lattice
      const pts = archCurve(bayW * 0.84, height * 0.3, 8);
      B.put(sweepArch(pts, 0.09, 0.065), M.trim, compose(cx + ux * t0, yBase + height * 0.62, cz + uz * t0, ry));
      // Trefoil finial bud on rail
      B.put(new THREE.SphereGeometry(0.065, 6, 5), M.gold, compose(cx + ux * tm, yBase + height + 0.05, cz + uz * tm));
    }
    if (collide) physics.addBox(cx, yBase, cz, L, height, 0.26, ry);
  }

  function terrace(cx, yTop, cz, w, d, thick = 0.7, mat = M.paving) {
    addFootRect(cx, cz, w, d);
    box(w, thick, d, mat, cx, yTop - thick / 2, cz, 0, 0, 0, 4);
    let minGround = yTop;
    for (let ix = -2; ix <= 2; ix++) {
      for (let iz = -2; iz <= 2; iz++) {
        const gh = physics.heightAt(cx + ix * w * 0.24, cz + iz * d * 0.24);
        if (gh < minGround) minGround = gh;
      }
    }
    const fh = yTop - thick - minGround + 0.5;
    if (fh > 0.3 && fh <= 5.0) {
      const fBottom = yTop - thick - fh;
      boxBottom(w - 0.5, fh, d - 0.5, M.stone, cx, fBottom, cz, 0, 4);
      physics.addBox(cx, fBottom, cz, w - 0.4, Math.max(0.15, fh - 0.45), d - 0.4);
    } else if (fh > 5.0) {
      // Tall drops stand on open masonry piers reaching sampled rock, never a monolithic retaining slab.
      const pierW = Math.min(1.8, Math.max(1.1, Math.min(w, d) * 0.16));
      for (const ox of [-0.42, 0, 0.42]) {
        for (const oz of [-0.42, 0, 0.42]) {
          const px = cx + ox * w, pz = cz + oz * d;
          const rock = physics.heightAt(px, pz);
          const bY = rock - 0.75, tY = yTop - thick + 0.04;
          if (tY - bY > 0.8 && waterSurfaceAt(px, pz) === null) {
            boxBottom(pierW, tY - bY, pierW, M.stone, px, bY, pz, 0, 3);
            physics.addBox(px, bY, pz, pierW, tY - bY - 0.08, pierW);
          }
        }
      }
      for (const oz of [-0.32, 0, 0.32]) {
        box(w - 0.4, 0.48, 0.65, M.stone, cx, yTop - thick - 0.24, cz + oz * d, 0, 0, 0, 3);
      }
    }
    box(w + 0.3, 0.16, d + 0.3, M.paleStone, cx, yTop - thick + 0.08, cz, 0, 0, 0, 2);
    physics.addPlatformRect(cx, yTop, cz, w, d);
  }

  // Steep Art Nouveau roof with concave curve, swept horn eaves, optional dormers & gable spirelet
  function elvenRoof(cx, yEave, cz, w, d, rise, overhang = 1.6, rotY = 0, opts = {}) {
    const mat = opts.copper ? M.roofCopper : M.roof;
    const hw = w / 2 + overhang, hd = d / 2 + overhang;
    const segU = 12, segV = Math.max(8, Math.min(24, Math.round(d / 1.6)));
    const profileY = (u, corner) => yEave + rise * Math.pow(1 - u, 1.55) + 0.38 * Math.pow(u, 6) + corner * 0.6 * u * u;

    for (const side of [1, -1]) {
      const pos = [], uv = [], idx = [];
      for (let j = 0; j <= segV; j++) {
        const v = j / segV, zl = (v - 0.5) * 2 * hd;
        const corner = Math.pow(Math.abs(v - 0.5) * 2, 4);
        for (let i = 0; i <= segU; i++) {
          const u = i / segU;
          pos.push(side * hw * Math.pow(u, 0.96), profileY(u, corner), zl);
          uv.push(zl / 3.0, (u * hw) / 3.0);
        }
      }
      for (let j = 0; j < segV; j++) {
        for (let i = 0; i < segU; i++) {
          const a = j * (segU + 1) + i, b = a + segU + 1;
          if (side > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
          else idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      B.put(g, mat, compose(cx, 0, cz, rotY));

      // Rafters beneath surface
      const nr = Math.max(4, Math.floor((2 * hd) / 1.8));
      for (let k = 0; k <= nr; k++) {
        const zl = -hd + (k / nr) * 2 * hd;
        const corner = Math.pow(Math.abs((k / nr) - 0.5) * 2, 4);
        for (let ri = 1; ri < segU; ri++) {
          const u0 = (ri - 1) / segU, u1 = ri / segU;
          const [ax0, az0] = localToWorld(cx, cz, rotY, side * hw * Math.pow(u0, 0.96), zl);
          const [ax1, az1] = localToWorld(cx, cz, rotY, side * hw * Math.pow(u1, 0.96), zl);
          slabBetween(ax0, profileY(u0, corner) - 0.18, az0, ax1, profileY(u1, corner) - 0.18, az1, 0.10, 0.12, M.darkWood, 2);
        }
      }
      // Bargeboards along gables + upswept horn finials at gable peaks
      for (const endSign of [-1, 1]) {
        const zl = endSign * hd;
        for (let i = 0; i < segU; i++) {
          const u0 = i / segU, u1 = (i + 1) / segU;
          const [ax, az] = localToWorld(cx, cz, rotY, side * hw * Math.pow(u0, 0.96), zl);
          const [bx, bz] = localToWorld(cx, cz, rotY, side * hw * Math.pow(u1, 0.96), zl);
          slabBetween(ax, profileY(u0, 1), az, bx, profileY(u1, 1), bz, 0.26, 0.3, M.paleStone, 2, 0);
        }
        // Bargeboard adjustment: slabBetween top passes through line -> lower slightly with explicit y
      }
    }
    // Gable infill triangles (wood/stone gable walls under roof ends) — omit if open colonnade
    box(0.4, 0.36, 2 * hd + 0.5, M.darkTrim, cx, yEave + rise + 0.08, cz, rotY);
    const ridgeCount = Math.max(4, Math.floor(d / 1.2));
    for (let i = 1; i < ridgeCount; i++) {
      const [rx, rz] = localToWorld(cx, cz, rotY, 0, -hd + i / ridgeCount * 2 * hd);
      B.put(new THREE.TorusGeometry(0.26, 0.052, 8, 20, Math.PI * 1.65), M.roofCopper, compose(rx, yEave + rise + 0.18, rz, rotY + Math.PI / 2));
    }
    for (const s of [-1, 1]) {
      const [fx, fz] = localToWorld(cx, cz, rotY, 0, s * (hd + 0.15));
      B.put(new THREE.TorusGeometry(0.62, 0.1, 6, 12, Math.PI * 0.85), M.gold, compose(fx, yEave + rise + 0.45, fz, rotY + (s > 0 ? 0 : Math.PI), 0, 0.2));
    }

    // Gable tympanum (triangular infill with circular tracery window) when requested
    if (opts.gableWall !== false) {
      for (const s of [-1, 1]) {
        const [gzX, gzZ] = localToWorld(cx, cz, rotY, 0, s * (d / 2));
        const shape = new THREE.Shape();
        shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, rise * 0.94); shape.closePath();
        const g = new THREE.ShapeGeometry(shape);
        g.computeVertexNormals();
        B.put(g, M.stone, compose(gzX, yEave, gzZ, rotY + (s > 0 ? 0 : Math.PI)));
        // Circular rose/tracery ring in gable
        const [rx, rz] = localToWorld(cx, cz, rotY, 0, s * (d / 2 + 0.08));
        B.put(new THREE.TorusGeometry(0.95, 0.1, 6, 18), M.paleStone, compose(rx, yEave + rise * 0.48, rz, rotY));
      }
    }

    // Refined pointed dormer gables seated into the front slope with lancet windows and trim hoods.
    const dormers = opts.dormers || 0;
    for (let k = 0; k < dormers; k++) {
      const zl = ((k + 1) / (dormers + 1) - 0.5) * d * 0.78;
      const uD = 0.56;
      const dxLocal = hw * Math.pow(uD, 0.96);
      const dy = profileY(uD, 0.2);
      const [wx, wz] = localToWorld(cx, cz, rotY, dxLocal, zl);
      box(1.45, 1.35, 1.5, M.paleStone, wx, dy + 0.15, wz, rotY);
      B.put(new THREE.ConeGeometry(1.32, 1.75, 4), mat, compose(wx, dy + 1.62, wz, rotY + Math.PI / 4));
      const [fx, fz] = localToWorld(cx, cz, rotY, dxLocal + 0.76, zl);
      box(0.12, 0.92, 0.34, M.darkWood, fx, dy + 0.2, fz, rotY);
      const [a0x, a0z] = localToWorld(cx, cz, rotY, dxLocal + 0.8, zl - 0.24);
      const [a1x, a1z] = localToWorld(cx, cz, rotY, dxLocal + 0.8, zl + 0.24);
      archBetween(a0x, a0z, a1x, a1z, dy + 0.95, 0.34, 0.14, 0.09, M.paleStone);
      box(0.16, 0.1, 0.56, M.paleStone, fx, dy + 0.16, fz, rotY);
    }

    // Ornate gable spirelet on ridge center (tall pointed pinnacle like reference)
    if (opts.spirelet) {
      cyl(1.05, 1.2, 1.6, M.paleStone, cx, yEave + rise - 0.4, cz, 8, 2);
      B.put(new THREE.ConeGeometry(1.35, 4.6, 8), M.roofCopper, compose(cx, yEave + rise + 3.4, cz));
      B.put(new THREE.ConeGeometry(0.18, 1.5, 6), M.gold, compose(cx, yEave + rise + 6.3, cz));
    }
  }

  function wallRun(x0, z0, x1, z1, yBase, height, thickness, segments, mat = M.stone) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    const ry = Math.atan2(-dz, dx);
    const place = (segX, segW, yB, h, m = mat, collide = true) => {
      if (segW <= 0.02 || h <= 0.02) return;
      const [wx, wz] = localToWorld(x0, z0, ry, segX + segW / 2, 0);
      boxBottom(segW, h, thickness, m, wx, yB, wz, ry, 3.2);
      if (collide) physics.addBox(wx, yB, wz, segW, h, thickness, ry);
    };

    for (const seg of segments) {
      const sx = seg.from * L, ex = seg.to * L, sw = ex - sx;
      const mid = (sx + ex) / 2;
      if (seg.type === 'solid') {
        place(sx, sw, yBase, height);
      } else if (seg.type === 'door') {
        const dw = seg.width || 4.2, dh = seg.height || 4.6;
        const sideW = Math.max(0.01, (sw - dw) / 2);
        place(sx, sideW, yBase, height);
        place(ex - sideW, sideW, yBase, height);
        const archH = seg.archH || 1.6;
        const lintelBottom = yBase + dh + archH * 0.78;
        if (yBase + height > lintelBottom) place(sx, sw, lintelBottom, yBase + height - lintelBottom, mat, false);
        const [ax0, az0] = localToWorld(x0, z0, ry, mid - dw / 2, 0);
        const [ax1, az1] = localToWorld(x0, z0, ry, mid + dw / 2, 0);
        archBetween(ax0, az0, ax1, az1, yBase + dh, archH, thickness + 0.18, 0.38, M.paleStone);
      } else if (seg.type === 'windows') {
        const count = seg.count || Math.max(1, Math.floor(sw / 4.5));
        const sillH = seg.sill || 1.2, winH = seg.winH || (height - sillH - 2.0);
        const bayW = sw / count, pierW = bayW * 0.34, winW = bayW - pierW;
        place(sx, sw, yBase, sillH);
        const [bx, bz] = localToWorld(x0, z0, ry, mid, 0);
        physics.addBox(bx, yBase + sillH, bz, sw, height - sillH, thickness, ry);
        for (let i = 0; i <= count; i++) {
          const pc = sx + i * bayW;
          const pStart = Math.max(sx, i === 0 ? sx : pc - pierW / 2);
          const pEnd = Math.min(ex, i === count ? ex : pc + pierW / 2);
          place(pStart, pEnd - pStart, yBase + sillH, height - sillH, mat, false);
        }
        for (let i = 0; i < count; i++) {
          const wc = sx + (i + 0.5) * bayW;
          const [a0, b0] = localToWorld(x0, z0, ry, wc - winW / 2, 0);
          const [a1, b1] = localToWorld(x0, z0, ry, wc + winW / 2, 0);
          archBetween(a0, b0, a1, b1, yBase + sillH + winH * 0.76, winH * 0.24 + 0.55, thickness + 0.12, 0.22, M.paleStone);
          const [mx, mz] = localToWorld(x0, z0, ry, wc, 0);
          box(0.11, winH, 0.15, M.paleStone, mx, yBase + sillH + winH / 2, mz, ry);
          box(winW, 0.09, 0.13, M.paleStone, mx, yBase + sillH + winH * 0.36, mz, ry);
          // Small Celtic trefoil circle inside window head (LEGO-style lancet tracery)
          B.put(new THREE.TorusGeometry(Math.min(0.42, winW * 0.2), 0.06, 5, 12), M.trim, compose(mx, yBase + sillH + winH * 0.84, mz, ry));
          box(winW + 0.28, 0.12, thickness + 0.22, M.paleStone, mx, yBase + sillH + 0.06, mz, ry);
        }
        place(sx, sw, yBase + height - 0.7, 0.7, mat, false);
      }
    }
    const [cx, cz] = localToWorld(x0, z0, ry, L / 2, 0);
    box(L, 0.2, thickness + 0.22, M.paleStone, cx, yBase + 0.1, cz, ry, 0, 0, 2);
    box(L + 0.18, 0.24, thickness + 0.34, M.paleStone, cx, yBase + height - 0.12, cz, ry, 0, 0, 2);
  }

  function colonnade(x0, z0, x1, z1, yBase, colH, bayW = 3.6, r = 0.32, collide = true) {
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    const n = Math.max(1, Math.round(L / bayW));
    const ux = dx / L, uz = dz / L;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      elvenColumn(x0 + dx * t, yBase, z0 + dz * t, colH, r, collide);
      if (i < n) {
        const t0 = (i / n) * L, t1 = ((i + 1) / n) * L;
        archBetween(x0 + ux * (t0 + r), z0 + uz * (t0 + r), x0 + ux * (t1 - r), z0 + uz * (t1 - r),
          yBase + colH, (t1 - t0) * 0.34, r * 1.7, r * 0.95, M.paleStone);
      }
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ry = Math.atan2(-dz, dx);
    box(L + r * 4, 0.36, r * 3.2, M.darkWood, cx, yBase + colH + bayW * 0.34 + 0.2, cz, ry);
  }

  function lampPost(x, yBase, z, h = 3.6) {
    cyl(0.2, 0.28, 0.32, M.paleStone, x, yBase, z, 8, 1.5);
    cyl(0.05, 0.09, h, M.iron, x, yBase + 0.32, z, 8, 1.5);
    const curve = new THREE.QuadraticBezierCurve3(new V3(x, yBase + h, z), new V3(x + 0.5, yBase + h + 0.5, z), new V3(x + 0.85, yBase + h - 0.05, z));
    B.put(new THREE.TubeGeometry(curve, 10, 0.04, 6, false), M.iron, new THREE.Matrix4());
    const lx = x + 0.85, ly = yBase + h - 0.05, lz = z;
    box(0.32, 0.04, 0.32, M.iron, lx, ly - 0.52, lz);
    box(0.38, 0.05, 0.38, M.iron, lx, ly - 0.08, lz);
    B.put(new THREE.ConeGeometry(0.26, 0.24, 4), M.gold, compose(lx, ly + 0.04, lz, Math.PI / 4));
    for (const [ox, oz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) box(0.022, 0.44, 0.022, M.iron, lx + ox, ly - 0.3, lz + oz);
    box(0.2, 0.34, 0.2, M.candle, lx, ly - 0.3, lz);
    physics.addCylinder(x, z, 0.24, yBase, yBase + h);
  }

  function bannerHang(x, yTop, z, ry, w = 1.5, h = 3.8) {
    const g = new THREE.PlaneGeometry(w, h, 6, 12);
    g.translate(0, -h / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), x0 = p.getX(i), v = -y / h;
      p.setZ(i, Math.sin(v * 5.2 + x0 * 1.4) * 0.09 * v + v * v * 0.22);
    }
    g.computeVertexNormals();
    B.put(g, M.banner, compose(x, yTop, z, ry));
    box(w + 0.3, 0.05, 0.05, M.gold, x, yTop + 0.03, z, ry);
  }

  function elvenStatue(x, yBase, z, ry = 0, scale = 1, female = false, collide = true) {
    const s = scale;
    boxBottom(1.3 * s, 0.3 * s, 1.3 * s, M.plainStone, x, yBase, z, ry);
    boxBottom(1.05 * s, 1.1 * s, 1.05 * s, M.stone, x, yBase + 0.3 * s, z, ry);
    boxBottom(1.25 * s, 0.16 * s, 1.25 * s, M.paleStone, x, yBase + 1.4 * s, z, ry);
    const by = yBase + 1.56 * s;
    cyl(0.26 * s, 0.44 * s, 1.5 * s, M.statue, x, by, z, 12, 2);
    cyl(0.32 * s, 0.26 * s, 0.72 * s, M.statue, x, by + 1.46 * s, z, 12, 2);
    B.put(new THREE.SphereGeometry(0.18 * s, 12, 10), M.statue, compose(x, by + 2.4 * s, z));
    if (female) {
      cyl(0.14 * s, 0.05 * s, 0.55 * s, M.statue, x, by + 2.0 * s, z - 0.1 * s, 8); // long hair fall
    } else {
      box(0.055 * s, 0.22 * s, 0.34 * s, M.statue, x, by + 2.58 * s, z, ry); // helm crest
      const sx = x + Math.cos(ry) * 0.45 * s, sz = z - Math.sin(ry) * 0.45 * s;
      cyl(0.028 * s, 0.028 * s, 3.4 * s, M.statue, sx, by, sz, 6, 1);
      B.put(new THREE.ConeGeometry(0.08 * s, 0.32 * s, 4), M.statue, compose(sx, by + 3.5 * s, sz));
    }
    if (collide) physics.addCylinder(x, z, 0.78 * s, yBase, by + 2.5 * s);
  }

  function bench(x, yBase, z, ry = 0, len = 2.4) {
    box(len, 0.11, 0.58, M.paleStone, x, yBase + 0.46, z, ry, 0, 0, 2);
    box(len - 0.3, 0.42, 0.46, M.stone, x, yBase + 0.21, z, ry);
    box(len, 0.42, 0.11, M.paleStone, x - Math.sin(ry) * 0.24, yBase + 0.72, z - Math.cos(ry) * 0.24, ry);
    physics.addBox(x, yBase, z, len, 0.95, 0.62, ry);
  }

  const bookMats = [M.darkWood, M.wood, M.terracotta, M.trim];
  function bookshelf(x, yBase, z, ry, w = 3.0, h = 4.2) {
    boxBottom(w, h, 0.5, M.darkWood, x, yBase, z, ry, 2.5);
    box(w + 0.14, 0.12, 0.58, M.gold, x, yBase + h - 0.08, z, ry); // warm gold flourish cornice (LEGO detail)
    physics.addBox(x, yBase, z, w, h, 0.54, ry);
    const shelves = Math.floor(h / 0.65);
    const dxL = Math.cos(ry), dzL = -Math.sin(ry);
    const fzX = Math.sin(ry) * 0.26, fzZ = Math.cos(ry) * 0.26;
    for (let s = 1; s < shelves; s++) {
      const sy = yBase + s * 0.65;
      box(w + 0.05, 0.045, 0.54, M.wood, x, sy, z, ry);
      let cursor = -w / 2 + 0.13, bi = 0;
      while (cursor < w / 2 - 0.18) {
        const seed = s * 31 + bi * 7 + Math.round(Math.abs(x) * 13);
        const bw = 0.08 + sr(seed) * 0.06, bh = 0.38 + sr(seed + 5) * 0.16;
        box(bw - 0.014, bh, 0.34, bookMats[(bi + s) % 4], x + dxL * (cursor + bw / 2) + fzX, sy + bh / 2 + 0.025, z + dzL * (cursor + bw / 2) + fzZ, ry, 0, bi % 7 === 0 ? 0.08 : 0);
        cursor += bw; bi++;
      }
    }
  }

  // Elevated deck platform (no solid foundation OBB underneath — open air below)
  function highDeck(cx, yTop, cz, w, d, thick = 0.5) {
    addFootRect(cx, cz, w, d);
    box(w, thick, d, M.paving, cx, yTop - thick / 2, cz, 0, 0, 0, 4);
    box(w + 0.3, 0.16, d + 0.3, M.paleStone, cx, yTop - thick + 0.08, cz);
    physics.addPlatformRect(cx, yTop, cz, w, d);
    // Decorative corbel brackets under edges (visual only, placed below walk surface)
    const nx = Math.max(1, Math.floor(w / 3));
    for (let i = 0; i <= nx; i++) {
      const bx = cx - w / 2 + (i / nx) * w;
      box(0.45, 2.2, 0.6, M.stone, bx, yTop - thick - 1.0, cz - d / 2 + 0.4);
      box(0.45, 2.2, 0.6, M.stone, bx, yTop - thick - 1.0, cz + d / 2 - 0.4);
    }
  }

  // Generic 3D polyline ribbon wall (continuous, no corner tabs) for bridges
  function ribbonWall(pts, lateralOffset, xOffVec, w, yOff, h, mat) {
    const pos = [], uv = [], idx = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const cx = p.x + xOffVec.x * lateralOffset, cz = p.z + xOffVec.z * lateralOffset;
      const yT = p.y + yOff, yB = yT - h;
      pos.push(cx - xOffVec.x * w / 2, yT, cz - xOffVec.z * w / 2,
               cx + xOffVec.x * w / 2, yT, cz + xOffVec.z * w / 2,
               cx + xOffVec.x * w / 2, yB, cz + xOffVec.z * w / 2,
               cx - xOffVec.x * w / 2, yB, cz - xOffVec.z * w / 2);
      const s = (i / (n - 1)) * 18;
      uv.push(s, 0, s, 0.3, s, 0.6, s, 1);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = i * 4, b = (i + 1) * 4;
      for (let k = 0; k < 4; k++) {
        const k2 = (k + 1) % 4;
        idx.push(a + k, a + k2, b + k, a + k2, b + k2, b + k);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    B.put(g, mat, new THREE.Matrix4());
  }

  // Bank-to-bank masonry bridge; intermediate piers are omitted wherever water or receiving pools occupy the column.
  function stoneBridge(A, Bp, width, nArches = 3, opts = {}) {
    addFootRect((A.x + Bp.x) / 2, (A.z + Bp.z) / 2, Math.abs(A.x - Bp.x) + width, Math.abs(A.z - Bp.z) + width);
    const dx = Bp.x - A.x, dz = Bp.z - A.z;
    const runXZ = Math.hypot(dx, dz);
    const ux = dx / runXZ, uz = dz / runXZ;
    const lx = -uz, lz = ux;
    const yAt = (t) => bridgeDeckY(A, Bp, t);
    const inWaterOrPool = (x, z) => {
      if (waterSurfaceAt(x, z) !== null) return true;
      for (const n of Object.values(WATER_GRAPH.nodes)) {
        if (n.kind === 'pool' && Math.hypot(x - n.p[0], z - n.p[2]) < (n.radius || 0) + 1.2) return true;
      }
      return false;
    };

    const segs = 24;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      pts.push(new V3(A.x + dx * t, yAt(t), A.z + dz * t));
      if (i > 0) {
        const p0 = pts[i - 1], p1 = pts[i];
        slabBetween(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, width, 0.55, M.paving, 4);
        const ry = Math.atan2(p1.x - p0.x, p1.z - p0.z);
        physics.addRamp((p0.x + p1.x) / 2, (p0.z + p1.z) / 2, width - 0.4, Math.hypot(p1.x - p0.x, p1.z - p0.z), p0.y, p1.y, ry);
      }
    }
    const lOff = new V3(lx, 0, lz);
    for (const side of [-1, 1]) {
      ribbonWall(pts, side * (width / 2 - 0.25), lOff, 0.42, 1.08, 1.5, M.stone);
      ribbonWall(pts, side * (width / 2 - 0.25), lOff, 0.58, 1.2, 0.13, M.paleStone);
      const ry = Math.atan2(-uz, ux);
      for (let i = 0; i < segs; i++) {
        const t = (i + 0.5) / segs;
        const px = A.x + dx * t + lx * side * (width / 2 - 0.25);
        const pz = A.z + dz * t + lz * side * (width / 2 - 0.25);
        const segLenXZ = runXZ / segs;
        const y0 = Math.min(yAt(i / segs), yAt((i + 1) / segs)) - 0.1;
        const y1 = Math.max(yAt(i / segs), yAt((i + 1) / segs)) + 1.15;
        physics.addBox(px, y0, pz, segLenXZ + 0.12, y1 - y0, 0.48, ry);
      }
    }

    const candidatePiers = [];
    for (let k = 1; k < nArches; k++) candidatePiers.push(k / nArches);
    const pierT = [];
    const pierThick = Math.max(1.1, (runXZ / nArches) * 0.15);
    for (const t of candidatePiers) {
      const px = A.x + dx * t, pz = A.z + dz * t;
      if (inWaterOrPool(px, pz)) continue;
      const bed = terrainHeight(px, pz) - 1.0;
      const topY = yAt(t) - 1.4;
      const ph = topY - bed;
      if (ph > 0.6) {
        const ry = Math.atan2(dx, dz);
        boxBottom(width - 0.2, ph, pierThick, M.stone, px, bed, pz, ry, 4);
        physics.addBox(px, bed, pz, width, ph, pierThick, ry);
        for (const s of [-1, 1]) {
          box(1.8, ph * 0.55, 1.8, M.stone, px + lx * s * (width / 2), bed + ph * 0.28, pz + lz * s * (width / 2), ry + Math.PI / 4);
        }
        pierT.push(t);
        details.bridgePiers.push({ x: px, z: pz, bottomY: bed, topY, bridge: opts.name || 'masonry bridge' });
      }
    }

    const bounds = [0, ...pierT, 1];
    for (let s = 0; s < bounds.length - 1; s++) {
      const tA = bounds[s] + (s === 0 ? 0.012 : 0.035), tB = bounds[s + 1] - (s === bounds.length - 2 ? 0.012 : 0.035);
      const xA = A.x + dx * tA, zA = A.z + dz * tA, xB = A.x + dx * tB, zB = A.z + dz * tB;
      const spanL = Math.hypot(xB - xA, zB - zA);
      const ySpring = Math.min(yAt(tA), yAt(tB)) - (opts.springDrop ?? 5.6);
      const maxArchH = Math.min(yAt(tA), yAt(tB), yAt((tA + tB) / 2)) - 1.0 - ySpring;
      const archH = Math.max(1.2, Math.min(opts.archH ?? 4.8, maxArchH));
      const curve = opts.round ? roundArchCurve(spanL - 0.3, archH, 24) : archCurve(spanL - 0.3, archH, 18);
      const ry = Math.atan2(-(zB - zA), xB - xA);
      const cx = (xA + xB) / 2, cz = (zA + zB) / 2;
      B.put(sweepArch(curve, width - 0.4, 0.7), M.stone, compose(cx, ySpring, cz, ry));
      B.put(sweepArch(curve.map((p) => new V3(p.x * 1.02, p.y + 0.34, 0)), 0.32, 0.2), M.paleStone, compose(cx + lx * (width / 2 - 0.12), ySpring, cz + lz * (width / 2 - 0.12), ry));
      B.put(sweepArch(curve.map((p) => new V3(p.x * 1.02, p.y + 0.34, 0)), 0.32, 0.2), M.paleStone, compose(cx - lx * (width / 2 - 0.12), ySpring, cz - lz * (width / 2 - 0.12), ry));
      const nF = 16;
      const yCurveAt = (u) => {
        const targetX = -(spanL - 0.3) / 2 + u * (spanL - 0.3);
        for (let i = 0; i < curve.length - 1; i++) {
          if (targetX >= curve[i].x && targetX <= curve[i + 1].x) {
            const f = (targetX - curve[i].x) / ((curve[i + 1].x - curve[i].x) || 1e-6);
            return curve[i].y + (curve[i + 1].y - curve[i].y) * f;
          }
        }
        return 0;
      };
      for (let k = 0; k < nF; k++) {
        const u = (k + 0.5) / nF;
        const px = xA + (xB - xA) * u, pz = zA + (zB - zA) * u;
        const t = tA + (tB - tA) * u;
        const yTopDeck = yAt(t) - 0.38;
        const yArch = ySpring + yCurveAt(u) + 0.28;
        const hh = yTopDeck - yArch;
        if (hh > 0.06) {
          for (const side of [-1, 1]) {
            box((spanL / nF) + 0.02, hh, 0.68, M.stone, px + lx * side * (width / 2 - 0.42), yArch + hh / 2, pz + lz * side * (width / 2 - 0.42), ry);
          }
        }
      }
    }

    // Rock-founded end abutments below walk surface, clear of river water.
    for (const t of [0.018, 0.982]) {
      const px = A.x + dx * t, pz = A.z + dz * t;
      if (inWaterOrPool(px, pz)) continue;
      const bY = physics.heightAt(px, pz) - 0.9, tY = yAt(t) - 0.58;
      if (tY - bY > 0.4) {
        const ry = Math.atan2(dx, dz);
        boxBottom(width - 0.1, tY - bY, 2.2, M.stone, px, bY, pz, ry, 4);
        physics.addBox(px, bY, pz, width - 0.1, tY - bY, 2.2, ry);
      }
    }
  }

  // High-back stone seat with curved backrest (Lathe arc + finial posts)
  function stoneSeat(x, yBase, z, ry, grand = false) {
    box(1.75, 0.18, 1.2, M.plainStone, x, yBase + 0.09, z, ry);
    box(1.58, 0.46, 1.0, M.stone, x, yBase + 0.41, z, ry);
    box(1.45, 0.07, 0.9, M.rug, x, yBase + 0.67, z, ry);
    const prof = [
      new THREE.Vector2(0.78, 0.15), new THREE.Vector2(1.06, 0.15),
      new THREE.Vector2(1.04, 2.1), new THREE.Vector2(0.76, 2.1), new THREE.Vector2(0.78, 0.15),
    ];
    const arcSpan = 1.4;
    const lg = new THREE.LatheGeometry(prof, 14, Math.PI - arcSpan / 2, arcSpan);
    const luv = lg.attributes.uv;
    for (let i = 0; i < luv.count; i++) luv.setXY(i, luv.getX(i) * 2, luv.getY(i) * 1.4);
    const bcx = x + Math.sin(ry) * 0.18, bcz = z + Math.cos(ry) * 0.18;
    B.put(lg, M.paleStone, compose(bcx, yBase, bcz, ry));
    for (const ph of [Math.PI - arcSpan / 2, Math.PI + arcSpan / 2]) {
      const [px, pz] = localToWorld(bcx, bcz, ry, Math.sin(ph) * 0.92, Math.cos(ph) * 0.92);
      box(0.22, 2.2, 0.22, M.paleStone, px, yBase + 1.12, pz, ry);
      B.put(new THREE.ConeGeometry(0.17, 0.32, 6), M.gold, compose(px, yBase + 2.38, pz));
    }
    if (grand) {
      const [bx, bz] = localToWorld(x, z, ry, 0, 0.32);
      box(1.56, 0.18, 0.22, M.trim, bx, yBase + 2.23, bz, ry);
      B.put(new THREE.TorusGeometry(0.34, 0.045, 8, 28), M.trim, compose(bx, yBase + 2.65, bz, ry));
      B.put(new THREE.OctahedronGeometry(0.12, 0), M.gem || M.gold, compose(bx, yBase + 2.65, bz + 0.025, ry));
    }
    physics.addBox(x - Math.sin(ry) * 0.15, yBase, z - Math.cos(ry) * 0.15, 1.8, 2.3, 1.25, ry);
  }

  // Open filigree lattice dome (from reference image): meridian ribs + rings + diagonal lace ribs
  function latticeDome(cx, ySpring, cz, R, H, ribs = 12) {
    const domePt = (a, t) => {
      const r = R * Math.cos(t * Math.PI / 2);
      const y = ySpring + H * Math.sin(t * Math.PI / 2);
      return new V3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
    };
    // Meridian curved ribs (segmented tubes for clean normals)
    for (let k = 0; k < ribs; k++) {
      const a = (k / ribs) * Math.PI * 2;
      const curvePts = [];
      for (let i = 0; i <= 12; i++) curvePts.push(domePt(a, i / 12));
      for (let i = 0; i < curvePts.length - 1; i++) {
        const p = curvePts[i], q = curvePts[i + 1];
        slabBetween(p.x, p.y, p.z, q.x, q.y, q.z, 0.13, 0.13, M.paleStone, 1);
      }
    }
    // Horizontal rings
    for (const t of [0.0, 0.3, 0.6, 0.85]) {
      const r = R * Math.cos(t * Math.PI / 2), y = ySpring + H * Math.sin(t * Math.PI / 2);
      B.put(new THREE.TorusGeometry(r, 0.085, 6, 40), M.paleStone, compose(cx, y, cz, 0, Math.PI / 2));
    }
    // Diagonal interlacing lattice ribs between rings (crossed spiral bands -> Celtic lace pattern!)
    for (let k = 0; k < ribs; k++) {
      for (const dir of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 6; i++) {
          const t = i / 6;
          const a = (k / ribs) * Math.PI * 2 + dir * t * (Math.PI * 2 / ribs) * 1.6;
          pts.push(domePt(a, t * 0.88));
        }
        for (let i = 0; i < pts.length - 1; i++) {
          slabBetween(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z, 0.075, 0.075, M.trim, 1);
        }
      }
    }
    // Crown lantern ring & finial
    B.put(new THREE.TorusGeometry(R * 0.12, 0.09, 6, 20), M.gold, compose(cx, ySpring + H, cz, 0, Math.PI / 2));
    B.put(new THREE.ConeGeometry(0.28, 1.4, 8), M.gold, compose(cx, ySpring + H + 0.7, cz));
  }

  // Open bell cupola roof (for bridge gazebo / pavilion)
  function bellCupola(cx, yBase, cz, R, H, mat = M.roof) {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const r = R * Math.pow(1 - t, 1.25) + 0.08;
      const y = yBase + H * t + 0.35 * Math.pow(t, 6);
      pts.push(new THREE.Vector2(r, y));
    }
    const g = new THREE.LatheGeometry(pts, 24);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 10, uv.getY(i) * 3);
    B.put(g, mat, compose(cx, 0, cz));
    // Ribs
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (let i = 0; i < 10; i++) {
        const p = pts[i], q = pts[i + 1];
        slabBetween(cx + Math.cos(a) * p.x, p.y + 0.05, cz + Math.sin(a) * p.x, cx + Math.cos(a) * q.x, q.y + 0.05, cz + Math.sin(a) * q.x, 0.09, 0.1, M.paleStone, 1);
      }
    }
    B.put(new THREE.TorusGeometry(R, 0.16, 6, 32), M.paleStone, compose(cx, yBase + 0.1, cz, 0, Math.PI / 2));
    B.put(new THREE.ConeGeometry(0.32, 1.8, 8), M.gold, compose(cx, yBase + H + 0.7, cz));
  }

  // Octagonal steep tower spire (concave shingled)
  function octSpire(cx, yBase, cz, R, H) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const r = R * Math.pow(1 - t, 1.35) * (1 + 0.12 * Math.pow(1 - t, 8)) + 0.04;
      pts.push(new THREE.Vector2(r, yBase + H * t));
    }
    const g = new THREE.LatheGeometry(pts, 8);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 5);
    B.put(g, M.roofCopper, compose(cx, 0, cz, Math.PI / 8));
    // 8 hip ribs + corner spirelet pinnacles
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const rx = cx + Math.cos(a) * R, rz = cz + Math.sin(a) * R;
      slabBetween(rx, yBase + 0.1, rz, cx, yBase + H - 0.2, cz, 0.14, 0.14, M.trim, 1);
      // Small turret pinnacles at spire base corners
      if (R > 3) {
        cyl(0.42, 0.5, 1.2, M.paleStone, cx + Math.cos(a) * (R + 0.5), yBase - 0.3, cz + Math.sin(a) * (R + 0.5), 8);
        B.put(new THREE.ConeGeometry(0.62, 2.2, 8), M.roof, compose(cx + Math.cos(a) * (R + 0.5), yBase + 1.95, cz + Math.sin(a) * (R + 0.5)));
      }
    }
    B.put(new THREE.ConeGeometry(0.24, 2.0, 8), M.gold, compose(cx, yBase + H + 0.8, cz));
  }

  function makeFireplace(hx, yBase, hz, facingDirX) {
    // facingDirX: +1 means fire faces +X (east), hearth wall at hx on west side
    const fx = facingDirX;
    box(0.6, 4.0, 6.2, M.hearth, hx - fx * 0.9, yBase + 2.0, hz, 0, 0, 0, 2);
    physics.addBox(hx - fx * 0.9, yBase, hz, 0.6, 4.0, 6.2);
    solidBox(1.8, 4.0, 1.2, M.paleStone, hx, yBase, hz - 2.5);
    solidBox(1.8, 4.0, 1.2, M.paleStone, hx, yBase, hz + 2.5);
    box(2.2, 0.4, 6.8, M.paleStone, hx + fx * 0.1, yBase + 4.15, hz);
    box(1.9, 4.5, 5.6, M.stone, hx - fx * 0.3, yBase + 6.8, hz);
    archBetween(hx + fx * 0.85, hz - 1.9, hx + fx * 0.85, hz + 1.9, yBase + 2.6, 1.2, 0.5, 0.32, M.paleStone);
    box(2.2, 0.16, 5.4, M.plainStone, hx + fx * 0.4, yBase + 0.08, hz);
    for (let i = 0; i < 5; i++) {
      B.put(cylGeo(0.13, 0.13, 1.7, 8, 1), M.darkWood, compose(hx + fx * 0.3 + (i % 2) * 0.25, yBase + 0.24 + i * 0.1, hz + (i - 2) * 0.4, 0.3, Math.PI / 2, 0.3));
    }
    const flameMat = new THREE.MeshStandardMaterial({ color: 0xf2dfb0, roughness: 0.85 });
    for (let i = 0; i < 5; i++) {
      const fm = new THREE.Mesh(new THREE.ConeGeometry(0.33 - i * 0.02, 1.75 + (i % 2) * 0.45, 7), flameMat);
      fm.position.set(hx + fx * 0.5, yBase + 1.2, hz - 0.85 + i * 0.42);
      scene.add(fm);
      fireMeshes.push(fm);
    }
    fireLight = new THREE.PointLight(0xffb066, 6.5, 24, 1.6);
    fireLight.position.set(hx + fx * 1.8, yBase + 2.2, hz);
    scene.add(fireLight);
  }

  // =====================================================================
  // 1. EXPANDED TERRAIN, MOUNTAINS, RIVER & PATHS
  // =====================================================================
  const landscape = buildLandscape(scene, M, physics);
  const mordorTex = T || {
    rock: M.rock?.map, cliffRock: M.cliffRock?.map || M.rock?.map, pine: M.pine?.map, bark: M.bark?.map,
    wood: M.wood?.map, stone: M.stone?.map,
  };
  const mordorTerrain = buildMordorTerrain(scene, M, mordorTex, physics, landscape.legacySampler, landscape.legacyAxes);
  landscape.setMordorSampler(mordorTerrain.sampler);
  landscape.mordorTerrain = mordorTerrain;
  landscape.stats.mordorTerrain = mordorTerrain.stats;
  const mordorMats = createMordorMaterials(mordorTex);
  const minasTirith = buildMinasTirithWorld(scene, M, {
    ...mordorTex, __legacyAxes: landscape.legacyAxes,
    __mordorSampler: mordorTerrain.sampler, __legacySampler: landscape.legacySampler,
  }, physics, mordorMats);
  landscape.setMinasTirithSampler(minasTirith.sampler);
  landscape.stats.minasTirith = minasTirith.stats;
  const mordorOuterWorks = buildMordorOuterWorks(scene, M, mordorTex, physics, mordorMats);
  const mordorFortresses = buildMordorFortresses(scene, M, mordorTex, physics, mordorMats);
  const mordorLightCandidates = [...(mordorOuterWorks.lights || []), ...(mordorFortresses.lights || [])];
  const mordorLightPool = [];
  for (let i = 0; i < 4; i++) {
    const pl = new THREE.PointLight(0xff8433, 0, 60, 2);
    pl.castShadow = false;
    scene.add(pl);
    mordorLightPool.push(pl);
  }

  // =====================================================================
  // 2. SOUTH BRIDGE & SOUTH FOREST OVERLOOK
  // =====================================================================
  {
    stoneBridge(MAIN_BRIDGE_A, MAIN_BRIDGE_B, 7.2, 3, { name: 'Bruinen gorge bridge', round: true, springDrop: 9.0, archH: 7.6 });
    elvenStatue(-4.8, terrainHeight(-4.8, 47.2), 47.2, 0, 1.15);
    elvenStatue(4.8, terrainHeight(4.8, 47.2), 47.2, 0, 1.15);
    lampPost(-4.4, 4.8, 45.5);
    lampPost(4.4, 4.8, 45.5);
    bannerHang(-4.6, 6.5, 45.8, 0, 1.2, 2.4);
    bannerHang(4.6, 6.5, 45.8, 0, 1.2, 2.4);

    // South overlook terrace (spawn area)
    terrace(0, 4.8, 51.5, 28, 13, 0.8);
    // South-east trail gate gap x in [2,10] on the south rail opens the walk to the SE pass & Mordor.
    celticRailing(-6, 57.8, 2, 57.8, 4.8);
    celticRailing(10, 57.8, 14, 57.8, 4.8);
    lampPost(-7.0, 4.8, 57.6);
    celticRailing(14, 45.2, 14, 57.8, 4.8);
    celticRailing(-14, 45.2, -14, 57.8, 4.8);
    celticRailing(-14, 45.2, -4.2, 45.2, 4.8);
    celticRailing(4.2, 45.2, 14, 45.2, 4.8);
    bench(-9, 4.8, 55.8, Math.PI, 2.8);
    bench(12.4, 4.8, 49.0, Math.PI / 2, 2.4);
    lampPost(-12, 4.8, 55);
    lampPost(12, 4.8, 55);

    // The five statue niches belong to the tower base; the arrival terrace stays open
    celticRailing(-12.6, 46.5, -12.6, 49.0, 4.8);
    bench(-11.1, 4.8, 52.0, Math.PI / 2, 2.2);
  }

  // =====================================================================
  // 3. FORECOURT, FOUNTAIN & LATTICE DOME GAZEBO
  // =====================================================================
  {
    terrace(0, PAL_Y, 6, 36, 16, 0.9);
    // South edge opens through the curved gallery to the main bridge; outer curved railings are built with the hall.
    celticRailing(18, 13.8, 18, 12.0, PAL_Y);

    // Small fountain at (-7, 7) away from central axis
    const fx = -7, fz = 7.2;
    for (let i = 0; i < 10; i++) {
      const am = ((i + 0.5) / 10) * Math.PI * 2;
      const segL = 2 * 3.0 * Math.sin(Math.PI / 10);
      const rx = fx + Math.cos(am) * 3.0, rz = fz + Math.sin(am) * 3.0;
      solidBox(segL + 0.06, 0.72, 0.44, M.paleStone, rx, PAL_Y, rz, -am + Math.PI / 2);
    }
    const fwm = makeWaterMaterial(true);
    waterUniforms.push(fwm.uniforms);
    const fwater = new THREE.Mesh(new THREE.CircleGeometry(2.85, 28), fwm);
    fwater.rotation.x = -Math.PI / 2;
    fwater.position.set(fx, PAL_Y + 0.58, fz);
    scene.add(fwater);
    physics.addPlatformCircle(fx, PAL_Y + 0.18, fz, 2.8);
    cyl(0.5, 0.75, 1.5, M.paleStone, fx, PAL_Y + 0.2, fz, 12);
    cyl(1.25, 0.45, 0.28, M.paleStone, fx, PAL_Y + 1.65, fz, 14);
    B.put(new THREE.ConeGeometry(0.3, 0.9, 8), M.gold, compose(fx, PAL_Y + 2.45, fz));
    physics.addCylinder(fx, fz, 0.75, PAL_Y, PAL_Y + 2.8);
    const jetMat = new THREE.MeshBasicMaterial({ color: 0xeefaf8 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const c = new THREE.QuadraticBezierCurve3(
        new V3(fx + Math.cos(a) * 0.2, PAL_Y + 2.4, fz + Math.sin(a) * 0.2),
        new V3(fx + Math.cos(a) * 1.3, PAL_Y + 2.9, fz + Math.sin(a) * 1.3),
        new V3(fx + Math.cos(a) * 2.0, PAL_Y + 0.62, fz + Math.sin(a) * 2.0));
      const jm = new THREE.Mesh(new THREE.TubeGeometry(c, 12, 0.03, 5, false), jetMat);
      jm.layers.set(2);
      scene.add(jm);
    }

    for (const [bx, bz, r] of [[8, 10, 0], [12, 5, 1.2], [-12, 3, -1.0]]) bench(bx, PAL_Y, bz, r, 2.4);
    lampPost(-15, PAL_Y, 11);
    lampPost(15, PAL_Y, 11);

    // Radial mosaic medallion under forecourt center
    const disc = new THREE.CylinderGeometry(5.2, 5.2, 0.05, 40);
    B.put(disc, M.mosaic, compose(5, PAL_Y + 0.03, 6, 0));

    // West side of the original principal forecourt stays open above the lower pavilion shelf.

    // Lower lattice pavilion at y=2 on a narrow local rock bench below the 12.4m bedroom/balcony.
    const gx = LOWER_PAVILION_SHELF.x, gz = LOWER_PAVILION_SHELF.z, gr = 3.8;
    const lpY = LOWER_PAVILION_SHELF.floorY;
    details.pavilionDiameter = gr * 2;
    details.lowerPavilionY = lpY;
    details.lowerPavilion = {
      x: gx, z: gz, floorY: lpY, radius: gr, benchY: LOWER_PAVILION_SHELF.benchY,
      stairTop: [...LOWER_PAVILION_SHELF.stairTop], stairBottom: [...LOWER_PAVILION_SHELF.stairBottom],
    };
    let minPavGround = Infinity;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      minPavGround = Math.min(minPavGround, physics.heightAt(gx + Math.cos(a) * gr, gz + Math.sin(a) * gr));
    }
    const plinthBottom = minPavGround - 0.65, plinthTop = lpY - 0.35;
    const plinthH = Math.max(0.25, plinthTop - plinthBottom);
    cyl(gr + 0.12, gr + 0.38, plinthH, M.stone, gx, plinthBottom, gz, 40, 4);
    physics.addCylinder(gx, gz, gr + 0.05, plinthBottom, lpY - 0.05);
    cyl(gr, gr, 0.35, M.paving, gx, lpY - 0.35, gz, 40, 4);
    physics.addPlatformCircle(gx, lpY, gz, gr + 0.2);
    addFootCircle(gx, gz, gr + 1.2);
    const stairAzimuth = Math.atan2(LOWER_PAVILION_SHELF.stairBottom[2] - gz, LOWER_PAVILION_SHELF.stairBottom[0] - gx);
    // Eight columns phased half a bay off the stair axis so two columns flank a wide symmetric entrance.
    for (let k = 0; k < 8; k++) {
      const a = stairAzimuth + Math.PI / 8 + (k / 8) * Math.PI * 2;
      elvenColumn(gx + Math.cos(a) * 3.05, lpY, gz + Math.sin(a) * 3.05, 4.2, 0.20, true);
    }
    B.put(new THREE.TorusGeometry(3.05, 0.15, 8, 56), M.paleStone, compose(gx, lpY + 4.25, gz, 0, Math.PI / 2));
    latticeDome(gx, lpY + 4.3, gz, 3.05, 2.8, 8);
    for (let i = 0; i < 24; i++) {
      const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2;
      const am = Math.atan2(Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2));
      const gapDiff = Math.atan2(Math.sin(am - stairAzimuth), Math.cos(am - stairAzimuth));
      if (Math.abs(gapDiff) < 0.36) continue;
      celticRailing(gx + Math.cos(a0) * 3.45, gz + Math.sin(a0) * 3.45, gx + Math.cos(a1) * 3.45, gz + Math.sin(a1) * 3.45, lpY, 0.95);
    }
    cyl(0.55, 0.8, 0.95, M.paleStone, gx, lpY, gz, 12);
    cyl(0.85, 0.4, 0.25, M.silver, gx, lpY + 0.95, gz, 14);
    physics.addCylinder(gx, gz, 0.75, lpY, lpY + 1.2);

    // Real stair from principal forecourt west edge down to the lower pavilion's north landing.
    const stT = LOWER_PAVILION_SHELF.stairTop, stB = LOWER_PAVILION_SHELF.stairBottom;
    stairs(stT[0], stT[2], stT[1], stB[0], stB[2], stB[1], 2.8, true, true);
  }

  // =====================================================================
  // 4. HALL OF FIRE (west wing) + GREAT HALL (center-east) — shared wall
  // =====================================================================
  {
    // Floors
    terrace(-13, PAL_Y, -11, 18, 18, 1.0); // Hall of Fire x∈[-22,-4], z∈[-20,-2]
    terrace(8, PAL_Y, -12, 24, 20, 1.0);   // Great Hall x∈[-4,20], z∈[-22,-2]

    // Hall of Fire walls: west (hearth), north (door to tower path), south (door to forecourt)
    wallRun(-22, -20, -22, -2, PAL_Y, 5.5, 1.0, [
      { from: 0, to: 0.25, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
      { from: 0.25, to: 0.75, type: 'solid' },
      { from: 0.75, to: 1.0, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
    ]);
    // North wall: local +X from x=-22 to -4 -> door at center x=-13
    wallRun(-22, -20, -4, -20, PAL_Y, 5.5, 1.0, [
      { from: 0, to: 0.32, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
      { from: 0.32, to: 0.68, type: 'door', width: 3.8, height: 4.4, archH: 1.5 },
      { from: 0.68, to: 1.0, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
    ]);
    wallRun(-22, -2, -4, -2, PAL_Y, 5.5, 1.0, [
      { from: 0, to: 0.32, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
      { from: 0.32, to: 0.68, type: 'door', width: 3.8, height: 4.4, archH: 1.5 },
      { from: 0.68, to: 1.0, type: 'windows', count: 2, sill: 1.3, winH: 4.4 },
    ]);
    // Shared wall at x=-4 (door at z=-11)
    wallRun(-4, -20, -4, -2, PAL_Y, 5.5, 1.0, [
      { from: 0, to: 0.32, type: 'solid' },
      { from: 0.32, to: 0.68, type: 'door', width: 4.8, height: 5.2, archH: 1.7 },
      { from: 0.68, to: 1.0, type: 'solid' },
    ]);

    makeFireplace(-20.6, PAL_Y, -11, 1);
    // Chairs semicircle around hearth
    for (let i = 0; i < 4; i++) {
      const a = (i / 3 - 0.5) * Math.PI * 0.85;
      const cx = -20.6 + 4.8 + Math.cos(a) * 4.2, cz = -11 + Math.sin(a) * 5.2;
      const ry = Math.atan2(-20.6 - cx, -11 - cz);
      box(0.95, 0.12, 0.9, M.wood, cx, PAL_Y + 0.45, cz, ry);
      box(0.95, 1.65, 0.14, M.darkWood, cx - Math.sin(ry) * 0.4, PAL_Y + 1.2, cz - Math.cos(ry) * 0.4, ry);
      box(0.85, 0.08, 0.8, M.rug, cx, PAL_Y + 0.54, cz, ry);
      physics.addBox(cx, PAL_Y, cz, 1.0, 2.1, 0.95, ry);
    }
    box(7.5, 0.02, 6.0, M.rug, -16.5, PAL_Y + 0.02, -11, 0, 0, 0, 4);
    for (const bx of [-19.5, -15.8]) bookshelf(bx, PAL_Y, -19.1, 0, 3.0, 4.2);
    bannerHang(-8, PAL_Y + 5.1, -11, -Math.PI / 2, 1.6, 3.4);
    elvenRoof(-13, PAL_Y + 5.4, -11, 19, 21, 4.8, 1.8, Math.PI / 2, { dormers: 3, spirelet: false });

    // Great Hall walls (north, south, east; west shared wall above)
    wallRun(-4, -22, 20, -22, PAL_Y, 6.4, 1.0, [
      { from: 0, to: 0.34, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
      { from: 0.34, to: 0.66, type: 'door', width: 4.6, height: 4.0, archH: 1.8 },
      { from: 0.66, to: 1.0, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
    ]);
    wallRun(-4, -2, 20, -2, PAL_Y, 6.4, 1.0, [
      { from: 0, to: 0.28, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
      { from: 0.28, to: 0.72, type: 'door', width: 6.6, height: 4.6, archH: 1.8 },
      { from: 0.72, to: 1.0, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
    ]);
    wallRun(20, -22, 20, -2, PAL_Y, 6.4, 1.0, [
      { from: 0, to: 0.3, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
      { from: 0.3, to: 0.7, type: 'door', width: 4.8, height: 4.0, archH: 1.8 },
      { from: 0.7, to: 1.0, type: 'windows', count: 2, sill: 1.1, winH: 3.8 },
    ]);

    // Interior columns clear of east-west door corridors at z=-11 / -12
    for (const [x, z] of [[-1.0, -5.2], [-1.0, -18.5], [15.8, -5.2]]) {
      elvenColumn(x, PAL_Y, z, 6.1, 0.32, true);
    }
    archBetween(-1.0, -5.2, -1.0, -18.5, PAL_Y + 6.1, 2.3, 0.40, 0.28);
    for (const z of [-5.5, -10, -14.5, -19]) archBetween(-3.5, z, 19.5, z, PAL_Y + 5.3, 1.6, 0.30, 0.24, M.darkWood);

    // Chandeliers
    for (const z of [-8.5, -16]) {
      B.put(new THREE.TorusGeometry(0.95, 0.05, 8, 28), M.iron, compose(8, PAL_Y + 4.8, z, 0, Math.PI / 2));
      cyl(0.018, 0.018, 2.1, M.iron, 8, PAL_Y + 4.8, z, 6);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        cyl(0.038, 0.038, 0.24, M.candle, 8 + Math.cos(a) * 0.95, PAL_Y + 4.8, z + Math.sin(a) * 0.95, 8);
      }
    }

    // Banquet table kept west of the eastern circulation lane toward the viaduct and east door.
    const tx = 4.5, tz = -12.5;
    box(3.0, 0.13, 14.5, M.wood, tx, PAL_Y + 0.92, tz, 0, 0, 0, 2.5);
    box(0.3, 0.82, 13.8, M.darkWood, tx - 1.1, PAL_Y + 0.41, tz);
    box(0.3, 0.82, 13.8, M.darkWood, tx + 1.1, PAL_Y + 0.41, tz);
    physics.addBox(tx, PAL_Y, tz, 3.0, 1.05, 14.5);
    for (let i = 0; i < 8; i++) {
      const zz = tz - 6.2 + i * 1.75;
      for (const s of [-1, 1]) {
        cyl(0.16, 0.16, 0.025, M.silver, tx + s * 0.98, PAL_Y + 1.0, zz, 10, 1);
        cyl(0.05, 0.04, 0.16, M.silver, tx + s * 0.68, PAL_Y + 1.0, zz + 0.25, 8, 1);
      }
      if (i % 2 === 0) cyl(0.05, 0.09, 0.35, M.silver, tx, PAL_Y + 1.0, zz, 8);
    }
    bench(tx - 2.3, PAL_Y, tz, Math.PI / 2, 13.0);
    bench(tx + 2.3, PAL_Y, tz, -Math.PI / 2, 13.0);

    // Upper relic gallery and its stair, above the east bay
    const relicY = 12.4, nx = 14.5, nz = -17.5;
    box(10.0, 0.24, 11.0, M.darkWood, 14.5, relicY - 0.12, -15.5);
    physics.addPlatformRect(14.5, relicY, -15.5, 10.0, 11.0);
    stairs(17.0, -4.0, PAL_Y, 17.0, -11.0, relicY, 2.0, true, false);
    celticRailing(9.6, -10.0, 9.6, -20.7, relicY, 1.0);
    celticRailing(10.0, -10.0, 15.8, -10.0, relicY, 1.0);
    details.narsilGalleryY = relicY;
    const gallery = new THREE.Group(); gallery.name = 'Upper Narsil gallery'; scene.add(gallery);
    carvedTreeColumn(gallery, M, { x: nx - 2.0, y: relicY, z: nz, height: 3.3, radius: 0.15 });
    carvedTreeColumn(gallery, M, { x: nx + 2.0, y: relicY, z: nz, height: 3.3, radius: 0.15 });
    elvenStatue(nx, relicY + 0.24, nz - 0.15, 0, 0.88, true, false);
    cyl(1.9, 2.2, 0.24, M.paleStone, nx, relicY, nz, 20);
    physics.addPlatformCircle(nx, relicY + 0.24, nz, 2.1);
    cyl(0.85, 1.05, 0.9, M.paleStone, nx, relicY + 0.24, nz, 8);
    box(1.5, 0.05, 0.7, M.rug, nx, relicY + 1.16, nz);
    physics.addCylinder(nx, nz, 1.05, relicY, relicY + 1.3);
    box(0.026, 0.012, 0.32, M.silver, nx - 0.38, relicY + 1.2, nz, 0.12);
    box(0.016, 0.013, 0.2, M.darkWood, nx - 0.34, relicY + 1.2, nz + 0.26, 0.12);
    box(0.26, 0.016, 0.03, M.gold, nx - 0.38, relicY + 1.2, nz + 0.16, 0.12);
    box(0.028, 0.012, 0.34, M.silver, nx + 0.02, relicY + 1.2, nz);
    B.put(new THREE.ConeGeometry(0.017, 0.3, 4), M.silver, compose(nx + 0.42, relicY + 1.21, nz, 0, 0, -Math.PI / 2));

    for (const bx of [13.5, 17]) bookshelf(bx, PAL_Y, -20.9, 0, 3.0, 4.6);
    bench(16.2, PAL_Y, -2.9, 0, 2.4); // south wall bench clear of the relic stair and east doorway corridor

    // Elrond's high seat & Isildur mural
    box(1.5, 0.5, 1.2, M.darkWood, 12, PAL_Y + 0.25, -20.5);
    box(1.6, 2.3, 0.2, M.darkWood, 12, PAL_Y + 1.25, -21.05);
    physics.addBox(12, PAL_Y, -20.6, 1.6, 2.6, 1.3);
    // Framed Isildur mural on north inner wall between doors/windows (solid segment x∈[4.2, 11.2] around north door? North door at x=8 spans 5.7..10.3; place mural on east inner wall solid pier or south inner)
    box(5.2, 3.2, 0.12, M.mural, 0.4, PAL_Y + 3.7, -21.42, 0);
    box(5.6, 3.6, 0.1, M.gold, 0.4, PAL_Y + 3.7, -21.5, 0);
    bannerHang(1.5, PAL_Y + 5.9, -3.5, 0, 1.6, 3.2);
    bannerHang(14.5, PAL_Y + 5.9, -3.5, 0, 1.6, 3.2);

    // Separate intersecting steep roof volumes replace the single long rectangular front roof.
    elvenRoof(7.5, PAL_Y + 6.3, -12.5, 16.5, 16.0, 6.4, 1.4, 0, { dormers: 2, gableWall: true });
    elvenRoof(12.2, PAL_Y + 6.0, -12.8, 11.5, 14.0, 5.0, 1.3, Math.PI / 2, { dormers: 2, gableWall: true });

    const hallLight = new THREE.PointLight(0xffe0a8, 17, 32, 1.6);
    hallLight.position.set(8, PAL_Y + 4.8, -12);
    scene.add(hallLight);

    bookshelf(-3.22, PAL_Y, -16.0, Math.PI / 2, 4.0, 3.6);
    box(2.1, 0.12, 1.1, M.carvedWood, 0.0, PAL_Y + 0.90, -16.0);
    box(0.12, 0.78, 0.9, M.darkWood, -0.8, PAL_Y + 0.45, -16.0);
    box(0.12, 0.78, 0.9, M.darkWood, 0.8, PAL_Y + 0.45, -16.0);
    physics.addBox(0.0, PAL_Y, -16.0, 2.1, 1.0, 1.1);
    box(0.95, 0.024, 0.65, M.paleStone, 0.0, PAL_Y + 0.97, -16.0, 0.08);
    cyl(0.04, 0.05, 0.55, M.darkWood, -0.4, PAL_Y + 1.04, -16.1, 8);
    carvedTreeColumn(scene, M, { x: -2.75, y: PAL_Y, z: -13.0, height: 4.6, radius: 0.18 });
    lampPost(1.7, PAL_Y, -18.5, 2.4);
    details.studyY = PAL_Y;

    // North connector terrace linking Great Hall north door to Council Ring & Tower ground path
    terrace(6, PAL_Y, -25.0, 22, 6.5, 0.9); // x∈[-5,17], z∈[-28.25,-21.75]
  }

  // =====================================================================
  // 4B. CURVED PRINCIPAL COLONNADED HALL & ROCK-BORN ROUND-ARCH SUBSTRUCTURE
  // =====================================================================
  {
    const P0 = { x: -15, z: 15.0 }, P1 = { x: 0, z: 17.4 }, P2 = { x: 15, z: 16.2 };
    const curvePt = (t) => {
      const u = 1 - t;
      return new V3(u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x, 0, u * u * P0.z + 2 * u * t * P1.z + t * t * P2.z);
    };
    const curveNormal = (t) => {
      const a = curvePt(Math.max(0, t - 0.002)), b = curvePt(Math.min(1, t + 0.002));
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      return new V3(-dz / L, 0, dx / L); // outward/south side of the curve
    };
    const curveQ = (t, off) => curvePt(t).addScaledVector(curveNormal(t), off);
    const chordMidZ = (P0.z + P2.z) / 2;
    const curveSag = curvePt(0.5).z - chordMidZ;

    const pT = Array.from({ length: 9 }, (_, i) => i / 8);
    const colPts = pT.map((t) => curveQ(t, -0.15));
    const floorY = PAL_Y, floorTopY = PAL_Y - 0.012, floorThick = 0.72, floorBotY = floorTopY - floorThick;
    const inOff = -4.7, outOff = 0.72;

    // Lower continuous semicircular round-arch arcade whose piers terminate in natural rock ledges.
    const arcadeGroupName = 'SupportArcade:principal';
    const pierRecords = [];
    const bayRecords = [];
    // Six wide bays: tall semicircular round arches rise close to the hall soffit, carried by rock-rooted piers.
    const arcadePT = Array.from({ length: 7 }, (_, i) => i / 6);
    const springY = 4.45;
    const wAlong = 0.92, wRad = 1.25;
    buildBatchedGroup(arcadeGroupName, () => {
      for (let i = 0; i < arcadePT.length; i++) {
        const t = arcadePT[i], c = curvePt(t), a = curvePt(Math.min(1, t + 0.01)), b = curvePt(Math.max(0, t - 0.01));
        const dx = a.x - b.x, dz = a.z - b.z, L = Math.hypot(dx, dz) || 1;
        const ry = Math.atan2(-dz / L, dx / L);
        const rockY = physics.heightAt(c.x, c.z);
        const bottomY = rockY - 0.75, topY = springY + 0.14;
        const ph = topY - bottomY;
        boxBottom(wAlong, ph, wRad, M.stone, c.x, bottomY, c.z, ry, 3);
        boxBottom(wAlong + 0.28, 0.45, wRad + 0.28, M.paleStone, c.x, bottomY, c.z, ry, 2);
        boxBottom(wAlong + 0.32, 0.24, wRad + 0.28, M.paleStone, c.x, springY - 0.1, c.z, ry, 2);
        physics.addBox(c.x, bottomY, c.z, wAlong, ph, wRad, ry);
        pierRecords.push({ x: c.x, z: c.z, bottomY, topY, rockY });
      }
      for (let i = 0; i < arcadePT.length - 1; i++) {
        const pa = curvePt(arcadePT[i]), pb = curvePt(arcadePT[i + 1]);
        const dx = pb.x - pa.x, dz = pb.z - pa.z, spanAll = Math.hypot(dx, dz);
        const ux = dx / spanAll, uz = dz / spanAll;
        const inset = wAlong * 0.5;
        const x0 = pa.x + ux * inset, z0 = pa.z + uz * inset, x1 = pb.x - ux * inset, z1 = pb.z - uz * inset;
        const L = Math.hypot(x1 - x0, z1 - z0);
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const ry = Math.atan2(-(z1 - z0), x1 - x0);
        const rise = L / 2; // true semicircular round arch
        const curve = roundArchCurve(L, rise, 28);
        B.put(sweepArch(curve, wRad * 0.92, 0.40), M.paleStone, compose(mx, springY, mz, ry));
        B.put(sweepArch(roundArchCurve(L + 0.34, rise + 0.17, 28), wRad * 0.96, 0.14), M.trim, compose(mx, springY, mz, ry));
        const nF = 16, spandrelTop = floorBotY + 0.03;
        const yCurveAt = (u) => {
          const targetX = -L / 2 + u * L;
          for (let k = 0; k < curve.length - 1; k++) {
            if (targetX >= curve[k].x && targetX <= curve[k + 1].x) {
              const f = (targetX - curve[k].x) / ((curve[k + 1].x - curve[k].x) || 1e-6);
              return curve[k].y + (curve[k + 1].y - curve[k].y) * f;
            }
          }
          return 0;
        };
        for (let k = 0; k < nF; k++) {
          const u = (k + 0.5) / nF;
          const bx = x0 + (x1 - x0) * u, bz = z0 + (z1 - z0) * u;
          const yb = springY + yCurveAt(u) + 0.18;
          const hh = spandrelTop - yb;
          if (hh > 0.05) box((L / nF) + 0.04, hh, wRad * 0.86, M.stone, bx, yb + hh / 2, bz, ry);
        }
        bayRecords.push({
          x0, z0, x1, z1, springY, crownY: springY + rise, clearSpan: L, archRise: rise,
          soffitY: floorBotY, outerTopY: springY + rise + 0.31, arch: 'semicircular',
        });
      }
    });

    details.supportArcades.push({
      id: 'principal-round-arcade', kind: 'round', shape: 'round-arch', curved: true, continuous: true,
      bayCount: bayRecords.length, springY, deckY: floorY, groupName: arcadeGroupName,
      piers: pierRecords, bays: bayRecords,
    });

    // Curved gallery floor, slender colonnade, pointed gallery arches and concave curved slate roof canopy.
    buildBatchedGroup('PrincipalCurvedHall', (group) => {
      group.userData.curved = true;
      group.userData.curveSag = curveSag;
      group.userData.bayCount = 8;
      group.userData.curvePoints = pT.map((t) => { const c = curvePt(t); return [c.x, c.z]; });
      const segT = 56;
      for (let i = 0; i < segT; i++) {
        const t0 = i / segT, t1 = (i + 1) / segT;
        const ia0 = curveQ(t0, inOff), ia1 = curveQ(t1, inOff), oa0 = curveQ(t0, outOff), oa1 = curveQ(t1, outOff);
        const yT = floorTopY, yB = floorBotY;
        const A = new V3(ia0.x, yT, ia0.z), Bv = new V3(ia1.x, yT, ia1.z), Cv = new V3(oa1.x, yT, oa1.z), D = new V3(oa0.x, yT, oa0.z);
        orientedQuad(A, Bv, Cv, D, new V3(0, 1, 0), M.paving);
        orientedQuad(new V3(ia0.x, yB, ia0.z), new V3(oa0.x, yB, oa0.z), new V3(oa1.x, yB, oa1.z), new V3(ia1.x, yB, ia1.z), new V3(0, -1, 0), M.stone);
        const N = curveNormal((t0 + t1) / 2);
        orientedQuad(new V3(ia0.x, yB, ia0.z), new V3(ia1.x, yB, ia1.z), Bv, A, N.clone().negate(), M.stone);
        orientedQuad(new V3(oa0.x, yB, oa0.z), D, Cv, new V3(oa1.x, yB, oa1.z), N, M.stone);
      }

      for (let i = 0; i < 8; i++) {
        const t0 = i / 8, t1 = (i + 1) / 8;
        const a0 = curveQ(t0, -1.99), a1 = curveQ(t1, -1.99);
        const mx = (a0.x + a1.x) / 2, mz = (a0.z + a1.z) / 2;
        const dx = a1.x - a0.x, dz = a1.z - a0.z, len = Math.hypot(dx, dz);
        const ry = Math.atan2(-dz, dx);
        physics.addPlatformRect(mx, floorY, mz, len + 0.65, 5.5, ry);
        addFootRect(mx, mz, len + 1.2, 6.4, ry);
      }

      for (let i = 0; i < colPts.length; i++) {
        const p = colPts[i];
        elvenColumn(p.x, floorY, p.z, 4.75, 0.28, true);
        if (i < colPts.length - 1) {
          const q = colPts[i + 1];
          archBetween(p.x, p.z, q.x, q.z, floorY + 4.4, 1.25, 0.5, 0.25, M.paleStone);
        }
      }

      // Outer curved Celtic rail segments with a wide central bridge landing opening.
      for (let i = 0; i < 8; i++) {
        if (i === 3 || i === 4) continue;
        const a = curveQ(i / 8, 0.4), b = curveQ((i + 1) / 8, 0.4);
        celticRailing(a.x, a.z, b.x, b.z, floorY, 1.05, true);
      }

      const rOff = -2.05, oEave = 1.15, iEave = -5.25, yRidge = 17.2, yEaveO = 14.05, yEaveI = 13.95;
      const profile = (u, yEave) => yEave + (yRidge - yEave) * Math.pow(1 - u, 1.48) + 0.32 * Math.pow(u, 5);
      const nU = 12, nS = 64;
      for (let j = 0; j < nS; j++) {
        const t0 = j / nS, t1 = (j + 1) / nS;
        for (const [eOff, yEave] of [[oEave, yEaveO], [iEave, yEaveI]]) {
          for (let k = 0; k < nU; k++) {
            const u0 = k / nU, u1 = (k + 1) / nU;
            const pA = curveQ(t0, rOff + (eOff - rOff) * u0), pB = curveQ(t1, rOff + (eOff - rOff) * u0);
            const pC = curveQ(t1, rOff + (eOff - rOff) * u1), pD = curveQ(t0, rOff + (eOff - rOff) * u1);
            const A = new V3(pA.x, profile(u0, yEave), pA.z), Bv = new V3(pB.x, profile(u0, yEave), pB.z);
            const Cv = new V3(pC.x, profile(u1, yEave), pC.z), D = new V3(pD.x, profile(u1, yEave), pD.z);
            orientedQuad(A, Bv, Cv, D, new V3(0, 1, 0), M.roof);
            const dn = 0.14;
            orientedQuad(new V3(A.x, A.y - dn, A.z), new V3(D.x, D.y - dn, D.z), new V3(Cv.x, Cv.y - dn, Cv.z), new V3(Bv.x, Bv.y - dn, Bv.z), new V3(0, -1, 0), M.darkWood);
          }
        }
        // Ridge cap and cresting rings following the curve
        const g0 = curveQ(t0, rOff), g1 = curveQ(t1, rOff);
        slabBetween(g0.x, yRidge + 0.05, g0.z, g1.x, yRidge + 0.05, g1.z, 0.42, 0.3, M.darkTrim, 2);
        if (j % 2 === 0) B.put(new THREE.TorusGeometry(0.25, 0.05, 6, 16, Math.PI * 1.65), M.roofCopper, compose(g0.x, yRidge + 0.32, g0.z, Math.atan2(-(g1.z - g0.z), g1.x - g0.x) + Math.PI / 2));
      }
      // Exposed curved rafters under both slopes
      for (let j = 0; j <= 32; j++) {
        const t = j / 32;
        for (const [eOff, yEave] of [[oEave, yEaveO], [iEave, yEaveI]]) {
          for (let k = 0; k < 8; k++) {
            const u0 = k / 8, u1 = (k + 1) / 8;
            const a = curveQ(t, rOff + (eOff - rOff) * u0), b = curveQ(t, rOff + (eOff - rOff) * u1);
            slabBetween(a.x, profile(u0, yEave) - 0.22, a.z, b.x, profile(u1, yEave) - 0.22, b.z, 0.11, 0.14, M.darkWood, 2);
          }
        }
      }
      for (const t of [0, 1]) {
        const e = curveQ(t, rOff);
        B.put(new THREE.ConeGeometry(0.36, 1.6, 8), M.roofCopper, compose(e.x, yRidge + 1.0, e.z));
        B.put(new THREE.ConeGeometry(0.12, 1.2, 6), M.gold, compose(e.x, yRidge + 2.1, e.z));
      }
    });
  }

  // =====================================================================
  // 5. ELVEN TOWER — statue base, bedroom, open lantern and stepped spire
  // =====================================================================
  Object.assign(details, buildElvenTower({ scene, M, physics, compose, box, boxBottom, cyl, wallRun, stairs, highDeck, celticRailing, bookshelf, lampPost, octSpire, elvenStatue, archBetween, bench, addFootRect, terrace, carvedColumn: carvedTreeColumn }));

  // =====================================================================
  // 5B. STEPPED UPHILL REAR HALLS & NARROW POINTED TOWER CROWNS
  // =====================================================================
  {
    const hallSpecs = [
      { floorY: 14.0, x: 19.6, z: -39.0, w: 7.0, d: 6.4, wallH: 4.2, rise: 5.0, rotY: Math.PI / 2, dormers: 1 },
      { floorY: 16.2, x: 19.6, z: -45.5, w: 6.8, d: 6.0, wallH: 4.4, rise: 5.2, rotY: 0, dormers: 1 },
      { floorY: 18.0, x: -12.5, z: -49.0, w: 8.0, d: 5.8, wallH: 4.5, rise: 5.4, rotY: 0.16, dormers: 2 },
    ];
    details.rearHallLevels = hallSpecs.map((h) => h.floorY);
    details.rearHalls = hallSpecs.map((h, i) => ({ floorY: h.floorY, x: h.x, z: h.z, w: h.w, d: h.d, groupName: `RearHall:${i}` }));

    hallSpecs.forEach((h, i) => {
      buildBatchedGroup(`RearHall:${i}`, () => {
        box(h.w, 0.6, h.d, M.paving, h.x, h.floorY - 0.3, h.z, 0, 0, 0, 4);
        box(h.w + 0.25, 0.14, h.d + 0.25, M.paleStone, h.x, h.floorY - 0.05, h.z, 0, 0, 0, 3);
        const win = [{ from: 0, to: 1, type: 'windows', count: 2, sill: 1.05, winH: 2.5 }];
        wallRun(h.x - h.w / 2, h.z - h.d / 2, h.x + h.w / 2, h.z - h.d / 2, h.floorY, h.wallH, 0.65, win);
        wallRun(h.x - h.w / 2, h.z + h.d / 2, h.x + h.w / 2, h.z + h.d / 2, h.floorY, h.wallH, 0.65, win);
        wallRun(h.x - h.w / 2, h.z - h.d / 2, h.x - h.w / 2, h.z + h.d / 2, h.floorY, h.wallH, 0.65, win);
        wallRun(h.x + h.w / 2, h.z - h.d / 2, h.x + h.w / 2, h.z + h.d / 2, h.floorY, h.wallH, 0.65, win);
        elvenRoof(h.x, h.floorY + h.wallH, h.z, h.w + 0.3, h.d + 0.5, h.rise, 1.25, h.rotY, { dormers: h.dormers, gableWall: true });
        // Slender lancet window hoods on gable faces
        for (const s of [-1, 1]) {
          const [lx, lz] = localToWorld(h.x, h.z, h.rotY, 0, s * (h.d / 2 + 0.42));
          archBetween(lx - Math.cos(h.rotY) * 0.7, lz + Math.sin(h.rotY) * 0.7, lx + Math.cos(h.rotY) * 0.7, lz - Math.sin(h.rotY) * 0.7, h.floorY + h.wallH + 1.1, 1.35, 0.24, 0.14, M.paleStone);
        }
      });
      physics.addPlatformRect(h.x, h.floorY, h.z, h.w, h.d);
      addFootRect(h.x, h.z, h.w + 1.2, h.d + 1.2);

      // Open masonry pier substructure down to sampled rock (no solid foundation monolith).
      const ring = [[-0.4, -0.4], [0, -0.4], [0.4, -0.4], [0.4, 0], [0.4, 0.4], [0, 0.4], [-0.4, 0.4], [-0.4, 0]];
      const tops = [];
      for (const [ox, oz] of ring) {
        const px = h.x + ox * h.w, pz = h.z + oz * h.d;
        const rock = physics.heightAt(px, pz);
        const bY = rock - 0.75, tY = h.floorY - 0.58;
        tops.push({ x: px, z: pz, rock });
        if (tY - bY > 0.5 && waterSurfaceAt(px, pz) === null) {
          boxBottom(1.05, tY - bY, 1.05, M.stone, px, bY, pz, 0, 3);
          physics.addBox(px, bY, pz, 1.05, tY - bY - 0.05, 1.05);
          boxBottom(1.32, 0.26, 1.32, M.paleStone, px, tY - 0.26, pz, 0, 2);
        }
      }
      for (let k = 0; k < tops.length; k++) {
        const a = tops[k], b = tops[(k + 1) % tops.length];
        const ySpring = Math.max(a.rock, b.rock) + 0.9;
        const yTop = h.floorY - 0.75;
        if (yTop - ySpring > 2.4) {
          archBetween(a.x, a.z, b.x, b.z, ySpring, Math.min(1.8, yTop - ySpring - 0.6), 0.85, 0.3, M.stone);
        }
      }
    });

    const turretSpecs = [
      { x: 23.4, z: -45.5, spireBase: 23.0, R: 1.65, H: 9.0 },
      { x: -18.0, z: -49.4, spireBase: 24.5, R: 1.6, H: 9.4 },
    ];
    turretSpecs.forEach((t, i) => {
      const rock = physics.heightAt(t.x, t.z);
      const bY = rock - 0.85;
      buildBatchedGroup(`NarrowTowerCrown:${i}`, () => {
        cyl(t.R, t.R * 1.08, t.spireBase - bY, M.stone, t.x, bY, t.z, 16, 3);
        cyl(t.R * 1.16, t.R * 1.12, 0.55, M.paleStone, t.x, t.spireBase - 0.55, t.z, 16, 2);
        octSpire(t.x, t.spireBase, t.z, t.R * 1.08, t.H);
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          const wx = t.x + Math.cos(a) * (t.R + 0.02), wz = t.z + Math.sin(a) * (t.R + 0.02);
          box(0.28, 2.2, 0.16, M.darkWood, wx, t.spireBase - 4.2, wz, -a + Math.PI / 2);
          archBetween(wx - Math.sin(a) * 0.2, wz - Math.cos(a) * 0.2, wx + Math.sin(a) * 0.2, wz + Math.cos(a) * 0.2, t.spireBase - 2.0, 0.45, 0.2, 0.1, M.paleStone);
        }
      });
      physics.addCylinder(t.x, t.z, t.R * 1.04, bY, t.spireBase);
      addFootCircle(t.x, t.z, t.R + 1.0);
    });
  }

  // =====================================================================
  // 6. COUNCIL RING TERRACE (circle at (4, -37), r=11.5)
  // =====================================================================
  {
    const cx = 4, cz = -37, cy = PAL_Y, R = 7.4;
    details.councilSeats = 8; details.councilDiameter = R * 2;
    const gy = 5.5;
    cyl(R, R + 0.8, cy - gy, M.stone, cx, gy, cz, 40, 4);
    physics.addCylinder(cx, cz, R, gy, cy - 0.48);
    cyl(R + 0.15, R + 0.15, 0.5, M.paving, cx, cy - 0.5, cz, 40, 4);
    physics.addPlatformCircle(cx, cy, cz, R);
    addFootCircle(cx, cz, R + 0.6);

    // Seven curved seats and Elrond's high seat, facing the central plinth
    for (let k = 0; k < 8; k++) {
      const a = -Math.PI / 2 + k * (Math.PI * 2 / 8);
      const sx = cx + Math.cos(a) * 5.4, sz = cz + Math.sin(a) * 5.4;
      const ry = Math.atan2(-Math.cos(a), -Math.sin(a));
      stoneSeat(sx, cy, sz, ry, k === 0);
    }
    const mosaic = new THREE.Mesh(new THREE.CircleGeometry(3.6, 64), M.mosaic);
    mosaic.rotation.x = -Math.PI / 2; mosaic.position.set(cx, cy + 0.018, cz);
    mosaic.receiveShadow = true; scene.add(mosaic);

    // Star mosaic and the small angular Ring plinth
    cyl(0.88, 1.02, 0.18, M.paleStone, cx, cy, cz, 16);
    physics.addPlatformCircle(cx, cy + 0.18, cz, 0.98);
    cyl(0.38, 0.52, 0.62, M.paleStone, cx, cy + 0.18, cz, 8);
    box(0.54, 0.08, 0.54, M.rug, cx, cy + 0.84, cz);
    B.put(new THREE.TorusGeometry(0.19, 0.032, 10, 28), M.gold, compose(cx, cy + 0.95, cz, 0, Math.PI / 2));
    physics.addCylinder(cx, cz, 0.58, cy, cy + 1.1);

    // The council stone floor sits flush on its rock bench; no inner fence separates the seats from the outer screen.

    // Film-observed enclosure: carved screen bays, organic tree columns, statues, open tracery and roots.
    const RScr = 10.8, nScr = 16;
    const keptSeg = new Array(nScr).fill(false), vertexUsed = new Array(nScr).fill(false);
    for (let i = 0; i < nScr; i++) {
      const aMidRaw = ((i + 0.5) / nScr) * Math.PI * 2;
      const aNorm = Math.atan2(Math.sin(aMidRaw), Math.cos(aMidRaw));
      const southGap = Math.abs(aNorm - Math.PI / 2) < 0.34;
      const treeGap = aNorm < -1.85 && aNorm > -2.9;
      if (!southGap && !treeGap) {
        keptSeg[i] = true;
        vertexUsed[i] = true; vertexUsed[(i + 1) % nScr] = true;
      }
    }
    let placedStatues = 0;
    const councilScreenGroup = buildBatchedGroup('CouncilWoodlandScreen', (g) => {
      for (let i = 0; i < nScr; i++) {
        if (!keptSeg[i]) continue;
        const a0 = (i / nScr) * Math.PI * 2, a1 = ((i + 1) / nScr) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * RScr, z0 = cz + Math.sin(a0) * RScr;
        const x1 = cx + Math.cos(a1) * RScr, z1 = cz + Math.sin(a1) * RScr;
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        const L = Math.hypot(x1 - x0, z1 - z0);
        const ry = Math.atan2(-(z1 - z0), x1 - x0);
        const rockMin = Math.min(physics.heightAt(x0, z0), physics.heightAt(x1, z1), physics.heightAt(mx, mz));
        const pBottom = Math.min(rockMin - 0.6, PAL_Y - 0.4);
        boxBottom(L + 0.1, PAL_Y - pBottom, 0.48, M.stone, mx, pBottom, mz, ry, 2.5);
        boxBottom(L + 0.2, 0.12, 0.62, M.paleStone, mx, PAL_Y - 0.1, mz, ry, 2);
        physics.addBox(mx, pBottom, mz, L, PAL_Y + 3.4 - pBottom, 0.3, ry);
        // Open carved tracery: pointed arch head, diamond lattice ribs and trefoil rings (air remains visible).
        archBetween(x0, z0, x1, z1, PAL_Y + 3.35, 1.35, 0.42, 0.2, M.paleStone);
        const ux = (x1 - x0) / L, uz = (z1 - z0) / L;
        for (let k = 0; k < 5; k++) {
          const sA = -L / 2 + (k / 5) * L + 0.12, sB = -L / 2 + ((k + 1) / 5) * L - 0.12;
          const ax = mx + ux * sA, az = mz + uz * sA, bx = mx + ux * sB, bz = mz + uz * sB;
          slabBetween(ax, PAL_Y + 0.85, az, bx, PAL_Y + 2.45, bz, 0.075, 0.07, M.paleStone, 1);
          slabBetween(ax, PAL_Y + 2.45, az, bx, PAL_Y + 0.85, bz, 0.075, 0.07, M.paleStone, 1);
        }
        box(L - 0.4, 0.08, 0.14, M.trim, mx, PAL_Y + 2.48, mz, ry);
        B.put(new THREE.TorusGeometry(0.3, 0.05, 6, 16), M.trim, compose(mx, PAL_Y + 2.95, mz, ry));
      }
      for (let v = 0; v < nScr; v++) {
        if (!vertexUsed[v]) continue;
        const a = (v / nScr) * Math.PI * 2;
        const vx = cx + Math.cos(a) * RScr, vz = cz + Math.sin(a) * RScr;
        const rock = physics.heightAt(vx, vz);
        const bY = Math.min(rock - 0.5, PAL_Y - 0.3);
        boxBottom(0.85, PAL_Y - bY, 0.85, M.stone, vx, bY, vz, -a);
        physics.addBox(vx, bY, vz, 0.85, PAL_Y + 4.8 - bY, 0.85, -a);
        carvedTreeColumn(g, M, { x: vx, y: PAL_Y, z: vz, height: 4.85, radius: 0.22 });
        // Roots grip the rock outside and inside the screen base without crossing the patrol ring.
        for (const dir of [-1, 1]) {
          const r0 = RScr + dir * 0.25, r1 = RScr + dir * (1.4 + (v % 3) * 0.35);
          const pA = new V3(cx + Math.cos(a + 0.03 * dir) * r0, PAL_Y + 0.3, cz + Math.sin(a + 0.03 * dir) * r0);
          const pB = new V3(cx + Math.cos(a + 0.06 * dir) * ((r0 + r1) / 2), PAL_Y - 0.2, cz + Math.sin(a + 0.06 * dir) * ((r0 + r1) / 2));
          const ex = cx + Math.cos(a + 0.09 * dir) * r1, ez = cz + Math.sin(a + 0.09 * dir) * r1;
          const pC = new V3(ex, physics.heightAt(ex, ez) + 0.04, ez);
          B.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([pA, pB, pC]), 8, 0.08, 6, false), M.bark, new THREE.Matrix4());
        }
      }
      for (const seg of [0, 2, 5, 8, 10, 13]) {
        if (!keptSeg[seg]) continue;
        const a = ((seg + 0.5) / nScr) * Math.PI * 2;
        const sx = cx + Math.cos(a) * (RScr - 0.05), sz = cz + Math.sin(a) * (RScr - 0.05);
        const sy = Math.min(PAL_Y, physics.heightAt(sx, sz) + 0.1);
        elvenStatue(sx, sy, sz, Math.atan2(cx - sx, cz - sz), 0.82, placedStatues % 2 === 0, true);
        placedStatues++;
      }
    });
    details.councilScreen = { radius: RScr, bays: keptSeg.filter(Boolean).length, statues: placedStatues, groupName: councilScreenGroup.name };
    addFootCircle(cx, cz, RScr + 1.4);
  }
  addGreatBeech(scene, M, physics, { x: -3, z: -44, height: 14.2 });
  // Woodland trees beside the council screen, placed clear of entrances, patrol loop and rear halls.
  const councilLeafMat = new THREE.MeshStandardMaterial({ map: M.foliage.map, color: 0x9aa874, roughness: 0.92, flatShading: true });
  for (const [tx, tz, sc] of [[-8.2, -31.96, 1.0], [-0.88, -49.25, 0.92], [15.25, -30.1, 0.88]]) {
    const gy = physics.heightAt(tx, tz);
    cyl(0.28 * sc, 0.52 * sc, 6.6 * sc, M.bark, tx, gy - 0.2, tz, 10, 2);
    physics.addCylinder(tx, tz, 0.46 * sc, gy, gy + 6.6 * sc);
    for (let b = 0; b < 5; b++) {
      const ba = (b / 5) * Math.PI * 2 + 0.4;
      const bx = tx + Math.cos(ba) * 2.1 * sc, bz = tz + Math.sin(ba) * 2.1 * sc;
      slabBetween(tx, gy + 4.8 * sc, tz, bx, gy + 7.6 * sc, bz, 0.2, 0.2, M.bark, 1);
      B.put(new THREE.IcosahedronGeometry(2.2 * sc, 1), councilLeafMat, compose(bx, gy + 8.1 * sc, bz, ba, 0.2, 0, 1, 0.82, 1));
    }
    B.put(new THREE.IcosahedronGeometry(2.6 * sc, 1), councilLeafMat, compose(tx, gy + 9.4 * sc, tz, 0.7, 0.1, 0, 1, 0.85, 1));
    addFootCircle(tx, tz, 1.8);
  }

  // =====================================================================
  // 7. LONG ARCHED SKY GALLERY (Viaduct) from Great Hall east door across ravine
  // =====================================================================
  {
    const xA = 19.5, xB = 50.0, zc = -12, w = 6.4;
    const len = xB - xA, cx = (xA + xB) / 2;
    box(len, 0.65, w, M.paving, cx, PAL_Y - 0.32, zc, 0, 0, 0, 4);
    box(len + 0.4, 0.2, w + 0.4, M.paleStone, cx, PAL_Y - 0.6, zc);
    physics.addPlatformRect(cx, PAL_Y, zc, len, w);
    addFootRect(cx, zc, len + 2, w + 2);

    // Open bank-to-bank ravine span: piers stand on rock outside the east ravine water/fall corridor.
    // The single high arch spans cleanly over the Bruinen tributary falls and plunge pools far below.
    const spanXA = 28.8, spanXB = 49.8;
    const viaductPierPts = [];
    for (const px of [spanXA, spanXB]) {
      for (const pz of [-14.2, -9.8]) {
        const rock = physics.heightAt(px, pz);
        const bY = rock - 0.85, topY = PAL_Y - 0.78;
        const h = topY - bY;
        if (h > 0.5) {
          boxBottom(1.35, h, 1.35, M.stone, px, bY, pz, 0, 3);
          boxBottom(1.7, 0.3, 1.7, M.paleStone, px, topY - 0.3, pz, 0, 2);
          physics.addBox(px, bY, pz, 1.35, h, 1.35);
          details.bridgePiers.push({ x: px, z: pz, bottomY: bY, topY, bridge: 'East ravine sky gallery' });
          viaductPierPts.push({ x: px, z: pz });
        }
      }
      box(1.8, 0.7, w, M.stone, px, PAL_Y - 0.82, zc, 0, 0, 0, 3);
    }
    {
      const a = spanXA + 0.7, b = spanXB - 0.7, spanL = b - a;
      const ySpring = -7.0, archH = 11.2; // crown ~4.2m, deck soffit ~7.35m; ravine water lies ~50m below
      const curve = archCurve(spanL, archH, 22);
      B.put(sweepArch(curve, w - 0.45, 0.78), M.stone, compose((a + b) / 2, ySpring, zc, 0));
      for (const sideZ of [zc - w / 2 + 0.45, zc + w / 2 - 0.45]) {
        const nF = 20;
        for (let k = 0; k < nF; k++) {
          const u = (k + 0.5) / nF, lx0 = -spanL / 2 + u * spanL;
          let cy = 0;
          for (let j = 0; j < curve.length - 1; j++) {
            if (lx0 >= curve[j].x && lx0 <= curve[j + 1].x) {
              const f = (lx0 - curve[j].x) / ((curve[j + 1].x - curve[j].x) || 1e-6);
              cy = curve[j].y + (curve[j + 1].y - curve[j].y) * f;
              break;
            }
          }
          const yb = ySpring + cy + 0.35, yt = PAL_Y - 0.55;
          if (yt > yb) box(spanL / nF + 0.03, yt - yb, 0.65, M.stone, a + (b - a) * u, (yb + yt) / 2, sideZ);
        }
      }
      details.supportArcades.push({
        id: 'east-ravine-sky-gallery', kind: 'pointed', curved: false, bayCount: 1, continuous: true,
        springY: ySpring, deckY: PAL_Y, groupName: null,
        piers: viaductPierPts.map((p) => {
          const rockY = physics.heightAt(p.x, p.z);
          return { ...p, rockY, bottomY: rockY - 0.85, topY: PAL_Y - 0.78 };
        }),
        bays: [{ x0: a, z0: zc, x1: b, z1: zc, springY: ySpring, crownY: ySpring + archH }],
      });
    }
    // Rock-socketed plinths on the west spur portion where rock already reaches deck height.
    for (const px of [21.8, 24.8, 27.0]) {
      for (const pz of [-14.4, -9.6]) {
        const rock = physics.heightAt(px, pz), tY = PAL_Y - 0.68;
        if (tY - (rock - 0.5) > 0.35) {
          boxBottom(0.9, tY - rock + 0.5, 0.9, M.stone, px, rock - 0.5, pz, 0, 3);
        }
      }
    }

    // Gallery colonnade with filigree arches & Celtic railings
    const nBays = 10, bayW = 3.0;
    for (let i = 0; i <= nBays; i++) {
      const x = 20.5 + i * bayW;
      if (x > 49.8) break;
      elvenColumn(x, PAL_Y, -14.8, 4.6, 0.28, true);
      elvenColumn(x, PAL_Y, -9.2, 4.6, 0.28, true);
      if (i < nBays) {
        archBetween(x, -14.8, x + bayW, -14.8, PAL_Y + 4.6, 1.15, 0.5, 0.24, M.paleStone);
        archBetween(x, -9.2, x + bayW, -9.2, PAL_Y + 4.6, 1.15, 0.5, 0.24, M.paleStone);
      }
    }
    // Celtic interlace railings along both sides (with south gap at x∈[24,30] to East Palace Terrace)
    celticRailing(20.5, -14.8, 50.2, -14.8, PAL_Y, 1.1);
    celticRailing(20.5, -9.2, 24, -9.2, PAL_Y, 1.1);
    celticRailing(30, -9.2, 50.2, -9.2, PAL_Y, 1.1);

    // Long steep roof running along X (ridge along local Z rotated by PI/2)
    elvenRoof(cx, PAL_Y + 6.0, zc, 7.6, len + 0.5, 2.8, 1.2, Math.PI / 2, { gableWall: false, dormers: 6 });

    // East end stairs down to East Forest Terrace y=6.0 on rock-founded piers
    stairs(50.0, -12, PAL_Y, 58.5, -12, 6.0, 4.8, true, true);

    // Palace East Terrace platform connecting viaduct south gap to River Bridge & path
    terrace(28, PAL_Y, -3.5, 9.0, 11.0, 0.9); // x∈[23.5,32.5], z∈[-9,2]
    celticRailing(23.6, -3.0, 23.6, 1.5, PAL_Y, 1.1); // small inner rail leaving walking corridor
    lampPost(31.5, PAL_Y, -7.5);
  }

  // =====================================================================
  // 8. EAST FOREST TERRACE, FELLOWSHIP RIVER BRIDGE, FORGE & BRIDGE GAZEBO
  // =====================================================================
  {
    // Four upper paving sections leave a real opening for the lower forge; west strip ends at x=50 for the stair head.
    terrace(48.5, 6.0, 2.0, 3.0, 40.0, 0.6);
    terrace(68.5, 6.0, 2.0, 3.0, 40.0, 0.6);
    terrace(60.0, 6.0, -13.0, 14.0, 10.0, 0.6);
    terrace(60.0, 6.0, 14.0, 14.0, 16.0, 0.6);
    terrace(60.0, 2.2, -1.0, 14.0, 14.0, 0.5);
    stairs(50.0, 2.0, 6.0, 58.0, 2.0, 2.2, 3.2, true, true);
    celticRailing(70, -17.6, 70, 21.6, 6.0);
    celticRailing(47.5, 21.8, 70, 21.8, 6.0);
    // South overlook stays on its rock promontory; no rim spur projects masonry piers into the Bruinen channel.

    // Fellowship River Bridge crossing east ravine at z=4 in one clear bank-to-bank arch (no pier in ravine water).
    stoneBridge(EAST_BRIDGE_A, EAST_BRIDGE_B, 6.2, 2, { name: 'Fellowship ravine bridge', springDrop: 8.0, archH: 5.5 });
    lampPost(32, PAL_Y, 0.4);
    lampPost(48.5, 6.0, 7.8);

    // --- ELVEN FORGE & ARMOURY — a lower, rock-recessed working court ---
    {
      const fx = 60, fz = -1, fy = 2.2;
      details.forgeFloorY = fy;
      addFootRect(fx, fz, 15, 13);
      // Open columned pavilion with stone roof & chimney
      for (const [px, pz] of [[-6, -5], [0, -5], [6, -5], [-6, 0], [6, 0], [-6, 5], [0, 5], [6, 5]]) {
        elvenColumn(fx + px, fy, fz + pz, 5.2, 0.38, true);
      }
      // Perimeter arches
      archBetween(fx - 6, fz - 5, fx, fz - 5, fy + 5.2, 1.4, 0.55, 0.3);
      archBetween(fx, fz - 5, fx + 6, fz - 5, fy + 5.2, 1.4, 0.55, 0.3);
      archBetween(fx - 6, fz + 5, fx, fz + 5, fy + 5.2, 1.4, 0.55, 0.3);
      archBetween(fx, fz + 5, fx + 6, fz + 5, fy + 5.2, 1.4, 0.55, 0.3);
      addForgeRockwork(scene, M, physics, { x: fx, y: fy, z: fz });

      // Forge hearth & chimney hood on north side
      solidBox(4.4, 2.2, 1.6, M.hearth, fx, fy, fz - 4.4);
      box(5.2, 0.3, 2.2, M.paleStone, fx, fy + 2.3, fz - 4.2);
      box(3.4, 3.6, 1.8, M.stone, fx, fy + 4.4, fz - 4.8);
      box(1.4, 3.6, 1.3, M.stone, fx, fy + 5.7, fz - 4.8);
      const coal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.3, 1.1), new THREE.MeshStandardMaterial({ color: 0xd9632c, emissive: 0x7a2408, roughness: 0.9 }));
      coal.position.set(fx, fy + 1.55, fz - 4.2);
      scene.add(coal);
      forgeLight = new THREE.PointLight(0xff8c3a, 9, 20, 1.6);
      forgeLight.position.set(fx, fy + 2.8, fz - 3.4);
      scene.add(forgeLight);
      // Forge flame tongues
      const fMat = new THREE.MeshStandardMaterial({ color: 0xe8ad58, emissive: 0xbb5d17, emissiveIntensity: 0.20, roughness: 0.8 });
      for (let i = 0; i < 4; i++) {
        const fm = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.95 + (i % 2) * 0.3, 6), fMat);
        fm.position.set(fx - 1.1 + i * 0.75, fy + 2.0, fz - 4.1);
        scene.add(fm);
        forgeFlames.push(fm);
      }

      // Anvil on wooden stump (smith NPC hammers here)
      const ax = 57.8, az = -0.5;
      cyl(0.55, 0.68, 0.62, M.darkWood, ax, fy, az, 10);
      box(1.15, 0.32, 0.48, M.iron, ax, fy + 0.78, az);
      box(0.5, 0.22, 0.28, M.iron, ax + 0.7, fy + 0.78, az); // horn
      physics.addBox(ax, fy, az, 1.4, 1.05, 0.8);

      // Bellows & water quench trough
      box(1.8, 0.5, 0.8, M.wood, fx - 3.6, fy + 0.45, fz - 3.8);
      solidBox(2.0, 0.65, 1.1, M.darkWood, 55.0, fy, -3.6);
      const qMat = makeWaterMaterial(true);
      waterUniforms.push(qMat.uniforms);
      const qw = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), qMat);
      qw.rotation.x = -Math.PI / 2; qw.position.set(55.0, fy + 0.66, -3.6);
      scene.add(qw);

      const grindX = 63.0, grindZ = 2.8;
      B.put(new THREE.CylinderGeometry(0.64, 0.64, 0.18, 32), M.iron, compose(grindX, fy + 0.94, grindZ, 0, 0, Math.PI / 2));
      B.put(new THREE.TorusGeometry(0.64, 0.035, 8, 32), M.trim, compose(grindX - 0.11, fy + 0.94, grindZ, Math.PI / 2));
      box(0.16, 0.76, 0.68, M.wood, grindX, fy + 0.38, grindZ);
      box(1.10, 0.13, 0.86, M.darkWood, grindX, fy + 0.07, grindZ);
      cyl(0.024, 0.024, 0.48, M.wood, grindX - 0.25, fy + 0.94, grindZ, 10, 1);
      physics.addBox(grindX, fy, grindZ, 1.15, 1.20, 0.95);

      // Weapon racks along east side: swords, spears, shields
      const rackX = 65.2;
      for (const rz of [-3.0, 0.8]) {
        box(0.4, 1.8, 3.2, M.darkWood, rackX, fy + 0.9, rz);
        physics.addBox(rackX, fy, rz, 0.5, 2.0, 3.3);
        for (let i = 0; i < 5; i++) {
          const zz = rz - 1.2 + i * 0.6;
          box(0.06, 1.3, 0.05, M.silver, rackX - 0.26, fy + 1.0, zz, 0, 0, 0.08); // blade
          box(0.3, 0.05, 0.06, M.gold, rackX - 0.26, fy + 0.42, zz, 0, 0, 0.08); // crossguard
          // Round elven shield alternate
          if (i % 2 === 0) {
            B.put(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 16), M.wood, compose(rackX - 0.36, fy + 1.2, zz + 0.2, 0, 0, Math.PI / 2));
            B.put(new THREE.SphereGeometry(0.1, 8, 6), M.gold, compose(rackX - 0.42, fy + 1.2, zz + 0.2));
          }
        }
      }
      // Spears leaning along south-west rack
      for (let i = 0; i < 5; i++) {
        const sx = 62.5 + i * 0.42;
        B.put(cylGeo(0.025, 0.025, 2.9, 5), M.wood, compose(sx, fy + 1.45, 4.2, 0, 0.15, 0));
        B.put(new THREE.ConeGeometry(0.07, 0.3, 4), M.silver, compose(sx, fy + 2.95, 4.02));
      }
      // Two armour stands (breastplate + helm)
      for (const [ux, uz] of [[55.2, -2.7], [58.2, -2.8]]) {
        cyl(0.35, 0.4, 0.12, M.wood, ux, fy, uz, 8);
        cyl(0.24, 0.2, 0.68, M.silver, ux, fy + 0.7, uz, 10);
        B.put(new THREE.SphereGeometry(0.2, 10, 8), M.silver, compose(ux, fy + 1.62, uz));
      }
      lampPost(52.5, fy, -6.5);
      bannerHang(64, fy + 5.0, -5.2, 0, 1.3, 2.8);
    }

    // --- ARWEN'S BRIDGE GAZEBO (LEGO bridge gazebo / Aragorn & Arwen scene) at (54, y=6, z=14) ---
    {
      const gx = 54, gz = 14, R = 3.8, gy = 6.0;
      addFootCircle(gx, gz, R + 0.6);
      cyl(R + 0.25, R + 0.4, 0.3, M.paving, gx, gy - 0.3, gz, 32);
      physics.addPlatformCircle(gx, gy, gz, R + 0.2);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + 0.3;
        elvenColumn(gx + Math.cos(a) * 3.1, gy, gz + Math.sin(a) * 3.1, 4.4, 0.22, true);
      }
      bellCupola(gx, gy + 4.4, gz, 4.2, 2.9, M.roof);
      for (let i = 0; i < 20; i++) {
        const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2;
        let am = (a0 + a1) / 2; if (am > Math.PI) am -= Math.PI * 2;
        if (am < -1.5 && am > -2.8) continue;
        celticRailing(gx + Math.cos(a0) * 3.4, gz + Math.sin(a0) * 3.4, gx + Math.cos(a1) * 3.4, gz + Math.sin(a1) * 3.4, gy, 1.0);
      }
      bench(gx + 1.3, gy, gz + 1.5, -0.7, 1.8);
      lampPost(gx - 3.6, gy, gz - 3.1);
      bannerHang(gx, gy + 4.4, gz + 3.3, Math.PI, 1.0, 2.0);
    }
  }

  // =====================================================================
  // 9. WATERFALLS & RIVER — all graph-driven water is built in buildLandscape
  // via buildWaterNetwork (src/water.js) and exposed as landscape.water.
  // Fountain basin and forge quench water props above keep their local plumbing.
  // =====================================================================

  // =====================================================================
  // 8B. BOOK-LED SPACES — reuse world terrace/deck/wall/roof/stair helpers before geology/forest placement
  // =====================================================================
  const bookBuild = buildBookInteriors(scene, M, physics, {
    compose, box, boxBottom, cyl, solidBox, slabBetween, orientedQuad, archBetween, elvenColumn, railing,
    celticRailing, terrace, highDeck, stairs, elvenRoof, wallRun, colonnade, lampPost, bannerHang, elvenStatue,
    bench, bookshelf, stoneSeat, addFootRect, addFootCircle, buildBatchedGroup, carvedTreeColumn,
    put: (geo, mat, matrix) => B.put(geo, mat, matrix),
    addBookFlame: (mesh) => fireMeshes.push(mesh),
    addBookFireLight: (light) => extraFireLights.push(light),
  });
  details.bookRooms = bookBuild.rooms;
  Object.assign(details, bookBuild.meta);

  landscape.populateForest(clearOfBuildings);

  // Falling golden-green leaves on layer 2
  const LEAF_N = 64;
  const leafMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 0.14), new THREE.MeshBasicMaterial({ color: 0xc4a653, side: THREE.DoubleSide }), LEAF_N);
  leafMesh.layers.set(2);
  leafMesh.frustumCulled = false;
  scene.add(leafMesh);
  const leafData = [];
  for (let i = 0; i < LEAF_N; i++) {
    leafData.push({ x: (sr(i * 1.7) - 0.5) * 110, y: 5 + sr(i * 2.9) * 32, z: -50 + sr(i * 5.1) * 110, phase: sr(i * 8.3) * 20, speed: 0.5 + sr(i * 4.7) * 0.6 });
  }

  B.build();

  const dummy = new THREE.Object3D();
  let mordorLightTimer = 0;
  const activePoolTargets = [];
  const update = (t, dt, playerPos, camera, state = null) => {
    const bird = !!(state && state.birdMode);
    mordorTerrain.update(t, dt, camera ? camera.position : playerPos);
    mordorOuterWorks.update(t, dt, playerPos, bird, null);
    mordorFortresses.update(t, dt, playerPos, bird);
    minasTirith.update(t, dt, playerPos, bird);
    mordorLightTimer -= dt;
    if (mordorLightTimer <= 0) {
      mordorLightTimer = 0.4;
      const nearest = [];
      for (const c of mordorLightCandidates) {
        const dx = c.x - playerPos.x, dz = c.z - playerPos.z, dy = (c.y - playerPos.y) * 0.6;
        const d2 = dx * dx + dz * dz + dy * dy;
        if (nearest.length < 4) {
          nearest.push({ c, d2 });
          nearest.sort((a, b) => a.d2 - b.d2);
        } else if (d2 < nearest[3].d2) {
          nearest[3] = { c, d2 };
          nearest.sort((a, b) => a.d2 - b.d2);
        }
      }
      activePoolTargets.length = 0;
      for (const n of nearest) activePoolTargets.push(n.c);
      for (let i = 0; i < mordorLightPool.length; i++) {
        const pl = mordorLightPool[i], c = activePoolTargets[i];
        if (!c) { pl.intensity = 0; continue; }
        pl.position.set(c.x, c.y, c.z);
        pl.color.setHex(c.color || 0xff8433);
        pl.distance = Math.max(55, (c.range || 46) * 1.4);
        pl.userData.baseIntensity = (c.intensity ?? 16) * 3.2;
      }
    }
    for (let i = 0; i < mordorLightPool.length; i++) {
      const pl = mordorLightPool[i];
      const base = pl.userData.baseIntensity || 0;
      pl.intensity = base * (0.9 + 0.08 * Math.sin(t * 11.3 + i * 2.7) + 0.04 * Math.cos(t * 19.1 + i));
    }
    for (const u of waterUniforms) {
      u.uTime.value = t;
      u.uPlayer.value.set(playerPos.x, playerPos.z);
    }
    if (fireLight) fireLight.intensity = 6.5 + Math.sin(t * 13) * 1.2 + Math.cos(t * 23) * 0.8;
    for (const l of extraFireLights) {
      const b = l.userData.baseIntensity || 5.2;
      l.intensity = b * (0.92 + 0.08 * Math.sin(t * 11.3 + l.position.x) + 0.05 * Math.cos(t * 17.1));
    }
    if (forgeLight) forgeLight.intensity = 9 + Math.sin(t * 17) * 1.6;
    for (let i = 0; i < fireMeshes.length; i++) {
      fireMeshes[i].scale.y = 0.88 + 0.2 * Math.sin(t * 9 + i * 1.7) + 0.1 * Math.cos(t * 17 + i);
      fireMeshes[i].rotation.y = t * 0.8 + i;
    }
    for (let i = 0; i < forgeFlames.length; i++) {
      forgeFlames[i].scale.y = 0.85 + 0.25 * Math.sin(t * 12 + i * 2.1);
    }
    for (let i = 0; i < LEAF_N; i++) {
      const L = leafData[i];
      const yy = ((L.y - t * L.speed) % 38 + 38) % 38 + 4;
      dummy.position.set(L.x + Math.sin(t * 0.6 + L.phase) * 3, yy, L.z + Math.cos(t * 0.5 + L.phase) * 2.5);
      dummy.rotation.set(t * 1.2 + L.phase, t * 0.8 + L.phase, Math.sin(t + L.phase));
      dummy.updateMatrix();
      leafMesh.setMatrixAt(i, dummy.matrix);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    landscape.update(t, dt, playerPos, camera);
  };

  const interactables = [
    { id: 'ring', kind: 'ring', pos: new V3(4, PAL_Y + 1.2, -37), radius: 3.2, label: 'Inspect the One Ring · 查看魔戒' },
    { id: 'narsil', kind: 'narsil', pos: new V3(14.5, 13.6, -17.5), radius: 3.2, label: 'Inspect the Shards of Narsil · 查看纳熙尔碎片' },
    { id: 'forge', kind: 'forge', pos: new V3(57.8, 3.4, -0.5), radius: 3.0, label: 'Inspect the Elven Forge · 查看精灵锻造坊' },
    ...(mordorOuterWorks.interactables || []),
    ...(mordorFortresses.interactables || []),
    ...(minasTirith.interactables || []),
  ];

  return {
    update, clearOfBuildings, zones: ZONES, interactables, landscape, details,
    gondor: minasTirith,
    mordor: {
      terrain: mordorTerrain,
      outerWorks: mordorOuterWorks,
      fortresses: mordorFortresses,
      materials: mordorMats,
      lightPool: mordorLightPool,
    },
  };
}
