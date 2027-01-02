import * as THREE from 'three';
import { buildMinifig } from './minifig.js';

export class Aragorn {
  constructor(T, scene) {
    const rig = buildMinifig(T, {
      id: 'aragorn', nameEn: 'Aragorn', cloth: 0x665e42, legColor: 0x625b46,
      hair: 0x433125, cloak: 0x496844, leather: 0x503824, trim: 0xc4b07a,
      beard: 'short', prop: null,
    });
    Object.assign(this, rig);
    this.root.name = 'Aragorn · LEGO minifigure';
    scene.add(this.root);
    this.sheathedState = true;
    this.sheathe();
    this.phase = 0;
    this.yaw = Math.PI;
    this.root.rotation.y = this.yaw;
    this.swordDrawn = false;
    this.drawBlend = 0;
    this.attackTimer = 0;
    this.attackDuration = 0.48;
    this.time = 0;

    // Combat pose fields driven by CombatManager (rollTimer / blockActive / parryFlash owned there).
    this.attackKind = 'light';
    this.comboStep = 0;
    this.blockActive = false;
    this.rollTimer = 0;
    this.rollDuration = 0.52;
    this.parryFlash = 0;
    this.freezeTimer = 0;
    this.defeatTimer = 0;
    this.bladeGlow = 0;
    this.bladeMat = null;
    const glowMats = [];
    if (this.sword) {
      this.sword.traverse((o) => {
        if (o.isMesh && o.position.y > 0.18 && o.material && o.material.isMeshStandardMaterial) {
          const m = o.material.clone();
          m.emissive = new THREE.Color(0x7fb6ff);
          m.emissiveIntensity = 0;
          o.material = m;
          glowMats.push(m);
        }
      });
    }
    this._bladeMats = glowMats;
  }

  sheathe() {
    this.scabbard.add(this.sword);
    this.sword.position.set(0, 0, 0);
    this.sword.rotation.set(0, 0, Math.PI);
    this.sheathedState = true;
    this.swordDrawn = false;
  }

  unsheathe() {
    this.armR.hand.add(this.sword);
    this.sword.position.set(0, 0, 0);
    this.sword.rotation.set(0, 0, Math.PI);
    this.sheathedState = false;
    this.swordDrawn = true;
  }

  toggleSword() {
    this.swordDrawn = !this.swordDrawn;
    if (this.swordDrawn) {
      this.unsheathe();
      this.attackTimer = 0.22;
      this.attackKind = 'light';
      this.attackDuration = 0.48;
    } else {
      this.sheathe();
    }
    return this.swordDrawn;
  }

  setBladeGlow(v) {
    this.bladeGlow = THREE.MathUtils.clamp(v || 0, 0, 1);
  }

  attack() {
    if (!this.swordDrawn) this.toggleSword();
    else if (this.attackTimer <= 0) {
      this.attackKind = 'light';
      this.attackDuration = 0.48;
      this.attackTimer = this.attackDuration;
    }
  }

  update(dt, moveSpeed, sprinting, onGround) {
    // Keep visual sword attachment consistent with swordDrawn even if sheathed directly.
    if (this.swordDrawn && this.sheathedState) this.unsheathe();
    else if (!this.swordDrawn && !this.sheathedState) this.sheathe();
    if (this.combatPaused) return;
    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      return;
    }
    this.time += dt;
    const damp = Math.min(1, dt * 12);
    if (this.attackTimer > 0) this.attackTimer = Math.max(0, this.attackTimer - dt);

