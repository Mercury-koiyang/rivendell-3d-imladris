import * as THREE from 'three';
import { buildMinifig } from './minifig.js';

function makeStaffGlowTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,252,232,1)');
  g.addColorStop(0.28, 'rgba(255,236,170,0.85)');
  g.addColorStop(0.62, 'rgba(255,210,110,0.28)');
  g.addColorStop(1, 'rgba(255,200,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Gandalf {
  constructor(T, scene = null) {
    const rig = buildMinifig(T || { pleats: null }, {
      id: 'gandalf', nameEn: 'Gandalf the White',
      cloth: 0xf2f0e8, robeColor: 0xf0eee6, legColor: 0xeae7de,
      hair: 0xf4f2ea, cloak: 0xf6f4ee, leather: 0xb6afa0, trim: 0xd4cfc4,
      beard: 'long', hat: 'wizard', robed: true, prop: null, gem: 0xd8f2ff,
    });
    Object.assign(this, rig);
    this.root.name = 'Gandalf the White · LEGO minifigure';
    if (scene) scene.add(this.root);

    const whiteRobe = new THREE.MeshStandardMaterial({ color: 0xf1efe7, roughness: 0.68, metalness: 0.02, side: THREE.DoubleSide });
    const silverTrim = new THREE.MeshStandardMaterial({ color: 0xd4d0c4, roughness: 0.42, metalness: 0.3 });
    const staffWood = new THREE.MeshStandardMaterial({ color: 0xd9d0bc, roughness: 0.62, metalness: 0.05 });

    // Ankle-length flared white robe skirt over legs (hides minifig hip blocks, shows boot toes)
    const skirt = new THREE.Group();
    this.hips.add(skirt);
    const skirtMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.40, 0.74, 16, 1, true), whiteRobe);
    skirtMesh.position.y = -0.35;
    skirtMesh.castShadow = true; skirtMesh.receiveShadow = true;
    skirt.add(skirtMesh);
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.395, 0.016, 8, 24), silverTrim);
    hem.rotation.x = Math.PI / 2; hem.position.y = -0.71;
    skirt.add(hem);
    this.robeSkirt = skirt;

    // Wide wizard sleeve cuffs on both forearms
    for (const arm of [this.armL, this.armR]) {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.13, 0.2, 12), whiteRobe);
      cuff.position.y = -0.13;
      cuff.castShadow = true;
      arm.el.add(cuff);
    }

    // Long flowing back robe drape attached to cape so it sways with movement
    const drapeGeo = new THREE.BufferGeometry();
    drapeGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.25, 0.50, -0.20, 0.25, 0.50, -0.20, 0.40, -0.68, -0.30, -0.40, -0.68, -0.30,
    ], 3));
    drapeGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
    drapeGeo.setIndex([0, 2, 1, 0, 3, 2]);
    drapeGeo.computeVertexNormals();
    const drape = new THREE.Mesh(drapeGeo, whiteRobe);
    drape.castShadow = true; drape.receiveShadow = true;
    this.cape.add(drape);

    // Brooch on chest (white-silver star gem)
    const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), new THREE.MeshStandardMaterial({ color: 0xeef8ff, emissive: 0x8cc8ff, emissiveIntensity: 0.45, roughness: 0.2 }));
    brooch.position.set(0, 0.46, 0.185);
    this.torso.add(brooch);

    // Custom gnarled white-ash wizard staff held in right hand
    const staff = new THREE.Group();
    this.armR.hand.add(staff);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.033, 2.25, 10), staffWood);
    shaft.position.y = 0.12; shaft.castShadow = true;
    staff.add(shaft);
    const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.017, 8, 20), staffWood);
    crownRing.position.y = 1.24; crownRing.rotation.x = Math.PI / 2;
    staff.add(crownRing);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const prong = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.22, 6), staffWood);
      prong.position.set(Math.cos(a) * 0.065, 1.31, Math.sin(a) * 0.065);
      prong.rotation.z = -Math.cos(a) * 0.35;
      prong.rotation.x = Math.sin(a) * 0.35;
      staff.add(prong);
    }
    this.crystalMat = new THREE.MeshBasicMaterial({ color: 0xfff8de });
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), this.crystalMat);
    this.crystal.position.y = 1.34;
    staff.add(this.crystal);

    const glowTex = makeStaffGlowTexture();
    this.haloMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: 0xfff0c4, transparent: true, opacity: 0.65,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), this.haloMat);
    this.halo.position.y = 1.34;
    this.halo.layers.set(2);
    staff.add(this.halo);
    const halo2 = this.halo.clone();
    halo2.rotation.y = Math.PI / 2;
    staff.add(halo2);
    this.haloCross = halo2;
    this.staff = staff;

    // Glamdring (elven sword) sheathed on left hip (LEGO scale silver-blue blade)
    const sword = new THREE.Group();
    this.hips.add(sword);
    sword.position.set(0.29, 0.04, -0.01);
    sword.rotation.set(-0.22, 0, -0.18);
    const hiltMat = new THREE.MeshStandardMaterial({ color: 0xdce6ee, metalness: 0.55, roughness: 0.3 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xd8ecff, emissive: 0x5ea8ff, emissiveIntensity: 0.35, metalness: 0.6, roughness: 0.25 });
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.034, 0.06), hiltMat);
    sword.add(cross);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8), new THREE.MeshStandardMaterial({ color: 0x3a4a58, roughness: 0.6 }));
    grip.position.y = 0.08; sword.add(grip);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.78, 0.024), bladeMat);
    blade.position.y = -0.42; sword.add(blade);
    this.sword = sword;
    this.glamdringHome = { position: sword.position.clone(), rotation: sword.rotation.clone() };
    this.glamdringTimer = 0;

    // Wizard light ward bubble (block / parry) — additive soft blue sphere + floor rune ring on layer 2
    this.wardMat = new THREE.MeshBasicMaterial({
      color: 0xbfe6ff, transparent: true, opacity: 0.2,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.wardBubble = new THREE.Mesh(new THREE.SphereGeometry(2.05, 24, 16), this.wardMat);
    this.wardBubble.position.y = 1.15;
    this.wardBubble.layers.set(2);
    this.wardBubble.visible = false;
    this.root.add(this.wardBubble);
    this.wardRingMat = new THREE.MeshBasicMaterial({
      color: 0xd8f2ff, transparent: true, opacity: 0.45,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.wardRing = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.95, 40), this.wardRingMat);
    this.wardRing.rotation.x = -Math.PI / 2;
    this.wardRing.position.y = 0.07;
    this.wardRing.layers.set(2);
    this.wardRing.visible = false;
    this.root.add(this.wardRing);

    this.phase = 0;
    this.time = 0;
    this.yaw = Math.PI;
    this.root.rotation.y = this.yaw;
    this.swordDrawn = true;
    this.beaconOn = false;
    this.attackTimer = 0;
    this.attackDuration = 0.48;
    this.attackKind = 'bolt';
    this.comboStep = 0;
    this.blockActive = false;
    this.rollTimer = 0;
    this.rollDuration = 0.52;
    this.parryFlash = 0;
    this.freezeTimer = 0;
    this.defeatTimer = 0;
    this.combatPaused = false;
    this.kneel = false;
    this.bladeGlow = 0.2;
    this._haloSmooth = 0.5;
  }

  resetGlamdring() {
    this.hips.add(this.sword);
    this.sword.position.copy(this.glamdringHome.position);
    this.sword.rotation.copy(this.glamdringHome.rotation);
    this.glamdringTimer = 0;
    this.attackTimer = 0;
    this.attackKind = 'bolt';
  }

  sheathe() { this.resetGlamdring(); this.swordDrawn = true; }
  unsheathe() { this.swordDrawn = true; }

  toggleSword() {
    this.beaconOn = !this.beaconOn;
    this.swordDrawn = true;
    return this.beaconOn;
  }

  setBladeGlow(v) {
    this.bladeGlow = THREE.MathUtils.clamp(v || 0, 0, 1);
  }

  glamdringLunge(duration = 0.58) {
    this.glamdringTimer = duration;
    this.armL.hand.add(this.sword);
    this.sword.position.set(0, 0, 0);
    this.sword.rotation.set(0, 0, 0);
    this.attackKind = 'glamdring';
    this.attackDuration = duration;
    this.attackTimer = duration;
  }

  update(dt, moveSpeed, sprinting, onGround) {
    this.swordDrawn = true;
    if (this.combatPaused) return;
    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      return;
    }
    this.time += dt;
    const dampDt = Math.min(dt, 0.1);
    if (this.attackTimer > 0) this.attackTimer = Math.max(0, this.attackTimer - dampDt);
    if (this.glamdringTimer > 0) {
      this.glamdringTimer = Math.max(0, this.glamdringTimer - dampDt);
      if (this.glamdringTimer <= 0) {
        this.hips.add(this.sword);
        this.sword.position.copy(this.glamdringHome.position);
        this.sword.rotation.copy(this.glamdringHome.rotation);
      }
    }

    const amp = Math.min(1, (moveSpeed || 0) / 4.6);
    if (onGround !== false && moveSpeed > 0.15) this.phase += dt * (5.6 + moveSpeed * 1.3);
    else this.phase += dt * 1.1;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);

    let hipsY = this.baseHipY;
    let hipsRotX = 0, hipsRotY = 0, torsoRotX = 0, torsoRotY = 0, headRotX = 0;
    let legLX = 0, legRX = 0, kneeL = 0, kneeR = 0;
    if (onGround !== false && moveSpeed > 0.15) {
      legLX = -s * 0.40 * amp; legRX = s * 0.40 * amp;
      kneeL = Math.max(0, s) * 0.12 * amp; kneeR = Math.max(0, -s) * 0.12 * amp;
      hipsY = this.baseHipY + Math.abs(c) * 0.016 * amp;
    } else if (onGround === false) {
      legLX = -0.25; legRX = 0.2;
    }
    torsoRotX = sprinting && moveSpeed > 2 ? 0.08 : 0.02;
    headRotX = Math.sin(this.time * 0.7) * 0.02;
    const swing = s * 0.26 * amp;

    let armLX = swing * 0.7, armLZ = 0.06, elLX = -0.15;
    let armRX = -0.58 - swing * 0.4, armRZ = -0.06, elRX = -0.32; // right hand holding staff forward-ready

    if (this.attackTimer > 0 && !this.blockActive) {
      const dur = Math.max(0.05, this.attackDuration || 0.3);
      const t = THREE.MathUtils.clamp(1 - this.attackTimer / dur, 0, 1);
      if (this.attackKind === 'glamdring') {
        const k = Math.sin(t * Math.PI);
        armLX = -0.55 - 1.75 * k;
        armLZ = -0.28 * k;
        elLX = -0.2 - 0.55 * k;
        torsoRotY = 0.35 * k;
        hipsRotY = 0.18 * k;
      } else if (this.attackKind === 'shockwave') {
        if (t < 0.42) {
          const k = (t / 0.42) ** 0.85;
          armRX = -0.7 - 2.1 * k; armLX = -0.5 - 1.95 * k;
          armRZ = -0.12 - 0.1 * k; armLZ = 0.1 + 0.22 * k;
          elRX = -0.3 + 0.2 * k; elLX = -0.3;
          torsoRotX = -0.2 * k; hipsY += 0.06 * k;
        } else if (t < 0.75) {
          const k = ((t - 0.42) / 0.33) ** 0.65;
          armRX = -2.8 + 2.05 * k; armLX = -2.45 + 1.55 * k;
          armRZ = -0.2 + 0.14 * k; armLZ = 0.32 - 0.16 * k;
          elRX = -0.1 - 0.35 * k; elLX = -0.15 - 0.35 * k;
          torsoRotX = -0.2 + 0.68 * k; hipsY += 0.06 - 0.22 * k;
        } else {
          const k = (t - 0.75) / 0.25;
          armRX = -0.75 + ( -0.58 + 0.75 ) * k; armLX = -0.9 + 0.9 * k;
          torsoRotX = 0.48 * (1 - k) + 0.02 * k;
          hipsY = this.baseHipY - 0.16 * (1 - k);
        }
      } else {
        // Staff bolt thrust / Glamdring strike
        if (t < 0.25) {
          const k = t / 0.25;
          armRX = -0.6 - 0.95 * k; elRX = -0.35 + 0.28 * k;
          torsoRotY = -0.32 * k;
        } else {
          const k = (t - 0.25) / 0.75;
          const e = Math.sin(k * Math.PI);
          armRX = -1.55 + 0.95 * k; armRZ = -0.08 - 0.12 * e;
          elRX = -0.07 - 0.25 * k;
          torsoRotY = -0.32 + 0.58 * Math.min(1, k * 2.5) - 0.26 * k;
          hipsRotY = torsoRotY * 0.3;
        }
        armLX = -0.7 - 0.25 * Math.sin(t * Math.PI);
      }
    }

    if (this.blockActive && this.rollTimer <= 0) {
      armRX = -1.18; armRZ = -0.34; elRX = -0.48;
      armLX = -1.02; armLZ = 0.32; elLX = -0.62;
      torsoRotY = -0.18;
    }

    if (this.parryFlash > 0) {
      armRX = -1.65; armRZ = -0.15; elRX = -0.1;
      armLX = -1.2; torsoRotY += 0.2;
    }

    if (this.rollTimer > 0) {
      const p = THREE.MathUtils.clamp(1 - this.rollTimer / Math.max(0.05, this.rollDuration || 0.52), 0, 1);
      const th = p * Math.PI * 2;
      hipsRotX = th;
      hipsY = 0.52 + 0.36 * Math.abs(Math.cos(th));
      legLX = -1.0; legRX = -0.9; kneeL = 1.05; kneeR = 1.0;
      armRX = -1.4; armLX = -1.35; elRX = -0.5; elLX = -0.5;
      torsoRotX = 0.38; headRotX = 0.28;
    }

    // Downed ally kneel OR P1 defeat pose
    if (this.defeatTimer > 0) {
      hipsRotX = 0.48; hipsY = this.baseHipY * 0.44;
      legLX = -1.25; legRX = -1.25; kneeL = 1.45; kneeR = 1.45;
      torsoRotX = 0.55; headRotX = 0.32;
      armRX = -0.3; armLX = -0.3; elRX = -0.2; elLX = -0.2;
    } else if (this.kneel) {
      hipsY = this.baseHipY * 0.56;
      legLX = -0.95; legRX = 0.2; kneeL = 1.35; kneeR = 0.9;
      torsoRotX = 0.42; headRotX = 0.42;
      armRX = -0.55; armLX = -0.45; elRX = -0.4; elLX = -0.4;
      hipsRotX = 0.1;
    }

    this.legL.g.rotation.x = legLX; this.legR.g.rotation.x = legRX;
    this.legL.knee.rotation.x = kneeL; this.legR.knee.rotation.x = kneeR;
    this.hips.position.y = hipsY;
    this.hips.rotation.x = hipsRotX; this.hips.rotation.y = hipsRotY;
    this.torso.rotation.x = torsoRotX; this.torso.rotation.y = torsoRotY;
    this.head.rotation.x = headRotX - torsoRotX * 0.45;
    this.head.rotation.y = this.rollTimer > 0 || this.kneel || this.defeatTimer > 0 ? 0 : Math.sin(this.time * 0.43) * 0.04;
    this.armL.sh.rotation.x = armLX; this.armL.sh.rotation.z = armLZ; this.armL.el.rotation.x = elLX;
    this.armR.sh.rotation.x = armRX; this.armR.sh.rotation.z = armRZ; this.armR.el.rotation.x = elRX;
    this.cape.rotation.x = Math.max(-0.36, -0.04 - amp * 0.12 + Math.sin(this.time * 3.2) * (0.01 + amp * 0.03));

    // Staff crystal & halo glow (radiance beacon F / Mordor blade glow / bolt flash)
    const castingBoost = (this.attackTimer > 0 && this.attackKind === 'bolt') ? Math.sin(Math.min(1, (1 - this.attackTimer / 0.3)) * Math.PI) * 0.8 : 0;
    const baseGlow = (this.beaconOn ? 1.0 : 0.38) + this.bladeGlow * 0.35 + castingBoost;
    this._haloSmooth += (baseGlow - this._haloSmooth) * Math.min(1, dt * 10);
    const pulse = 1 + 0.08 * Math.sin(this.time * 6.5);
    const hScale = (0.65 + this._haloSmooth * 0.75) * pulse;
    this.halo.scale.setScalar(hScale);
    this.haloCross.scale.setScalar(hScale);
    this.haloMat.opacity = Math.min(1, 0.38 + this._haloSmooth * 0.45);
    this.crystal.scale.setScalar(1 + this._haloSmooth * 0.28);

    // Ward bubble & floor ring
    const wardOn = this.blockActive || this.parryFlash > 0;
    this.wardBubble.visible = wardOn;
    this.wardRing.visible = wardOn;
    if (wardOn) {
      const flash = this.parryFlash > 0 ? this.parryFlash / 0.25 : 0;
      const s = 1 + 0.06 * Math.sin(this.time * 12) + flash * 0.22;
      this.wardBubble.scale.setScalar(s);
      this.wardMat.opacity = 0.18 + flash * 0.3;
      this.wardRing.rotation.z = this.time * 1.5;
    }
  }
}
