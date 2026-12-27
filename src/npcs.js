import * as THREE from 'three';
import { buildMinifig } from './minifig.js';
import { BOOK_SPACES } from './interiors.js';

const buildPerson = (T, cfg) => buildMinifig(T, cfg);
const BILBO_SPAWN = BOOK_SPACES.bilboSpawn || BOOK_SPACES.find(s => s.id === 'bilbo_room').bilboSpawn;

const HERO_CONFIGS = [
  {
    id: 'elrond', nameEn: 'Elrond Half-elven', nameZh: '埃尔隆德', tengwar: 'Elrond', role: 'Lord of Rivendell',
    pos: [4, 8.0, -32.8], yaw: 0, scale: 1.03, robed: true,
    cloth: 0x6f8ba8, robeColor: 0x87a6c4, cloak: 0x3d5a7d, hair: 0x3b3129, trim: 0xd9be7a, circlet: true, longHair: true, gem: 0x68c2d8,
    elvish: 'Mae govannen, mellon nin.',
    lineEn: 'Strangers from distant lands, friends of old... You have been summoned here to answer the threat of Mordor.',
    lineZh: '“来自远方土地的陌生人，旧日的盟友们……召集你们来此，是为了回应魔多的威胁。”', source: 'The Lord of the Rings: The Fellowship of the Ring',
  },
  {
    id: 'arwen', nameEn: 'Arwen Undómiel', nameZh: '阿尔玟', tengwar: 'Arwen', role: 'Evenstar of her people',
    pos: [53.2, 6.0, 14.2], yaw: -2.85, scale: 0.98, robed: true,
    cloth: 0x3d7a80, robeColor: 0x57969b, cloak: 0x2b5c66, hair: 0x33261e, trim: 0xe2e0d8, circlet: true, longHair: true, gem: 0x8fd8c8,
    elvish: 'Amin mela lle.' ,
    lineEn: 'I am Arwen... I have come to help you. What grace is given me, let it pass to him. Let him be spared.',
    lineZh: '“我是阿尔玟……我来帮助你。凡赐予我的恩典，愿都转给他。愿他得以幸免。”', source: 'The Fellowship of the Ring (film)',
  },
  {
    id: 'gandalf', nameEn: 'Gandalf the Grey', nameZh: '灰袍甘道夫', tengwar: 'Gandalf', role: 'Maiar · Wielder of Narya',
    pos: [-18.1, 8.0, -14.2], yaw: -1.35, scale: 1.0, robed: true,
    cloth: 0x8f9398, robeColor: 0x9ea3a8, cloak: 0x757b82, hair: 0xd8d6d0, beard: 'long', beardColor: 0xe4e2dc, hat: 'wizard',
    prop: 'staff', gem: 0xf3f0e4, gemGlow: 0x555040, trim: 0xb8bcc0,
    elvish: 'Imladris, i enedh daur.',
    lineEn: 'You are in the house of Elrond. And it is ten o’clock in the morning, on October the twenty-fourth, if you want to know.',
    lineZh: '“你现在是在埃尔隆德之家。如果你想问的话，现在是十月二十四日上午十点。”', source: 'The Fellowship of the Ring · Many Meetings',
  },
  {
    id: 'bilbo', nameEn: 'Bilbo Baggins', nameZh: '比尔博·巴金斯', tengwar: 'Bilbo', role: 'Burglar turned lore-master',
    pos: [...BILBO_SPAWN], yaw: 0.42, scale: 0.76, robed: false, curlyHair: true, shortLegs: true,
    cloth: 0x8b4f38, hair: 0x6b4226, leather: 0x5b3f28, cloak: null, trim: 0xd9be7a,
    prop: 'book',
    elvish: 'Mae l’ovannen!' ,
    lineEn: 'I sit beside the fire and think of all that I have seen of meadow-flowers and butterflies in summers that have been.',
    lineZh: '“我坐在炉火旁回想，回想曾见过的草甸鲜花与蝴蝶，以及那些逝去的夏日。”', source: 'Bilbo’s poem · Many Meetings',
  },
  {
    id: 'legolas', nameEn: 'Legolas Greenleaf', nameZh: '莱戈拉斯', tengwar: 'Legolas', role: 'Prince of the Woodland Realm',
    pos: [12.4, 8.0, 11.0], yaw: 0.25, scale: 1.0, robed: false,
    cloth: 0x7d8f5e, hair: 0xd9bf7a, trim: 0xe4d08c, circlet: true, prop: 'bow', cloak: 0x5e7a4d, longHair: true, gem: 0x88c878,
    elvish: 'Mae govannen.',
    lineEn: 'The valley is fair, and the sound of its waterfalls goes on without ceasing. Here even my heart finds rest.',
    lineZh: '“这山谷极美，瀑布声永不停歇。在这里，连我的心也找到了安宁。”', source: 'Rivendell welcome (inspired)',
  },
  {
    id: 'glorfindel', nameEn: 'Glorfindel', nameZh: '格罗芬德尔', tengwar: 'Glorfindel', role: 'Lord of the House of the Golden Flower',
    pos: [-16.2, 8.0, 10.8], yaw: 1.35, scale: 1.0, robed: true,
    cloth: 0xe8e2d0, robeColor: 0xf2ecdc, cloak: 0xc9a34f, hair: 0xe6c96e, trim: 0xd9ae52, circlet: true, longHair: true, gem: 0xffd96a,
    elvish: 'Mae govannen, Edain.',
    lineEn: 'Rivendell was a refuge for the weary; yet against the Black Riders its power of old still wakes.',
    lineZh: '“瑞文戴尔是疲倦者的庇护所；而面对黑骑手，它古老的力量依然苏醒。”', source: 'The Fellowship of the Ring (lore)',
  },
  {
    id: 'smith', nameEn: 'Elven Smith', nameZh: '精灵铁匠', tengwar: 'Taron', role: 'Master of the Rivendell Forge',
    pos: [56.3, 2.2, -0.5], yaw: Math.PI / 2, scale: 1.02, robed: false, beard: 'short',
    cloth: 0xb98c62, hair: 0x5a3c26, leather: 0x6e4a2c, cloak: null, prop: 'hammer',
    elvish: 'Narsil reniathar?',
    lineEn: 'The shards of Narsil were kept here long ages. When the time comes, the broken blade shall be forged anew.',
    lineZh: '“纳熙尔的碎片在这里保存了许多纪元。当时机到来，断剑必将重铸。”', source: 'Rivendell forge & Narsil lore',
  },
];

