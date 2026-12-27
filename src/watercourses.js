// Shared Rivendell watercourse graph: pure data + geometry helpers (no physics import, avoids module cycle).
// Elevations are reconstruction parameters in metres, not surveyed dimensions.

function smooth01(x) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

export function riverCenterZ(x) {
  const bend = 1 - smooth01((x + 125) / 60);
  const d = Math.max(0, -x - 65);
  return 32 + 3 * Math.sin(x * 0.026) + bend * (d * 0.52 + (Math.sin(x * 0.009) - Math.sin(x * 0.026)) * 15);
}

export function riverHalfWidth(x) {
  const outer = smooth01((Math.abs(x) - 70) / 40);
  const inner = 10 + 1.2 * Math.sin(x * 0.04), outerWidth = 15 + 2 * Math.sin(x * 0.021);
  return inner * (1 - outer) + outerWidth * outer;
}

export const WATER_Y = -64.0;
export const PALACE_RIVER_SLOPE = 0.075;

// Strictly increasing in x: water flows from the eastern mountains toward the western ford/outflow.
export function riverWaterY(x) {
  return WATER_Y + PALACE_RIVER_SLOPE * x;
}

export const FORD_CENTER = { x: -360, z: riverCenterZ(-360) };
export const FORD_Y = riverWaterY(FORD_CENTER.x) - 0.38;

const nodes = {};
const edges = [];

function addNode(id, kind, x, y, z, radius) {
  const n = { id, kind, p: [x, y, z] };
  if (radius !== undefined) n.radius = radius;
  nodes[id] = n;
  return n;
}

function addEdge(id, from, to, kind, width, flow) {
  edges.push({ id, from, to, kind, width, flow });
}

// Main Bruinen stem: eastern mountain reach -> palace bridge -> western ford -> downstream outflow.
// Confluence and ford nodes sit directly on the river chain so tributaries share real node IDs.
const BRUINEN_CHAIN = [
  { id: 'bruinen_head', x: 620, kind: 'source' },
  { id: 'bruinen_e520', x: 520 },
  { id: 'bruinen_e420', x: 420 },
  { id: 'bruinen_e320', x: 320 },
  { id: 'bruinen_e220', x: 220 },
  { id: 'bruinen_e120', x: 120 },
  { id: 'bruinen_east_conf', x: 40, kind: 'confluence' },
  { id: 'bruinen_palace', x: 0 },
  { id: 'bruinen_west_conf', x: -62, kind: 'confluence' },
  { id: 'bruinen_w120', x: -120 },
  { id: 'bruinen_w180', x: -180 },
  { id: 'bruinen_w240', x: -240 },
  { id: 'bruinen_w300', x: -300 },
  { id: 'bruinen_ford', x: FORD_CENTER.x, kind: 'ford' },
  { id: 'bruinen_down420', x: -420 },
  { id: 'bruinen_down480', x: -480 },
  { id: 'bruinen_outflow', x: -540, kind: 'outflow' },
];

BRUINEN_CHAIN.forEach((item, i) => {
  addNode(item.id, item.kind || 'river', item.x, riverWaterY(item.x), riverCenterZ(item.x));
  if (i > 0) {
    const prev = BRUINEN_CHAIN[i - 1];
    addEdge(
      `bruinen_river_${String(i).padStart(2, '0')}`,
      prev.id,
      item.id,
      'river',
      riverHalfWidth(prev.x) + riverHalfWidth(item.x),
      28 + i * 1.05,
    );
  }
});

// High northern mountain rills (+110..+134 m) in shallow rock gullies feeding upper cliff lips.
addNode('rill_west_source', 'source', -118, 132, -186);
addNode('rill_west_gully', 'channel', -105, 126, -154);
addNode('rill_west_lip', 'lip', -92, 118, -125);
addEdge('rill_west_upper', 'rill_west_source', 'rill_west_gully', 'stream', 4.4, 2.6);
addEdge('rill_west_lower', 'rill_west_gully', 'rill_west_lip', 'stream', 4.4, 2.6);

addNode('rill_main_source', 'source', -20, 134, -192);
addNode('rill_main_gully', 'channel', -16, 127, -158);
addNode('rill_main_lip', 'lip', -12, 120, -125);
addEdge('rill_main_upper', 'rill_main_source', 'rill_main_gully', 'stream', 5.0, 3.8);
addEdge('rill_main_lower', 'rill_main_gully', 'rill_main_lip', 'stream', 5.0, 3.8);

