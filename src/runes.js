// Tengwar (Fëanorian script) orthographic transliteration + quill-drawn SVG stroke engine
// Mode: classical ómatehtar CV mode (tehtar placed above preceding consonant; word-initial vowels on a carrier).
// Tehtar shapes follow Tolkien Appendix E: a = circumflex/chevron, e = acute stroke, i = dot, o = left curl, u = right curl.
// Mordor variants add lore-grounded ornamentation: Black Speech on the Ring & place names in Tengwar,
// Cirth angular rune ornaments on gear/borders (corpus FILM-LEGO-SYNTHESIS.md / ORC-SYNTHESIS.md).

const bowR = (x, y, w = 10, h = 12) => `M ${x} ${y} C ${x + w} ${y - 1.5}, ${x + w} ${y + h + 1.5}, ${x} ${y + h}`;
const bowL = (x, y, w = 10, h = 12) => `M ${x} ${y} C ${x - w} ${y - 1.5}, ${x - w} ${y + h + 1.5}, ${x} ${y + h}`;
const dblR = (x, y) => [bowR(x, y, 9.5, 10), bowR(x, y + 9.5, 9.5, 10)];
const dblL = (x, y) => [bowL(x, y, 9.5, 10), bowL(x, y + 9.5, 9.5, 10)];

// Glyph dictionary: top = tehta baseline reference y, paths = SVG path list
const GLYPHS = {
  t: { top: 2, p: ['M 14 4 L 14 35', bowR(14, 5)] },                 // tinco
  p: { top: 11, p: ['M 14 13 L 14 47', bowR(14, 14)] },              // parma
  ch: { top: 2, p: ['M 14 4 L 14 35', ...dblR(14, 5)] },             // calma
  k: { top: 11, p: ['M 14 13 L 14 47', ...dblR(14, 14)] },           // quesse
  d: { top: 2, p: ['M 14 4 L 14 35', bowL(14, 5)] },                 // ando
  b: { top: 11, p: ['M 14 13 L 14 47', bowL(14, 14)] },              // umbar
  j: { top: 2, p: ['M 14 4 L 14 35', ...dblL(14, 5)] },              // anga
  g: { top: 11, p: ['M 14 13 L 14 47', ...dblL(14, 14)] },           // ungwe
  th: { top: 5, p: ['M 14 8 L 14 35', bowR(14, 10, 8.5, 10), 'M 14 8 C 20 3, 23 7, 19 11'] }, // thule
  f: { top: 10, p: ['M 14 13 L 14 47', bowL(14, 15, 8.5, 10), 'M 14 13 C 8 8, 5 12, 9 16'] }, // formen
  v: { top: 4, p: ['M 8 6 C 4 16, 6 28, 14 33 C 22 28, 24 16, 20 6', 'M 14 6 L 14 35'] }, // vala / v
  w: { top: 4, p: ['M 7 8 C 5 25, 23 25, 21 8', 'M 14 7 L 14 35'] }, // vilya / w
  n: { top: 4, p: ['M 13 4 L 13 35', 'M 13 23 C 5 25, 5 36, 13 34'] }, // númen
  m: { top: 12, p: ['M 14 14 L 14 48', 'M 14 30 C 22 32, 22 43, 14 41'] }, // malta
  ng: { top: 12, p: ['M 13 14 L 13 47', 'M 13 25 C 5 27, 5 36, 12 35', 'M 13 31 C 21 33, 21 42, 13 41'] }, // noldo
  r: { top: 2, p: ['M 9 4 L 19 4', 'M 14 4 C 9 15, 9 26, 14 35'] },  // rómen
  l: { top: 2, p: ['M 14 4 L 14 36', 'M 14 6 C 23 2, 25 12, 16 12'] }, // lambe
  s: { top: 5, p: ['M 20 7 C 7 5, 6 19, 14 21 C 23 23, 21 37, 7 35'] }, // súle (s-curve)
  ss: { top: 2, p: ['M 13 4 L 13 36', 'M 13 8 C 23 8, 23 20, 13 22'] }, // silme (stemmed s)
  h: { top: 5, p: ['M 14 8 L 14 35', 'M 14 13 C 20 4, 25 10, 18 17'] }, // harma
  y: { top: 5, p: ['M 8 9 C 18 11, 21 24, 13 35', 'M 14 20 L 22 15'] }, // anna
  c: { top: 4, p: ['M 14 6 C 3 10, 4 30, 15 33'] },                  // óre
  carrier: { top: 8, p: ['M 11 12 C 19 14, 19 24, 11 26'] },         // vowel carrier (short)
  space: { top: 0, p: [] },
};

