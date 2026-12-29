// Minas Tirith / Gondor zone cards (data-only, safe in Node) and White City bird preset.
import { MT, tierY, tierRin, minasTirithTargetHeight, RAMMAS_GATES, MT_ROAD_SEGMENTS, polarPoint, HARLOND_QUAY } from './minas-tirith-geo.js';
import { MT_SITES } from './minas-tirith-sites.js';

const EVIDENCE_LABELS = { film: 'Film observation', book: 'Book derivation', reconstruction: 'Reconstruction choice' };
const REALM = 'gondor';

function yawToward(sx, sz, tx, tz) {
  return Math.atan2(-(tx - sx), -(tz - sz));
}

function localXZ(b, lx, lz) {
  const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
  return [b.x + c * lx + s * lz, b.z - s * lx + c * lz];
}

function indoorZone(def, b, priority) {
  const [sx, sz] = localXZ(b, 0, -0.3);
  const floorY = b.y;
  return zone({
    ...def,
    spawn: [sx, floorY, sz],
    box: [b.x - (b.hw - 1.1), b.x + (b.hw - 1.1), b.z - (b.hd - 1.1), b.z + (b.hd - 1.1)],
    rotY: b.rotY,
    yMin: floorY - 1.2,
    yMax: floorY + 15,
    camYaw: Math.atan2(-Math.sin(b.rotY), -Math.cos(b.rotY)) + Math.PI, // camera behind facing local -Z into room
    camPitch: 0.13,
    camDist: def.camDist ?? 7.2,
    priority: priority ?? 48,
  });
}
// camYaw convention in main.js: camera forward is (-sin(camYaw), -cos(camYaw)).
// For a room whose interior lies toward local -Z = (-sin(rotY), -cos(rotY)), forward toward interior should be local -Z:
// (-sin(camYaw), -cos(camYaw)) = (-sin(rotY), -cos(rotY)) -> camYaw = rotY.
function indoorCamYaw(b) {
  return b.rotY;
}

function zone(def) {
  const out = {
    id: def.id, nameEn: def.nameEn, nameZh: def.nameZh, tengwar: def.tengwar,
    subZh: def.subZh, loreEn: def.loreEn, loreZh: def.loreZh,
    loreIsParaphrase: def.loreIsParaphrase !== false,
    source: def.source,
    spawn: def.spawn,
    camYaw: def.camYaw ?? 0,
    camPitch: def.camPitch ?? 0.16,
    camDist: def.camDist ?? 14,
    priority: def.priority ?? 10,
    evidenceType: def.evidenceType,
    evidenceLabel: EVIDENCE_LABELS[def.evidenceType] || 'Reconstruction choice',
    reconNote: def.reconNote,
    realm: REALM,
  };
  if (def.box) out.box = def.box;
  if (def.circle) out.circle = def.circle;
  if (def.ring) out.ring = def.ring;
  if (def.sector) out.sector = def.sector;
  if (def.rotY) out.rotY = def.rotY;
  if (def.yMin !== undefined) out.yMin = def.yMin;
  if (def.yMax !== undefined) out.yMax = def.yMax;
  return out;
}

export function minasZoneMatches(z, p) {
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
  return false;
}

// Helper to build tier ring card with a guaranteed-clear ring point found against MT_ROAD_SEGMENTS distance
function tierSpawnOnRing(k, prefAng) {
  const y = tierY(k);
  const cIn = tierRin(k + 1) + MT.wallT[k] + 2.4, cOut = tierRin(k) - 2.4;
  for (let ai = 0; ai < 90; ai++) {
    const dA = (ai === 0 ? 0 : (ai % 2 ? 1 : -1) * Math.ceil(ai / 2) * 0.02);
    const ang = prefAng + dA;
    for (const f of [0.85, 0.15, 0.5]) {
      const r = cIn + (cOut - cIn) * f;
      const x = MT.cx + Math.cos(ang) * r, z = MT.cz + Math.sin(ang) * r;
      // check road segment distance
      let clear = true;
      for (const s of MT_ROAD_SEGMENTS) {
        const vx = s.p1[0] - s.p0[0], vz = s.p1[1] - s.p0[1], l2 = vx * vx + vz * vz || 1;
        const t = Math.max(0, Math.min(1, ((x - s.p0[0]) * vx + (z - s.p0[1]) * vz) / l2));
        if (Math.hypot(x - (s.p0[0] + vx * t), z - (s.p0[1] + vz * t)) < s.halfW + 2.4) { clear = false; break; }
      }
      if (!clear) continue;
      const hitsSite = MT_SITES.allPlacedByTier[k].some((b) => Math.hypot(b.x - x, b.z - z) < Math.hypot(b.hw, b.hd) + 1.2);
      if (!hitsSite) return [x, y, z];
    }
  }
  return [MT.cx + Math.cos(prefAng) * cOut, y, MT.cz + Math.sin(prefAng) * cOut];
}

const TIER_COMPASS = [
  null,
  { nameEn: 'First Circle of Minas Tirith', nameZh: '第一圈 · 外城白环', teng: 'First Circle', sub: 'Othram 外城墙之内 · 灯匠街与市集', ang: 0.9 },
  { nameEn: 'Second Circle of Minas Tirith', nameZh: '第二圈 · 士兵之城', teng: 'Second Circle', sub: '城门朝东南 · 兵营与白树长街', ang: -0.85 },
  { nameEn: 'Third Circle of Minas Tirith', nameZh: '第三圈 · 工匠之环', teng: 'Third Circle', sub: '城门朝东北 · 铁匠铺与拱顶石街', ang: 1.05 },
  { nameEn: 'Fourth Circle of Minas Tirith', nameZh: '第四圈 · 典藏之环', teng: 'Fourth Circle', sub: '城门朝东南 · 宝库、档案与钟楼', ang: -1.05 },
  { nameEn: 'Fifth Circle of Minas Tirith', nameZh: '第五圈 · 高台庭园', teng: 'Fifth Circle', sub: '城门朝东北 · 山肩堡垒与花园庭', ang: 1.22 },
  { nameEn: 'Sixth Circle of Minas Tirith', nameZh: '第六圈 · 疗愈之门', teng: 'Sixth Circle', sub: '城门朝东南 · 通往封闭之门的街道', ang: -0.55 },
];

