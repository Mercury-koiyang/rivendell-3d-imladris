import * as THREE from 'three';
import { terrainHeight, noise2 } from './physics.js';

export function taperedBranch(curve, r0, r1, segments = 14, radial = 8) {
  const frames = curve.computeFrenetFrames(segments, false);
  const positions = [], uv = [], indices = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPoint(t), radius = THREE.MathUtils.lerp(r0, r1, t);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2;
      const v = frames.normals[i].clone().multiplyScalar(Math.cos(a) * radius).addScaledVector(frames.binormals[i], Math.sin(a) * radius);
      positions.push(p.x + v.x, p.y + v.y, p.z + v.z);
      uv.push(j / radial, t * 2);
      if (i < segments && j < radial) {
        const a = i * (radial + 1) + j, b = a + radial + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

function detailMesh(geo, mat, parent, position = null) {
  const mesh = new THREE.Mesh(geo, mat);
  if (position) mesh.position.copy(position);
  mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function carvedTreeColumn(parent, M, { x = 0, y = 0, z = 0, height = 3.5, radius = 0.18 } = {}) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  const wood = M.carvedWood || M.wood;
  detailMesh(new THREE.CylinderGeometry(radius * 0.68, radius, height, 20), wood, group, new THREE.Vector3(0, height / 2, 0));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    const p0 = new THREE.Vector3(Math.cos(a) * radius * 1.15, 0.12, Math.sin(a) * radius * 1.15);
    const p1 = new THREE.Vector3(Math.cos(a + 0.35) * radius * 1.45, height * 0.28, Math.sin(a + 0.35) * radius * 1.45);
    const p2 = new THREE.Vector3(Math.cos(a - 0.25) * radius * 0.86, height * 0.70, Math.sin(a - 0.25) * radius * 0.86);
    const p3 = new THREE.Vector3(Math.cos(a) * radius * 2.5, height * 0.97, Math.sin(a) * radius * 2.5);
    detailMesh(taperedBranch(new THREE.CubicBezierCurve3(p0, p1, p2, p3), radius * 0.26, radius * 0.08, 16, 7), wood, group);
    const leaf = detailMesh(new THREE.ConeGeometry(radius * 0.42, radius * 1.9, 6), M.trim, group, new THREE.Vector3(Math.cos(a) * radius * 1.3, height * 0.92, Math.sin(a) * radius * 1.3));
    leaf.rotation.z = Math.cos(a) * 0.38; leaf.rotation.x = Math.sin(a) * 0.38;
  }
  for (const yBand of [0.12, height * 0.72, height * 0.94]) {
    detailMesh(new THREE.TorusGeometry(radius * 0.93, radius * 0.10, 7, 24), M.trim, group, new THREE.Vector3(0, yBand, 0)).rotation.x = Math.PI / 2;
  }
  return group;
}

export function addGreatBeech(scene, M, physics, { x = -3, z = -44, y, height = 14.2, scale = 1 } = {}) {
  const group = new THREE.Group();
  group.name = 'Great Beech of the Council';
  const ground = y ?? terrainHeight(x, z) + 0.04;
  group.position.set(x, ground, z);
  group.scale.setScalar(scale);
  scene.add(group);
  const positions = [], uv = [], indices = [], rings = 18, sides = 24;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, y0 = t * height * 0.84;
    const r = THREE.MathUtils.lerp(1.0, 0.24, t) * (1 + Math.sin(t * 12) * 0.06);
    const cx = Math.sin(t * 1.9) * 0.45, cz = Math.cos(t * 1.3) * 0.24;
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2;
      const rr = r * (0.93 + noise2(j * 0.4, i * 0.6) * 0.16);
      positions.push(cx + Math.cos(a) * rr, y0, cz + Math.sin(a) * rr);
      uv.push(j / sides * 4, t * 6);
      if (i < rings && j < sides) {
        const a = i * (sides + 1) + j, b = a + sides + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const trunkGeo = new THREE.BufferGeometry();
  trunkGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  trunkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  trunkGeo.setIndex(indices); trunkGeo.computeVertexNormals();
  detailMesh(trunkGeo, M.bark, group);

  const tips = [];
  for (let i = 0; i < 11; i++) {
    const a = i / 11 * Math.PI * 2 + noise2(i, 9) * 0.5;
    const y0 = height * (0.46 + (i % 4) * 0.075);
    const reach = 3.3 + noise2(i, 3) * 1.6;
    const end = new THREE.Vector3(Math.cos(a) * reach, height * (0.80 + noise2(i, 5) * 0.14), Math.sin(a) * reach);
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(0, y0, 0),
      new THREE.Vector3(Math.cos(a) * 1.1, y0 + 1.1, Math.sin(a) * 1.1),
      new THREE.Vector3(end.x * 0.75, end.y - 0.2, end.z * 0.75),
      end,
    );
    detailMesh(taperedBranch(curve, 0.29, 0.058, 18, 9), M.bark, group);
    tips.push(end);
  }
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + 0.15;
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(Math.cos(a) * 0.6, 0.6, Math.sin(a) * 0.6),
      new THREE.Vector3(Math.cos(a) * 1.25, 0.35, Math.sin(a) * 1.25),
      new THREE.Vector3(Math.cos(a) * 2.1, 0.05, Math.sin(a) * 2.1),
      new THREE.Vector3(Math.cos(a) * (3.0 + noise2(i, 1)), -0.07, Math.sin(a) * (3.0 + noise2(i, 1))),
    );
    detailMesh(taperedBranch(curve, 0.35, 0.025, 18, 8), M.bark, group);
  }
  const leafCount = 5600;
  const leafMaterial = new THREE.MeshStandardMaterial({ map: M.foliage.map, color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide });
  const leaves = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.24), leafMaterial, leafCount);
  const dummy = new THREE.Object3D();
  const random = (() => { let s = 5109; return () => { s = Math.imul(s, 1664525) + 1013904223 | 0; return (s >>> 0) / 4294967296; }; })();
  const palette = [0xb0bb75, 0xd4b965, 0x96aa61, 0xc1bd76, 0x829b5e];
  for (let i = 0; i < leafCount; i++) {
    const center = i % 5 === 0 ? new THREE.Vector3(0, height * 0.94, 0) : tips[i % tips.length];
    const a = random() * Math.PI * 2, v = random() * 2 - 1, rr = Math.cbrt(random());
    const rxy = Math.sqrt(1 - v * v);
    dummy.position.set(center.x + Math.cos(a) * rxy * rr * 2.2, center.y + v * rr * 1.13, center.z + Math.sin(a) * rxy * rr * 1.9);
    dummy.rotation.set(random() * Math.PI, random() * Math.PI * 2, random() * Math.PI);
    dummy.scale.setScalar(0.70 + random() * 0.85);
    dummy.updateMatrix(); leaves.setMatrixAt(i, dummy.matrix);
    leaves.setColorAt(i, new THREE.Color(palette[i % palette.length]));
  }
  leaves.instanceMatrix.needsUpdate = true;
  leaves.instanceColor.needsUpdate = true;
  leaves.receiveShadow = true;
  leaves.computeBoundingSphere();
  group.add(leaves);
  group.userData.leafCount = leafCount;
  physics.addCylinder(x, z, 0.94 * scale, ground, ground + height * scale * 0.8);
  return group;
}