function tehta(v, topY) {
  // Returns { path?: string, dot?: [cx, cy] } positioned above glyph at topY
  const y = topY - 6.5;
  switch (v) {
    case 'a': return { path: `M 8 ${y + 3} L 14 ${y - 3} L 20 ${y + 3}` };
    case 'e': return { path: `M 11 ${y + 3} L 18 ${y - 3}` };
    case 'i': return { dot: [14, y + 0.5] };
    case 'o': return { path: `M 19 ${y - 2} C 10 ${y - 5}, 7 ${y + 4}, 13 ${y + 3}` };
    case 'u': return { path: `M 9 ${y - 2} C 18 ${y - 5}, 21 ${y + 4}, 15 ${y + 3}` };
    default: return {};
  }
}

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);

export function toTengwarItems(text) {
  const normalized = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const clean = (normalized || 'imladris').replace(/[^a-z\s'-]/g, '').trim();
  const items = [];

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === ' ' || ch === "'") {
      items.push({ key: 'space', paths: [], dots: [], w: 18 });
      continue;
    }

    // Parse consonant cluster or vowel
    let key = ch;
    if (ch === 't' && clean[i + 1] === 'h') { key = 'th'; i++; }
    else if (ch === 'c' && clean[i + 1] === 'h') { key = 'ch'; i++; }
    else if (ch === 'n' && clean[i + 1] === 'g') { key = 'ng'; i++; }
    else if (ch === 's' && clean[i + 1] === 's') { key = 'ss'; i++; }
    else if (ch === 'p' && clean[i + 1] === 'h') { key = 'f'; i++; }
    else if (ch === 'q') { key = 'k'; if (clean[i + 1] === 'u') i++; }
    else if (ch === 'c') { key = clean[i + 1] === 'e' || clean[i + 1] === 'i' ? 's' : 'k'; }

    if (VOWELS.has(ch)) {
      // Unattached vowel (start of word / after vowel) -> carrier with tehta
      const g = GLYPHS.carrier;
      const t = tehta(ch, g.top);
      items.push({ key: 'carrier', paths: [...g.p], dots: t.dot ? [t.dot] : [], extra: t.path ? [t.path] : [], w: 25 });
      continue;
    }

    const g = GLYPHS[key] || GLYPHS.c;
    // Find next character vowel for CV tehta placement
    let nextCh = clean[i + 1];
    let vowel = null;
    if (nextCh && VOWELS.has(nextCh)) {
      vowel = nextCh;
      i++; // consume vowel (attaches above this consonant)
    } else if (nextCh === 'y' && key !== 'y') {
      // treat 'y' after consonant as vowel sound when at end (e.g. Study)
      vowel = 'i';
      i++;
    }
    const t = vowel ? tehta(vowel, g.top) : {};

    // Geminate consonants get a horizontal over-bar above stem when no tehta
    const nextAfter = clean[i + 1];
    const paths = [...g.p];
    if (nextAfter && nextAfter === ch && !vowel && key.length === 1) {
      paths.push(`M 8 ${g.top - 4} L 20 ${g.top - 4}`);
      i++;
    }

    items.push({ key, paths, dots: t.dot ? [t.dot] : [], extra: t.path ? [t.path] : [], w: 31 });
    void nextCh;
  }
  return items;
}