const LM = MT_SITES.tiers;
const CIT = MT_SITES.citadel;

const Z = [];
Z.push(zone({
  id: 'pelennor_fields', nameEn: 'Pelennor Fields', nameZh: '佩兰诺平野', tengwar: 'Pelennor',
  subZh: '刚铎都城外肥沃的农田与牧场 · 通往白城的大道',
  loreEn: 'Before the walls lay the green townlands of the Pelennor, rich in corn and herds, crossed by roads and bounded far out by the Rammas Echor.',
  loreZh: '高墙之外是佩兰诺翠绿丰饶的农田与牧场，道路纵横，最外圈由拉马斯埃霍尔长城环抱。',
  source: "The Return of the King, Book V ch.1 'Minas Tirith' (https://tolkiengateway.net/wiki/Pelennor_Fields)",
  spawn: [336, MT.plainY, MT.cz], camYaw: yawToward(336, MT.cz, MT.cx + 230, MT.cz), camPitch: 0.15, camDist: 16,
  priority: 6, evidenceType: 'film', reconNote: 'Canon Pelennor farmland compressed around the city’s east plain; bearing from Rivendell to Tirith compressed to near-south (~181°) so Tirith stays WSW of our pre-existing Minas Morgul while Morgul lies ENE (compass ~79.4° E by our bearing convention, ENE/E quadrant) of Tirith.',
  circle: [330, 1585, 88], yMin: 15, yMax: 45,
}));
Z.push(zone({
  id: 'rammas_east_gate', nameEn: 'Rammas Echor East Gate', nameZh: '拉马斯埃霍尔东门', tengwar: 'Rammas Echor',
  subZh: '环绕佩兰诺外圈的“外环长城”与双塔东门',
  loreEn: 'Rammas Echor — the great wall of the outer circle — ran from Mindolluin to the Anduin bank and back, broken and repaired under the shadow of Mordor.',
  loreZh: '拉马斯埃霍尔意为“外环长城”，从明多陆安山延伸至安都因河岸再折回山体；魔影下墙体部分颓败、大战前仍在修补。',
  source: 'The Return of the King, V.1 / Appendix (https://tolkiengateway.net/wiki/Rammas_Echor)',
  spawn: [422, MT.plainY, MT.cz], camYaw: yawToward(422, MT.cz, 446, MT.cz), priority: 24, evidenceType: 'book',
  reconNote: 'Canon length is ~10 leagues (30 miles); compressed to a walkable outer ring encircling Pelennor, tied into Mindolluin foothills west and Anduin bank east.',
  box: [414, 472, 1598, 1642],
}));
Z.push(zone({
  id: 'osgiliath_bridge', nameEn: 'Bridge of Osgiliath on Anduin', nameZh: '安都因河 · 欧斯吉利亚斯大桥', tengwar: 'Anduin',
  subZh: '横跨大河的石拱桥与断桥残拱 · 魔古尔溪在此汇入安都因',
  loreEn: 'Osgiliath, first city of Gondor, stood on both banks of Anduin; Denethor’s men once rebuilt its great bridge as an outpost against Mordor.',
  loreZh: '刚铎最初的首都欧斯吉利亚斯横跨安都因两岸；德内梭尔二世青年时曾收复此地并重修石桥以屯兵。',
  source: 'https://tolkiengateway.net/wiki/Rammas_Echor and https://tolkiengateway.net/wiki/Osgiliath',
  spawn: [495, MT.plainY, MT.cz], camYaw: yawToward(495, MT.cz, 540, MT.cz - 24), camPitch: 0.06, camDist: 12,
  priority: 28, evidenceType: 'book',
  reconNote: 'Canon Osgiliath lies ENE/NE across Anduin (ME-GIS map bearing from Tirith ~53.8°); placed directly east of Pelennor causeway over the compressed Anduin channel. Morgulduin joins Anduin just upstream to the north for clean water logic.',
  box: [444, 518, 1605, 1635], yMin: 20, yMax: 36,
}));
Z.push(zone({
  id: 'osgiliath_ruins', nameEn: 'Ruins of Osgiliath & Dome of Stars', nameZh: '欧斯吉利亚斯废墟与星穹残顶', tengwar: 'Osgiliath',
  subZh: '星之城的残柱、断拱与破损穹顶骨架',
  loreEn: 'Osgiliath, City of the Stars and seat of the Dome of Stars, was sacked in the Kin-strife and later wars and left in ruin beside the Great River.',
  loreZh: '“星之城”欧斯吉利亚斯曾建有穹顶大厅（星穹），在内战亲族争斗与后来的战火中沦为废墟，坐落于大河之畔。',
  source: 'https://tolkiengateway.net/wiki/Osgiliath · Fellowship / Two Towers film observations',
  spawn: [546, minasTirithTargetHeight(546, 1555), 1555], camYaw: yawToward(546, 1555, 556, 1566), priority: 20, evidenceType: 'reconstruction',
  reconNote: 'Ruins cluster placed on compressed east bank between Anduin and West Trail; broken dome ribs and half-standing columns are an architectural homage.',
  box: [516, 594, 1518, 1592],
}));
Z.push(zone({
  id: 'mounds_mundburg', nameEn: 'Mounds of Mundburg', nameZh: '蒙德堡冢群 · 佩兰诺战殁者之丘', tengwar: 'Mounds of Mundburg',
  subZh: '安都因畔安葬佩兰诺之战阵亡者的青草冢丘（书籍补齐）',
  loreEn: 'By the Anduin were raised the Mounds of Mundburg, where Gondorians and Rohirrim who fell on the Pelennor were laid, celebrated in song.',
  loreZh: '安都因河畔垒起了蒙德堡冢群，安葬在佩兰诺之战中阵亡的刚铎人与洛汗人，《蒙德堡冢之歌》世代传唱其事迹。',
  source: 'The Return of the King, Book V ch.6 Many Partings (https://tolkiengateway.net/wiki/Mounds_of_Mundburg)',
  spawn: [366, minasTirithTargetHeight(366, 1845), 1845], camYaw: yawToward(366, 1845, MT.moundsCenter[0], MT.moundsCenter[1]),
  priority: 18, evidenceType: 'book', reconNote: 'Book-only site absent from film’s walk-through locations; placed on the southern Pelennor plain near the Anduin bank. Song lyrics paraphrased, not quoted.',
  circle: [MT.moundsCenter[0], MT.moundsCenter[1], 30],
}));
Z.push(zone({
  id: 'harlond', nameEn: 'Harlond, Southhaven Landing', nameZh: '哈隆德港 · 南海港码头', tengwar: 'Harlond',
  subZh: '白城在南方大河畔的港口与木栈桥 · 阿拉贡舰队登陆之地（书籍补齐）',
  loreEn: 'Harlond lay three or four miles south of the City along the Rammas. Thither on March 15 came the ships from the south, and Aragorn unfurled the royal standard.',
  loreZh: '哈隆德港距城以南三四里格外的城墙段旁。三月十五日，南方舰队抵达此处，阿拉贡在船上展开王旗。',
  source: "https://tolkiengateway.net/wiki/Harlond_(Gondor) · The Return of the King, V.6",
  spawn: [HARLOND_QUAY.x1 - 3.5, HARLOND_QUAY.quayY, HARLOND_QUAY.cz - 6], camYaw: yawToward(HARLOND_QUAY.x1 - 3.5, HARLOND_QUAY.cz - 6, 495, HARLOND_QUAY.cz - 1), camPitch: 0.12, camDist: 10,
  priority: 24, evidenceType: 'book', reconNote: 'Harlond canonically lies 3–4 miles south of Minas Tirith on Anduin; compressed onto the southern bank of the local Anduin reach inside Pelennor.',
  box: [428, 476, 1906, 2020], yMin: 7.5, yMax: 31,
}));