const WARDEN_LINES = [
  { elvish: 'Mae govannen!', en: 'Mae govannen! Well met, Strider of the North. Be at peace in Imladris.', zh: '“Mae govannen！幸会，北方来的游侠。在幽谷请安心歇息。”' },
  { elvish: 'Nai elenath tiruven.', en: 'May you find rest in the Last Homely House before the wild road east.', zh: '“愿你在踏上东方荒野之路前，在这最后安居之家得到安眠。”' },
  { elvish: 'Bruinen anír adel.', en: 'The Bruinen guards this valley; its waters answer the will of Elrond.', zh: '“苍泉河守护着这座山谷，河水回应埃尔隆德的意志。”' },
];

export class NPCManager {
  constructor(scene, T, physics, container) {
    this.scene = scene;
    this.physics = physics;
    this.container = container;
    this.npcs = [];

    const add = (cfg) => {
      const rig = buildPerson(T, cfg);
      const localGround = physics.supportAt(cfg.pos[0], cfg.pos[2], cfg.pos[1] + 0.2, 0.6);
      const footY = Math.abs(localGround - cfg.pos[1]) < 0.65 ? localGround : cfg.pos[1];
      rig.root.position.set(cfg.pos[0], footY, cfg.pos[2]);
      rig.root.rotation.y = cfg.yaw || 0;
      scene.add(rig.root);
      const tag = document.createElement('div');
      tag.className = 'npc-tag';
      tag.innerHTML = `<div class="npc-tag-main">${cfg.nameEn}</div><div class="npc-tag-sub">${cfg.nameZh}</div><div class="npc-tag-key">E · Speak</div>`;
      tag.style.display = 'none';
      container.appendChild(tag);
      this._tagPool = this._tagPool || [];
      this._tagPool.push(tag);

      const npc = {
        ...cfg,
        ...rig,
        _tagEl: this._tagPool[this._tagPool.length - 1],
        baseYaw: cfg.yaw || 0,
        yaw: cfg.yaw || 0,
        pos: rig.root.position,
        baseY: footY,
        phase: Math.random() * 10,
        talkTimer: 0,
        headYaw: 0,
        labelHeight: (cfg.hat === 'wizard' ? 2.75 : 2.23) * (cfg.scale || 1),
        elvish: cfg.elvish || 'Mae govannen!',
        lineEn: cfg.lineEn || 'Mae govannen! Welcome to Imladris.',
        lineZh: cfg.lineZh || '欢迎来到幽谷瑞文戴尔。',
        source: cfg.source || 'Rivendell',
      };
      if (!cfg.nameZh) npc.nameZh = cfg.nameEn;
      this.npcs.push(npc);
      return npc;
    };

    for (const c of HERO_CONFIGS) add(c);

    // Elven Wardens with spear, shield & helm
    const wardenSpots = [
      { pos: [-10, 4.8, 46.2], yaw: 0 },
      { pos: [10, 4.8, 46.2], yaw: 0 },
      { pos: [2.7, 8.0, -0.3], yaw: 0.15 },
      { pos: [13.3, 8.0, -0.3], yaw: -0.15 },
      { pos: [11.0, 8.0, -29.0], yaw: 2.4 },
      { pos: [47.8, 6.0, 11.0], yaw: -1.5 },
    ];
    wardenSpots.forEach((w, i) => {
      const line = WARDEN_LINES[i % WARDEN_LINES.length];
      add({
        id: 'warden_' + i, nameEn: 'Elven Warden', nameZh: `精灵守卫 ${i + 1}`, tengwar: 'Ohtar',
        ...w, scale: 0.99, robed: false, helm: true, hair: 0x5c4b38,
        cloth: 0x8ea8be, cloak: 0x3f648c, leather: 0x6e543c, prop: 'spear',
        elvish: line.elvish, lineEn: line.en, lineZh: line.zh, source: 'Rivendell guard',
      });
    });

    // Two patrolling elves walking gentle loops
    const patrolDefs = [
      {
        id: 'patrol_ring', nameEn: 'Elven Minstrel', nameZh: '巡行吟游精灵', tengwar: 'Lindon',
        path: [[4 + Math.cos(0) * 9.6, -37 + Math.sin(0) * 9.6]],
        loopCircle: { cx: 4, cz: -37, r: 9.6 },
        speed: 1.25, scale: 0.98, robed: false, cloth: 0x9fb7c9, hair: 0x8b6f4d, cloak: 0x5a7f9c, trim: 0xd9be7a,
        elvish: 'A Elbereth Gilthoniel!',
        lineEn: 'A Elbereth Gilthoniel! The Elves sing of the Star-kindler when evening falls in Rivendell.',
        lineZh: '“A Elbereth Gilthoniel！每当暮色降临幽谷，精灵们便歌唱星辰女神吉尔松妮尔。”', source: 'Sam’s Elvish song · LotR',
      },
      {
        id: 'patrol_east', nameEn: 'Rivendell Ranger-Warden', nameZh: '巡谷精灵', tengwar: 'Tirien',
        path: [[51, -16.3], [67, -16.3]],
        speed: 1.4, scale: 1.0, robed: false, cloth: 0x7f9a72, hair: 0x6b5238, cloak: 0x4c6e56, prop: 'bow', trim: 0xcbb478,
        elvish: 'Tiro! Imladris mallen.',
        lineEn: 'Keep to the paths of stone and lantern-light; the woods beyond the Bruinen are deep and wild.',
        lineZh: '“沿着石径与灯火走；苍泉河外的森林幽深而荒凉。”', source: 'Rivendell woods',
      },
    ];

    for (const pd of patrolDefs) {
      const start = pd.loopCircle ? [pd.loopCircle.cx + pd.loopCircle.r, pd.loopCircle.cz] : pd.path[0];
      // path entries are [x, z]; loopCircle start is [x, z] too
      const npc = add({
        id: pd.id, nameEn: pd.nameEn, nameZh: pd.nameZh, tengwar: pd.tengwar,
        pos: [start[0], pd.loopCircle ? 8.0 : 6.0, start[1]], yaw: 0,
        scale: pd.scale, robed: false, cloth: pd.cloth, hair: pd.hair, cloak: pd.cloak, prop: pd.prop, trim: pd.trim,
        elvish: pd.elvish, lineEn: pd.lineEn, lineZh: pd.lineZh, source: pd.source,
      });
      npc.patrol = pd;
      npc.wpIndex = 1 % pd.path.length;
      npc.circleAngle = 0;
      npc.walkPhase = 0;
    }

    // Static NPC body colliders (small radius so player doesn't walk through them)
    for (const npc of this.npcs) {
      if (!npc.patrol) this.physics.addCylinder(npc.pos.x, npc.pos.z, 0.32 * (npc.scale || 1), npc.baseY, npc.baseY + 1.9 * (npc.scale || 1));
    }

    this.tmpV = new THREE.Vector3();
    this.nearNpc = null;
  }

