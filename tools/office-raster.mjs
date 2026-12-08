// TEMP verification tool (not part of the plugin): rasterises the office scene with a
// minimal software 2D-canvas backend so the composition can be inspected as PNG.
import fs from 'node:fs';
import vm from 'node:vm';
import zlib from 'node:zlib';
import path from 'node:path';

const ROOT = '/Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office';
const OUT = '/tmp';

function parseColor(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!s) return null;
  if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length === 4) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    if (h.length !== 6 && h.length !== 8) return null;
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    if ([r, g, b, a].some((v) => !Number.isFinite(v))) return null;
    return [r, g, b, a];
  }
  const m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (!m) return null;
  const parts = m[1].split(',').map((x) => parseFloat(x));
  if (parts.length < 3) return null;
  return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
}

function makeFb(w, h) {
  return { w, h, data: new Float32Array(w * h * 3), alpha: new Float32Array(w * h) };
}
function blendPixel(fb, x, y, rgb, a) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= fb.w || y >= fb.h || a <= 0) return;
  const i = (y * fb.w + x) * 3;
  const k = Math.min(1, a);
  fb.data[i] = fb.data[i] * (1 - k) + rgb[0] * k;
  fb.data[i + 1] = fb.data[i + 1] * (1 - k) + rgb[1] * k;
  fb.data[i + 2] = fb.data[i + 2] * (1 - k) + rgb[2] * k;
  fb.alpha[y * fb.w + x] = Math.min(1, fb.alpha[y * fb.w + x] + k);
}