// Great Gate & Level 1
Z.push(zone({
  id: 'great_gate_mt', nameEn: 'The Great Gate of Minas Tirith', nameZh: '米那斯提利斯大门', tengwar: 'Minas Tirith',
  subZh: '东门巨墙 Othram · 朝正东开启的双扇滚门',
  loreEn: 'Only the Great Gate and the gate of the seventh level faced due east. Great rolling doors stood in the Othram, shattered by Grond and later reforged of mithril and steel by Gimli’s Dwarves.',
  loreZh: '唯有第一层大门与第七层城门朝正东开启。外墙上是巨大的滚门，曾被攻城锤格隆德击碎，战后又由吉姆利与矮人重铸为秘银与精钢之门。',
  source: "The Return of the King, V.1 (https://tolkiengateway.net/wiki/Great_Gate_of_Minas_Tirith; Thain's Book RotK p.96, p.246)",
  spawn: [216, tierY(1), MT.cz], camYaw: yawToward(216, MT.cz, 236, MT.cz), camPitch: 0.06, camDist: 10.5,
  priority: 34, evidenceType: 'film', reconNote: 'Film look (white Othram & timber-iron doors) follows user’s White City request; book notes Othram itself was dark like Orthanc (RotK p.96) and gates had large rolling leaves.',
  box: [210, 268, MT.cz - 14, MT.cz + 14], yMin: 38, yMax: 64,
}));
Z.push(zone({
  ...ringZoneDef(1), priority: 18, evidenceType: 'film',
  spawn: tierSpawnOnRing(1, 1.15), camYaw: yawToward(MT.cx + 190, MT.cz + 70, MT.cx + 210, MT.cz - 40),
}));

// Landmark indoor zones from exact MT_SITES placements
const T = (k) => tierY(k);
Z.push(makeIndoorLandmarkZone('old_guesthouse', 'old_guesthouse', {
  nameEn: 'Old Guesthouse (Sennas Iaur)', nameZh: '老旅店 · Sennas Iaur', tengwar: 'Sennas Iaur',
  subZh: '灯匠街上的三面草坪老客栈 · 皮平初遇贝吉尔之地',
  loreEn: 'The Old Guesthouse on Lampwrights’ Street was surrounded by a lawn on three sides and open to the street on the fourth; here Pippin met Bergil.',
  loreZh: '老旅店位于一层灯匠街，三面被草坪环绕、一面开向街道；皮平正是在这里结识了贝吉尔。',
  source: "https://tolkiengateway.net/wiki/Old_Guesthouse · https://tolkiengateway.net/wiki/Lampwrights'_Street",
  evidenceType: 'book', reconNote: 'Lawn-and-inn footprint on tier 1 follows Thain’s Book and TG; common-room interior with hearth, benches and lantern sign is a detailed reconstruction. Lampwrights’ Street lamp frames also nod to Grant Major’s film set note.',
}));
Z.push(makeIndoorLandmarkZone('market_hall_mt', 'market_hall', {
  nameEn: 'Outer Market & Lampwrights’ Street', nameZh: '外城集市与灯匠街', tengwar: 'Rath Celerdain',
  subZh: '一层市集拱门、条纹布棚与果蔬陶器摊 · 致敬乐高 11377 右侧市集模块',
  loreEn: 'Merchants and lampwrights filled the lowest streets. LEGO 11377 opens its lower level with a minifig-scale market beside the Great Gate wall.',
  loreZh: '最底层街道聚集着商贩与灯匠。乐高 11377 在第一层右侧城墙内设计了人仔比例市集，本作将其致敬为可步入的集市拱廊与摊棚群。',
  source: 'Book: streets/merchants; LEGO Icons 11377 Book 1 market module (The Brothers Brick review 2026-05-22)',
  evidenceType: 'reconstruction', reconNote: 'Market layout is a LEGO 11377 homage expanded to full walkable scale; Lampwrights’ Street name and inn placement come from Tolkien’s text. Hanging lamp-frame sign nods to film set design.',
}));
Z.push(makeIndoorLandmarkZone('armory_shrine_mt', 'armory_hall', {
  nameEn: 'Armory and Small Shrine', nameZh: '军械库与小神龛', tengwar: 'Armory',
  subZh: '一层左侧的兵器架、圆盾墙与白色小圆顶神龛（乐高 11377 致敬）',
  loreEn: 'Within the outer wall stood storehouses and arms of Gondor. LEGO 11377 builds an armory and a small shrine inside the left lower wall.',
  loreZh: '外城墙内设有库房与兵器。乐高 11377 在一层左侧墙体中设计了军械库与小神龛模块，本作将其建为可参观的兵器架大厅与独立小神龛。',
  source: 'LEGO Icons 11377 Book 1 armory & shrine module (https://www.brothers-brick.com/2026/05/22/lego-lord-of-the-rings-11377-minas-tirith-part-1-the-build-review/)',
  evidenceType: 'reconstruction', reconNote: 'Armory and shrine modules explicitly credited to LEGO 11377 as reconstruction homage; small shrine also built separately nearby on tier 1.',
}));