function rockGeometry(seed) {
  const g = new THREE.DodecahedronGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.88 + noise2(x * 2.3 + seed, z * 2.1 + y) * 0.27;
    p.setXYZ(i, x * n, y * (0.92 + noise2(y + seed, z) * 0.12), z * n);
  }
  g.computeVertexNormals();
  return g;
}

export function addForgeRockwork(scene, M, physics, { x = 60, y = 2.2, z = -1 } = {}) {
  const group = new THREE.Group();
  group.name = 'Rock-recessed forge';
  scene.add(group);
  const rocks = [
    [0, 2.5, -5.8, 4.3, 3.6, 1.8],
    [5.9, 2.2, -1.8, 1.7, 3.0, 3.7],
    [-5.7, 1.4, -4.8, 1.8, 2.0, 2.0],
    [3.7, 4.3, -5.4, 2.0, 1.4, 2.2],
    [-3.6, 3.4, -5.8, 1.8, 2.7, 2.0],
  ];
  rocks.forEach(([dx,dy,dz,sx,sy,sz], i) => {
    const rock = detailMesh(rockGeometry(i + 31), M.rock, group, new THREE.Vector3(x + dx, y + dy, z + dz));
    rock.scale.set(sx, sy, sz);
    rock.rotation.y = i * 0.42;
    physics.addBox(x + dx, y, z + dz, sx * 1.25, sy * 1.30, sz * 1.25, i * 0.42);
  });
  for (let i = 0; i < 8; i++) {
    const dx = -4.8 + i * 1.36;
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(x + dx, y + 5.4, z - 6.4),
      new THREE.Vector3(x + dx + 0.3, y + 4.0, z - 5.2),
      new THREE.Vector3(x + dx - 0.5, y + 1.1, z - 4.8),
      new THREE.Vector3(x + dx + 0.4, y + 0.03, z - 4.1),
    );
    detailMesh(taperedBranch(curve, 0.16, 0.038, 16, 7), M.bark, group);
  }
  group.userData.floorY = y;
  return group;
}