  startTalking(npc) {
    npc.talkTimer = 9.0;
  }

  findNearest(pos, maxDist = 3.9) {
    let best = null, bestD = maxDist;
    for (const n of this.npcs) {
      const d = Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z);
      const dy = Math.abs(n.pos.y - pos.y);
      if (d < bestD && dy < 2.4) { bestD = d; best = n; }
    }
    return best;
  }

  update(dt, time, playerPos, camera, viewportW, viewportH, skipLabels = false) {
    this.nearNpc = this.findNearest(playerPos, 3.9);

    for (const npc of this.npcs) {
      const dx = playerPos.x - npc.pos.x, dz = playerPos.z - npc.pos.z;
      const distXZ = Math.hypot(dx, dz);

      // Movement for patrol NPCs
      let moveSpeed = 0;
      if (npc.patrol && npc.talkTimer <= 0) {
        let tx, tz;
        if (npc.patrol.loopCircle) {
          npc.circleAngle += dt * (npc.patrol.speed / npc.patrol.loopCircle.r);
          tx = npc.patrol.loopCircle.cx + Math.cos(npc.circleAngle) * npc.patrol.loopCircle.r;
          tz = npc.patrol.loopCircle.cz + Math.sin(npc.circleAngle) * npc.patrol.loopCircle.r;
        } else {
          const wp = npc.patrol.path[npc.wpIndex];
          tx = wp[0]; tz = wp[1];
          if (Math.hypot(tx - npc.pos.x, tz - npc.pos.z) < 0.8) npc.wpIndex = (npc.wpIndex + 1) % npc.patrol.path.length;
        }
        const pdx = tx - npc.pos.x, pdz = tz - npc.pos.z;
        const pd = Math.hypot(pdx, pdz) || 1;
        const spd = distXZ < 1.4 ? 0 : npc.patrol.speed;
        moveSpeed = spd;
        if (spd > 0) {
          const stepX = (pdx / pd) * spd * dt, stepZ = (pdz / pd) * spd * dt;
          const cand = npc.pos.clone();
          cand.x += stepX; cand.z += stepZ;
          this.physics.resolveHorizontal(cand, 0.32, 1.7);
          const g = this.physics.supportAt(cand.x, cand.z, npc.pos.y, 0.6);
          if (Math.abs(g - npc.pos.y) < 0.7) {
            npc.pos.x = cand.x; npc.pos.z = cand.z; npc.pos.y = g;
          }
        }
      }

      // Facing: patrol follows walk direction unless player close; stationary turn gently toward nearby player
      if (npc.talkTimer > 0) npc.talkTimer = Math.max(0, npc.talkTimer - dt);
      const talking = npc.talkTimer > 0 || (this.nearNpc === npc);

      let targetBodyYaw = npc.baseYaw;
      if (moveSpeed > 0) {
        targetBodyYaw = Math.atan2(playerPos.x * 0 + (Math.sin(npc.yaw)), Math.cos(npc.yaw)); // keep
        targetBodyYaw = npc.yaw;
        if (npc.patrol.loopCircle) {
          const vx = -Math.sin(npc.circleAngle), vz = Math.cos(npc.circleAngle);
          targetBodyYaw = Math.atan2(vx, vz);
        } else {
          const wp = npc.patrol.path[npc.wpIndex];
          targetBodyYaw = Math.atan2(wp[0] - npc.pos.x, wp[1] - npc.pos.z);
        }
        if (distXZ < 3.2) targetBodyYaw = Math.atan2(dx, dz);
      } else if (distXZ < 8.5) {
        const toP = Math.atan2(dx, dz);
        let diff = toP - npc.baseYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        // Stationary NPCs turn body partly when very close
        targetBodyYaw = npc.baseYaw + (distXZ < 4.2 ? Math.max(-0.85, Math.min(0.85, diff * 0.65)) : 0);
      }

      let dYaw = targetBodyYaw - npc.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      npc.yaw += dYaw * Math.min(1, dt * 4);
      npc.root.rotation.y = npc.yaw;

      // Head tracking relative body
      let targetHead = Math.sin(time * 0.55 + npc.phase) * 0.14;
      if (distXZ < 10) {
        const toP = Math.atan2(dx, dz);
        let rel = toP - npc.yaw;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        targetHead = Math.max(-1.05, Math.min(1.05, rel));
      }
      npc.headYaw += (targetHead - npc.headYaw) * Math.min(1, dt * 5);
      npc.head.rotation.y = npc.headYaw;

      // Body bob & limbs animation
      const walkAmp = Math.min(1, moveSpeed / 1.5);
      if (walkAmp > 0.05) {
        npc.walkPhase += dt * (5.5 + moveSpeed * 2.5);
        const s = Math.sin(npc.walkPhase);
        npc.legL.g.rotation.x = -s * 0.5 * walkAmp;
        npc.legR.g.rotation.x = s * 0.5 * walkAmp;
        npc.legL.knee.rotation.x = Math.max(0, s) * 0.6 * walkAmp;
        npc.legR.knee.rotation.x = Math.max(0, -s) * 0.6 * walkAmp;
        npc.hips.position.y = npc.baseHipY + Math.abs(Math.cos(npc.walkPhase)) * 0.03 * walkAmp;
        npc.armL.sh.rotation.x = s * 0.35 * walkAmp - (npc.prop === 'book' ? 0.75 : 0);
        if (npc.prop !== 'spear') npc.armR.sh.rotation.x = -s * 0.3 * walkAmp;
      } else {
        const damp = Math.min(1, dt * 8);
        npc.legL.g.rotation.x *= (1 - damp);
        npc.legR.g.rotation.x *= (1 - damp);
        npc.legL.knee.rotation.x *= (1 - damp);
        npc.legR.knee.rotation.x *= (1 - damp);
        npc.hips.position.y += (npc.baseHipY + Math.sin(time * 1.9 + npc.phase) * 0.005 - npc.hips.position.y) * damp;
        npc.armL.sh.rotation.x += ((npc.prop === 'book' ? -0.75 : Math.sin(time * 1.3 + npc.phase) * 0.03) - npc.armL.sh.rotation.x) * damp;
        if (npc.prop !== 'hammer' && npc.prop !== 'spear') {
          npc.armR.sh.rotation.x += ((npc.prop === 'book' ? -0.75 : -0.03) - npc.armR.sh.rotation.x) * damp;
          npc.armR.el.rotation.x += ((npc.prop === 'book' ? -0.85 : -0.08) - npc.armR.el.rotation.x) * damp;
        }
      }

      if (npc.cape) npc.cape.rotation.x = -0.025 - walkAmp * 0.10 + Math.sin(time * 3.5 + npc.phase) * (0.008 + walkAmp * 0.025);

      // Breathing torso
      npc.torso.scale.y = 1 + Math.sin(time * 1.9 + npc.phase) * 0.012;
      // Skirt merged into hips — sway comes from hips bob & body turn

      // Special behaviours
      if (npc.id === 'smith') {
        // Smithing hammer swing cycle (pause while talking)
        if (npc.talkTimer <= 0 && this.nearNpc !== npc) {
          const cyc = (time * 1.9 + npc.phase) % 1;
          // Windup slow, strike fast
          const lift = cyc < 0.65 ? Math.sin((cyc / 0.65) * Math.PI / 2) : Math.max(0, 1 - (cyc - 0.65) / 0.18);
          npc.armR.sh.rotation.x = -0.25 - lift * 1.45;
          npc.armR.el.rotation.x = -0.35 - lift * 0.4;
          npc.torso.rotation.x = 0.08 + (1 - lift) * 0.06;
        } else {
          npc.torso.rotation.x *= (1 - Math.min(1, dt * 8));
        }
      } else {
        npc.torso.rotation.x *= (1 - Math.min(1, dt * 6));
      }

      if (npc.talkTimer > 0) {
        // Expressive Elvish hand gesture while speaking
        npc.armR.sh.rotation.x = -0.72 + Math.sin(time * 4.5) * 0.24;
        npc.armR.sh.rotation.z = 0.18 + Math.cos(time * 3.2) * 0.12;
        npc.armR.el.rotation.x = -0.75 + Math.cos(time * 4.5) * 0.2;
        npc.head.rotation.x = Math.sin(time * 3.5) * 0.07;
      } else {
        npc.armR.sh.rotation.z += ((npc.prop === 'spear' ? -0.06 : 0.04) - npc.armR.sh.rotation.z) * Math.min(1, dt * 6);
        npc.head.rotation.x += (0 - npc.head.rotation.x) * Math.min(1, dt * 6);
      }

    }

    if (!skipLabels) this.updateLabels(camera, viewportW, viewportH);
  }

  updateLabels(camera, w, h) {
    camera.updateMatrixWorld();
    for (const npc of this.npcs) {
      const el = npc._tagEl;
      if (!el) continue;
      const wx = npc.pos.x, wy = npc.pos.y + npc.labelHeight, wz = npc.pos.z;
      this.tmpV.set(wx, wy, wz).project(camera);
      const nx = this.tmpV.x, ny = this.tmpV.y, nz = this.tmpV.z;
      const dist = Math.hypot(wx - camera.position.x, wy - camera.position.y, wz - camera.position.z);
      if (nz > 1 || nz < -1 || Math.abs(nx) > 1.05 || Math.abs(ny) > 1.05 || dist > 25) {
        el.style.display = 'none';
        continue;
      }
      const sx = (nx * 0.5 + 0.5) * w;
      const sy = (-ny * 0.5 + 0.5) * h;
      el.style.display = 'block';
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      const near = this.nearNpc === npc;
      el.classList.toggle('near', near);
    }
  }
}