// Levels 2-5 ring + landmark zones
for (let k = 2; k <= 5; k++) {
  const meta = TIER_COMPASS[k];
  Z.push(zone({
    ...ringZoneDef(k), nameEn: meta.nameEn, nameZh: meta.nameZh, tengwar: meta.teng, subZh: meta.sub, priority: 16,
    loreEn: 'Seven concentric tiers climbed the Hill of Guard; the gates from the second to the sixth faced alternately southeast and northeast, so the road wound to and fro.',
    loreZh: '七层同心城圈沿卫城山层层拔起；第二至第六层的城门交替朝向东南与东北，因此主路曲折往复、接连穿过船龙骨岩脊的隧道。',
    source: "The Return of the King, V.1 'Minas Tirith' (https://tolkiengateway.net/wiki/Minas_Tirith Geography)",
    evidenceType: 'book',
    reconNote: `Tier ${k} gate angle follows exact book sequence (SE for even levels 2/4/6, NE for odd levels 3/5). Individual house identities are film-inspired reconstruction; LOTRO tier titles (Worker's / Soldier's / Craftsmen's / Player's / Sages' / Master's) are adaptation names noted for flavour only.`,
    spawn: tierSpawnOnRing(k, TIER_COMPASS[k].ang),
  }));
}
Z.push(makeIndoorLandmarkZone('barracks_second', 'barracks_2', {
  nameEn: 'Soldiers’ Barracks & Drill Court', nameZh: '二圈兵营与演武场', tengwar: 'Barracks',
  subZh: '石廊兵营、白树盾牌架与练武木人 · LOTRO “士兵之层”意象',
  loreEn: 'Guards and men-at-arms kept their quarters on the lower circles. In Lord of the Rings Online the second tier is named the Soldier’s Tier.',
  loreZh: '下层城圈驻有卫戍士兵。在《指环王 Online》游戏中第二圈被称为“士兵之层”（Worker’s Tier 为第一层，属游戏改编命名）。',
  source: 'Game adaptation name via Tolkien Gateway (LOTRO); film garrison barracks visual basis',
  evidenceType: 'reconstruction', reconNote: 'Barracks, shield racks and training dummies are reconstruction inspired by film sets; LOTRO tier name explicitly labelled as game adaptation.',
}));
Z.push(makeIndoorLandmarkZone('smithy_third', 'smithy_3a', {
  nameEn: 'Smiths’ Row & Craft Halls', nameZh: '铁匠街与手工业坊', tengwar: 'Smiths',
  subZh: '石砌锻炉、铁砧、淬火槽与烟囱（LOTRO “工匠之层”意象）',
  loreEn: 'Crafts of metalwork, stone and lamp-making sustained the White City. In LOTRO the third tier is the Craftsmen’s Tier.',
  loreZh: '金属锻打、石工与灯具制造支撑着白城运转。《指环王 Online》将第三层命名为“工匠之层”。',
  source: 'Thain’s Book (crafts, treasuries); LOTRO tier name adaptation',
  evidenceType: 'reconstruction', reconNote: 'Forge interiors with hearths, anvils and quench troughs are book-craft reconstruction on tier 3; LOTRO tier title cited as adaptation.',
}));
Z.push(makeIndoorLandmarkZone('archives_fourth', 'archives_4', {
  nameEn: 'Treasuries and Archives of Gondor', nameZh: '刚铎宝库与档案馆', tengwar: 'Archives',
  subZh: '古卷轴与藏书长廊 · 甘道夫查阅刚铎古卷传统之地（书籍补齐）',
  loreEn: 'In the treasuries and archives of the City were many books and scrolls containing ancient lore and wisdom; Gandalf searched Gondor’s records for Isildur’s account.',
  loreZh: '城中的宝库与档案馆收藏着记载古代知识与智慧的书籍和卷轴；甘道夫曾在刚铎的馆藏记录中查考伊熙尔杜留下的记载。',
  source: "Thain's Book Minas Tirith (libraries/archives); Tolkien Gateway archives",
  camYawOffset: 0.16,
  evidenceType: 'book', reconNote: 'Book-priority interior absent from the films’ Minas Tirith tour; furnished with shelf rows, scroll cabinets and reading desks. LEGO 11377 also includes a Ring-research library room homage on the Citadel.',
}));
Z.push(makeIndoorLandmarkZone('garden_pavilion_fifth', 'garden_pavilion_5', {
  nameEn: 'Fifth Circle Garden Court', nameZh: '五圈花园凉亭', tengwar: 'Garden Court',
  subZh: '高台上的白柱凉亭、喷泉与庭树',
  loreEn: 'Courts and gardens broke the stone terraces of the city, and elms and other trees grew in its open spaces.',
  loreZh: '石砌平台之间分布着庭院与绿地，树木点缀在城市的开阔庭园里。',
  source: 'Book mention of courts/trees (Thain’s Book); Fourth Age renewal lore',
  evidenceType: 'reconstruction', reconNote: 'Pavilion and planted court reconstruct the courts-and-trees description; not claimed to be an exact named square from text.',
}));

