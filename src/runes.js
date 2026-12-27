// Tengwar (Fëanorian script) orthographic transliteration + quill-drawn SVG stroke engine
// Mode: classical ómatehtar CV mode (tehtar placed above preceding consonant; word-initial vowels on a carrier).
// Tehtar shapes follow Tolkien Appendix E: a = circumflex/chevron, e = acute stroke, i = dot, o = left curl, u = right curl.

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
  const clean = (text || 'Imladris').toLowerCase().replace(/[^a-z\s'-]/g, '').trim();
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

  show({ tengwar = 'Imladris', title = 'Rivendell', sub = '', lore = '', hold = 5600 }) {
    this.seq++;
    const mySeq = this.seq;
    if (this.timer1) clearTimeout(this.timer1);
    if (this.timer2) clearTimeout(this.timer2);

    const { svgInner, endDelay } = buildTengwarSVG(tengwar, 240, 28, 430, 54, 1.14);
    const titleDelay = Math.min(2600, endDelay + 140);

    const id = `rg-${mySeq}`;
    this.el.innerHTML = `
      <div class="rune-card" role="status" aria-live="polite">
        <svg class="rune-svg" viewBox="0 0 860 152" aria-hidden="true">
          <defs>
            <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="-25" x2="0" y2="50">
              <stop offset="0%" stop-color="#fff6cf" />
              <stop offset="45%" stop-color="#f2cf7a" />
              <stop offset="100%" stop-color="#c9963e" />
            </linearGradient>
          </defs>
          <g class="rune-orn" fill="none">
            <path class="orn-path" style="animation-delay:60ms" d="M 190 21 Q 430 4 670 21" />
            <path class="orn-path" style="animation-delay:180ms" d="M 268 133 L 412 133 M 448 133 L 592 133" />
            <path class="orn-path" style="animation-delay:260ms" d="M 430 124 L 436 133 L 430 142 L 424 133 Z" />
            <path class="orn-path" style="animation-delay:300ms" d="M 96 66 C 112 48, 132 48, 150 66 C 132 84, 112 84, 96 66 Z M 764 66 C 748 48, 728 48, 710 66 C 728 84, 748 84, 764 66 Z" />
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
          </g>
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
    }, hold + 1350);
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