addNode('rill_east_source', 'source', 78, 128, -178);
addNode('rill_east_gully', 'channel', 66, 118, -146);
addNode('rill_east_lip', 'lip', 52, 114, -125);
addEdge('rill_east_upper', 'rill_east_source', 'rill_east_gully', 'stream', 4.2, 2.4);
addEdge('rill_east_lower', 'rill_east_gully', 'rill_east_lip', 'stream', 4.2, 2.4);

// Rear rock/forest shelf receiving pools (+43..+45 m).
addNode('basin_west', 'pool', -84, 45, -96, 8.5);
addNode('basin_main', 'pool', -14, 44, -96, 8.5);
addNode('basin_east', 'pool', 40, 43, -96, 8.0);

addEdge('fall_upper_west', 'rill_west_lip', 'basin_west', 'fall', 7.5, 2.8);
addEdge('fall_upper_main', 'rill_main_lip', 'basin_main', 'fall', 9.5, 4.0);
addEdge('fall_upper_east', 'rill_east_lip', 'basin_east', 'fall', 7.0, 2.6);

// Basin overflow across broken rear shelf to rock lips on the next ledge.
addNode('west_rear_lip', 'lip', -62, 41.5, -80.5);
addNode('mid_split_lip', 'lip', -10, 41.5, -80.5);
addNode('east_rear_lip', 'lip', 44, 40, -80.5);
addEdge('shelf_stream_west', 'basin_west', 'west_rear_lip', 'stream', 4.5, 2.4);
addEdge('shelf_stream_main', 'basin_main', 'mid_split_lip', 'stream', 5.0, 3.8);
addEdge('shelf_stream_east', 'basin_east', 'east_rear_lip', 'stream', 4.2, 2.4);

// Principal five-strand middle cascade group splitting off one rock lip at a middle ledge.
addNode('splash_1', 'pool', -36, -31.6, -61, 5.0);
addNode('splash_2', 'pool', -23, -31.2, -65, 5.0);
addNode('splash_3', 'pool', -9, -30.8, -66, 5.0);
addNode('splash_4', 'pool', 5, -31.1, -65, 5.0);
addNode('splash_5', 'pool', 19, -31.5, -61, 4.8);
addEdge('fall_mid_strand_1', 'mid_split_lip', 'splash_1', 'fall', 4.6, 0.8);
addEdge('fall_mid_strand_2', 'mid_split_lip', 'splash_2', 'fall', 5.2, 0.9);
addEdge('fall_mid_strand_3', 'mid_split_lip', 'splash_3', 'fall', 5.8, 0.85);
addEdge('fall_mid_strand_4', 'mid_split_lip', 'splash_4', 'fall', 4.2, 0.6);
addEdge('fall_mid_strand_5', 'mid_split_lip', 'splash_5', 'fall', 4.5, 0.65);

// West terrace tributary from a rock spring basin beside the western terrace, over a ledge into plunge basin.
// west_shelf_spring stays a physical pool (pool rendering/terrain/carving unchanged) and carries explicit headwater spring metadata.
addNode('west_shelf_spring', 'pool', -118, 6, -78, 4.5);
nodes.west_shelf_spring.springSource = true;
addNode('west_terrace_lip', 'lip', -92, -6, -50);
addNode('west_terrace_pool', 'pool', -80, -22, -42, 6.0);
addEdge('west_terrace_rill', 'west_shelf_spring', 'west_terrace_lip', 'stream', 3.8, 1.6);
addEdge('fall_west_terrace', 'west_terrace_lip', 'west_terrace_pool', 'fall', 4.4, 1.6);

// West flank terrace channel passing beside the palace spur into plunge pools and the Bruinen.
addNode('west_flank_pool', 'pool', -56, -35, -54, 7.0);
addNode('west_flank_mid', 'channel', -56, -43, -24);
addNode('west_lower_lip', 'lip', -58, -47, -10);
addNode('west_plunge', 'pool', -60, -57, -2, 7.0);

addEdge('splash_2_spill_1', 'splash_2', 'splash_1', 'stream', 3.2, 0.9);
addEdge('splash_3_spill_2', 'splash_3', 'splash_2', 'stream', 3.2, 0.85);
addEdge('splash_1_west_outlet', 'splash_1', 'west_flank_pool', 'stream', 4.5, 1.8);
addEdge('fall_west_rear', 'west_rear_lip', 'west_flank_pool', 'fall', 5.5, 2.2);
addEdge('west_terrace_to_flank', 'west_terrace_pool', 'west_flank_pool', 'stream', 4.0, 1.6);
addEdge('west_flank_channel', 'west_flank_pool', 'west_flank_mid', 'stream', 5.0, 6.0);
addEdge('west_flank_lower_stream', 'west_flank_mid', 'west_lower_lip', 'stream', 4.6, 6.0);
addEdge('fall_west_lower', 'west_lower_lip', 'west_plunge', 'fall', 6.0, 6.4);
addEdge('west_plunge_to_river', 'west_plunge', 'bruinen_west_conf', 'stream', 5.5, 7.6);