function transformPoint(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function makeCtx(fb, opts = {}) {
  const state = {
    m: [1, 0, 0, 1, 0, 0],
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px monospace',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  };
  const stack = [];
  let subpaths = [];
  let current = null;
  const stats = { fillRect: 0, fillText: 0, drawImage: 0 };

  function fontPx() {
    const m = String(state.font || '').match(/(\d+(?:\.\d+)?)px/);
    return m ? parseFloat(m[1]) : 10;
  }
  function fillPolygon(points, color, alpha) {
    if (points.length < 3) return;
    const p = parseColor(color);
    if (!p) return;
    const a = p[3] * alpha;
    let minY = Infinity, maxY = -Infinity;
    const tpts = points.map(([x, y]) => transformPoint(state.m, x, y));
    for (const [, y] of tpts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    minY = Math.max(0, Math.floor(minY)); maxY = Math.min(fb.h - 1, Math.ceil(maxY));
    for (let y = minY; y <= maxY; y++) {
      const cy = y + 0.5;
      const xs = [];
      for (let i = 0; i < tpts.length; i++) {
        const a1 = tpts[i], b1 = tpts[(i + 1) % tpts.length];
        if ((a1[1] <= cy && b1[1] > cy) || (b1[1] <= cy && a1[1] > cy)) {
          xs.push(a1[0] + ((cy - a1[1]) / (b1[1] - a1[1])) * (b1[0] - a1[0]));
        }
      }
      xs.sort((p1, p2) => p1 - p2);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const x0 = Math.max(0, Math.ceil(xs[i] - 0.5));
        const x1 = Math.min(fb.w - 1, Math.floor(xs[i + 1] - 0.5));
        for (let x = x0; x <= x1; x++) blendPixel(fb, x, y, [p[0], p[1], p[2]], a);
      }
    }
  }
  function segments(points, closed) {
    const segs = [];
    for (let i = 0; i + 1 < points.length; i++) segs.push([points[i], points[i + 1]]);
    if (closed && points.length > 2) segs.push([points[points.length - 1], points[0]]);
    return segs;
  }
  function strokePoints(points, closed, color, alpha) {
    const p = parseColor(color);
    if (!p) return;
    const a = p[3] * alpha;
    const lw = Math.max(1, state.lineWidth || 1);
    for (const [a1, b1] of segments(points, closed)) {
      const [x0, y0] = transformPoint(state.m, a1[0], a1[1]);
      const [x1, y1] = transformPoint(state.m, b1[0], b1[1]);
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(len));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = x0 + (x1 - x0) * t;
        const cy = y0 + (y1 - y0) * t;
        const r = lw / 2;
        for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
          for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (dx * dx + dy * dy <= r * r + 0.25) blendPixel(fb, cx + dx, cy + dy, [p[0], p[1], p[2]], a);
          }
        }
      }
    }
  }
  function arcPoints(cx, cy, rx, ry, rot, start, end, acw) {
    const pts = [];
    let delta = end - start;
    if (acw && delta > 0) delta -= Math.PI * 2;
    if (!acw && delta < 0) delta += Math.PI * 2;
    const steps = Math.max(8, Math.ceil(Math.abs(delta) / (Math.PI / 24)));
    for (let i = 0; i <= steps; i++) {
      const ang = start + (delta * i) / steps;
      const x = Math.cos(ang) * rx;
      const y = Math.sin(ang) * ry;
      pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
    }
    return pts;
  }

  const ctx = {
    canvas: opts.canvas,
    __fb: fb,
    __stats: stats,
    save() { stack.push({ ...state, m: state.m.slice() }); },
    restore() { const p = stack.pop(); if (p) Object.assign(state, p); },
    setTransform(a, b, c, d, e, f) { state.m = [a, b, c, d, e, f]; },
    resetTransform() { state.m = [1, 0, 0, 1, 0, 0]; },
    translate(x, y) { state.m[4] += state.m[0] * x + state.m[2] * y; state.m[5] += state.m[1] * x + state.m[3] * y; },
    scale(x, y) { state.m[0] *= x; state.m[1] *= x; state.m[2] *= y; state.m[3] *= y; },
    rotate(r) {
      const [a, b, c, d] = state.m;
      const cs = Math.cos(r), sn = Math.sin(r);
      state.m[0] = a * cs + c * sn; state.m[1] = b * cs + d * sn;
      state.m[2] = -a * sn + c * cs; state.m[3] = -b * sn + d * cs;
    },
    clearRect(x, y, w, h) { fillPolygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], '#000000', 0); },
    fillRect(x, y, w, h) { stats.fillRect++; fillPolygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], state.fillStyle, state.globalAlpha); },
    strokeRect(x, y, w, h) { strokePoints([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, state.strokeStyle, state.globalAlpha); },
    beginPath() { subpaths = []; current = null; },
    closePath() { if (current) current.closed = true; },
    moveTo(x, y) { current = { pts: [[x, y]], closed: false }; subpaths.push(current); },
    lineTo(x, y) { if (!current) { current = { pts: [[x, y]], closed: false }; subpaths.push(current); } else current.pts.push([x, y]); },
    arc(cx, cy, r, start, end, acw) { const pts = arcPoints(cx, cy, r, r, 0, start, end, acw); if (!current) { current = { pts: [], closed: false }; subpaths.push(current); } current.pts.push(...pts); },
    ellipse(cx, cy, rx, ry, rot, start, end, acw) { const pts = arcPoints(cx, cy, rx, ry, rot, start, end, acw); if (!current) { current = { pts: [], closed: false }; subpaths.push(current); } current.pts.push(...pts); },
    rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); },
    fill() { for (const sp of subpaths) fillPolygon(sp.pts, state.fillStyle, state.globalAlpha); },
    stroke() { for (const sp of subpaths) strokePoints(sp.pts, sp.closed, state.strokeStyle, state.globalAlpha); },
    fillText(text, x, y) {
      stats.fillText++;
      const fs = fontPx();
      const str = String(text == null ? '' : text);
      const w = str.length * fs * 0.56;
      let bx = x;
      if (state.textAlign === 'center') bx = x - w / 2;
      else if (state.textAlign === 'right') bx = x - w;
      let by = y - fs * 0.8;
      if (state.textBaseline === 'middle') by = y - fs / 2;
      else if (state.textBaseline === 'top') by = y;
      // per-character blocks: reads as a word, does not hide the art behind it
      const cw = fs * 0.56;
      for (let ci = 0; ci < str.length; ci++) {
        if (str.charAt(ci) === ' ') continue;
        const cx0 = bx + ci * cw + cw * 0.12;
        fillPolygon(
          [[cx0, by + fs * 0.12], [cx0 + cw * 0.7, by + fs * 0.12], [cx0 + cw * 0.7, by + fs * 0.72], [cx0, by + fs * 0.72]],
          state.fillStyle,
          state.globalAlpha * 0.62
        );
      }
    },
    strokeText() {},
    measureText(text) { return { width: String(text == null ? '' : text).length * fontPx() * 0.56 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createPattern() { return null; },
    drawImage(img, dx, dy, dw, dh) {
      stats.drawImage++;
      if (!img || !img.__fb) return;
      const src = img.__fb;
      const sw = src.w, sh = src.h;
      dw = dw === undefined ? sw : dw;
      dh = dh === undefined ? sh : dh;
      const [x0, y0] = transformPoint(state.m, dx, dy);
      const [x1, y1] = transformPoint(state.m, dx + dw, dy + dh);
      const minX = Math.max(0, Math.floor(Math.min(x0, x1)));
      const maxX = Math.min(fb.w - 1, Math.ceil(Math.max(x0, x1)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1)));
      const maxY = Math.min(fb.h - 1, Math.ceil(Math.max(y0, y1)));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tx = (x + 0.5 - x0) / (x1 - x0);
          const ty = (y + 0.5 - y0) / (y1 - y0);
          if (tx < 0 || ty < 0 || tx > 1 || ty > 1) continue;
          const sx = Math.min(sw - 1, Math.max(0, Math.floor(tx * sw)));
          const sy = Math.min(sh - 1, Math.max(0, Math.floor(ty * sh)));
          const si = (sy * sw + sx) * 3;
          const alpha = src.alpha[sy * sw + sx] || 1;
          blendPixel(fb, x, y, [src.data[si], src.data[si + 1], src.data[si + 2]], Math.min(1, alpha) * state.globalAlpha);
        }
      }
    },
    getImageData() { return { data: new Uint8ClampedArray(4) }; },
    putImageData() {},
    imageSmoothingEnabled: false,
  };
  for (const key of ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'font', 'textAlign', 'textBaseline']) {
    Object.defineProperty(ctx, key, {
      get() { return state[key]; },
      set(v) { state[key] = v; },
    });
  }
  return ctx;
}

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function writePng(file, fb) {
  const w = fb.w, h = fb.h;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let o = 0;
  for (let y = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      // backdrop where nothing was painted
      const a = fb.alpha[y * w + x];
      const bg = [11, 14, 20];
      for (let c = 0; c < 3; c++) {
        const val = a > 0.001 ? fb.data[i + c] / Math.min(1, a) * Math.min(1, a) + bg[c] * (1 - Math.min(1, a)) : bg[c];
        raw[o++] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  console.log('wrote', file, w + 'x' + h);
}

function installEnv(cssW, cssH) {
  const artFb = makeFb(1280, 760);
  const mainFb = makeFb(cssW, cssH);
  const artCanvas = { width: 1280, height: 760, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 760 }) };
  artCanvas.__fb = artFb;
  artCanvas.getContext = () => makeCtx(artFb, { canvas: artCanvas });
  const mainCanvas = {
    width: cssW, height: cssH, clientWidth: cssW, clientHeight: cssH, style: {},
    getContext: () => mainCtx,
    addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: cssW, height: cssH }),
    setPointerCapture() {}, releasePointerCapture() {},
  };
  const mainCtx = makeCtx(mainFb, { canvas: mainCanvas });
  mainCanvas.__ctx = mainCtx;
  const rafQ = [];
  const doc = {
    hidden: false,
    addEventListener() {}, removeEventListener() {},
    createElement(tag) { return tag === 'canvas' ? Object.assign({}, artCanvasRef()) : { style: {} }; },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    documentElement: { style: {} }, body: { style: {} },
  };
  function artCanvasRef() { return artCanvas; }
  class RO { observe() {} disconnect() {} }
  const win = {
    devicePixelRatio: 1, addEventListener() {}, removeEventListener() {},
    requestAnimationFrame: (cb) => { rafQ.push(cb); return rafQ.length; },
    cancelAnimationFrame() {}, ResizeObserver: RO,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  globalThis.ResizeObserver = RO;
  let clock = 1000;
  return {
    artFb, mainFb, mainCanvas, rafQ,
    runFrames(n) { for (let i = 0; i < n; i++) { const q = rafQ.splice(0, rafQ.length); for (const cb of q) cb(1000 + i * 16); } },
    step(ms) { clock += (ms || 0); const q = rafQ.splice(0, rafQ.length); for (const cb of q) cb(clock); },
    silenceOverlay(mode) {
      const mc = mainCanvas.getContext('2d');
      mc.fillText = function () {};
      mc.arc = function () {};
      if (mode === 'all') {
        for (const name of ['fillRect', 'strokeRect', 'fill', 'stroke', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'ellipse', 'save', 'restore']) {
          mc[name] = function () {};
        }
        mc.setTransform = function () {};
      }
      return this;
    },
  };
}