    const amp = Math.min(1, moveSpeed / 4.6);
    if (moveSpeed > 0.15 && onGround) this.phase += dt * (6 + moveSpeed * 1.4);
    else this.phase += dt * 1.2;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);

    // Locomotion baseline (explicit assignments prevent residual combat rotations).
    let hipsY = this.baseHipY;
    let hipsRotX = 0, hipsRotY = 0, torsoRotX = 0, torsoRotY = 0, headRotX = 0;
    let legLX = 0, legRX = 0, kneeL = 0, kneeR = 0;
    if (onGround && moveSpeed > 0.15) {
      legLX = -s * 0.52 * amp; legRX = s * 0.52 * amp;
      kneeL = Math.max(0, s) * 0.14 * amp; kneeR = Math.max(0, -s) * 0.14 * amp;
      hipsY = this.baseHipY + Math.abs(c) * 0.018 * amp;
    } else if (!onGround) {
      legLX = -0.3; legRX = 0.22; kneeL = 0.18; kneeR = 0.12;
    }
    torsoRotX = sprinting && moveSpeed > 2 ? 0.07 : moveSpeed > 0.3 ? 0.025 : 0;
    headRotX = Math.sin(this.time * 0.7) * 0.025;
    const swing = s * 0.40 * amp;

    let armLX = swing, armLZ = 0.04, elLX = -0.10 - Math.max(0, swing) * 0.14;
    let armRX = 0, armRZ = 0, elRX = -0.12;

    const bladeOut = this.swordDrawn || this.attackTimer > 0 || this.blockActive;
    const bTarget = bladeOut ? 1 : 0;
    this.drawBlend += (bTarget - this.drawBlend) * Math.min(1, dt * 13);
    const b = this.drawBlend;
    armRX = (-swing * 0.65) * (1 - b) + (-0.75 + swing * 0.2) * b;
    armRZ = 0.03 * (1 - b) - 0.10 * b;
    elRX = -0.12 * (1 - b) - 0.55 * b;

    // Light / heavy sword swings driven by CombatManager fields.
    if (this.attackTimer > 0 && !this.blockActive) {
      const dur = Math.max(0.05, this.attackDuration || 0.48);
      const t = THREE.MathUtils.clamp(1 - this.attackTimer / dur, 0, 1);
      if (this.attackKind === 'torch') {
        const k = Math.sin(t * Math.PI);
        armLX = -1.05 - 0.25 * k;
        armLZ = 0.45;
        elLX = -0.25;
      } else if (this.attackKind === 'heavy') {
        if (t < 0.5) {
          const k = (t / 0.5) ** 0.8;
          armRX = -0.8 - 1.95 * k;
          armLX = -0.5 - 1.85 * k;
          armRZ = -0.16; armLZ = 0.24;
          elRX = -0.35 * (1 - k); elLX = -0.45;
          torsoRotX = -0.16 * k;
          torsoRotY = -0.28 * k;
          hipsY += 0.04 * k;
        } else if (t < 0.78) {
          const k = ((t - 0.5) / 0.28) ** 0.7;
          armRX = -2.75 + 2.35 * k;
          armLX = -2.35 + 1.85 * k;
          armRZ = -0.16 + 0.2 * k; armLZ = 0.24 - 0.18 * k;
          elRX = -0.05; elLX = -0.15;
          torsoRotX = -0.16 + 0.62 * k;
          torsoRotY = -0.28 + 0.24 * k;
          hipsY -= 0.10 * k;
        } else {
          const k = (t - 0.78) / 0.22;
          armRX = -0.40 - 0.35 * k;
          armLX = -0.50 - 0.2 * k;
          torsoRotX = 0.46 * (1 - k);
          torsoRotY = -0.04;
        }
      } else {
        const step = this.comboStep || 0;
        let slashX = 0, slashZ = 0, twist = 0;
        if (step === 0) {
          // Active hit window t 0.286..0.571 sits inside fast sweep [0.26..0.60].
          if (t < 0.26) { const k = t / 0.26; slashX = -1.55 * k; slashZ = -0.95 * k; twist = -0.45 * k; }
          else { const k = Math.min(1, (t - 0.26) / 0.34); const e = k * k * (3 - 2 * k); slashX = -1.55 + 0.95 * e; slashZ = -0.95 + 1.95 * e; twist = -0.45 + 0.95 * e; }
        } else if (step === 1) {
          if (t < 0.28) { const k = t / 0.28; slashX = -1.6 * k; slashZ = 1.05 * k; twist = 0.48 * k; armLZ = -0.35 * k; }
          else { const k = Math.min(1, (t - 0.28) / 0.34); const e = k * k * (3 - 2 * k); slashX = -1.6 + 1.05 * e; slashZ = 1.05 - 2.15 * e; twist = 0.48 - 1.08 * e; }
        } else {
          if (t < 0.32) { const k = t / 0.32; slashX = -2.25 * k; slashZ = -0.45 * k; twist = -0.85 * k; }
          else { const k = Math.min(1, (t - 0.32) / 0.34); const e = k * k * (3 - 2 * k); slashX = -2.25 + 2.05 * e; slashZ = -0.45 + 0.85 * e; twist = -0.85 + 1.75 * e; torsoRotX = 0.32 * Math.sin(e * Math.PI); }
          armLX = -0.9 - 0.6 * Math.sin(Math.min(1, t / 0.66) * Math.PI);
          hipsY -= 0.04;
        }
        armRX = (-0.75) * (1 - b) + (-0.75) * b + slashX;
        armRZ = -0.10 + slashZ;
        elRX = -0.42 + 0.2 * Math.sin(t * Math.PI);
        torsoRotY = twist;
        hipsRotY = -twist * (step === 2 ? 0.48 : 0.3);
      }
    }

    if (this.blockActive && this.rollTimer <= 0) {
      armRX = -1.22; armRZ = -0.42; elRX = -0.82;
      armLX = -0.95; armLZ = 0.36; elLX = -0.7;
      torsoRotY = -0.26;
      torsoRotX = 0.05;
    }

    if (this.parryFlash > 0) {
      armRX = -1.55; armRZ = -0.2; elRX = -0.12;
      torsoRotY += 0.22;
    }

    // Dodge roll: positive Rx pitches local +Z forward toward -Y first (head-over-heels forward).
    if (this.rollTimer > 0) {
      const p = THREE.MathUtils.clamp(1 - this.rollTimer / Math.max(0.05, this.rollDuration), 0, 1);
      const th = p * Math.PI * 2;
      hipsRotX = th;
      hipsY = 0.55 + 0.37 * Math.abs(Math.cos(th));
      legLX = -1.05; legRX = -0.95; kneeL = 1.1; kneeR = 1.0;
      armRX = -1.5; armLX = -1.4; armRZ = -0.2; armLZ = 0.2; elRX = -0.6; elLX = -0.6;
      torsoRotX = 0.4; torsoRotY = 0; headRotX = 0.3;
    }

    // Non-graphic minifig collapse on player defeat.
    if (this.defeatTimer > 0) {
      hipsRotX = 0.5; hipsY = this.baseHipY * 0.44;
      legLX = -1.3; legRX = -1.3; kneeL = 1.5; kneeR = 1.5;
      torsoRotX = 0.55; torsoRotY = 0; headRotX = 0.35;
      armRX = -0.25; armLX = -0.25; armRZ = 0.08; armLZ = -0.08; elRX = -0.2; elLX = -0.2;
      this.drawBlend *= 0.9;
    }

    this.legL.g.rotation.x = legLX; this.legR.g.rotation.x = legRX;
    this.legL.knee.rotation.x = kneeL; this.legR.knee.rotation.x = kneeR;
    this.hips.position.y = hipsY;
    this.hips.rotation.x = hipsRotX; this.hips.rotation.y = hipsRotY;
    this.torso.rotation.x = torsoRotX; this.torso.rotation.y = torsoRotY;
    this.head.rotation.x = headRotX - torsoRotX * 0.5;
    this.head.rotation.y = this.rollTimer > 0 || this.defeatTimer > 0 ? 0 : Math.sin(this.time * 0.43) * 0.045;
    this.armL.sh.rotation.x = armLX; this.armL.sh.rotation.z = armLZ; this.armL.el.rotation.x = elLX;
    this.armR.sh.rotation.x = armRX; this.armR.sh.rotation.z = armRZ; this.armR.el.rotation.x = elRX;
    this.cape.rotation.x = Math.max(-0.32, -0.025 - amp * 0.10 + Math.sin(this.time * 3.5) * (0.008 + amp * 0.025));

    const glowTarget = bladeOut ? this.bladeGlow : 0;
    this._glowSmooth = (this._glowSmooth ?? 0) + (glowTarget - (this._glowSmooth ?? 0)) * Math.min(1, dt * 8);
    for (const m of this._bladeMats) m.emissiveIntensity = this._glowSmooth * 0.95;
  }
}
