import * as THREE from 'three';
import { PAL_Y } from './physics.js';
import { carvedTreeColumn } from './architecture-detail.js';

export const TOWER_LEVELS = { groundY: PAL_Y, bedroomY: 12.4, terraceY: 17.0, spireBaseY: 20.2, spireTopY: 30.3 };

export function buildElvenTower(ctx) {
  const { scene, M, physics, compose, box, boxBottom, cyl, wallRun, stairs, highDeck, celticRailing, bookshelf, lampPost, octSpire, elvenStatue, archBetween, bench, addFootRect, carvedColumn } = ctx;
  const tx = -25, tz = -33, { bedroomY: bedY, terraceY } = TOWER_LEVELS;
  addFootRect(tx, tz, 12, 12);
  physics.addPlatformRect(tx, PAL_Y, tz, 9, 9);
  box(9.2, 0.3, 9.2, M.paving, tx, PAL_Y - 0.15, tz);
  boxBottom(10.2, 1.6, 10.2, M.stone, tx, PAL_Y - 1.6, tz);
  physics.addBox(tx, PAL_Y - 1.6, tz, 10, 1.05, 10);

  const southDoor = [
    { from: 0, to: 0.30, type: 'solid' },
    { from: 0.30, to: 0.70, type: 'door', width: 3.2, height: 3.3, archH: 1.1 },
    { from: 0.70, to: 1.0, type: 'solid' },
  ];
  wallRun(-29.5, -28.5, -20.5, -28.5, PAL_Y, 4.4, 0.75, southDoor);
  wallRun(-29.5, -37.5, -20.5, -37.5, PAL_Y, 4.4, 0.75, [{ from: 0, to: 1, type: 'windows', count: 2, sill: 1.0, winH: 2.5 }]);
  wallRun(-29.5, -37.5, -29.5, -28.5, PAL_Y, 4.4, 0.75, [{ from: 0, to: 1, type: 'windows', count: 2, sill: 1.0, winH: 2.5 }]);
  wallRun(-20.5, -37.5, -20.5, -28.5, PAL_Y, 4.4, 0.75, [{ from: 0, to: 1, type: 'solid' }]);

  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * 0.34;
    const nx = tx + Math.sin(a) * 5.05, nz = tz + Math.cos(a) * 5.05;
    boxBottom(1.30, 3.2, 0.42, M.stone, nx, PAL_Y, nz, a);
    elvenStatue(tx + Math.sin(a) * 5.32, PAL_Y, tz + Math.cos(a) * 5.32, a, 0.68, i % 2 === 0, true);
    archBetween(nx - Math.cos(a) * 0.65, nz + Math.sin(a) * 0.65, nx + Math.cos(a) * 0.65, nz - Math.sin(a) * 0.65, PAL_Y + 2.8, 0.55, 0.38, 0.18, M.paleStone);
    const capital = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.06, 8, 20, Math.PI), M.trim);
    capital.position.set(nx, PAL_Y + 3.4, nz); capital.rotation.y = a; capital.castShadow = true; scene.add(capital);
  }

  physics.addPlatformRect(tx, bedY, tz, 10, 9);
  box(9.8, 0.3, 9.4, M.darkWood, tx, bedY - 0.15, tz);
  wallRun(-29.5, -37.5, -20.5, -37.5, bedY, 4.4, 0.72, [{ from: 0, to: 1, type: 'windows', count: 2, sill: 0.9, winH: 2.8 }]);
  wallRun(-29.5, -37.5, -29.5, -28.5, bedY, 4.4, 0.72, [
    { from: 0, to: 0.66, type: 'windows', count: 3, sill: 0.9, winH: 2.8 },
    { from: 0.66, to: 0.97, type: 'door', width: 2.6, height: 3.2, archH: 1.0 },
    { from: 0.97, to: 1.0, type: 'solid' },
  ]);
  wallRun(-29.5, -28.5, -20.5, -28.5, bedY, 4.4, 0.72, [{ from: 0, to: 1, type: 'windows', count: 3, sill: 0.9, winH: 2.8 }]);
  wallRun(-20.5, -37.5, -20.5, -28.5, bedY, 4.4, 0.72, [
    { from: 0, to: 0.67, type: 'windows', count: 2, sill: 0.9, winH: 2.8 },
    { from: 0.67, to: 0.95, type: 'door', width: 2.7, height: 3.2, archH: 1.0 },
    { from: 0.95, to: 1.0, type: 'solid' },
  ]);

  const linen = new THREE.MeshStandardMaterial({ color: 0xdac9a7, roughness: 0.98 });
  const blanket = new THREE.MeshStandardMaterial({ color: 0x756548, roughness: 0.96 });
  const bx = -27.6, bz = -34.4, bedX = bx + 0.65;
  box(1.65, 0.32, 2.3, M.carvedWood, bedX, bedY + 0.28, bz);
  box(1.55, 0.24, 2.2, linen, bedX, bedY + 0.55, bz);
  box(1.55, 0.12, 1.15, blanket, bedX, bedY + 0.72, bz + 0.45);
  box(1.25, 0.19, 0.48, linen, bedX, bedY + 0.76, bz - 0.76);
  box(1.9, 1.45, 0.16, M.carvedWood, bedX, bedY + 0.96, bz - 1.22);
  for (const dx of [-1.12, 1.12]) {
    for (const dz of [-1.42, 1.42]) {
      carvedColumn(scene, M, { x: bedX + dx, y: bedY, z: bz + dz, height: 3.75, radius: 0.145 });
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 10), M.trim);
      finial.position.set(bedX + dx, bedY + 3.84, bz + dz); scene.add(finial);
    }
  }
  archBetween(bedX - 1.12, bz - 1.42, bedX + 1.12, bz - 1.42, bedY + 3.55, 0.48, 0.16, 0.12, M.carvedWood);
  archBetween(bedX - 1.12, bz + 1.42, bedX + 1.12, bz + 1.42, bedY + 3.55, 0.48, 0.16, 0.12, M.carvedWood);
  physics.addBox(bedX, bedY, bz, 2.4, 1.0, 2.6);
  box(0.65, 0.1, 0.64, M.carvedWood, bedX + 1.68, bedY + 0.73, bz - 0.82);
  box(0.12, 0.64, 0.12, M.carvedWood, bedX + 1.68, bedY + 0.36, bz - 0.82);
  cyl(0.038, 0.045, 0.26, M.candle, bedX + 1.68, bedY + 0.79, bz - 0.82, 10);
  box(0.12, 2.4, 3.0, M.mural, -29.35, bedY + 2.15, -33.5);
  box(0.08, 2.6, 3.2, M.gold, -29.41, bedY + 2.15, -33.5);
  bench(-23.3, bedY, -36.3, 0, 1.8);
  const bedLight = new THREE.PointLight(0xffd09b, 6.5, 12, 1.8);
  bedLight.position.set(-25.4, bedY + 3.35, -32.0); scene.add(bedLight);

  bookshelf(-25, PAL_Y, -36.94, 0, 3.8, 3.4);
  bookshelf(-28.94, PAL_Y, -33, Math.PI / 2, 2.7, 3.4);
  box(2.3, 0.40, 1.05, M.rug, -26.5, PAL_Y + 0.28, -30.5, 0.25);
  box(0.52, 0.68, 1.05, M.darkWood, -27.45, PAL_Y + 0.54, -30.72, 0.25);
  physics.addBox(-26.5, PAL_Y, -30.5, 2.4, 0.9, 1.2, 0.25);
  lampPost(-22, PAL_Y, -30, 2.6);

  cyl(5.1, 5.45, 0.44, M.roofCopper, tx, 16.65, tz, 24);
  physics.addPlatformRect(tx, terraceY, tz, 9, 9);
  box(9.2, 0.26, 9.2, M.paving, tx, terraceY - 0.13, tz);
  wallRun(-29.5, -37.5, -20.5, -37.5, terraceY, 3.2, 0.66, [
    { from: 0, to: 0.3, type: 'windows', count: 1, sill: 0.55, winH: 2.2 },
    { from: 0.3, to: 0.7, type: 'door', width: 2.8, height: 2.8, archH: 0.9 },
    { from: 0.7, to: 1.0, type: 'windows', count: 1, sill: 0.55, winH: 2.2 },
  ]);
  wallRun(-29.5, -28.5, -20.5, -28.5, terraceY, 3.2, 0.66, [{ from: 0, to: 1, type: 'windows', count: 3, sill: 0.55, winH: 2.2 }]);
  wallRun(-29.5, -37.5, -29.5, -28.5, terraceY, 3.2, 0.66, [{ from: 0, to: 1, type: 'windows', count: 2, sill: 0.55, winH: 2.2 }]);
  wallRun(-20.5, -37.5, -20.5, -28.5, terraceY, 3.2, 0.66, [{ from: 0, to: 1, type: 'windows', count: 2, sill: 0.55, winH: 2.2 }]);
  octSpire(tx, TOWER_LEVELS.spireBaseY, tz, 5.35, 8.3);

  stairs(-34, -25, PAL_Y, -20, -25, bedY, 3.2, true, true);
  for (const t of [0.22, 0.42, 0.62, 0.8]) {
    const px = -34 + 14 * t, gh = physics.heightAt(px, -25) - 0.7;
    const top = PAL_Y + (bedY - PAL_Y) * t - 0.55;
    if (top - gh > 0.4) {
      boxBottom(1.0, top - gh, 2.2, M.stone, px, gh, -25);
      physics.addBox(px, gh, -25, 1.0, top - gh - 0.06, 2.2);
    }
  }
  highDeck(-17.2, bedY, -23, 7, 5);
  highDeck(-17.8, bedY, -27.7, 5.2, 8.8);
  physics.addPlatformRect(-11.8, bedY, -23, 5.2, 4.4);
  box(5.2, 0.38, 4.4, M.paving, -11.8, bedY - 0.19, -23);
  for (const [px, pz] of [[-18.6, -24.6], [-16.0, -25.0], [-18.8, -29.8], [-16.0, -30.4], [-11.8, -23]]) {
    const gh = physics.heightAt(px, pz) - 0.7, top = bedY - 0.52;
    if (top - gh > 0.5) {
      boxBottom(1.25, top - gh, 1.25, M.stone, px, gh, pz);
      physics.addBox(px, gh, pz, 1.25, top - gh - 0.06, 1.25);
    }
  }
  celticRailing(-14.4, -20.8, -9.2, -20.8, bedY);
  celticRailing(-9.2, -20.8, -9.2, -25.2, bedY);
  celticRailing(-20.6, -20.5, -14.4, -20.5, bedY);

  // West-facing bedroom terrace at bedroom floor level (12.4 m), rock-rooted piers clear of the ground corridor below.
  const bxWest = -33.7, bzWest = -28.7, bwWest = 8.0, bdWest = 9.0;
  box(bwWest, 0.42, bdWest, M.paving, bxWest, bedY - 0.22, bzWest);
  box(bwWest + 0.2, 0.14, bdWest + 0.2, M.paleStone, bxWest, bedY - 0.06, bzWest);
  physics.addPlatformRect(bxWest, bedY, bzWest, bwWest, bdWest);
  addFootRect(bxWest, bzWest, bwWest + 0.6, bdWest + 0.6);
  const dPtBox = (px, pz, x0, x1, z0, z1) => Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(z0 - pz, 0, pz - z1));
  const segBoxGap = (ax, az, bx, bz, x0, x1, z0, z1) => {
    let m = Infinity;
    for (let i = 0; i <= 256; i++) {
      const t = i / 256;
      m = Math.min(m, dPtBox(ax + (bx - ax) * t, az + (bz - az) * t, x0, x1, z0, z1));
    }
    return m;
  };
  const pierHalf = 0.475, corridorMargin = 0.36 + 0.25; // capsule radius + clear margin around pier box
  const stairBox = { x0: -34.2, x1: -20.0, z0: -26.8, z1: -23.2 }; // ground->bedroom stair and rails footprint
  for (const ox of [-0.38, -0.12, 0.14, 0.38]) {
    for (const oz of [-0.38, 0, 0.38]) {
      const px = bxWest + ox * bwWest, pz = bzWest + oz * bdWest;
      const x0 = px - pierHalf, x1 = px + pierHalf, z0 = pz - pierHalf, z1 = pz + pierHalf;
      // Exclude by full pier footprint against protected stair/rails AABB and ground/approach paths (not centre point only).
      const gx = Math.max(stairBox.x0 - x1, 0, x0 - stairBox.x1), gz = Math.max(stairBox.z0 - z1, 0, z0 - stairBox.z1);
      const stairGap = Math.hypot(gx, gz);
      const groundGap = segBoxGap(-25, -27.35, -33.4, -27.35, x0, x1, z0, z1);
      const approachGap = segBoxGap(-33.4, -27.35, -34.8, -25, x0, x1, z0, z1);
      if (stairGap < corridorMargin || groundGap < corridorMargin || approachGap < corridorMargin) continue;
      const gh = physics.heightAt(px, pz) - 0.75, top = bedY - 0.44;
      if (top - gh > 0.5) {
        boxBottom(0.95, top - gh, 0.95, M.stone, px, gh, pz);
        physics.addBox(px, gh, pz, 0.95, top - gh - 0.05, 0.95);
      }
    }
  }
  celticRailing(-37.7, -33.1, -37.7, -24.3, bedY, 1.1, true);
  celticRailing(-37.7, -33.1, -29.9, -33.1, bedY, 1.1, true);
  celticRailing(-37.7, -24.3, -29.9, -24.3, bedY, 1.1, true);
  celticRailing(-29.9, -28.3, -29.9, -24.3, bedY, 1.1, true);
  stairs(-14.8, -23, bedY, -14.8, -37, terraceY, 2.8, true, false);
  highDeck(-20, terraceY, -40, 12, 6);
  // Overlapping upper landing bridges the stair head and lantern terrace deck without an edge gap.
  box(4.4, 0.4, 3.4, M.paving, -15.2, terraceY - 0.21, -37.5);
  physics.addPlatformRect(-15.2, terraceY, -37.5, 4.4, 3.4);
  for (const [ox, oz] of [[-1.7, -1.25], [1.7, -1.25], [-1.7, 1.25], [1.7, 1.25]]) {
    const px = -15.2 + ox, pz = -37.5 + oz, gh = physics.heightAt(px, pz) - 0.7, top = terraceY - 0.42;
    if (top - gh > 0.5) {
      boxBottom(0.95, top - gh, 0.95, M.stone, px, gh, pz);
      physics.addBox(px, gh, pz, 0.95, top - gh - 0.05, 0.95);
    }
  }
  celticRailing(-26, -42.8, -14, -42.8, terraceY);
  celticRailing(-26, -42.8, -26, -38.8, terraceY);
  terraceConnections(ctx);
  return { ...TOWER_LEVELS, lanternY: terraceY, statueCount: 5 };
}

function terraceConnections({ terrace }) {
  terrace(-14, PAL_Y, -23.5, 10, 5.0, 0.6);
  terrace(-21.5, PAL_Y, -23.5, 6, 4.0, 0.6);
}
