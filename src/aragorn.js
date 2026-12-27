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
  }

  sheathe() {
    this.scabbard.add(this.sword);
    this.sword.position.set(0, 0, 0);
    this.sword.rotation.set(0, 0, Math.PI);
    this.sheathedState = true;
  }

  unsheathe() {
    this.armR.hand.add(this.sword);
    this.sword.position.set(0, 0, 0);
    this.sword.rotation.set(0, 0, Math.PI);
    this.sheathedState = false;
  }

  toggleSword() {
    this.swordDrawn = !this.swordDrawn;
    if (this.swordDrawn) {
      this.unsheathe();
      this.attackTimer = 0.22;
    } else {
      this.sheathe();
    }
    return this.swordDrawn;
  }

  attack() {
    if (!this.swordDrawn) this.toggleSword();
    else if (this.attackTimer <= 0) this.attackTimer = this.attackDuration;
  }

  update(dt, moveSpeed, sprinting, onGround) {
    this.time += dt;
    const amp = Math.min(1, moveSpeed / 4.6);
    if (moveSpeed > 0.15 && onGround) this.phase += dt * (6 + moveSpeed * 1.4);
    else this.phase += dt * 1.2;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    if (onGround && moveSpeed > 0.15) {
      this.legL.g.rotation.x = -s * 0.52 * amp;
      this.legR.g.rotation.x = s * 0.52 * amp;
      this.legL.knee.rotation.x = Math.max(0, s) * 0.14 * amp;
      this.legR.knee.rotation.x = Math.max(0, -s) * 0.14 * amp;
      this.hips.position.y = this.baseHipY + Math.abs(c) * 0.018 * amp;
    } else if (!onGround) {
      this.legL.g.rotation.x = -0.3;
      this.legR.g.rotation.x = 0.22;
      this.legL.knee.rotation.x = 0.18;
      this.legR.knee.rotation.x = 0.12;
    } else {
      const damp = Math.min(1, dt * 12);
      for (const leg of [this.legL, this.legR]) {
        leg.g.rotation.x *= 1 - damp;
        leg.knee.rotation.x *= 1 - damp;
      }
      this.hips.position.y += (this.baseHipY - this.hips.position.y) * damp;
    }
    const lean = sprinting && moveSpeed > 2 ? 0.07 : moveSpeed > 0.3 ? 0.025 : 0;
    this.torso.rotation.x += (lean - this.torso.rotation.x) * Math.min(1, dt * 9);
    this.head.rotation.x = Math.sin(this.time * 0.7) * 0.025 - this.torso.rotation.x;
    this.head.rotation.y = Math.sin(this.time * 0.43) * 0.045;
    const swing = s * 0.40 * amp;
    this.armL.sh.rotation.x = swing;
    this.armL.sh.rotation.z = 0.04;
    this.armL.el.rotation.x = -0.10 - Math.max(0, swing) * 0.14;
    if (this.attackTimer > 0) this.attackTimer = Math.max(0, this.attackTimer - dt);
    let slashX = 0, slashZ = 0, twist = 0;
    if (this.attackTimer > 0) {
      const t = 1 - this.attackTimer / this.attackDuration;
      if (t < 0.3) {
        const k = t / 0.3;
        slashX = -1.4 * k; slashZ = -0.75 * k; twist = -0.42 * k;
      } else {
        const k = (t - 0.3) / 0.7;
        slashX = -1.4 + k * 0.95; slashZ = -0.75 + k * 1.55; twist = -0.42 + k * 0.88;
      }
    }
    const blend = Math.min(1, dt * 13);
    this.drawBlend += ((this.swordDrawn || this.attackTimer > 0 ? 1 : 0) - this.drawBlend) * blend;
    const b = this.drawBlend;
    this.armR.sh.rotation.x = (-swing * 0.65) * (1 - b) + (-0.75 + swing * 0.2) * b + slashX;
    this.armR.sh.rotation.z = 0.03 * (1 - b) - 0.10 * b + slashZ;
    this.armR.el.rotation.x = -0.12 * (1 - b) - 0.55 * b;
    this.torso.rotation.y = twist - swing * 0.035;
    this.hips.rotation.y = -twist * 0.3;
    this.cape.rotation.x = -0.025 - amp * 0.10 + Math.sin(this.time * 3.5) * (0.008 + amp * 0.025);
  }
}
