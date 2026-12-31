/*
 * paint.js：水彩繪圖引擎
 * 所有葡萄、葉子、果漬、邊框都在這裡用程式畫出來，沒有任何圖片素材。
 * 作法：先畫一個形狀遮罩，再逐像素算出顏料濃淡（雜訊、邊緣積色、留白高光）。
 */
const Paint = (() => {
  'use strict';

  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const lerp = (a, b, t) => a + (b - a) * t;

  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- 雜訊 ----
  const LAT = new Float32Array(65536);
  { const r = rng(20270101); for (let i = 0; i < 65536; i++) LAT[i] = r(); }

  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
    const a = LAT[y0 + x0], b = LAT[y0 + x1], c = LAT[y1 + x0], d = LAT[y1 + x1];
    return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
  }
  function fbm(x, y, oct) {
    let v = 0, amp = 0.5, sum = 0;
    for (let i = 0; i < oct; i++) {
      v += noise(x, y) * amp; sum += amp;
      x = x * 2.03 + 17.7; y = y * 2.03 + 9.2; amp *= 0.5;
    }
    return v / sum;
  }

  // ---- 顏料色階：0 = 最淡（接近紙白），1 = 最濃 ----
  function ramp(stops) {
    const lut = new Uint8ClampedArray(256 * 3);
    const rgb = stops.map(([p, hex]) => [p, parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]);
    for (let i = 0; i < 256; i++) {
      const p = i / 255;
      let k = 0;
      while (k < rgb.length - 2 && p > rgb[k + 1][0]) k++;
      const a = rgb[k], b = rgb[k + 1], t = clamp((p - a[0]) / (b[0] - a[0]));
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = lerp(a[c + 1], b[c + 1], t);
    }
    return lut;
  }
  const RAMPS = {
    grape: ramp([[0, '#f6fcd9'], [0.22, '#d6f0a4'], [0.45, '#9bdb92'], [0.68, '#55bd92'], [0.86, '#2b957f'], [1, '#17695f']]),
    leaf: ramp([[0, '#e3f3b4'], [0.25, '#a5d67f'], [0.5, '#5bb478'], [0.75, '#2c8a69'], [1, '#125548']]),
    juice: ramp([[0, '#eefac9'], [0.35, '#c0e88c'], [0.65, '#7fcf8f'], [1, '#3a9f82']]),
    aqua: ramp([[0, '#eafaf2'], [0.4, '#b5ead3'], [0.7, '#76cfb7'], [1, '#3a9d8f']]),
    paper: ramp([[0, '#ffffff'], [0.34, '#fbfef4'], [0.6, '#d3efc4'], [0.82, '#85cfa5'], [1, '#43a78a']]),
    ink: ramp([[0, '#35a07f'], [0.4, '#1f8270'], [0.75, '#146358'], [1, '#0c463f']]),
    button: ramp([[0, '#248a70'], [0.4, '#1a7763'], [0.75, '#126153'], [1, '#0b4840']]),
    wool: ramp([[0, '#ffffff'], [0.4, '#f7fbf4'], [0.7, '#d6ebe0'], [1, '#93c2b4']]),
    skin: ramp([[0, '#fff6ea'], [0.4, '#fbe3cd'], [0.75, '#f0c3a5'], [1, '#d9977a']]),
    blush: ramp([[0, '#ffd9cf'], [0.5, '#fbb4a6'], [1, '#ee8f84']]),
  };

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    return c;
  }

  function alphaOf(w, h, draw) {
    const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = g.strokeStyle = '#fff';
    draw(g, w, h);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const a = new Float32Array(c.width * c.height);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
    return a;
  }

  // 三次方框模糊，近似高斯；不用 ctx.filter，因為舊版 Safari 不支援
  function blur(src, w, h, r) {
    r = Math.max(1, Math.round(r));
    let a = src.slice(), b = new Float32Array(src.length);
    const n = 2 * r + 1;
    for (let pass = 0; pass < 3; pass++) {
      for (let y = 0; y < h; y++) {
        let s = 0; const o = y * w;
        for (let x = -r; x <= r; x++) s += x >= 0 && x < w ? a[o + x] : 0;
        for (let x = 0; x < w; x++) {
          b[o + x] = s / n;
          s += (x + r + 1 < w ? a[o + x + r + 1] : 0) - (x - r >= 0 ? a[o + x - r] : 0);
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -r; y <= r; y++) s += y >= 0 && y < h ? b[y * w + x] : 0;
        for (let y = 0; y < h; y++) {
          a[y * w + x] = s / n;
          s += (y + r + 1 < h ? b[(y + r + 1) * w + x] : 0) - (y - r >= 0 ? b[(y - r) * w + x] : 0);
        }
      }
    }
    return a;
  }

  /*
   * 通用水彩渲染
   * o.mask(ctx,w,h)  形狀；o.lines(ctx,w,h) 留白線條（葉脈）；o.shade(u,v) 額外明暗
   */
  function wash(w, h, o) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    const { ramp: lut, base = 0.4, vary = 0.35, edge = 0.4, edgeR = 6, warp = 6, freq = 0.012,
      seed = 1, a0 = 0.96, a1 = 0, grain = 0.05 } = o;
    const A = alphaOf(w, h, o.mask), B = blur(A, w, h, edgeR);
    const L = o.lines ? blur(alphaOf(w, h, o.lines), w, h, 1) : null;
    const out = canvas(w, h), g = out.getContext('2d'), img = g.createImageData(w, h), D = img.data;
    const sx = seed * 13.37, sy = seed * 7.91;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const wx = x + (fbm(x * 0.045 + sx, y * 0.045 + sy, 2) - 0.5) * warp * 2;
      const wy = y + (fbm(x * 0.045 + sy + 40, y * 0.045 + sx + 40, 2) - 0.5) * warp * 2;
      const x0 = clamp(wx | 0, 0, w - 2), y0 = clamp(wy | 0, 0, h - 2);
      const fx = clamp(wx - x0), fy = clamp(wy - y0), k = y0 * w + x0;
      const a = lerp(lerp(A[k], A[k + 1], fx), lerp(A[k + w], A[k + w + 1], fx), fy);
      if (a < 0.004) continue;
      const n = fbm(x * freq + sx, y * freq + sy, 4);
      const e = clamp((1 - B[k]) * 1.9);
      let p = base + (n - 0.5) * 2 * vary + edge * e * e * (0.45 + n);
      // 水痕：顏料乾掉時留下的細邊
      const ridge = 1 - Math.abs(fbm(x * freq * 1.6 + sy, y * freq * 1.6 + sx, 3) - 0.5) * 26;
      if (ridge > 0) p += ridge * 0.07;
      if (o.shade) p += o.shade(x / w, y / h, n);
      if (L) p -= L[k] * 0.42;
      p += (LAT[(x * 7 + y * 131) & 65535] - 0.5) * grain;
      const q = (clamp(p) * 255 | 0) * 3, j = i * 4;
      D[j] = lut[q]; D[j + 1] = lut[q + 1]; D[j + 2] = lut[q + 2];
      D[j + 3] = 255 * a * clamp(a0 + a1 * p);
    }
    g.putImageData(img, 0, 0);
    return out;
  }

  // ---- 葡萄：用球面打光計算顏料濃度 ----
  const GR = 116, GW = 260, GH = 280; // 半徑與畫布大小（px）
  function makeGrape(seed) {
    const c = canvas(GW, GH), g = c.getContext('2d'), img = g.createImageData(GW, GH), D = img.data, lut = RAMPS.grape;
    const s = seed * 31.7, rnd = rng(seed * 991), tone = (rnd() - 0.5) * 0.12;
    const rx = GR, ry = GR * (1.06 + rnd() * 0.06);
    const hx = -0.36 + rnd() * 0.08, hy = -0.45 + rnd() * 0.06, hr = -0.6 + rnd() * 0.3;
    const cr = Math.cos(hr), sr = Math.sin(hr);
    for (let y = 0, i = 0; y < GH; y++) for (let x = 0; x < GW; x++, i++) {
      const u = (x - GW / 2) / rx, v = (y - GH / 2) / ry, rad = Math.hypot(u, v);
      if (rad > 1.09) continue;
      const cx = u / (rad || 1), cy = v / (rad || 1);
      const d = rad / (0.985 + (fbm(cx * 1.5 + s, cy * 1.5 + s, 2) - 0.5) * 0.085);
      const a = 1 - smooth(0.965, 1, d);
      if (a <= 0) continue;
      const z = Math.sqrt(Math.max(0, 1 - d * d));
      const lam = clamp(u * -0.46 + v * -0.6 + z * 0.65);
      const n = fbm(u * 1.9 + s, v * 1.9 - s, 4), n2 = fbm(u * 5 - s, v * 5 + s, 3);
      let p = 0.8 + tone - 0.68 * lam + (n - 0.5) * 0.42 + (n2 - 0.5) * 0.12;
      // 光穿過果肉，在背光側底部透出一彎亮色
      const away = clamp(cx * 0.5 + cy * 0.86);
      p -= smooth(0.38, 0.76, d) * (1 - smooth(0.82, 0.95, d)) * away * away * 0.62;
      // 邊緣積色
      p += smooth(0.87, 0.985, d) * (0.2 + n * 0.4);
      const ridge = 1 - Math.abs(fbm(u * 1.5 + s + 9, v * 1.5 + s, 3) - 0.5) * 30;
      if (ridge > 0) p += ridge * 0.06;
      p += (LAT[(x * 7 + y * 131) & 65535] - 0.5) * 0.05;
      const q = (clamp(p) * 255 | 0) * 3;
      let R = lut[q], G = lut[q + 1], Bl = lut[q + 2];
      // 留白高光：一大一小，邊緣不規則
      const hu = u - hx, hv = v - hy, ex = (hu * cr - hv * sr) / 0.29, ey = (hu * sr + hv * cr) / 0.155;
      const h1 = 1 - smooth(0.78, 1.04, Math.hypot(ex, ey) + (n2 - 0.5) * 0.7);
      const h2 = 1 - smooth(0.7, 1.1, Math.hypot((u - hx - 0.4) / 0.075, (v - hy + 0.1) / 0.06));
      const h3 = (1 - smooth(0.2, 1.5, Math.hypot(ex * 0.62, ey * 0.55))) * 0.38;
      const hl = clamp(Math.max(h1 * 0.96, h2 * 0.9, h3));
      R = lerp(R, 255, hl); G = lerp(G, 255, hl); Bl = lerp(Bl, 252, hl);
      const j = i * 4;
      D[j] = R; D[j + 1] = G; D[j + 2] = Bl; D[j + 3] = 255 * a * 0.985;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ---- 葡萄葉 ----
  const LOBES = [[0, 1], [0.92, 0.95], [-0.92, 0.92], [1.86, 0.8], [-1.86, 0.83]];
  function leafRadius(t, seed) {
    let r = 0;
    for (const [c, l] of LOBES) {
      const d = Math.abs(t - c);
      r = Math.max(r, l * (1 - 0.27 * smooth(0, 0.56, d) - 0.13 * d));
    }
    r *= lerp(0.1, 1, smooth(Math.PI, Math.PI - 0.62, Math.abs(t)));       // 葉柄處的心形凹口
    const saw = Math.abs(((t * 5.4 + seed * 0.37) % 1 + 1) % 1 - 0.5) * 2;   // 鋸齒
    return r * (0.93 + 0.13 * saw * saw + (noise(t * 2 + seed * 5, seed) - 0.5) * 0.12);
  }
  function leafPoint(t, r, R, bend) { // t = 0 朝下
    const x = Math.sin(t) * r * R, y = Math.cos(t) * r * R;
    return [x + bend * (y / R) * (y / R) * R, y];
  }
  function makeLeaf(seed, lut = RAMPS.leaf) {
    const S = 380, R = 186, ox = S / 2, oy = S * 0.42, bend = (rng(seed * 77)() - 0.5) * 0.24;
    const P = (t, r) => { const p = leafPoint(t, r, R, bend); return [ox + p[0], oy + p[1]]; };
    const c = wash(S, S, {
      ramp: lut, seed, base: 0.5, vary: 0.62, edge: 0.34, edgeR: 5, warp: 3, freq: 0.011, a0: 0.97,
      mask(g) {
        g.beginPath();
        for (let i = 0; i <= 420; i++) {
          const t = -Math.PI + (i / 420) * Math.PI * 2;
          g.lineTo(...P(t, leafRadius(t, seed)));
        }
        g.fill();
      },
      lines(g) {
        g.lineCap = 'round';
        for (const [t, l] of LOBES) {
          const N = 14;
          for (let i = 0; i < N; i++) {
            g.lineWidth = lerp(5.5, 1.2, i / N);
            g.beginPath(); g.moveTo(...P(t, (l * 0.93 * i) / N)); g.lineTo(...P(t, (l * 0.93 * (i + 1)) / N)); g.stroke();
          }
          for (const f of [0.3, 0.48, 0.66]) for (const s of [-1, 1]) {
            g.lineWidth = 1.9 * (1 - f * 0.5);
            const a = P(t, l * f), m = P(t + s * 0.13, l * (f + 0.11)), e = P(t + s * 0.27 * (1.2 - f * 0.5), l * (f + 0.17));
            g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...m, ...e); g.stroke();
          }
        }
      },
      shade: (u, v) => (u - 0.5) * 0.26 + (v - 0.45) * 0.12,
    });
    c.ox = ox; c.oy = oy; c.R = R;
    return c;
  }

  // ---- 果漬 ----
  function blob(g, x, y, r, seed, wob = 0.35, f = 1.6) {
    g.beginPath();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const k = r * (1 + (fbm(Math.cos(a) * f + seed * 3.1, Math.sin(a) * f + seed * 1.7, 3) - 0.5) * 2 * wob);
      g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
    }
    g.fill();
  }
  function makeStain(seed) {
    const S = 300, C = S / 2, r = rng(seed * 613);
    return wash(S, S, {
      ramp: seed % 3 === 0 ? RAMPS.aqua : RAMPS.juice, seed, base: 0.34, vary: 0.5, edge: 0.42, edgeR: 5, warp: 4, freq: 0.018,
      a0: 0.5, a1: 0.5,
      mask(g) {
        blob(g, C, C, 50, seed, 0.3, 1.3);
        const n = 13 + (r() * 5 | 0);
        for (let i = 0; i < n; i++) {
          // 每道噴濺：從中心往外收細，尾端甩出圓圓的水滴
          const a = ((i + r() * 0.8) / n) * Math.PI * 2, len = 54 + Math.pow(r(), 1.5) * 52, q = lerp(4, 10, r());
          const X = Math.cos(a), Y = Math.sin(a), root = lerp(9, 17, r());
          g.beginPath();
          g.moveTo(C + X * 34 - Y * root, C + Y * 34 + X * root);
          g.quadraticCurveTo(C + X * 56 - Y * 2, C + Y * 56 + X * 2, C + X * len - Y * q * 0.45, C + Y * len + X * q * 0.45);
          g.lineTo(C + X * len + Y * q * 0.45, C + Y * len - X * q * 0.45);
          g.quadraticCurveTo(C + X * 56 + Y * 2, C + Y * 56 - X * 2, C + X * 34 + Y * root, C + Y * 34 - X * root);
          g.fill();
          g.beginPath(); g.ellipse(C + X * len, C + Y * len, q * 1.25, q, a, 0, 7); g.fill();
          if (r() < 0.75) {
            const d = Math.min(138, len + 13 + r() * 26), z = lerp(2, 5.5, r());
            g.beginPath(); g.ellipse(C + X * d, C + Y * d, z * 1.4, z, a, 0, 7); g.fill();
          }
        }
      },
    });
  }

  // ---- 鏡頭的水彩暈染邊框：外側是白紙，內側讓顏料暈進畫面 ----
  function makeFrame(w, h, rect, band, tint) {
    const k = Math.min(1, Math.sqrt(300000 / (w * h)));
    const W = Math.round(w * k), H = Math.round(h * k), c = canvas(W, H);
    const g = c.getContext('2d'), img = g.createImageData(W, H), D = img.data;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, rad = Math.min(rect.w, rect.h) * 0.16;
    const f = 1 / Math.max(90, band * 1.9);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
      const X = x / k, Y = y / k, j = i * 4;
      const qx = Math.abs(X - cx) - rect.w / 2 + rad, qy = Math.abs(Y - cy) - rect.h / 2 + rad;
      const sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad;
      const s0 = sd / band;
      if (s0 < -1.9) { if (tint) { D[j] = tint[0]; D[j + 1] = tint[1]; D[j + 2] = tint[2]; D[j + 3] = 0; } continue; }
      if (s0 > 1.1) { D[j] = D[j + 1] = D[j + 2] = D[j + 3] = 255; continue; }
      const n = fbm(X * f + 3, Y * f + 8, 5), m = fbm(X * f * 0.55 + 50, Y * f * 0.55 + 20, 3);
      const t = s0 + 0.42 + (n - 0.5) * 1.5;            // t = 0 是顏料的濕邊
      const lime = smooth(0.4, 0.6, m), lutA = RAMPS.juice, lutB = RAMPS.aqua;
      const wet = Math.exp(-Math.pow((t + 0.05) / 0.085, 2)) * 0.34;
      const p = clamp(0.5 + (n - 0.5) * 1.1 + wet) * 255 | 0, q = p * 3;
      let R = lerp(lutB[q], lutA[q], lime), G = lerp(lutB[q + 1], lutA[q + 1], lime), B = lerp(lutB[q + 2], lutA[q + 2], lime), a;
      if (t < 0) a = Math.pow(smooth(-1.15, 0.02, t), 1.5) * 0.84 + wet * 0.3;
      else {
        a = lerp(0.86, 1, smooth(0, 0.05, t));
        const fade = smooth(-0.03, 0.4, t);
        R = lerp(R, 255, fade); G = lerp(G, 255, fade); B = lerp(B, 255, fade);
      }
      D[j] = R; D[j + 1] = G; D[j + 2] = B; D[j + 3] = 255 * clamp(a);
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ---- 藤蔓線條 ----
  const VINE = '#7d8f4e', VINE_DARK = '#51693f';
  function vine(g, pts, w0, w1) {
    // pts：三次貝茲的四個控制點
    const [a, b, c, d] = pts, N = 40;
    g.lineCap = 'round';
    for (const [col, off, k] of [[VINE_DARK, w0 * 0.1, 1], [VINE, -w0 * 0.08, 0.7]]) {
      g.strokeStyle = col;
      let px = a[0], py = a[1];
      for (let i = 1; i <= N; i++) {
        const t = i / N, s = 1 - t;
        const x = s * s * s * a[0] + 3 * s * s * t * b[0] + 3 * s * t * t * c[0] + t * t * t * d[0];
        const y = s * s * s * a[1] + 3 * s * s * t * b[1] + 3 * s * t * t * c[1] + t * t * t * d[1];
        const w = lerp(w0, w1, t) * (0.85 + noise(t * 9, w0) * 0.3);
        g.lineWidth = w * k;
        g.beginPath(); g.moveTo(px + off, py + off); g.lineTo(x + off, y + off); g.stroke();
        px = x; py = y;
      }
    }
  }
  function tendril(g, x, y, size, dir, turns = 2.4) {
    g.strokeStyle = VINE; g.lineCap = 'round';
    let px = x, py = y;
    for (let i = 1; i <= 90; i++) {
      const t = i / 90;
      let nx, ny;
      if (t < 0.45) { const s = t / 0.45; nx = x + dir * size * 0.55 * Math.sin(s * 1.4); ny = y + size * s; }
      else {
        const s = (t - 0.45) / 0.55, r = size * 0.3 * (1 - s * 0.82), a = s * Math.PI * 2 * turns * 0.7;
        nx = x + dir * (size * 0.54 - size * 0.3 + Math.cos(a) * r); ny = y + size + Math.sin(a) * r;
      }
      g.lineWidth = lerp(size * 0.045, size * 0.018, t);
      g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny;
    }
  }

  function leafAt(g, sprite, x, y, R, rot, sx = 1) {
    const k = R / sprite.R;
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(k * sx, k);
    g.drawImage(sprite, -sprite.ox, -sprite.oy); g.restore();
  }

  // ---- 素材 ----
  const S = { grapes: [], leaves: [], stains: [], shadow: null };
  function init() {
    for (let i = 0; i < 5; i++) S.grapes.push(makeGrape(i + 1));
    for (let i = 0; i < 3; i++) S.leaves.push(makeLeaf(i + 2));
    for (let i = 0; i < 5; i++) S.stains.push(makeStain(i + 1));
    const c = canvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(12,60,50,.42)'); gr.addColorStop(0.55, 'rgba(12,60,50,.2)'); gr.addColorStop(1, 'rgba(12,60,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    S.shadow = c;
  }

  /** 畫一顆葡萄：r 為半徑；stretch/dir 讓它沿運動方向彈性變形 */
  function grape(g, variant, x, y, r, { rot = 0, stretch = 0, dir = 0, alpha = 1, shadow = 0 } = {}) {
    if (r <= 0.2 || alpha <= 0) return;
    const k = r / GR, st = clamp(stretch, -0.45, 0.45);
    g.save(); g.globalAlpha *= alpha; g.translate(x, y);
    if (shadow) { const q = r * 1.35; g.drawImage(S.shadow, -q, -q + r * shadow, q * 2, q * 2); }
    g.rotate(dir); g.scale(1 + st, 1 - st * 0.8); g.rotate(rot - dir); g.scale(k, k);
    g.drawImage(S.grapes[variant % S.grapes.length], -GW / 2, -GH / 2);
    g.restore();
  }

  /** 角落垂下的葡萄葉 */
  function corner(cv, size, dpr, flip) {
    cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d'), u = cv.width / 100;
    g.scale(u, u);
    if (flip) { g.translate(100, 0); g.scale(-1, 1); }
    const L = S.leaves, o = flip ? 1 : 0;
    vine(g, [[-4, 9], [26, 1], [48, 13], [86, 3]], 2.6, 0.9);
    vine(g, [[4, 7], [15, 24], [6, 44], [17, 66]], 1.9, 0.7);
    tendril(g, 62, 7, 17, 1); tendril(g, 15, 62, 14, 1);
    leafAt(g, L[(1 + o) % 3], 70, 7, 21, -0.5);
    leafAt(g, L[(2 + o) % 3], 13, 47, 26, 0.24);
    leafAt(g, L[o], 25, 9, 38, -0.34, -1);
  }

  /** 把水彩筆觸鋪成元素背景 */
  function dress(el, kind, seed = 1) {
    const w = Math.min(640, el.offsetWidth), h = Math.min(640, el.offsetHeight);
    if (!w || !h) return;
    const round = Math.min(h / 2, kind === 'card' ? 34 : 60), m = kind === 'card' ? 9 : 5;
    const conf = {
      button: { ramp: RAMPS.button, base: 0.4, vary: 0.5, edge: 0.4, edgeR: 5, warp: 3, a0: 1 },
      card: { ramp: RAMPS.paper, base: 0.1, vary: 0.2, edge: 0.95, edgeR: 9, warp: 4, a0: 1 },
      label: { ramp: RAMPS.paper, base: 0.1, vary: 0.2, edge: 0.7, edgeR: 4, warp: 3, a0: 0.96 },
      soft: { ramp: RAMPS.paper, base: 0.42, vary: 0.24, edge: 0.6, edgeR: 4, warp: 3, a0: 1 },
    }[kind];
    const c = wash(w, h, {
      ...conf, seed, freq: 0.014,
      mask(g) {
        const r = Math.max(4, round - m);
        g.beginPath(); g.moveTo(m + r, m);
        g.arcTo(w - m, m, w - m, h - m, r); g.arcTo(w - m, h - m, m, h - m, r);
        g.arcTo(m, h - m, m, m, r); g.arcTo(m, m, w - m, m, r); g.closePath(); g.fill();
      },
    });
    el.style.backgroundImage = `url(${c.toDataURL()})`;
  }

  /** 標題字裡的水彩質感 */
  function textTexture() {
    return wash(420, 220, { ramp: RAMPS.ink, base: 0.4, vary: 0.85, edge: 0, warp: 1, a0: 1, freq: 0.014, seed: 4, mask(g, w, h) { g.fillRect(0, 0, w, h); } }).toDataURL();
  }

  return { S, RAMPS, init, wash, blob, canvas, grape, leafAt, vine, tendril, corner, dress, textTexture, makeFrame, rng, noise, fbm, clamp, smooth, lerp, VINE, VINE_DARK };
})();