// Build SVG group markup for Tengwar with sequential quill draw animation.
// Returns { svgInner, totalMs }
export function buildTengwarSVG(text, startDelay = 150, stepMs = 26, cx = 320, cy = 58, scale = 1) {
  const items = toTengwarItems(text);
  let totalWidth = 0;
  for (const it of items) totalWidth += it.w;
  let xCursor = -totalWidth / 2;

  let pathsOut = '';
  let delay = startDelay;
  for (const it of items) {
    const gx = xCursor + 3;
    xCursor += it.w;
    if (it.key === 'space') continue;

    let inner = '';
    const allStrokes = [...it.paths, ...(it.extra || [])];
    for (const d of allStrokes) {
      inner += `<path class="tpath" fill="none" d="${d}" style="animation-delay:${Math.round(delay)}ms" />`;
      delay += stepMs;
    }
    for (const [dx, dy] of it.dots) {
      inner += `<circle class="tdot" cx="${dx}" cy="${dy}" r="1.85" fill="#f5d486" stroke="none" style="animation-delay:${Math.round(delay)}ms" />`;
      delay += Math.round(stepMs * 1.1);
    }
    pathsOut += `<g transform="translate(${gx.toFixed(1)},0)">${inner}</g>`;
  }

  const svgInner = `<g transform="translate(${cx},${cy}) scale(${scale})">${pathsOut}</g>`;
  return { svgInner, totalMs: delay - startDelay, endDelay: delay };
}

// Cirth-inspired angular rune segments on a 1x1 unit box (pure geometry, 2–4 segments per rune).
const CIRTH_SEGMENTS = {
  a: [[0.5, 0, 0.5, 1], [0.5, 0, 1, 0.3], [0.5, 0.45, 1, 0.75]],
  b: [[0.3, 0, 0.3, 1], [0.3, 0, 0.9, 0.25], [0.9, 0.25, 0.3, 0.5], [0.3, 0.5, 0.9, 0.8]],
  c: [[0.85, 0.1, 0.3, 0.35], [0.3, 0.35, 0.3, 0.75], [0.3, 0.75, 0.85, 0.95]],
  d: [[0.3, 0, 0.3, 1], [0.3, 0, 0.85, 0.5], [0.85, 0.5, 0.3, 1]],
  e: [[0.3, 0, 0.3, 1], [0.3, 0.2, 0.85, 0], [0.3, 0.8, 0.85, 1]],
  f: [[0.5, 0, 0.5, 1], [0.2, 0.25, 0.8, 0.05], [0.2, 0.55, 0.8, 0.35]],
  g: [[0.3, 0, 0.3, 1], [0.3, 0.15, 0.85, 0.4], [0.85, 0.4, 0.3, 0.65], [0.3, 0.65, 0.85, 0.95]],
  h: [[0.2, 0, 0.2, 1], [0.8, 0, 0.8, 1], [0.2, 0.45, 0.8, 0.65]],
  i: [[0.5, 0, 0.5, 1], [0.2, 0.15, 0.5, 0], [0.5, 0, 0.8, 0.15]],
  j: [[0.3, 0, 0.3, 0.8], [0.3, 0.8, 0.7, 1], [0.7, 1, 0.85, 0.8]],
  k: [[0.3, 0, 0.3, 1], [0.85, 0.05, 0.3, 0.5], [0.3, 0.5, 0.85, 0.95]],
  l: [[0.35, 0, 0.35, 1], [0.35, 1, 0.9, 0.8]],
  m: [[0.15, 1, 0.15, 0], [0.15, 0, 0.5, 0.4], [0.5, 0.4, 0.85, 0], [0.85, 0, 0.85, 1]],
  n: [[0.25, 1, 0.25, 0], [0.25, 0, 0.8, 0.4], [0.8, 0.4, 0.8, 1]],
  o: [[0.5, 0.05, 0.9, 0.5], [0.9, 0.5, 0.5, 0.95], [0.5, 0.95, 0.1, 0.5], [0.1, 0.5, 0.5, 0.05]],
  p: [[0.3, 0, 0.3, 1], [0.3, 0, 0.85, 0.3], [0.85, 0.3, 0.3, 0.6]],
  q: [[0.5, 0, 0.5, 1], [0.2, 0.2, 0.8, 0.8], [0.8, 0.2, 0.2, 0.8]],
  r: [[0.3, 0, 0.3, 1], [0.3, 0.05, 0.85, 0.3], [0.3, 0.5, 0.85, 0.95]],
  s: [[0.8, 0.1, 0.3, 0.3], [0.3, 0.3, 0.8, 0.65], [0.8, 0.65, 0.2, 0.95]],
  t: [[0.5, 0, 0.5, 1], [0.15, 0.2, 0.5, 0], [0.5, 0, 0.85, 0.2]],
  u: [[0.2, 0, 0.2, 0.8], [0.2, 0.8, 0.8, 0.8], [0.8, 0.8, 0.8, 0]],
  v: [[0.2, 0, 0.5, 0.9], [0.5, 0.9, 0.8, 0]],
  w: [[0.2, 0, 0.2, 1], [0.2, 0, 0.8, 0.35], [0.2, 0.45, 0.8, 0.85]],
  x: [[0.2, 0.05, 0.8, 0.95], [0.8, 0.05, 0.2, 0.95]],
  y: [[0.2, 0, 0.5, 0.45], [0.8, 0, 0.5, 0.45], [0.5, 0.45, 0.5, 1]],
  z: [[0.2, 0.05, 0.85, 0.05], [0.85, 0.05, 0.2, 0.95], [0.2, 0.95, 0.85, 0.95]],
};

