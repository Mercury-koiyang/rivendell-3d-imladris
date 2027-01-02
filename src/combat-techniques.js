export const TECHNIQUE_INFO = {
  kings_cleave: { nameEn: "King's Cleave", nameZh: '王剑连斩', input: 'G → G → R' },
  weathertop_torch: { nameEn: 'Weathertop Torch', nameZh: '风云顶火把', input: 'R → G' },
  ranger_counter: { nameEn: "Ranger's Counter", nameZh: '游侠反击', input: 'Parry → G' },
  strider_lunge: { nameEn: "Strider's Lunge", nameZh: '神行客突刺', input: 'X → G' },
  anor_surge: { nameEn: 'Flame of Anor · Surge', nameZh: '安诺之火连击', input: 'G → R' },
  blinding_radiance: { nameEn: 'Blinding Radiance', nameZh: '白骑士圣光', input: 'Parry → G' },
  glamdring_lunge: { nameEn: 'Glamdring Lunge', nameZh: '敌击剑突进', input: 'X → G' },
};

const READY = -Infinity;

export class TechniqueTracker {
  constructor() { this.reset(); }

  reset() {
    this.lightTimes = [];
    this.lightChainCount = 0;
    this.heavyAt = READY;
    this.dodgeAt = READY;
    this.parryAt = READY;
    this.boltAt = READY;
  }

  recordLight(heroKind, now) {
    if (now - this.parryAt <= 1.2) {
      this.parryAt = READY;
      this.dodgeAt = READY;
      this.heavyAt = READY;
      this.lightTimes.length = 0;
      this.lightChainCount = 0;
      this.boltAt = READY;
      return heroKind === 'gandalf' ? 'blinding_radiance' : 'ranger_counter';
    }
    if (now - this.dodgeAt <= 0.85) {
      this.dodgeAt = READY;
      this.heavyAt = READY;
      this.lightTimes.length = 0;
      this.lightChainCount = 0;
      this.boltAt = READY;
      return heroKind === 'gandalf' ? 'glamdring_lunge' : 'strider_lunge';
    }
    if (heroKind === 'aragorn' && now - this.heavyAt <= 1.15) {
      this.heavyAt = READY;
      this.parryAt = READY;
      this.dodgeAt = READY;
      this.lightTimes.length = 0;
      this.lightChainCount = 0;
      return 'weathertop_torch';
    }
    if (heroKind === 'gandalf') this.boltAt = now;
    else {
      this.lightTimes.push(now);
      this.lightChainCount++;
      if (this.lightTimes.length > 2) this.lightTimes.shift();
    }
    return null;
  }

  recordHeavy(heroKind, now) {
    this.parryAt = READY;
    this.dodgeAt = READY;
    if (heroKind === 'gandalf') {
      if (now - this.boltAt <= 1.35) {
        this.boltAt = READY;
        return 'anor_surge';
      }
      return null;
    }
    const gap = this.lightTimes.length >= 2 ? this.lightTimes[1] - this.lightTimes[0] : Infinity;
    if (this.lightChainCount === 2 && this.lightTimes.length >= 2 && gap > 0 && gap <= 1.1 && now - this.lightTimes[1] <= 1.35) {
      this.lightTimes.length = 0;
      this.lightChainCount = 0;
      this.heavyAt = READY;
      return 'kings_cleave';
    }
    this.lightTimes.length = 0;
    this.lightChainCount = 0;
    return null;
  }

  recordHeavyStarted(now) { this.heavyAt = now; }
  recordDodge(now) { this.dodgeAt = now; this.parryAt = READY; this.lightChainCount = 0; }
  recordParry(now) { this.parryAt = now; this.dodgeAt = READY; this.boltAt = READY; this.lightChainCount = 0; }
}