// Level 6 zones: ring + Houses of Healing + Stables + Fen Hollen + Hallows
Z.push(zone({
  ...ringZoneDef(6), nameEn: 'Sixth Circle of Minas Tirith', nameZh: '第六圈 · 疗愈与关门之层', tengwar: 'Sixth Circle',
  subZh: '南门养马厩、疗伤院与西后壁封闭之门 Fen Hollen',
  loreEn: 'The sixth level contained stables for riders, the Houses of Healing and Fen Hollen in its rearward west wall.',
  loreZh: '第六层设有骑手的马厩、疗愈院，以及位于后方西墙上的封闭之门 Fen Hollen。',
  source: "Tolkien Gateway Minas Tirith raw Geography (RotK V.1 refs) · https://tolkiengateway.net/wiki/Fen_Hollen",
  evidenceType: 'book', reconNote: 'Gate angle SE on level 6 follows canon sequence; tier ring card is the catch-all for sixth-circle streets outside the named interiors.',
  spawn: tierSpawnOnRing(6, -0.38), priority: 16,
}));
Z.push(makeIndoorLandmarkZone('houses_of_healing_mt', 'houses_of_healing', {
  nameEn: 'Houses of Healing & Gardens', nameZh: '疗愈院与药草花园', tengwar: 'Houses of Healing',
  subZh: '第六层东南侧的医院与绿荫庭院 · “王者之手乃医者之手”',
  loreEn: 'The Houses of Healing stood on the southeastern side of the sixth circle amid lawns and trees, where Aragorn used athelas to heal Faramir, Éowyn and Merry. Ioreth said: “The hands of the king are the hands of a healer.”',
  loreZh: '疗愈院坐落在第六层东南侧，四周环绕草坪与树木。阿拉贡在此用阿塞拉斯草救治法拉米尔、伊奥温与梅里；伊奥蕾丝感叹：“王者之手乃是医者之手。”',
  source: "The Return of the King, V.8 'The Houses of Healing' (https://tolkiengateway.net/wiki/Houses_of_Healing)",
  loreIsParaphrase: true, evidenceType: 'book', reconNote: 'Book-first placement on SE of level 6 with garden lawns and wards; three infirmary wings nod to LOTRO’s House of Rest / House of Remedies / High Hall naming. Extended-edition film scenes (“The Captain and the White Lady”) inspire the garden benches.',
}));
Z.push(makeIndoorLandmarkZone('sixth_stables', 'errand_stables', {
  nameEn: 'Stables & Errand Riders’ Lodgings', nameZh: '六圈马厩与信使骑舍', tengwar: 'Stables',
  subZh: '靠近通往王城之门的骑乘马厩与草料槽',
  loreEn: 'Near the gate leading to the Citadel on the sixth level stood stables and the lodgings of the errand riders who carried messages across Gondor.',
  loreZh: '在第六层靠近通往王城之门的地带，设有马厩和来往传递军情的信使骑手的住所。',
  source: 'Thain’s Book Geography of Minas Tirith (RotK V.1) · TG Minas Tirith Sixth Level',
  evidenceType: 'book', reconNote: 'Stalls, hay bales, troughs and riders’ benches reconstruct the canonical sixth-circle stables placement near the Citadel approach.',
}));
Z.push(zone({
  id: 'fen_hollen_mt', nameEn: 'Fen Hollen · The Closed Door', nameZh: '封闭之门 · 宰相之门', tengwar: 'Fen Hollen',
  subZh: '第六层西后壁常年紧闭的小门 · 通往亡者静默街 Rath Dínen',
  loreEn: 'Fen Hollen, the Closed Door, stood in the rearward west wall of the sixth level and opened only for funerals or tomb-keepers. Beregond threw it open to save Faramir.',
  loreZh: 'Fen Hollen（辛达语“关闭之门”）位于第六层后方西墙，只为葬礼或守墓人开启。贝吉尔为救法拉米尔打开了它。',
  source: 'The Return of the King, V.7 / V.8 (https://tolkiengateway.net/wiki/Fen_Hollen)',
  spawn: (() => { const p = polarPoint(tierRin(6) - 6.5, MT.fenHollenAngle); return [p[0], tierY(6), p[1]]; })(),
  box: (() => { const a = polarPoint(tierRin(6) - 7.5, MT.fenHollenAngle), b = polarPoint(tierRin(6) + MT.wallT[5] + 2.5, MT.fenHollenAngle); return [Math.min(a[0], b[0]) - 2.6, Math.max(a[0], b[0]) + 2.6, Math.min(a[1], b[1]) - 3.0, Math.max(a[1], b[1]) + 3.0]; })(),
  yMin: tierY(6) - 1, yMax: tierY(6) + 10,
  camYaw: (() => { const a = polarPoint(tierRin(6) - 6.5, MT.fenHollenAngle), b = polarPoint(tierRin(6) + MT.wallT[5], MT.fenHollenAngle); return yawToward(a[0], a[1], b[0], b[1]); })(),
  camPitch: 0.14, camDist: 5.0, priority: 44, evidenceType: 'book',
  reconNote: 'Exact west rear-wall position on level 6 from TG Fen Hollen; winding ramp descends outside to the Hallows shoulder. Door slides open on approach so visitors are never trapped.',
}));
Z.push(zone({
  id: 'hallows', nameEn: 'Rath Dínen · The Hallows', nameZh: '静默街与亡灵陵寝 · Hallows', tengwar: 'Rath Dínen',
  subZh: '与第五道墙等高的西侧山肩台地 · 静默街、诸王之家与宰相之家（书籍补齐）',
  loreEn: 'At the height of the fifth wall on the western mountain shoulder lay Rath Dínen, the Silent Street, lined with carved images, with a House of the Kings and a separate House of the Stewards where Denethor perished.',
  loreZh: '在与第五道城墙等高的西侧山肩上坐落着静默街 Rath Dínen，两旁排列逝者石像，分别建有“诸王之家”与独立的“宰相之家”；德内梭尔便是在那里自焚而亡。',
  source: 'https://tolkiengateway.net/wiki/Hallows · https://tolkiengateway.net/wiki/Rath_Dínen · https://tolkiengateway.net/wiki/Fen_Hollen',
  spawn: (() => { const p = polarPoint(141.3, Math.PI + 0.06); return [p[0], MT.hallowsY, p[1]]; })(),
  camYaw: (() => { const a = polarPoint(141.3, Math.PI + 0.06), b = polarPoint(141.3, Math.PI + 0.62); return yawToward(a[0], a[1], b[0], b[1]); })(),
  camPitch: 0.10, camDist: 11,
  priority: 26, evidenceType: 'book',
  reconNote: 'Book-priority necropolis absent from film interiors: Silent Street statues, House of the Kings and House of the Stewards (with pyre bier and wood/oil nod to LEGO 11377’s wood-and-oil room) are detailed reconstructions on the fifth-wall-level western shelf.',
  sector: [MT.cx, MT.cz, 138.3, 153.2, Math.PI + 0.09, 0.78], yMin: 101, yMax: 115,
}));