const env = installEnv(1400, 800);
const modelCode = fs.readFileSync(path.join(ROOT, 'src/office-model.js'), 'utf8');
const sceneCode = fs.readFileSync(path.join(ROOT, 'src/office-scene.js'), 'utf8');
const mockCode = fs.readFileSync(path.join(ROOT, 'harness/mock-data.js'), 'utf8');
vm.runInThisContext(modelCode);
vm.runInThisContext(sceneCode);
vm.runInThisContext(mockCode);
const O = globalThis.__DSH_OFFICE__;
const MOCK = globalThis.DSH_OFFICE_MOCK;


function stripNames(state) {
  return Object.assign({}, state, {
    agents: state.agents.map(function (a) {
      return Object.assign({}, a, { name: '', lastMessage: null });
    }),
  });
}

function renderCleanFull(name, tick, theme) {
  const e = installEnv(1400, 800);
  // overlay text and status dots are drawn on the main (screen-space) context:
  // silence them so the close-up judges only the pixel-art silhouette
  e.silenceOverlay('all');
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes[theme], reducedMotion: false });
  scene.resize();
  scene.setState(stripNames(MOCK.scenarioState(tick)));
  e.runFrames(2);
  writePng(path.join(OUT, name + '.png'), e.mainFb);
  scene.destroy();
}