export function cirthRunePath(letter, x, y, s) {
  const ch = String(letter || 'a').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const segs = CIRTH_SEGMENTS[ch] || CIRTH_SEGMENTS.a;
  const fmt = (n) => Number(n.toFixed(2));
  return segs.map(([x1, y1, x2, y2]) => `M ${fmt(x + x1 * s)} ${fmt(y + y1 * s)} L ${fmt(x + x2 * s)} ${fmt(y + y2 * s)}`).join(' ');
}

const VARIANTS = new Set(['mordor', 'morgul', 'liberation']);

const GRADIENT_STOPS = {
  elven: [['0%', '#fff6cf'], ['45%', '#f2cf7a'], ['100%', '#c9963e']],
  mordor: [['0%', '#fff2c4'], ['48%', '#ff9d3c'], ['100%', '#b82e18']],
  morgul: [['0%', '#effff5'], ['50%', '#a4ebc0'], ['100%', '#4f9c83']],
  liberation: [['0%', '#8a6320'], ['48%', '#b88b32'], ['100%', '#3a6b43']],
};

function buildCirthStrip(title, seedWord) {
  const letters = (String(title || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '') + seedWord).slice(0, 8);
  let paths = '';
  for (let i = 0; i < 4; i++) {
    const ly = 52 + i * 15;
    paths += `<path class="cirth-rune" d="${cirthRunePath(letters[i], 100, ly, 11)}" />`;
    paths += `<path class="cirth-rune" d="${cirthRunePath(letters[7 - i], 749, ly, 11)}" />`;
  }
  return `<g class="cirth-strip" fill="none">${paths}</g>`;
}

