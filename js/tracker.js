/*
 * tracker.js：載入 MediaPipe Face Landmarker，從影像中讀出嘴巴的位置與開合。
 * 影像只交給瀏覽器裡的 WebAssembly 計算，沒有任何上傳。
 *
 * 版本固定在 0.10.35：檢查過的 1.4.0 和 1.5.0 會把使用統計傳回 Google，這一版沒有。
 */
const Tracker = (() => {
  'use strict';
  const VERSION = '0.10.35';
  // 依序嘗試，前一個失敗就換下一個
  const LIBS = [
    `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`,
    `https://unpkg.com/@mediapipe/tasks-vision@${VERSION}`,
  ];
  const MODELS = [
    'models/face_landmarker.task',
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  ];
  const WASM_SIZE = 11153617, MODEL_SIZE = 3758596, STALL = 20000;

  const OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
  const INNER = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];

  let landmarker = null, loading = null, lastTs = 0;

  const withTimeout = (p, ms) => new Promise((ok, no) => {
    const id = setTimeout(() => no(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(id); ok(v); }, (e) => { clearTimeout(id); no(e); });
  });

  // 邊下載邊回報進度；超過 STALL 毫秒沒有新資料就放棄
  async function download(url, onBytes) {
    const ctl = new AbortController();
    let dog = setTimeout(() => ctl.abort(), STALL);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer());
      const reader = res.body.getReader(), parts = [];
      let n = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(dog); dog = setTimeout(() => ctl.abort(), STALL);
        parts.push(value); n += value.length; onBytes(n);
      }
      const all = new Uint8Array(n);
      let o = 0;
      for (const p of parts) { all.set(p, o); o += p.length; }
      return all;
    } finally { clearTimeout(dog); }
  }

  async function firstOf(list, fn) {
    let err;
    for (const item of list) { try { return await fn(item); } catch (e) { err = e; console.warn('[葡萄] 來源失敗，改用下一個：', item, e); } }
    throw err;
  }

  async function boot(onProgress) {
    let a = 0, b = 0;
    const report = () => onProgress(Math.min(0.97, (a + b) / (WASM_SIZE + MODEL_SIZE)));
    const libP = firstOf(LIBS, async (base) => {
      const lib = await withTimeout(import(`${base}/vision_bundle.mjs`), STALL);
      const files = await lib.FilesetResolver.forVisionTasks(`${base}/wasm`);
      const wasm = await download(files.wasmBinaryPath, (n) => { a = n; report(); });
      files.wasmBinaryPath = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      return { lib, files };
    });
    const modelP = firstOf(MODELS, async (url) => {
      const buf = await download(url, (n) => { b = n; report(); });
      if (buf.length < 1e6) throw new Error('模型檔案不完整');
      return buf;
    });
    const [{ lib, files }, model] = await Promise.all([libP, modelP]);

    // Safari 的 GPU 路徑不穩定，直接用 CPU；其他瀏覽器先試 GPU，失敗再退回 CPU
    const ua = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(ua) || (/Safari/.test(ua) && !/Chrome|Chromium|Android/.test(ua));
    const made = await firstOf(apple ? ['CPU'] : ['GPU', 'CPU'], async (delegate) => {
      const lm = await withTimeout(lib.FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: model.slice(), delegate },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
      }), 30000);
      // 先空跑一次，讓第一次推論的延遲發生在載入階段
      const c = document.createElement('canvas'); c.width = c.height = 128;
      c.getContext('2d').fillRect(0, 0, 128, 128);
      try { lm.detectForVideo(c, (lastTs = Math.max(lastTs + 1, performance.now()))); } catch (e) { lm.close(); throw e; }
      return lm;
    });
    URL.revokeObjectURL(files.wasmBinaryPath);
    onProgress(1);
    return made;
  }

  function load(onProgress) {
    if (landmarker) { onProgress(1); return Promise.resolve(); }
    load.report = onProgress;
    if (!loading) {
      loading = boot((p) => load.report(p)).then((l) => { landmarker = l; }, (e) => { loading = null; throw e; });
    }
    return loading;
  }

  /** 回傳正規化座標（0–1，未鏡像）的嘴巴資料；沒有臉時回傳 null */
  function detect(video) {
    lastTs = Math.max(lastTs + 1, performance.now());
    const res = landmarker.detectForVideo(video, lastTs);
    const pts = res.faceLandmarks && res.faceLandmarks[0];
    if (!pts) return null;
    const cat = res.faceBlendshapes && res.faceBlendshapes[0] && res.faceBlendshapes[0].categories.find((c) => c.categoryName === 'jawOpen');
    return {
      jaw: cat ? cat.score : null,
      outer: OUTER.map((i) => pts[i]), inner: INNER.map((i) => pts[i]),
      top: pts[13], bottom: pts[14], left: pts[78], right: pts[308], brow: pts[10], chin: pts[152],
    };
  }

  return { load, detect, get ready() { return !!landmarker; } };
})();