// East terrace tributary / ravine beneath the viaduct and east bridge, ending at the river confluence node.
addNode('ravine_head', 'pool', 40, -33, -56, 7.0);
addNode('ravine_upper', 'channel', 40, -39, -34);
addNode('ravine_lip', 'lip', 40, -41, -20);
addNode('ravine_plunge', 'pool', 40, -50, -8, 5.5);
addNode('ravine_lower_lip', 'lip', 40, -55, 8);
addNode('ravine_dark_pool', 'pool', 40, riverWaterY(40) + 1.4, 20, 5.0);

addEdge('splash_4_spill_5', 'splash_4', 'splash_5', 'stream', 3.2, 0.6);
addEdge('splash_5_ravine_feed', 'splash_5', 'ravine_head', 'stream', 3.8, 1.25);
addEdge('fall_east_rear', 'east_rear_lip', 'ravine_head', 'fall', 6.0, 2.4);
addEdge('ravine_channel_upper', 'ravine_head', 'ravine_upper', 'stream', 6.5, 3.65);
addEdge('ravine_channel_mid', 'ravine_upper', 'ravine_lip', 'stream', 6.5, 3.65);
addEdge('fall_ravine_viaduct', 'ravine_lip', 'ravine_plunge', 'fall', 5.5, 3.8);
addEdge('ravine_channel_lower', 'ravine_plunge', 'ravine_lower_lip', 'stream', 6.0, 4.0);
addEdge('fall_ravine_lower', 'ravine_lower_lip', 'ravine_dark_pool', 'fall', 5.5, 4.2);
addEdge('ravine_outlet', 'ravine_dark_pool', 'bruinen_east_conf', 'stream', 5.0, 4.6);

// East ravine water profile in monotonically increasing z (north to south confluence with the Bruinen).
const RAVINE_PROFILE = [
  'ravine_head', 'ravine_upper', 'ravine_lip', 'ravine_plunge', 'ravine_lower_lip', 'ravine_dark_pool', 'bruinen_east_conf',
].map(id => [nodes[id].p[2], nodes[id].p[1]]);

export function ravineWaterY(z) {
  if (z <= RAVINE_PROFILE[0][0]) return RAVINE_PROFILE[0][1];
  const last = RAVINE_PROFILE[RAVINE_PROFILE.length - 1];
  if (z >= last[0]) return last[1];
  for (let i = 0; i < RAVINE_PROFILE.length - 1; i++) {
    const [z0, y0] = RAVINE_PROFILE[i], [z1, y1] = RAVINE_PROFILE[i + 1];
    if (z >= z0 && z <= z1) return y0 + (y1 - y0) * ((z - z0) / (z1 - z0));
  }
  return last[1];
}

export const RAVINE_WATER_Y = ravineWaterY(-2);

export const WATER_GRAPH = { nodes, edges };

function segmentSample(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
  const qx = ax + dx * t, qz = az + dz * t;
  return { t, qx, qz, dist: Math.hypot(x - qx, z - qz) };
}

function poolList(graph) {
  const list = [];
  for (const n of Object.values(graph.nodes)) {
    if (n && (n.kind === 'pool' || n.radius !== undefined) && n.radius > 0) list.push(n);
  }
  return list;
}

// Segment parameter span [t0, t1] over which a stream channel is carved/queried:
// starts and ends at pool rims (never inside pool basins) and stops at lips (no end-cap under falls).
export function streamChannelSpan(a, b) {
  const len = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
  const poolSpan = (n) => (n.kind === 'pool' && n.radius && len > 1e-6 ? Math.min(0.38, n.radius / len) : 0);
  const t0 = poolSpan(a), t1 = 1 - poolSpan(b);
  return t1 > t0 + 0.05 ? [t0, t1] : [0, 1];
}

// Stream water elevation along parameter t of segment a->b: flat pool level at pool rims, smooth fall between.
export function streamWaterY(a, b, t) {
  const [t0, t1] = streamChannelSpan(a, b);
  const s = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  return a.p[1] + (b.p[1] - a.p[1]) * s;
}