function buildWhiteTreeBranches() {
  // Flanking stylized branches well clear of central Tengwar; normalized pathLength=1 for CSS draw.
  return `<g class="white-tree-svg" fill="none">
            <path class="tree-path" pathLength="1" style="animation-delay:220ms" d="M 158 108 C 154 84, 160 66, 158 48 M 158 78 L 144 64 M 158 68 L 172 54 M 158 56 L 150 46" />
            <path class="tree-path" pathLength="1" style="animation-delay:340ms" d="M 702 108 C 706 84, 700 66, 702 48 M 702 78 L 716 64 M 702 68 L 688 54 M 702 56 L 710 46" />
          </g>`;
}

function buildVariantDecor(v, title) {
  if (v === 'mordor') {
    let cracks = '';
    const crackDs = [
      'M 168 16 L 196 13 L 212 18 L 246 11 L 274 15 L 309 10 L 338 15 L 362 12',
      'M 498 12 L 526 16 L 558 10 L 586 15 L 614 11 L 648 17 L 692 13',
      'M 162 138 L 204 142 L 232 136 L 268 141 L 302 135 L 348 139',
      'M 512 139 L 552 135 L 596 141 L 626 136 L 660 140 L 698 137',
    ];
    for (let i = 0; i < crackDs.length; i++) {
      cracks += `<path class="magma-crack" pathLength="1" style="animation-delay:${120 + i * 180}ms" d="${crackDs[i]}" />`;
    }
    let embers = '';
    for (let i = 0; i < 14; i++) {
      const cx = 150 + ((i * 97) % 560);
      const cy = 106 + ((i * 13) % 16);
      const r = (1.3 + (i % 4) * 0.35).toFixed(2);
      const dx = ((i * 29) % 49) - 24;
      const delay = (i * 260) % 3400;
      embers += `<circle class="mordor-mote" cx="${cx}" cy="${cy}" r="${r}" style="--dx:${dx}px; animation-delay:${delay}ms" />`;
    }
    return {
      pre: '',
      post: `<g class="mordor-talons" fill="none">
            <path class="mordor-talon" d="M 54 26 L 22 33 L 18 64 L 32 58 L 26 49 M 54 126 L 22 119 L 18 88 L 32 94 L 26 103" />
            <path class="mordor-talon" d="M 806 26 L 838 33 L 842 64 L 828 58 L 834 49 M 806 126 L 838 119 L 842 88 L 828 94 L 834 103" />
          </g>
          <g class="magma-layer" fill="none">${cracks}</g>
          <g class="mordor-embers">${embers}</g>
          ${buildCirthStrip(title, 'lugburzmordor')}`,
    };
  }
  if (v === 'morgul') {
    let wisps = '';
    for (let i = 0; i < 10; i++) {
      const cx = 140 + ((i * 131) % 580);
      const cy = 46 + ((i * 19) % 62);
      const r = (1.4 + (i % 3) * 0.5).toFixed(1);
      const dx = ((i % 2 === 0 ? 1 : -1) * (22 + ((i * 17) % 38)));
      const dy = ((i * 11) % 21) - 12;
      const delay = (i * 430) % 4800;
      wisps += `<circle class="morgul-wisp" cx="${cx}" cy="${cy}" r="${r}" style="--dx:${dx}px; --dy:${dy}px; animation-delay:${delay}ms" />`;
    }
    return {
      pre: `<g class="morgul-halos" fill="none">
            <ellipse class="morgul-halo" cx="430" cy="62" rx="210" ry="42" stroke-dasharray="8 6" />
            <ellipse class="morgul-halo mh2" cx="430" cy="62" rx="248" ry="52" stroke-dasharray="8 6" style="animation-delay:-3.2s" />
          </g>`,
      post: `<g class="morgul-wisps">${wisps}</g>`,
    };
  }
  if (v === 'liberation') {
    // Faint watermark White Tree of Gondor behind Tengwar (CSS peaks opacity at 0.14, settles 0.08).
    const tx = (x) => (430 + (x - 100) * 1.35).toFixed(1);
    const ty = (y) => (60 + (y - 60) * 0.62).toFixed(1);
    const treeD = [
      `M ${tx(100)} ${ty(118)} L ${tx(100)} ${ty(58)} M ${tx(94)} ${ty(118)} L ${tx(106)} ${ty(118)}`,
      `M ${tx(100)} ${ty(92)} C ${tx(84)} ${ty(88)}, ${tx(74)} ${ty(74)}, ${tx(70)} ${ty(62)}`,
      `M ${tx(100)} ${ty(92)} C ${tx(116)} ${ty(88)}, ${tx(126)} ${ty(74)}, ${tx(130)} ${ty(62)}`,
      `M ${tx(100)} ${ty(74)} C ${tx(88)} ${ty(66)}, ${tx(84)} ${ty(54)}, ${tx(84)} ${ty(46)}`,
      `M ${tx(100)} ${ty(74)} C ${tx(112)} ${ty(66)}, ${tx(116)} ${ty(54)}, ${tx(116)} ${ty(46)}`,
      `M ${tx(100)} ${ty(58)} L ${tx(100)} ${ty(36)}`,
      `M ${tx(70)} ${ty(62)} C ${tx(78)} ${ty(48)}, ${tx(90)} ${ty(38)}, ${tx(100)} ${ty(34)} C ${tx(110)} ${ty(38)}, ${tx(122)} ${ty(48)}, ${tx(130)} ${ty(62)}`,
    ];
    const watermark = `<g class="white-tree-svg white-tree-watermark" fill="none">${treeD.map((d, i) => `<path class="tree-path" pathLength="1" style="animation-delay:${140 + i * 110}ms" d="${d}" />`).join('')}</g>`;
    let leaves = '';
    for (let i = 0; i < 16; i++) {
      const cx = 170 + ((i * 83) % 520);
      const cy = 100 + ((i * 17) % 22);
      const r = (1.4 + (i % 3) * 0.4).toFixed(1);
      const dx = ((i * 37) % 61) - 30;
      const delay = (i * 210) % 3800;
      leaves += `<circle class="liberation-mote" cx="${cx}" cy="${cy}" r="${r}" style="--dx:${dx}px; animation-delay:${delay}ms" />`;
    }
    return {
      pre: watermark,
      post: `${buildWhiteTreeBranches()}\n          <g class="liberation-leaves">${leaves}</g>`,
    };
  }
  return { pre: '', post: '' };
}

