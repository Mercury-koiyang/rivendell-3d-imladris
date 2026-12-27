import * as THREE from 'three';

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return c;
}

function wrapped(ctx, size, fn) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      ctx.save();
      ctx.translate(ox * size, oy * size);
      fn();
      ctx.restore();
    }
  }
}

let seed = 4242;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

function jitterLine(ctx, x0, y0, x1, y1, j = 1.2, segs = 4) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    ctx.lineTo(x0 + (x1 - x0) * t + (rnd() - 0.5) * j * 2, y0 + (y1 - y0) * t + (rnd() - 0.5) * j * 2);
  }
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function finishTex(canvas, repeat = true) {
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createTextures() {
  const T = {};

  // Cream limestone ashlar blocks
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#efe7d8';
    ctx.fillRect(0, 0, S, S);
    const rows = 8, rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * 32;
      for (let k = -1; k < 5; k++) {
        const bx = k * 64 + off, by = r * rh;
        const shade = 226 + Math.floor(rnd() * 20);
        ctx.fillStyle = `rgb(${shade},${shade - 7},${shade - 20})`;
        ctx.fillRect(bx + 1, by + 1, 62, rh - 2);
      }
    }
    ctx.strokeStyle = 'rgba(54,44,34,0.82)';
    ctx.lineWidth = 2.2;
    wrapped(ctx, S, () => {
      for (let r = 0; r <= rows; r++) jitterLine(ctx, -80, r * rh, S + 80, r * rh, 1.0, 12);
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * 32;
        for (let k = -2; k < 7; k++) {
          const x = k * 64 + off;
          jitterLine(ctx, x, r * rh, x, (r + 1) * rh, 0.9, 3);
        }
      }
      ctx.fillStyle = 'rgba(80,62,44,0.22)';
      for (let i = 0; i < 400; i++) ctx.fillRect(rnd() * S, rnd() * S, 1.3, 1.3);
    });
    T.stone = finishTex(c);
  }

  // Fluted pale column stone
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#f7f2e6';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(64,52,40,0.48)';
    ctx.lineWidth = 1.9;
    for (let i = 0; i < 16; i++) {
      const x = i * 16 + 6;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
      ctx.strokeStyle = 'rgba(130,112,92,0.26)';
      ctx.beginPath(); ctx.moveTo(x + 3, 0); ctx.lineTo(x + 3, S); ctx.stroke();
      ctx.strokeStyle = 'rgba(64,52,40,0.48)';
    }
    T.fluted = finishTex(c);
  }

  // Flagstones
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#ece4d4';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(56,46,36,0.76)';
    ctx.lineWidth = 1.9;
    const rows = 6, rh = S / rows;
    wrapped(ctx, S, () => {
      for (let r = 0; r < rows; r++) {
        jitterLine(ctx, -60, r * rh, S + 60, r * rh, 2.0, 10);
        let x = (r % 2) * 30 + rnd() * 14 - 60;
        while (x < S + 60) {
          const w = 38 + rnd() * 36;
          jitterLine(ctx, x, r * rh, x + (rnd() - 0.5) * 8, (r + 1) * rh, 1.5, 3);
          x += w;
        }
      }
    });
    T.paving = finishTex(c);
  }

  // Elven radial mosaic
  {
    const S = 512, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#efe6d2';
    ctx.fillRect(0, 0, S, S);
    const cx = S / 2, cy = S / 2;
    ctx.strokeStyle = '#6c5138';
    for (const [r, w] of [[248, 5], [238, 2], [205, 3], [165, 2], [120, 4], [112, 2], [58, 3]]) {
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#7d9a8c';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#3d3026';
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 === 0 ? 160 : 105;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#c98a5b';
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 === 0 ? 54 : 22;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    T.mosaic = finishTex(c, false);
  }

  // Wood planks & grain
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#b99772';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(48,32,20,0.8)';
    ctx.lineWidth = 2.0;
    for (let y = 0; y <= S; y += 42) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
      ctx.lineWidth = 1.0;
      ctx.strokeStyle = 'rgba(62,42,26,0.42)';
      for (let g = 0; g < 5; g++) {
        const gy = y + 6 + g * 7 + rnd() * 3;
        ctx.beginPath(); ctx.moveTo(0, gy);
        for (let x = 0; x <= S; x += 32) ctx.lineTo(x, gy + Math.sin(x * 0.04 + g) * 2.2);
        ctx.stroke();
      }
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = 'rgba(48,32,20,0.8)';
    }
    T.wood = finishTex(c);
  }

  // Rivendell diamond slate, sand-blue, sage, tan and nougat roof tiles
  {
    const S = 1024, tile = 128, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#b8b8a1'; ctx.fillRect(0,0,S,S);
    const palette = ['#91a7b1','#c8b894','#c4aa8d','#8da798','#c9c7ab','#b8aa8d','#9caca4','#9baeb8'];
    wrapped(ctx,S,() => {
      for (let row = -2; row < 10; row++) {
        for (let col = -2; col < 10; col++) {
          const x = (col + (row & 1) * 0.5) * tile, y = row * tile;
          ctx.beginPath(); ctx.moveTo(x,y-tile/2); ctx.lineTo(x+tile/2,y); ctx.lineTo(x,y+tile/2); ctx.lineTo(x-tile/2,y); ctx.closePath();
          ctx.fillStyle = palette[(col+row+64)%palette.length]; ctx.fill();
          const shade = ctx.createLinearGradient(x-tile/2,y-tile/2,x+tile/2,y+tile/2);
          shade.addColorStop(0,'rgba(255,252,229,0.18)'); shade.addColorStop(0.5,'rgba(100,88,63,0.02)'); shade.addColorStop(1,'rgba(54,51,42,0.20)');
          ctx.fillStyle = shade; ctx.fill();
          ctx.strokeStyle = '#575446'; ctx.lineWidth = 2.2; ctx.stroke();
          ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(53,54,45,0.16)'; ctx.lineWidth = 0.9;
          for(let k=-56;k<=56;k+=8){ctx.beginPath();ctx.moveTo(x+k,y-60);ctx.lineTo(x+k-30,y+60);ctx.stroke();}
          ctx.restore();
        }
      }
    });
    T.roof = finishTex(c);
    T.roof.name = 'rivendell-diamond-slate';
  }

  // Verdigris copper shingle texture (cool green-teal tones for tower spires)
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#7ab8a4';
    ctx.fillRect(0, 0, S, S);
    const rows = 8, rh = 32, cw = 32;
    wrapped(ctx, S, () => {
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * (cw / 2);
        for (let k = -2; k < 10; k++) {
          const x = k * cw + off, y = r * rh;
          ctx.fillStyle = `rgb(${96 + Math.floor(rnd() * 28)},${162 + Math.floor(rnd() * 26)},${142 + Math.floor(rnd() * 24)})`;
          ctx.beginPath();
          ctx.moveTo(x, y); ctx.lineTo(x, y + rh * 0.65);
          ctx.quadraticCurveTo(x + cw * 0.5, y + rh * 1.38, x + cw, y + rh * 0.65);
          ctx.lineTo(x + cw, y); ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(20,56,50,0.85)';
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
      }
    });
    T.roofPatina = finishTex(c);
  }

  // Bark
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#9d7f60';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(38,26,18,0.8)';
    for (let i = 0; i < 30; i++) {
      const x = (i / 30) * S;
      ctx.lineWidth = 1.4 + rnd() * 1.4;
      ctx.beginPath();
      for (let y = 0; y <= S; y += 16) {
        const xx = x + Math.sin(y * 0.05 + i) * 3 + (rnd() - 0.5) * 2;
        if (y === 0) ctx.moveTo(xx, y); else ctx.lineTo(xx, y);
      }
      ctx.stroke();
    }
    T.bark = finishTex(c);
  }

  // Airy stippled green beech/oak foliage
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#b9d28a';
    ctx.fillRect(0, 0, S, S);
    wrapped(ctx, S, () => {
      for (let cl = 0; cl < 26; cl++) {
        const cx = rnd() * S, cy = rnd() * S, cr = 12 + rnd() * 20;
        for (let k = 0; k < 30; k++) {
          const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * cr;
          const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
          ctx.strokeStyle = `rgba(30,58,26,${0.32 + rnd() * 0.42})`;
          ctx.lineWidth = 1.1 + rnd() * 0.8;
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + 3, y - 3, x + 6 * Math.cos(a + 0.5), y + 6 * Math.sin(a + 0.5));
          ctx.stroke();
        }
      }
    });
    T.foliage = finishTex(c);
  }

  // Pine needle texture (green)
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#9fbf8c';
    ctx.fillRect(0, 0, S, S);
    wrapped(ctx, S, () => {
      for (let i = 0; i < 360; i++) {
        const x = rnd() * S, y = rnd() * S;
        ctx.strokeStyle = `rgba(24,48,28,${0.4 + rnd() * 0.38})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 7, y + 9 + rnd() * 7); ctx.stroke();
      }
    });
    T.pine = finishTex(c);
  }

  // Blue Star of Elendil banner
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#3f6d94';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#d9c48a';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, S - 24, S - 24);
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, S - 40, S - 40);
    const drawStar = (cx, cy, r1, r2) => {
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? r1 : r2;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    ctx.fillStyle = '#f8f3e2';
    ctx.strokeStyle = '#22303c';
    ctx.lineWidth = 2.5;
    drawStar(S / 2, 96, 52, 15); ctx.fill(); ctx.stroke();
    drawStar(S / 2, 178, 22, 7); ctx.fill(); ctx.stroke();
    T.banner = finishTex(c, false);
  }

  // Mural
  {
    const S = 512, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#e8d6ae';
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = '#c9a86a';
    ctx.fillRect(0, 0, S, 70);
    ctx.fillStyle = '#9fb6a4';
    ctx.fillRect(0, 410, S, 102);
    ctx.strokeStyle = '#3a2c20';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, S - 28, S - 28);
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(24, 300);
    ctx.lineTo(90, 140); ctx.lineTo(135, 215); ctx.lineTo(195, 105); ctx.lineTo(260, 225);
    ctx.lineTo(320, 120); ctx.lineTo(395, 230); ctx.lineTo(450, 150); ctx.lineTo(488, 290);
    ctx.stroke();
    ctx.fillStyle = '#d98c42';
    ctx.beginPath(); ctx.arc(385, 95, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(385 + Math.cos(a) * 36, 95 + Math.sin(a) * 36);
      ctx.lineTo(385 + Math.cos(a) * 50, 95 + Math.sin(a) * 50);
      ctx.stroke();
    }
    ctx.fillStyle = '#f5efe0';
    ctx.beginPath();
    ctx.moveTo(80, 360); ctx.quadraticCurveTo(190, 405, 315, 355); ctx.lineTo(335, 300);
    ctx.quadraticCurveTo(325, 330, 305, 338); ctx.moveTo(80, 360); ctx.quadraticCurveTo(62, 320, 88, 295);
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(195, 342); ctx.lineTo(195, 190); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(195, 198); ctx.quadraticCurveTo(130, 240, 140, 305); ctx.lineTo(195, 312); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.lineWidth = 2;
    for (let x = 36; x < 480; x += 18) {
      ctx.beginPath(); ctx.moveTo(x, 32); ctx.lineTo(x + 8, 52); ctx.lineTo(x + 16, 32); ctx.stroke();
    }
    T.mural = finishTex(c, false);
  }

  // Rug
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#a84f3e';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#e3c98a';
    ctx.lineWidth = 4; ctx.strokeRect(10, 10, S - 20, S - 20);
    ctx.lineWidth = 2; ctx.strokeRect(22, 22, S - 44, S - 44);
    for (let i = 0; i < 4; i++) {
      const cx = 64 + (i % 2) * 128, cy = 64 + Math.floor(i / 2) * 128;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 40); ctx.lineTo(cx + 40, cy); ctx.lineTo(cx, cy + 40); ctx.lineTo(cx - 40, cy);
      ctx.closePath(); ctx.stroke();
    }
    T.rug = finishTex(c);
  }

  // Leather stitch texture
  {
    const S = 128, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#e5d7c0';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(62,44,28,0.28)';
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1.2;
    for (let y = 8; y < S; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke(); }
    ctx.setLineDash([]);
    T.leather = finishTex(c);
  }

  // Rock strata
  {
    const S = 512, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#b9b0a0';
    ctx.fillRect(0, 0, S, S);
    wrapped(ctx, S, () => {
      for (let i = 0; i < 42; i++) {
        const x0 = rnd() * S - 80, y0 = rnd() * S;
        ctx.strokeStyle = `rgba(42,36,30,${0.35 + rnd() * 0.38})`;
        ctx.lineWidth = 1.2 + rnd() * 1.4;
        ctx.beginPath(); ctx.moveTo(x0, y0);
        let x = x0, y = y0;
        for (let s = 0; s < 7; s++) { x += 18 + rnd() * 22; y += (rnd() - 0.62) * 22; ctx.lineTo(x, y); }
        ctx.stroke();
      }
      for (let i = 0; i < 420; i++) {
        const x = rnd() * S, y = rnd() * S;
        ctx.strokeStyle = `rgba(46,40,32,${0.22 + rnd() * 0.3})`;
        ctx.lineWidth = 1.0;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4 + rnd() * 9, y + (rnd() - 0.7) * 7); ctx.stroke();
      }
    });
    T.rock = finishTex(c);
  }

  // Fractured cliff rock: cool grey stone, vertical joint cracks, irregular bedding seams and crisp chips
  {
    const S = 512, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#b4b8b2';
    ctx.fillRect(0, 0, S, S);
    wrapped(ctx, S, () => {
      for (let p = 0; p < 140; p++) {
        const x = rnd() * S, y = rnd() * S, w = 14 + rnd() * 44, h = 10 + rnd() * 30;
        const v = 158 + Math.floor(rnd() * 42);
        ctx.fillStyle = `rgba(${v},${v + 3},${v - 2},${0.16 + rnd() * 0.2})`;
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(x + w, y + (rnd() - 0.5) * 8);
        ctx.lineTo(x + w * 0.85, y + h); ctx.lineTo(x - w * 0.15, y + h * 0.9); ctx.closePath(); ctx.fill();
      }
      // Vertical joint fissures (steep, broken)
      for (let i = 0; i < 28; i++) {
        const x0 = (i / 28) * S + (rnd() - 0.5) * 14;
        const yStart = rnd() * S, len = 80 + rnd() * 240;
        ctx.strokeStyle = `rgba(38,40,38,${0.42 + rnd() * 0.34})`;
        ctx.lineWidth = 1.5 + rnd() * 1.8;
        jitterLine(ctx, x0, yStart, x0 + (rnd() - 0.5) * 18, yStart + len, 2.4, 14);
      }
      // Irregular tilted bedding / strata seams
      for (let r = 0; r < 18; r++) {
        const y0 = (r / 18) * S + rnd() * 12;
        ctx.strokeStyle = `rgba(46,48,44,${0.34 + rnd() * 0.3})`;
        ctx.lineWidth = 1.2 + rnd() * 1.6;
        jitterLine(ctx, -30, y0, S + 30, y0 + (rnd() - 0.5) * 44, 3.2, 18);
      }
      // Angular fracture chips and pale cleavage faces
      for (let i = 0; i < 520; i++) {
        const x = rnd() * S, y = rnd() * S;
        ctx.strokeStyle = rnd() < 0.55 ? `rgba(42,44,40,${0.24 + rnd() * 0.3})` : `rgba(226,230,222,${0.24 + rnd() * 0.26})`;
        ctx.lineWidth = 0.9 + rnd() * 0.9;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + 5 + rnd() * 13, y + (rnd() - 0.7) * 11);
        ctx.stroke();
      }
    });
    T.cliffRock = finishTex(c);
    T.cliffRock.name = 'procedural-jointed-cliff-rock';
  }

  // Cloak pleats
  {
    const S = 256, c = makeCanvas(S), ctx = c.getContext('2d');
    ctx.fillStyle = '#f0ece2';
    ctx.fillRect(0, 0, S, S);
    const nFolds = 8, w = S / nFolds;
    for (let i = 0; i < nFolds; i++) {
      const x = i * w + 8;
      const grd = ctx.createLinearGradient(x, 0, x + w * 0.85, 0);
      grd.addColorStop(0, 'rgba(30,38,24,0.34)');
      grd.addColorStop(0.45, 'rgba(30,38,24,0.12)');
      grd.addColorStop(1, 'rgba(30,38,24,0)');
      ctx.fillStyle = grd; ctx.fillRect(x, 0, w * 0.85, S);
      ctx.strokeStyle = 'rgba(24,28,20,0.82)';
      ctx.lineWidth = 2.0;
      jitterLine(ctx, x, -4, x + 1, S + 4, 1.4, 10);
    }
    T.pleats = finishTex(c);
  }

  return T;
}

export function boxGeo(w, h, d, tile = 3) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    let su, sv;
    if (nx > 0.5) { su = d; sv = h; }
    else if (ny > 0.5) { su = w; sv = d; }
    else { su = w; sv = h; }
    uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile);
  }
  return g;
}

export function cylGeo(rt, rb, h, seg = 12, tile = 3, open = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const uv = g.attributes.uv;
  const circ = Math.PI * 2 * Math.max(rt, rb);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ / tile, uv.getY(i) * h / tile);
  return g;
}

export function createMaterials(T) {
  const std = (opts) => new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.0, ...opts });
  return {
    stone: std({ map: T.stone, color: 0xf4ecdc }),
    paleStone: std({ map: T.fluted, color: 0xfffaf0 }),
    plainStone: std({ map: T.paving, color: 0xeee5d3 }),
    paving: std({ map: T.paving, color: 0xf4ece0 }),
    mosaic: std({ map: T.mosaic, color: 0xffffff }),
    wood: std({ map: T.wood, color: 0xd6b48a }),
    darkWood: std({ map: T.wood, color: 0x8e6543 }),
    roof: std({ map: T.roof, color: 0xffffff, side: THREE.DoubleSide }),
    carvedWood: std({ map: T.bark, color: 0x86613d, roughness: 0.72 }),
    roofCopper: std({ map: T.roofPatina, color: 0x86cdb6, side: THREE.DoubleSide }), // verdigris patina spires
    gold: std({ color: 0xe2b958, roughness: 0.4, metalness: 0.35 }),
    trim: std({ color: 0xe9dec7 }),
    darkTrim: std({ color: 0xa8987e }),
    bark: std({ map: T.bark, color: 0xb58f68 }),
    foliage: std({ map: T.foliage, color: 0x63b342 }),
    foliageWarm: std({ map: T.foliage, color: 0xd6b646 }),
    foliageDeep: std({ map: T.foliage, color: 0x48963c }),
    pine: std({ map: T.pine, color: 0x4f9a58 }),
    banner: std({ map: T.banner, color: 0xffffff, side: THREE.DoubleSide }),
    mural: std({ map: T.mural, color: 0xffffff }),
    rug: std({ map: T.rug, color: 0xffffff }),
    iron: std({ color: 0x5c5952, roughness: 0.6, metalness: 0.25 }),
    silver: std({ color: 0xf0eee8, roughness: 0.35, metalness: 0.4 }),
    candle: new THREE.MeshBasicMaterial({ color: 0xfff1cc }),
    statue: std({ map: T.fluted, color: 0xf2ead8 }),
    rock: std({ map: T.rock, color: 0xb8bbaa, roughness: 1.0 }),
    cliffRock: std({ map: T.cliffRock, color: 0xc2c6be, roughness: 1.0 }),
    ground: std({ map: T.rock, color: 0xffffff, vertexColors: true, roughness: 1.0 }),
    terracotta: std({ color: 0xc98764 }),
    hearth: std({ map: T.stone, color: 0x5a4636 }),
  };
}