// Returns the local free water-surface elevation at (x,z), or null away from water. At overlaps the highest
// matching water surface wins (lower surfaces lie beneath it). Default Bruinen river footprint matches the rendered
// curved river exactly (riverCenterZ / riverHalfWidth / riverWaterY); custom graph river edges use chord centreline,
// half-width e.width*0.5 and interpolated node y, matching their custom meshes and sampleWatercourse.
export function waterSurfaceAt(x, z, graph = WATER_GRAPH) {
  if (!graph || !graph.nodes) return null;
  let level = null;
  const offer = (y) => { if (level === null || y > level) level = y; };
  for (const n of poolList(graph)) {
    if (Math.hypot(x - n.p[0], z - n.p[2]) <= n.radius) offer(n.p[1]);
  }
  for (const e of graph.edges) {
    if (e.kind !== 'stream') continue;
    const a = graph.nodes[e.from], b = graph.nodes[e.to];
    if (!a || !b) continue;
    const [t0, t1] = streamChannelSpan(a, b);
    const dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? ((x - a.p[0]) * dx + (z - a.p[2]) * dz) / l2 : 0;
    if (t < t0 - 1e-6 || t > t1 + 1e-6) continue;
    const s = segmentSample(x, z, a.p[0], a.p[2], b.p[0], b.p[2]);
    if (s.dist <= e.width * 0.5) offer(streamWaterY(a, b, t));
  }
  const defaultGraph = graph === WATER_GRAPH;
  for (const e of graph.edges) {
    if (e.kind !== 'river') continue;
    const a = graph.nodes[e.from], b = graph.nodes[e.to];
    if (!a || !b) continue;
    if (defaultGraph) {
      if (x < Math.min(a.p[0], b.p[0]) || x > Math.max(a.p[0], b.p[0])) continue;
      if (Math.abs(z - riverCenterZ(x)) <= riverHalfWidth(x)) offer(riverWaterY(x));
    } else {
      const s = segmentSample(x, z, a.p[0], a.p[2], b.p[0], b.p[2]);
      if (s.dist <= e.width * 0.5) offer(a.p[1] + (b.p[1] - a.p[1]) * s.t);
    }
  }
  return level;
}

// Nearest watercourse sample to (x,z). By default skips falling ribbons (includeFalls: true includes them).
// distance is horizontal centre distance (to centerline point for streams/rivers, pool centre for pools),
// so callers using distance < width * 0.5 + margin get the same margin for streams and pools.
// Default river uses curved riverCenterZ centreline and 2*riverHalfWidth width so clearance matches rendered water.
export function sampleWatercourse(x, z, { includeFalls = false, graph = WATER_GRAPH } = {}) {
  let best = null, bestRank = -1;
  if (!graph || !graph.nodes || !graph.edges) return null;
  const defaultGraph = graph === WATER_GRAPH;
  for (const e of graph.edges) {
    if (e.kind === 'fall' && !includeFalls) continue;
    const a = graph.nodes[e.from], b = graph.nodes[e.to];
    if (!a || !b) continue;
    if (e.kind === 'river' && defaultGraph) {
      if (x < Math.min(a.p[0], b.p[0]) || x > Math.max(a.p[0], b.p[0])) continue;
      const cz = riverCenterZ(x), d = Math.abs(z - cz), halfW = riverHalfWidth(x);
      const rank = d <= halfW ? 1 : 0;
      if (rank > bestRank || (rank === bestRank && (!best || d < best.distance))) {
        const y = riverWaterY(x);
        bestRank = rank;
        best = { edge: e, node: null, kind: e.kind, t: (x - a.p[0]) / (b.p[0] - a.p[0]), point: [x, y, cz], waterY: y, distance: d, width: halfW * 2 };
      }
      continue;
    }
    let ax = a.p[0], az = a.p[2], bx = b.p[0], bz = b.p[2];
    let t0 = 0, t1 = 1;
    if (e.kind === 'stream') {
      [t0, t1] = streamChannelSpan(a, b);
      ax = a.p[0] + (b.p[0] - a.p[0]) * t0; az = a.p[2] + (b.p[2] - a.p[2]) * t0;
      bx = a.p[0] + (b.p[0] - a.p[0]) * t1; bz = a.p[2] + (b.p[2] - a.p[2]) * t1;
    }
    const s = segmentSample(x, z, ax, az, bx, bz);
    const inside = s.dist <= e.width * 0.5;
    const rank = inside ? 1 : 0;
    if (rank > bestRank || (rank === bestRank && (!best || s.dist < best.distance))) {
      const fullT = e.kind === 'stream' ? t0 + (t1 - t0) * s.t : s.t;
      const y = e.kind === 'stream' ? streamWaterY(a, b, fullT) : a.p[1] + (b.p[1] - a.p[1]) * s.t;
      bestRank = rank;
      best = { edge: e, node: null, kind: e.kind, t: fullT, point: [s.qx, y, s.qz], waterY: y, distance: s.dist, width: e.width };
    }
  }
  for (const n of poolList(graph)) {
    const dCenter = Math.hypot(x - n.p[0], z - n.p[2]);
    const inside = dCenter <= n.radius;
    // Pools take priority inside their water footprint so clearance matches pool water/query footprint.
    const rank = inside ? 2 : 0;
    if (rank > bestRank || (rank === bestRank && (!best || dCenter < best.distance))) {
      bestRank = rank;
      best = { edge: null, node: n, kind: 'pool', t: 0, point: [n.p[0], n.p[1], n.p[2]], waterY: n.p[1], distance: dCenter, width: n.radius * 2 };
    }
  }
  return best;
}

