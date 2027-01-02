import * as THREE from 'three';

export function compose(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

function copyAttrInto(srcAttr, dst, offset) {
  const count = srcAttr.count;
  if (!srcAttr.isInterleavedBufferAttribute && srcAttr.array.length === count * 3 && srcAttr.offset === undefined) {
    dst.set(srcAttr.array, offset);
    return;
  }
  for (let i = 0; i < count; i++) {
    const o = offset + i * 3;
    dst[o] = srcAttr.getX(i);
    dst[o + 1] = srcAttr.getY(i);
    dst[o + 2] = srcAttr.getZ(i);
  }
}

function copyUVInto(srcAttr, dst, offset) {
  const count = srcAttr.count;
  if (!srcAttr.isInterleavedBufferAttribute && srcAttr.array.length === count * 2 && srcAttr.offset === undefined) {
    dst.set(srcAttr.array, offset);
    return;
  }
  for (let i = 0; i < count; i++) {
    const o = offset + i * 2;
    dst[o] = srcAttr.getX(i);
    dst[o + 1] = srcAttr.getY(i);
  }
}

export class SpatialBatcher {
  constructor(parent, cellSize = 220) {
    this.parent = parent;
    this.cellSize = cellSize;
    this.buckets = new Map();
  }

  put(geo, mat, matrix, opts = {}) {
    const castShadow = opts.castShadow !== undefined ? opts.castShadow : true;
    const receiveShadow = opts.receiveShadow !== undefined ? opts.receiveShadow : true;
    let cellTag;
    if (opts.cellKey !== undefined && opts.cellKey !== null) {
      cellTag = String(opts.cellKey);
    } else {
      let tx = 0, tz = 0;
      if (matrix) {
        const e = matrix.elements;
        tx = e[12];
        tz = e[14];
      }
      const cs = this.cellSize || 220;
      cellTag = `${Math.floor(tx / cs)}|${Math.floor(tz / cs)}`;
    }
    const key = `${mat.uuid}|${castShadow ? 1 : 0}|${receiveShadow ? 1 : 0}|${cellTag}`;
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { mat, castShadow, receiveShadow, geos: [] };
      this.buckets.set(key, bucket);
    }

    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (g.index) {
      const nonIdx = g.toNonIndexed();
      g.dispose();
      return this._pushPrepared(nonIdx, matrix, bucket);
    }
    return this._pushPrepared(g, matrix, bucket);
  }

  _pushPrepared(g, matrix, bucket) {
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    }
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (matrix) g.applyMatrix4(matrix);
    bucket.geos.push(g);
    return bucket.geos.length;
  }

  build({ name = 'SpatialStatic', maxViewDistance = 0, parent = null } = {}) {
    const group = new THREE.Group();
    group.name = name;
    (parent || this.parent).add(group);
    const meshes = [];
    let triangles = 0;

    for (const bucket of this.buckets.values()) {
      const geos = bucket.geos;
      if (!geos.length) continue;
      let total = 0;
      for (const g of geos) total += g.attributes.position.count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const uv = new Float32Array(total * 2);
      let o = 0;
      for (const g of geos) {
        copyAttrInto(g.attributes.position, pos, o * 3);
        copyAttrInto(g.attributes.normal, nor, o * 3);
        copyUVInto(g.attributes.uv, uv, o * 2);
        o += g.attributes.position.count;
        g.dispose();
      }
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, bucket.mat);
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.frustumCulled = true;
      mesh.userData.maxViewDistance = maxViewDistance;
      mesh.userData.spatialBucket = true;
      group.add(mesh);
      meshes.push(mesh);
      triangles += total / 3;
    }

    this.buckets.clear();
    return { group, meshes, stats: { meshCount: meshes.length, triangles } };
  }
}

export function buildInstancedBuckets(parent, partDefs, items, { cellSize = 220 } = {}) {
  for (const item of items) {
    if (!partDefs[item.part]) throw new Error(`Unknown instanced part: ${item.part}`);
  }

  const buckets = new Map();
  const cs = cellSize || 220;
  for (const item of items) {
    const cx = Math.floor(item.x / cs), cz = Math.floor(item.z / cs);
    const key = `${item.part}|${cx}|${cz}`;
    let b = buckets.get(key);
    if (!b) {
      b = { def: partDefs[item.part], items: [] };
      buckets.set(key, b);
    }
    b.items.push(item);
  }

  const group = new THREE.Group();
  group.name = 'InstancedBuckets';
  parent.add(group);
  const meshes = [];
  const dummy = new THREE.Object3D();
  const scratchColor = new THREE.Color();
  let count = 0;

  for (const b of buckets.values()) {
    const list = b.items;
    const def = b.def;
    const mesh = new THREE.InstancedMesh(def.geometry, def.material, list.length);
    if (!def.geometry.boundingSphere) def.geometry.computeBoundingSphere();
    let normalReferenceRadius = 0;
    let hasColor = false;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
      dummy.scale.set(
        it.sx !== undefined ? it.sx : 1,
        it.sy !== undefined ? it.sy : 1,
        it.sz !== undefined ? it.sz : 1,
      );
      dummy.updateMatrix();
      normalReferenceRadius = Math.max(normalReferenceRadius, def.geometry.boundingSphere.radius * dummy.matrix.getMaxScaleOnAxis());
      mesh.setMatrixAt(i, dummy.matrix);
      if (it.color !== undefined) hasColor = true;
    }
    if (hasColor) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i].color;
        scratchColor.set(c !== undefined ? c : 0xffffff);
        mesh.setColorAt(i, scratchColor);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.normalReferenceRadius = normalReferenceRadius;
    mesh.computeBoundingSphere();
    mesh.castShadow = def.castShadow !== undefined ? def.castShadow : false;
    mesh.receiveShadow = def.receiveShadow !== undefined ? def.receiveShadow : true;
    mesh.frustumCulled = true;
    mesh.userData.maxViewDistance = def.maxViewDistance !== undefined ? def.maxViewDistance : 0;
    mesh.userData.instancedBucket = true;
    group.add(mesh);
    meshes.push(mesh);
    count += list.length;
  }

  return { group, meshes, count };
}