// Citadel & Level 7 zones (catch-all ring first, then higher priority sub-zones)
Z.push(zone({
  id: 'citadel_terrace_mt', nameEn: 'The Citadel of Gondor', nameZh: '刚铎王城 · 第七圈', tengwar: 'Citadel',
  subZh: '七塔环卫的第七层 · 刚铎王权与宰相府的心脏',
  loreEn: 'At the summit stood the Citadel, ringed by high walls and seven towers around its enclosure, with the Tower of Ecthelion rising at its heart.',
  loreZh: '第七层之巅是刚铎王城，高墙与七座塔楼拱卫四周，中央矗立着埃克塞理安白塔。',
  source: 'https://tolkiengateway.net/wiki/Minas_Tirith Geography · Thain’s Book Citadel description',
  spawn: [CIT.hallKings.x + 28, tierY(7), CIT.hallKings.z + 28], camYaw: yawToward(CIT.hallKings.x + 28, CIT.hallKings.z + 28, CIT.tower.x, CIT.tower.z),
  priority: 14, evidenceType: 'book', reconNote: 'Seven perimeter towers follow Thain’s Book; tower heights and positions follow compressed proportions.',
  ring: [MT.cx, MT.cz, 1, tierRin(7) - 2], yMin: tierY(7) - 1.2, yMax: tierY(7) + 18,
}));
Z.push(zone({
  id: 'citadel_gate_mt', nameEn: 'Seventh Gate · Gate of the Citadel', nameZh: '第七门 · 王城之门', tengwar: 'Citadel Gate',
  subZh: '与第一层大门对齐朝正东 · 拱心石刻着戴冠王者头像',
  loreEn: 'The Seventh Gate faced eastward in line with the Great Gate 700 feet below, guarded by the Guards of the Citadel; its keystone was carved with the head of a crowned King.',
  loreZh: '第七门与下方七百英尺的第一层大门在同一直线上朝正东，由刚铎禁卫军守卫；门拱拱心石雕刻着一位戴冠国王的头像。',
  source: 'TG Minas Tirith Geography (RotK V.1 refs; https://tolkiengateway.net/wiki/Minas_Tirith)',
  spawn: [MT.cx + 80, tierY(7), MT.cz], camYaw: yawToward(MT.cx + 80, MT.cz, MT.cx + 105, MT.cz), camPitch: 0.06, camDist: 11,
  priority: 36, evidenceType: 'book', reconNote: 'East alignment with Great Gate and crowned King keystone relief follow book text verbatim.',
  box: [MT.cx + 80, MT.cx + 106, MT.cz - 9, MT.cz + 9], yMin: tierY(7) - 1.2, yMax: tierY(7) + 16,
}));
Z.push(zone({
  id: 'court_of_fountain', nameEn: 'Court of the Fountain', nameZh: '涌泉庭 · 刚铎白树庭院', tengwar: 'Court of the Fountain',
  subZh: '白塔之前的白石铺地庭院 · 绿草环抱喷泉与刚铎白树',
  loreEn: 'Before the Tower lay the Court of the Fountain, paved with white stones save for a sward of green around the fountain, beside which drooped the White Tree.',
  loreZh: '白塔之前是涌泉庭，白石铺地，唯有喷泉四周围着一圈青草地，白树就立在泉旁。',
  source: "https://tolkiengateway.net/wiki/Court_of_the_Fountain_(Minas_Tirith) · https://tolkiengateway.net/wiki/White_Tree_of_Gondor",
  spawn: [CIT.court.x + 21, tierY(7), CIT.court.z + 2.5], camYaw: yawToward(CIT.court.x + 21, CIT.court.z + 2.5, CIT.court.treeX + 1.5, CIT.court.treeZ + 4.5), camPitch: 0.09, camDist: 15,
  priority: 22, evidenceType: 'film', reconNote: 'White-stone paving, green sward ring, fountain and White Tree follow book description; courtyard scale adjusted around separate Tower & Throne Hall (film convention). Use E at the tree to bloom the Mindolluin sapling and raise the royal banner.',
  circle: [CIT.court.x, CIT.court.z, 26], yMin: tierY(7) - 1.2, yMax: tierY(7) + 12,
}));
Z.push(zone({
  id: 'tower_hall_mt',
  nameEn: 'Hall of the Kings · Throne Hall', nameZh: '诸王厅 · 王座大殿', tengwar: 'Hall of Kings',
  subZh: '空悬的王座与最低台阶上的黑石宰相椅 · 致敬乐高 11377 黑边白柱大殿',
  loreEn: 'The high throne of the Kings stood on a dais of many steps; at its foot on the lowest step was a black stone chair where the Steward sat. LEGO 11377 renders white columns with black trim, king statues, White Tree carving and a removable double-throne base.',
  loreZh: '国王的高座立于多层台阶的高台之上，最低一级台阶脚放着宰相坐的黑石椅。乐高 11377 王座厅还原了黑边白柱、白国王雕像、王座后白树雕刻与可拆卸的双王座底座。',
  source: "https://tolkiengateway.net/wiki/Tower_of_Ecthelion · LEGO 11377 Book 2 Hall of Kings review",
  evidenceType: 'film', reconNote: 'Book places Tower Hall in the White Tower, whereas film & LEGO 11377 separate throne hall from tower shaft; we follow the film/LEGO separation here and place the spiral-stair Anor-stone palantír chamber inside the neighbouring Tower of Ecthelion. Black chair, White Tree relief, king statues and shield/crown ceiling motifs combine book, film and LEGO homage.',
  spawn: [CIT.hallKings.x + 7, tierY(7), CIT.court.z], camYaw: Math.PI / 2, camPitch: 0.06, camDist: 10,
  box: [CIT.hallKings.x - 10, CIT.hallKings.x + 12, CIT.hallKings.z - 14, CIT.hallKings.z + 14],
  yMin: tierY(7) - 1.2, yMax: tierY(7) + 16, priority: 56, realm: REALM,
}));
Z.push(zone({
  id: 'tower_ecthelion_mt',
  nameEn: 'Tower of Ecthelion · Spiral Ascent', nameZh: '埃克塞理安白塔 · 螺旋石阶', tengwar: 'Ecthelion',
  subZh: '300 英尺高的白塔内部螺旋梯 · 通往 Anor-stone 真知晶球高室（层高对应 700ft+300ft=1000ft）',
  loreEn: 'The White Tower rose three hundred feet above the seven-hundred-foot Citadel — a thousand feet above the plain — and a spiral stair climbed from its foot to the high chamber of the Anor-stone.',
  loreZh: '白塔高三百英尺，立于高七百英尺的王城之上，塔尖距平原正好一千英尺；沿塔内螺旋石阶可登上存放真知晶球 Anor-stone 的高室。',
  source: 'https://tolkiengateway.net/wiki/Tower_of_Ecthelion · LEGO 11377 official booklet 6650284 p.4 (1000 ft pinnacle)',
  evidenceType: 'book', reconNote: 'Spiral stair inside shaft climbs to the Anor-stone palantír chamber; in-world vertical compression (7th terrace +112m, tower +62m) preserves a ~3.17:1 breadth-to-height ratio near Fonstad’s 3.1:1.',
  spawn: [CIT.tower.x - 1.2, tierY(7), CIT.tower.z + 5.8], circle: [CIT.tower.x, CIT.tower.z, CIT.tower.rInner + 0.2],
  yMin: tierY(7) - 1.2, yMax: tierY(7) + 22, priority: 54, camYaw: -0.55, camPitch: 0.14, camDist: 4.2, realm: REALM,
}));
Z.push(indoorWithCamYaw('merethrond_mt', CIT.merethrond, {
  nameEn: 'Merethrond · Great Hall of Feasts', nameZh: '梅瑞斯隆德 · 盛宴大厅', tengwar: 'Merethrond',
  subZh: '白塔右侧（北侧）的拱顶宴会大厅 · 书籍补齐室内',
  loreEn: 'Merethrond — mereth (feast) and rond (vaulted hall) — stood to the right (north) of the Tower of Ecthelion, where King Elessar feasted Éomer on July 18.',
  loreZh: 'Merethrond 在辛达语中由“盛宴（mereth）”与“拱顶大厅（rond）”组成，位于白塔右侧即北侧；阿拉贡加冕后于七月十八日在此设宴款待伊欧墨。',
  source: 'https://tolkiengateway.net/wiki/Great_Hall_of_Feasts (RotK Many Partings p.975; Sauron Defeated p.67 Citadel plan)',
  evidenceType: 'book', reconNote: 'Situating the hall north of the tower comes from Tolkien’s own manuscript Citadel plan (Sauron Defeated p.67). Long banquet tables, dais and vaults are interior reconstructions.',
}));
Z.push(indoorWithCamYaw('kings_house_mt', CIT.kingsHouse, {
  nameEn: 'King’s House & Royal Lodgings', nameZh: '王之屋 · 王族与宰相寓所', tengwar: 'King’s House',
  subZh: '白塔后方（西侧）的王族厅舍与寝室（书籍补齐）',
  loreEn: 'Behind (west of) the Tower stood the King’s House, with lodgings for the Steward and chambers for guests of the realm.',
  loreZh: '白塔后方（西侧）是“王之屋”（King’s House），另有宰相寓所与接待王国宾客的房舍。',
  source: 'TG Tower of Ecthelion description & Thain’s Book Citadel layout (Sauron Defeated p.67 plan)',
  evidenceType: 'book', reconNote: 'Placed west of tower per Tolkien’s Citadel plan; canopy bed, hearth, chests and solar furnishings are book-based reconstructions.',
}));
Z.push(indoorWithCamYaw('citadel_barracks_mt', CIT.guardBarracks, {
  nameEn: 'Barracks of the Guard of the Citadel', nameZh: '刚铎禁卫军营房', tengwar: 'Guards',
  subZh: '身着埃兰迪尔白树纹章制服的禁卫军 · 三队卫士',
  loreEn: 'The Guards of the Citadel wore the ancient livery of Elendil bearing the White Tree and Seven Stars; three companies of them held the city’s last defence.',
  loreZh: '刚铎禁卫军身着古老的埃兰迪尔纹章制服，佩戴白树与七星徽章；佩兰诺之战中禁卫军以三支队伍守卫王城。',
  source: 'https://tolkiengateway.net/wiki/White_Tree_of_Gondor · Battle of the Pelennor Fields (Guards of the Citadel three companies)',
  evidenceType: 'book', reconNote: 'Barracks bunks, shield wall and armour stands reconstruct Citadel Guard quarters; Gondor White Tree shield motif also celebrated in LEGO 11377 Soldier minifigures.',
}));