function normaliseNodes(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((n, i) => [n && (n.id || n.name) ? (n.id || n.name) : String(i), n]);
  return Object.entries(raw);
}

const EDGE_KINDS = new Set(['stream', 'fall', 'river']);
const RECEIVER_KINDS = new Set(['pool', 'stream', 'river', 'channel', 'confluence']);

export function validateWaterGraph(graph = WATER_GRAPH) {
  const problems = [];
  if (!graph || typeof graph !== 'object') return ['graph must be an object'];
  const entries = normaliseNodes(graph.nodes);
  const map = new Map(entries);
  const outflows = entries.filter(([, n]) => n && n.kind === 'outflow').map(([id]) => id);
  if (outflows.length === 0) problems.push('graph has no outflow node');

  for (const [id, n] of entries) {
    if (!n || !Array.isArray(n.p) || n.p.length !== 3 || !n.p.every(Number.isFinite)) {
      problems.push(`node ${id} has invalid p`);
      continue;
    }
    if (typeof n.kind !== 'string' || !n.kind) problems.push(`node ${id} missing kind`);
    if (n.radius !== undefined && !(n.radius > 0)) problems.push(`node ${id} has non-positive radius`);
  }

  if (!Array.isArray(graph.edges)) return [...problems, 'graph.edges must be an array'];
  const edgeIds = new Set();
  const adj = new Map(entries.map(([id]) => [id, []]));
  for (const e of graph.edges) {
    if (!e || typeof e.id !== 'string' || !e.id) {
      problems.push('edge missing id');
      continue;
    }
    if (edgeIds.has(e.id)) problems.push(`duplicate edge id ${e.id}`);
    edgeIds.add(e.id);
    if (!map.has(e.from) || !map.has(e.to)) {
      problems.push(`edge ${e.id} references missing endpoint ${e.from}->${e.to}`);
      continue;
    }
    if (!EDGE_KINDS.has(e.kind)) problems.push(`edge ${e.id} invalid kind ${e.kind}`);
    if (!(Number.isFinite(e.width) && e.width > 0)) problems.push(`edge ${e.id} non-positive width`);
    if (!(Number.isFinite(e.flow) && e.flow >= 0)) problems.push(`edge ${e.id} invalid flow`);
    adj.get(e.from).push(e.to);
    const y0 = map.get(e.from)?.p?.[1], y1 = map.get(e.to)?.p?.[1];
    if (Number.isFinite(y0) && Number.isFinite(y1)) {
      if (y1 > y0 + 1e-6) problems.push(`edge ${e.id} flows uphill (${y0} -> ${y1})`);
      if (e.kind === 'fall') {
        if (!(y0 - y1 > 0)) problems.push(`fall ${e.id} lacks positive drop`);
        const target = map.get(e.to);
        if (!target || !RECEIVER_KINDS.has(target.kind)) {
          problems.push(`fall ${e.id} has no receiving pool/stream/river (${e.to})`);
        }
        if (map.get(e.from)?.kind !== 'lip') problems.push(`fall ${e.id} does not start at a channel lip (${e.from})`);
      }
    }
  }

  for (const [id, n] of entries) {
    if (!n || n.kind === 'outflow') continue;
    const seen = new Set([id]);
    const queue = [id];
    let reaches = false;
    while (queue.length) {
      const cur = queue.shift();
      if (outflows.includes(cur)) { reaches = true; break; }
      for (const nxt of adj.get(cur) || []) {
        if (!seen.has(nxt)) { seen.add(nxt); queue.push(nxt); }
      }
    }
    if (!reaches) problems.push(`node ${id} has no directed path to outflow`);
  }
  return problems;
}