function render(name, tick, theme, cssW = 1400, cssH = 800) {
  const e = installEnv(cssW, cssH);
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes[theme], reducedMotion: false });
  scene.resize();
  scene.setState(MOCK.scenarioState(tick));
  e.runFrames(2);
  writePng(path.join(OUT, name + '.png'), e.mainFb);
  scene.destroy();
}

function renderProgressive(name, startTick, endTick, theme, cssW = 1400, cssH = 800) {
  const e = installEnv(cssW, cssH);
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes[theme], reducedMotion: false });
  scene.resize();
  scene.setState(MOCK.scenarioState(startTick));
  for (let tick = startTick; tick <= endTick; tick++) {
    scene.setState(MOCK.scenarioState(tick));
    e.runFrames(1);
  }
  writePng(path.join(OUT, name + '.png'), e.mainFb);
  scene.destroy();
}



function cropFb(src, x, y, w, h) {
  const fb = makeFb(w, h);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const sx = x + col; const sy = y + row;
      if (sx < 0 || sy < 0 || sx >= src.w || sy >= src.h) continue;
      const si = (sy * src.w + sx) * 3;
      const di = (row * w + col) * 3;
      fb.data[di] = src.data[si]; fb.data[di + 1] = src.data[si + 1]; fb.data[di + 2] = src.data[si + 2];
      fb.alpha[row * w + col] = src.alpha[sy * src.w + sx];
    }
  }
  return fb;
}
function cropArt(name, fb, cx, cy, wWorld, hWorld, scaleFactor) {
  const w = Math.round(wWorld); const h = Math.round(hWorld);
  const x = Math.round(cx - w / 2); const y = Math.round(cy - h / 2);
  const src = cropFb(fb, x, y, w, h);
  const out = makeFb(w * scaleFactor, h * scaleFactor);
  for (let row = 0; row < out.h; row++) {
    for (let col = 0; col < out.w; col++) {
      const si = ((Math.floor(row / scaleFactor)) * w + Math.floor(col / scaleFactor)) * 3;
      const di = (row * out.w + col) * 3;
      out.data[di] = src.data[si]; out.data[di + 1] = src.data[si + 1]; out.data[di + 2] = src.data[si + 2];
      out.alpha[row * out.w + col] = src.alpha[(Math.floor(row / scaleFactor)) * w + Math.floor(col / scaleFactor)];
    }
  }
  writePng(path.join(OUT, name + '.png'), out);
}

function v2State(tick) { return MOCK.scenarioState(tick); }
function zonesFor(tick) { const st = v2State(tick); return { st: st, L: O.sceneModel.layoutWorld(st.agents), scale: 1400/1280 }; }