export class RuneReveal {
  constructor(container) {
    this.el = container;
    this.timer1 = null;
    this.timer2 = null;
    this.seq = 0;
  }

  clear() {
    this.seq++;
    if (this.timer1) clearTimeout(this.timer1);
    if (this.timer2) clearTimeout(this.timer2);
    this.el.classList.remove('active');
    this.el.innerHTML = '';
  }

  show({ tengwar = 'Imladris', title = 'Rivendell', sub = '', lore = '', hold = 5600, variant = 'elven', glyph = 'tengwar' } = {}) {
    this.seq++;
    const mySeq = this.seq;
    if (this.timer1) clearTimeout(this.timer1);
    if (this.timer2) clearTimeout(this.timer2);

    const v = VARIANTS.has(variant) ? variant : 'elven';
    const reduced = this.el.ownerDocument?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    const exitMs = reduced ? 180 : 1350;

    const { svgInner, endDelay } = buildTengwarSVG(tengwar, 240, 28, 430, 54, 1.14);
    const titleDelay = Math.min(2600, endDelay + 140);

    const id = `rg-${mySeq}`;
    const cardClass = v === 'elven' ? 'rune-card' : `rune-card variant-${v}`;
    const stops = GRADIENT_STOPS[v].map(([off, col]) => `<stop offset="${off}" stop-color="${col}" />`).join('\n              ');
    let ornInner = `<path class="orn-path" style="animation-delay:60ms" d="M 190 21 Q 430 4 670 21" />
            <path class="orn-path" style="animation-delay:180ms" d="M 268 133 L 412 133 M 448 133 L 592 133" />
            <path class="orn-path" style="animation-delay:260ms" d="M 430 124 L 436 133 L 430 142 L 424 133 Z" />
            <path class="orn-path" style="animation-delay:300ms" d="M 96 66 C 112 48, 132 48, 150 66 C 132 84, 112 84, 96 66 Z M 764 66 C 748 48, 728 48, 710 66 C 728 84, 748 84, 764 66 Z" />`;
    let preDecor = '';
    let postDecor = '';
    if (v === 'mordor') {
      ornInner = `<path class="orn-path" style="animation-delay:60ms" d="M 190 24 L 336 24 L 346 19 M 514 19 L 524 24 L 670 24" />
            <path class="orn-path" style="animation-delay:180ms" d="M 268 132 L 412 132 M 448 132 L 592 132" />
            <path class="orn-path" style="animation-delay:260ms" d="M 430 124 L 437 132 L 430 140 L 423 132 Z" />`;
    }
    if (v !== 'elven') {
      const decor = buildVariantDecor(v, title);
      preDecor = decor.pre ? `\n          ${decor.pre}` : '';
      postDecor = decor.post ? `\n          ${decor.post}` : '';
      if (glyph === 'cirth' && v !== 'mordor' && !postDecor.includes('cirth-strip')) {
        postDecor += `\n          ${buildCirthStrip(title, 'cirthmordor')}`;
      }
    }

    this.el.innerHTML = `
      <div class="${cardClass}" role="status" aria-live="polite">
        <svg class="rune-svg" viewBox="0 0 860 152" aria-hidden="true">
          <defs>
            <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="-25" x2="0" y2="50">
              ${stops}
            </linearGradient>
          </defs>${preDecor}
          <g class="rune-orn" fill="none">
            ${ornInner}
          </g>
          <g class="tengwar-layer" style="stroke:url(#${id})" fill="none">
            ${svgInner}
          </g>
          <g class="motes" fill="#ffe49a">
            <circle class="mote m1" cx="270" cy="95" r="2.2" />
            <circle class="mote m2" cx="355" cy="102" r="1.6" />
            <circle class="mote m3" cx="505" cy="98" r="2.0" />
            <circle class="mote m4" cx="595" cy="92" r="1.7" />
            <circle class="mote m5" cx="430" cy="106" r="1.4" />
          </g>${postDecor}
        </svg>
        <h2 class="rune-title" style="animation-delay:${Math.round(titleDelay)}ms">${escapeHtml(title)}</h2>
        ${sub ? `<p class="rune-sub" style="animation-delay:${Math.round(titleDelay + 360)}ms">${escapeHtml(sub)}</p>` : ''}
        ${lore ? `<div class="rune-lore-pill" style="animation-delay:${Math.round(titleDelay + 620)}ms"><p class="rune-lore">${escapeHtml(lore)}</p></div>` : ''}
      </div>
    `;
    this.el.classList.add('active');
    const card = this.el.querySelector('.rune-card');
    requestAnimationFrame(() => requestAnimationFrame(() => card && card.classList.add('in')));

    this.timer1 = setTimeout(() => {
      if (this.seq !== mySeq) return;
      card && card.classList.add('leaving');
    }, hold);

    this.timer2 = setTimeout(() => {
      if (this.seq !== mySeq) return;
      this.el.classList.remove('active');
      this.el.innerHTML = '';
    }, hold + exitMs);
  }
}

export function tengwarHeaderSVG(text, width = 380, scale = 0.72) {
  const { svgInner } = buildTengwarSVG(text, 80, 18, width / 2, 38, scale);
  return `<svg class="npc-teng" viewBox="0 0 ${width} 86" style="width:${Math.min(300, width * 0.62)}px;height:auto" aria-hidden="true">
    <g fill="none" style="stroke:#e8c878">${svgInner}</g>
  </svg>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