function ringZoneDef(k) {
  const cIn = tierRin(k + 1) + MT.wallT[k] + 1.0, cOut = tierRin(k) - 1.0;
  const Y = tierY(k);
  const sp = tierSpawnOnRing(k, TIER_COMPASS[k].ang);
  return {
    id: `tirith_ring_${k}`,
    nameEn: TIER_COMPASS[k].nameEn, nameZh: TIER_COMPASS[k].nameZh, tengwar: TIER_COMPASS[k].teng, subZh: TIER_COMPASS[k].sub,
    loreEn: 'Seven white-walled levels rose above the Pelennor; each gate turned the climbing road another way.',
    loreZh: '白色城墙环绕的七层石台层层升高，每一道城门都引领主街转向另一方。',
    source: "The Return of the King, V.1 (https://tolkiengateway.net/wiki/Minas_Tirith)",
    spawn: sp, camYaw: yawToward(sp[0], sp[2], MT.cx, MT.cz), camPitch: 0.16, camDist: 14,
    evidenceType: 'book',
    reconNote: 'Ring zone covers terrace floor of this level between the walls; interiors and special halls override via higher priority.',
    ring: [MT.cx, MT.cz, cIn, cOut], yMin: Y - 1.2, yMax: Y + 7.5,
  };
}

