/* game.js：畫面流程、葡萄物理、特效 */
(() => {
  'use strict';
  const { clamp, lerp, smooth } = Paint;
  const $ = (id) => document.getElementById(id);
  const TOTAL = 12, TAU = Math.PI * 2;
  const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEBUG = new URLSearchParams(location.search).has('debug');
  const rand = (a, b) => a + Math.random() * (b - a);

  const video = $('video'), fx = $('fx'), fxc = fx.getContext('2d'), art = $('art'), artc = art.getContext('2d');
  const scene = $('scene'), sceneCtx = scene.getContext('2d'), frame = $('frame'), conf = $('confetti'), confc = conf.getContext('2d'), tap = $('tap');

  let W = 0, H = 0, dpr = 1;
  let box = { x: 0, y: 0, w: 0, h: 0 };   // 鏡頭畫面在舞台上的位置
  let screen = 'cover', mode = 'camera';   // mode：camera 或 tap
  let session = 0, stream = null;

  // =====================================================================
  // 葡萄串
  // =====================================================================
  const LAYOUT = [[-1, 0], [0.95, 0.08], [-2.75, 1.5], [-0.92, 1.62], [0.98, 1.55], [2.8, 1.45], [-1.92, 3.12], [0.03, 3.2], [1.95, 3.08], [-0.98, 4.72], [0.95, 4.64], [0.02, 6.2]];
  class Bunch {
    constructor(leafy) {
      this.leafy = leafy; this.x = this.y = 0; this.r = 10; this.ang = 0; this.av = 0;
      this.g = LAYOUT.map(([x, y], i) => ({ x, y, v: (i * 7 + 2) % 5, rot: Math.sin(i * 5.1) * 0.22, jx: 0, jy: 0, vx: 0, vy: 0, s: 1, sv: 0, on: true, wait: 0 }));
    }
    get stem() { return this.leafy ? 3.3 : 2.5; }        // 藤到第一排葡萄的距離（以半徑為單位）
    get left() { return this.g.filter((g) => g.on).length; }
    fill(stagger = 0.045) { this.g.forEach((g, i) => { g.on = true; g.s = 0; g.sv = 0; g.wait = 0.1 + i * stagger; }); if (CALM) this.g.forEach((g) => { g.s = 1; g.wait = 0; }); }
    pos(i) {
      const g = this.g[i], c = Math.cos(this.ang), s = Math.sin(this.ang);
      const x = (g.x + g.jx) * this.r, y = (g.y + g.jy + this.stem) * this.r;
      return [this.x + x * c - y * s, this.y + x * s + y * c];
    }
    /** 從最下面開始，摘下一顆 */
    pick() {
      for (let i = TOTAL - 1; i >= 0; i--) if (this.g[i].on) {
        const p = this.pos(i); this.g[i].on = false;
        this.av += rand(-0.7, 0.7);
        this.g.forEach((g) => { g.vy -= rand(1.5, 4); g.vx += rand(-2, 2); });
        return { x: p[0], y: p[1], v: this.g[i].v };
      }
      return null;
    }
    poke(x, y, power = 1) {
      this.g.forEach((g, i) => {
        const p = this.pos(i), dx = (p[0] - x) / this.r, dy = (p[1] - y) / this.r, d = Math.hypot(dx, dy) || 1;
        if (d < 2.6) { const f = (1 - d / 2.6) * 14 * power; g.vx += (dx / d) * f; g.vy += (dy / d) * f; g.sv += f * 0.16; }
      });
      this.av += clamp((this.x - x) / (this.r * 40), -0.12, 0.12) * power;
    }
    update(dt, t) {
      if (!CALM) this.av += Math.sin(t * 0.9) * 0.05 * dt;
      this.av += (-this.ang * 13 - this.av * 1.1) * dt; this.ang += this.av * dt;
      for (const g of this.g) {
        g.vx += (-g.jx * 240 - g.vx * 9) * dt; g.vy += (-g.jy * 240 - g.vy * 9) * dt;
        g.jx += g.vx * dt; g.jy += g.vy * dt;
        if (g.wait > 0) { g.wait -= dt; continue; }
        g.sv += ((1 - g.s) * 210 - g.sv * 13) * dt; g.s += g.sv * dt;
      }
    }
    draw(c) {
      const r = this.r, st = this.stem;
      c.save(); c.translate(this.x, this.y); c.rotate(this.ang); c.scale(r, r);
      Paint.vine(c, [[0, -1], [0.25, st * 0.4], [-0.25, st + 1.4], [0.05, st + 4.6]], 0.42, 0.16);
      c.lineCap = 'round'; c.strokeStyle = Paint.VINE;
      for (const g of this.g) {
        const y0 = Math.max(st * 0.55, g.y + st - 1.25);
        c.lineWidth = 0.15; c.beginPath(); c.moveTo(0, y0);
        c.quadraticCurveTo(g.x * 0.5, y0 + 0.05, g.x + g.jx, g.y + g.jy + st - 0.85); c.stroke();
      }
      if (this.leafy) {
        
        Paint.vine(c, [[0, 0.5], [-0.7, 0.3], [-1.1, 0.5], [-1.5, 0.95]], 0.2, 0.13);
        Paint.vine(c, [[0, 0.7], [0.6, 0.5], [1, 0.6], [1.35, 1]], 0.2, 0.13);
        Paint.leafAt(c, Paint.S.leaves[1], 1.3, 0.95, 2.5, -0.95);
        Paint.leafAt(c, Paint.S.leaves[0], -1.45, 0.9, 3, 0.95, -1);
      }
      c.restore();
      this.g.forEach((g, i) => { if (g.on && g.s > 0.01) { const p = this.pos(i); Paint.grape(c, g.v, p[0], p[1], r * 1.09 * g.s, { rot: g.rot + this.ang }); } });
    }
  }

  const coverBunch = new Bunch(true), stageBunch = new Bunch(false);
  let coverWash = null, numberBlob = null;

  // =====================================================================
  // 版面
  // =====================================================================
  const fit = (c, w, h, k) => { c.width = Math.round(w * k); c.height = Math.round(h * k); };
  let coverTo = null;
  /** 封面葡萄串的大小跟著文字區高度走；now = false 時彈性移動過去 */
  function placeCover(now) {
    if ($('cover').hidden) return;
    const wide = W >= H, b = coverBunch, span = 6.2 + b.stem + 1.3;
    const top = wide ? H : H - $('cover').querySelector('.copy').offsetHeight - 34;
    const r = wide ? Math.min((H * 0.84) / span, W * 0.052) : Math.min((top - 6) / span, W * 0.108);
    coverTo = { r, y: wide ? 0 : Math.max(0, (top - span * r) * 0.35) };
    b.x = wide ? W * 0.7 : W / 2;
    if (now) { b.r = r; b.y = coverTo.y; }
  }
  function layout() {
    const view = $('cover').hidden ? $('stage') : $('cover');
    W = view.clientWidth || innerWidth; H = view.clientHeight || innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    const wide = W >= H, short = wide && H < 560;
    const cs = clamp(Math.min(W * (wide ? 0.19 : 0.36), H * (wide ? 0.34 : 0.22)), 96, 290);
    document.documentElement.style.setProperty('--corner', cs + 'px');
    Paint.corner($('cornerL'), cs, dpr, false); Paint.corner($('cornerR'), cs, dpr, true);
    for (const c of [fx, art, conf, scene]) fit(c, W, H, dpr);
    lastFrame = -1;

    placeCover(true);

    // 鏡頭區
    const top = short ? 26 : wide ? 40 : 58, bottom = short ? 58 : 66, side = short ? W * 0.1 : wide ? Math.max(28, W * 0.045) : 14;
    box = { x: side, y: top, w: W - side * 2, h: H - top - bottom };
    if (box.w / box.h > 1.9) { const w = box.h * 1.9; box.x = (W - w) / 2; box.w = w; }
    Object.assign(video.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    const band = clamp(Math.min(box.w, box.h) * 0.085, 22, 62);
    const f = Paint.makeFrame(W, H, { x: box.x + 5, y: box.y + 5, w: box.w - 10, h: box.h - 10 }, band);
    frame.width = f.width; frame.height = f.height; frame.getContext('2d').drawImage(f, 0, 0);

    stageBunch.r = clamp(Math.min(W * 0.034, H * 0.0185), 9, 19);
    stageBunch.x = W / 2; stageBunch.y = -2;
    const low = (6.2 + stageBunch.stem + 1.3) * stageBunch.r;
    document.documentElement.style.setProperty('--hud-top', (short ? 30 : low + 4) + 'px');
    if (mode === 'tap') Sheep.paint();
    paintUI();
  }
  function dress(el, kind, seed) { if (el.offsetWidth) { Paint.dress(el, kind, seed); el.classList.add('painted'); } }
  function paintUI() {
    if (screen === 'cover') { if (!$('start').hidden) dress($('start'), 'button', 2); } else dress($('hud'), 'label', 3);
    if (screen === 'end') { dress($('card'), 'card', 5); dress($('again'), 'button', 7); dress($('home'), 'soft', 8); }
    if (!$('paused').hidden) dress($('paused'), 'card', 6);
    if (!$('toast').hidden) dress($('toast'), 'card', 9);
  }

  // =====================================================================
  // 嘴巴：鏡頭與「點葡萄」模式共用同一種資料
  // { cx, cy, w, gap, ang, outer[], inner[], open }，座標都是舞台上的 CSS px
  // =====================================================================
  let mouth = null;        // 目前的嘴巴；null 代表看不到臉
  let lostFor = 0, openScore = 0, isOpen = false, lastFrame = -1, nextDetect = 0, failures = 0;

  // 影像是 object-fit: cover 並左右鏡像，這裡用同一套換算，葡萄才會對準
  function cover() {
    const vw = video.videoWidth, vh = video.videoHeight, s = Math.max(box.w / vw, box.h / vh);
    return { vw, vh, s, ox: (box.w - vw * s) / 2, oy: (box.h - vh * s) / 2 };
  }
  // 把送去偵測的同一格影像畫到畫布上（video 元素藏在下面）。
  // 這樣就算裝置慢，畫面和葡萄也一定來自同一瞬間，不會錯位。
  function paintFrame() {
    const v = cover(), g = sceneCtx;
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
    g.translate(box.x + box.w - v.ox, box.y + v.oy); g.scale(-v.s, v.s);
    g.drawImage(video, 0, 0, v.vw, v.vh); g.restore();
  }
  function readCamera(now, dt) {
    if (video.readyState < 2 || !video.videoWidth) { lose(dt); return; }
    if (video.currentTime === lastFrame || now < nextDetect) return;
    lastFrame = video.currentTime;
    paintFrame();
    let raw = null;
    const t0 = performance.now();
    try { raw = Tracker.detect(video); failures = 0; } catch (e) {
      console.warn('[葡萄] 偵測失敗', e);
      if (++failures > 20) { toTap('臉部偵測停止運作'); return; }
    }
    // 慢的裝置把一部分時間讓給動畫
    const cost = performance.now() - t0;
    nextDetect = performance.now() + (cost > 26 ? cost * 0.6 : 0);
    if (!raw) { mouthSeen = false; return; }

    const c = cover();
    const map = (p) => [box.x + box.w - (p.x * c.vw * c.s + c.ox), box.y + p.y * c.vh * c.s + c.oy];
    const top = map(raw.top), bot = map(raw.bottom), a = map(raw.left), b = map(raw.right), brow = map(raw.brow), chin = map(raw.chin);
    const cx = (top[0] + bot[0]) / 2, cy = (top[1] + bot[1]) / 2;
    // 嘴巴完全在畫面外也當成看不到臉
    if (cx < box.x || cx > box.x + box.w || cy < box.y || cy > box.y + box.h) { mouthSeen = false; return; }
    const faceH = Math.hypot(brow[0] - chin[0], brow[1] - chin[1]);
    const w = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), faceH * 0.24), gap = Math.hypot(top[0] - bot[0], top[1] - bot[1]);
    // 張嘴分數 = jawOpen 與嘴唇間距各半；開合用不同門檻，避免在邊界抖動
    const lips = clamp((gap / w - 0.05) / 0.36), jaw = raw.jaw === null ? lips : clamp((raw.jaw - 0.05) / 0.42);
    openScore = lerp(openScore, (lips + jaw) / 2, 0.7);
    isOpen = isOpen ? openScore > 0.3 : openScore > 0.5;
    mouthSeen = true;
    mouth = { cx, cy, w, gap, faceH, ang: Math.atan2(a[1] - b[1], a[0] - b[0]), outer: raw.outer.map(map), inner: raw.inner.map(map), open: isOpen, topY: Math.min(top[1], bot[1]) };
  }
  let mouthSeen = false;
  function lose() { mouthSeen = false; }

  // =====================================================================
  // 小羊：「點葡萄來吃」模式裡負責張嘴的主角
  // =====================================================================
  const Sheep = {
    sprite: null, open: 0, want: 0, blink: 2, cx: 0, cy: 0, k: 1,
    paint() {
      const S = 520;
      if (!this.sprite) {
        const wool = Paint.wash(S, S, {
          ramp: Paint.RAMPS.wool, seed: 3, base: 0.3, vary: 0.34, edge: 0.55, edgeR: 9, warp: 5, a0: 1, freq: 0.012,
          mask(g) {
            for (let i = 0; i < 13; i++) { const a = (i / 13) * TAU; g.beginPath(); g.arc(S / 2 + Math.cos(a) * 158, 236 + Math.sin(a) * 146, 62, 0, 7); g.fill(); }
            g.beginPath(); g.arc(S / 2, 236, 170, 0, 7); g.fill();
          },
        });
        const face = Paint.wash(S, S, {
          ramp: Paint.RAMPS.skin, seed: 6, base: 0.22, vary: 0.3, edge: 0.5, edgeR: 7, warp: 4, a0: 1, freq: 0.01,
          mask(g) {
            for (const s of [-1, 1]) { g.save(); g.translate(S / 2 + s * 150, 232); g.rotate(s * 0.42); g.beginPath(); g.ellipse(s * 26, 0, 58, 27, 0, 0, 7); g.fill(); g.restore(); }
            g.beginPath(); g.ellipse(S / 2, 288, 124, 140, 0, 0, 7); g.fill();
          },
        });
        const cheek = Paint.wash(S, S, { ramp: Paint.RAMPS.blush, seed: 8, base: 0.4, vary: 0.4, edge: 0.1, warp: 5, a0: 0.55, mask(g) { for (const s of [-1, 1]) Paint.blob(g, S / 2 + s * 76, 306, 25, 3 + s, 0.2); } });
        const curl = Paint.wash(S, S, { ramp: Paint.RAMPS.wool, seed: 9, base: 0.26, vary: 0.3, edge: 0.6, edgeR: 6, warp: 4, a0: 1, mask(g) { for (const [x, y, r] of [[-58, 158, 40], [0, 140, 48], [58, 158, 40], [-26, 178, 34], [30, 178, 34]]) { g.beginPath(); g.arc(S / 2 + x, y, r, 0, 7); g.fill(); } } });
        this.sprite = Paint.canvas(S, S);
        const g = this.sprite.getContext('2d');
        g.drawImage(wool, 0, 0); g.drawImage(face, 0, 0); g.drawImage(cheek, 0, 0); g.drawImage(curl, 0, 0);
      }
      fit(scene, W, H, dpr);
      const g = sceneCtx; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const back = Paint.wash(300, 300, { ramp: Paint.RAMPS.aqua, seed: 12, base: 0.2, vary: 0.4, edge: 0, warp: 1, a0: 0.55, freq: 0.012, mask(q) { q.fillRect(0, 0, 300, 300); } });
      g.drawImage(back, box.x, box.y, box.w, box.h);
      const hudLow = stageBunch.r * 11 + (W >= H && H < 560 ? -40 : 34);
      const room = box.y + box.h - hudLow - 16, size = Math.min(room * 1.06, box.w * 0.98, 560);
      this.k = size / S; this.cx = W / 2; this.cy = hudLow + (room - size) * 0.62 + size / 2;
    },
    at(x, y) { return [this.cx + (x - 260) * this.k, this.cy + (y - 260) * this.k]; },
    update(dt, t) {
      this.open += (this.want - this.open) * (1 - Math.exp(-dt * 24));
      this.blink -= dt; if (this.blink < -0.13) this.blink = rand(1.8, 4.5);
      const bob = CALM ? 0 : Math.sin(t * 1.7) * 3 * this.k;
      this.bob = bob;
      const o = clamp(this.open), [cx, y0] = this.at(260, 352), cy = y0 + bob + o * 10 * this.k;
      const w = lerp(64, 58, o) * this.k, gap = o * 52 * this.k, lip = 11 * this.k, inner = [], outer = [];
      for (let i = 0; i < 40; i++) {
        const a = Math.PI - (i / 40) * TAU, X = Math.cos(a), Y = Math.sin(a), smile = X * X * -7 * this.k * (1 - o * 0.7);
        inner.push([cx + X * w * 0.5, cy + Y * gap * 0.5 + smile]);
        const cupid = Y < 0 ? 1 - 0.3 * Math.exp(-X * X * 22) : 1.15;
        outer.push([cx + X * (w * 0.5 + lip * 0.75), cy + Y * (gap * 0.5 + lip * cupid) + smile]);
      }
      mouth = { cx, cy, w, gap, faceH: 280 * this.k, ang: 0, inner, outer, open: this.want > 0.5 && o > 0.6, topY: cy - gap / 2 };
      mouthSeen = true;
    },
    draw(c, t) {
      const s = 520 * this.k, chew = this.chew > 0 ? Math.sin(t * 30) * 0.012 : 0;
      c.save(); c.translate(this.cx, this.cy + this.bob); c.scale(1 + chew, 1 - chew); c.drawImage(this.sprite, -s / 2, -s / 2, s, s); c.restore();
      c.strokeStyle = '#3c4f48'; c.lineCap = 'round'; c.lineWidth = 6.5 * this.k;
      for (const side of [-1, 1]) {
        const [x, y0] = this.at(260 + side * 56, 262), y = y0 + this.bob;
        if (this.blink < 0 || this.chew > 0) { c.beginPath(); c.arc(x, y + 6 * this.k, 13 * this.k, Math.PI * 1.12, Math.PI * 1.88); c.stroke(); }
        else {
          c.fillStyle = '#3c4f48'; c.beginPath(); c.ellipse(x, y, 10 * this.k, 13 * this.k, 0, 0, 7); c.fill();
          c.fillStyle = '#fff'; c.beginPath(); c.arc(x - 3 * this.k, y - 5 * this.k, 4 * this.k, 0, 7); c.fill();
        }
      }
    },
  };

  // =====================================================================
  // 嘴唇染綠
  // =====================================================================
  const lipA = document.createElement('canvas'), lipM = document.createElement('canvas');
  let tint = 0;
  function tracePoly(c, pts) {
    // 中點平滑，讓唇線圓潤
    const n = pts.length;
    c.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; c.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); }
    c.closePath();
  }
  function drawLips(c) {
    const m = mouth;
    if (mode === 'tap') {
      const mix = (a, b) => a.map((v, i) => Math.round(lerp(v, b[i], tint)));
      if (m.gap > 1) { c.fillStyle = '#7c3b41'; c.beginPath(); tracePoly(c, m.inner); c.fill(); }
      c.fillStyle = `rgb(${mix([232, 134, 128], [70, 168, 118])})`;
      c.beginPath(); tracePoly(c, m.outer); if (m.gap > 1) tracePoly(c, m.inner); c.fill('evenodd');
      c.strokeStyle = `rgba(${mix([176, 78, 84], [23, 105, 90])},.75)`; c.lineWidth = Math.max(1, 2.4 * Sheep.k);
      c.beginPath(); tracePoly(c, m.inner); c.stroke();
      return;
    }
    if (tint < 0.01) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [x, y] of m.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = 10; x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const w = Math.ceil((x1 - x0) * dpr), h = Math.ceil((y1 - y0) * dpr);
    if (w < 4 || h < 4 || w > 2400) return;
    if (lipA.width < w || lipA.height < h) { lipA.width = lipM.width = Math.max(w, lipA.width); lipA.height = lipM.height = Math.max(h, lipA.height); }
    const a = lipA.getContext('2d'), k = lipM.getContext('2d');
    // 取出嘴唇那一小塊影像，用「顏色」混合換成綠色，保留原本的明暗與唇紋
    a.setTransform(1, 0, 0, 1, 0, 0); a.globalCompositeOperation = 'source-over'; a.globalAlpha = 1; a.clearRect(0, 0, lipA.width, lipA.height);
    a.drawImage(scene, -x0 * dpr, -y0 * dpr);
    a.globalCompositeOperation = 'color'; a.fillStyle = '#3fae78'; a.fillRect(0, 0, w, h);
    a.globalCompositeOperation = 'soft-light'; a.fillStyle = '#7fe08f'; a.globalAlpha = 0.6; a.fillRect(0, 0, w, h);
    // 柔邊遮罩
    k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, lipM.width, lipM.height);
    k.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
    k.shadowColor = '#000'; k.shadowBlur = Math.max(3, m.w * 0.05) * dpr; k.fillStyle = '#000';
    k.beginPath(); tracePoly(k, m.outer); tracePoly(k, m.inner); k.fill('evenodd');
    a.globalAlpha = 1; a.globalCompositeOperation = 'destination-in'; a.drawImage(lipM, 0, 0);
    c.save(); c.globalAlpha = tint * 0.92; c.drawImage(lipA, 0, 0, w, h, x0, y0, w / dpr, h / dpr); c.restore();
  }

  // =====================================================================
  // 果汁與果漬
  // =====================================================================
  let drops = [], stains = [];
  const JUICE = ['#d8f3a0', '#a9e08c', '#7fd19a', '#4fb98f', '#c6ee90'];
  function splash(x, y, r) {
    const n = CALM ? 14 : 46;
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), v = rand(3, 17) * r * (i % 5 === 0 ? 1.25 : 1);
      drops.push({ x: x + Math.cos(a) * r * 0.4, y: y + Math.sin(a) * r * 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v - r * 5, r: r * rand(0.05, 0.2), c: JUICE[i % JUICE.length], life: rand(0.55, 1.15), age: 0, stick: i % 7 === 0 });
    }
    // 果漬落在嘴巴兩側，不蓋住臉
    const side = stains.length % 2 ? 1 : -1, big = Math.min(box.w, box.h);
    const sx = clamp(x + side * rand(0.24, 0.42) * big, box.x + big * 0.12, box.x + box.w - big * 0.12);
    const sy = clamp(y + rand(-0.34, 0.24) * big, box.y + big * 0.16, box.y + box.h - big * 0.12);
    stains.push({ x: sx, y: sy, s: big * rand(0.36, 0.5), rot: rand(0, TAU), i: Math.random() * 5 | 0, age: 0, life: 9 });
    stains.push({ x, y: y + r * 0.6, s: r * 5.4, rot: rand(0, TAU), i: Math.random() * 5 | 0, age: 0, life: 2.2, soft: 0.55 });
  }
  function updateFx(dt) {
    for (const d of drops) {
      d.age += dt; d.vy += 1500 * dt; const k = Math.exp(-dt * 1.7); d.vx *= k; d.vy *= k; d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.stick && d.age > 0.34) { stains.push({ x: d.x, y: d.y, s: d.r * 9, rot: rand(0, TAU), i: Math.random() * 5 | 0, age: 0, life: rand(4, 7) }); d.age = 9; }
    }
    drops = drops.filter((d) => d.age < d.life);
    for (const s of stains) s.age += dt;
    stains = stains.filter((s) => s.age < s.life);
    if (stains.length > 60) stains.splice(0, stains.length - 60);
  }
  function drawStains(c) {
    for (const s of stains) {
      // 先彈開，再緩緩暈開並淡出
      const p = Math.min(1, s.age / 0.38), el = 1 - Math.pow(2, -9 * p) * Math.cos(p * 9), size = s.s * el * (1 + s.age * 0.012);
      c.save(); c.globalAlpha = (s.soft || 0.92) * (1 - smooth(s.life * 0.3, s.life, s.age)); c.translate(s.x, s.y); c.rotate(s.rot);
      c.drawImage(Paint.S.stains[s.i], -size / 2, -size / 2, size, size); c.restore();
    }
  }
  function drawDrops(c) {
    for (const d of drops) {
      const sp = Math.hypot(d.vx, d.vy), st = Math.min(1.5, sp / 620), fade = 1 - smooth(0.65, 1, d.age / d.life), r = d.r * (0.5 + fade * 0.5);
      c.save(); c.globalAlpha = fade; c.translate(d.x, d.y); c.rotate(Math.atan2(d.vy, d.vx));
      c.fillStyle = d.c; c.beginPath(); c.moveTo(r, 0); c.bezierCurveTo(r, r * 1.25, -r * 0.6, r, -r * (1 + st * 2.2), 0); c.bezierCurveTo(-r * 0.6, -r, r, -r * 1.25, r, 0); c.fill();
      c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.arc(r * 0.25, -r * 0.3, r * 0.26, 0, 7); c.fill();
      c.restore();
    }
  }

  // =====================================================================
  // 遊戲流程
  // phase：idle → count → gap → drop → hover → enter → mouth → gap … → done
  // =====================================================================
  const G = { phase: 'idle', t: 0, eaten: 0, armed: false, grape: null, count: 0, paused: false, tapped: false };
  const setPhase = (p) => { G.phase = p; G.t = 0; };

  function startRound() {
    G.eaten = 0; G.grape = null; G.armed = false; G.paused = false; G.tapped = false; G.count = 4; tint = 0; drops = []; stains = []; Sheep.want = 0;
    lostFor = 0; mouthSeen = true; isOpen = false; openScore = 0;
    $('eaten').textContent = '0'; $('paused').hidden = true; $('end').hidden = true;
    stageBunch.fill(); show('stage'); hint(''); setPhase('count'); G.t = -0.7;
  }
  function hint(s) { if ($('hint').textContent !== s) $('hint').textContent = s; }
  function restartAnim(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  function release() {
    const p = stageBunch.pick(); if (!p) return;
    G.grape = { x: p.x, y: p.y, vx: rand(-40, 40), vy: 30, r: stageBunch.r * 1.09, v: p.v, rv: 0, spin: 0 };
    G.tapped = false; Sound.drop(); setPhase('drop');
  }
  function eat() {
    const m = mouth, r = grapeR(m);
    G.eaten++; Sound.bite(G.eaten); splash(m.cx, m.cy, r); G.grape = null; G.armed = false;
    $('eaten').textContent = G.eaten; restartAnim($('eaten'), 'pop');
    if (navigator.vibrate) try { navigator.vibrate(18); } catch (e) { /* 不支援就略過 */ }
    hint(G.eaten === TOTAL ? '12 個願望都許好了！' : `第 ${G.eaten} 個願望，收到！`);
    Sheep.want = 0; Sheep.chew = 0.6; setPhase('gap');
  }
  const grapeR = (m) => clamp(m.w * 0.4, 17, 74);
  function hoverPoint(m) {
    // 停在嘴巴正前方、貼著上唇，隨頭的角度一起偏
    const r = grapeR(m), d = r * 0.78 + m.gap * 0.5;
    return [m.cx + Math.sin(m.ang) * d, m.cy - Math.cos(m.ang) * d];
  }
  function spring(g, tx, ty, k, c, dt) {
    g.vx += ((tx - g.x) * k - g.vx * c) * dt; g.vy += ((ty - g.y) * k - g.vy * c) * dt;
    g.x += g.vx * dt; g.y += g.vy * dt;
  }
  function growTo(g, r, dt, k = 170, c = 15) { g.rv += ((r - g.r) * k - g.rv * c) * dt; g.r = Math.max(2, g.r + g.rv * dt); }

  function updateGame(dt, t) {
    // ---- 看不到臉就暫停 ----
    lostFor = mode === 'tap' || mouthSeen ? 0 : lostFor + dt;
    if (mode === 'camera' && G.phase !== 'idle' && G.phase !== 'done') {
      const p = lostFor > 0.45 && G.phase !== 'count';
      if (p !== G.paused) {
        G.paused = p; $('paused').hidden = !p;
        if (p) {
          dress($('paused'), 'card', 6); hint('');
          isOpen = false; openScore = 0; G.armed = false;             // 回來後要重新張嘴
          if (G.phase === 'enter' || G.phase === 'mouth') setPhase('hover');
        }
      }
    }
    if (G.paused) { if (G.grape) G.grape.y += Math.sin(t * 3) * 0.12; return; }

    G.t += dt; tint += (G.eaten / TOTAL - tint) * (1 - Math.exp(-dt * 2.2));
    if (Sheep.chew > 0) Sheep.chew -= dt;
    const m = mouth, g = G.grape;
    if (m && !m.open) G.armed = true;       // 看過閉嘴，才能接受下一次張嘴

    switch (G.phase) {
      case 'count':
        if (G.t >= 0 && G.count > 0 && G.t >= (4 - G.count) * 0.95) {
          G.count--;
          const n = $('number');
          if (G.count > 0) { n.textContent = G.count; restartAnim(n, 'on'); Sound.tick(G.count); } else { n.classList.remove('on'); Sound.go(); setPhase('gap'); G.t = 0.35; }
        }
        break;
      case 'gap':
        if (G.t > (G.eaten ? 0.85 : 0.6)) { if (G.eaten >= TOTAL) { setPhase('done'); finish(); } else if (m) release(); }
        break;
      case 'drop': {
        if (!m) break;
        const [tx, ty] = hoverPoint(m);
        if (G.t < 0.16) { g.vy += 1500 * dt; g.y += g.vy * dt; g.x += g.vx * dt; } else { spring(g, tx, ty, 74, 10.5, dt); growTo(g, grapeR(m), dt, 70, 11); }
        hint(mode === 'tap' ? '許好願望，點一下葡萄' : '許好願望，張開嘴巴');
        if (G.t > 0.4 && Math.hypot(tx - g.x, ty - g.y) < g.r * 0.7) setPhase('hover');
        break;
      }
      case 'hover': {
        if (!m) break;
        const [tx, ty] = hoverPoint(m), r = grapeR(m);
        spring(g, tx, ty + (CALM ? 0 : Math.sin(t * 3.4) * r * 0.08), 300, 24, dt); growTo(g, r, dt);
        if (mode === 'tap') { hint('許好願望，點一下葡萄'); Sheep.want = G.tapped ? 1 : 0; if (m.open && G.tapped) setPhase('enter'); break; }
        if (!G.armed) hint('先閉上嘴巴，再張開一次');
        else if (m.open) { G.armed = false; Sound.gulp(); setPhase('enter'); } else hint('許好願望，張開嘴巴');
        break;
      }
      case 'enter': case 'mouth': {
        // 進嘴：縮到能放進嘴巴的大小，並固定在嘴巴中央
        const want = clamp(Math.max(m.gap * 0.62, grapeR(m) * 0.62), 8, grapeR(m)), k = G.phase === 'enter' ? smooth(0, 0.17, G.t) : 1;
        if (G.phase === 'enter') { g.x = lerp(g.x, m.cx, k); g.y = lerp(g.y, m.cy, k); } else { g.x = m.cx; g.y = m.cy; }
        g.vx = g.vy = 0; growTo(g, want, dt, 420, 26);
        if (G.phase === 'enter') { if (G.t >= 0.17) setPhase('mouth'); break; }
        if (mode === 'tap') { if (G.t > 0.13) Sheep.want = 0; if (G.t > 0.2) eat(); break; }
        hint('閉上嘴巴，吃掉它！');
        if (!m.open) eat();
        break;
      }
    }
  }

  function drawGrape(c) {
    const g = G.grape, m = mouth; if (!g) return;
    const inside = G.phase === 'mouth' || (G.phase === 'enter' && G.t > 0.1);
    if (inside && m && m.gap > 4) {
      // 在嘴裡時，用內唇線裁切，看起來像被嘴唇含住
      c.save(); c.beginPath(); tracePoly(c, m.inner); c.clip();
      Paint.grape(c, g.v, g.x, g.y, g.r, { rot: m.ang }); c.restore(); return;
    }
    const sp = Math.hypot(g.vx, g.vy);
    Paint.grape(c, g.v, g.x, g.y, g.r, { stretch: G.phase === 'drop' ? Math.min(0.26, sp / 3600) : Math.min(0.14, sp / 5200), dir: Math.atan2(g.vy, g.vx), shadow: 0.2 });
  }

  function drawStage(t) {
    const c = fxc; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (mode === 'tap') Sheep.draw(c, t);
    const seen = mouth && (mode === 'tap' || lostFor < 0.25);
    const under = G.phase === 'enter' || G.phase === 'mouth';
    if (mode === 'tap' && seen) drawLips(c);
    drawStains(c);
    if (under) drawGrape(c);
    if (mode === 'camera' && seen) drawLips(c);
    if (!under) drawGrape(c);
    drawDrops(c); stageBunch.draw(c);
    if (G.phase === 'count' && G.count > 0 && G.count < 4) {
      const s = W >= H && H < 560 ? 236 : Math.min(360, W * 0.78); c.save(); c.globalAlpha = 0.93; c.translate(W / 2, H * (W >= H && H < 560 ? 0.56 : 0.52)); c.drawImage(numberBlob, -s / 2, -s / 2, s, s); c.restore();
    }
    if (DEBUG && mouth) {
      c.strokeStyle = '#f0f'; c.lineWidth = 1; c.beginPath(); mouth.outer.forEach((p) => c.lineTo(p[0], p[1])); c.closePath(); c.moveTo(mouth.cx - 12, mouth.cy); c.lineTo(mouth.cx + 12, mouth.cy); c.moveTo(mouth.cx, mouth.cy - 12); c.lineTo(mouth.cx, mouth.cy + 12); c.stroke();
      c.fillStyle = '#000'; c.font = '14px monospace'; c.fillText(`${G.phase} open=${openScore.toFixed(2)} ${isOpen} armed=${G.armed}`, box.x + 40, box.y + box.h - 40);
    }
  }

  // =====================================================================
  // 結尾彩帶
  // =====================================================================
  let paper = [], raining = 0;
  const PARTY = ['#3aa583', '#8fd694', '#d3ee8e', '#ffc94d', '#ff8f76', '#7fd0d8', '#fff3c4'];
  function burst() {
    const n = CALM ? 30 : Math.round(clamp(W * H / 6500, 90, 190));
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1, a = rand(0.25, 1.15), v = rand(0.55, 1.35) * Math.sqrt(H) * 40;
      addPaper(s > 0 ? -10 : W + 10, H * rand(0.62, 0.86), Math.cos(a) * v * s * Math.min(1, W / H + 0.25), -Math.sin(a) * v, i);
    }
    raining = CALM ? 0 : 4.5;
  }
  function addPaper(x, y, vx, vy, i) {
    paper.push({ x, y, vx, vy, k: i % 6 === 0 ? 'ribbon' : i % 6 === 1 ? 'leaf' : i % 6 === 2 ? 'dot' : 'flake', c: PARTY[Math.random() * PARTY.length | 0], s: rand(7, 14), rot: rand(0, TAU), vr: rand(-5, 5), f: rand(0, TAU), vf: rand(5, 12), w: rand(0, TAU) });
  }
  function drawConfetti(dt, t) {
    if (!paper.length && raining <= 0) return;
    const c = confc; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    if (raining > 0) { raining -= dt; if (Math.random() < dt * W / 22) addPaper(rand(0, W), -20, rand(-40, 40), rand(20, 120), Math.random() * 60 | 0); }
    for (const p of paper) {
      p.vy += 620 * dt; const k = Math.exp(-dt * (p.k === 'ribbon' ? 2.3 : 2.7)); p.vx = p.vx * k + Math.sin(t * 2.2 + p.w) * 60 * dt; p.vy *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.f += p.vf * dt;
      c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = c.strokeStyle = p.c;
      const flip = Math.cos(p.f);
      if (p.k === 'ribbon') {
        c.rotate(-p.rot * 0.8); c.lineWidth = p.s * 0.42; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath();
        for (let i = 0; i <= 22; i++) c.lineTo(Math.sin(i * 0.62 + p.f * 0.6) * p.s * 0.85, i * p.s * 0.32 - p.s * 3.4); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth *= 0.3; c.stroke();
      } else if (p.k === 'leaf') { c.scale(Math.abs(flip) * 0.7 + 0.3, 1); Paint.leafAt(c, Paint.S.leaves[0], 0, 0, p.s * 1.25, 0); } else if (p.k === 'dot') { Paint.grape(c, 1, 0, 0, p.s * 0.62); } else {
        c.scale(1, flip); c.beginPath(); c.moveTo(-p.s * 0.6, -p.s * 0.42); c.quadraticCurveTo(0, -p.s * 0.62, p.s * 0.6, -p.s * 0.36); c.lineTo(p.s * 0.55, p.s * 0.42); c.quadraticCurveTo(0, p.s * 0.2, -p.s * 0.58, p.s * 0.4); c.closePath(); c.fill();
        if (flip < 0) { c.fillStyle = 'rgba(20,80,70,.18)'; c.fill(); }
      }
      c.restore();
    }
    paper = paper.filter((p) => p.y < H + 60);
    if (!paper.length && raining <= 0) c.clearRect(0, 0, W, H);
  }
  function finish() {
    const d = new Date();
    $('year').textContent = d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear();
    tap.hidden = true; $('end').hidden = false; show('end'); Sound.finale(); burst(); setTimeout(() => { if (screen === 'end') $('again').focus({ preventScroll: true }); }, 900);
  }

  // =====================================================================
  // 畫面切換、鏡頭、降級
  // =====================================================================
  function show(s) {
    screen = s; document.body.dataset.screen = s;
    $('cover').hidden = s !== 'cover'; $('stage').hidden = s === 'cover';
    document.body.classList.toggle('tapmode', mode === 'tap');
    tap.hidden = !(mode === 'tap' && s === 'stage');
    paintUI();
  }
  let toastId = 0;
  function toast(text) {
    const el = $('toast'); el.textContent = text; el.classList.remove('painted'); el.hidden = false; dress(el, 'card', 9);
    clearTimeout(toastId); toastId = setTimeout(() => { el.hidden = true; }, 3400);
  }
  function stopCamera() {
    if (stream) stream.getTracks().forEach((k) => { k.onended = null; k.stop(); });
    stream = null; video.srcObject = null; lastFrame = -1;
    sceneCtx.setTransform(1, 0, 0, 1, 0, 0); sceneCtx.clearRect(0, 0, scene.width, scene.height);
  }
  const CAMERA_ERR = {
    NotAllowedError: '沒有取得鏡頭權限', SecurityError: '沒有取得鏡頭權限', NotFoundError: '找不到鏡頭', OverconstrainedError: '找不到合適的鏡頭',
    NotReadableError: '鏡頭正被其他程式使用', AbortError: '鏡頭無法啟動',
  };
  async function openCamera(id) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error(), { say: '這個瀏覽器或網址不能使用鏡頭' });
    let s;
    try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); } catch (e) { throw Object.assign(e, { say: CAMERA_ERR[e.name] || '鏡頭無法啟動' }); }
    if (id !== session) { s.getTracks().forEach((k) => k.stop()); return; }
    stream = s; video.srcObject = s; video.muted = true;
    s.getVideoTracks()[0].onended = () => { if (mode === 'camera' && screen !== 'cover') toTap('鏡頭中斷了'); };
    await video.play().catch(() => {});
  }

  let progress = 0, camOk = false;
  function loadingText() {
    const pct = Math.round(progress * 100);
    $('dots').setAttribute('aria-valuenow', pct);
    $('loadText').textContent = !camOk ? (progress >= 1 ? '葡萄準備好了，請允許使用鏡頭' : `請允許使用鏡頭，葡萄採收中 ${pct}%`) : progress < 0.97 ? `葡萄採收中 ${pct}%` : '正在擦亮葡萄…';
  }
  function setLoading(on) { $('start').hidden = on; $('loading').hidden = !on; if (on) fit($('dots'), 300, 32, dpr); else paintUI(); placeCover(false); }

  async function begin() {
    const id = ++session;
    Sound.unlock(); mode = 'camera'; progress = 0; camOk = false; failures = 0;
    setLoading(true); loadingText(); placeCover(false);
    const cam = openCamera(id).then(() => { camOk = true; if (id === session) loadingText(); });
    const model = Tracker.load((p) => { if (id === session) { progress = Math.max(progress, p); loadingText(); } })
      .catch((e) => { throw Object.assign(e, { say: '臉部模型載入失敗' }); });
    model.catch(() => {});
    try {
      await Promise.all([cam, model]);
      if (id !== session) return;
      setLoading(false); startRound();
    } catch (e) { if (id === session) { console.warn('[葡萄] 改用點擊模式', e); toTap(e.say || '鏡頭無法啟動', true); } }
  }

  /** 改成「點葡萄來吃」；遊戲中途切換時保留已經吃掉的數量 */
  function toTap(reason, fresh) {
    const id = ++session, playing = screen === 'stage' && !fresh;
    stopCamera(); mode = 'tap'; mouth = null; G.paused = false; $('paused').hidden = true; lostFor = 0;
    setLoading(false); Sheep.want = 0; Sheep.paint();
    if (playing) { show('stage'); if (G.phase === 'enter' || G.phase === 'mouth') setPhase('hover'); } else if (screen !== 'end') startRound();
    else show('end');
    if (reason) { if (screen === 'stage' && G.phase === 'count') G.t = -2.6; toast(`${reason}，改成點葡萄來吃`); }
    return id;
  }
  function goHome() {
    session++; stopCamera(); mouth = null; G.phase = 'idle'; G.grape = null; G.paused = false; $('number').classList.remove('on'); $('paused').hidden = true; $('end').hidden = true; $('toast').hidden = true; raining = 0; paper = [];
    confc.setTransform(1, 0, 0, 1, 0, 0); confc.clearRect(0, 0, conf.width, conf.height);
    mode = 'camera'; show('cover'); setLoading(false); layout(); coverBunch.fill(); $('start').focus({ preventScroll: true });
  }

  $('start').addEventListener('click', begin);
  $('skip').addEventListener('click', () => { Sound.unlock(); toTap('', true); });
  $('again').addEventListener('click', () => { Sound.unlock(); if (mode === 'camera' && !stream) toTap('鏡頭中斷了', true); else startRound(); });
  $('home').addEventListener('click', goHome);
  $('leave').addEventListener('click', goHome);
  $('mute').addEventListener('click', () => { const m = Sound.toggle(); $('mute').textContent = m ? '聲音關' : '聲音開'; $('mute').setAttribute('aria-pressed', m); });
  tap.addEventListener('click', (e) => {
    if (G.phase !== 'hover' && G.phase !== 'drop') return;
    const g = G.grape, keyboard = e.detail === 0;
    const onGrape = g && Math.hypot(e.clientX - g.x, e.clientY - g.y) < Math.max(48, g.r * 1.7);
    const onBunch = Math.abs(e.clientX - stageBunch.x) < stageBunch.r * 5 && e.clientY < stageBunch.r * 11;
    if (onBunch) stageBunch.poke(e.clientX, e.clientY);
    if ((keyboard || onGrape || onBunch) && !G.tapped) { G.tapped = true; Sound.gulp(); }
  });
  $('cover').addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') coverBunch.poke(e.clientX, e.clientY, 0.12); });
  $('cover').addEventListener('pointerdown', (e) => coverBunch.poke(e.clientX, e.clientY, 1));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && stream) video.play().catch(() => {}); });
  addEventListener('pagehide', stopCamera);
  addEventListener('pageshow', (e) => { if (e.persisted && screen !== 'cover') goHome(); });
  let rs = 0;
  addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(layout, 120); });

  // =====================================================================
  // 主迴圈
  // =====================================================================
  function drawCover(t) {
    const c = artc; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const b = coverBunch, s = b.r * 17; c.globalAlpha = 0.75; c.drawImage(coverWash, b.x - s / 2, b.y + b.r * 6 - s / 2, s, s); c.globalAlpha = 1;
    b.draw(c);
    if (!$('loading').hidden) {
      const d = $('dots').getContext('2d'); d.setTransform(dpr, 0, 0, dpr, 0, 0); d.clearRect(0, 0, 300, 32);
      for (let i = 0; i < TOTAL; i++) {
        const k = clamp(progress * TOTAL - i), hop = k > 0 && k < 1 ? Math.abs(Math.sin(t * 6)) * 4 : 0;
        Paint.grape(d, i, 13 + i * 24.9, 18 - hop, 10.5, { alpha: 0.2 }); if (k > 0) Paint.grape(d, i, 13 + i * 24.9, 18 - hop, 10.5 * (0.35 + 0.65 * k));
      }
    }
  }
  let prev = 0;
  function loop(ms) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.033, (ms - prev) / 1000 || 0.016), real = Math.min(0.2, (ms - prev) / 1000 || 0.016), t = ms / 1000; prev = ms;
    if (screen === 'cover') {
      if (coverTo) { const k = 1 - Math.exp(-dt * 9); coverBunch.r += (coverTo.r - coverBunch.r) * k; coverBunch.y += (coverTo.y - coverBunch.y) * k; }
      coverBunch.update(dt, t); drawCover(t); return; }
    if (mode === 'tap') Sheep.update(dt, t); else if (stream) readCamera(performance.now(), dt);
    // 慢速裝置把一幀拆成幾小步，彈簧才不會爆掉，節奏也維持真實時間
    let left = real; while (left > 1e-4) { const s = Math.min(0.02, left); left -= s; updateGame(s, t); stageBunch.update(s, t); updateFx(s); if (screen === 'cover') return; }
    drawStage(t); drawConfetti(dt, t);
  }

  function boot() {
    Paint.init();
    coverWash = Paint.wash(620, 620, { ramp: Paint.RAMPS.aqua, seed: 21, base: 0.12, vary: 0.42, edge: 0.3, edgeR: 22, warp: 9, a0: 0.42, a1: 0.35, freq: 0.007, mask(g) { Paint.blob(g, 310, 310, 210, 7, 0.4, 0.9); Paint.blob(g, 215, 390, 110, 9, 0.35, 1); Paint.blob(g, 425, 215, 100, 4, 0.35, 1); } });
    numberBlob = Paint.wash(380, 380, { ramp: Paint.RAMPS.paper, seed: 14, base: 0.1, vary: 0.22, edge: 0.85, edgeR: 10, warp: 4, a0: 1, mask(g) { Paint.blob(g, 190, 190, 160, 11, 0.14, 1.5); } });
    document.documentElement.style.setProperty('--ink-wash', `url(${Paint.textTexture()})`);
    document.body.classList.add('textured');
    $('stage').hidden = true;
    layout(); coverBunch.fill(0.06); requestAnimationFrame(loop);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
    if (DEBUG) window.grapes = { set tint(v) { tint = v; }, get lost() { return [mouthSeen, lostFor]; }, G, Tracker, get mouth() { return mouth; }, get mode() { return mode; }, get box() { return box; }, get tint() { return tint; }, get score() { return openScore; }, stageBunch };
  }
  boot();
})();
