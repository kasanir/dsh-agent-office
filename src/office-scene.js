/* dsh-agent-office — canvas scene renderer (procedural pixel-art office).
 * Owned by scene-artist. Plain browser IIFE, no imports/exports, no assets.
 * Draws everything from rects/arcs/paths + theme colors; model lives in
 * office-model.js and is consumed through O.sceneModel.
 */
(function () {
  'use strict';

  const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});

  const W = 1280;
  const H = 760;
  const TAU = Math.PI * 2;

  const DEFAULT_THEME = {
    bg: '#10141c', floor: '#2a2f3a', floorAlt: '#242936', wall: '#1b2029', wallTrim: '#39404f',
    desk: '#4a3a2c', deskEdge: '#31251c', chair: '#333d4d', skin: '#e8b48a', hair: '#2b2320',
    shirt: '#5b7cba', shirtAlt: '#6fae96', pants: '#2f3645', screen: '#0d1b26', screenGlow: '#59d6ff',
    text: '#e7ecf3', textDim: '#93a0b4', accent: '#59c2ff', ok: '#5bd08a', warn: '#ffc857',
    err: '#ff5f6d', bubbleBg: '#f4f7fb', bubbleText: '#1b2230', bubbleBorder: '#c8d2e0',
    shadow: 'rgba(0,0,0,0.28)', plant: '#4fa86b', coffee: '#a9773f', board: '#e8eef6',
    boardCard: '#ffffff', selection: '#ffd166',
    confetti: ['#ffd166', '#5bd08a', '#59c2ff', '#ff5f6d', '#c084fc'],
  };
  const THEME_STRING_KEYS = Object.keys(DEFAULT_THEME).filter(function (k) { return k !== 'confetti'; });
  const DEFAULT_LABELS = {
    lead: '', typing: '', idle: '', provisioning: '', failed: '', noTask: '',
    boardPending: '', boardInProgress: '', boardCompleted: '', boardTitle: '', hint: '', emptyTitle: '',
  };
  const FONT_STACK = '"Courier New", ui-monospace, SFMono-Regular, Menlo, monospace';
  const ZOOM_MIN = 0.75;
  const ZOOM_MAX = 1.75;

  // ------------------------------------------------------------------ helpers
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  function num(v, fallback) {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  function str(v) {
    if (typeof v === 'string') return v;
    if (v === null || v === undefined) return '';
    return String(v);
  }
  function px(v) {
    return Math.round(v);
  }
  function nowMs() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') return performance.now();
    return Date.now();
  }

  // ---------------------------------------------------------------- color math
  // The palette is a small set of constant strings, but the art pass asks for
  // thousands of parsed/alpha-blended colours per repaint. Memoise the parse so
  // the regex work happens once per distinct colour instead of once per pixel
  // batch. Invalid inputs cache as null too.
  const COLOR_CACHE = new Map();
  function parseColor(input) {
    if (typeof input !== 'string') return null;
    const cached = COLOR_CACHE.get(input);
    if (cached !== undefined) return cached;
    const parsed = parseColorRaw(input);
    if (COLOR_CACHE.size >= 512) COLOR_CACHE.clear();
    COLOR_CACHE.set(input, parsed);
    return parsed;
  }
  function parseColorRaw(input) {
    const s = input.trim();
    if (!s) return null;
    if (s.charAt(0) === '#') {
      let hex = s.slice(1);
      if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
      if (hex.length === 4) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2) + hex.charAt(3) + hex.charAt(3);
      if (hex.length !== 6 && hex.length !== 8) return null;
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if (![r, g, b, a].every(function (v) { return Number.isFinite(v); })) return null;
      return { r: r, g: g, b: b, a: a };
    }
    const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
    if (m) {
      const r = clamp(parseFloat(m[1]), 0, 255);
      const g = clamp(parseFloat(m[2]), 0, 255);
      const b = clamp(parseFloat(m[3]), 0, 255);
      const a = m[4] === undefined ? 1 : clamp(parseFloat(m[4]), 0, 1);
      if (![r, g, b, a].every(function (v) { return Number.isFinite(v); })) return null;
      return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a: a };
    }
    return null;
  }
  function fmtColor(p) {
    const a = p.a === undefined ? 1 : p.a;
    if (a >= 0.999) return 'rgb(' + p.r + ',' + p.g + ',' + p.b + ')';
    return 'rgba(' + p.r + ',' + p.g + ',' + p.b + ',' + Math.round(a * 1000) / 1000 + ')';
  }
  function mix(c1, c2, t) {
    const a = parseColor(c1);
    const b = parseColor(c2);
    if (!a || !b) return c1;
    const k = clamp(num(t, 0), 0, 1);
    return fmtColor({
      r: Math.round(a.r + (b.r - a.r) * k),
      g: Math.round(a.g + (b.g - a.g) * k),
      b: Math.round(a.b + (b.b - a.b) * k),
      a: (a.a === undefined ? 1 : a.a) + ((b.a === undefined ? 1 : b.a) - (a.a === undefined ? 1 : a.a)) * k,
    });
  }
  function shade(c, amount) {
    return amount >= 0 ? mix(c, '#ffffff', amount) : mix(c, '#000000', -amount);
  }
  function alpha(c, a) {
    const p = parseColor(c);
    if (!p) return c;
    // never mutate the parsed colour: parseColor now hands out cached objects
    return fmtColor({
      r: p.r, g: p.g, b: p.b,
      a: clamp((p.a === undefined ? 1 : p.a) * num(a, 1), 0, 1),
    });
  }
  function luminance(c) {
    const p = parseColor(c);
    if (!p) return 0.5;
    return (0.2126 * p.r + 0.7152 * p.g + 0.0722 * p.b) / 255;
  }
  function contrastInk(bg) {
    return luminance(bg) > 0.5 ? shade(bg, -0.68) : shade(bg, 0.8);
  }

  // ------------------------------------------------------------------ theme
  function resolveTheme(input) {
    const theme = {};
    const src = input && typeof input === 'object' ? input : {};
    for (let i = 0; i < THEME_STRING_KEYS.length; i++) {
      const key = THEME_STRING_KEYS[i];
      theme[key] = typeof src[key] === 'string' && src[key] ? src[key] : DEFAULT_THEME[key];
    }
    const conf = Array.isArray(src.confetti) ? src.confetti.filter(function (c) { return typeof c === 'string' && c; }) : [];
    theme.confetti = conf.length ? conf : DEFAULT_THEME.confetti.slice();
    return theme;
  }

  function buildPalette(theme) {
    const p = {};
    Object.keys(theme).forEach(function (k) {
      if (k !== 'confetti') p[k] = theme[k];
    });
    p.confetti = theme.confetti;
    const isDark = luminance(theme.bg) < 0.34;
    p.dark = isDark;
    // ---- Batch 1: theme value separation ------------------------------------
    // Dark theme used to read as "brown soup": lift the floor, darken the desk
    // carcass and keep rugs in their own value band. Light theme gets deeper
    // floors/walls and more saturated wood so it stops looking "underpainted".
    p.floor = isDark ? shade(theme.floor, 0.02) : shade(theme.floor, -0.01);
    p.floorAlt = isDark ? shade(theme.floorAlt, 0.02) : shade(theme.floorAlt, -0.08);
    p.wallTrim = isDark ? shade(theme.wallTrim, -0.04) : shade(theme.wallTrim, -0.08);
    p.desk = isDark ? shade(theme.desk, -0.1) : mix(theme.desk, theme.coffee, 0.22);
    p.chair = isDark ? shade(theme.chair, 0.1) : shade(theme.chair, -0.05);
    p.pants = isDark ? shade(theme.pants, -0.08) : theme.pants;
    p.shadowSoft = alpha(p.shadow, 0.6);
    p.shadowSoft2 = alpha(p.shadow, 0.35);
    p.shadowStrong = alpha(p.shadow, 1);
    p.wallDark = shade(p.wall, -0.18);
    p.wallLight = shade(p.wall, 0.12);
    p.wallStripe = mix(p.wall, p.wallTrim, 0.16);
    p.baseboard = shade(p.wallTrim, -0.12);
    p.floorLine = mix(p.floor, p.floorAlt, 0.55);
    p.floorLight = shade(p.floor, 0.055);
    p.floorDark = shade(p.floor, -0.12);
    p.deskLight = shade(p.desk, 0.14);
    p.deskDark = shade(p.desk, -0.24);
    p.deskBody = shade(p.desk, -0.16);
    p.deskTopHi = alpha(shade(p.desk, 0.22), 0.55);
    p.monitorDark = shade(p.desk, -0.45);
    p.monitorEdge = shade(p.desk, -0.32);
    p.chairLight = shade(p.chair, 0.16);
    p.chairDark = shade(p.chair, -0.22);
    p.skinDark = shade(p.skin, -0.26);
    p.skinLight = shade(p.skin, 0.1);
    p.hairDark = shade(p.hair, -0.25);
    p.pantsDark = shade(p.pants, -0.2);
    p.screenOff = mix(p.screen, p.bg, 0.42);
    p.screenLine = mix(p.screenGlow, p.bubbleBg, 0.25);
    p.plantDark = shade(p.plant, -0.25);
    p.plantLight = shade(p.plant, 0.2);
    p.pot = mix(p.coffee, p.desk, 0.45);
    p.potDark = shade(p.pot, -0.25);
    p.coffeeDark = shade(p.coffee, -0.28);
    p.boardFrame = shade(p.board, -0.55);
    p.boardInk = contrastInk(p.board);
    p.cardInk = contrastInk(p.boardCard);
    p.cardFrame = alpha(p.cardInk, 0.25);
    p.okSoft = alpha(p.ok, 0.22);
    p.warnSoft = alpha(p.warn, 0.22);
    p.errSoft = alpha(p.err, 0.22);
    p.accentSoft = alpha(p.accent, 0.22);
    p.textSoft = alpha(p.text, 0.35);
    p.cooler = mix(p.accent, p.bubbleBg, 0.55);
    p.glass = alpha(p.accent, 0.42);
    p.bubbleShadow = alpha(p.shadow, 0.9);
    // ---- art v3/v6 derived colours (single source of truth, theme driven)
    p.emit = isDark ? mix(p.warn, '#ffe6ad', 0.6) : mix('#fff8e2', p.warn, 0.12);
    p.carpet = mix(p.floor, p.wallTrim, 0.1);
    p.carpetAlt = shade(p.carpet, -0.045);
    p.plank = shade(mix(p.floor, p.desk, isDark ? 0.1 : 0.16), isDark ? 0.075 : 0.02);
    p.plankAlt = shade(p.plank, -0.05);
    p.plankLine = alpha(shade(p.floor, -0.24), 0.6);
    p.aisleBand = alpha(shade(p.plank, isDark ? 0.18 : 0.1), 0.72);
    p.tile = mix(p.floor, p.bubbleBg, 0.24);
    p.tileLine = alpha(shade(p.floor, -0.28), 0.5);
    p.wood = mix(p.desk, p.coffee, 0.3);
    p.woodLight = shade(p.wood, 0.16);
    p.woodDark = shade(p.wood, -0.28);
    p.metal = mix(p.wallTrim, p.bubbleBg, 0.2);
    p.metalDark = shade(p.wallTrim, -0.32);
    p.rugWarm = mix(p.warn, p.desk, 0.5);
    p.rugCool = mix(p.accent, p.desk, 0.72);
    p.rugHi = alpha(shade(p.rugWarm, 0.28), 0.6);
    p.contact = alpha(p.shadow, isDark ? 0.5 : 0.62);
    p.rim = alpha(p.bubbleBg, isDark ? 0.2 : 0.1);
    p.fabric = mix(p.chair, p.desk, 0.22);
    p.fabricLight = shade(p.fabric, 0.12);
    p.fabricDark = shade(p.fabric, -0.22);
    p.leather = mix(p.desk, p.warn, 0.18);
    p.leatherLight = shade(p.leather, 0.16);
    p.leatherDark = shade(p.leather, -0.22);
    p.rock = mix(p.chair, p.metal, 0.3);
    // desk finishes (3 deterministic variants per seat)
    p.deskFinish = [
      p.desk,
      mix(p.desk, p.wood, 0.35),
      mix(p.desk, p.chair, 0.18),
    ];
    p.chairFinish = [
      p.chair,
      mix(p.chair, p.accent, 0.16),
      mix(p.chair, p.warn, 0.14),
    ];
    return p;
  }

  const STATUS_COLOR_KEY = { running: 'ok', inactive: 'textDim', provisioning: 'warn', failed: 'err', pending: 'textDim', in_progress: 'warn', completed: 'ok' };
  function statusColor(pal, status) {
    const key = STATUS_COLOR_KEY[status];
    return key ? pal[key] : pal.textDim;
  }

  // ------------------------------------------------------------- draw helpers
  function R(c, x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    c.fillStyle = color;
    c.fillRect(px(x), px(y), Math.max(1, px(w)), Math.max(1, px(h)));
  }
  function outline(c, x, y, w, h, color, t) {
    const th = Math.max(1, px(t || 1));
    R(c, x, y, w, th, color);
    R(c, x, y + h - th, w, th, color);
    R(c, x, y, th, h, color);
    R(c, x + w - th, y, th, h, color);
  }
  function T(c, text, x, y, color, font, align, baseline) {
    if (!text) return;
    c.fillStyle = color;
    c.font = font;
    c.textAlign = align || 'left';
    c.textBaseline = baseline || 'alphabetic';
    c.fillText(text, x, y);
  }
  function roundedPath(c, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0);
    c.lineTo(x + w, y + h - rr);
    c.arc(x + w - rr, y + h - rr, rr, 0, Math.PI / 2);
    c.lineTo(x + rr, y + h);
    c.arc(x + rr, y + h - rr, rr, Math.PI / 2, Math.PI);
    c.lineTo(x, y + rr);
    c.arc(x + rr, y + rr, rr, Math.PI, Math.PI * 1.5);
    c.closePath();
  }
  function roundRectFill(c, x, y, w, h, r, fill, stroke, lineWidth) {
    roundedPath(c, x, y, w, h, r);
    c.fillStyle = fill;
    c.fill();
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lineWidth || 1;
      c.stroke();
    }
  }
  function wrapText(c, text, font, maxWidth, maxLines) {
    c.font = font;
    const clean = str(text).replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const words = clean.split(' ');
    const lines = [];
    let line = '';
    let consumed = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      const width = c.measureText(test).width;
      if (width <= maxWidth || !line) {
        line = test;
        consumed = i + 1;
      } else {
        lines.push(line);
        line = words[i];
        consumed = i + 1;
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length < maxLines && line) lines.push(line);
    if (lines.length === maxLines && consumed < words.length) {
      let last = lines[maxLines - 1] || '';
      while (last.length > 1 && c.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/[\s,.;:!?\-]+$/, '') + '…';
    }
    return lines;
  }

  let lastTimeInfoKey = null;
  let lastTimeInfo = null;
  function timeInfo(realTime) {
    const ms = num(realTime, Date.now());
    const key = Math.floor(ms / 1000);
    if (lastTimeInfo !== null && lastTimeInfoKey === key) return lastTimeInfo;
    const d = new Date(ms);
    const hour = d.getHours() + d.getMinutes() / 60;
    let phase = 'day';
    if (hour < 5.5 || hour >= 21) phase = 'night';
    else if (hour < 7.5 || hour >= 18.5) phase = 'dusk';
    lastTimeInfoKey = key;
    lastTimeInfo = { hour: hour, phase: phase, date: d };
    return lastTimeInfo;
  }

  function skyColors(pal, ti) {
    let top, bottom, sun;
    if (ti.phase === 'night') {
      top = mix(pal.bg, pal.accent, 0.16);
      bottom = mix(pal.bg, pal.bubbleBg, 0.22);
      sun = mix(pal.bubbleBg, pal.text, 0.35);
    } else if (ti.phase === 'dusk') {
      top = mix(pal.accent, pal.warn, 0.28);
      bottom = mix(pal.warn, pal.bubbleBg, 0.55);
      sun = pal.warn;
    } else {
      top = mix(pal.accent, pal.bubbleBg, 0.6);
      bottom = mix(pal.bubbleBg, pal.accent, 0.18);
      sun = pal.warn;
    }
    return { top: top, bottom: bottom, sun: sun, cloud: mix(pal.bubbleBg, pal.boardCard, 0.35) };
  }

  // ================================================================= ART LAYER
  // Everything below is procedural pixel art: integer rects + arcs only, no
  // assets, no fonts, deterministic. The scene paints this into an offscreen
  // 1280x760 canvas once per frame and blits it, so the cost stays flat.

  function drawRunner(a, pal, r) {
    if (!r || r.w < 6 || r.h < 6) return;
    const col = mix(pal.rugWarm, pal.floor, 0.66);
    const border = mix(col, pal.floor, 0.3);
    // soft shadow + border + field
    R(a, r.x + 2, r.y + 3, r.w, r.h, alpha(pal.shadow, 0.16));
    R(a, r.x, r.y, r.w, r.h, alpha(border, 0.7));
    R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 4, alpha(col, 0.62));
    R(a, r.x + 2, r.y + 2, r.w - 4, 1, alpha(shade(col, 0.16), 0.6));
    R(a, r.x + 2, r.y + r.h - 3, r.w - 4, 1, alpha(shade(col, -0.2), 0.6));
    // diamond motifs along the runner
    const vertical = r.h > r.w;
    if (vertical) {
      for (let y = r.y + 6; y < r.y + r.h - 6; y += 22) {
        R(a, r.x + r.w / 2 - 2, y, 4, 4, alpha(shade(col, 0.12), 0.5));
      }
      for (let y = r.y + 3; y < r.y + r.h - 3; y += 5) {
        R(a, r.x - 1, y, 2, 2, alpha(border, 0.6));
        R(a, r.x + r.w - 1, y, 2, 2, alpha(border, 0.6));
      }
    } else {
      for (let x = r.x + 8; x < r.x + r.w - 8; x += 26) {
        R(a, x, r.y + Math.round(r.h / 2) - 2, 5, 4, alpha(shade(col, 0.12), 0.45));
      }
      for (let x = r.x + 3; x < r.x + r.w - 3; x += 5) {
        R(a, x, r.y - 1, 2, 2, alpha(border, 0.6));
        R(a, x, r.y + r.h - 1, 2, 2, alpha(border, 0.6));
      }
    }
  }

  function drawFloor(a, pal, world) {
    const F = world.layout.floor;
    R(a, 0, 0, W, H, pal.bg);
    // loop-invariant colours: parsing/formatting once per repaint, not per tile
    const carpetLine = alpha(pal.floorLine, 0.22);
    const carpetDot = alpha(pal.bubbleBg, 0.03);
    const plankTop = alpha(pal.bubbleBg, 0.035);
    const plankSeam = alpha(pal.plankLine, 0.55);
    const plankJoint = alpha(pal.plankLine, 0.4);
    const aisleLine = alpha(pal.bubbleBg, 0.05);
    const tileHi = shade(pal.tile, 0.03);
    const tileLo = shade(pal.tile, -0.02);
    const tileGrid = alpha(pal.tileLine, 0.45);
    const meetingWash = alpha(pal.carpetAlt, 0.35);
    const meetingWeave = alpha(pal.carpetAlt, 0.22);
    // ---- base carpet everywhere: soft 24px weave, no 1px noise
    R(a, F.x, F.y, F.w, F.h, pal.carpet);
    const TS = 24;
    for (let ty = F.y; ty < F.y + F.h; ty += TS) {
      for (let tx = F.x; tx < F.x + F.w; tx += TS) {
        const odd = ((tx - F.x) / TS + (ty - F.y) / TS) % 2 === 0;
        if (odd) R(a, tx, ty, TS, TS, pal.carpetAlt);
        // 2x2 weave dots, dithered
        const dx = tx + (odd ? 6 : 16);
        const dy = ty + (odd ? 14 : 5);
        R(a, dx, dy, 2, 2, carpetLine);
        R(a, dx + 8, dy + 8, 2, 2, carpetDot);
      }
    }

    // ---- plank work-floor under the pods: the warm heart of the office
    const PA = { x: 344, y: 146, w: 892, h: 448 };
    R(a, PA.x, PA.y, PA.w, PA.h, pal.plank);
    for (let y = PA.y, row = 0; y < PA.y + PA.h; y += 14, row++) {
      R(a, PA.x, y, PA.w, 2, plankTop);
      R(a, PA.x, y + 13, PA.w, 1, plankSeam);
      const off = (row % 2) * 68;
      for (let x = PA.x - off; x < PA.x + PA.w; x += 136) {
        R(a, x, y + 2, 1, 11, plankJoint);
      }
    }
    // 1px lighter aisle bands: the walkways read as separate from the desk floor
    const pods = world.layout.pods || [];
    for (let r = 0; r < pods.length; r++) {
      const aisleY = pods[r].y + 152;
      if (aisleY > PA.y + 8 && aisleY < PA.y + PA.h - 8) {
        R(a, PA.x + 4, aisleY, PA.w - 8, 1, pal.aisleBand);
        R(a, PA.x + 4, aisleY + 1, PA.w - 8, 1, aisleLine);
      }
    }
    R(a, PA.x + 1, PA.y + 2, 1, PA.h - 4, pal.aisleBand);
    R(a, PA.x + PA.w - 2, PA.y + 2, 1, PA.h - 4, pal.aisleBand);
    R(a, PA.x, PA.y, PA.w, 3, alpha(pal.shadow, 0.35));
    R(a, PA.x, PA.y, 3, PA.h, alpha(pal.shadow, 0.25));
    R(a, PA.x + PA.w - 3, PA.y, 3, PA.h, alpha(pal.shadow, 0.25));
    R(a, PA.x, PA.y + PA.h - 3, PA.w, 3, alpha(pal.shadow, 0.25));

    // ---- kitchen: small ceramic tiles
    const K = world.layout.kitchen;
    if (K) {
      const r = K.rect;
      R(a, r.x, r.y, r.w, r.h, pal.tile);
      for (let y = r.y; y < r.y + r.h; y += 20) {
        for (let x = r.x; x < r.x + r.w; x += 20) {
          const alt = (((x - r.x) / 20) + ((y - r.y) / 20)) % 2 === 0;
          R(a, x + 1, y + 1, 18, 18, alt ? tileHi : tileLo);
          R(a, x, y, 20, 1, tileGrid);
          R(a, x, y, 1, 20, tileGrid);
        }
      }
      R(a, r.x, r.y, r.w, 2, alpha(pal.shadow, 0.3));
    }

    // ---- meeting room: darker carpet with a woven pattern
    const M = world.layout.meeting;
    if (M) {
      const r = M.rect;
      R(a, r.x, r.y, r.w, r.h, mix(pal.carpet, pal.chair, 0.3));
      for (let y = r.y + 2; y < r.y + r.h; y += 8) {
        R(a, r.x + 2, y, r.w - 4, 1, meetingWash);
      }
      for (let x = r.x + 2; x < r.x + r.w; x += 8) {
        R(a, x, r.y + 2, 1, r.h - 4, meetingWeave);
      }
    }

    // ---- lounge: warm carpet under the whole nook
    const L = world.layout.lounge;
    if (L) {
      R(a, L.rect.x, L.rect.y, L.rect.w, L.rect.h, mix(pal.carpet, pal.warn, 0.08));
      for (let y = L.rect.y + 4; y < L.rect.y + L.rect.h; y += 12) {
        R(a, L.rect.x + 2, y, L.rect.w - 4, 1, alpha(pal.carpetAlt, 0.28));
      }
    }

    // ---- service / back office: plain hard floor
    const S = world.layout.archive;
    if (S) {
      R(a, 372, 596, 580, 152, mix(pal.carpet, pal.floorAlt, 0.45));
      for (let x = 372; x < 950; x += 30) R(a, x, 598, 1, 148, alpha(pal.floorLine, 0.2));
      R(a, 372, 596, 580, 2, alpha(pal.shadow, 0.25));
    }

    // ---- threshold strips so zones do not look cut with a knife
    const kz = world.layout.kitchen;
    if (kz) {
      R(a, kz.rect.x, kz.rect.y, kz.rect.w, 4, alpha(pal.metal, 0.55));
      R(a, kz.rect.x, kz.rect.y, kz.rect.w, 1, alpha(pal.wallLight, 0.5));
      R(a, kz.rect.x, kz.rect.y + kz.rect.h - 4, kz.rect.w, 4, alpha(pal.metal, 0.5));
    }
    const mz = world.layout.meeting;
    if (mz) {
      R(a, mz.rect.x, mz.rect.y + mz.rect.h - 3, mz.rect.w, 3, alpha(pal.metal, 0.4));
    }
    // ---- light pooling from the window (milky, always lighter than the floor)
    const wr = world.layout.window;
    const pool = alpha(pal.emit, 0.16);
    R(a, wr.x - 26, wr.y + wr.h + 6, wr.w + 52, 54, alpha(pool, 0.55));
    R(a, wr.x - 6, wr.y + wr.h + 6, wr.w + 12, 30, pool);

    // ---- edge falloff so the play area reads as a warm box
    R(a, F.x, F.y + F.h - 6, F.w, 6, alpha(pal.shadow, 0.28));
    R(a, F.x, F.y, 4, F.h, alpha(pal.shadow, 0.2));
    R(a, F.x + F.w - 4, F.y, 4, F.h, alpha(pal.shadow, 0.2));
    R(a, F.x, F.y, F.w, 5, alpha(pal.shadow, 0.45));

    // ---- runners along the main passages
    const runners = world.layout.runners || [];
    for (let i = 0; i < runners.length; i++) drawRunner(a, pal, runners[i], i % 2 === 0);
  }

  function drawRugs(a, pal, world) {
    const rugs = world.layout.rugs || [];
    for (let i = 0; i < rugs.length; i++) drawRug(a, pal, rugs[i], rugs[i].warm !== false);
  }

  function drawRug(a, pal, r, warm) {
    if (!r || r.w < 8 || r.h < 8) return;
    // Batch 1: rugs get their own value band (dark theme: lighter than the
    // floor, light theme: a touch deeper), with a darker border + pale top edge.
    const field = warm
      ? mix(pal.rugWarm, pal.floor, pal.dark ? 0.42 : 0.5)
      : mix(pal.rugCool, pal.floor, pal.dark ? 0.46 : 0.54);
    const border = mix(field, pal.floor, pal.dark ? 0.3 : 0.2);
    const lite = shade(field, 0.24);
    const dark = shade(field, -0.24);
    // shadow rug casts on the floor
    R(a, r.x + 3, r.y + 4, r.w, r.h, alpha(pal.shadow, 0.2));
    // border band + field
    R(a, r.x, r.y, r.w, r.h, border);
    R(a, r.x, r.y, r.w, 2, alpha(lite, 0.75));
    R(a, r.x, r.y + r.h - 2, r.w, 2, alpha(dark, 0.85));
    R(a, r.x, r.y, 2, r.h, alpha(lite, 0.6));
    R(a, r.x + r.w - 2, r.y, 2, r.h, alpha(dark, 0.7));
    // woven checker border (reads as a rug even at fit zoom)
    for (let bx = r.x + 3; bx < r.x + r.w - 3; bx += 6) {
      R(a, bx, r.y + 2, 3, 3, alpha(lite, 0.85));
      R(a, bx + 3, r.y + 2, 3, 3, alpha(dark, 0.55));
      R(a, bx, r.y + r.h - 5, 3, 3, alpha(lite, 0.7));
      R(a, bx + 3, r.y + r.h - 5, 3, 3, alpha(dark, 0.5));
    }
    for (let by = r.y + 3; by < r.y + r.h - 3; by += 6) {
      R(a, r.x + 2, by, 3, 3, alpha(lite, 0.85));
      R(a, r.x + 2, by + 3, 3, 3, alpha(dark, 0.5));
      R(a, r.x + r.w - 5, by, 3, 3, alpha(lite, 0.7));
      R(a, r.x + r.w - 5, by + 3, 3, 3, alpha(dark, 0.5));
    }
    R(a, r.x + 5, r.y + 5, r.w - 10, r.h - 10, field);
    R(a, r.x + 3, r.y + 3, r.w - 6, 2, alpha(lite, 0.6));
    R(a, r.x + 3, r.y + r.h - 5, r.w - 6, 2, alpha(shade(border, -0.1), 0.7));
    // inner frame + woven lines
    R(a, r.x + 8, r.y + 8, r.w - 16, r.h - 16, alpha(shade(field, -0.06), 0.55));
    R(a, r.x + 10, r.y + 10, r.w - 20, r.h - 20, alpha(field, 0.55));
    if (r.h > 30) {
      for (let y = r.y + 14; y < r.y + r.h - 12; y += 7) {
        R(a, r.x + 12, y, r.w - 24, 1, alpha(shade(field, 0.08), 0.28));
      }
    }
    // motif rows on every rug: a soft diamond band top and bottom
    if (r.h > 44) {
      for (let x = r.x + 12; x < r.x + r.w - 12; x += 16) {
        R(a, x, r.y + 9, 4, 4, alpha(lite, 0.6));
        R(a, x + 2, r.y + 11, 4, 4, alpha(dark, 0.4));
        R(a, x, r.y + r.h - 13, 4, 4, alpha(lite, 0.5));
      }
    }
    // centre motif on large rugs
    if (r.w > 110 && r.h > 80) {
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const dw = Math.min(46, r.w * 0.2);
      const dh = Math.min(26, r.h * 0.2);
      R(a, cx - dw, cy - 2, dw * 2, 4, alpha(shade(field, -0.2), 0.5));
      R(a, cx - 2, cy - dh, 4, dh * 2, alpha(shade(field, -0.2), 0.5));
      R(a, cx - dw * 0.7, cy - dh * 0.7, 4, 4, alpha(lite, 0.7));
      R(a, cx + dw * 0.7 - 4, cy - dh * 0.7, 4, 4, alpha(lite, 0.7));
      R(a, cx - dw * 0.7, cy + dh * 0.7 - 4, 4, 4, alpha(lite, 0.7));
      R(a, cx + dw * 0.7 - 4, cy + dh * 0.7 - 4, 4, 4, alpha(lite, 0.7));
    }
    // fringe on the short sides
    for (let x = r.x + 5; x < r.x + r.w - 4; x += 7) {
      R(a, x, r.y - 2, 3, 2, alpha(border, 0.8));
      R(a, x, r.y + r.h, 3, 2, alpha(border, 0.8));
    }
  }

  function drawWindow(a, pal, world, ti) {
    const r = world.layout.window;
    const sky = skyColors(pal, ti);
    // frame + drop shadow
    R(a, r.x - 14, r.y - 10, r.w + 28, r.h + 22, alpha(pal.shadow, 0.4));
    R(a, r.x - 10, r.y - 8, r.w + 20, r.h + 16, pal.wallTrim);
    R(a, r.x - 6, r.y - 5, r.w + 12, r.h + 10, pal.baseboard);
    R(a, r.x - 8, r.y - 6, r.w + 16, 3, pal.wallLight);
    // sky gradient bands
    const bands = 10;
    for (let i = 0; i < bands; i++) {
      R(a, r.x, r.y + (r.h / bands) * i, r.w, Math.ceil(r.h / bands) + 1, mix(sky.top, sky.bottom, i / (bands - 1)));
    }
    // Batch 2: second, farther skyline layer behind the near rooftops
    const farRoof = mix(pal.bg, sky.bottom, 0.32);
    for (let i = 0; i < 16; i++) {
      const bx = r.x + 2 + i * 18;
      const bh = 14 + ((i * 11 + 5) % 22);
      R(a, bx, r.y + r.h - bh - 4, 15, bh + 4, alpha(farRoof, 0.7));
      if (i % 3 === 0) R(a, bx + 6, r.y + r.h - bh - 9, 2, 6, alpha(farRoof, 0.6));
      if (i % 4 === 0) R(a, bx + 4, r.y + r.h - bh - 2, 2, 2, alpha(pal.warn, ti.phase === 'night' ? 0.3 : 0.08));
    }
    R(a, r.x, r.y + r.h - 30, r.w, 30, alpha(farRoof, 0.35));
    // distant rooftops give the window depth
    const roof = mix(pal.bg, sky.bottom, 0.55);
    for (let i = 0; i < 12; i++) {
      const bx = r.x + 4 + i * 24;
      const bh = 8 + ((i * 7) % 14);
      R(a, bx, r.y + r.h - bh, 20, bh, alpha(roof, 0.75));
      R(a, bx + 2, r.y + r.h - bh + 3, 3, 3, alpha(pal.warn, ti.phase === 'night' ? 0.5 : 0.15));
      R(a, bx + 9, r.y + r.h - bh + 6, 3, 3, alpha(pal.warn, ti.phase === 'night' ? 0.35 : 0.1));
    }
    R(a, r.x, r.y + r.h - 22, r.w, 22, alpha(roof, 0.5));
    // sun / moon
    const sx = r.x + r.w - 56;
    const sy = r.y + 26;
    if (ti.phase === 'night') {
      R(a, sx - 6, sy - 6, 12, 12, sky.sun);
      R(a, sx - 1, sy - 7, 6, 6, mix(sky.top, sky.bottom, 0.45));
      R(a, sx + 12, sy - 16, 2, 2, alpha(sky.sun, 0.9));
      R(a, sx - 18, sy + 10, 2, 2, alpha(sky.sun, 0.7));
      R(a, sx + 18, sy + 4, 1, 1, alpha(sky.sun, 0.6));
    } else {
      R(a, sx - 9, sy - 9, 18, 18, alpha(sky.sun, 0.22));
      R(a, sx - 5, sy - 5, 10, 10, sky.sun);
      R(a, sx - 3, sy - 3, 6, 6, mix(sky.sun, '#ffffff', 0.5));
    }
    // glazing: muntins + reflections
    R(a, r.x + r.w / 2 - 3, r.y, 6, r.h, pal.wallTrim);
    R(a, r.x, r.y + Math.round(r.h * 0.56) - 3, r.w, 6, pal.wallTrim);
    R(a, r.x + r.w / 2 - 3, r.y, 2, r.h, pal.wallLight);
    R(a, r.x, r.y + Math.round(r.h * 0.56) - 3, r.w, 2, pal.wallLight);
    // diagonal glass sheen
    for (let i = 0; i < 26; i++) {
      R(a, r.x + 10 + i * 6, r.y + r.h - 12 - i * 3, 8, 2, alpha(pal.bubbleBg, 0.10));
      R(a, r.x + 14 + i * 6, r.y + r.h - 28 - i * 3, 6, 2, alpha(pal.bubbleBg, 0.06));
    }
    // blinds, half lowered
    for (let i = 0; i < 5; i++) {
      R(a, r.x + 1, r.y + 1 + i * 5, r.w - 2, 3, alpha(pal.wallTrim, 0.5));
      R(a, r.x + 1, r.y + 2 + i * 5, r.w - 2, 1, alpha(pal.bubbleBg, 0.16));
    }
    R(a, r.x + 1, r.y + 26, 2, r.h - 27, pal.wallTrim);
    R(a, r.x + r.w - 3, r.y + 26, 2, r.h - 27, pal.wallTrim);
    // curtains with folds + tiebacks
    const cur = mix(pal.shirt, pal.wallTrim, 0.35);
    for (let side = 0; side < 2; side++) {
      const cx = side ? r.x + r.w + 2 : r.x - 16;
      R(a, cx, r.y - 10, 14, r.h + 22, cur);
      R(a, cx + (side ? 0 : 10), r.y - 10, 4, r.h + 22, shade(cur, -0.2));
      R(a, cx + (side ? 4 : 0), r.y - 10, 3, r.h + 22, shade(cur, 0.12));
      R(a, cx, r.y + 30, 14, 6, alpha(pal.warn, 0.55));
      R(a, cx - 4, r.y - 12, 22, 4, pal.wallTrim);
    }
    // sill + props
    R(a, r.x - 10, r.y + r.h + 4, r.w + 20, 6, pal.wallTrim);
    R(a, r.x - 10, r.y + r.h + 10, r.w + 20, 2, alpha(pal.shadow, 0.45));
    R(a, r.x + 8, r.y + r.h + 1, 16, 5, pal.pot);
    R(a, r.x + 10, r.y + r.h - 8, 12, 10, pal.plant);
    R(a, r.x + 13, r.y + r.h - 11, 6, 6, pal.plantLight);
    R(a, r.x + r.w - 34, r.y + r.h - 2, 10, 6, pal.bubbleBg);
    R(a, r.x + r.w - 28, r.y + r.h - 1, 3, 3, pal.bubbleBg);
  }

  // Dynamic window pass: animated clouds + weather variant (drizzle at dusk,
  // frost at night, birds by day). Deterministic; reduced-motion freezes it.
  function drawWindowClouds(a, pal, world, ti) {
    const r = world.layout.window;
    const sky = skyColors(pal, ti);
    const t = world.reducedMotion ? 0 : num(world.time, 0);
    const layers = [
      { speed: 1.6, y: r.y + 18, s: 1.05, al: 0.42, col: mix(sky.cloud, pal.bg, 0.25) },
      { speed: 2.8, y: r.y + 36, s: 0.95, al: 0.62, col: sky.cloud },
      { speed: 5.2, y: r.y + 58, s: 0.8, al: 0.8, col: mix(sky.cloud, pal.bubbleBg, 0.2) },
      { speed: 8.4, y: r.y + 78, s: 1.1, al: 0.5, col: mix(sky.cloud, pal.bg, 0.1) },
    ];
    for (let li = 0; li < layers.length; li++) {
      const LA = layers[li];
      const span = r.w + 140;
      const base = (li * 71) % span;
      for (let k = 0; k < 2; k++) {
        const cx = r.x - 46 + ((base + k * span * 0.55 + t * LA.speed) % span);
        const cy = LA.y;
        const sc = LA.s;
        const col = alpha(LA.col, LA.al);
        R(a, cx, cy, 26 * sc, 6 * sc, col);
        R(a, cx + 6 * sc, cy - 4 * sc, 14 * sc, 5 * sc, col);
        R(a, cx + 18 * sc, cy + 5 * sc, 12 * sc, 4 * sc, col);
        R(a, cx - 6 * sc, cy + 5 * sc, 10 * sc, 4 * sc, col);
        R(a, cx + 4 * sc, cy + 6 * sc, 12 * sc, 3 * sc, alpha(shade(LA.col, -0.14), LA.al * 0.8));
      }
    }
    if (ti.phase === 'dusk') {
      for (let i = 0; i < 18; i++) {
        const seed = i * 23.7;
        const x = r.x + 3 + ((seed * 13 + t * 9) % (r.w - 6));
        const y = r.y + 6 + ((seed * 31 + t * 34) % (r.h - 12));
        R(a, x, y, 1, 3, alpha(pal.screenLine, 0.35));
      }
    } else if (ti.phase === 'night') {
      for (let i = 0; i < 14; i++) {
        const seed = i * 37.3;
        const x = r.x + 2 + ((seed * 17) % 40);
        const y = r.y + 2 + ((seed * 29) % 34);
        const tw = 0.2 + 0.1 * Math.sin(t * 0.8 + i);
        R(a, x, y, 2, 2, alpha(pal.bubbleBg, tw));
        if (i % 3 === 0) R(a, x + 2, y - 2, 1, 2, alpha(pal.bubbleBg, tw * 0.8));
        if (i % 4 === 0) R(a, r.x + r.w - 34 + (i % 5) * 6, r.y + r.h - 30 + (i % 3) * 6, 2, 2, alpha(pal.bubbleBg, tw * 0.7));
      }
    } else {
      for (let i = 0; i < 3; i++) {
        const span = r.w + 40;
        const x = r.x - 20 + ((i * 97 + t * 6) % span);
        const y = r.y + 28 + (i % 3) * 16 + Math.round(Math.sin(t * 1.6 + i) * 2);
        R(a, x, y, 2, 1, alpha(pal.textDim, 0.5));
        R(a, x - 2, y - 1, 2, 1, alpha(pal.textDim, 0.4));
        R(a, x + 2, y - 1, 2, 1, alpha(pal.textDim, 0.4));
      }
    }
  }

  // Volumetric window light shaft on the floor: warm by day, orange at dusk,
  // cool moonlight at night. Dithered scanline edges, under the furniture.
  function drawLightShaft(a, pal, world, ti) {
    const r = world.layout.window;
    const t = world.reducedMotion ? 0 : num(world.time, 0);
    const isDark = pal.dark;
    let warm, alpha0, height;
    if (ti.phase === 'night') {
      warm = isDark ? mix(pal.accent, '#bcd6ff', 0.5) : mix(pal.accent, pal.bubbleBg, 0.6);
      alpha0 = isDark ? 0.1 : 0.08;
      height = 200;
    } else if (ti.phase === 'dusk') {
      warm = mix(pal.warn, pal.err, 0.2);
      alpha0 = isDark ? 0.13 : 0.16;
      height = 220;
    } else {
      warm = paletteEmit(pal);
      alpha0 = isDark ? 0.15 : 0.2;
      height = 236;
    }
    const shift = Math.round(Math.sin(t * 0.02 + (isDark ? 1.2 : 0.4)) * 16);
    // bright near-field spill right under the window (the visible "beam" band)
    // — it runs along the floor strip between the wall and the lead desk
    const wallY = world.layout.wallH;
    for (let i = 0; i < 16; i++) {
      const w = r.w - 10 + i * 7;
      const x = r.x + 5 - i * 3 + Math.round(shift * 0.3);
      R(a, x, wallY + 2 + i * 2, w, 2, alpha(warm, alpha0 * 1.7 * (1 - i / 18)));
    }
    const baseY = r.y + r.h + 12;
    const topX0 = r.x + 14;
    const topX1 = r.x + r.w - 14;
    const spread = 62;
    const rows = Math.ceil(height / 2);
    for (let i = 0; i < rows; i++) {
      const k = i / rows;
      const y = baseY + i * 2;
      const x0 = topX0 - (topX0 - (r.x - spread)) * k + shift * k;
      const x1 = topX1 + ((r.x + r.w + spread) - topX1) * k + shift * k;
      const al = alpha0 * (1 - k * 0.78);
      const bite = (i % 2) ? 2 : 0;
      R(a, x0 + bite, y, Math.max(2, Math.round(x1 - x0) - bite * 2), 2, alpha(warm, al));
    }
    for (let ray = 0; ray < 2; ray++) {
      const rx = r.x + 44 + ray * 96 + shift * 0.5;
      for (let i = 0; i < Math.ceil(height / 6); i++) {
        const k = i / Math.ceil(height / 6);
        R(a, Math.round(rx + shift * k * 0.6), Math.round(baseY + i * 6), Math.max(2, Math.round(10 - k * 4)), 3, alpha(warm, alpha0 * 0.7 * (1 - k * 0.8)));
      }
    }
  }

  function drawWall(a, pal, world, ti) {
    const wh = world.layout.wallH;
    R(a, 0, 0, W, wh, pal.wall);
    // subtle vertical wallpaper bands
    for (let x = 0; x < W; x += 48) {
      R(a, x, 0, 24, wh - 14, alpha(pal.wallStripe, 0.5));
      R(a, x + 24, 0, 1, wh - 14, alpha(shade(pal.wall, -0.06), 0.6));
    }
    // top cornice: dark crown, light catch, shadow underneath
    R(a, 0, 0, W, 10, pal.wallDark);
    R(a, 0, 10, W, 3, pal.wallLight);
    R(a, 0, 13, W, 4, alpha(pal.shadow, 0.35));
    // picture rail
    R(a, 0, 74, W, 3, alpha(pal.wallTrim, 0.9));
    R(a, 0, 77, W, 2, alpha(pal.shadow, 0.3));
    // wainscot panels
    for (let x = 10; x < W - 10; x += 56) {
      R(a, x, 84, 46, 34, alpha(pal.wallDark, 0.34));
      R(a, x, 84, 46, 2, alpha(pal.wallLight, 0.22));
      R(a, x, 86, 2, 32, alpha(pal.wallLight, 0.12));
      R(a, x + 44, 86, 2, 32, alpha(pal.shadow, 0.18));
    }
    // skirting board
    R(a, 0, wh - 12, W, 12, pal.baseboard);
    R(a, 0, wh - 12, W, 2, pal.wallTrim);
    R(a, 0, wh - 4, W, 2, pal.wallDark);
    R(a, 0, wh - 2, W, 2, alpha(pal.shadow, 0.5));
    // sockets / vents / thermostat
    for (let i = 0; i < 6; i++) {
      const x = 150 + i * 198;
      R(a, x, wh - 26, 10, 7, pal.wallDark);
      R(a, x + 2, wh - 24, 2, 3, pal.wallTrim);
      R(a, x + 6, wh - 24, 2, 3, pal.wallTrim);
    }
    R(a, 1196, 96, 14, 18, pal.wallTrim);
    R(a, 1199, 99, 8, 6, pal.screenOff);
    R(a, 1201, 101, 4, 2, pal.ok);
    if (ti.phase === 'night') R(a, 0, 0, W, wh, alpha(pal.bg, 0.2));
    else if (ti.phase === 'dusk') R(a, 0, 0, W, wh, alpha(pal.warn, 0.06));
  }

  function drawWallArt(a, pal, world, ti) {
    const wh = world.layout.wallH;
    // framed poster (abstract skyline) between the window and the clock
    const px = 350;
    R(a, px, 28, 42, 54, alpha(pal.shadow, 0.35));
    R(a, px + 1, 26, 40, 52, pal.wallTrim);
    R(a, px + 4, 29, 34, 46, mix(pal.bubbleBg, pal.accent, 0.18));
    R(a, px + 7, 46, 28, 26, alpha(pal.accent, 0.55));
    R(a, px + 7, 58, 6, 14, alpha(pal.wallTrim, 0.8));
    R(a, px + 17, 52, 6, 20, alpha(pal.wallTrim, 0.8));
    R(a, px + 27, 62, 5, 10, alpha(pal.wallTrim, 0.8));
    R(a, px + 7, 34, 12, 3, alpha(pal.bubbleBg, 0.8));
    R(a, px + 4, 29, 34, 2, alpha(pal.bubbleBg, 0.5));
    // cork noticeboard with pinned notes
    const nx = 446;
    R(a, nx, 30, 42, 40, alpha(pal.shadow, 0.35));
    R(a, nx + 1, 28, 40, 40, pal.wallTrim);
    R(a, nx + 3, 30, 36, 36, mix(pal.coffee, pal.desk, 0.55));
    const notes = [pal.warn, pal.ok, pal.accent, pal.err];
    for (let i = 0; i < 4; i++) {
      const ox = nx + 6 + (i % 3) * 11;
      const oy = 34 + Math.floor(i / 3) * 13 + (i % 2) * 3;
      R(a, ox, oy, 9, 10, alpha(notes[i], 0.92));
      R(a, ox + 3, oy + 2, 3, 1, alpha(pal.wallDark, 0.5));
      R(a, ox + 2, oy + 5, 5, 1, alpha(pal.wallDark, 0.4));
    }
    // fire extinguisher by the noticeboard
    R(a, nx + 46, 92, 14, 30, alpha(pal.shadow, 0.3));
    R(a, nx + 47, 94, 12, 26, pal.err);
    R(a, nx + 49, 89, 8, 7, pal.wallTrim);
    R(a, nx + 51, 96, 4, 9, alpha(pal.bubbleBg, 0.85));
    R(a, nx + 57, 100, 6, 4, pal.wallTrim);
    R(a, nx + 46, 118, 14, 3, pal.wallDark);
    // tall wall clock is drawn separately
    void ti;
    void wh;
  }

  function drawClock(a, pal, world, ti) {
    const c = world.layout.clock;
    const cx = c.x;
    const cy = c.y;
    const r = c.r;
    R(a, cx - r - 6, cy - r - 2, r * 2 + 12, r * 2 + 8, alpha(pal.shadow, 0.35));
    R(a, cx - r - 4, cy - r - 4, r * 2 + 8, r * 2 + 8, pal.wallTrim);
    a.beginPath();
    a.arc(cx, cy, r, 0, TAU);
    a.fillStyle = pal.bubbleBg;
    a.fill();
    a.beginPath();
    a.arc(cx, cy, r, 0, TAU);
    a.strokeStyle = pal.baseboard;
    a.lineWidth = 2;
    a.stroke();
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * TAU - Math.PI / 2;
      const inner = i % 3 === 0 ? r - 7 : r - 4;
      R(a, Math.round(cx + Math.cos(ang) * inner) - 1, Math.round(cy + Math.sin(ang) * inner) - 1, i % 3 === 0 ? 3 : 2, i % 3 === 0 ? 3 : 2, i % 3 === 0 ? pal.wallTrim : pal.textDim);
    }
    const date = ti.date;
    const mins = date.getMinutes() + date.getSeconds() / 60;
    const hours = (date.getHours() % 12) + mins / 60;
    a.save();
    a.translate(cx, cy);
    a.rotate((hours / 12) * TAU - Math.PI / 2);
    R(a, -2, -Math.round(r * 0.52), 4, Math.round(r * 0.52), pal.wallTrim);
    a.restore();
    a.save();
    a.translate(cx, cy);
    a.rotate((mins / 60) * TAU - Math.PI / 2);
    R(a, -1, -Math.round(r * 0.74), 3, Math.round(r * 0.74), pal.accent);
    a.restore();
    R(a, cx - 2, cy - 2, 4, 4, pal.accent);
    R(a, cx - r + 2, cy - r + 2, r, 1, alpha(pal.bubbleBg, 0.4));
  }

  // deterministic owner colour for the card's left strip / initials badge
  function ownerAccent(pal, name) {
    const src = str(name);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    const list = pal.confetti;
    return list[h % list.length];
  }

  function drawBoard(a, pal, world) {
    const b = world.layout.board;
    const cards = world.cards || [];
    const columns = world.boardColumns || [];
    // frame, shadow, marker tray
    R(a, b.x - 10, b.y - 6, b.w + 20, b.h + 18, alpha(pal.shadow, 0.4));
    R(a, b.x - 8, b.y - 8, b.w + 16, b.h + 16, pal.boardFrame);
    R(a, b.x - 4, b.y - 4, b.w + 8, b.h + 8, pal.wallTrim);
    R(a, b.x - 4, b.y - 4, b.w + 8, 2, pal.wallLight);
    R(a, b.x, b.y, b.w, b.h, pal.board);
    R(a, b.x, b.y, b.w, 4, alpha(pal.bubbleBg, 0.8));
    R(a, b.x, b.y + 4, b.w, 10, alpha(pal.bubbleBg, 0.2));
    R(a, b.x + 8, b.y + 34, b.w - 16, 1, alpha(pal.boardInk, 0.24));
    const cols = b.cols;
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      const colState = columns[i] || { total: 0, shown: 0 };
      const count = colState.total || 0;
      if (i > 0) R(a, col.x - 8, b.y + 8, 1, b.h - 16, alpha(pal.boardInk, 0.16));
      R(a, col.x - 2, b.y + 40, col.w + 4, b.h - 48, alpha(pal.boardInk, 0.035));
      // sticky header: coloured accent bar + status glyph + count pill
      const stCol = statusColor(pal, col.status);
      R(a, col.x, b.y + 21, 24, 4, stCol);
      R(a, col.x, b.y + 21, 24, 1, alpha(pal.bubbleBg, 0.5));
      const gx = col.x + 28;
      const gy = b.y + 18;
      if (col.status === 'pending') {
        R(a, gx, gy + 2, 3, 6, pal.boardInk);
        R(a, gx + 3, gy + 4, 3, 4, pal.boardInk);
      } else if (col.status === 'in_progress') {
        R(a, gx, gy + 2, 3, 8, pal.boardInk);
        R(a, gx + 3, gy + 4, 3, 4, pal.boardInk);
        R(a, gx + 6, gy + 6, 3, 1, pal.boardInk);
      } else {
        R(a, gx, gy + 6, 3, 2, pal.ok);
        R(a, gx + 3, gy + 8, 3, 2, pal.ok);
        R(a, gx + 5, gy + 3, 2, 5, pal.ok);
      }
      // count pill in the column header
      const pillW = Math.max(14, 10 + String(count).length * 5);
      const pillX = col.x + col.w - pillW;
      R(a, pillX, b.y + 19, pillW, 11, alpha(stCol, 0.24));
      R(a, pillX, b.y + 19, pillW, 1, alpha(stCol, 0.6));
      outline(a, pillX, b.y + 19, pillW, 11, alpha(stCol, 0.55), 1);
      T(a, String(count), pillX + pillW / 2, b.y + 27.5, alpha(pal.boardInk, 0.85), 'bold 10px ' + FONT_STACK, 'center', 'middle');
      // empty column: ghost slots so the board does not look "switched off"
      if (count === 0) {
        for (let g = 0; g < 2; g++) {
          const gy2 = col.y + g * 23;
          for (let dx = 0; dx < col.w - 8; dx += 4) {
            R(a, col.x + 2 + dx, gy2, 2, 1, alpha(pal.boardInk, 0.16));
            R(a, col.x + 2 + dx, gy2 + 15, 2, 1, alpha(pal.boardInk, 0.12));
          }
          R(a, col.x + 2, gy2, 1, 16, alpha(pal.boardInk, 0.14));
          R(a, col.x + col.w - 6, gy2, 1, 16, alpha(pal.boardInk, 0.14));
        }
      }
    }
    // sticky-note card pass
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const cw = card.w - 2;
      const ch2 = card.h - 2;
      const accent = ownerAccent(pal, card.ownerName);
      const stCol = statusColor(pal, card.status);
      // paper shadow + sheet
      R(a, card.x + 2, card.y + 3, cw, ch2, alpha(pal.boardInk, 0.24));
      R(a, card.x, card.y, cw, ch2, alpha(accent, 0.16));
      R(a, card.x + 1, card.y + 1, cw - 2, ch2 - 2, pal.boardCard);
      R(a, card.x, card.y, 5, ch2, accent);
      R(a, card.x, card.y, 5, 1, shade(accent, 0.25));
      outline(a, card.x, card.y, cw, ch2, alpha(pal.boardInk, 0.18), 1);
      // folded corner
      R(a, card.x + cw - 4, card.y + 1, 3, 3, alpha(pal.boardInk, 0.12));
      R(a, card.x + cw - 4, card.y + 1, 1, 1, alpha(pal.bubbleBg, 0.9));
      // owner initials badge
      const initials = (str(card.ownerName).trim().charAt(0) || '?').toUpperCase();
      R(a, card.x + 8, card.y + 3, 11, 11, accent);
      R(a, card.x + 8, card.y + 3, 11, 1, shade(accent, 0.3));
      T(a, initials, card.x + 13.5, card.y + 8.5, contrastInk(accent), 'bold 8px ' + FONT_STACK, 'center', 'middle');
      // two-line subject at a readable pseudo-text size
      const textX = card.x + 22;
      const maxChars = Math.max(8, Math.floor((cw - 30) / 3.15));
      let subject = str(card.subject) || '—';
      let line1 = subject;
      let line2 = '';
      if (subject.length > maxChars) {
        let cut = subject.slice(0, maxChars);
        const sp = cut.lastIndexOf(' ');
        if (sp > maxChars * 0.4) cut = cut.slice(0, sp);
        line1 = cut;
        let rest = subject.slice(cut.length).replace(/^[\s,.;:!?—-]+/, '');
        if (rest.length > maxChars) rest = rest.slice(0, maxChars - 1) + '…';
        line2 = rest;
      }
      T(a, line1, textX, card.y + 8, pal.cardInk, '6px ' + FONT_STACK, 'left', 'middle');
      if (line2) T(a, line2, textX, card.y + 15.5, alpha(pal.cardInk, 0.82), '6px ' + FONT_STACK, 'left', 'middle');
      // status chip + dependency / warning chips
      R(a, card.x + cw - 9, card.y + 3, 6, 6, stCol);
      if (card.status === 'completed') {
        R(a, card.x + cw - 8, card.y + 5, 2, 2, contrastInk(stCol));
        R(a, card.x + cw - 6, card.y + 4, 1, 4, contrastInk(stCol));
      } else if (card.status === 'in_progress') {
        R(a, card.x + cw - 8, card.y + 5, 3, 2, contrastInk(stCol));
      } else {
        R(a, card.x + cw - 8, card.y + 5, 1, 3, contrastInk(stCol));
      }
      let chipX = card.x + cw - 25;
      if (card.blocked > 0) {
        R(a, chipX, card.y + 12, 12, 7, alpha(pal.err, 0.2));
        R(a, chipX, card.y + 12, 2, 7, pal.err);
        T(a, '!' + card.blocked, chipX + 3, card.y + 16, alpha(pal.err, 0.9), 'bold 6px ' + FONT_STACK, 'left', 'middle');
        chipX -= 15;
      } else if (card.ready === false) {
        R(a, chipX, card.y + 12, 12, 7, alpha(pal.warn, 0.2));
        R(a, chipX, card.y + 12, 2, 7, pal.warn);
        T(a, '~', chipX + 4, card.y + 16, alpha(pal.warn, 0.9), 'bold 7px ' + FONT_STACK, 'left', 'middle');
      }
      if (card.warnings > 0) {
        R(a, chipX, card.y + 12, 6, 7, alpha(pal.warn, 0.24));
        R(a, chipX + 2, card.y + 13, 2, 5, pal.warn);
      }
    }
    if (world.boardColumns) {
      for (let i = 0; i < world.boardColumns.length; i++) {
        const c = world.boardColumns[i];
        if (c.total > c.shown) {
          T(a, '+' + (c.total - c.shown), c.x + c.w - 8, b.y + b.h - 7, alpha(pal.boardInk, 0.75), 'bold 9px ' + FONT_STACK, 'right');
        }
      }
    }
    // marker tray + magnets
    R(a, b.x + 8, b.y + b.h + 2, b.w - 16, 6, pal.wallTrim);
    R(a, b.x + 8, b.y + b.h + 2, b.w - 16, 2, pal.wallLight);
    const dots = [pal.err, pal.warn, pal.ok, pal.accent];
    for (let i = 0; i < 4; i++) R(a, b.x + 10 + i * 16, b.y + b.h - 14, 5, 5, dots[i]);
    for (let i = 0; i < 4; i++) R(a, b.x + 14 + i * 14, b.y + 6, 7, 7, alpha(dots[i], 0.9));
    R(a, b.x + b.w - 22, b.y + 58, 12, 4, pal.accent);
    R(a, b.x + b.w - 21, b.y + 62, 8, 3, pal.bubbleBg);
  }

  function drawShelf(a, pal, world, ti) {
    const r = world.layout.shelf;
    // team wall shelf: award / book rack
    R(a, r.x - 6, r.y - 5, r.w + 12, r.h + 12, alpha(pal.shadow, 0.38));
    R(a, r.x, r.y, r.w, r.h, pal.wallTrim);
    R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 4, pal.deskDark);
    for (let s = 0; s < 3; s++) {
      const sy = r.y + 10 + s * 30;
      R(a, r.x + 4, sy + 24, r.w - 8, 3, pal.desk);
      R(a, r.x + 4, sy, r.w - 8, 1, alpha(pal.deskLight, 0.4));
      const bookColors = [pal.shirt, pal.shirtAlt, pal.accent, pal.warn, pal.plant, pal.err, pal.coffee];
      let bx = r.x + 8;
      for (let i = 0; i < 8; i++) {
        const bw = 7 + ((i * 5 + s * 3) % 5);
        const bh = 14 + ((i * 7 + s * 5) % 8);
        if (bx + bw > r.x + r.w - 8) break;
        R(a, bx, sy + 24 - bh, bw, bh, bookColors[(i + s * 2) % bookColors.length]);
        R(a, bx, sy + 24 - bh, bw, 2, alpha(pal.bubbleBg, 0.3));
        R(a, bx, sy + 24 - bh, 2, bh, alpha(pal.wallDark, 0.16));
        bx += bw + 2;
      }
      if (s === 0) {
        R(a, r.x + r.w - 34, sy + 6, 10, 12, pal.warn);
        R(a, r.x + r.w - 32, sy + 18, 6, 5, pal.deskDark);
        R(a, r.x + r.w - 36, sy + 23, 14, 2, pal.warn);
        R(a, r.x + r.w - 46, sy + 8, 9, 14, pal.accent);
        R(a, r.x + r.w - 44, sy + 10, 5, 4, alpha(pal.bubbleBg, 0.8));
      }
      if (s === 2) {
        drawPlant(a, pal, r.x + r.w - 40, sy - 4, 16, 7, num(world.time, 0));
      }
    }
    if (ti.phase === 'night') R(a, r.x, r.y, r.w, r.h, alpha(pal.bg, 0.14));
  }

  function drawPlant(a, pal, x, y, size, seed, time) {
    const s = clamp(size, 10, 34);
    const sway = Math.round(Math.sin(time * 1.25 + seed * 1.7) * 1.2);
    a.beginPath();
    a.ellipse(px(x + s / 2), px(y + s * 0.74), s * 0.52, s * 0.2, 0, 0, TAU);
    a.fillStyle = alpha(pal.shadow, 0.4);
    a.fill();
    // pot
    const potY = y + s * 0.52;
    R(a, x + s * 0.24, potY, s * 0.52, 3, pal.potDark);
    R(a, x + s * 0.26, potY + 3, s * 0.48, s * 0.28, pal.pot);
    R(a, x + s * 0.26, potY + 3, 2, s * 0.26, shade(pal.pot, 0.12));
    R(a, x + s * 0.3, potY + s * 0.3, s * 0.4, 2, pal.potDark);
    // leaves: layered pixel clumps with a light top-left and a dark underside
    const cx = x + s / 2;
    const baseY = potY - 1;
    R(a, cx - 2 + sway, baseY - s * 0.36, 3, s * 0.36, pal.plantDark);
    const clumps = [
      [-0.3, -0.5, 0.24, 0.22, pal.plantDark],
      [0.06, -0.52, 0.26, 0.2, pal.plant],
      [-0.16, -0.68, 0.22, 0.2, pal.plantLight],
      [0.12, -0.66, 0.18, 0.18, pal.plant],
      [-0.34, -0.34, 0.18, 0.16, pal.plantDark],
      [0.22, -0.4, 0.18, 0.16, pal.plant],
      [-0.04, -0.8, 0.16, 0.16, pal.plantLight],
      [-0.24, -0.6, 0.16, 0.14, pal.plant],
    ];
    for (let i = 0; i < clumps.length; i++) {
      const c = clumps[i];
      R(a, cx + c[0] * s + sway, baseY + c[1] * s, c[2] * s, c[3] * s, c[4]);
    }
    R(a, cx - s * 0.1 + sway, baseY - s * 0.9, s * 0.2, 2, pal.plantLight);
  }

  // Batch 2: hanging pendant lamps are gone (the user read them as "lying on the
  // floor"). What remains is diffuse AMBIENT light: a wide soft dithered pool
  // with no bright core and no visible object, tuned per zone so lighting still
  // feels intentional (pods / kitchen / meeting / lounge / bottom strip).
  const POOL_TUNING = {
    pod: { rx: 96, ry: 36, alpha: 0.78 },
    corridor: { rx: 122, ry: 46, alpha: 0.62 },
    lead: { rx: 100, ry: 38, alpha: 0.72 },
    lounge: { rx: 88, ry: 34, alpha: 0.66 },
    kitchen: { rx: 92, ry: 36, alpha: 0.8 },
    meeting: { rx: 104, ry: 40, alpha: 0.7 },
    nook: { rx: 84, ry: 32, alpha: 0.6 },
    huddle: { rx: 100, ry: 38, alpha: 0.7 },
  };

  function lightPool(a, pal, x, y, time, seed, scale, kind) {
    const warm = paletteEmit(pal);
    const reduced = pal.__reduced;
    const flick = reduced ? 1 : 0.96 + 0.04 * Math.sin(time * 3.1 + seed * 1.7);
    const tune = POOL_TUNING[kind] || POOL_TUNING.pod;
    const s = scale || 1;
    const rx = tune.rx * s;
    const ry = tune.ry * s;
    const cy = y + 24 * s;
    const rows = Math.max(3, Math.ceil(ry / 2));
    for (let row = 0; row < rows; row++) {
      const dy = row * 2 + 1;
      const k = dy / ry;
      // wide, soft falloff: low per-row alpha, no plateau and no bright core
      const w = rx * Math.sqrt(Math.max(0, 1 - k * k));
      const al = Math.min(0.032, (tune.alpha * 0.12 * (1.15 - k * 0.8)) / rows) * flick;
      const bite = ((row + (Math.floor(Math.abs(seed) * 17) % 2)) % 2) ? 2 : 0;
      const ww = Math.max(2, w - bite);
      const yy = Math.round(cy + dy);
      R(a, x - ww, yy, ww * 2, 2, alpha(warm, al));
      R(a, x - ww, Math.round(cy - dy - 2), ww * 2, 2, alpha(warm, al));
    }
    // very wide, very faint bounce halo (ambient, still lighter than the floor)
    a.beginPath();
    a.ellipse(x, cy, rx * 1.35, ry * 1.35, 0, 0, TAU);
    a.fillStyle = alpha(warm, 0.02 * tune.alpha * flick);
    a.fill();
  }

  function drawFloorLamp(a, pal, r, time) {
    const warm = paletteEmit(pal);
    const reduced = pal.__reduced;
    const flick = reduced ? 1 : 0.9 + 0.1 * Math.sin(time * 4.2 + r.x * 0.2);
    const cx = Math.round(r.x + r.w / 2);
    lightPool(a, pal, cx, r.y + 22, time, r.x * 0.03, 0.62);
    a.beginPath();
    a.ellipse(cx, r.y + 36, 13, 5, 0, 0, TAU);
    a.fillStyle = pal.metalDark;
    a.fill();
    R(a, cx - 1, r.y + 12, 3, 24, pal.metalDark);
    // tapered shade (wider at the bottom), warm inner glow
    for (let i = 0; i < 6; i++) {
      const w = 8 + i;
      R(a, cx - w, r.y + 2 + i * 2, w * 2, 2, i < 2 ? pal.leatherDark : shade(pal.leatherDark, 0.05 + i * 0.03));
    }
    R(a, cx - 14, r.y + 13, 28, 3, alpha(warm, 0.9 * flick));
    R(a, cx - 8, r.y + 14, 16, 2, alpha(mix(warm, '#ffffff', 0.5), 0.95));
    R(a, cx - 14, r.y + 13, 28, 1, alpha(pal.bubbleBg, 0.3));
  }

  function drawLampPools(a, pal, world, time) {
    const lamps = world.layout.lamps || [];
    pal.__reduced = !!world.reducedMotion;
    for (let li = 0; li < lamps.length; li++) {
      const lamp = lamps[li];
      lightPool(a, pal, lamp.x, lamp.y + 20, time, lamp.x * 0.07 + lamp.y * 0.03, 1, lamp.kind);
    }
    delete pal.__reduced;
  }

  function paletteEmit(pal) {
    return pal.emit;
  }

  // Dynamic steam pass: coffee machine + kettle wisps animate every frame.
  function drawSteamPass(a, pal, world, time) {
    const K = world.layout.kitchen;
    if (!K) return;
    const cm = K.coffeeMachine;
    if (cm) {
      steamWisp(a, pal, cm.x + 12, cm.y - 2, time, 0.0, 18);
      steamWisp(a, pal, cm.x + 20, cm.y - 2, time, 0.37, 14);
    }
    if (K.kettle) steamWisp(a, pal, K.kettle.x + 8, K.kettle.y - 6, time, 0.6, 10);
    if (K.cooler) {
      for (let i = 0; i < 3; i++) {
        const st = (time * 0.8 + i * 0.4) % 1;
        R(a, K.cooler.x + 8 + i * 6, K.cooler.y + 18 - st * 12, 2, 2, alpha(pal.bubbleBg, 0.45 * (1 - st)));
      }
    }
  }

  function drawDustMotes(a, pal, world, time) {
    const r = world.layout.window;
    const count = 18;
    for (let i = 0; i < count; i++) {
      const seed = i * 41.7;
      const drift = world.reducedMotion ? 0 : time * (4 + (i % 4) * 1.6);
      const x = r.x + 12 + ((seed * 17 + drift) % (r.w - 24));
      const y = r.y + r.h + 20 + ((Math.sin(drift * 0.12 + seed) * 0.5 + 0.5) * 52) + (i % 5) * 8;
      const al = 0.12 + 0.1 * (Math.sin(time * 1.3 + i) * 0.5 + 0.5);
      R(a, x, y, 2, 2, alpha(pal.bubbleBg, al));
    }
  }

  // ---- glass partitions -----------------------------------------------------
  function drawGlassWall(a, pal, seg, vertical) {
    const night = luminance(pal.bg) < 0.4;
    const fill = night ? alpha(pal.accent, 0.14) : alpha(pal.bubbleBg, 0.5);
    const frame = mix(pal.wallTrim, pal.bubbleBg, 0.5);
    const frameDark = shade(pal.wallTrim, -0.1);
    if (vertical) {
      // 1px outer frame, 2px glazing, 1px inner rail
      R(a, seg.x, seg.y, seg.w, seg.h, alpha(fill, 0.6));
      R(a, seg.x, seg.y, 1, seg.h, frame);
      R(a, seg.x + seg.w - 1, seg.y, 1, seg.h, frameDark);
      R(a, seg.x + 1, seg.y, 1, seg.h, alpha(pal.bubbleBg, night ? 0.35 : 0.8));
      R(a, seg.x + seg.w - 2, seg.y, 1, seg.h, alpha(fill, 0.85));
      // mullion posts every 36px + sheen dashes
      for (let y = seg.y + 2; y < seg.y + seg.h - 2; y += 36) {
        R(a, seg.x - 1, y, seg.w + 2, 3, frame);
        R(a, seg.x - 1, y, seg.w + 2, 1, alpha(pal.screenLine, 0.4));
      }
      for (let y = seg.y + 6; y < seg.y + seg.h - 6; y += 12) {
        R(a, seg.x + 1, y, seg.w - 2, 2, alpha(pal.bubbleBg, night ? 0.16 : 0.4));
      }
      R(a, seg.x - 1, seg.y + seg.h - 6, seg.w + 2, 6, pal.baseboard);
      R(a, seg.x - 1, seg.y + seg.h - 6, seg.w + 2, 1, pal.wallLight);
      R(a, seg.x + seg.w, seg.y, 2, seg.h, alpha(pal.shadow, 0.3));
    } else {
      R(a, seg.x, seg.y, seg.w, seg.h, alpha(fill, 0.6));
      R(a, seg.x, seg.y, seg.w, 1, frame);
      R(a, seg.x, seg.y + seg.h - 1, seg.w, 1, frameDark);
      R(a, seg.x, seg.y + 1, seg.w, 1, alpha(pal.bubbleBg, night ? 0.35 : 0.8));
      R(a, seg.x, seg.y + seg.h - 2, seg.w, 1, alpha(fill, 0.85));
      for (let x = seg.x + 2; x < seg.x + seg.w - 2; x += 36) {
        R(a, x, seg.y - 1, 3, seg.h + 2, frame);
        R(a, x, seg.y - 1, 1, seg.h + 2, alpha(pal.screenLine, 0.4));
      }
      for (let x = seg.x + 6; x < seg.x + seg.w - 6; x += 12) {
        R(a, x, seg.y + 1, 2, seg.h - 2, alpha(pal.bubbleBg, night ? 0.16 : 0.4));
      }
      R(a, seg.x, seg.y + seg.h, seg.w, 2, alpha(pal.shadow, 0.32));
      // soft reflection band across the glazing
      for (let rb = 0; rb < 3; rb++) {
        R(a, seg.x + 6 + rb * 30, seg.y + 2, 10, seg.h - 5, alpha(pal.screenLine, 0.07));
      }
    }
    // corner posts
    R(a, seg.x - 2, seg.y - 2, 5, 5, pal.wallTrim);
    R(a, seg.x - 2, seg.y - 2, 5, 1, pal.wallLight);
    R(a, seg.x + seg.w - 3, seg.y + seg.h - 3, 5, 5, pal.wallTrim);
  }

  function drawDoorFrame(a, pal, d) {
    const vertical = d.h >= d.w;
    if (vertical) {
      R(a, d.x, d.y - 3, 3, d.h + 6, pal.wallTrim);
      R(a, d.x + d.w - 3, d.y - 3, 3, d.h + 6, pal.wallTrim);
      R(a, d.x + 1, d.y - 3, 1, d.h + 6, pal.wallLight);
      // open door leaf swung into the room
      R(a, d.x + 2, d.y + 4, 12, 3, pal.wallTrim);
      R(a, d.x + 2, d.y + 4, 12, 1, pal.wallLight);
      R(a, d.x + 11, d.y + d.h - 10, 3, 6, pal.wallTrim);
      // floor mat
      R(a, d.x - 2, d.y + 2, d.w + 4, d.h - 4, alpha(pal.bubbleBg, 0.07));
    } else {
      R(a, d.x - 3, d.y, d.w + 6, 3, pal.wallTrim);
      R(a, d.x - 3, d.y + d.h - 3, d.w + 6, 3, pal.wallTrim);
      R(a, d.x - 3, d.y + 1, d.w + 6, 1, pal.wallLight);
      R(a, d.x + 4, d.y + 2, 3, 12, pal.wallTrim);
      R(a, d.x + d.w - 10, d.y + 2, 3, 6, pal.wallTrim);
      R(a, d.x + 2, d.y - 2, d.w - 4, d.h + 4, alpha(pal.bubbleBg, 0.07));
    }
  }

  // Character sprite: ~1.46x the previous size, integer pixel dimensions so the
  // art layer stays crisp when upscaled. All offsets are relative to the feet (y).
  function drawHair(a, style, x, y, pal) {
    const hair = pal.hair;
    const dark = pal.hairDark;
    switch (style % 6) {
      case 0: // short
        R(a, x - 7, y - 3, 14, 4, hair);
        R(a, x - 7, y + 1, 2, 5, dark);
        R(a, x + 5, y + 1, 2, 5, dark);
        break;
      case 1: // bob
        R(a, x - 7, y - 4, 14, 9, hair);
        R(a, x - 8, y - 1, 2, 7, dark);
        R(a, x + 6, y - 1, 2, 7, dark);
        break;
      case 2: // spiky
        R(a, x - 7, y - 3, 14, 4, hair);
        R(a, x - 6, y - 6, 2, 3, hair);
        R(a, x - 1, y - 7, 3, 4, hair);
        R(a, x + 4, y - 6, 2, 3, hair);
        break;
      case 3: // cropped / balding
        R(a, x - 7, y - 2, 14, 2, dark);
        R(a, x - 7, y, 1, 4, dark);
        R(a, x + 6, y, 1, 4, dark);
        break;
      case 4: // ponytail
        R(a, x - 7, y - 3, 14, 6, hair);
        R(a, x + 4, y + 3, 4, 7, dark);
        R(a, x + 3, y + 9, 4, 2, hair);
        break;
      default: // curly
        R(a, x - 7, y - 4, 14, 4, hair);
        R(a, x - 8, y - 2, 2, 7, dark);
        R(a, x + 6, y - 2, 2, 7, dark);
        R(a, x - 5, y - 1, 3, 2, hair);
        R(a, x + 2, y - 1, 3, 2, hair);
        break;
    }
  }

  function lookShiftPx(ent) {
    return clamp(num(ent.lookX, 0), -1, 1) * 2;
  }

  function shirtColor(ent, pal) {
    const base = ent.shirtKind % 2 === 0 ? pal.shirt : pal.shirtAlt;
    const shift = ((ent.seed % 7) - 3) * 0.015;
    return shade(base, shift);
  }

  function drawAgentArt(a, pal, world, ent, selected, hovered, time) {
    const x = px(ent.x);
    const baseY = px(ent.y);
    const walking = ent.phase === 'walk';
    const provisioning = ent.status === 'provisioning';
    const failed = ent.status === 'failed';
    const bob = walking ? Math.round(Math.sin(ent.walkPhase * 2) * 2) : 0;
    const y = baseY + bob;

    // contact shadow: a soft halo plus a tighter dark core so the agent sits on the carpet
    a.beginPath();
    a.ellipse(x, baseY + 4, walking ? 12 : 13, 5, 0, 0, TAU);
    a.fillStyle = pal.shadowSoft;
    a.fill();
    a.beginPath();
    a.ellipse(x, baseY + 3, walking ? 8 : 9, 3, 0, 0, TAU);
    a.fillStyle = pal.contact;
    a.fill();

    if (provisioning) {
      const t = clamp(num(ent.materialT, 0), 0, 1);
      a.save();
      a.globalAlpha = 0.2 + 0.8 * t;
      drawCharacterBody(a, pal, ent, x, y, time, failed, walking, false, 0);
      a.restore();
      // dissolve pixels converging on the body
      for (let i = 0; i < 8; i++) {
        const ang = (ent.seed + i * 1.7) + time * (1.5 + i * 0.2);
        const rad = (1 - t) * (34 + i * 4);
        const px2 = x + Math.cos(ang) * rad;
        const py2 = y - 18 + Math.sin(ang) * rad * 0.7;
        R(a, px2, py2, 2, 2, alpha(pal.accent, 0.5 + 0.4 * Math.sin(time * 5 + i)));
      }
      const pad = ent.pad || world.layout.padSlots[0];
      if (pad) {
        a.beginPath();
        a.ellipse(px(pad.x), px(pad.y) + 2, 14, 4, 0, 0, TAU);
        a.fillStyle = alpha(pal.accent, 0.1 + 0.18 * t);
        a.fill();
      }
      return;
    }

    // selection / hover ground ring (under the chair)
    if (selected) {
      const pulse = 0.5 + 0.35 * Math.sin(time * 5);
      a.beginPath();
      a.ellipse(x, baseY + 4, 19, 6, 0, 0, TAU);
      a.strokeStyle = alpha(pal.selection, pulse);
      a.lineWidth = 2;
      a.stroke();
    } else if (hovered) {
      a.beginPath();
      a.ellipse(x, baseY + 4, 18, 6, 0, 0, TAU);
      a.strokeStyle = alpha(pal.bubbleBg, 0.4);
      a.lineWidth = 1;
      a.stroke();
    }

    drawCharacterBody(a, pal, ent, x, y, time, failed, walking, true, 0);

    // 1px window-light rim on the silhouette (dark theme only): keeps agents
    // readable against the dark carpet without breaking the face-free back view
    if (pal.dark && !failed) {
      const sideWalk = walking && (ent.moveDir === 'left' || ent.moveDir === 'right');
      const rimX = sideWalk ? x - 7 : x - 10;
      R(a, rimX, y - 42, 1, 14, pal.rim);
      R(a, rimX + 1, y - 43, sideWalk ? 7 : 9, 1, alpha(pal.bubbleBg, 0.12));
    }

    // ---- carried items (choreography tells the story without labels)
    if (ent.carry === 'envelope') {
      const bobE = walking ? Math.round(Math.sin(ent.walkPhase * 2) * 1) : 0;
      const ex = x + 10 + lookShiftPx(ent);
      const ey = y - (failed ? 48 : 58) + bobE;
      R(a, ex, ey, 11, 8, pal.bubbleBg);
      R(a, ex, ey, 11, 1, shade(pal.bubbleBg, -0.18));
      R(a, ex + 1, ey + 1, 4, 2, alpha(pal.bubbleBorder, 0.9));
      R(a, ex + 6, ey + 1, 4, 2, alpha(pal.bubbleBorder, 0.9));
      R(a, ex + 5, ey + 4, 1, 2, alpha(pal.bubbleBorder, 0.9));
    } else if (ent.carry === 'mug' && !walking) {
      R(a, x + 8, y - 30, 7, 7, pal.bubbleBg);
      R(a, x + 8, y - 30, 7, 1, shade(pal.bubbleBg, -0.2));
      R(a, x + 15, y - 28, 2, 4, pal.bubbleBg);
      R(a, x + 9, y - 29, 5, 2, pal.coffee);
      const st = (time * 0.9) % 1;
      R(a, x + 10, y - 33 - st * 5, 1, 2, alpha(pal.bubbleBg, 0.5 * (1 - st)));
    } else if (ent.carry === 'mug') {
      R(a, x + 8, y - 24, 7, 7, pal.bubbleBg);
      R(a, x + 15, y - 22, 2, 4, pal.bubbleBg);
      R(a, x + 9, y - 23, 5, 2, pal.coffee);
    } else if (ent.carry === 'sticky') {
      R(a, x - 10, y - 30, 8, 8, pal.warn);
      R(a, x - 8, y - 27, 4, 1, alpha(pal.wallDark, 0.4));
    }
    // failed / concern ping above the head
    if (ent.lookUp && ent.status !== 'failed') {
      const b = Math.round(Math.sin(time * 6) * 1);
      R(a, x + 10, y - 52 + b, 3, 8, alpha(pal.accent, 0.85));
      R(a, x + 10, y - 42 + b, 3, 3, alpha(pal.accent, 0.85));
    }

    // alarm lamp for failed agents: mounted on the desk corner so the
    // name/status overlays never cover it
    if (failed) {
      const glow = 0.35 + 0.65 * Math.abs(Math.sin(time * 4 + ent.seed));
      const desk = ent.desk;
      if (desk) {
        const lx = px(desk.x + desk.w - 15);
        const ly = px(desk.y + 6);
        R(a, lx - 4, ly - 2, 12, 11, alpha(pal.err, 0.12 * glow));
        R(a, lx, ly, 8, 7, pal.monitorDark);
        R(a, lx + 2, ly + 2, 4, 4, alpha(pal.err, glow));
        R(a, lx + 3, ly + 7, 2, 3, pal.wallTrim);
      } else {
        R(a, x - 7, y - 56, 14, 8, pal.monitorDark);
        R(a, x - 4, y - 51, 8, 5, alpha(pal.err, glow));
        R(a, x - 11, y - 59, 22, 13, alpha(pal.err, 0.12 * glow));
      }
    }
    // occasional typing spark above the hands
    if (ent.status === 'running' && !walking) {
      const spark = Math.sin(ent.typingPhase * 5.1 + ent.seed);
      if (spark > 0.94) R(a, x + 11, y - 44, 2, 2, pal.accent);
      else if (spark < -0.92) R(a, x - 12, y - 43, 2, 2, pal.accent);
    }
    // "ping" indicator when someone just spoke to this agent
    if (ent.pingTtl > 0 && ent.status !== 'failed') {
      const bob2 = Math.round(Math.sin(time * 8) * 1);
      R(a, x + 10, y - 46 + bob2, 3, 9, pal.accent);
      R(a, x + 10, y - 34 + bob2, 3, 3, pal.accent);
    }
  }

  // Walking pose keeps the side/front-ish view; seated pose is a strict BACK VIEW
  // (camera behind the agent, agent faces the monitor up-screen).
  function drawCharacterBody(a, pal, ent, x, y, time, failed, walking, withBadge, chairW) {
    if (walking) {
      const dir = ent.moveDir;
      if (dir === 'up') {
        drawWalkingBack(a, pal, ent, x, y, time, failed, withBadge);
        return;
      }
      if (dir === 'left' || dir === 'right') {
        a.save();
        a.translate(x, y);
        if (dir === 'left') a.scale(-1, 1);
        drawWalkingSide(a, pal, ent, 0, 0, time, failed, withBadge);
        a.restore();
        return;
      }
      drawWalkingBody(a, pal, ent, x, y, time, failed, withBadge);
      return;
    }
    drawSeatedBackBody(a, pal, ent, x, y, time, failed, withBadge);
    void chairW;
  }

  function drawWalkingBody(a, pal, ent, x, y, time, failed, withBadge) {
    const shirt = shirtColor(ent, pal);
    const headDrop = failed ? 4 : 0;
    // Batch 1: two deterministic walk variants (arm/leg swing amplitude + phase)
    const swingAmp = ent.swing === 1 ? 2 : 3;
    const swing = Math.round(Math.sin(ent.walkPhase) * swingAmp);
    R(a, x - 7, y - 11, 5, 10 + swing, pal.pantsDark);
    R(a, x + 2, y - 11 - swing, 5, 10 - swing, pal.pants);
    R(a, x - 9, y - 26, 18, 15, shirt);
    R(a, x - 9, y - 26, 18, 3, shade(shirt, 0.14));
    R(a, x - 9, y - 26, 3, 15, shade(shirt, -0.16));
    if (ent.shirtKind === 1) R(a, x - 3, y - 23, 3, 12, shade(shirt, -0.2));
    else if (ent.shirtKind === 2) R(a, x - 9, y - 18, 18, 3, pal.shirtAlt);
    else if (ent.shirtKind === 3) {
      R(a, x - 9, y - 24, 3, 13, pal.shirtAlt);
      R(a, x + 6, y - 24, 3, 13, pal.shirtAlt);
    }
    const armSwing = Math.round(Math.sin(ent.walkPhase + (ent.swing === 1 ? -1 : 1)) * (ent.swing === 1 ? 2 : 2));
    R(a, x - 12, y - 24 + (ent.swing === 1 ? armSwing : 0), 3, 10 + (ent.swing === 1 ? -armSwing : armSwing), shade(shirt, -0.1));
    R(a, x + 9, y - 24 + (ent.swing === 1 ? -armSwing : 0), 3, 10 + (ent.swing === 1 ? armSwing : -armSwing), shade(shirt, -0.1));
    R(a, x - 9, y - 15, 4, 5, pal.skin);
    R(a, x + 5, y - 15, 4, 5, pal.skin);
    const headY = y - 38 + headDrop;
    const lookShift = clamp(num(ent.lookX, 0), -1, 1) * 2;
    const hx = x + lookShift;
    R(a, hx - 7, headY, 14, 12, pal.skin);
    R(a, hx - 7, headY + 11, 14, 1, pal.skinDark);
    R(a, hx - 7, headY + 2, 2, 6, pal.skinLight);
    R(a, hx + 5, headY + 2, 2, 6, pal.skinDark);
    drawHair(a, ent.hair, hx, headY, pal);
    // eyes + blink for the front-facing walk
    const blinkCycle = (num(ent.blinkPhase, 0) + (ent.seed || 0) * 0.013) % 3.4;
    const blink = blinkCycle > 3.24;
    if (blink) {
      R(a, hx - 4, headY + 5, 3, 1, pal.skinDark);
      R(a, hx + 2, headY + 5, 3, 1, pal.skinDark);
    } else {
      R(a, hx - 4, headY + 4, 2, 2, pal.hairDark);
      R(a, hx + 3, headY + 4, 2, 2, pal.hairDark);
    }
    R(a, hx - 1, headY + 8, 3, 1, pal.skinDark);
    if (withBadge && ent.role === 'lead') {
      R(a, x - 9, y - 26, 18, 3, pal.accent);
      R(a, x - 12, y - 24, 3, 5, pal.accent);
      R(a, x + 9, y - 24, 3, 5, pal.accent);
    }
    void time;
  }

  // Walking away from the camera (up-screen): full back view, no face pixels,
  // scissoring legs, arms swinging at the sides.
  function drawWalkingBack(a, pal, ent, x, y, time, failed, withBadge) {
    const shirt = shirtColor(ent, pal);
    const headDrop = failed ? 4 : 0;
    const swing = Math.round(Math.sin(ent.walkPhase) * (ent.swing === 1 ? 2 : 3));
    const armSwing = Math.round(Math.sin(ent.walkPhase + (ent.swing === 1 ? -1 : 1)) * 2);
    R(a, x - 6, y - 14, 5, 13 + swing, pal.pantsDark);
    R(a, x + 1, y - 14 - swing, 5, 13 - swing, pal.pants);
    R(a, x - 9, y - 30, 18, 16, shirt);
    R(a, x - 9, y - 30, 18, 2, shade(shirt, 0.16));
    R(a, x - 8, y - 28, 1, 13, shade(shirt, -0.15));
    R(a, x + 7, y - 28, 1, 13, shade(shirt, -0.15));
    R(a, x - 1, y - 27, 2, 10, shade(shirt, -0.2));
    if (ent.shirtKind === 3) {
      R(a, x - 9, y - 29, 4, 14, pal.shirtAlt);
      R(a, x + 5, y - 29, 4, 14, pal.shirtAlt);
    } else if (ent.shirtKind === 2) {
      R(a, x - 9, y - 24, 18, 3, pal.shirtAlt);
    }
    const sleeve = shade(shirt, -0.1);
    R(a, x - 12, y - 28 + armSwing, 3, 9, sleeve);
    R(a, x + 9, y - 28 - armSwing, 3, 9, sleeve);
    R(a, x - 12, y - 19 + armSwing, 3, 4, pal.skin);
    R(a, x + 9, y - 19 - armSwing, 3, 4, pal.skin);
    const headY = y - 44 + headDrop;
    const lookShift = clamp(num(ent.lookX, 0), -1, 1) * 2;
    R(a, x - 7 + lookShift, headY, 14, 12, pal.hair);
    drawHairBack(a, ent.hair, x + lookShift, headY, pal);
    R(a, x - 3 + lookShift, headY + 11, 6, 2, pal.skinDark);
    if (withBadge && ent.role === 'lead') {
      R(a, x - 9, y - 29, 4, 4, pal.accent);
      R(a, x + 5, y - 29, 4, 4, pal.accent);
    }
    void time;
  }

  // Side/profile walk (canonical facing right; mirrored by the caller for left).
  // Narrow body, one arm + overlapping legs, hair covering the back of the head,
  // only a 1px nose hint at the leading edge.
  function drawWalkingSide(a, pal, ent, x, y, time, failed, withBadge) {
    const shirt = shirtColor(ent, pal);
    const headDrop = failed ? 3 : 0;
    const swing = Math.round(Math.sin(ent.walkPhase) * (ent.swing === 1 ? 2 : 3));
    const armSwing = Math.round(Math.sin(ent.walkPhase + Math.PI) * (ent.swing === 1 ? 2 : 3));
    // legs (one behind the other)
    R(a, x - 4, y - 14, 4, 13 + swing, pal.pantsDark);
    R(a, x + 1, y - 14, 4, 13 - swing, pal.pants);
    R(a, x + 1, y - 4 + swing, 5, 3, pal.pantsDark); // leading foot
    // torso (narrow side silhouette)
    R(a, x - 5, y - 30, 10, 16, shirt);
    R(a, x - 5, y - 30, 10, 2, shade(shirt, 0.16));
    R(a, x - 5, y - 28, 2, 14, shade(shirt, -0.16));
    R(a, x + 3, y - 26, 1, 11, shade(shirt, -0.12));
    // visible arm on the leading side + hand
    R(a, x + 1, y - 28 + armSwing, 3, 10, shade(shirt, -0.1));
    R(a, x + 1, y - 19 + armSwing, 3, 4, pal.skin);
    // head profile: skin at the face side, hair mass on top/back
    const hy = y - 42 + headDrop;
    R(a, x - 4, hy, 11, 12, pal.skin);
    R(a, x - 4, hy + 11, 11, 1, pal.skinDark);
    R(a, x - 5, hy - 2, 11, 3, pal.hair);   // top of hair
    R(a, x - 5, hy, 5, 10, pal.hair);       // back of the head (trailing side)
    R(a, x - 5, hy + 1, 1, 8, pal.hairDark);
    if (ent.hair === 1) R(a, x - 6, hy + 2, 2, 8, pal.hairDark);
    if (ent.hair === 4) { R(a, x - 6, hy + 7, 3, 7, pal.hairDark); R(a, x - 7, hy + 12, 3, 3, pal.hair); }
    if (ent.hair === 5) { R(a, x - 5, hy + 10, 11, 2, pal.hairDark); }
    R(a, x + 3, hy + 4, 2, 2, pal.hairDark);            // eye hint
    R(a, x + 7, hy + 6, 1, 2, pal.skinDark);            // nose hint
    R(a, x - 1, hy + 11, 5, 2, pal.skinDark);           // neck
    if (withBadge && ent.role === 'lead') {
      R(a, x - 5, y - 29, 3, 4, pal.accent);
      R(a, x + 2, y - 29, 3, 4, pal.accent);
    }
    void time;
  }

  // 3x3 hand resting on the keyboard: skinLight highlight top-left, darker knuckle row
  function drawKeyHand(a, pal, hx, hy) {
    R(a, hx, hy, 3, 2, pal.skin);
    R(a, hx, hy, 1, 1, pal.skinLight);
    R(a, hx, hy + 2, 3, 1, pal.skinDark);
  }

  function drawSeatedBackBody(a, pal, ent, x, y, time, failed, withBadge) {
    const shirt = shirtColor(ent, pal);
    const slump = failed ? 3 : 0;
    const typing = ent.status === 'running';
    const coffee = ent.coffeeTtl > 0 && !failed;
    const sipping = num(ent.sipTtl, 0) > 0 && !failed;
    const drink = coffee || sipping;
    const stretch = num(ent.stretchT, 0) > 0 && !failed;
    // idle micro-poses: 0 neutral, 1 look-around, 2 lean-back (with a sip)
    const idlePose = (typing || failed) ? 0 : num(ent.idlePose, 0);
    const idleBack = idlePose === 2 && !drink && !stretch;
    const idleTurn = idlePose === 1 ? clamp(num(ent.lookX, 0), -1, 1) : 0;
    // breathing: slow shoulder rise, a touch faster while typing
    const breath = Math.sin(time * (typing ? 1.7 : 1.25) + (ent.seed || 0) * 0.01);
    const bob = (typing ? (Math.sin(ent.typingPhase * 2.4) > 0 ? 1 : 0) : 0) + (breath > 0.55 ? 1 : 0);
    // slow deterministic typing lean towards the monitor (no jitter): the torso,
    // shoulders and head shift 1px up-screen, the hands stay on the keys
    const leanCycle = Math.sin(time * 0.9 + (ent.seed || 0) * 0.013);
    const lean = (typing && !drink && !failed && !stretch && leanCycle > 0.35) ? 1 : 0;
    const nod = (Math.sin(time * 0.9 + (ent.seed || 0)) > 0.985) ? 1 : 0;
    const headY = y - 38 + (failed ? 4 : 0) + (drink ? -1 : 0) + bob + nod - (stretch ? 1 : 0) - lean
      + (idleBack ? 2 : 0);
    const ty = y - 26 + slump + bob - lean + (idleBack ? 1 : 0);
    const sleeve = shade(shirt, -0.09);
    // hands are anchored to the keyboard rows and never follow the lean
    const handBase = Math.min(y - 43, headY - 6);
    // hips (mostly covered by the chair back drawn afterwards)
    R(a, x - 6, y - 11, 5, 9, pal.pantsDark);
    R(a, x + 2, y - 11, 5, 9, pal.pants);
    // back of the shirt (shoulders narrow 1px per side while leaning in)
    const tX = x - 9 + lean + idleTurn;
    const tW = 18 - lean * 2;
    R(a, tX, ty, tW, 15 - bob, shirt);
    R(a, tX, ty, tW, 2, shade(shirt, 0.16));      // shoulder line (lit from the window)
    R(a, tX, ty + 2, 1, 12 - bob, shade(shirt, -0.15));
    R(a, tX + tW - 1, ty + 2, 1, 12 - bob, shade(shirt, -0.15));
    R(a, x - 1, ty + 3, 2, 9 - bob, shade(shirt, -0.2)); // spine seam
    // shirt back patterns
    if (ent.shirtKind === 1) {
      R(a, x - 5, ty + 2, 3, 11, shade(shirt, -0.18));
      R(a, x + 2, ty + 2, 3, 11, shade(shirt, -0.18));
    } else if (ent.shirtKind === 2) {
      R(a, x - 9, ty + 5, 18, 3, pal.shirtAlt);
      R(a, x - 9, ty, 18, 1, alpha(pal.bubbleBg, 0.18));
    } else if (ent.shirtKind === 3) {
      R(a, x - 9, ty + 1, 4, 13 - bob, pal.shirtAlt);
      R(a, x + 5, ty + 1, 4, 13 - bob, pal.shirtAlt);
    }
    // Arms (camera behind the agent, desk up-screen): the roots of the arms are
    // tiny sleeve hints at the shoulders, hidden by the torso; only two 2x3 skin
    // nubs peek out beyond the head, right on the keyboard row.
    if (!drink && !stretch) {
      // sleeve hints, drawn before the torso so the shoulders hide their roots
      R(a, x - 10, ty - 5, 3, 7, sleeve);
      R(a, x + 8, ty - 5, 3, 7, sleeve);
      if (idleBack) {
        // leaning back: hands come off the keys and rest on the lap
        drawKeyHand(a, pal, x - 10, ty - 2);
        drawKeyHand(a, pal, x + 7, ty - 2);
      } else {
        // 3x3 hands on the keyboard rows: alternate +/-1 px while typing
        const tapL = typing ? (Math.sin(ent.typingPhase * 3.1) > 0 ? 1 : 0) : 0;
        const tapR = typing ? 1 - tapL : 0;
        drawKeyHand(a, pal, x - 8, Math.min(handBase - tapL, headY - 6));
        drawKeyHand(a, pal, x + 5, Math.min(handBase - tapR, headY - 6));
      }
    }
    if (drink) {
      // left hand rests low, right hand raises a mug to head level (both 3x3)
      R(a, x - 11, ty - 2, 3, 2, pal.skin);
      R(a, x - 11, ty - 2, 1, 1, pal.skinLight);
      R(a, x - 11, ty, 3, 1, pal.skinDark);
      R(a, x + 9, ty - 6, 3, 2, pal.skin);
      R(a, x + 9, ty - 6, 1, 1, pal.skinLight);
      R(a, x + 9, ty - 4, 3, 1, pal.skinDark);
      R(a, x + 8, ty - 13, 7, 7, pal.bubbleBg);            // mug at head-top level
      R(a, x + 8, ty - 13, 7, 1, shade(pal.bubbleBg, -0.22));
      R(a, x + 15, ty - 11, 2, 4, pal.bubbleBg);           // handle
      const st = (time * 0.8) % 1;
      R(a, x + 9, ty - 16 - st * 4, 1, 2, alpha(pal.bubbleBg, 0.5 * (1 - st)));
    }
    // stretch / yawn: both forearms go up above the shoulders for a moment
    if (stretch) {
      const up = Math.round(Math.sin(clamp(num(ent.stretchT, 0), 0, 1.6) * 2) * 2);
      R(a, x - 13, ty - 8 - up, 3, 10, sleeve);
      R(a, x + 10, ty - 8 - up, 3, 10, sleeve);
      R(a, x - 13, ty - 11 - up, 3, 3, pal.skin);
      R(a, x + 10, ty - 11 - up, 3, 3, pal.skin);
      R(a, x - 9, ty - 1, 18, 2, alpha(pal.bubbleBg, 0.12));
    }
    // typing: key-tap sparks on the keyboard rows (accent pixels, not skin)
    if (typing && !drink && !stretch && !idleBack) {
      const tap = Math.sin(ent.typingPhase * 3.1);
      const sparkY = Math.min(y - 46, headY - 9);
      if (tap > 0.35) R(a, x - 10, sparkY, 2, 2, pal.accent);
      else if (tap < -0.35) R(a, x + 8, sparkY, 2, 2, pal.accent);
    }
    // head: full hair mass, no face pixels (back of the head)
    const headTilt = drink ? 1 : 0;
    const lookShift = clamp(num(ent.lookX, 0), -1, 1) * 2;
    const hx = x + headTilt + lookShift;
    R(a, hx - 7, headY, 14, 12, pal.hair);
    drawHairBack(a, ent.hair, hx, headY, pal);
    // 1px extra head shadow at the hair bottom while leaning in
    if (lean) R(a, hx - 7, headY + 12, 14, 1, alpha(pal.hairDark, 0.55));
    // thin neck sliver between hair and shoulders
    R(a, hx - 3, headY + 11, 6, 2, pal.skinDark);
    // lead epaulettes on the shoulders (visible from behind)
    if (withBadge && ent.role === 'lead') {
      R(a, x - 9, ty + 1, 4, 4, pal.accent);
      R(a, x + 5, ty + 1, 4, 4, pal.accent);
      R(a, x - 1, ty, 2, 3, shade(pal.accent, -0.15));
    }
  }

  function drawHairBack(a, style, x, y, pal) {
    const hair = pal.hair;
    const dark = pal.hairDark;
    const light = shade(pal.hair, 0.18);
    switch (style % 6) {
      case 0: // short
        R(a, x - 7, y, 14, 12, hair);
        R(a, x - 7, y + 10, 14, 2, dark);
        R(a, x - 5, y + 1, 5, 2, light);
        break;
      case 1: // bob
        R(a, x - 8, y + 1, 2, 11, dark);
        R(a, x + 6, y + 1, 2, 11, dark);
        R(a, x - 7, y, 14, 11, hair);
        R(a, x - 7, y + 9, 14, 3, dark);
        R(a, x - 4, y + 1, 4, 2, light);
        break;
      case 2: // spiky back
        R(a, x - 7, y + 8, 14, 4, dark);
        R(a, x - 6, y - 1, 2, 3, hair);
        R(a, x - 1, y - 3, 3, 5, hair);
        R(a, x + 4, y - 1, 2, 3, hair);
        R(a, x - 7, y + 1, 14, 8, hair);
        break;
      case 3: // cropped / balding (scalp is hair-dark, never skin)
        R(a, x - 7, y, 14, 12, dark);
        R(a, x - 7, y, 14, 4, hair);
        R(a, x - 2, y + 5, 5, 3, alpha(pal.hairLight || light, 0.35));
        break;
      case 4: { // ponytail hanging over the back
        R(a, x - 7, y, 14, 11, hair);
        R(a, x - 7, y + 9, 14, 2, dark);
        R(a, x + 1, y + 10, 5, 9, dark);
        R(a, x + 2, y + 17, 4, 3, hair);
        R(a, x - 5, y + 1, 4, 2, light);
        break;
      }
      default: // curly
        R(a, x - 7, y + 1, 14, 11, hair);
        R(a, x - 8, y + 4, 2, 6, dark);
        R(a, x + 6, y + 4, 2, 6, dark);
        R(a, x - 6, y + 10, 4, 2, dark);
        R(a, x + 2, y + 10, 4, 2, dark);
        R(a, x - 3, y + 1, 5, 2, light);
        break;
    }
  }

  // ============================================================ Z-ORDER CONTRACT
  // One documented order for the whole art layer (back -> front):
  //   1. floor base + zone floors + runners
  //   2. rugs (zone carpets)
  //   3. diffuse ambient light pools (Batch 2 removed all hanging fixtures)
  //   4. window light shaft (volumetric, under the furniture)
  //   5. wall: panels, window frame/glass/sky/skyline, wall art, clock, board, shelf
  //   6. zone furniture + static props (lead office, pods, kitchen, lounge, meeting,
  //      service, support strip, huddle, reading room, vacancies, pod props, fillers)
  //   7. desks
  //   8. chairs
  //   9. agents (incl. foreground hands/carried items drawn after their desk)
  //  10. dynamic air/ambient pass: window clouds/weather, dust motes, steam, plants
  //  11. fx on top: confetti, flying cards/stickers, cheers
  // The cached static layer holds 1-6; the dynamic pass repaints 7-11 + the air pass.

  function paintStatic(a, pal, world, ti) {
    const t = num(world.time, 0);
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.clearRect(0, 0, W, H);
    drawFloor(a, pal, world);
    drawRugs(a, pal, world);
    drawLampPools(a, pal, world, t);
    drawWall(a, pal, world, ti);
    drawWindow(a, pal, world, ti);
    drawWallArt(a, pal, world, ti);
    drawClock(a, pal, world, ti);
    drawBoard(a, pal, world);
    drawShelf(a, pal, world, ti);
    drawLeadOffice(a, pal, world, t);
    drawPodScreens(a, pal, world, t);
    drawKitchen(a, pal, world, t);
    drawLoungeZone(a, pal, world, t);
    drawMeeting(a, pal, world, t);
    drawServiceZone(a, pal, world, t);
    drawSupport(a, pal, world, t);
    drawHuddle(a, pal, world, t);
    drawEmptyNook(a, pal, world, t);
    drawVacancies(a, pal, world, t);
    const propList = world.layout.podProps || [];
    for (let i = 0; i < propList.length; i++) drawPropItem(a, pal, propList[i], t);
    const fillers = world.layout.bottomFillers || [];
    for (let i = 0; i < fillers.length; i++) drawPropItem(a, pal, fillers[i], t);
    // 4b. volumetric window shaft: over the zone floors/rugs (the window sits
    // above the lead office), under the desks/chairs/agents
    drawLightShaft(a, pal, world, ti);
  }

  function paintDynamic(a, pal, world, ti) {
    const t = num(world.time, 0);
    // 10. animated air / ambient pass
    drawWindowClouds(a, pal, world, ti);
    drawDustMotes(a, pal, world, t);
    drawSteamPass(a, pal, world, t);
    drawPlants(a, pal, world, t);
    // 7-9. desks, chairs, agents
    const desks = world.layout.desks;
    for (let i = 0; i < desks.length; i++) {
      const desk = desks[i];
      const ent = world.byId[desk.agentId] || null;
      drawDesk(a, pal, world, desk, ent, world.selectedId === desk.agentId, world.hoverId === desk.agentId, t);
    }
    for (let i = 0; i < desks.length; i++) {
      drawDeskChair(a, pal, world, desks[i], world.byId[desks[i].agentId] || null, t);
    }
    for (let i = 0; i < world.order.length; i++) {
      const ent = world.order[i];
      if (!ent) continue;
      drawAgentArt(a, pal, world, ent, world.selectedId === ent.id, world.hoverId === ent.id, t);
    }
    // 11. fx on top
    drawConfetti(a, pal, world);
    drawFlyingCards(a, pal, world);
    drawCheers(a, pal, world);
  }

  // Fallback (no offscreen canvas): one full repaint per frame.
  function paintArt(a, pal, world, ti) {
    paintStatic(a, pal, world, ti);
    paintDynamic(a, pal, world, ti);
  }

  function drawVerticalShelf(a, pal, r, time) {
    R(a, r.x + 3, r.y + 4, r.w, r.h, alpha(pal.shadow, 0.3));
    R(a, r.x, r.y, r.w, r.h, pal.deskEdge);
    R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 4, pal.deskDark);
    const cols = [pal.shirt, pal.shirtAlt, pal.accent, pal.warn, pal.plant, pal.err];
    for (let s = 0; s < 3; s++) {
      const sy = r.y + 8 + s * 28;
      R(a, r.x + 3, sy + 20, r.w - 6, 2, pal.desk);
      let bx = r.x + 4;
      for (let i = 0; i < 3; i++) {
        const bw = 4 + ((i * 3 + s) % 3);
        if (bx + bw > r.x + r.w - 3) break;
        R(a, bx, sy + 7 + (i % 2), bw, 13 - (i % 2), cols[(i + s) % cols.length]);
        bx += bw + 1;
      }
    }
    void time;
  }

  function drawWoodTable(a, pal, r, h) {
    const depth = Math.round(h * 0.38);
    R(a, r.x + 3, r.y + depth, r.w, r.h, alpha(pal.shadow, 0.3));
    R(a, r.x, r.y + depth, r.w, r.h - depth, pal.woodDark);
    R(a, r.x, r.y, r.w, r.h - depth, pal.wood);
    R(a, r.x, r.y, r.w, 3, pal.woodLight);
    R(a, r.x, r.y, 2, r.h - depth, shade(pal.wood, 0.1));
    R(a, r.x + r.w - 2, r.y, 2, r.h - depth, pal.woodDark);
    for (let x = r.x + 6; x < r.x + r.w - 6; x += 18) {
      R(a, x, r.y + 4, 1, r.h - depth - 6, alpha(pal.woodDark, 0.35));
    }
    R(a, r.x, r.y + r.h - 2, r.w, 2, alpha(pal.shadow, 0.45));
  }

  function drawMug(a, pal, x, y, liquid) {
    R(a, x, y, 7, 7, pal.bubbleBg);
    R(a, x, y, 7, 2, shade(pal.bubbleBg, -0.14));
    R(a, x + 7, y + 2, 3, 4, pal.bubbleBg);
    if (liquid) {
      R(a, x + 1, y + 1, 5, 2, liquid);
    }
  }

  function steamWisp(a, pal, x, y, time, seed, height) {
    for (let i = 0; i < 3; i++) {
      const st = (time * 0.45 + i * 0.33 + seed) % 1;
      const yy = y - st * (height || 14);
      const xx = x + Math.sin(st * 5 + i + seed) * 3;
      R(a, xx, yy, 2, 2, alpha(pal.bubbleBg, 0.42 * (1 - st)));
    }
  }

  // ------------------------------------------------------------- lead office
  function drawLeadOffice(a, pal, world, time) {
    const o = world.layout.leadOffice;
    if (!o) return;
    for (let i = 0; i < o.glass.length; i++) drawGlassWall(a, pal, o.glass[i], o.glass[i].h > o.glass[i].w);
    for (let i = 0; i < o.doors.length; i++) drawDoorFrame(a, pal, o.doors[i]);
    // tall wall bookcase on the left
    drawVerticalShelf(a, pal, o.shelf, time);
    drawFloorLamp(a, pal, o.floorLamp, time);
    // legacy props (paper "planner", fake coffee machine) removed: they floated
    // between the desk and the rug and had no layout rect or obstacle
    void time;
  }

  // -------------------------------------------------------------------- pods
  function drawPodScreens(a, pal, world, time) {
    const list = world.layout.podDividers || [];
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      // soft shadow to the right
      R(a, d.x + 4, d.y + 4, d.w, d.h, alpha(pal.shadow, 0.24));
      // body: fabric screen with a wooden frame
      R(a, d.x, d.y, d.w, d.h, pal.woodDark);
      R(a, d.x + 2, d.y + 3, d.w - 4, d.h - 6, mix(pal.chair, pal.bubbleBg, 0.24));
      R(a, d.x + 2, d.y + 3, d.w - 4, 3, pal.fabricLight);
      R(a, d.x + 3, d.y + 6, 2, d.h - 12, alpha(pal.fabricLight, 0.45));
      R(a, d.x + d.w - 5, d.y + 6, 2, d.h - 12, pal.fabricDark);
      // top rail
      R(a, d.x - 2, d.y, d.w + 4, 4, pal.wood);
      R(a, d.x - 2, d.y, d.w + 4, 1, pal.woodLight);
      R(a, d.x - 2, d.y + 3, d.w + 4, 1, pal.woodDark);
      // end caps
      R(a, d.x - 1, d.y + 4, 2, d.h - 4, pal.woodDark);
      R(a, d.x + d.w - 1, d.y + 4, 2, d.h - 4, pal.woodDark);
      // fabric texture: horizontal stitching
      for (let y = d.y + 14; y < d.y + d.h - 8; y += 12) {
        R(a, d.x + 2, y, d.w - 4, 1, alpha(pal.fabricLight, 0.35));
      }
      // pinned sticky note / photo on some screens
      if (i % 2 === 0) {
        R(a, d.x + 2, d.y + 16, 5, 6, alpha(pal.warn, 0.9));
        R(a, d.x + 3, d.y + 18, 3, 1, alpha(pal.wallDark, 0.4));
      } else if (i % 3 === 0) {
        R(a, d.x + 2, d.y + 20, 5, 4, alpha(pal.accent, 0.85));
      }
    }
    void time;
  }

  // ----------------------------------------------------------------- kitchen
  function drawKitchen(a, pal, world, time) {
    const k = world.layout.kitchen;
    if (!k) return;
    // upper cabinets + tiled backsplash band
    const b = k.back;
    R(a, b.x - 2, b.y - 2, b.w + 4, b.h + 4, alpha(pal.shadow, 0.3));
    R(a, b.x, b.y, b.w, 18, pal.woodDark);
    R(a, b.x, b.y, b.w, 2, pal.woodLight);
    for (let i = 0; i < 6; i++) {
      const dx = b.x + 4 + i * 41;
      R(a, dx, b.y + 3, 37, 12, pal.wood);
      R(a, dx, b.y + 3, 37, 1, pal.woodLight);
      R(a, dx + 15, b.y + 12, 7, 2, pal.metal);
    }
    // two doors swung open: shelves of plates and cups inside
    for (let d = 0; d < 2; d++) {
      const ox = b.x + 6 + d * 84;
      R(a, ox, b.y + 4, 34, 10, shade(pal.woodDark, -0.12));
      R(a, ox + 2, b.y + 6, 30, 7, pal.woodDark);
      for (let i = 0; i < 4; i++) R(a, ox + 4 + i * 7, b.y + 7, 5, 5, i % 2 ? pal.bubbleBg : pal.metal);
      R(a, ox + 30, b.y + 3, 5, 13, pal.wood);
      R(a, ox + 33, b.y + 6, 2, 4, pal.metal);
    }
    R(a, b.x, b.y + 18, b.w, b.h - 18, pal.tile);
    for (let x = b.x; x < b.x + b.w; x += 10) {
      R(a, x, b.y + 18, 1, b.h - 18, alpha(pal.tileLine, 0.6));
    }
    R(a, b.x, b.y + 22, b.w, 1, alpha(pal.tileLine, 0.6));
    // counter: surface + front face
    const c = k.counter;
    R(a, c.x + 3, c.y + 12, c.w, c.h, alpha(pal.shadow, 0.26));
    R(a, c.x, c.y + c.h - 16, c.w, 16, pal.woodDark);
    R(a, c.x, c.y, c.w, c.h - 16, pal.wood);
    R(a, c.x, c.y, c.w, 4, pal.woodLight);
    R(a, c.x, c.y + c.h - 16, c.w, 2, pal.woodLight);
    for (let x = c.x + 8; x < c.x + c.w - 8; x += 24) {
      R(a, x, c.y + 5, 1, c.h - 24, alpha(pal.woodDark, 0.3));
    }
    // cupboard doors under the counter
    for (let i = 0; i < 3; i++) {
      const dx = c.x + 6 + i * 68;
      R(a, dx, c.y + c.h - 13, 62, 10, shade(pal.woodDark, 0.06));
      R(a, dx + 26, c.y + c.h - 9, 10, 2, pal.metal);
    }
    // sink: steel rim, dark basin, tap
    const sk = k.sink;
    R(a, sk.x, sk.y, sk.w, sk.h, pal.metal);
    R(a, sk.x + 2, sk.y + 2, sk.w - 4, sk.h - 5, mix(pal.metalDark, pal.screenOff, 0.55));
    R(a, sk.x + 2, sk.y + 2, sk.w - 4, 2, alpha(pal.bubbleBg, 0.35));
    R(a, sk.x + 2, sk.y + sk.h - 3, sk.w - 4, 2, alpha(pal.bubbleBg, 0.18));
    R(a, sk.x + 22, sk.y - 6, 3, 10, pal.metal);
    R(a, sk.x + 18, sk.y - 8, 10, 3, pal.metal);
    R(a, sk.x + 16, sk.y + 6, 6, 3, alpha(pal.bubbleBg, 0.4));
    // coffee machine
    const cm = k.coffeeMachine;
    R(a, cm.x + 2, cm.y + 3, cm.w, cm.h, alpha(pal.shadow, 0.3));
    R(a, cm.x, cm.y, cm.w, cm.h, pal.metalDark);
    R(a, cm.x + 2, cm.y + 2, cm.w - 4, 12, pal.wallDark);
    R(a, cm.x + 5, cm.y + 4, cm.w - 10, 6, pal.screenOff);
    R(a, cm.x + 7, cm.y + 5, 5, 3, pal.ok);
    R(a, cm.x + 15, cm.y + 5, 6, 3, alpha(pal.bubbleBg, 0.6));
    R(a, cm.x + 2, cm.y + 16, cm.w - 4, 20, shade(pal.metalDark, 0.1));
    R(a, cm.x + 6, cm.y + 20, 12, 10, pal.metal);
    R(a, cm.x + 8, cm.y + 22, 8, 6, pal.wallDark);
    R(a, cm.x + 24, cm.y + 20, 3, 6, pal.err);
    R(a, cm.x + 22, cm.y + 34, 8, 4, pal.metal);
    R(a, cm.x + 24, cm.y + 32, 4, 4, pal.bubbleBg);
    // coffee (steam is drawn in the dynamic pass so it animates every frame)
    R(a, cm.x + 24, cm.y + 30, 4, 3, pal.coffee);
    // kettle + microwave + cup rack
    const kt = k.kettle;
    R(a, kt.x, kt.y, kt.w, kt.h, pal.metal);
    R(a, kt.x + 2, kt.y - 3, kt.w - 4, 5, pal.metalDark);
    R(a, kt.x + kt.w - 3, kt.y + 3, 4, 5, pal.metalDark);
    R(a, kt.x + 5, kt.y + 2, 6, 3, alpha(pal.bubbleBg, 0.6));
    const mw = k.microwave;
    R(a, mw.x, mw.y + mw.h - 3, mw.w, 4, alpha(pal.shadow, 0.24));
    R(a, mw.x, mw.y, mw.w, mw.h, pal.metal);
    R(a, mw.x + 1, mw.y + 1, mw.w - 2, mw.h - 2, mix(pal.metal, pal.bubbleBg, 0.25));
    R(a, mw.x + 3, mw.y + 3, mw.w - 14, mw.h - 6, pal.screenOff);
    R(a, mw.x + 4, mw.y + 4, mw.w - 16, mw.h - 8, alpha(pal.warn, 0.3));
    R(a, mw.x + 5, mw.y + 6, 9, 2, alpha(pal.bubbleBg, 0.55));
    R(a, mw.x + mw.w - 9, mw.y + 2, 2, mw.h - 4, pal.metalDark);
    R(a, mw.x + mw.w - 7, mw.y + 3, 4, 3, pal.screenOff);
    const cs = k.cupShelf;
    R(a, cs.x, cs.y + 12, cs.w, 3, pal.wood);
    R(a, cs.x, cs.y + 12, cs.w, 1, pal.woodLight);
    for (let i = 0; i < 4; i++) drawMug(a, pal, cs.x + 1 + i * 8, cs.y + 4, i % 2 ? pal.coffee : null);
    // fridge: two doors, magnets, note
    const f = k.fridge;
    R(a, f.x + 3, f.y + 4, f.w, f.h, alpha(pal.shadow, 0.3));
    R(a, f.x, f.y, f.w, f.h, mix(pal.metal, pal.bubbleBg, 0.2));
    R(a, f.x + 2, f.y + 2, f.w - 4, 30, shade(mix(pal.metal, pal.bubbleBg, 0.2), 0.06));
    R(a, f.x + 2, f.y + 34, f.w - 4, f.h - 36, shade(mix(pal.metal, pal.bubbleBg, 0.2), 0.02));
    R(a, f.x, f.y + 31, f.w, 3, pal.metalDark);
    R(a, f.x + f.w - 10, f.y + 8, 3, 14, pal.metal);
    R(a, f.x + f.w - 10, f.y + 40, 3, 20, pal.metal);
    const mags = [pal.err, pal.warn, pal.ok, pal.accent];
    for (let i = 0; i < 4; i++) R(a, f.x + 6 + (i % 2) * 14, f.y + 8 + Math.floor(i / 2) * 12, 5, 5, mags[i]);
    R(a, f.x + 12, f.y + 44, 16, 14, pal.bubbleBg);
    R(a, f.x + 14, f.y + 47, 12, 1, alpha(pal.textDim, 0.6));
    R(a, f.x + 14, f.y + 50, 9, 1, alpha(pal.textDim, 0.5));
    R(a, f.x + 14, f.y + 53, 11, 1, alpha(pal.textDim, 0.4));
    // water cooler with bubbles
    const wc = k.cooler;
    R(a, wc.x + 2, wc.y + 4, wc.w, wc.h, alpha(pal.shadow, 0.28));
    R(a, wc.x, wc.y + 22, wc.w, wc.h - 22, pal.metal);
    R(a, wc.x + 2, wc.y + 26, wc.w - 4, wc.h - 28, pal.wallDark);
    R(a, wc.x + 4, wc.y + 30, 4, 4, pal.err);
    R(a, wc.x + wc.w - 12, wc.y + 30, 4, 4, pal.accent);
    R(a, wc.x + 4, wc.y + 2, wc.w - 8, 22, alpha(pal.cooler, 0.9));
    R(a, wc.x + 6, wc.y + 6, wc.w - 12, 16, alpha(mix(pal.cooler, pal.bubbleBg, 0.45), 0.95));
    R(a, wc.x + 8, wc.y + 9, wc.w - 16, 10, alpha(pal.accent, 0.5));
    for (let i = 0; i < 3; i++) {
      const st = (time * 0.8 + i * 0.4) % 1;
      R(a, wc.x + 8 + i * 6, wc.y + 18 - st * 12, 2, 2, alpha(pal.bubbleBg, 0.6 * (1 - st)));
    }
    R(a, wc.x + 2, wc.y + 20, 10, 3, pal.metalDark);
    // island bar with stools
    const isl = k.island;
    R(a, isl.x + 3, isl.y + 8, isl.w, isl.h, alpha(pal.shadow, 0.26));
    R(a, isl.x, isl.y + isl.h - 10, isl.w, 10, pal.woodDark);
    R(a, isl.x, isl.y, isl.w, isl.h - 10, pal.wood);
    R(a, isl.x, isl.y, isl.w, 3, pal.woodLight);
    R(a, isl.x + 4, isl.y + 4, 8, 4, pal.bubbleBg);
    R(a, isl.x + 16, isl.y + 5, 6, 3, pal.coffee);
    R(a, isl.x + 96, isl.y + 4, 14, 5, pal.bubbleBg);
    R(a, isl.x + 98, isl.y + 5, 10, 2, alpha(pal.textDim, 0.6));
    const stools = k.stools || [];
    for (let i = 0; i < stools.length; i++) {
      const st = stools[i];
      R(a, st.x + 1, st.y + st.h, st.w - 2, 3, alpha(pal.shadow, 0.26));
      R(a, st.x + 2, st.y + 2, st.w - 4, st.h - 3, pal.chairDark);
      R(a, st.x, st.y, st.w, 4, pal.chair);
      R(a, st.x, st.y, st.w, 1, pal.chairLight);
      R(a, st.x + st.w / 2 - 1, st.y + st.h - 2, 2, 4, pal.metalDark);
    }
    void world;
  }

  // ------------------------------------------------------------------ lounge
  function drawLoungeZone(a, pal, world, time) {
    const l = world.layout.lounge;
    if (!l) return;
    // L-sofa: back, seat, cushions, arms
    const so = l.sofa;
    R(a, so.x + 3, so.y + so.h - 4, so.w, 8, alpha(pal.shadow, 0.32));
    // backrest
    R(a, so.x, so.y, so.w, 14, pal.leatherDark);
    R(a, so.x, so.y, so.w, 3, pal.leatherLight);
    R(a, so.x + 2, so.y + 4, 6, 5, alpha(pal.bubbleBg, 0.12));
    R(a, so.x + so.w - 10, so.y + 4, 6, 5, alpha(pal.bubbleBg, 0.08));
    // seat cushions
    R(a, so.x + 2, so.y + 14, so.w - 4, so.h - 20, pal.leather);
    for (let i = 0; i < 3; i++) {
      const cw = (so.w - 8) / 3;
      R(a, so.x + 4 + i * cw, so.y + 15, cw - 2, so.h - 23, shade(pal.leather, i % 2 ? -0.05 : 0.06));
      R(a, so.x + 4 + i * cw, so.y + 15, cw - 2, 2, pal.leatherLight);
      R(a, so.x + 4 + i * cw, so.y + so.h - 10, cw - 2, 2, alpha(pal.leatherDark, 0.8));
    }
    // front skirt + armrests
    R(a, so.x + 2, so.y + so.h - 6, so.w - 4, 6, pal.leatherDark);
    R(a, so.x - 6, so.y + 2, 10, so.h - 4, pal.leatherDark);
    R(a, so.x + so.w - 4, so.y + 2, 10, so.h - 4, pal.leatherDark);
    R(a, so.x - 6, so.y + 2, 10, 3, pal.leatherLight);
    R(a, so.x + so.w - 4, so.y + 2, 10, 3, pal.leatherLight);
    // throw pillows resting on the seat
    R(a, so.x + 12, so.y + 14, 17, 13, pal.shirtAlt);
    R(a, so.x + 12, so.y + 14, 17, 3, shade(pal.shirtAlt, 0.16));
    R(a, so.x + 12, so.y + 24, 17, 3, shade(pal.shirtAlt, -0.14));
    R(a, so.x + 96, so.y + 14, 15, 12, pal.accent);
    R(a, so.x + 96, so.y + 14, 15, 3, shade(pal.accent, 0.16));
    const sl = l.sofaL;
    R(a, sl.x + sl.w - 3, sl.y + 3, 9, sl.h, alpha(pal.shadow, 0.24));
    R(a, sl.x, sl.y, 13, sl.h, pal.leatherDark);
    R(a, sl.x, sl.y, 3, sl.h, pal.leatherLight);
    R(a, sl.x + 13, sl.y + 4, sl.w - 15, sl.h - 8, pal.leather);
    for (let i = 0; i < 2; i++) {
      R(a, sl.x + 15, sl.y + 8 + i * 44, sl.w - 19, 38, shade(pal.leather, i % 2 ? -0.06 : 0.04));
      R(a, sl.x + 15, sl.y + 8 + i * 44, sl.w - 19, 2, pal.leatherLight);
    }
    R(a, sl.x + 13, sl.y - 4, sl.w - 7, 9, pal.leatherDark);
    R(a, sl.x + 13, sl.y - 4, sl.w - 7, 2, pal.leatherLight);
    // round coffee table with props
    const t = l.table;
    a.beginPath();
    a.ellipse(t.x + t.w / 2 + 3, t.y + t.h / 2 + 8, t.w / 2 + 4, 14, 0, 0, TAU);
    a.fillStyle = alpha(pal.shadow, 0.3);
    a.fill();
    a.beginPath();
    a.ellipse(t.x + t.w / 2, t.y + t.h / 2 + 6, t.w / 2, 15, 0, 0, TAU);
    a.fillStyle = pal.woodDark;
    a.fill();
    a.beginPath();
    a.ellipse(t.x + t.w / 2, t.y + t.h / 2, t.w / 2, 16, 0, 0, TAU);
    a.fillStyle = pal.wood;
    a.fill();
    a.beginPath();
    a.ellipse(t.x + t.w / 2, t.y + t.h / 2 - 1, t.w / 2 - 4, 13, 0, 0, TAU);
    a.fillStyle = pal.woodLight;
    a.fill();
    a.beginPath();
    a.ellipse(t.x + t.w / 2, t.y + t.h / 2 + 2, t.w / 2 - 12, 8, 0, 0, TAU);
    a.fillStyle = alpha(pal.woodDark, 0.55);
    a.fill();
    R(a, t.x + t.w / 2 - 4, t.y + t.h / 2 + 12, 8, 9, pal.woodDark);
    a.beginPath();
    a.ellipse(t.x + t.w / 2, t.y + t.h / 2 + 21, 13, 4, 0, 0, TAU);
    a.fillStyle = pal.woodDark;
    a.fill();
    drawMug(a, pal, t.x + 14, t.y + 10, pal.coffee);
    R(a, t.x + 30, t.y + 14, 18, 12, pal.bubbleBg);
    R(a, t.x + 32, t.y + 16, 14, 2, alpha(pal.textDim, 0.5));
    R(a, t.x + 32, t.y + 19, 10, 2, alpha(pal.textDim, 0.4));
    R(a, t.x + 50, t.y + 8, 9, 9, pal.pot);
    R(a, t.x + 51, t.y + 3, 7, 7, pal.plant);
    R(a, t.x + 53, t.y + 1, 4, 5, pal.plantLight);
    // side table with book
    const sd = l.side;
    R(a, sd.x, sd.y + sd.h - 8, sd.w, 8, pal.woodDark);
    R(a, sd.x, sd.y, sd.w, sd.h - 8, pal.wood);
    R(a, sd.x, sd.y, sd.w, 2, pal.woodLight);
    R(a, sd.x + 5, sd.y + 5, 16, 10, pal.bubbleBg);
    R(a, sd.x + 5, sd.y + 5, 16, 2, pal.accent);
    // bookcase, floor lamp, plant
    drawVerticalShelf(a, pal, l.shelf, time);
    drawFloorLamp(a, pal, l.lamp, time);
    drawPlant(a, pal, l.plant.x, l.plant.y, l.plant.size, l.plant.seed || 21, time);
    // console sideboard against the top wall of the nook
    const con = l.console;
    R(a, con.x + 2, con.y + con.h - 4, con.w, 5, alpha(pal.shadow, 0.28));
    R(a, con.x, con.y, con.w, con.h, pal.woodDark);
    R(a, con.x, con.y, con.w, con.h - 6, pal.wood);
    R(a, con.x, con.y, con.w, 2, pal.woodLight);
    R(a, con.x + 4, con.y + 6, 16, 11, pal.bubbleBg);
    R(a, con.x + 24, con.y + 8, 12, 9, pal.accent);
    R(a, con.x + 42, con.y + 5, 16, 14, pal.metalDark);
    R(a, con.x + 45, con.y + 8, 10, 8, pal.screenOff);
    for (let i = 0; i < 2; i++) {
      R(a, con.x + 8 + i * 28, con.y + con.h - 5, 18, 2, pal.woodLight);
    }
    // pouf + stack of magazines + slippers
    const pf = l.pouf;
    a.beginPath();
    a.ellipse(pf.x + pf.w / 2, pf.y + pf.h - 2, pf.w / 2 + 3, 5, 0, 0, TAU);
    a.fillStyle = alpha(pal.shadow, 0.26);
    a.fill();
    R(a, pf.x, pf.y + 4, pf.w, pf.h - 4, pal.fabricDark);
    R(a, pf.x + 2, pf.y + 2, pf.w - 4, pf.h - 8, pal.fabric);
    R(a, pf.x + 4, pf.y, pf.w - 8, 6, shade(pal.fabric, 0.1));
    R(a, pf.x + 5, pf.y + 3, pf.w - 10, 2, pal.fabricLight);
    const fs = l.floorStack;
    R(a, fs.x, fs.y + fs.h - 6, fs.w, 6, pal.bubbleBg);
    R(a, fs.x + 1, fs.y + fs.h - 11, fs.w - 2, 6, pal.boardCard);
    R(a, fs.x + 1, fs.y + fs.h - 11, fs.w - 2, 2, pal.warn);
  }

  // --------------------------------------------------------- meeting room
  function drawMeeting(a, pal, world, time) {
    const m = world.layout.meeting;
    if (!m) return;
    for (let i = 0; i < m.glass.length; i++) drawGlassWall(a, pal, m.glass[i], m.glass[i].h > m.glass[i].w);
    for (let i = 0; i < m.doors.length; i++) drawDoorFrame(a, pal, m.doors[i]);
    // table
    const t = m.table;
    R(a, t.x + 3, t.y + 10, t.w, t.h, alpha(pal.shadow, 0.3));
    R(a, t.x, t.y + t.h - 12, t.w, 12, pal.woodDark);
    R(a, t.x, t.y, t.w, t.h - 12, pal.wood);
    R(a, t.x, t.y, t.w, 3, pal.woodLight);
    for (let i = 0; i < 3; i++) {
      const sx = t.x + 14 + i * 30;
      R(a, sx, t.y + 8, 18, 12, pal.chairDark);
      R(a, sx + 2, t.y + 10, 14, 8, pal.screenOff);
      R(a, sx + 3, t.y + 11, 10, 2, alpha(pal.screenGlow, 0.5));
    }
    drawMug(a, pal, t.x + 10, t.y + t.h - 16, pal.coffee);
    drawMug(a, pal, t.x + t.w - 18, t.y + 6, pal.coffee);
    R(a, t.x + 76, t.y + 18, 18, 10, pal.bubbleBg);
    R(a, t.x + 78, t.y + 20, 14, 1, alpha(pal.textDim, 0.5));
    // chairs: backrest + seat pad + highlight + legs, readable at fit zoom
    for (let i = 0; i < m.chairs.length; i++) {
      const ch = m.chairs[i];
      const wide = ch.w > ch.h;
      const backUp = ch.y + ch.h <= t.y + 8;
      const backDown = ch.y >= t.y + t.h - 8;
      a.beginPath();
      a.ellipse(ch.x + ch.w / 2, ch.y + ch.h + 2, ch.w / 2 + 2, 4, 0, 0, TAU);
      a.fillStyle = alpha(pal.shadow, 0.28);
      a.fill();
      if (wide) {
        // backrest on the side that faces away from the table
        const backY = backUp ? ch.y : backDown ? ch.y + ch.h - 5 : ch.y;
        R(a, ch.x + 1, backY, ch.w - 2, 5, pal.chairDark);
        R(a, ch.x + 1, backY, ch.w - 2, 1, pal.chairLight);
        const seatY = backUp ? ch.y + 5 : backDown ? ch.y : ch.y + 2;
        R(a, ch.x, seatY, ch.w, (backUp || backDown ? ch.h - 5 : ch.h - 2), pal.chair);
        R(a, ch.x + 2, seatY + 1, ch.w - 4, 2, pal.chairLight);
        R(a, ch.x, seatY, 3, ch.h - 7, pal.chairDark);
        R(a, ch.x + ch.w - 3, seatY, 3, ch.h - 7, pal.chairDark);
        R(a, ch.x + 2, ch.y + ch.h, 2, 2, pal.metalDark);
        R(a, ch.x + ch.w - 4, ch.y + ch.h, 2, 2, pal.metalDark);
      } else {
        R(a, ch.x + 3, ch.y, ch.w - 6, 5, pal.chairDark);
        R(a, ch.x + 3, ch.y, ch.w - 6, 1, pal.chairLight);
        R(a, ch.x, ch.y + 5, ch.w, ch.h - 7, pal.chair);
        R(a, ch.x + 1, ch.y + 6, ch.w - 2, 2, pal.chairLight);
        R(a, ch.x, ch.y + 5, 3, ch.h - 7, pal.chairDark);
        R(a, ch.x + ch.w - 3, ch.y + 5, 3, ch.h - 7, pal.chairDark);
        R(a, ch.x + 2, ch.y + ch.h, 2, 2, pal.metalDark);
        R(a, ch.x + ch.w - 4, ch.y + ch.h, 2, 2, pal.metalDark);
      }
    }
    // wall-mounted presentation screen on the right glass
    const sc = m.screen;
    R(a, sc.x - 3, sc.y - 3, sc.w + 6, sc.h + 6, pal.monitorDark);
    R(a, sc.x, sc.y, sc.w, sc.h, mix(pal.screen, pal.bg, 0.2));
    const slide = Math.floor(num(world.time, 0) * 0.2) % 3;
    R(a, sc.x + 2, sc.y + 3, sc.w - 4, 10, alpha(slide === 0 ? pal.accent : slide === 1 ? pal.ok : pal.warn, 0.75));
    for (let i = 0; i < 4; i++) R(a, sc.x + 2, sc.y + 17 + i * 7, sc.w - 6 - (i % 2) * 3, 3, alpha(pal.bubbleBg, 0.4));
    R(a, sc.x + 1, sc.y + sc.h - 8, 4, 6, pal.warn);
    R(a, sc.x + 5, sc.y + sc.h - 6, 4, 4, pal.ok);
    // materialisation pads
    const pads = world.layout.padSlots || [];
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      a.beginPath();
      a.ellipse(p.x, p.y + 2, 10, 4, 0, 0, TAU);
      a.fillStyle = alpha(pal.accent, 0.1);
      a.fill();
      a.beginPath();
      a.ellipse(p.x, p.y + 2, 10, 4, 0, 0, TAU);
      a.strokeStyle = alpha(pal.accent, 0.4);
      a.lineWidth = 1;
      a.stroke();
      const k = Math.sin(num(world.time, 0) * 2.2 + i * 0.8);
      R(a, p.x - 1, p.y, 2, 2, alpha(pal.accent, 0.5 + 0.3 * k));
      R(a, p.x + Math.round(Math.cos(num(world.time, 0) * 1.4 + i) * 7), p.y + 2 + Math.round(Math.sin(num(world.time, 0) * 1.4 + i) * 3), 2, 2, alpha(pal.accent, 0.35));
    }
    // the corner plant comes from layout.plants (1188,706) with its own obstacle
    // flip-chart in the free top-left corner (provisioning pads sit at the
    // bottom-left); it has its own layout rect and obstacle
    const fc = m.flipchart;
    if (fc) {
      R(a, fc.x, fc.y, fc.w, fc.h, pal.wallTrim);
      R(a, fc.x + 2, fc.y + 2, fc.w - 4, fc.h - 4, pal.bubbleBg);
      R(a, fc.x + 4, fc.y + 5, fc.w - 8, 3, alpha(pal.accent, 0.85));
      R(a, fc.x + 4, fc.y + 10, fc.w - 12, 3, alpha(pal.warn, 0.85));
      R(a, fc.x + 4, fc.y + 15, fc.w - 10, 3, alpha(pal.ok, 0.75));
      R(a, fc.x, fc.y + fc.h, fc.w, 3, pal.metalDark);
    }
  }

  // ------------------------------------------------------------ service zone
  function drawBoxStack(a, pal, b) {
    const col = mix(pal.coffee, pal.desk, 0.55);
    R(a, b.x + 3, b.y + b.h - 2, b.w, 4, alpha(pal.shadow, 0.3));
    R(a, b.x, b.y, b.w, b.h, col);
    R(a, b.x, b.y, b.w, 2, shade(col, 0.18));
    R(a, b.x, b.y + b.h - 3, b.w, 3, shade(col, -0.18));
    R(a, b.x + b.w * 0.42, b.y, 3, b.h - 3, shade(col, -0.22));
    R(a, b.x + 3, b.y + 4, b.w - 6, 2, alpha(pal.bubbleBg, 0.16));
    R(a, b.x + 4, b.y + b.h - 8, 8, 5, alpha(pal.bubbleBg, 0.7));
  }

  function drawServiceZone(a, pal, world, time) {
    const L = world.layout;
    // archive rack: steel uprights + boxes and binders
    const ar = L.archive;
    if (ar) {
      R(a, ar.x + 4, ar.y + 6, ar.w + 2, ar.h, alpha(pal.shadow, 0.28));
      R(a, ar.x, ar.y, ar.w, ar.h, pal.metalDark);
      const cols = [pal.shirt, pal.shirtAlt, pal.accent, pal.warn, pal.plant, pal.coffee];
      for (let s = 0; s < 4; s++) {
        const sy = ar.y + 4 + s * 20;
        R(a, ar.x + 2, sy + 16, ar.w - 4, 3, pal.metal);
        let bx = ar.x + 4;
        for (let i = 0; i < 5; i++) {
          const bw = 11 + ((i * 3 + s) % 4);
          if (bx + bw > ar.x + ar.w - 3) break;
          R(a, bx, sy + (i % 2) * 2, bw, 14 - (i % 2) * 2, cols[(i + s * 2) % cols.length]);
          R(a, bx, sy + (i % 2) * 2, bw, 2, alpha(pal.bubbleBg, 0.3));
          R(a, bx + 2, sy + 8, bw - 4, 2, alpha(pal.bubbleBg, 0.55));
          bx += bw + 1;
        }
      }
      R(a, ar.x, ar.y, 2, ar.h, pal.metal);
      R(a, ar.x + ar.w - 2, ar.y, 2, ar.h, pal.metal);
      R(a, ar.x, ar.y, ar.w, 2, pal.metal);
    }
    // filing cabinet
    const cab = L.cabinets;
    if (cab) {
      R(a, cab.x + 2, cab.y + 6, cab.w, cab.h - 6, alpha(pal.shadow, 0.24));
      R(a, cab.x, cab.y, cab.w, cab.h, pal.metalDark);
      for (let i = 0; i < 2; i++) {
        R(a, cab.x + 3, cab.y + 4 + i * 20, cab.w - 6, 17, pal.metal);
        R(a, cab.x + 3, cab.y + 4 + i * 20, cab.w - 6, 2, shade(pal.metal, 0.12));
        R(a, cab.x + cab.w / 2 - 6, cab.y + 11 + i * 20, 12, 3, pal.metalDark);
        R(a, cab.x + 5, cab.y + 7 + i * 20, 10, 6, alpha(pal.bubbleBg, 0.75));
        R(a, cab.x + 6, cab.y + 9 + i * 20, 7, 1, alpha(pal.textDim, 0.6));
      }
    }
    // printer / copier
    const pr = L.printer;
    if (pr) {
      R(a, pr.x + 4, pr.y + 8, pr.w, pr.h, alpha(pal.shadow, 0.28));
      R(a, pr.x, pr.y + 12, pr.w, pr.h - 12, pal.metalDark);
      R(a, pr.x + 3, pr.y + 16, pr.w - 6, pr.h - 20, pal.metal);
      R(a, pr.x + 4, pr.y, pr.w - 8, 16, pal.metalDark);
      R(a, pr.x + 7, pr.y + 2, pr.w - 14, 11, mix(pal.metal, pal.bubbleBg, 0.35));
      R(a, pr.x + 10, pr.y + 4, pr.w - 20, 6, pal.screenOff);
      R(a, pr.x + 8, pr.y + 22, pr.w - 16, 8, pal.wallDark);
      const blink = Math.sin(time * 3.2) > 0 ? 1 : 0.35;
      R(a, pr.x + 12, pr.y + 24, 5, 4, alpha(pal.ok, blink));
      R(a, pr.x + pr.w - 28, pr.y + 24, 16, 4, alpha(pal.accent, 0.5));
      R(a, pr.x + 14, pr.y + 34, pr.w - 34, 16, pal.wallDark);
      R(a, pr.x + 16, pr.y + 36, pr.w - 40, 12, pal.bubbleBg);
      R(a, pr.x + 20, pr.y + 38, pr.w - 52, 1, alpha(pal.textDim, 0.6));
      R(a, pr.x + 20, pr.y + 41, pr.w - 60, 1, alpha(pal.textDim, 0.5));
      R(a, pr.x + 16, pr.y + 36, pr.w - 40, 2, alpha(pal.shadow, 0.12));
      R(a, pr.x + 24, pr.y + pr.h - 6, pr.w - 40, 3, alpha(pal.shadow, 0.35));
      R(a, pr.x + pr.w - 20, pr.y + 40, 14, 5, pal.boardCard);
      R(a, pr.x + pr.w - 18, pr.y + 44, 10, 3, pal.bubbleBg);
    }
    // low supply rack
    const rack2 = L.rack2;
    if (rack2) {
      R(a, rack2.x + 2, rack2.y + rack2.h - 3, rack2.w, 5, alpha(pal.shadow, 0.26));
      R(a, rack2.x, rack2.y, rack2.w, rack2.h, pal.woodDark);
      R(a, rack2.x + 2, rack2.y + 2, rack2.w - 4, rack2.h - 4, pal.wood);
      for (let i = 0; i < 4; i++) {
        R(a, rack2.x + 4 + i * 17, rack2.y + 4, 13, 8, [pal.shirt, pal.shirtAlt, pal.warn, pal.plant][i]);
        R(a, rack2.x + 4 + i * 17, rack2.y + 4, 13, 2, alpha(pal.bubbleBg, 0.3));
        R(a, rack2.x + 4 + i * 17, rack2.y + 16, 13, 10, [pal.accent, pal.coffee, pal.shirt, pal.warn][i]);
      }
    }
    // mail-sorting bench
    R(a, 512, 664, 76, 30, alpha(pal.shadow, 0.24));
    R(a, 512, 664, 76, 26, pal.woodDark);
    R(a, 512, 664, 76, 20, pal.wood);
    R(a, 512, 664, 76, 2, pal.woodLight);
    R(a, 516, 668, 18, 10, pal.bubbleBg);
    R(a, 538, 669, 22, 9, pal.boardCard);
    R(a, 564, 667, 16, 11, pal.bubbleBg);
    for (let i = 0; i < 3; i++) R(a, 518 + i * 22, 681, 16, 3, pal.woodLight);
    // floor mat under the printer
    const mat = L.mat;
    if (mat) {
      R(a, mat.x, mat.y, mat.w, mat.h, alpha(mix(pal.rugCool, pal.floor, 0.55), 0.8));
      R(a, mat.x, mat.y, mat.w, 1, alpha(pal.bubbleBg, 0.16));
    }
    // cart with boxes
    const cart = L.cart;
    if (cart) {
      R(a, cart.x, cart.y + cart.h - 8, cart.w, 8, pal.metalDark);
      R(a, cart.x + 3, cart.y + 4, cart.w - 6, 3, pal.metal);
      drawBoxStack(a, pal, { x: cart.x + 4, y: cart.y + 6, w: 18, h: 14 });
      drawBoxStack(a, pal, { x: cart.x + 24, y: cart.y + 10, w: 16, h: 12 });
    }
    for (const b of L.boxes || []) drawBoxStack(a, pal, b);
    // coat rack
    const co = L.coatRack;
    if (co) {
      R(a, co.x + 9, co.y + 6, 3, co.h - 4, pal.metalDark);
      R(a, co.x + 2, co.y + 8, 17, 3, pal.metal);
      R(a, co.x + 4, co.y + 14, 6, 16, pal.shirtAlt);
      R(a, co.x + 11, co.y + 16, 6, 15, pal.shirt);
      R(a, co.x + 2, co.y + 12, 14, 3, pal.chairDark);
      R(a, co.x + 4, co.y - 2, 8, 6, pal.chairDark);
      R(a, co.x + 1, co.y + co.h - 2, 20, 3, pal.metalDark);
      R(a, co.x + 16, co.y + 30, 5, 8, pal.leather);
    }
    void time;
  }

  // ------------------------------------------------------- side strip + band
  function drawArmchair(a, pal, r, faceDown) {
    a.beginPath();
    a.ellipse(r.x + r.w / 2, r.y + r.h + 2, r.w / 2 + 2, 5, 0, 0, TAU);
    a.fillStyle = alpha(pal.shadow, 0.3);
    a.fill();
    // backrest on the far side
    const backY = faceDown ? r.y : r.y + r.h - 12;
    R(a, r.x + 2, backY, r.w - 4, 12, pal.leatherDark);
    R(a, r.x + 2, backY + (faceDown ? 0 : 10), r.w - 4, 2, pal.leatherLight);
    R(a, r.x + 4, backY + 2, 5, 4, alpha(pal.bubbleBg, 0.12));
    // armrests
    R(a, r.x, r.y + 9, 8, r.h - 15, pal.leatherDark);
    R(a, r.x + r.w - 8, r.y + 9, 8, r.h - 15, pal.leatherDark);
    R(a, r.x, r.y + 9, 8, 2, pal.leatherLight);
    R(a, r.x + r.w - 8, r.y + 9, 8, 2, pal.leatherLight);
    // seat cushion
    const sy = faceDown ? r.y + 11 : r.y + 7;
    R(a, r.x + 5, sy, r.w - 10, Math.max(6, r.h - 19), pal.leather);
    R(a, r.x + 6, sy + 1, r.w - 12, 2, shade(pal.leather, 0.12));
    R(a, r.x + 5, sy + Math.max(6, r.h - 19) - 2, r.w - 10, 2, alpha(pal.leatherDark, 0.7));
    // little throw pillow
    R(a, r.x + 10, sy + 3, 9, 7, pal.shirtAlt);
    R(a, r.x + 10, sy + 3, 9, 2, shade(pal.shirtAlt, 0.15));
    // wooden legs
    R(a, r.x + 2, r.y + r.h, 3, 3, pal.woodDark);
    R(a, r.x + r.w - 5, r.y + r.h, 3, 3, pal.woodDark);
  }

  function drawSupport(a, pal, world, time) {
    const s = world.layout.support;
    if (!s) return;
    for (let i = 0; i < s.parts.length; i++) {
      const part = s.parts[i];
      if (part.kind === 'shelf') {
        // tall bookcase against the right wall
        const r = part.rect;
        R(a, r.x + 3, r.y + 5, r.w, r.h, alpha(pal.shadow, 0.3));
        R(a, r.x, r.y, r.w, r.h, pal.woodDark);
        R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 4, pal.wood);
        const cols = [pal.shirt, pal.shirtAlt, pal.accent, pal.warn, pal.plant, pal.err, pal.coffee];
        for (let sh = 0; sh < 5; sh++) {
          const sy = r.y + 6 + sh * 28;
          R(a, r.x + 3, sy + 22, r.w - 6, 3, pal.woodDark);
          let bx = r.x + 5;
          for (let b = 0; b < 4; b++) {
            const bw = 4 + ((b * 3 + sh) % 4);
            const bh = 12 + ((b * 5 + sh) % 8);
            if (bx + bw > r.x + r.w - 4) break;
            R(a, bx, sy + 22 - bh, bw, bh, cols[(b + sh * 2) % cols.length]);
            R(a, bx, sy + 22 - bh, bw, 2, alpha(pal.bubbleBg, 0.3));
            bx += bw + 1;
          }
          if (sh === 1) {
            R(a, r.x + r.w - 16, sy + 12, 9, 10, pal.warn);
            R(a, r.x + r.w - 14, sy + 22, 5, 3, pal.woodDark);
          }
        }
        R(a, r.x, r.y, r.w, 2, pal.woodLight);
      } else if (part.kind === 'nook') {
        drawArmchair(a, pal, part.chairA, true);
        drawArmchair(a, pal, part.chairB, false);
        const t = part.table;
        R(a, t.x, t.y + t.h - 8, t.w, 8, pal.woodDark);
        R(a, t.x, t.y, t.w, t.h - 8, pal.wood);
        R(a, t.x, t.y, t.w, 2, pal.woodLight);
        drawMug(a, pal, t.x + 6, t.y + 4, pal.coffee);
        R(a, t.x + 22, t.y + 6, 16, 10, pal.bubbleBg);
        R(a, t.x + 24, t.y + 8, 12, 1, alpha(pal.textDim, 0.5));
      } else if (part.kind === 'lamp') {
        const r = part.rect;
        a.beginPath();
        a.ellipse(r.x + 8, r.y + 32, 50, 22, 0, 0, TAU);
        a.fillStyle = alpha(paletteEmit(pal), 0.15);
        a.fill();
        R(a, r.x + 7, r.y + 8, 3, 28, pal.metalDark);
        a.beginPath();
        a.ellipse(r.x + 8, r.y + 6, 13, 8, 0, 0, TAU);
        a.fillStyle = pal.fabricDark;
        a.fill();
        a.beginPath();
        a.ellipse(r.x + 8, r.y + 7, 10, 5, 0, 0, TAU);
        a.fillStyle = alpha(paletteEmit(pal), 0.95);
        a.fill();
        R(a, r.x + 1, r.y + 34, 16, 3, pal.metalDark);
      } else if (part.kind === 'copier') {
        const r = part.rect;
        R(a, r.x + 3, r.y + 6, r.w, r.h, alpha(pal.shadow, 0.26));
        R(a, r.x, r.y + 8, r.w, r.h - 8, pal.metalDark);
        R(a, r.x + 2, r.y, r.w - 4, 12, pal.metal);
        R(a, r.x + 5, r.y + 2, r.w - 10, 7, mix(pal.metal, pal.bubbleBg, 0.3));
        R(a, r.x + 8, r.y + 16, r.w - 16, 6, pal.wallDark);
        R(a, r.x + 10, r.y + 17, 5, 4, alpha(pal.ok, Math.sin(time * 2.8) > 0 ? 0.9 : 0.4));
        R(a, r.x + 18, r.y + 17, 12, 4, alpha(pal.accent, 0.5));
        R(a, r.x + 8, r.y + 28, r.w - 16, 14, pal.metal);
        R(a, r.x + 10, r.y + 30, r.w - 20, 8, pal.bubbleBg);
      } else if (part.kind === 'easel') {
        const r = part.rect;
        R(a, r.x + 2, r.y + r.h - 2, r.w, 4, alpha(pal.shadow, 0.28));
        R(a, r.x + 4, r.y + 8, 3, r.h - 8, pal.metalDark);
        R(a, r.x + r.w - 7, r.y + 8, 3, r.h - 8, pal.metalDark);
        R(a, r.x, r.y, r.w, r.h - 10, pal.wallTrim);
        R(a, r.x + 3, r.y + 3, r.w - 6, r.h - 16, pal.bubbleBg);
        R(a, r.x + 6, r.y + 7, 12, 8, alpha(pal.accent, 0.9));
        R(a, r.x + 22, r.y + 7, 14, 8, alpha(pal.warn, 0.9));
        R(a, r.x + 6, r.y + 19, 18, 8, alpha(pal.ok, 0.85));
        for (let i = 0; i < 3; i++) R(a, r.x + 6 + i * 10, r.y + r.h - 12, 8, 2, pal.metal);
      } else if (part.kind === 'leaningart') {
        const r = part.rect;
        R(a, r.x + 2, r.y + r.h - 2, r.w, 4, alpha(pal.shadow, 0.26));
        R(a, r.x, r.y, r.w, r.h, pal.wallTrim);
        R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 5, mix(pal.bubbleBg, pal.accent, 0.18));
        R(a, r.x + 5, r.y + 6, 14, 8, alpha(pal.accent, 0.7));
        R(a, r.x + 5, r.y + 16, 22, 6, alpha(pal.warn, 0.6));
        R(a, r.x + 8, r.y + r.h - 4, 5, 3, pal.woodDark);
        R(a, r.x + r.w - 13, r.y + r.h - 4, 5, 3, pal.woodDark);
      } else if (part.kind === 'planeshelf') {
        const r = part.rect;
        R(a, r.x + 2, r.y + r.h - 2, r.w, 5, alpha(pal.shadow, 0.24));
        R(a, r.x, r.y, r.w, r.h, pal.woodDark);
        R(a, r.x, r.y, r.w, r.h - 6, pal.wood);
        R(a, r.x, r.y, r.w, 2, pal.woodLight);
        const books = [pal.shirt, pal.shirtAlt, pal.accent, pal.warn, pal.plant, pal.coffee];
        let bx = r.x + 4;
        for (let i = 0; i < 9; i++) {
          const bw = 9 + ((i * 3) % 5);
          if (bx + bw > r.x + r.w - 4) break;
          R(a, bx, r.y + 3, bw, 13, books[i % books.length]);
          R(a, bx, r.y + 3, bw, 2, alpha(pal.bubbleBg, 0.3));
          bx += bw + 1;
        }
        R(a, r.x + r.w - 22, r.y + 3, 14, 14, pal.metalDark);
        R(a, r.x + r.w - 20, r.y + 5, 10, 10, pal.screenOff);
      } else if (part.kind === 'plant') {
        drawPlant(a, pal, part.plant.x, part.plant.y, part.plant.size, part.plant.seed, time);
      } else if (part.kind === 'longtable') {
        const r = part.rect;
        // two chairs on the far side (backs towards the wall)
        for (let i = 0; i < 2; i++) {
          const cx = r.x + 16 + i * 58;
          R(a, cx, r.y - 15, 22, 6, pal.chairDark);
          R(a, cx + 2, r.y - 12, 18, 5, pal.chair);
          R(a, cx, r.y - 15, 22, 2, pal.chairLight);
        }
        drawWoodTable(a, pal, r, r.h);
        for (let i = 0; i < 2; i++) {
          const lx = r.x + 14 + i * 58;
          R(a, lx, r.y + 4, 22, 14, pal.chairDark);
          R(a, lx + 1, r.y + 5, 20, 11, pal.screenOff);
          R(a, lx + 2, r.y + 6, 16, 2, alpha(pal.screenGlow, 0.5));
          R(a, lx + 2, r.y + 10, 12, 2, alpha(pal.screenLine, 0.35));
        }
        R(a, r.x + 82, r.y + 8, 18, 11, pal.bubbleBg);
        R(a, r.x + 80, r.y + 6, 18, 11, pal.boardCard);
        R(a, r.x + 84, r.y + 9, 10, 1, alpha(pal.textDim, 0.6));
      }
    }
  }

  function drawHuddle(a, pal, world, time) {
    const h = world.layout.huddle;
    if (!h) return;
    if (h.table) {
      const t = h.table;
      // stools first (behind the table)
      for (let i = 0; i < h.stools.length; i++) {
        const st = h.stools[i];
        R(a, st.x, st.y + st.h - 4, st.w, 4, pal.metalDark);
        R(a, st.x + 1, st.y, st.w - 2, st.h - 3, pal.chair);
        R(a, st.x + 2, st.y, st.w - 4, 2, pal.chairLight);
      }
      a.beginPath();
      a.ellipse(t.x + t.w / 2 + 2, t.y + t.h / 2 + 8, t.w / 2 + 4, 14, 0, 0, TAU);
      a.fillStyle = alpha(pal.shadow, 0.28);
      a.fill();
      a.beginPath();
      a.ellipse(t.x + t.w / 2, t.y + t.h / 2 + 6, t.w / 2, 16, 0, 0, TAU);
      a.fillStyle = pal.woodDark;
      a.fill();
      a.beginPath();
      a.ellipse(t.x + t.w / 2, t.y + t.h / 2, t.w / 2, 17, 0, 0, TAU);
      a.fillStyle = pal.wood;
      a.fill();
      a.beginPath();
      a.ellipse(t.x + t.w / 2, t.y + t.h / 2 - 2, t.w / 2 - 3, 14, 0, 0, TAU);
      a.fillStyle = pal.woodLight;
      a.fill();
      for (let i = 0; i < 3; i++) {
        const px2 = t.x + 14 + i * 30;
        R(a, px2, t.y + 10, 16, 11, pal.chairDark);
        R(a, px2 + 2, t.y + 12, 12, 7, pal.screenOff);
        R(a, px2 + 3, t.y + 13, 9, 2, alpha(pal.screenGlow, 0.55));
      }
      drawMug(a, pal, t.x + t.w - 20, t.y + 8, pal.coffee);
      R(a, t.x + 8, t.y + 26, 20, 12, pal.bubbleBg);
      R(a, t.x + 10, t.y + 28, 16, 1, alpha(pal.textDim, 0.5));
      R(a, t.x + 10, t.y + 31, 12, 1, alpha(pal.textDim, 0.4));
    }
    if (h.easel) {
      const r = h.easel;
      R(a, r.x + 2, r.y + r.h - 2, r.w, 4, alpha(pal.shadow, 0.28));
      R(a, r.x + 4, r.y + 8, 3, r.h - 8, pal.metalDark);
      R(a, r.x + r.w - 7, r.y + 8, 3, r.h - 8, pal.metalDark);
      R(a, r.x, r.y, r.w, r.h - 10, pal.wallTrim);
      R(a, r.x + 3, r.y + 3, r.w - 6, r.h - 16, pal.bubbleBg);
      R(a, r.x + 6, r.y + 7, 14, 9, alpha(pal.accent, 0.9));
      R(a, r.x + 24, r.y + 7, 14, 9, alpha(pal.warn, 0.9));
      R(a, r.x + 6, r.y + 20, 20, 8, alpha(pal.ok, 0.85));
      R(a, r.x + 30, r.y + 20, 8, 8, alpha(pal.err, 0.8));
    }
    if (h.lowShelf) {
      const r = h.lowShelf;
      R(a, r.x, r.y, r.w, r.h, pal.woodDark);
      R(a, r.x + 2, r.y + 2, r.w - 4, r.h - 4, pal.wood);
      for (let i = 0; i < 3; i++) {
        R(a, r.x + 4 + i * 22, r.y + 6, 18, 9, [pal.shirt, pal.shirtAlt, pal.warn][i]);
        R(a, r.x + 4 + i * 22, r.y + 6, 18, 2, alpha(pal.bubbleBg, 0.3));
      }
      R(a, r.x, r.y, r.w, 2, pal.woodLight);
    }
    if (h.bench) {
      const r = h.bench;
      R(a, r.x + 3, r.y + 6, r.w, r.h, alpha(pal.shadow, 0.26));
      R(a, r.x, r.y + r.h - 10, r.w, 10, pal.woodDark);
      R(a, r.x, r.y, r.w, r.h - 10, pal.wood);
      R(a, r.x, r.y, r.w, 3, pal.woodLight);
      R(a, r.x + 8, r.y + 5, 16, 10, pal.bubbleBg);
      R(a, r.x + 30, r.y + 6, 20, 12, pal.chairDark);
      R(a, r.x + 32, r.y + 8, 16, 8, pal.screenOff);
    }
    if (h.crates) drawBoxStack(a, pal, h.crates);
    void time;
  }

  function drawEmptyNook(a, pal, world, time) {
    const nk = world.layout.emptyNook;
    if (!nk) return;
    const t = nk.table;
    // two bookcases flanking the reading table
    drawVerticalShelf(a, pal, nk.shelf, time);
    drawVerticalShelf(a, pal, nk.shelf2, time);
    // table + chairs
    drawWoodTable(a, pal, { x: t.x, y: t.y, w: t.w, h: t.h }, t.h);
    const ch = nk.chairs;
    for (let i = 0; i < ch.length; i++) {
      const c = ch[i];
      R(a, c.x, c.y + c.h - 4, c.w, 5, alpha(pal.shadow, 0.24));
      R(a, c.x, c.y, c.w, c.h, pal.leatherDark);
      R(a, c.x + 2, c.y + 2, c.w - 4, c.h - 4, pal.leather);
      R(a, c.x + 2, c.y + 2, c.w - 4, 2, pal.leatherLight);
    }
    // open books, a lamp and a tea tray on the table
    R(a, t.x + 12, t.y + 8, 26, 14, pal.bubbleBg);
    R(a, t.x + 12, t.y + 8, 26, 2, pal.boardCard);
    R(a, t.x + 16, t.y + 14, 18, 1, alpha(pal.textDim, 0.5));
    R(a, t.x + 60, t.y + 10, 24, 16, pal.bubbleBg);
    R(a, t.x + 62, t.y + 12, 20, 2, pal.accent);
    drawMug(a, pal, t.x + 104, t.y + 12, pal.coffee);
    R(a, t.x + 124, t.y + 8, 14, 10, pal.woodDark);
    R(a, t.x + 126, t.y + 9, 10, 8, alpha(paletteEmit(pal), 0.7));
    drawFloorLamp(a, pal, nk.lamp, time);
    drawPlant(a, pal, nk.plant.x, nk.plant.y, nk.plant.size, nk.plant.seed, time);
  }

  function drawPropItem(a, pal, item, time) {
    if (!item) return;
    if (item.kind === 'plant') {
      drawPlant(a, pal, item.x, item.y, item.size, item.seed, time);
    } else if (item.kind === 'boxes') {
      drawBoxStack(a, pal, item);
    } else if (item.kind === 'pedestal') {
      R(a, item.x + 2, item.y + 3, item.w, item.h, alpha(pal.shadow, 0.26));
      R(a, item.x, item.y, item.w, item.h, pal.woodDark);
      R(a, item.x + 2, item.y + 2, item.w - 4, item.h - 4, pal.wood);
      R(a, item.x, item.y, item.w, 2, pal.woodLight);
      R(a, item.x + item.w / 2 - 3, item.y + 5, 6, 2, pal.metal);
      R(a, item.x + 3, item.y + item.h - 4, item.w - 6, 2, alpha(pal.bubbleBg, 0.12));
    }
  }

  function drawVacancies(a, pal, world, time) {
    const list = world.layout.vacancies || [];
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v.kind === 'plant') drawPlant(a, pal, v.x, v.y, v.size, v.seed, time);
      else drawBoxStack(a, pal, v);
    }
  }

  // Batch 2: four monitor "apps" (+ a lead dashboard), assigned deterministically
  // per agent; they share one subtle caret/popup beat so the office breathes as a
  // whole while every screen stays readable at fit zoom.
  const APP_EDITOR = 0;
  const APP_TERMINAL = 1;
  const APP_GRAPH = 2;
  const APP_SHEET = 3;
  const APP_DASH = 4;

  function screenChrome(a, pal, mx, my, w, h) {
    R(a, mx, my, w, 6, mix(pal.screen, pal.screenGlow, 0.14));
    R(a, mx + 2, my + 2, 3, 2, pal.err);
    R(a, mx + 6, my + 2, 3, 2, pal.warn);
    R(a, mx + 10, my + 2, 3, 2, pal.ok);
    R(a, mx + 4, my + 4, Math.max(6, w * 0.36), 1, alpha(pal.screenGlow, 0.4));
    R(a, mx, my + 6, w, 1, alpha(pal.screenLine, 0.2));
    R(a, mx, my + 7, 3, h - 7, alpha(pal.screenLine, 0.1));
  }

  function screenEditor(a, pal, mx, my, w, h, time, seed, beat, popup) {
    R(a, mx, my, w, h, pal.screen);
    screenChrome(a, pal, mx, my, w, h);
    const tick = Math.floor(time * 5 + seed * 0.37);
    const lineH = 4;
    const rows = Math.max(3, Math.floor((h - 12) / lineH));
    const colors = [pal.screenGlow, pal.ok, pal.accent, pal.warn, pal.screenLine, pal.shirtAlt];
    for (let i = 0; i < rows; i++) {
      const rs = (seed * 31 + i * 17 + tick * 13) % 97;
      const indent = (rs % 3) * 3;
      const len = 5 + (rs % Math.max(3, w - 16 - indent));
      const col = colors[(rs + i + (seed % 2)) % colors.length];
      const yy = my + 9 + i * lineH;
      if (yy + 3 > my + h - 5) break;
      R(a, mx + 4 + indent, yy, len, 2, alpha(col, 0.5 + 0.32 * ((rs % 4) / 3)));
      if (rs % 7 === 0) R(a, mx + 1, yy, 2, 2, alpha(pal.textDim, 0.5));
    }
    if (beat > -0.3) R(a, mx + w - 8, my + 9 + (tick % Math.max(1, rows)) * lineH, 2, 4, pal.bubbleBg);
    const prog = (time * 0.25 + (seed % 10) / 10) % 1;
    R(a, mx + 4, my + h - 4, w - 8, 2, alpha(pal.screenLine, 0.25));
    R(a, mx + 4, my + h - 4, Math.max(2, Math.round((w - 8) * prog)), 2, prog > 0.86 ? pal.ok : pal.screenGlow);
    if (popup) {
      const pw = Math.min(w - 14, 24);
      const px2 = mx + w - pw - 4;
      const py2 = my + 9;
      R(a, px2, py2, pw, 12, alpha(pal.bubbleBg, 0.94));
      R(a, px2, py2, pw, 2, pal.accent);
      R(a, px2 + 2, py2 + 5, pw - 7, 2, alpha(pal.bubbleText, 0.45));
      R(a, px2 + 2, py2 + 8, pw - 11, 2, alpha(pal.bubbleText, 0.3));
    }
  }

  function screenTerminal(a, pal, mx, my, w, h, time, seed, beat) {
    R(a, mx, my, w, h, mix(pal.screen, '#000000', 0.35));
    R(a, mx, my, w, 2, alpha(pal.ok, 0.35));
    const promptY = my + 6;
    R(a, mx + 3, promptY, 4, 3, pal.ok);
    R(a, mx + 8, promptY, Math.max(6, w * 0.28), 2, alpha(pal.bubbleBg, 0.7));
    if (beat > 0.2) R(a, mx + 8 + Math.max(6, w * 0.28) + 2, promptY - 1, 3, 4, pal.ok);
    const tick = Math.floor(time * 3 + seed * 0.21);
    const lineH = 4;
    const rows = Math.max(2, Math.floor((h - 16) / lineH));
    const cols = [pal.ok, pal.textDim, pal.accent, pal.warn];
    for (let i = 0; i < rows; i++) {
      const rs = (seed * 17 + i * 23 + tick * 7) % 89;
      const ww = 4 + (rs % Math.max(4, w - 14));
      const yy = my + 13 + i * lineH;
      if (yy + 2 > my + h - 8) break;
      R(a, mx + 4, yy, ww, 2, alpha(cols[(rs + i) % cols.length], 0.45 + 0.2 * ((rs % 3) / 2)));
      if (rs % 5 === 0) R(a, mx + 4, yy, 2, 2, pal.err);
    }
  }

  function screenGraph(a, pal, mx, my, w, h, time, seed, beat) {
    R(a, mx, my, w, h, pal.screen);
    screenChrome(a, pal, mx, my, w, h);
    R(a, mx + 4, my + h - 5, w - 8, 1, alpha(pal.screenLine, 0.3));
    R(a, mx + 4, my + 9, 1, h - 14, alpha(pal.screenLine, 0.3));
    const bars = Math.max(3, Math.floor((w - 14) / 6));
    for (let i = 0; i < bars; i++) {
      const k = 0.35 + 0.55 * (Math.sin(time * 1.4 + seed * 0.013 + i * 0.7) * 0.5 + 0.5);
      const bh = Math.max(2, Math.round((h - 16) * k));
      const bx = mx + 6 + i * 6;
      R(a, bx, my + h - 5 - bh, 4, bh, alpha(i % 2 ? pal.screenGlow : pal.ok, 0.65));
    }
    const pts = Math.max(6, Math.floor((w - 12) / 3));
    for (let i = 0; i < pts; i++) {
      const yy = my + 11 + Math.round((Math.sin(time * 1.7 + seed * 0.02 + i * 0.55) * 0.5 + 0.5) * (h - 22));
      R(a, mx + 6 + i * 3, yy, 2, 2, pal.warn);
    }
    if (beat > 0.6) R(a, mx + w - 9, my + 4, 5, 2, pal.accent);
  }

  function screenSheet(a, pal, mx, my, w, h, time, seed, beat) {
    R(a, mx, my, w, h, pal.screen);
    screenChrome(a, pal, mx, my, w, h);
    const cols = Math.max(3, Math.floor((w - 10) / 9));
    const rows = Math.max(2, Math.floor((h - 12) / 5));
    const cellW = Math.floor((w - 10) / cols);
    const cellH = 5;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = mx + 5 + c * cellW;
        const y = my + 9 + r * cellH;
        const sel = (Math.floor(time * 0.8 + seed * 0.01) % cols) === c && (Math.floor(time * 0.5 + seed * 0.02) % rows) === r;
        R(a, x, y, cellW - 1, cellH - 1, alpha(pal.screenLine, 0.12));
        if (sel) {
          R(a, x, y, cellW - 1, cellH - 1, alpha(pal.accent, 0.22));
          outline(a, x, y, cellW, cellH, alpha(pal.accent, 0.85), 1);
        }
        const v = (seed + r * 13 + c * 7 + Math.floor(time * 0.3)) % 11;
        if (v < 6) {
          R(a, x + 2, y + 1, Math.max(2, cellW - 5), 2, alpha(v % 2 ? pal.ok : pal.screenGlow, sel ? 0.85 : 0.45));
        } else if (v === 9) {
          R(a, x + 2, y + 1, 4, 2, alpha(pal.err, 0.7));
        }
      }
    }
    if (beat > 0.4) R(a, mx + w - 8, my + 4, 4, 2, pal.ok);
  }

  function screenDashboard(a, pal, mx, my, w, h, time, seed, beat) {
    R(a, mx, my, w, h, mix(pal.screen, pal.bg, 0.25));
    screenChrome(a, pal, mx, my, w, h);
    for (let i = 0; i < 2; i++) {
      const bx = mx + 5 + i * Math.floor((w - 14) / 2);
      const bw = Math.floor((w - 20) / 2);
      R(a, bx, my + 9, bw, 8, alpha(pal.screenGlow, 0.16));
      R(a, bx, my + 9, bw, 1, alpha(pal.screenGlow, 0.5));
      R(a, bx + 2, my + 12, Math.max(3, Math.round(bw * (0.35 + 0.4 * (i ? 0.7 : 1)))), 2, i ? pal.ok : pal.accent);
      R(a, bx + 2, my + 15, Math.max(2, bw - 8), 1, alpha(pal.screenLine, 0.4));
    }
    const chartY = my + 20;
    const chartH = Math.max(4, h - 27);
    for (let i = 0; i < Math.floor((w - 12) / 5); i++) {
      const k = 0.3 + 0.6 * (Math.sin(time * 1.1 + seed * 0.02 + i * 0.6) * 0.5 + 0.5);
      R(a, mx + 6 + i * 5, chartY + chartH - Math.max(2, Math.round(chartH * k)), 3, Math.max(2, Math.round(chartH * k)), alpha(pal.screenGlow, 0.55));
    }
    R(a, mx + 5, chartY + chartH, w - 10, 1, alpha(pal.screenLine, 0.35));
    if (beat > 0.5) {
      R(a, mx + w - 10, chartY - 2, 2, 2, pal.err);
      R(a, mx + 6, my + h - 3, Math.max(3, Math.round((w - 12) * 0.62)), 2, pal.ok);
    } else {
      R(a, mx + 6, my + h - 3, Math.max(3, Math.round((w - 12) * 0.4)), 2, pal.ok);
    }
  }

  function screenIdlePreview(a, pal, app, mx, my, w, h, time, seed) {
    R(a, mx, my, w, h, mix(pal.screen, pal.accent, 0.1));
    R(a, mx, my, w, 5, alpha(pal.screenLine, 0.14));
    if (app === APP_EDITOR) {
      for (let i = 0; i < 3; i++) R(a, mx + 4, my + 9 + i * 5, Math.max(4, w * (0.32 - i * 0.06)), 2, alpha(pal.screenLine, 0.18));
    } else if (app === APP_TERMINAL) {
      R(a, mx + 4, my + 9, 4, 3, alpha(pal.ok, 0.35));
      R(a, mx + 10, my + 10, Math.max(5, w * 0.24), 2, alpha(pal.bubbleBg, 0.22));
    } else if (app === APP_GRAPH) {
      for (let i = 0; i < 4; i++) {
        const bh = 3 + ((i * 5 + 3) % Math.max(3, h - 14));
        R(a, mx + 5 + i * 6, my + h - 5 - bh, 3, bh, alpha(pal.screenGlow, 0.2));
      }
    } else if (app === APP_SHEET) {
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) R(a, mx + 4 + c * 8, my + 9 + r * 5, 7, 4, alpha(pal.screenLine, 0.14));
    } else {
      R(a, mx + 5, my + 9, Math.max(4, w - 16), 3, alpha(pal.screenGlow, 0.22));
      R(a, mx + 5, my + 14, Math.max(3, w - 22), 2, alpha(pal.accent, 0.18));
    }
    const t = time * 0.2 + seed * 0.011;
    const lx = mx + 5 + ((Math.sin(t + seed % 5) * 0.5 + 0.5) * (w - 20));
    const ly = my + 6 + ((Math.cos(t * 0.7 + seed % 3) * 0.5 + 0.5) * (h - 14));
    R(a, lx, ly, 7, 5, alpha(pal.screenGlow, 0.08));
  }

  function monitorContent(a, pal, ent, mx, my, w, h, time, seedOffset) {
    const seed = ((ent && ent.seed) || 0) + (seedOffset || 0);
    const status = ent ? ent.status : 'inactive';
    if (status === 'failed') {
      R(a, mx, my, w, h, mix(pal.err, pal.screen, 0.62));
      R(a, mx + 2, my + 2, w - 4, 4, alpha(pal.err, 0.5));
      const cx = mx + w / 2;
      R(a, cx - 1, my + 7, 2, 2, pal.err);
      R(a, cx - 2, my + 9, 4, 2, pal.err);
      R(a, cx - 3, my + 11, 6, 2, pal.err);
      R(a, cx - 1, my + 9, 2, 3, alpha(pal.bubbleBg, 0.9));
      R(a, mx + 3, my + h - 5, w - 6, 2, alpha(pal.err, 0.5 + 0.4 * Math.abs(Math.sin(time * 5))));
      return;
    }
    if (status === 'provisioning') {
      R(a, mx, my, w, h, pal.screenOff);
      const t2 = time * 2.6 + seed * 0.01;
      for (let i = 0; i < 3; i++) {
        const yy = my + 5 + i * 6;
        const ww = ((Math.sin(t2 + i * 1.3) + 1) / 2) * (w - 8);
        R(a, mx + 4, yy, Math.max(3, ww), 3, alpha(pal.accent, 0.3 + 0.18 * i));
      }
      const pct = (t2 * 0.3) % 1;
      R(a, mx + 4, my + h - 5, w - 8, 2, alpha(pal.accent, 0.25));
      R(a, mx + 4, my + h - 5, Math.max(2, (w - 8) * pct), 2, pal.accent);
      return;
    }
    const app = ent ? (ent.role === 'lead' ? APP_DASH : ((num(ent.appKind, 0) % 4) + 4) % 4) : APP_EDITOR;
    const beatBase = Math.sin(time * 3.6);
    const beat = Math.sin(time * 3.6 + (seed % 7) * 0.31);
    const popup = Math.sin(time * 0.8 + seed * 1.7) > 0.86;
    if (!ent || status !== 'running') {
      screenIdlePreview(a, pal, app, mx, my, w, h, time, seed);
      return;
    }
    if (app === APP_TERMINAL) screenTerminal(a, pal, mx, my, w, h, time, seed, beat);
    else if (app === APP_GRAPH) screenGraph(a, pal, mx, my, w, h, time, seed, beat);
    else if (app === APP_SHEET) screenSheet(a, pal, mx, my, w, h, time, seed, beat);
    else if (app === APP_DASH) screenDashboard(a, pal, mx, my, w, h, time, seed, beat);
    else screenEditor(a, pal, mx, my, w, h, time, seed, beat, popup);
    R(a, mx, my, w, h, alpha(pal.screenGlow, 0.04 + 0.03 * beatBase));
  }

  function drawDeskChair(a, pal, world, desk, ent, time) {
    void world;
    const x = px(desk.seatX);
    const y = px(desk.seatY);
    const chairW = desk.isLeadDesk ? 32 : 27;
    const occupied = !!ent && ent.status !== 'provisioning' && !ent.journey && ent.phase !== 'walk';
    const push = occupied ? 0 : 7;
    const shift = clamp(num(ent && ent.chairShift, 0), -3, 14);
    // rolling back also slides the chair a hair sideways (per-agent seed)
    const side = num(ent && ent.chairSide, 0) * clamp(shift / 10, 0, 1.2);
    const cx = px(x + side);
    const cy = px(y + push + shift);
    const chairTone = pal.chairFinish[(desk.chairTone || 0) % 3];
    const bx = cx - chairW / 2;
    const cushion = occupied ? chairTone : shade(chairTone, -0.05);
    // shadow
    a.beginPath();
    a.ellipse(cx, cy + 12, chairW / 2 + 3, 5, 0, 0, TAU);
    a.fillStyle = pal.shadowSoft;
    a.fill();
    a.beginPath();
    a.ellipse(cx, cy + 11, chairW / 2 - 1, 3, 0, 0, TAU);
    a.fillStyle = pal.contact;
    a.fill();
    R(a, bx - 2, cy - 10, 3, 14, pal.chairDark);
    R(a, bx + chairW - 1, cy - 10, 3, 14, pal.chairDark);
    R(a, bx + 1, cy - 17, chairW - 2, 20, shade(chairTone, -0.24));
    R(a, bx + 2, cy - 16, chairW - 4, 17, cushion);
    R(a, bx + 2, cy - 16, chairW - 4, 3, shade(chairTone, 0.18));
    R(a, bx + 4, cy - 9, chairW - 8, 2, alpha(pal.chairDark, 0.5));
    R(a, bx + 5, cy - 4, chairW - 10, 1, alpha(pal.chairDark, 0.35));
    if (occupied) {
      R(a, cx - 4, cy + 3, 8, 5, pal.chairDark);
      R(a, cx - 10, cy + 7, 20, 3, pal.metalDark);
      R(a, cx - 9, cy + 10, 5, 2, pal.chairLight);
      R(a, cx + 4, cy + 10, 5, 2, pal.chairLight);
    } else {
      R(a, cx - 3, cy + 3, 6, 3, pal.chairDark);
      R(a, cx - 8, cy + 6, 16, 3, pal.metalDark);
      R(a, cx - 7, cy + 9, 4, 2, pal.chairLight);
      R(a, cx + 3, cy + 9, 4, 2, pal.chairLight);
      R(a, bx + 3, cy - 2, chairW - 6, 4, shade(pal.chair, 0.1));
    }
    void time;
  }

  function drawDesk(a, pal, world, desk, ent, selected, hovered, time) {
    const x = desk.x;
    const y = desk.y;
    const w = desk.w;
    const h = desk.h;
    const isLead = desk.isLeadDesk;
    const faceH = 12;
    // floor shadow + contact band along the desk front (grounds the furniture)
    R(a, x + 5, y + 10, w, h, alpha(pal.shadow, pal.dark ? 0.32 : 0.4));
    R(a, x + 1, y + 6, w, h - 4, alpha(pal.shadow, pal.dark ? 0.2 : 0.26));
    R(a, x, y + h - 2, w, 2, pal.contact);
    // desktop (per-seat finish from the deterministic layout variants)
    const deskTop = pal.deskFinish[(desk.finish || 0) % 3];
    const chairTone = pal.chairFinish[(desk.chairTone || 0) % 3];
    R(a, x, y, w, h - faceH, deskTop);
    R(a, x, y, w, 4, shade(deskTop, 0.14));
    R(a, x, y, w, 1, pal.deskTopHi);
    for (let gx = x + 7; gx < x + w - 7; gx += 20) {
      R(a, gx, y + 4, 1, h - faceH - 6, alpha(pal.deskDark, 0.28));
    }
    // front edge + carcass (darker than the top: separates desk from floor)
    R(a, x, y + h - faceH, w, faceH, pal.deskDark);
    R(a, x, y + h - faceH, w, 2, shade(deskTop, -0.18));
    R(a, x, y + h - 2, w, 2, shade(pal.deskDark, -0.3));
    R(a, x + 6, y + h - faceH + 5, 16, 3, alpha(pal.bubbleBg, 0.1));
    R(a, x + w - 26, y + h - faceH + 5, 16, 3, alpha(pal.bubbleBg, 0.1));
    // side shadow
    R(a, x + w - 2, y, 2, h - faceH, alpha(pal.shadow, 0.3));
    // cable tray at the back, cables dropping to the floor
    R(a, x + w * 0.7, y - 3, 22, 4, pal.metalDark);
    R(a, x + w * 0.72, y + 1, 2, 12, pal.metalDark);
    // monitor
    const scaleK = [1, 0.94, 1.08][(desk.monitorScale || 0) % 3];
    const mw = Math.round((isLead ? 60 : 48) * scaleK);
    const mh = Math.round((isLead ? 34 : 28) * scaleK);
    const tiltX = (desk.monitorTilt || 0) === 2 ? 1 : 0;
    const tiltY = (desk.monitorTilt || 0) === 1 ? 1 : 0;
    const mx = Math.round(x + w / 2 - mw / 2) + tiltX;
    const my = y + 5 + tiltY;
    R(a, mx - 3, my - 3, mw + 6, mh + 6, pal.monitorDark);
    R(a, mx - 1, my - 1, mw + 2, mh + 2, pal.monitorEdge);
    monitorContent(a, pal, ent, mx, my, mw, mh, time, 0);
    R(a, mx + mw / 2 - 7, my + mh + 4, 14, 4, pal.monitorDark);
    R(a, mx + mw / 2 - 11, my + mh + 8, 22, 2, pal.wallTrim);
    // light spill from a working monitor
    if (ent && ent.status === 'running') {
      const seed = ent.seed || 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + seed);
      R(a, mx - 6, my + mh + 2, mw + 12, 3, alpha(pal.screenGlow, 0.08 + 0.05 * pulse));
      R(a, mx - 14, my + mh + 12, mw + 28, 5, alpha(pal.screenGlow, 0.04));
      R(a, mx - 22, my + mh + 20, mw + 44, 6, alpha(pal.screenGlow, 0.018));
    }
    // keyboard + mouse mat: pushed to the desk's front edge so the seated agent
    // (torso overlapping the desk edge, hands beyond its head) can reach the keys
    const kw = isLead ? 42 : 36;
    const kx = Math.round(x + w / 2 - kw / 2);
    const ky = y + h - 20;
    R(a, Math.round(x + w / 2 - kw / 2) - 6, ky + 1, kw + 24, 9, alpha(pal.chairDark, 0.5));
    R(a, kx, ky, kw, 9, pal.wallDark);
    for (let i = 0; i < 3; i++) R(a, kx + 2, ky + 2 + i * 2, kw - 4, 1, alpha(pal.bubbleBg, 0.2));
    R(a, kx, ky, kw, 1, alpha(pal.bubbleBg, 0.12));
    // mouse micro-motion while the agent is working
    const mouseJam = ent && ent.status === 'running' ? Math.round(Math.sin(time * 7.3 + (ent.seed || 0)) * 2) : 0;
    R(a, kx + kw + 4 + mouseJam, ky + 2, 6, 5, pal.wallTrim);
    R(a, kx + kw + 5 + mouseJam, ky + 3, 4, 3, alpha(pal.bubbleBg, 0.25));
    if (ent && ent.status === 'running' && Math.sin(time * 9 + (ent.seed || 0)) > 0.6) {
      R(a, kx + kw + 3, ky + 1, 2, 2, pal.accent);
    }
    // desk lamp (per-seed) with a warm spot
    if (desk.lamp) {
      const lx = x + w - 20;
      const ly = y + 8;
      a.beginPath();
      a.ellipse(lx + 4, ly + 24, 24, 11, 0, 0, TAU);
      a.fillStyle = alpha(paletteEmit(pal), 0.12);
      a.fill();
      R(a, lx + 3, ly + 10, 3, 16, pal.metalDark);
      R(a, lx - 2, ly + 26, 12, 2, pal.metalDark);
      for (let i = 0; i < 3; i++) R(a, lx - 3 + i, ly + 4 + i * 2, 14 - i * 2, 3, pal.leatherDark);
      R(a, lx - 2, ly + 10, 12, 2, alpha(paletteEmit(pal), 0.9));
    }
    // personal props (deterministic per desk)
    if (desk.mug) {
      const mx2 = x + 11;
      const my2 = y + h - 24;
      R(a, mx2, my2, 8, 8, pal.bubbleBg);
      R(a, mx2 + 8, my2 + 2, 3, 4, pal.bubbleBg);
      R(a, mx2 + 1, my2 + 1, 6, 2, pal.coffee);
      if (ent && ent.coffeeTtl > 0) steamWisp(a, pal, mx2 + 2, my2 - 2, time, 0.2, 10);
    }
    if (desk.papers) {
      R(a, x + w - 30, y + h - 30, 20, 13, pal.bubbleBg);
      R(a, x + w - 28, y + h - 33, 20, 13, pal.boardCard);
      R(a, x + w - 25, y + h - 28, 13, 1, alpha(pal.textDim, 0.45));
      R(a, x + w - 25, y + h - 25, 10, 1, alpha(pal.textDim, 0.35));
      R(a, x + w - 25, y + h - 22, 12, 1, alpha(pal.textDim, 0.3));
    }
    if (desk.sticky) {
      R(a, x + w - 20, y + 4, 11, 11, pal.warn);
      R(a, x + w - 18, y + 8, 7, 2, alpha(pal.wallDark, 0.4));
      R(a, x + w - 18, y + 11, 5, 2, alpha(pal.wallDark, 0.35));
      R(a, x + 6, y + 4, 8, 8, alpha(pal.ok, 0.9));
    }
    if (desk.plant) {
      R(a, x + w - 17, y + h - 22, 10, 8, pal.pot);
      R(a, x + w - 19, y + h - 29, 14, 9, pal.plant);
      R(a, x + w - 15, y + h - 32, 9, 7, pal.plantLight);
    }
    if (desk.books) {
      R(a, x + 3, y + h - 22, 7, 14, pal.shirt);
      R(a, x + 3, y + h - 22, 7, 3, pal.shirtAlt);
    }
    // second monitor: lead always, some teammates too (per-seed variant)
    if (isLead || desk.dualMonitor) {
      const sx = x + 10;
      const sy = y + 8;
      R(a, sx - 2, sy - 2, 28, 24, pal.monitorDark);
      R(a, sx, sy, 24, 20, pal.monitorEdge);
      monitorContent(a, pal, ent, sx, sy, 24, 20, time + 1.3, 37);
      R(a, sx + 10, sy + 22, 6, 3, pal.monitorDark);
    }
    // lead extras: chair mat, meeting tray, nameplate
    if (isLead) {
      R(a, desk.seatX - 26, desk.seatY - 18, 52, 36, alpha(pal.chairDark, 0.35));
      R(a, desk.seatX - 24, desk.seatY - 16, 48, 32, alpha(pal.metal, 0.18));
      R(a, desk.x + 40, desk.y + desk.h - 22, 40, 12, pal.leatherDark);
      R(a, desk.x + 42, desk.y + desk.h - 20, 36, 8, pal.leather);
      R(a, desk.x + 46, desk.y + desk.h - 18, 12, 4, pal.bubbleBg);
      R(a, desk.x + 60, desk.y + desk.h - 18, 14, 4, pal.boardCard);
      R(a, x + 18, y + h - 7, 92, 9, pal.accent);
      R(a, x + 20, y + h - 5, 88, 5, alpha(pal.bubbleBg, 0.85));
      R(a, x + 24, y + h - 4, 34, 2, alpha(pal.accent, 0.75));
      R(a, x + 62, y + h - 4, 26, 2, alpha(pal.textDim, 0.5));
    }
    if (!ent) {
      R(a, x + 14, y + 20, 30, 18, mix(pal.coffee, pal.desk, 0.5));
      R(a, x + 14, y + 20, 30, 3, shade(mix(pal.coffee, pal.desk, 0.5), 0.2));
      R(a, x + 18, y + 26, 22, 3, alpha(pal.deskEdge, 0.6));
    }
    if (selected) {
      const pulse = 0.55 + 0.35 * Math.sin(time * 5);
      outline(a, x - 4, y - 4, w + 8, h + 8, alpha(pal.selection, pulse), 2);
      R(a, x + 8, y + h + 2, w - 16, 3, alpha(pal.selection, 0.35));
    } else if (hovered) {
      outline(a, x - 3, y - 3, w + 6, h + 6, alpha(pal.bubbleBg, 0.4), 1);
    }
  }

  function drawConfetti(a, pal, world) {
    const list = world.confetti;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      const idx = Math.floor(p.colorIndex) % pal.confetti.length;
      const col = pal.confetti[idx];
      const fade = clamp(p.ttl / Math.min(400, p.life), 0, 1);
      R(a, p.x, p.y, p.size, p.size, alpha(col, 0.35 + 0.65 * fade));
    }
  }

  function drawFlyingCards(a, pal, world) {
    const list = world.flying;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const p = clamp01(num(f.t / (f.dur || 1), 0));
      if (f.kind === 'sticky') {
        const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        const sx = f.x0 + (f.x1 - f.x0) * ease;
        const sy = f.y0 + (f.y1 - f.y0) * ease - Math.sin(p * Math.PI) * 40;
        const wob = Math.round(Math.sin(p * Math.PI * 3) * 2);
        a.save();
        a.translate(sx, sy);
        a.rotate(p * 1.4);
        R(a, -5, -5, 10, 10, alpha(pal.warn, 0.3 + 0.7 * (1 - p)));
        R(a, -4, -4, 8, 8, alpha(pal.warn, 0.6 + 0.4 * (1 - p)));
        R(a, -3, -2, 6, 1, alpha(pal.wallDark, 0.45));
        R(a, -3, 0, 4, 1, alpha(pal.wallDark, 0.35));
        a.restore();
        void wob;
        continue;
      }
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      const x = f.x0 + (f.x1 - f.x0) * ease;
      const y = f.y0 + (f.y1 - f.y0) * ease - Math.sin(p * Math.PI) * 46;
      const w = 64;
      const h = 16;
      R(a, x - w / 2, y - h / 2, w, h, pal.boardCard);
      outline(a, x - w / 2, y - h / 2, w, h, pal.cardFrame, 1);
      R(a, x - w / 2, y - h / 2, 3, h, pal.ok);
      T(a, '✓', x + w / 2 - 8, y + 1, pal.ok, 'bold 9px ' + FONT_STACK, 'center', 'middle');
      T(a, str(f.subject).slice(0, 8), x - w / 2 + 6, y + 1, pal.cardInk, '5px ' + FONT_STACK, 'left', 'middle');
    }
  }

  function drawCheers(a, pal, world) {
    const list = world.cheers;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const p = clamp(num(c.ttl / (c.maxTtl || 1), 0), 0, 1);
      const scale = 1 + (1 - p) * 1.2;
      const size = 10 * scale;
      const x = c.x;
      const y = c.y - (1 - p) * 6;
      const col = alpha(pal.ok, 0.4 + 0.6 * p);
      R(a, x - size / 2, y, size * 0.18, size * 0.18, col);
      R(a, x - size * 0.1, y + size * 0.18, size * 0.18, size * 0.18, col);
      R(a, x + size * 0.28, y - size * 0.3, size * 0.18, size * 0.5, col);
    }
  }

  function clamp01(v) {
    return clamp(num(v, 0), 0, 1);
  }

  function drawPlants(a, pal, world, time) {
    const list = world.layout.plants || [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      drawPlant(a, pal, p.x, p.y, p.size, p.seed, time);
    }
  }

  // ================================================================= OVERLAY
  function labelFontSize(cssW, zoom) {
    const base = 10;
    const widthFactor = cssW < 1000 ? 0.9 : 1;
    return clamp(Math.round(base * (0.85 + 0.2 * zoom) * widthFactor), 8, 13);
  }

  function screenPoint(world, x, y) {
    const v = world.view;
    return { x: x * v.scale + v.ox, y: y * v.scale + v.oy };
  }

  // Batch 3 (label fix): at fit zoom the old code drew a status dot + the first
  // initial, which read as a stray letter above every head. Compact mode now
  // renders a real short name tag (dot + truncated name on a pill plate); full
  // names return above zoom 1.05. Layout is pure/deterministic so it is testable:
  // greedy vertical de-overlap (4 slots), no lone-letter fallback (dot only when
  // there is no free slot), labels hidden while a bubble is open.
  const LABEL_SLOTS = 4;
  const LABEL_GAP = 2;

  function compactNameText(name) {
    const src = str(name).trim();
    if (!src) return '';
    return src.length > 9 ? src.slice(0, 9) + '…' : src;
  }

  function fullNameText(name) {
    const src = str(name).trim();
    if (!src) return '';
    return src.length > 16 ? src.slice(0, 15) + '…' : src;
  }

  function layoutNameTags(world, cssW, cssH, zoom, measure) {
    const compact = zoom < 1.05;
    const fs = labelFontSize(cssW, zoom);
    const tagFs = compact ? clamp(Math.round(9 + zoom), 9, 10) : fs;
    const bubbleIds = Object.create(null);
    for (let i = 0; i < world.bubbles.length; i++) {
      const b = world.bubbles[i];
      if (b && b.agentId) bubbleIds[b.agentId] = 1;
    }
    const placed = [];
    const tags = [];
    const dots = [];
    const overlaps = function (x, y, w, h) {
      for (let i = 0; i < placed.length; i++) {
        const r = placed[i];
        if (x < r.x + r.w && r.x < x + w && y < r.y + r.h && r.y < y + h) return true;
      }
      return false;
    };
    const list = world.order.length ? world.order : world.agents;
    for (let i = 0; i < list.length; i++) {
      const ent = list[i];
      if (!ent || !ent.name) continue;
      if (ent.status === 'provisioning') continue;
      const p = screenPoint(world, ent.x, ent.y - 50);
      if (p.x < -60 || p.x > cssW + 60 || p.y < -40 || p.y > cssH + 40) continue;
      const statusKey = ent.status || 'inactive';
      const id = ent.id;
      if (bubbleIds[id]) {
        tags.push({ id: id, kind: compact ? 'compact' : 'full', hidden: true, text: '', w: 0, h: 0, fontSize: tagFs });
        continue;
      }
      const text = compact ? compactNameText(ent.name) : fullNameText(ent.name);
      if (!text) continue;
      const tw = Math.max(1, measure(text, tagFs));
      if (compact) {
        const padX = 4;
        const dotW = 6;
        const w = Math.round(tw + dotW + padX * 2);
        const h = tagFs + 4;
        const x = clamp(p.x - w / 2, 2, cssW - w - 2);
        const y0 = clamp(p.y - 2, h + 3, cssH - 3);
        let y = y0;
        let ok = false;
        let usedSlot = 0;
        for (let slot = 0; slot < LABEL_SLOTS; slot++) {
          const yy = y0 - slot * (h + LABEL_GAP);
          if (yy - h < 2) break;
          if (!overlaps(x - 1, yy - h - 1, w + 2, h + 2)) { y = yy; ok = true; usedSlot = slot; break; }
        }
        if (!ok) {
          dots.push({ id: id, x: p.x, y: clamp(p.y - 2, 3, cssH - 3), statusKey: statusKey, hidden: false });
          continue;
        }
        placed.push({ x: x - 1, y: y - h - 1, w: w + 2, h: h + 2 });
        tags.push({
          id: id, kind: 'compact', hidden: false, text: text, x: x, y: y, w: w, h: h, slot: usedSlot,
          textW: tw, fontSize: tagFs, statusKey: statusKey, dotX: x + 4, dotY: y - h / 2,
          textX: x + 9, baseline: y - 2.5,
        });
        continue;
      }
      // full name (>1.05 zoom): same styling as before, deterministic stacking
      const w = Math.round(tw + 12);
      const h = fs + 3;
      const x = clamp(p.x - tw / 2, 2, cssW - tw - 2);
      const y0 = clamp(p.y - 2, fs + 2, cssH - 2);
      let y = y0;
      let ok = false;
      let usedSlot = 0;
      for (let slot = 0; slot < LABEL_SLOTS; slot++) {
        const yy = y0 - slot * (fs + 3);
        if (yy - fs < 2) break;
        if (!overlaps(x - 6, yy - fs, tw + 12, fs + 3)) { y = yy; ok = true; usedSlot = slot; break; }
      }
      if (!ok) {
        dots.push({ id: id, x: p.x, y: clamp(p.y - 2, 3, cssH - 3), statusKey: statusKey, hidden: false });
        continue;
      }
      placed.push({ x: x - 6, y: y - fs, w: tw + 12, h: fs + 3 });
      tags.push({
        id: id, kind: 'full', hidden: false, text: text, x: x, y: y, w: w, h: h, slot: usedSlot,
        textW: tw, fontSize: fs, statusKey: statusKey, dotX: x - 4, dotY: y - fs * 0.32,
        textX: x + 1, baseline: y,
      });
    }
    return { compact: compact, fontSize: tagFs, tags: tags, dots: dots };
  }

  function drawNameLabels(c, pal, world, labels, cssW, cssH, zoom) {
    const layout = layoutNameTags(world, cssW, cssH, zoom, function (text, fsz) {
      c.font = 'bold ' + fsz + 'px ' + FONT_STACK;
      return c.measureText(text).width;
    });
    // status dots that could not get a tag (never a lone letter)
    for (let i = 0; i < layout.dots.length; i++) {
      const dr = layout.dots[i];
      c.fillStyle = statusColor(pal, dr.statusKey);
      c.beginPath();
      c.arc(dr.x, dr.y, 1.7, 0, TAU);
      c.fill();
    }
    for (let i = 0; i < layout.tags.length; i++) {
      const tag = layout.tags[i];
      if (tag.hidden) continue;
      const font = 'bold ' + tag.fontSize + 'px ' + FONT_STACK;
      const statusCol = statusColor(pal, tag.statusKey);
      if (tag.kind === 'compact') {
        // subtle pill plate, high-contrast name, 1px shadow + status edge
        R(c, tag.x, tag.y - tag.h, tag.w, tag.h, alpha(pal.bubbleBg, 0.94));
        R(c, tag.x, tag.y - tag.h, tag.w, 1, alpha(pal.bubbleBg, 0.55));
        R(c, tag.x, tag.y, tag.w, 1, alpha(pal.shadow, 0.45));
        outline(c, tag.x + 0.5, tag.y - tag.h + 0.5, tag.w - 1, tag.h - 1, alpha(statusCol, 0.5), 1);
        c.fillStyle = statusCol;
        c.beginPath();
        c.arc(tag.dotX, tag.dotY, 1.7, 0, TAU);
        c.fill();
        T(c, tag.text, tag.textX, tag.y - 2.5, pal.bubbleText, font, 'left', 'alphabetic');
      } else {
        c.fillStyle = statusCol;
        c.beginPath();
        c.arc(tag.dotX, tag.dotY, 1.6, 0, TAU);
        c.fill();
        R(c, tag.x, tag.y - tag.fontSize - 0.5, tag.textW + 4, 1, alpha(pal.bg, 0.55));
        T(c, tag.text, tag.x + 1, tag.y + 1, alpha(pal.bg, 0.72), font, 'left', 'alphabetic');
        T(c, tag.text, tag.x, tag.y, pal.text, font, 'left', 'alphabetic');
      }
    }
  }

  function statusLabel(labels, status) {
    if (status === 'running') return labels.typing || '';
    if (status === 'provisioning') return labels.provisioning || '';
    if (status === 'failed') return labels.failed || '';
    return labels.idle || '';
  }

  function drawFocusCard(c, pal, world, labels, cssW, cssH, zoom) {
    const id = world.selectedId || world.hoverId;
    if (!id) return;
    const ent = world.byId[id];
    if (!ent) return;
    const fs = labelFontSize(cssW, zoom);
    const font = 'bold ' + fs + 'px ' + FONT_STACK;
    const fontSmall = (fs - 1) + 'px ' + FONT_STACK;
    const status = statusLabel(labels, ent.status);
    let taskLine = '';
    if (ent.task && ent.task.subject) taskLine = ent.task.subject;
    else if (labels.noTask) taskLine = labels.noTask;
    const lines = [];
    if (status) lines.push(status);
    if (taskLine) lines.push(taskLine);
    if (ent.role === 'lead' && labels.lead) lines.unshift(labels.lead);
    if (!lines.length) return;
    c.font = font;
    let maxW = c.measureText(ent.name || '').width;
    for (let i = 0; i < lines.length; i++) {
      c.font = i === 0 && lines[i] === labels.lead ? font : fontSmall;
      maxW = Math.max(maxW, c.measureText(lines[i]).width);
    }
    const w = Math.min(cssW - 8, maxW + 18);
    const lineH = fs + 3;
    const h = 6 + lines.length * lineH + (ent.name ? fs + 4 : 0);
    let x = screenPoint(world, ent.x, ent.y - 60).x - w / 2;
    let y = screenPoint(world, ent.x, ent.y - 60).y - h - 6;
    if (y < 4) y = screenPoint(world, ent.x, ent.y + 26).y + 6;
    x = clamp(x, 3, cssW - w - 3);
    y = clamp(y, 3, cssH - h - 3);
    roundRectFill(c, x, y, w, h, 4, alpha(pal.bubbleBg, 0.94), alpha(pal.accent, 0.55), 1.5);
    let ty = y + 4;
    if (ent.name) {
      T(c, ent.name.length > 22 ? ent.name.slice(0, 21) + '…' : ent.name, x + 9, ty + fs, ent.name === (labels.lead || '') ? pal.bubbleText : pal.bubbleText, font, 'left');
      ty += fs + 4;
    }
    for (let i = 0; i < lines.length; i++) {
      const isLeadLine = lines[i] === labels.lead && ent.role === 'lead';
      T(c, lines[i].length > 30 ? lines[i].slice(0, 29) + '…' : lines[i], x + 9, ty + fs - 1, isLeadLine ? pal.accent : pal.bubbleText, isLeadLine ? font : fontSmall, 'left');
      ty += lineH;
    }
    // small caret
    c.fillStyle = alpha(pal.bubbleBg, 0.94);
    c.beginPath();
    c.moveTo(clamp(screenPoint(world, ent.x, ent.y).x, x + 8, x + w - 8) - 5, y + h);
    c.lineTo(clamp(screenPoint(world, ent.x, ent.y).x, x + 8, x + w - 8) + 5, y + h);
    c.lineTo(clamp(screenPoint(world, ent.x, ent.y).x, x + 8, x + w - 8), y + h + 5);
    c.closePath();
    c.fill();
  }

  // Batch 1: bubbles are laid out in a screen-space stacker (they push upwards
  // instead of covering each other / the monitors) and the tail points down to
  // the agent's SEAT (chair) rather than the head.
  function drawBubbles(c, pal, world, labels, cssW, cssH, zoom) {
    const fs = clamp(labelFontSize(cssW, zoom) + 1, 9, 13);
    const font = fs + 'px ' + FONT_STACK;
    const maxWidth = clamp(cssW * 0.3, 150, 250);
    const entries = [];
    for (let i = 0; i < world.bubbles.length; i++) {
      const b = world.bubbles[i];
      const ent = world.byId[b.agentId];
      if (!ent) continue;
      let text = b.text;
      if (!text) {
        if (b.kind === 'alarm') text = ent.error || labels.failed || '!';
        else continue;
      }
      if (bboxVisible(world, ent.x, ent.y, cssW, cssH) === false) continue;
      const lines = wrapText(c, text, font, maxWidth, b.kind === 'alarm' ? 4 : 3);
      if (!lines.length) continue;
      const lineH = fs + 2;
      c.font = font;
      let tw = 0;
      for (let li = 0; li < lines.length; li++) tw = Math.max(tw, c.measureText(lines[li]).width);
      const padX = 7;
      const padY = 5;
      const w = Math.min(maxWidth + padX * 2, tw + padX * 2);
      const h = lines.length * lineH + padY * 2;
      const head = screenPoint(world, ent.x, ent.y - 52);
      const seat = screenPoint(world, ent.x, ent.y + 12);
      const border = b.kind === 'alarm' ? pal.err : b.kind === 'concern' ? pal.warn
        : b.kind === 'done' ? pal.ok : b.kind === 'claim' ? pal.ok
        : b.kind === 'coffee' ? pal.coffee : pal.bubbleBorder;
      entries.push({
        b: b, lines: lines, fs: fs, font: font, lineH: lineH, w: w, h: h,
        padX: padX, padY: padY, border: border,
        x: clamp(head.x - w / 2, 3, cssW - w - 3),
        y: clamp(head.y - h - 8, 3, cssH - h - 3),
        seat: seat, head: head,
      });
    }
    // settle: lower bubbles first, push colliding ones up
    entries.sort(function (e1, e2) { return e2.y - e1.y; });
    const placed = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      for (let tries = 0; tries < 8; tries++) {
        let hit = false;
        for (let j = 0; j < placed.length; j++) {
          const r = placed[j];
          if (e.x < r.x + r.w && r.x < e.x + e.w && e.y < r.y + r.h && r.y < e.y + e.h) { hit = true; break; }
        }
        if (!hit) break;
        e.y = Math.max(3, e.y - (e.h + 4));
      }
      e.y = clamp(e.y, 3, cssH - e.h - 3);
      placed.push({ x: e.x, y: e.y, w: e.w, h: e.h });
    }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const b = e.b;
      const fade = clamp(Math.min(b.ttl / 260, (b.maxTtl - b.ttl) / 140), 0, 1);
      const x = e.x;
      const y = e.y;
      const w = e.w;
      const h = e.h;
      const age = clamp(num(world.time, 0) - num(b.born, 0), 0, 1);
      const popT = clamp(age / 0.16, 0, 1);
      const pop = 1 - Math.pow(1 - popT, 3);
      const scale = 0.72 + 0.28 * pop;
      const tailX = clamp(e.seat.x, x + 12, x + w - 12);
      const headX = clamp(e.head.x, x + 12, x + w - 12);
      c.save();
      c.globalAlpha = 0.35 + 0.65 * fade;
      const cxp = x + w / 2;
      const cyp = y + h + 4;
      c.translate(cxp, cyp);
      c.scale(scale, scale);
      c.translate(-cxp, -cyp);
      roundRectFill(c, x + 1, y + 2, w, h, 5, alpha(pal.shadow, 0.35));
      roundRectFill(c, x, y, w, h, 5, pal.bubbleBg, e.border, b.kind === 'chat' ? 1 : 1.5);
      // short tail from the bubble + a thin dotted pointer down to the seat
      c.fillStyle = pal.bubbleBg;
      c.beginPath();
      c.moveTo(headX - 6, y + h - 1);
      c.lineTo(headX + 6, y + h - 1);
      c.lineTo(headX, y + h + 7);
      c.closePath();
      c.fill();
      c.fillStyle = e.border;
      c.fillRect(headX - 6, y + h - 1, 12, 1);
      const stop = Math.min(y + h + 18, e.seat.y - 6);
      if (stop > y + h + 8) {
        c.fillStyle = alpha(e.border, 0.5);
        for (let yy = y + h + 9; yy < stop; yy += 3) c.fillRect(tailX, yy, 1, 2);
      }
      for (let li = 0; li < e.lines.length; li++) {
        T(c, e.lines[li], x + e.padX, y + e.padY + li * e.lineH + e.fs - 1, pal.bubbleText, e.font, 'left', 'alphabetic');
      }
      const text = e.lines.join(' ');
      if (b.kind === 'coffee' && text === '~') {
        R(c, x + e.padX + 2, y + e.padY + 4, 8, 8, pal.coffee);
        R(c, x + e.padX + 10, y + e.padY + 6, 2, 4, pal.coffee);
        R(c, x + e.padX + 2, y + e.padY + 4, 8, 1, shade(pal.coffee, 0.3));
      } else if (b.kind === 'claim' && text === '✓') {
        R(c, x + e.padX + 2, y + e.padY + 6, 3, 3, pal.ok);
        R(c, x + e.padX + 5, y + e.padY + 8, 3, 3, pal.ok);
        R(c, x + e.padX + 7, y + e.padY + 3, 2, 8, pal.ok);
      }
      c.restore();
    }
  }

  function bboxVisible(world, x, y, cssW, cssH) {
    const p = screenPoint(world, x, y);
    return p.x > -120 && p.x < cssW + 120 && p.y > -120 && p.y < cssH + 120;
  }

  function drawBoardHeaders(c, pal, world, labels, cssW, cssH, zoom) {
    const b = world.layout.board;
    const fs = clamp(labelFontSize(cssW, zoom) - 1, 7, 11);
    const font = 'bold ' + fs + 'px ' + FONT_STACK;
    const titleMap = [labels.boardPending, labels.boardInProgress, labels.boardCompleted];
    for (let i = 0; i < b.cols.length; i++) {
      const col = b.cols[i];
      const label = titleMap[i] || '';
      const dot = screenPoint(world, col.x, b.y + 10);
      if (dot.x < -80 || dot.x > cssW + 80 || dot.y < -20 || dot.y > cssH + 20) continue;
      c.fillStyle = statusColor(pal, col.status);
      c.beginPath();
      c.arc(dot.x + 3, dot.y, 3, 0, TAU);
      c.fill();
      if (label) {
        T(c, label, dot.x + 10, dot.y + fs * 0.36, pal.text, font, 'left');
      }
    }
    if (labels.boardTitle) {
      const p = screenPoint(world, b.x + b.w / 2, b.y + 12);
      T(c, labels.boardTitle, p.x, p.y + fs * 0.36, pal.textDim, font, 'center');
    }
  }

  function drawLeadPlaque(c, pal, world, labels, cssW, cssH, zoom) {
    if (!labels.lead) return;
    const desk = world.layout.desks[0];
    if (!desk || !desk.isLeadDesk) return;
    const ent = world.byId[desk.agentId];
    if (!ent || ent.role !== 'lead') return;
    const p = screenPoint(world, desk.x + 54, desk.y + desk.h - 3.5);
    const fs = clamp(labelFontSize(cssW, zoom) - 1, 7, 12);
    const font = 'bold ' + fs + 'px ' + FONT_STACK;
    if (p.x < -80 || p.x > cssW + 80) return;
    c.save();
    c.fillStyle = pal.leadText || pal.bubbleBg;
    c.font = font;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(labels.lead, p.x, p.y);
    c.restore();
    void cssH;
  }

  function drawTooltip(c, pal, world, hoverTask, cssW, cssH) {
    if (!hoverTask) return;
    const pointerX = num(world && world.pointerX, 0);
    const pointerY = num(world && world.pointerY, 0);
    const card = hoverTask;
    const fs = clamp(10, 8, 12);
    const font = 'bold ' + fs + 'px ' + FONT_STACK;
    const fontSmall = (fs - 1) + 'px ' + FONT_STACK;
    const text = str(card.subject) || '—';
    const lines = wrapText(c, text, font, 230, 3);
    const owner = card.ownerName ? card.ownerName : '';
    const statusMap = { pending: 'pending', in_progress: 'in progress', completed: 'done' };
    const statusText = statusMap[card.status] || card.status;
    const w = clamp(Math.max(150, (lines[0] ? c.measureText(lines[0]).width : 120) + 24), 140, 260);
    const lineH = fs + 3;
    const h = 8 + lines.length * lineH + 6 + fs + 2;
    let x = pointerX + 16;
    let y = pointerY + 16;
    if (x + w > cssW - 4) x = pointerX - w - 16;
    if (y + h > cssH - 4) y = pointerY - h - 16;
    x = clamp(x, 3, cssW - w - 3);
    y = clamp(y, 3, cssH - h - 3);
    roundRectFill(c, x, y, w, h, 4, alpha(pal.bubbleBg, 0.96), alpha(pal.textDim, 0.6), 1);
    for (let i = 0; i < lines.length; i++) {
      T(c, lines[i], x + 8, y + 5 + lineH * i + fs - 1, pal.bubbleText, font, 'left');
    }
    const bottomY = y + 8 + lines.length * lineH;
    c.fillStyle = statusColor(pal, card.status);
    c.beginPath();
    c.arc(x + 12, bottomY + 2, 2.5, 0, TAU);
    c.fill();
    T(c, statusText, x + 18, bottomY + fs, pal.bubbleText, fontSmall, 'left');
    if (owner) {
      T(c, owner, x + w - 8, bottomY + fs, pal.textDim, fontSmall, 'right');
    }
    void world;
  }

  function drawEmptyHint(c, pal, labels, cssW, cssH, time) {
    const title = labels.hint || labels.emptyTitle || 'Agent Teams';
    const fs = clamp(Math.round(cssW / 70), 11, 20);
    const font = 'bold ' + fs + 'px ' + FONT_STACK;
    const fontSmall = Math.max(9, fs - 5) + 'px ' + FONT_STACK;
    c.font = font;
    const tw = c.measureText(title).width;
    const sub = labels.emptyBody || labels.noTask || '';
    c.font = fontSmall;
    const sw = sub ? c.measureText(sub).width : 0;
    const w = Math.max(220, Math.max(tw, sw) + 56);
    const h = 86;
    const x = (cssW - w) / 2;
    const y = (cssH - h) / 2;
    roundRectFill(c, x + 2, y + 3, w, h, 8, alpha(pal.shadow, 0.3));
    roundRectFill(c, x, y, w, h, 8, alpha(pal.bubbleBg, 0.9), alpha(pal.accent, 0.4), 1.5);
    // pixel monitor icon
    const ix = x + 20;
    const iy = y + 20;
    R(c, ix, iy, 34, 24, pal.bubbleText);
    R(c, ix + 3, iy + 3, 28, 17, pal.accent);
    R(c, ix + 5, iy + 6, 18, 2, alpha(pal.bubbleBg, 0.7));
    R(c, ix + 5, iy + 10, 22, 2, alpha(pal.bubbleBg, 0.5));
    R(c, ix + 5, iy + 14, 14, 2, alpha(pal.bubbleBg, 0.4));
    R(c, ix + 14, iy + 24, 6, 4, pal.bubbleText);
    R(c, ix + 9, iy + 28, 16, 3, pal.bubbleText);
    const blink = Math.sin(time * 3) > 0 ? 1 : 0.55;
    R(c, ix + 28, iy + 1, 3, 3, alpha(pal.ok, blink));
    c.fillStyle = pal.bubbleText;
    c.font = font;
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillText(title, x + 68, y + 36);
    if (sub) {
      c.fillStyle = alpha(pal.bubbleText, 0.7);
      c.font = fontSmall;
      c.fillText(sub, x + 68, y + 54);
    }
    void labels;
  }

  function drawTint(c, pal, world, ti) {
    const v = world.view;
    const w = world.width * v.scale;
    const h = world.height * v.scale;
    if (ti.phase === 'night') {
      c.fillStyle = alpha(shade(pal.bg, -0.25), 0.18);
    } else if (ti.phase === 'dusk') {
      c.fillStyle = alpha(mix(pal.bg, pal.warn, 0.35), 0.08);
    } else {
      c.fillStyle = alpha(pal.warn, 0.02);
    }
    c.fillRect(v.ox, v.oy, w, h);
    // soft vignette: warmer, darker frame around the play field
    const vig = alpha(shade(pal.bg, -0.55), 0.16);
    const vig2 = alpha(shade(pal.bg, -0.55), 0.1);
    c.fillStyle = vig;
    c.fillRect(v.ox, v.oy, w, 10);
    c.fillRect(v.ox, v.oy + h - 10, w, 10);
    c.fillRect(v.ox, v.oy, 10, h);
    c.fillRect(v.ox + w - 10, v.oy, 10, h);
    c.fillStyle = vig2;
    c.fillRect(v.ox, v.oy + 10, w, 8);
    c.fillRect(v.ox, v.oy + h - 18, w, 8);
    c.fillRect(v.ox + 10, v.oy, 8, h);
    c.fillRect(v.ox + w - 18, v.oy, 8, h);
  }

  // ==================================================================== scene
  function noopScene() {
    const api = {
      setState: function () {},
      setTheme: function () {},
      setPaused: function () {},
      setSpeed: function () {},
      setSelectedAgent: function () {},
      zoomIn: function () {},
      zoomOut: function () {},
      fit: function () {},
      resize: function () {},
      destroy: function () {},
    };
    return api;
  }

  function createOfficeScene(options) {
    const opts = options || {};
    const model = O.sceneModel;
    const canvas = opts.canvas;
    if (!model || !canvas || typeof canvas.getContext !== 'function') {
      return noopScene();
    }
    let ctx = null;
    try {
      ctx = canvas.getContext('2d');
    } catch (e) {
      ctx = null;
    }
    if (!ctx) return noopScene();

    const win = typeof window !== 'undefined' ? window : null;
    const doc = typeof document !== 'undefined' ? document : null;

    let theme = resolveTheme(opts.theme);
    let pal = buildPalette(theme);
    let labels = {};
    for (const key in DEFAULT_LABELS) if (Object.prototype.hasOwnProperty.call(DEFAULT_LABELS, key)) labels[key] = DEFAULT_LABELS[key];
    if (opts.labels && typeof opts.labels === 'object') {
      for (const key in DEFAULT_LABELS) {
        if (Object.prototype.hasOwnProperty.call(DEFAULT_LABELS, key) && typeof opts.labels[key] === 'string' && opts.labels[key]) labels[key] = opts.labels[key];
      }
    }
    let reducedMotion = !!opts.reducedMotion;
    const onSelectAgent = typeof opts.onSelectAgent === 'function' ? opts.onSelectAgent : null;
    const onSelectTask = typeof opts.onSelectTask === 'function' ? opts.onSelectTask : null;

    let world = null;
    let latestState = null;
    let paused = false;
    let destroyed = false;
    let speed = 1;
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let cssW = 0;
    let cssH = 0;
    let dpr = 1;
    let rafId = 0;
    let lastTs = 0;
    let hidden = false;
    let artCanvas = null;
    let artCtx = null;
    // Batch 2: cached static layer (floor/rugs/walls/furniture). Invalidate on
    // theme change, layout change, board changes and time-of-day phase change;
    // additionally refresh every few frames so the few slow animations baked
    // into the static pass (lamp flicker, LEDs, pads, clock) stay alive.
    let cacheCanvas = null;
    let cacheCtx = null;
    let cacheKey = '';
    let cacheLayout = null;
    let cacheTick = 0;
    let themeRev = 0;
    let resizeObserver = null;

    const pointer = {
      down: false, dragging: false, id: null,
      startX: 0, startY: 0, lastX: 0, lastY: 0,
      hoverAgent: null, hoverTask: null, hoverArea: null,
    };

    function call(fn, arg) {
      if (!fn) return;
      try { fn(arg); } catch (e) { /* UI callbacks must never break the loop */ }
    }

    function requestFrame(cb) {
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame(cb);
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(cb);
      return 0;
    }
    function cancelFrame(id) {
      if (!id) return;
      if (win && typeof win.cancelAnimationFrame === 'function') { win.cancelAnimationFrame(id); return; }
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
    }

    function ensureArt() {
      if (artCtx) return true;
      if (!doc || typeof doc.createElement !== 'function') return false;
      try {
        artCanvas = doc.createElement('canvas');
        artCanvas.width = W;
        artCanvas.height = H;
        artCtx = artCanvas.getContext('2d');
        if (artCtx) {
          try {
            cacheCanvas = doc.createElement('canvas');
            cacheCanvas.width = W;
            cacheCanvas.height = H;
            cacheCtx = cacheCanvas.getContext('2d');
          } catch (e2) {
            cacheCanvas = null;
            cacheCtx = null;
          }
        }
      } catch (e) {
        artCtx = null;
      }
      return !!artCtx;
    }

    // signature of everything the STATIC layer depends on
    function staticSignature(w, ti) {
      const cards = w.cards || [];
      let cs = cards.length + '';
      for (let i = 0; i < cards.length; i++) {
        const c = cards[i];
        cs += '|' + c.taskId + ':' + c.status + ':' + (c.ownerName || '') + ':' + (c.blocked || 0) + ':' + (c.warnings || 0);
      }
      const cols = w.boardColumns || [];
      for (let i = 0; i < cols.length; i++) cs += '#' + cols[i].total + '/' + cols[i].shown;
      return themeRev + ':' + (ti ? ti.phase : '') + ':' + (w.reducedMotion ? 'rm' : '') + ':' + cs;
    }

    function computeSize() {
      let rect = null;
      try { rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null; } catch (e) { rect = null; }
      let w = rect && rect.width ? rect.width : canvas.clientWidth || 0;
      let h = rect && rect.height ? rect.height : canvas.clientHeight || 0;
      if (!(w >= 2) || !(h >= 2)) {
        w = canvas.clientWidth >= 2 ? canvas.clientWidth : 900;
        h = canvas.clientHeight >= 2 ? canvas.clientHeight : 560;
      }
      return { w: Math.max(2, w), h: Math.max(2, h) };
    }

    function applyCanvasSize() {
      dpr = clamp(num(win && win.devicePixelRatio, 1), 1, 3);
      const size = computeSize();
      cssW = size.w;
      cssH = size.h;
      const bw = Math.max(1, Math.round(cssW * dpr));
      const bh = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
      if (world) updateViewNow();
    }

    function updateViewNow() {
      if (!world) return;
      const v = model.updateView(world, cssW, cssH, zoom, panX, panY);
      if (v) {
        panX = v.panX;
        panY = v.panY;
        zoom = v.zoom;
      }
    }

    function resize() {
      if (destroyed) return;
      try { applyCanvasSize(); } catch (e) { /* ignore */ }
      if (!rafId && !paused) ensureLoop();
      draw();
    }

    function ensureLoop() {
      if (destroyed || paused || hidden) return;
      if (rafId) return;
      lastTs = 0;
      rafId = requestFrame(frame);
    }

    function frame(ts) {
      rafId = 0;
      if (destroyed || paused || hidden) return;
      let dt = 0;
      if (lastTs) dt = ts - lastTs;
      lastTs = ts;
      if (!Number.isFinite(dt) || dt < 0) dt = 0;
      dt = Math.min(dt, 100);
      if (world) {
        try {
          model.stepWorld(world, latestState, dt, { speed: speed, reducedMotion: reducedMotion });
          world.realTime = Date.now();
        } catch (e) {
          // never let a bad state kill the animation loop
        }
      }
      draw();
      if (!destroyed && !paused && !hidden) rafId = requestFrame(frame);
    }

    function draw() {
      if (destroyed || !ctx) return;
      if (!world) {
        try {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = pal.bg;
          ctx.fillRect(0, 0, cssW, cssH);
        } catch (e) { /* ignore */ }
        return;
      }
      try {
        updateViewNow();
        const ti = timeInfo(world.realTime || Date.now());
        const view = world.view;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, cssW, cssH);
        const artOk = ensureArt() || !doc;
        if (artOk && artCtx) {
          if (cacheCtx) {
            if (world.layout !== cacheLayout) {
              cacheLayout = world.layout;
              cacheKey = '';
            }
            const tick = cacheTick++;
            const sig = staticSignature(world, ti);
            if (cacheKey !== sig || tick % 5 === 0) {
              paintStatic(cacheCtx, pal, world, ti);
              cacheKey = sig;
            }
            artCtx.setTransform(1, 0, 0, 1, 0, 0);
            artCtx.clearRect(0, 0, W, H);
            artCtx.drawImage(cacheCanvas, 0, 0);
            paintDynamic(artCtx, pal, world, ti);
          } else {
            paintArt(artCtx, pal, world, ti);
          }
          const dw = world.width * view.scale;
          const dh = world.height * view.scale;
          ctx.imageSmoothingEnabled = view.scale < 1;
          ctx.drawImage(artCanvas, view.ox, view.oy, dw, dh);
        } else {
          ctx.save();
          ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.ox, dpr * view.oy);
          paintArt(ctx, pal, world, ti);
          ctx.restore();
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        drawTint(ctx, pal, world, ti);
        // world frame line for depth
        ctx.strokeStyle = alpha(pal.wallTrim, 0.5);
        ctx.lineWidth = 1;
        ctx.strokeRect(view.ox + 0.5, view.oy + 0.5, world.width * view.scale - 1, world.height * view.scale - 1);
        // overlays (CSS-pixel space, always crisp)
        drawBoardHeaders(ctx, pal, world, labels, cssW, cssH, zoom);
        drawLeadPlaque(ctx, pal, world, labels, cssW, cssH, zoom);
        drawNameLabels(ctx, pal, world, labels, cssW, cssH, zoom);
        drawFocusCard(ctx, pal, world, labels, cssW, cssH, zoom);
        drawBubbles(ctx, pal, world, labels, cssW, cssH, zoom);
        if (!world.agents.length) drawEmptyHint(ctx, pal, labels, cssW, cssH, num(world.time, 0));
        drawTooltip(ctx, pal, world, pointer.hoverTask, cssW, cssH);
      } catch (e) {
        // draw failures must not break the page
      }
    }

    function setCursor(cursor) {
      try {
        if (canvas.style) canvas.style.cursor = cursor;
      } catch (e) { /* ignore */ }
    }

    function toWorldEvent(e) {
      let rx = 0;
      let ry = 0;
      try {
        const rect = canvas.getBoundingClientRect();
        rx = num(e.clientX, 0) - num(rect.left, 0);
        ry = num(e.clientY, 0) - num(rect.top, 0);
      } catch (err) {
        rx = num(e.clientX, 0);
        ry = num(e.clientY, 0);
      }
      return model.screenToWorld(world, rx, ry);
    }

    function hitAt(e) {
      if (!world) return null;
      const p = toWorldEvent(e);
      return model.hitTest(world, p.x, p.y);
    }

    function refreshHover(e) {
      if (!world) return;
      const hit = hitAt(e);
      const prevAgent = pointer.hoverAgent;
      const prevTask = pointer.hoverTask;
      pointer.hoverAgent = null;
      pointer.hoverTask = null;
      pointer.hoverArea = null;
      if (hit && hit.type === 'agent') pointer.hoverAgent = hit.agentId;
      else if (hit && hit.type === 'task') {
        pointer.hoverTask = hit.task;
        pointer.hoverArea = 'task';
      } else if (hit && hit.type === 'area') pointer.hoverArea = hit.area;
      world.hoverId = pointer.hoverAgent;
      world.hoverTaskId = pointer.hoverTask ? pointer.hoverTask.taskId : null;
      setCursor(pointer.hoverAgent || pointer.hoverTask ? 'pointer' : 'default');
      if (paused && (prevAgent !== pointer.hoverAgent || prevTask !== pointer.hoverTask)) draw();
    }

    function onPointerDown(e) {
      if (destroyed) return;
      pointer.down = true;
      pointer.dragging = false;
      pointer.id = e.pointerId;
      pointer.startX = num(e.clientX, 0);
      pointer.startY = num(e.clientY, 0);
      pointer.lastX = pointer.startX;
      pointer.lastY = pointer.startY;
      try { if (canvas.setPointerCapture && e.pointerId !== undefined) canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (typeof e.preventDefault === 'function') e.preventDefault();
    }

    function onPointerMove(e) {
      if (destroyed) return;
      if (world) {
        world.pointerX = num(e.clientX, 0);
        world.pointerY = num(e.clientY, 0);
      }
      if (pointer.down) {
        const dx = num(e.clientX, 0) - pointer.lastX;
        const dy = num(e.clientY, 0) - pointer.lastY;
        if (Math.abs(num(e.clientX, 0) - pointer.startX) + Math.abs(num(e.clientY, 0) - pointer.startY) > 4) pointer.dragging = true;
        if (pointer.dragging && world) {
          const v = world.view;
          panX -= dx / Math.max(0.05, v.scale);
          panY -= dy / Math.max(0.05, v.scale);
          updateViewNow();
          if (paused) draw();
        }
        pointer.lastX = num(e.clientX, 0);
        pointer.lastY = num(e.clientY, 0);
        return;
      }
      refreshHover(e);
      if (paused) draw();
    }

    function onPointerUp(e) {
      if (destroyed) return;
      const wasDragging = pointer.dragging;
      pointer.down = false;
      pointer.dragging = false;
      try { if (canvas.releasePointerCapture && pointer.id !== null) canvas.releasePointerCapture(pointer.id); } catch (err) { /* ignore */ }
      pointer.id = null;
      if (wasDragging) {
        refreshHover(e);
        return;
      }
      if (!world) return;
      const hit = hitAt(e);
      if (hit && hit.type === 'agent') {
        world.selectedId = hit.agentId;
        call(onSelectAgent, hit.agentId);
      } else if (hit && hit.type === 'task') {
        call(onSelectTask, hit.taskId);
      } else if (hit && hit.type === 'board') {
        call(onSelectTask, null);
      } else if (hit && hit.type === 'area') {
        /* clicking furniture keeps the selection */
      } else {
        world.selectedId = null;
        call(onSelectAgent, null);
      }
      if (paused) draw();
    }

    function onPointerLeave() {
      if (destroyed) return;
      if (world) world.hoverId = null;
      pointer.hoverAgent = null;
      pointer.hoverTask = null;
      setCursor('default');
      if (paused) draw();
    }

    function onVisibility() {
      if (destroyed || !doc) return;
      hidden = !!doc.hidden;
      if (hidden) {
        if (rafId) { cancelFrame(rafId); rafId = 0; }
      } else {
        ensureLoop();
      }
    }

    function onWindowResize() {
      if (destroyed) return;
      resize();
    }

    // ----- public API
    function setState(state) {
      if (destroyed) return;
      latestState = state && typeof state === 'object' ? state : { agents: [], tasks: [], chat: [] };
      if (!world) {
        world = model.createWorld(latestState, { reducedMotion: reducedMotion });
        try {
          applyCanvasSize();
          updateViewNow();
        } catch (e) { /* ignore */ }
      } else {
        try { model.stepWorld(world, latestState, 0, { speed: speed, reducedMotion: reducedMotion }); } catch (e) { /* ignore */ }
      }
      if (latestState.selectedAgentId && !world.selectedId && world.byId[latestState.selectedAgentId]) {
        world.selectedId = latestState.selectedAgentId;
      }
      if (world.selectedId && !world.byId[world.selectedId]) world.selectedId = null;
      if (paused) draw();
      else ensureLoop();
    }

    function setTheme(next) {
      if (destroyed) return;
      theme = resolveTheme(next);
      pal = buildPalette(theme);
      themeRev++;
      cacheKey = '';
      draw();
    }

    function setPaused(value) {
      if (destroyed) return;
      paused = !!value;
      if (paused) {
        if (rafId) { cancelFrame(rafId); rafId = 0; }
        draw();
      } else {
        ensureLoop();
      }
    }

    function setSpeed(value) {
      if (destroyed) return;
      speed = clamp(num(value, 1), 0.5, 2);
    }

    function setSelectedAgent(id) {
      if (destroyed) return;
      const next = id === null || id === undefined ? null : str(id);
      if (world) {
        world.selectedId = next && world.byId[next] ? next : null;
      }
      if (paused) draw();
    }

    function centerOnSelected() {
      if (!world) return;
      const id = world.selectedId;
      if (!id) return;
      const ent = world.byId[id];
      if (!ent) return;
      const v = model.updateView(world, cssW, cssH, zoom, panX, panY);
      if (!v) return;
      panX = world.width / 2 - ent.x;
      panY = world.height / 2 - ent.y;
      updateViewNow();
    }

    function zoomIn() {
      if (destroyed) return;
      zoom = clamp(zoom * 1.2, ZOOM_MIN, ZOOM_MAX);
      if (world) {
        centerOnSelected();
        updateViewNow();
      }
      draw();
    }

    function zoomOut() {
      if (destroyed) return;
      zoom = clamp(zoom / 1.2, ZOOM_MIN, ZOOM_MAX);
      if (world) {
        centerOnSelected();
        updateViewNow();
      }
      draw();
    }

    function fit() {
      if (destroyed) return;
      zoom = 1;
      panX = 0;
      panY = 0;
      updateViewNow();
      draw();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) { cancelFrame(rafId); rafId = 0; }
      try { if (resizeObserver && resizeObserver.disconnect) resizeObserver.disconnect(); } catch (e) { /* ignore */ }
      resizeObserver = null;
      try {
        if (win && win.removeEventListener) {
          win.removeEventListener('resize', onWindowResize);
        }
      } catch (e) { /* ignore */ }
      try {
        if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility);
      } catch (e) { /* ignore */ }
      try {
        if (canvas && canvas.removeEventListener) {
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('pointercancel', onPointerUp);
          canvas.removeEventListener('pointerleave', onPointerLeave);
        }
      } catch (e) { /* ignore */ }
      setCursor('default');
      world = null;
      latestState = null;
      artCanvas = null;
      artCtx = null;
      cacheCanvas = null;
      cacheCtx = null;
      cacheKey = '';
      cacheLayout = null;
      ctx = null;
    }

    // ----- init
    try {
      if (canvas.addEventListener) {
        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('pointerleave', onPointerLeave);
      }
      if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);
      if (win && win.addEventListener) win.addEventListener('resize', onWindowResize);
      const RO = (typeof ResizeObserver !== 'undefined' && ResizeObserver) || (win && win.ResizeObserver);
      if (RO) {
        resizeObserver = new RO(function () { resize(); });
        resizeObserver.observe(canvas);
      }
    } catch (e) { /* optional listeners */ }

    applyCanvasSize();
    if (doc && doc.hidden) hidden = true;
    if (!hidden) ensureLoop();
    draw();

    return {
      setState: setState,
      setTheme: setTheme,
      setPaused: setPaused,
      setSpeed: setSpeed,
      setSelectedAgent: setSelectedAgent,
      zoomIn: zoomIn,
      zoomOut: zoomOut,
      fit: fit,
      resize: resize,
      destroy: destroy,
    };
  }

  O.createOfficeScene = createOfficeScene;
  O.officeSceneLabelLayout = {
    layoutNameTags: layoutNameTags,
    compactNameText: compactNameText,
    fullNameText: fullNameText,
    labelFontSize: labelFontSize,
    drawLabels: drawNameLabels,
    slots: LABEL_SLOTS,
  };
  O.officeSceneDefaults = { theme: DEFAULT_THEME, labels: DEFAULT_LABELS, zoomRange: [ZOOM_MIN, ZOOM_MAX] };
})();