function makeIndoorLandmarkZone(id, siteKey, meta) {
  const s = LM[siteKey];
  const [sx, sz] = localXZ(s, 0.75, -0.5);
  const b = { x: s.x, z: s.z, hw: s.hw - 0.9, hd: s.hd - 0.9, rotY: s.rotY };
  const out = zone({
    id, nameEn: meta.nameEn, nameZh: meta.nameZh, tengwar: meta.tengwar, subZh: meta.subZh,
    loreEn: meta.loreEn, loreZh: meta.loreZh, loreIsParaphrase: meta.loreIsParaphrase,
    source: meta.source, evidenceType: meta.evidenceType, reconNote: meta.reconNote,
    spawn: [sx, s.y, sz], camYaw: indoorCamYaw(s) + (meta.camYawOffset || 0), camPitch: meta.camPitch ?? 0.10, camDist: meta.camDist ?? (s.hd + 1.4),
    priority: meta.priority ?? 52,
    box: [b.x - b.hw, b.x + b.hw, b.z - b.hd, b.z + b.hd], rotY: b.rotY,
    yMin: s.y - 1.2, yMax: s.y + 14,
  });
  return out;
}

function indoorWithCamYaw(id, f, meta) {
  if (f.boxOverride) {
    // Tower shaft: inner radius box for ground + separate y range for upper palantír chamber handled by two boxes? Use rInner circle
    const z1 = zone({
      ...meta, id, spawn: [f.x, f.y, f.z + 2.2], circle: [f.x, f.z, f.hw + 0.2],
      yMin: f.y - 1.2, yMax: f.y + 16, priority: 54, camYaw: 0, camPitch: 0.14, camDist: 7.2, realm: REALM,
    });
    // camYaw=0 -> camera forward (0,-1) = -Z north (toward tower center from south spawn z+2.2) -> correct!
    return z1;
  }
  const c = Math.cos(f.rotY || 0), s = Math.sin(f.rotY || 0);
  const lx = 0.7, lz = -0.5;
  const sx = f.x + c * lx + s * lz, sz = f.z - s * lx + c * lz;
  return zone({
    ...meta, id, spawn: [sx, f.y, sz],
    box: [f.x - (f.hw - 1.1), f.x + (f.hw - 1.1), f.z - (f.hd - 1.1), f.z + (f.hd - 1.1)],
    rotY: f.rotY || 0, yMin: f.y - 1.2, yMax: f.y + 18, priority: 56, camYaw: meta.camYaw ?? (f.rotY || 0), camPitch: 0.10, camDist: f.hd + 1.5,
  });
}

// Extra upstairs Anor-stone high-chamber zone override for the palantír platform
const ANOR_PAL_POS = [CIT.tower.x - 1.4, CIT.tower.z - 2.2];
Z.push(zone({
  id: 'anor_stone_high_chamber', nameEn: 'High Chamber of the Anor-stone', nameZh: '白塔高室 · 真知晶球之间', tengwar: 'Palantír',
  subZh: '沿白塔内螺旋梯登上的高室 · 德内梭尔凝视的刚铎晶球（书籍补齐）',
  loreEn: 'In the high chamber of the White Tower was kept the palantír of Minas Tirith, the Anor-stone, through which Denethor wrestled in vain with the will of Sauron.',
  loreZh: '白塔高室中存放着米那斯提利斯的真知晶球 Anor-stone；德内梭尔常年以意志凝视晶球，最终被索伦的意志压垮。',
  source: 'https://tolkiengateway.net/wiki/Tower_of_Ecthelion (Anor-stone high chamber)',
  spawn: [CIT.tower.x + 4.2, tierY(7) + 24, CIT.tower.z + 1.6], circle: [CIT.tower.x, CIT.tower.z, CIT.tower.rInner + 0.4],
  yMin: tierY(7) + 21, yMax: tierY(7) + 31, priority: 70, evidenceType: 'book',
  reconNote: 'Canon locates Anor-stone in a high chamber of the White Tower (not reachable on foot in any film). Built here atop a walkable interior spiral stair — pure book completion.',
  camYaw: yawToward(CIT.tower.x + 4.2, CIT.tower.z + 1.6, ANOR_PAL_POS[0], ANOR_PAL_POS[1]) + 0.26, camPitch: 0.16, camDist: 5.2,
}));

// Sort helper expected by main.js via priority; export array in natural order (main sorts by priority itself)
export const MINAS_TIRITH_ZONES = Z;

// 5th bird preset: White City from SE over Pelennor and Anduin, showing all 7 tiers, White Tower and Mindolluin
function birdFromCamera(id, label, labelZh, C, T, realm) {
  const dx = C[0] - T[0], dy = C[1] - T[1], dz = C[2] - T[2];
  const dist = Math.hypot(dx, dy, dz);
  return { id, label, labelZh, yaw: Math.atan2(dx, dz), pitch: Math.asin(dy / dist), dist, target: [T[0], T[1], T[2]], camPos: [C[0], C[1], C[2]], realm };
}

export const GONDOR_BIRD_PRESET = birdFromCamera(
  'minas_tirith', 'Minas Tirith White City Vista', '米那斯提利斯白城全景',
  [785, 268, 2050], [132, 100, 1635], 'gondor',
);