function renderV2(name, tick, theme, cssW, cssH) {
  const e = installEnv(cssW || 1400, cssH || 800);
  e.silenceOverlay('all');
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes[theme], reducedMotion: false });
  scene.resize();
  const st = v2State(tick);
  scene.setState(st);
  e.step(0);
  writePng(path.join(OUT, name + '.png'), e.mainFb);
  scene.destroy();
  return { e: e, st: st };
}

// full frames
renderV2('office-v2-light-4', 88, 'light');
renderV2('office-v2-dark-8', 54, 'dark');
renderV2('office-v2-dark-16', 70, 'dark');
renderV2('office-v2-dark-1', 6, 'dark');

// zone crops (3x) from the pure art layer
function zoneCrops(tick, theme) {
  const e = installEnv(1400, 800);
  e.silenceOverlay('all');
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes[theme], reducedMotion: false });
  scene.resize();
  const st = v2State(tick);
  scene.setState(st);
  e.step(0);
  const L = O.sceneModel.layoutWorld(st.agents);
  const cropZone = function (name, r, pad) {
    const p = pad || 10;
    cropArt(name, e.artFb, r.x + r.w / 2, r.y + r.h / 2, r.w + p * 2, r.h + p * 2, 3);
  };
  cropZone('office-v2-zone-kitchen', L.kitchen.rect);
  cropZone('office-v2-zone-meeting', L.meeting.rect);
  cropZone('office-v2-zone-lounge', L.lounge.rect);
  cropZone('office-v2-zone-board', L.board, 16);
  cropZone('office-v2-zone-lead', L.leadOffice.rect);
  scene.destroy();
}
zoneCrops(70, 'dark');

// collision proof: drive real deliveries with A* and collect the trails
(function collisionProof() {
  const e = installEnv(1400, 800);
  e.silenceOverlay('all');
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes.dark, reducedMotion: false });
  scene.resize();
  const base = v2State(70);
  const agents = base.agents.slice(0, 10).map(function (a) { return Object.assign({}, a, { status: 'inactive' }); });
  const state1 = { agents: agents, tasks: [], chat: [], revision: 1 };
  scene.setState(state1);
  const world = O.sceneModel.createWorld(state1, {});
  e.step(0);
  O.sceneModel.stepWorld(world, state1, 0, {});
  const state2 = {
    agents: agents, tasks: [], revision: 2,
    chat: [
      { id: 'c1', senderId: 'agent-1', senderName: 'A1', targetId: 'agent-9', text: 'route one', at: 1 },
      { id: 'c2', senderId: 'agent-3', senderName: 'A3', targetId: 'agent-0', text: 'route two', at: 2 },
      { id: 'c3', senderId: 'agent-6', senderName: 'A6', targetId: 'agent-2', text: 'route three', at: 3 },
    ],
  };
  scene.setState(state2);
  const trails = {};
  const colors = { 'agent-1': '#ffd166', 'agent-3': '#59c2ff', 'agent-6': '#5bd08a' };
  for (const id of Object.keys(colors)) trails[id] = [];
  for (let f = 0; f < 90; f++) {
    e.step(100);
    O.sceneModel.stepWorld(world, state2, 100, {});
    for (const id of Object.keys(colors)) {
      const a = world.byId[id];
      if (a && a.phase === 'walk') trails[id].push([Math.round(a.x), Math.round(a.y)]);
    }
  }
  writePng(path.join(OUT, 'office-v2-collision-base.png'), e.artFb);
  const meta = { scale: 1400 / 1280, ox: (1400 - 1280 * (1400 / 1280)) / 2, oy: 0, trails: trails, colors: colors };
  fs.writeFileSync(path.join(OUT, 'office-v2-collision.json'), JSON.stringify(meta));
  scene.destroy();
})();

// ambient pair 0.5 s apart
(function ambientPair() {
  const e = installEnv(1400, 800);
  e.silenceOverlay('all');
  const scene = O.createOfficeScene({ canvas: e.mainCanvas, theme: MOCK.themes.dark, reducedMotion: false });
  scene.resize();
  const st = v2State(54);
  scene.setState(st);
  e.step(0);
  writePng(path.join(OUT, 'office-v2-ambient-a.png'), e.mainFb);
  for (let i = 0; i < 31; i++) e.step(16);
  writePng(path.join(OUT, 'office-v2-ambient-b.png'), e.mainFb);
  scene.destroy();
})();
console.log('done', Object.keys(O));
