import * as THREE from 'three';
import { mordorPlayableClamp } from './mordor-geo.js';

const P2_CODES = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Enter', 'NumpadEnter', 'ShiftRight', 'Period', 'Slash',
]);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class PartyManager {
  constructor({ scene, physics, combat, pos, rigs, onSwapRig = null, onNotify = null, onStateChange = null } = {}) {
    this.scene = scene;
    this.physics = physics;
    this.combat = combat;
    this.pos = pos;
    this.onSwapRig = onSwapRig;
    this.onNotify = onNotify || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.maxHpBonusProvider = null;

    this.duo = false;
    this.p2Human = false;
    this.activeId = 'aragorn';
    this._birdMode = false;
    this._paused = false;
    this._camYaw = 0;
    this._camPitch = 0.1;
    this.p2Keys = new Set();
    this.p2ParryHoldSeen = false;

    this.heroes = {
      aragorn: this._makeHero('aragorn', rigs?.aragorn, 'Aragorn', '阿拉贡', 'Ranger of the North', '北方游侠', pos),
      gandalf: this._makeHero('gandalf', rigs?.gandalf, 'Gandalf', '甘道夫', 'White Wizard', '白袍巫师', pos),
    };
    if (this.scene) {
      for (const h of Object.values(this.heroes)) {
        if (h.rig.root && !h.rig.root.parent) this.scene.add(h.rig.root);
      }
    }
    this.heroes.gandalf.rig.root.visible = false;
    this.combat.heroKind = 'aragorn';
    this.combat.aragorn = this.heroes.aragorn.rig;
    this.combat.heroTargets = [];
  }

  _makeHero(id, rig, nameEn, nameZh, roleEn, roleZh, startPos) {
    const r = rig || {
      root: new THREE.Group(), yaw: Math.PI, swordDrawn: id === 'aragorn', attackTimer: 0, attackDuration: 0.4,
      attackKind: 'light', blockActive: false, parryFlash: 0, rollTimer: 0, rollDuration: 0.5,
      update() {}, toggleSword() { return true; }, setBladeGlow() {},
    };
    r.yaw = Number.isFinite(r.yaw) ? r.yaw : Math.PI;
    r.kneel = false;
    r.root.position.copy(startPos);
    return {
      id, kind: id, nameEn, nameZh, roleEn, roleZh,
      rig: r, pos: new THREE.Vector3().copy(startPos),
      hp: this.combat.playerMaxHp, down: false, downTimer: 0,
      hurtCd: 0, parryTimer: 0, parryFlash: 0, block: false, blockHold: 0,
      atkCd: 0, heavyCd: 0, boltCd: 0, shockCd: 0,
      rollTimer: 0, rollDuration: 0.5, rollDirX: 0, rollDirZ: -1,
      vx: 0, vz: 0, combo: 0, targetDesc: null,
    };
  }

  get active() { return this.heroes[this.activeId]; }
  get activeKind() { return this.activeId; }
  get companion() { return this.heroes[this.activeId === 'aragorn' ? 'gandalf' : 'aragorn']; }

  _maxHp() {
    return this.combat.playerMaxHp + (this.maxHpBonusProvider ? (this.maxHpBonusProvider() || 0) : 0);
  }

  notify(msg) { this.onNotify(msg); }

  _resetTransientCombat() {
    const c = this.combat;
    c.currentSwing = null;
    c.queuedLight = false;
    c.comboWindow = 0;
    c.setBlock(false);
    c.lockTarget = null;
    c.rollTimer = 0;
    c.parryTimer = 0;
    this.combat.resetTechniqueChain?.();
    for (const h of Object.values(this.heroes)) h.rig.resetGlamdring?.();
  }

  switchHero() {
    if (this.combat.playerDownTimer > 0) {
      this.notify('Recover first · 重整旗鼓后再切换');
      return false;
    }
    const a = this.active, b = this.companion;
    if (this.duo && b.down) {
      this.notify(`${b.nameEn} is down — revive them near with E · 同伴倒地，先靠近按 E 扶起`);
      return false;
    }

    a.hp = this.combat.playerHp;
    a.pos.copy(this.pos);
    this._resetTransientCombat();

    if (this.duo) {
      // Swap control cleanly at each other's current world positions (never stacked).
      this.pos.copy(b.pos);
      a.rig.rollTimer = 0; a.rig.blockActive = false;
    } else {
      // Single-hero character switch in place (both occupy the proven wall-free player spot).
      if (b.hp <= 0 || b.down) { b.hp = this._maxHp(); b.down = false; b.downTimer = 0; b.rig.kneel = false; }
      b.pos.copy(this.pos);
    }

    this.activeId = b.id;
    b.down = false; b.rig.kneel = false;
    b.rollTimer = 0; b.rig.rollTimer = 0; b.rig.rollDuration = b.rig.rollDuration || 0.5;
    b.rig.parryFlash = 0;
    b.rig.yaw = a.rig.yaw ?? Math.PI;
    b.rig.root.position.copy(this.pos);
    b.rig.root.rotation.y = b.rig.yaw;

    this.combat.playerHp = clamp(b.hp, 1, this.combat.playerMaxHp);
    this.combat.heroKind = b.kind;
    if (b.kind === 'gandalf') b.rig.swordDrawn = true;
    if (this.onSwapRig) this.onSwapRig(b.rig, b.kind);
    else this.combat.aragorn = b.rig;
    this.combat.aragorn = b.rig;

    this._syncHeroTargets();
    this.syncVisibility(this._birdMode);
    this._refreshMainHudState();
    this.onStateChange(this.getSummary());
    this.notify(`Playing as ${b.nameEn} · 已切换为${b.nameZh}`);
    return true;
  }

  toggleDuo(force) {
    const next = typeof force === 'boolean' ? force : !this.duo;
    if (next === this.duo) return this.duo;
    const a = this.active;
    a.pos.copy(this.pos); a.hp = this.combat.playerHp;
    this.duo = next;
    if (this.duo) {
      const c = this.companion;
      this._placeBeside(c, a.pos, 3.6);
      if (c.down || c.hp <= 0) {
        c.down = false; c.downTimer = 0; c.rig.kneel = false;
        c.hp = this._maxHp() * 0.65;
      }
      c.rig.kneel = false;
      c.rig.root.position.copy(c.pos);
      c.rig.yaw = a.rig.yaw;
      c.rig.root.rotation.y = c.rig.yaw;
      this.notify('Duo Co-op on · 阿拉贡与甘道夫并肩作战（Y 关闭，J 切换双人键位）');
    } else {
      this.p2Human = false;
      this.p2Keys.clear();
      const c = this.companion;
      c.block = false; c.rig.blockActive = false;
      this.combat.heroTargets = [];
      this.notify('Single hero mode · 单人模式');
    }
    this._syncHeroTargets();
    this.syncVisibility(this._birdMode);
    this._refreshMainHudState();
    this.onStateChange(this.getSummary());
    return this.duo;
  }

  toggleP2Human(force) {
    const next = typeof force === 'boolean' ? force : !this.p2Human;
    if (next && !this.duo) this.toggleDuo(true);
    this.p2Human = next;
    this.p2Keys.clear();
    if (!next) {
      const c = this.companion;
      c.block = false; c.rig.blockActive = false;
    }
    this._refreshMainHudState();
    this.onStateChange(this.getSummary());
    this.notify(this.p2Human
      ? 'Local 2P keyboard ON · 双人键盘开启：方向键移动，Enter 攻击，右Shift 重击/魔法，. 格挡弹反，/ 翻滚'
      : (this.duo ? 'Companion AI · 同伴交由 AI 作战' : 'Single hero mode'));
    return this.p2Human;
  }

  setP2Key(code, down, repeat = false) {
    if (!P2_CODES.has(code)) return false;
    if (!this.duo || !this.p2Human) return false;
    const was = this.p2Keys.has(code);
    if (down) this.p2Keys.add(code); else this.p2Keys.delete(code);
    const h = this.companion;
    if (!down) {
      if (code === 'Period') { h.block = false; h.rig.blockActive = false; }
      return true;
    }
    const fresh = !was && !repeat;
    if (this._paused || h.down || this.combat.playerDownTimer > 0) return true;
    if (fresh && code === 'Period') {
      h.block = true; h.rig.blockActive = true; h.parryTimer = 0.18;
    } else if (fresh && (code === 'Enter' || code === 'NumpadEnter')) {
      this._p2Light(h);
    } else if (fresh && code === 'ShiftRight') {
      this._p2Heavy(h);
    } else if (fresh && code === 'Slash') {
      this._startRoll(h, this._p2MoveDir(h));
    }
    return true;
  }

  clearP2Keys() {
    this.p2Keys.clear();
    const c = this.companion;
    c.block = false; c.rig.blockActive = false;
  }

  _p2MoveDir(h) {
    const cy = this._camYaw;
    const fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
    const iz = (this.p2Keys.has('ArrowUp') ? 1 : 0) - (this.p2Keys.has('ArrowDown') ? 1 : 0);
    const ix = (this.p2Keys.has('ArrowRight') ? 1 : 0) - (this.p2Keys.has('ArrowLeft') ? 1 : 0);
    let vx = fx * iz + rx * ix, vz = fz * iz + rz * ix;
    const l = Math.hypot(vx, vz);
    if (l > 1e-4) return [vx / l, vz / l];
    return [-Math.sin(this._camYaw + Math.PI), -Math.cos(this._camYaw + Math.PI)];
  }

  _p2Light(h) {
    if (h.down || h.atkCd > 0 || h.rollTimer > 0.15) return false;
    if (h.kind === 'gandalf') {
      const r = this.combat.castHeroBolt({
        casterId: h.id, yaw: this._camYaw, pitch: -0.06, originPos: h.pos,
        damage: 34, cooldown: 0.32, healerId: h.id, homing: true, lockTarget: this._nearestEnemyTo(h.pos, 30),
      });
      if (r && r.cast) {
        h.atkCd = 0.3;
        h.rig.attackKind = 'bolt'; h.rig.attackDuration = 0.3; h.rig.attackTimer = 0.3;
        h.rig.yaw = this._camYaw + Math.PI;
        return true;
      }
      return false;
    }
    h.rig.yaw = this._camYaw + Math.PI;
    const step = h.combo % 3;
    this.combat.allyMeleeStrike({
      casterId: h.id, originPos: h.pos, yaw: h.rig.yaw,
      damage: step === 2 ? 38 : 30, heavy: false, reach: 3.8, healerId: h.id,
    });
    h.combo++;
    h.atkCd = 0.44;
    h.rig.swordDrawn = true; h.rig.attackKind = 'light'; h.rig.comboStep = step;
    h.rig.attackDuration = 0.44; h.rig.attackTimer = 0.44;
    return true;
  }

  _p2Heavy(h) {
    if (h.down || h.heavyCd > 0 || h.rollTimer > 0) return false;
    if (h.kind === 'gandalf') {
      const r = this.combat.castHeroShockwave({ casterId: h.id, originPos: h.pos, cooldown: 1.6, damage: 88, radius: 12, healerId: h.id });
      if (r && r.cast) {
        h.heavyCd = 1.6;
        h.rig.attackKind = 'shockwave'; h.rig.attackDuration = 0.58; h.rig.attackTimer = 0.58;
        return true;
      }
      return false;
    }
    h.rig.yaw = this._camYaw + Math.PI;
    this.combat.allyMeleeStrike({
      casterId: h.id, originPos: h.pos, yaw: h.rig.yaw,
      damage: 50, heavy: true, finisher: true, reach: 4.4, healerId: h.id,
    });
    h.heavyCd = 0.95;
    h.rig.swordDrawn = true; h.rig.attackKind = 'heavy'; h.rig.comboStep = 0;
    h.rig.attackDuration = 0.64; h.rig.attackTimer = 0.64;
    return true;
  }

  _startRoll(h, dir) {
    if (h.down || h.rollTimer > 0) return false;
    h.rollTimer = 0.5; h.rollDuration = 0.5;
    h.rig.rollDuration = 0.5; h.rig.rollTimer = 0.5;
    h.rollDirX = dir[0]; h.rollDirZ = dir[1];
    h.rig.yaw = Math.atan2(h.rollDirX, h.rollDirZ);
    h.block = false; h.rig.blockActive = false;
    return true;
  }

  _nearestEnemyTo(p, maxDist = 40) {
    let best = null, bestD = maxDist;
    for (const e of this.combat.enemies) {
      if (e._dead || e.hp <= 0 || (e._respawnCalm > 0)) continue;
      const d = Math.hypot(e.pos.x - p.x, e.pos.z - p.z);
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  }

  _findClearPointNear(center, preferredAngle, preferredDist = 3.6) {
    const offsets = [];
    for (let ring = 0; ring < 3; ring++) {
      const dist = preferredDist + ring * 2.0;
      for (let k = 0; k < 12; k++) {
        const a = preferredAngle + (k / 12) * Math.PI * 2;
        offsets.push([center.x + Math.cos(a) * dist, center.z + Math.sin(a) * dist]);
      }
    }
    for (const [x, z] of offsets) {
      const refY = center.y;
      const sup = this.physics.supportAt(x, z, refY + 0.8, 1.4);
      const y = Number.isFinite(sup) ? sup : refY;
      if (Math.abs(y - refY) > 3.5) continue;
      if (this.physics.pointBlocked && this.physics.pointBlocked(x, y + 0.9, z, 0.2)) continue;
      const probe = new THREE.Vector3(x, y, z);
      if (this.physics.resolveHorizontal) this.physics.resolveHorizontal(probe, 0.4, 1.8);
      if (Math.hypot(probe.x - x, probe.z - z) > 0.25) continue;
      const mObj = { x: probe.x, z: probe.z };
      if (mordorPlayableClamp(mObj) !== true) continue;
      return new THREE.Vector3(probe.x, y, probe.z);
    }
    return new THREE.Vector3(center.x + 2.5, center.y, center.z + 2.5);
  }

  _placeBeside(h, refPos, dist = 3.5) {
    const p = this._findClearPointNear(refPos, this._camYaw + 2.2, dist);
    h.pos.copy(p);
    h.vx = 0; h.vz = 0;
    h.rig.root.position.copy(h.pos);
  }

  _syncHeroTargets() {
    if (!this.duo) {
      if (this.combat.heroTargets.length) this.combat.heroTargets = [];
      return;
    }
    const c = this.companion;
    if (!c.targetDesc) c.targetDesc = { id: c.id, pos: c.pos, hp: c.hp, down: c.down };
    const d = c.targetDesc;
    d.pos = c.pos;
    d.hp = c.hp;
    d.down = c.down || this.combat.heroKind !== c.kind && this.activeId === c.id;
    this.combat.heroTargets = [d];
  }

  syncVisibility(birdMode = this._birdMode) {
    this._birdMode = !!birdMode;
    for (const h of Object.values(this.heroes)) {
      if (h.rig?.root) h.rig.root.visible = !this._birdMode && (this.duo || h.id === this.activeId);
    }
  }

  onAllyDamage(targetId, amount, sourcePos = null, kind = 'melee', attacker = null) {
    const h = this.heroes[targetId];
    if (!h || !this.duo || h.id === this.activeId) return { result: 'ignored', damage: 0 };
    if (h.down || h.downTimer > 0) return { result: 'down', damage: 0 };
    amount = Math.max(0, Number(amount) || 0);
    if (kind !== 'lava') {
      const rDur = h.rollDuration || 0.5;
      const rollElapsed = rDur - h.rollTimer;
      if (h.rollTimer > 0 && rollElapsed >= 0.03 && rollElapsed <= 0.42) return { result: 'dodged', damage: 0 };
      if (h.rollTimer > 0.06) return { result: 'dodged', damage: 0 };
    }

    let frontal = true;
    if (sourcePos) {
      const vx = sourcePos.x - h.pos.x, vz = sourcePos.z - h.pos.z;
      const len = Math.hypot(vx, vz);
      if (len > 1e-4) {
        const yaw = h.rig.yaw ?? Math.PI;
        frontal = (vx * Math.sin(yaw) + vz * Math.cos(yaw)) / len > -0.1;
      }
    }

    if (frontal && kind !== 'lava' && h.parryTimer > 0) {
      h.parryTimer = 0; h.parryFlash = 0.25; h.rig.parryFlash = 0.25; h.hurtCd = 0.25;
      this.combat._burst?.(h.pos.x, h.pos.y + 1.2, h.pos.z, 26, [0xfff7dc, 0xbfe8ff, 0xffd76a], 6, 5, 1.0);
      if (attacker && !attacker._dead && attacker.hp > 0) {
        attacker.state = 'stagger'; attacker.stateT = 0; attacker.staggerDur = 1.6; attacker.freezeTimer = 0.1;
      }
      if (h.kind === 'gandalf') {
        this.combat._spawnMagicWaveVisual?.(h.pos.x, h.pos.y, h.pos.z, 8.5, 0.4, 0xd8f2ff);
        for (const e of [...this.combat.enemies]) {
          if (e._dead || e.hp <= 0) continue;
          const dx = e.pos.x - h.pos.x, dz = e.pos.z - h.pos.z, d = Math.hypot(dx, dz);
          if (d <= 8.5) this.combat.damageEnemy(e, 28, { heavy: true, dirX: dx / (d || 1), dirZ: dz / (d || 1), knockback: 8, healerId: h.id });
        }
      }
      return { result: 'parried', damage: 0 };
    }

    if (h.hurtCd > 0) return { result: 'invuln', damage: 0 };

    if (frontal && (h.block || h.rig.blockActive) && kind !== 'lava') {
      const chip = amount * 0.2;
      h.hp = Math.max(0, h.hp - chip);
      h.hurtCd = 0.18;
      this.combat._burst?.(h.pos.x, h.pos.y + 1.1, h.pos.z, 8, [0xbfe8ff, 0xffe6a3], 3.2, 2.5, 0.6);
      if (h.hp <= 0) this._downHero(h);
      return { result: 'blocked', damage: chip };
    }

    h.hp = Math.max(0, h.hp - amount);
    h.hurtCd = 0.35;
    this.combat._burst?.(h.pos.x, h.pos.y + 1.1, h.pos.z, 8, [0xffb37a, 0xffe2a8], 2.8, 2.4, 0.5);
    if (h.hp <= 0) {
      this._downHero(h);
      return { result: 'down', damage: amount };
    }
    return { result: 'hit', damage: amount };
  }

  _downHero(h) {
    h.hp = 0;
    h.down = true;
    h.downTimer = 14.0;
    h.block = false; h.rig.blockActive = false;
    h.rig.attackTimer = 0;
    h.rig.kneel = true;
    this.notify(`${h.nameEn} is down! Approach & press E to revive · ${h.nameZh}倒地，靠近按 E 扶起`);
  }

  onAllyKillHeal(healerId, amount) {
    const h = this.heroes[healerId];
    if (!h || !this.duo || h.down) return 0;
    if (h.id === this.activeId) {
      const before = this.combat.playerHp;
      this.combat.playerHp = Math.min(this._maxHp(), before + amount);
      this.combat._burst?.(h.pos.x, h.pos.y + 1.2, h.pos.z, 14, [0xbff0b8, 0xffe6a3], 2.8, 3, 0.8);
      return this.combat.playerHp - before;
    }
    const before = h.hp;
    h.hp = Math.min(this._maxHp(), h.hp + amount);
    this.combat._burst?.(h.pos.x, h.pos.y + 1.2, h.pos.z, 14, [0xbff0b8, 0xffe6a3], 2.8, 3, 0.8);
    return h.hp - before;
  }

  nearDownedAlly(refPos = this.pos) {
    if (!this.duo) return null;
    const c = this.companion;
    if (c.down && Math.hypot(c.pos.x - refPos.x, c.pos.z - refPos.z) <= 4.2 && Math.abs(c.pos.y - refPos.y) <= 4.0) return c;
    return null;
  }

  tryReviveNear(refPos = this.pos) {
    const c = this.nearDownedAlly(refPos);
    if (!c) return false;
    c.down = false; c.downTimer = 0;
    c.hp = this._maxHp() * 0.65;
    c.rig.kneel = false;
    c.rig.defeatTimer = 0;
    c.hurtCd = 1.0;
    this.combat._burst?.(c.pos.x, c.pos.y + 1.0, c.pos.z, 26, [0xbff0b8, 0xfff1b8, 0x9fe3b2], 3.6, 4, 0.9);
    this.notify(`${c.nameEn} revived! · ${c.nameZh}已被扶起`);
    return true;
  }

  onPlayerTeleported(pos) {
    for (const h of Object.values(this.heroes)) h.rig.resetGlamdring?.();
    const a = this.active;
    a.pos.copy(pos); a.hp = this.combat.playerHp;
    if (this.duo) {
      const c = this.companion;
      this._placeBeside(c, pos, 3.8);
      if (c.down) {
        c.down = false; c.downTimer = 0; c.rig.kneel = false;
        c.hp = Math.max(c.hp, this._maxHp() * 0.5);
      }
    }
    this._syncHeroTargets();
  }

  companionPosForGates() {
    return this.duo ? this.companion.pos : null;
  }

  _moveHeroPhysics(h, vx, vz, dt, speedCap = 10) {
    const l = Math.hypot(vx, vz);
    if (l > speedCap && l > 1e-6) { vx = vx / l * speedCap; vz = vz / l * speedCap; }
    h.vx = vx; h.vz = vz;
    const nx = h.pos.x + vx * dt, nz = h.pos.z + vz * dt;
    const refY = h.pos.y;
    const sup = this.physics.supportAt(nx, nz, refY, 0.68);
    const stepUp = sup - refY;
    if (stepUp <= 0.72) {
      const cand = new THREE.Vector3(h.pos.x, refY, h.pos.z);
      this.physics.moveHorizontal(cand, vx * dt, vz * dt, 0.36, 1.82, 0.08);
      const candSup = this.physics.supportAt(cand.x, cand.z, refY, 0.68);
      if (candSup - refY <= 0.85) {
        h.pos.x = cand.x; h.pos.z = cand.z;
      }
    }
    const ground = this.physics.supportAt(h.pos.x, h.pos.z, refY, h.rollTimer > 0 ? 0.85 : 0.68);
    // Smoothly snap to ground (fast drop for steep slopes)
    if (h.pos.y <= ground + 0.35) h.pos.y = ground;
    else h.pos.y = Math.max(ground, h.pos.y - 14 * dt);
    const mObj = { x: h.pos.x, z: h.pos.z };
    mordorPlayableClamp(mObj);
    h.pos.x = mObj.x; h.pos.z = mObj.z;
    // Soft leash to P1 (never stranded across map)
    const dx = h.pos.x - this.pos.x, dz = h.pos.z - this.pos.z, dP1 = Math.hypot(dx, dz);
    if (dP1 > 60) {
      const p = this._findClearPointNear(this.pos, this._camYaw + 2.4, 3.8);
      h.pos.copy(p);
    } else if (dP1 > 24) {
      const pull = (dP1 - 24) * 3.0 * dt;
      const f = Math.min(1, pull / (dP1 || 1));
      const tx = h.pos.x - dx * f, tz = h.pos.z - dz * f;
      const cand = new THREE.Vector3(h.pos.x, h.pos.y, h.pos.z);
      this.physics.moveHorizontal(cand, tx - h.pos.x, tz - h.pos.z, 0.36, 1.82, 0.08);
      h.pos.x = cand.x; h.pos.z = cand.z;
    }
    return Math.hypot(h.vx, h.vz);
  }

  _updateAI(h, dt) {
    h.atkCd = Math.max(0, h.atkCd - dt);
    h.heavyCd = Math.max(0, h.heavyCd - dt);
    h.shockCd = Math.max(0, h.shockCd - dt);
    if (h.rollTimer > 0) h.rollTimer = Math.max(0, h.rollTimer - dt);

    const enemy = this._nearestEnemyTo(h.pos, 42);
    const p1 = this.pos;
    let moveX = 0, moveZ = 0, moveSpeed = 0;
    const targetAngleFollow = this._camYaw + (h.kind === 'gandalf' ? 2.55 : 0.62) + Math.PI;
    const fxF = -Math.sin(this._camYaw), fzF = -Math.cos(this._camYaw);
    const sideX = h.kind === 'gandalf' ? -Math.cos(this._camYaw) * 4.2 : Math.cos(this._camYaw) * 4.2;
    const followX = p1.x - fxF * 4.0 + sideX;
    const followZ = p1.z - fzF * 4.0 + (h.kind === 'gandalf' ? -Math.sin(this._camYaw) * 0 : Math.sin(this._camYaw) * 4.2);

    if (h.kind === 'gandalf') {
      const distHome = Math.hypot(followX - h.pos.x, followZ - h.pos.z);
      const dP1 = Math.hypot(p1.x - h.pos.x, p1.z - h.pos.z);
      if (enemy) {
        const ex = enemy.pos.x - h.pos.x, ez = enemy.pos.z - h.pos.z, dE = Math.hypot(ex, ez) || 1;
        if (dE < 9 && h.shockCd <= 0) {
          const r = this.combat.castHeroShockwave({ casterId: h.id, originPos: h.pos, cooldown: 4.2, damage: 76, radius: 11, healerId: h.id });
          if (r && r.cast) {
            h.shockCd = 4.2;
            h.rig.attackKind = 'shockwave'; h.rig.attackDuration = 0.58; h.rig.attackTimer = 0.58;
          }
        }
        if (dE < 42 && h.rig.attackTimer <= 0.05) {
          const aimYaw = Math.atan2(-ex, -ez);
          const pitch = clamp(Math.atan2((enemy.pos.y + 1.05) - (h.pos.y + 1.52), dE), -0.6, 0.6);
          const r = this.combat.castHeroBolt({
            casterId: h.id, yaw: aimYaw, pitch, originPos: h.pos,
            damage: 32, cooldown: 0.78, healerId: h.id, lockTarget: enemy, homing: true,
          });
          if (r && r.cast) {
            h.rig.attackKind = 'bolt'; h.rig.attackDuration = 0.3; h.rig.attackTimer = 0.3;
            h.rig.yaw = Math.atan2(ex, ez);
          }
        }
        // Maintain tactical wizard spacing (10–20m from foe) near P1
        if (dE < 8) {
          moveX = (-ex / dE) * 4.6; moveZ = (-ez / dE) * 4.6;
        } else if (dP1 > 18 || dE > 26) {
          moveX = (followX - h.pos.x) * 0.9; moveZ = (followZ - h.pos.z) * 0.9;
        }
        if (Math.hypot(moveX, moveZ) < 0.2) {
          // Face enemy smoothly
          const wantYaw = Math.atan2(ex, ez);
          h.rig.yaw = this._lerpAngle(h.rig.yaw, wantYaw, Math.min(1, dt * 8));
        }
      } else if (distHome > 2.0) {
        moveX = (followX - h.pos.x); moveZ = (followZ - h.pos.z);
      } else {
        const wantYaw = this._camYaw + Math.PI;
        h.rig.yaw = this._lerpAngle(h.rig.yaw, wantYaw, Math.min(1, dt * 4));
      }
    } else {
      // AI Aragorn
      if (enemy && Math.hypot(enemy.pos.x - p1.x, enemy.pos.z - p1.z) < 40) {
        const ex = enemy.pos.x - h.pos.x, ez = enemy.pos.z - h.pos.z, dE = Math.hypot(ex, ez) || 1;
        if (dE > 2.3) {
          const spd = dE > 12 ? 7.8 : 5.8;
          moveX = (ex / dE) * spd; moveZ = (ez / dE) * spd;
        }
        h.rig.yaw = this._lerpAngle(h.rig.yaw, Math.atan2(ex, ez), Math.min(1, dt * 11));
        h.rig.swordDrawn = true;
        if (dE <= 3.1 && h.atkCd <= 0) {
          const heavy = h.combo % 3 === 2;
          this.combat.allyMeleeStrike({
            casterId: h.id, originPos: h.pos, yaw: h.rig.yaw,
            damage: heavy ? 46 : 31, heavy, finisher: heavy, reach: 3.8, healerId: h.id,
          });
          h.combo++;
          h.atkCd = heavy ? 1.0 : 0.74;
          h.rig.attackKind = heavy ? 'heavy' : 'light';
          h.rig.comboStep = h.combo % 3;
          h.rig.attackDuration = heavy ? 0.62 : 0.45;
          h.rig.attackTimer = heavy ? 0.62 : 0.45;
        }
        // Timed block against nearby winding enemies
        if (enemy.state === 'windup' && dE < 3.4 && h.blockHold <= 0 && Math.random() < dt * 2.2) {
          h.blockHold = 0.42; h.rig.blockActive = true;
        }
      } else {
        const dF = Math.hypot(followX - h.pos.x, followZ - h.pos.z);
        if (dF > 1.6) {
          const spd = Math.min(8.8, 3 + dF * 1.2);
          moveX = (followX - h.pos.x) / dF * spd; moveZ = (followZ - h.pos.z) / dF * spd;
        } else {
          h.rig.yaw = this._lerpAngle(h.rig.yaw, this._camYaw + Math.PI, Math.min(1, dt * 4));
        }
      }
    }

    if (h.blockHold > 0) {
      h.blockHold -= dt;
      if (h.blockHold <= 0) h.rig.blockActive = false;
    }
    const spdActual = this._moveHeroPhysics(h, moveX, moveZ, dt, 8.8);
    if (Math.hypot(moveX, moveZ) > 0.6 && h.rig.attackTimer <= 0.05) {
      h.rig.yaw = this._lerpAngle(h.rig.yaw, Math.atan2(moveX, moveZ), Math.min(1, dt * 10));
    }
    h.rig.root.position.copy(h.pos);
    h.rig.root.rotation.y = h.rig.yaw;
    h.rig.kneel = false;
    h.rig.combatPaused = false;
    h.rig.update(dt, spdActual, spdActual > 6, true);
  }

  _updateP2Human(h, dt, ctx) {
    h.atkCd = Math.max(0, h.atkCd - dt);
    h.heavyCd = Math.max(0, h.heavyCd - dt);
    if (h.rollTimer > 0) {
      h.rollTimer = Math.max(0, h.rollTimer - dt);
      h.rig.rollTimer = h.rollTimer;
      this._moveHeroPhysics(h, h.rollDirX * 9.6, h.rollDirZ * 9.6, dt, 10);
    } else {
      const cy = this._camYaw;
      const fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
      const iz = (this.p2Keys.has('ArrowUp') ? 1 : 0) - (this.p2Keys.has('ArrowDown') ? 1 : 0);
      const ix = (this.p2Keys.has('ArrowRight') ? 1 : 0) - (this.p2Keys.has('ArrowLeft') ? 1 : 0);
      let vx = fx * iz + rx * ix, vz = fz * iz + rz * ix;
      const mag = Math.hypot(vx, vz);
      if (mag > 1e-4) {
        vx = vx / mag * 6.4; vz = vz / mag * 6.4;
        if (!h.block && h.rig.attackTimer <= 0.1) h.rig.yaw = Math.atan2(vx, vz);
      }
      this._moveHeroPhysics(h, vx, vz, dt, 6.4);
      // Held buttons continue attacking once cooldown allows
      if (this.p2Keys.has('Enter') || this.p2Keys.has('NumpadEnter')) this._p2Light(h);
      if (this.p2Keys.has('ShiftRight')) this._p2Heavy(h);
    }
    h.rig.root.position.copy(h.pos);
    h.rig.root.rotation.y = h.rig.yaw;
    h.rig.kneel = false;
    h.rig.combatPaused = false;
    h.rig.update(dt, Math.hypot(h.vx, h.vz), false, true);
  }

  _lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  update(dt, opts = {}) {
    const c = this.combat;
    this._camYaw = Number.isFinite(opts.camYaw) ? opts.camYaw : 0;
    this._camPitch = Number.isFinite(opts.camPitch) ? opts.camPitch : 0.1;
    this._paused = !!opts.paused || !!opts.birdMode;
    if (opts.birdMode !== undefined) this.syncVisibility(!!opts.birdMode);

    // Keep active hero record aligned with shared P1 state vector
    const a = this.active;
    a.pos.copy(this.pos);
    a.hp = c.playerHp;
    a.down = c.playerDownTimer > 0;

    this._syncHeroTargets();

    if (!this.duo) return;

    const comp = this.companion;
    comp.hurtCd = Math.max(0, comp.hurtCd - dt);
    comp.parryTimer = Math.max(0, comp.parryTimer - dt);
    if (comp.parryFlash > 0) { comp.parryFlash = Math.max(0, comp.parryFlash - dt); comp.rig.parryFlash = comp.parryFlash; }

    if (comp.down) {
      comp.rig.kneel = true;
      comp.rig.blockActive = false;
      comp.rig.root.position.copy(comp.pos);
      comp.rig.root.rotation.y = comp.rig.yaw;
      comp.rig.combatPaused = false;
      comp.rig.update(dt, 0, false, true);
      if (!this._paused) {
        comp.downTimer -= dt;
        if (comp.downTimer <= 0) {
          comp.down = false; comp.downTimer = 0;
          comp.hp = this._maxHp() * 0.5;
          comp.rig.kneel = false;
          comp.hurtCd = 1.2;
          this.notify(`${comp.nameEn} recovered and rejoined the fight · ${comp.nameZh}恢复重返战斗`);
        }
      }
      this._syncHeroTargets();
      return;
    }

    // Passive regeneration for companion (same max-HP ratio as player)
    if (!this._paused && comp.hp < this._maxHp()) {
      comp.hp = Math.min(this._maxHp(), comp.hp + this._maxHp() * (c.hpRegenRatioPerSec || 0.03) * dt);
    }

    if (this._paused) {
      comp.rig.combatPaused = true;
      comp.rig.update(dt, 0, false, true);
      comp.rig.root.position.copy(comp.pos);
    } else if (this.p2Human) {
      this._updateP2Human(comp, dt, opts);
    } else {
      this._updateAI(comp, dt);
    }
    this._syncHeroTargets();
  }

  _refreshMainHudState() {
    if (typeof window !== 'undefined') {
      window.__activeHeroKind = this.activeId;
      window.__gandalfBeacon = this.active.rig.beaconOn ? 1 : 0;
    }
  }

  getSummary() {
    return {
      activeId: this.activeId,
      duo: this.duo,
      p2Human: this.p2Human,
      heroes: Object.fromEntries(Object.entries(this.heroes).map(([k, h]) => [k, {
        hp: h.hp, down: h.down, active: h.id === this.activeId, visible: !!h.rig.root.visible,
        pos: [h.pos.x, h.pos.y, h.pos.z],
      }])),
    };
  }
}
