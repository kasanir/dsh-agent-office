/* ---- src/office-app.js — vanilla-DOM office panel (no React) ---- */
/*
 * `O.createOfficeApp(container, { t, onOpenAgentSession, reducedMotion })`
 * builds the whole office panel: header with controls, the canvas scene (via
 * `O.createOfficeScene`), the agent strip and the Чат / Доска / Агент sidebar.
 *
 * The app is a thin, idempotent renderer over the normalized `OfficeState`:
 * `update(state)` may be called as often as the host likes, `setTheme(theme)`
 * re-resolves the palette, `destroy()` releases every listener/timer/observer.
 *
 * Nothing here depends on React, on a bundler, or on network/asset access. All
 * dynamic text is written with `textContent`; user data never reaches innerHTML.
 *
 * Batch 1 (P0 UI): WCAG-safe text tokens, panel colours taken from the scene
 * palette, selection sync (scroll + 2px accent bar + ring pulse), honest hit
 * targets, a 44px header with status chips, inline-SVG control icons, chat meta
 * hierarchy + jump-to-latest + scroll fades, muted failure notice, sticky-note
 * board cards with ghost slots.
 */
(function () {
  'use strict';

  const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ------------------------------------------------------------------ *
   * tiny helpers
   * ------------------------------------------------------------------ */

  const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
  const list = (value) => (Array.isArray(value) ? value : []);

  /** Create an element with an optional class list and text. */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (typeof className === 'string' && className !== '') node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /** Replace all children (never innerHTML). */
  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  /** Show/hide without fighting the stylesheet. */
  function toggle(node, visible) {
    if (visible) node.removeAttribute('hidden');
    else node.setAttribute('hidden', '');
  }

  /** Initials for an avatar; falls back to a neutral glyph. */
  function initials(name) {
    const words = String(name === undefined || name === null ? '' : name)
      .trim()
      .split(/\s+/)
      .filter((word) => word !== '');
    if (words.length === 0) return '·';
    let result = '';
    for (let index = 0; index < Math.min(2, words.length); index += 1) {
      const chars = Array.from(words[index]);
      if (chars.length > 0) result += chars[0];
    }
    return result.toUpperCase();
  }

  /** Deterministic per-agent hue for avatars / board owner strips. */
  function hueOf(id) {
    const text = String(id === undefined || id === null ? '' : id);
    let hash = 0;
    for (let index = 0; index < text.length; index += 1) {
      hash = (hash * 31 + text.charCodeAt(index)) % 360;
    }
    return hash;
  }

  /** Avatar span with initials + hue; `extra` adds size modifiers. */
  function avatarOf(name, id, extra) {
    const node = el('span', `dsh-office-avatar${extra ? ` ${extra}` : ''}`);
    node.style.setProperty('--dsh-office-hue', String(hueOf(id === undefined || id === null ? name : id)));
    node.textContent = initials(name === undefined ? id : name);
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  /** Keep unread badges narrow. */
  function unreadText(count) {
    return count > 99 ? '99+' : String(count);
  }

  /** Small SVG node factory (inline icons, no assets). */
  function svgNode(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (isRecord(attrs)) {
      for (const key of Object.keys(attrs)) node.setAttribute(key, String(attrs[key]));
    }
    return node;
  }

  /**
   * Inline SVG icon (16px controls, optionally 14px tabs). Names: pause, play,
   * speed, zoom-in, zoom-out, fit, expand, chevron-down, close, chat, board,
   * agent.
   */
  function iconSvg(name, size) {
    const dimension = typeof size === 'number' && size > 0 ? size : 16;
    const svg = svgNode('svg', {
      width: dimension,
      height: dimension,
      viewBox: '0 0 16 16',
      fill: 'none',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'dsh-office-svg',
    });
    const stroke = {
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    };
    const path = (d, extra) => {
      svg.appendChild(svgNode('path', Object.assign({ d }, stroke, extra || {})));
    };
    const circle = (cx, cy, radius, extra) => {
      svg.appendChild(svgNode('circle', Object.assign({ cx, cy, r: radius }, stroke, extra || {})));
    };
    if (name === 'pause') {
      path('M5.75 3.5v9', { 'stroke-width': 2 });
      path('M10.25 3.5v9', { 'stroke-width': 2 });
    } else if (name === 'play') {
      svg.appendChild(svgNode('path', {
        d: 'M5.6 3.2l7.1 4.8-7.1 4.8z',
        fill: 'currentColor',
        stroke: 'none',
      }));
    } else if (name === 'speed') {
      circle(8, 8, 5.1);
      path('M8 8l2.7-2.7');
      path('M8 8h.01', { 'stroke-width': 2 });
    } else if (name === 'zoom-in') {
      circle(7, 7, 4.2);
      path('M10.1 10.1l3.1 3.1');
      path('M5.1 7h3.8');
      path('M7 5.1v3.8');
    } else if (name === 'zoom-out') {
      circle(7, 7, 4.2);
      path('M10.1 10.1l3.1 3.1');
      path('M5.1 7h3.8');
    } else if (name === 'fit') {
      /* frame corners: unmistakably "fit the office", not "copy" */
      path('M2.5 5.5V2.5h3');
      path('M10.5 2.5h3v3');
      path('M13.5 10.5v3h-3');
      path('M5.5 13.5h-3v-3');
    } else if (name === 'expand') {
      path('M2.5 6V2.5H6');
      path('M10 2.5h3.5V6');
      path('M13.5 10v3.5H10');
      path('M6 13.5H2.5V10');
    } else if (name === 'chat') {
      path('M2.6 3.4h10.8v7.2H7.4l-3.1 2.4v-2.4H2.6z');
      path('M5.2 6.5h5.6');
      path('M5.2 8.6h3.6');
    } else if (name === 'board') {
      path('M2.6 3.2h10.8v9.6H2.6z');
      path('M6.2 3.2v9.6');
      path('M9.8 3.2v9.6');
    } else if (name === 'agent') {
      circle(8, 5.4, 2.5);
      path('M3.6 13.2c0-2.5 1.9-4.2 4.4-4.2s4.4 1.7 4.4 4.2');
    } else if (name === 'chevron-down') {
      path('M4 6.25l4 4 4-4');
    } else if (name === 'close') {
      path('M4.75 4.75l6.5 6.5');
      path('M11.25 4.75l-6.5 6.5');
    }
    return svg;
  }

  /** Wrap `t` with `{token}` interpolation + missing-key detection. */
  function createTranslate(t) {
    const source = typeof t === 'function' ? t : null;
    function raw(key, vars) {
      let text = key;
      if (source !== null) {
        try {
          const value = source(key, vars);
          if (typeof value === 'string' && value !== '') text = value;
        } catch (error) {
          text = key;
        }
      }
      return { text, missing: text === key || text === '' };
    }
    function format(key, vars) {
      const result = raw(key, vars);
      if (result.missing) return '';
      if (vars === undefined || vars === null) return result.text;
      return result.text.replace(/\{(\w+)\}/g, (match, name) => (
        vars[name] === undefined || vars[name] === null ? match : String(vars[name])
      ));
    }
    return { raw, format };
  }

  /** Human label for one status from the contracted keys. */
  const STATUS_KEYS = {
    running: 'status.running',
    inactive: 'status.inactive',
    provisioning: 'status.provisioning',
    failed: 'status.failed',
  };
  const STATUS_ORDER = ['running', 'inactive', 'provisioning', 'failed'];

  function statusLabel(translate, status) {
    const key = STATUS_KEYS[status] || STATUS_KEYS.inactive;
    const label = translate.format(key);
    return label !== '' ? label : '';
  }

  /** Walk up from a node looking for anything that owns focus itself. */
  function closestInteractive(node) {
    let current = node;
    while (current && current !== document.body) {
      const tag = typeof current.tagName === 'string' ? current.tagName.toLowerCase() : '';
      if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'textarea'
        || tag === 'select' || tag === 'summary') return current;
      if (current.isContentEditable === true) return current;
      if (typeof current.getAttribute === 'function') {
        const tabindex = current.getAttribute('tabindex');
        if (tabindex !== null && tabindex !== '-1') return current;
      }
      current = current.parentNode;
    }
    return null;
  }

  /** Editable targets never receive panel keyboard shortcuts. */
  function isEditableTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable === true) return true;
    return false;
  }

  /** Apply an accessible label + tooltip, skipping empty locale strings. */
  function setLabel(node, label, fallbackTitle) {
    const text = typeof label === 'string' ? label : '';
    const title = text !== '' ? text : (typeof fallbackTitle === 'string' ? fallbackTitle : '');
    if (text !== '') node.setAttribute('aria-label', text);
    else node.removeAttribute('aria-label');
    if (title !== '') node.setAttribute('title', title);
    else node.removeAttribute('title');
  }

  /** First matching descendant carrying `data-agent-id="<id>"`. */
  function findByAgentId(container, agentId) {
    if (container === null || agentId === null) return null;
    const nodes = container.querySelectorAll('[data-agent-id]');
    for (const node of nodes) {
      if (node.getAttribute('data-agent-id') === agentId) return node;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * theme plumbing
   * ------------------------------------------------------------------ */

  /** `theme` keys the scene expects, mapped to our scoped CSS variables. */
  const SCENE_THEME_VARS = {
    bg: '--dsh-office-scene-bg',
    floor: '--dsh-office-scene-floor',
    floorAlt: '--dsh-office-scene-floor-alt',
    wall: '--dsh-office-scene-wall',
    wallTrim: '--dsh-office-scene-wall-trim',
    desk: '--dsh-office-scene-desk',
    deskEdge: '--dsh-office-scene-desk-edge',
    chair: '--dsh-office-scene-chair',
    skin: '--dsh-office-scene-skin',
    hair: '--dsh-office-scene-hair',
    shirt: '--dsh-office-scene-shirt',
    shirtAlt: '--dsh-office-scene-shirt-alt',
    pants: '--dsh-office-scene-pants',
    screen: '--dsh-office-scene-screen',
    screenGlow: '--dsh-office-scene-screen-glow',
    text: '--dsh-office-scene-text',
    textDim: '--dsh-office-scene-text-dim',
    accent: '--dsh-office-scene-accent',
    ok: '--dsh-office-scene-ok',
    warn: '--dsh-office-scene-warn',
    err: '--dsh-office-scene-err',
    bubbleBg: '--dsh-office-scene-bubble-bg',
    bubbleText: '--dsh-office-scene-bubble-text',
    bubbleBorder: '--dsh-office-scene-bubble-border',
    shadow: '--dsh-office-scene-shadow',
    plant: '--dsh-office-scene-plant',
    coffee: '--dsh-office-scene-coffee',
    board: '--dsh-office-scene-board',
    boardCard: '--dsh-office-scene-board-card',
    selection: '--dsh-office-scene-selection',
  };

  const SCENE_CONFETTI_VAR = '--dsh-office-scene-confetti';

  /** Last-resort palette if the stylesheet is somehow not installed yet. */
  const FALLBACK_THEME = {
    bg: '#eef1f6', floor: '#e5e9f0', floorAlt: '#dde2eb', wall: '#f5f7fb',
    wallTrim: '#d6dbe5', desk: '#c9a87c', deskEdge: '#a8875f', chair: '#6b7486',
    skin: '#f0c8a2', hair: '#3b3347', shirt: '#5b7cfa', shirtAlt: '#e26b8c',
    pants: '#3f4657', screen: '#243147', screenGlow: '#7fd1ff', text: '#10131a',
    textDim: '#6a7385', accent: '#4d6bfe', ok: '#1f9d68', warn: '#dda008',
    err: '#e0484d', bubbleBg: '#ffffff', bubbleText: '#10131a',
    bubbleBorder: '#d3d8e2', shadow: 'rgba(20, 25, 40, 0.18)', plant: '#3f9d6b',
    coffee: '#8a5a3b', board: '#2f3b52', boardCard: '#f4e9c9', selection: '#4d6bfe',
    confetti: ['#f4c542', '#ef6f6c', '#4fb3ff', '#5ad1a0', '#c084fc', '#ff9f5a'],
  };

  /** Best-effort dark-mode detection for both DSH and the preview shell. */
  function detectDark() {
    try {
      const body = document.body;
      const rootEl = document.documentElement;
      if (body && body.hasAttribute('data-ds-dark-theme')) return true;
      const attr = (body && body.getAttribute('data-theme'))
        || (rootEl && rootEl.getAttribute('data-theme'));
      if (attr === 'dark') return true;
      if (attr === 'light') return false;
      if (body && body.classList && body.classList.contains('dark')) return true;
      if (rootEl && rootEl.classList && rootEl.classList.contains('dark')) return true;
      // Inside a themed shell (DSH or a preview with a DSH palette) the absence
      // of a dark marker means the light theme — never guess from the OS.
      let themedShell = false;
      if (body !== null) {
        try {
          const styles = window.getComputedStyle(body);
          themedShell = String(styles.getPropertyValue('--dsw-alias-bg-layer-1') || '').trim() !== ''
            || String(styles.getPropertyValue('--dsw-alias-bg-base') || '').trim() !== '';
        } catch (error) {
          themedShell = false;
        }
      }
      if (themedShell) return false;
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches === true;
      }
    } catch (error) {
      /* ignore — light theme is the safe default */
    }
    return false;
  }

  /** Merge an explicit partial theme over the resolved one. */
  function mergeTheme(base, patch) {
    const merged = {};
    for (const key of Object.keys(base)) merged[key] = base[key];
    if (isRecord(patch)) {
      for (const key of Object.keys(patch)) {
        const value = patch[key];
        if (key === 'confetti') {
          if (Array.isArray(value) && value.length > 0) {
            merged.confetti = value.filter((entry) => typeof entry === 'string' && entry !== '');
          }
        } else if (typeof value === 'string' && value !== '') {
          merged[key] = value;
        }
      }
    }
    return merged;
  }

  /** Idempotent stylesheet injection (plugin entry injects it too). */
  function ensureStyles() {
    try {
      if (typeof document === 'undefined') return null;
      const existing = document.querySelector(
        'style[data-plugin-css="dsh-agent-office/office.css"], style[data-dsh-office-css]',
      );
      if (existing !== null) return null;
      const css = typeof O.officeCss === 'string' ? O.officeCss : '';
      if (css === '') return null;
      const style = document.createElement('style');
      style.setAttribute('data-dsh-office-css', '1');
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
      return style;
    } catch (error) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   * application
   * ------------------------------------------------------------------ */

  let instanceCounter = 0;

  /** Status chips + tab badges share this badge formatter. */
  function countLabel(translate, status, count) {
    const label = statusLabel(translate, status);
    if (label === '') return String(count);
    return `${label}: ${count}`;
  }

  /**
   * Mount the office panel.
   * @param container - element to mount into (entry passes `div.dsh-office-mount`).
   * @param options - `{ t, onOpenAgentSession, reducedMotion }`.
   * @returns `{ update, setTheme, destroy }` (safe no-op if mounting is impossible).
   */
  function createOfficeApp(container, options) {
    if (typeof document === 'undefined' || container === null || container === undefined
      || typeof container.appendChild !== 'function') {
      return { update() {}, setTheme() {}, destroy() {} };
    }
    const opts = isRecord(options) ? options : {};
    const translate = createTranslate(opts.t);
    const onOpenAgentSession = typeof opts.onOpenAgentSession === 'function'
      ? opts.onOpenAgentSession
      : null;
    let reducedMotion = opts.reducedMotion === true;
    if (opts.reducedMotion === undefined && typeof window !== 'undefined'
      && typeof window.matchMedia === 'function') {
      try {
        reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
      } catch (error) {
        reducedMotion = false;
      }
    }

    instanceCounter += 1;
    const uid = `dsh-office-${instanceCounter}`;
    const panelTitle = translate.format('page.title');
    const disposers = [];
    const flashTimers = new Map();
    const ringTimers = new Set();
    const rafIds = new Set();
    let injectedStyle = ensureStyles();
    let lastState = null;
    let selectedId = null;
    let userSelected = false;
    let activeTab = 'chat';
    let expanded = false;
    const expandState = { chat: false, board: false };
    let paused = false;
    let speedIndex = 1;
    const SPEEDS = [0.5, 1, 1.5, 2];
    let chatStick = true;
    let firstUpdate = true;
    let scene = null;
    let sceneCreateFailed = false;
    let theme = null;
    let themeObserver = null;
    let destroyed = false;
    let flashTarget = null;
    let lastChatKey = '';
    let lastBoardKey = '';
    let lastAgentKey = '';
    let lastStripKey = '';

    /* ---------------------------------------------------------------- *
     * DOM skeleton
     * ---------------------------------------------------------------- */

    const root = el('div', 'dsh-office-root');
    root.setAttribute('data-agent-office', 'ui');
    root.setAttribute('tabindex', '-1');
    root.setAttribute('role', 'region');
    if (panelTitle !== '') root.setAttribute('aria-label', panelTitle);
    if (reducedMotion) root.setAttribute('data-reduced-motion', 'true');
    const reportedTheme = detectDark() ? 'dark' : 'light';
    root.setAttribute('data-theme', reportedTheme);

    /* header: title + status chips · selection pill · controls (44px) */
    const header = el('header', 'dsh-office-header');
    const titleBlock = el('div', 'dsh-office-titleblock');
    const titleNode = el('h1', 'dsh-office-title', translate.format('page.title'));
    const statusChips = el('div', 'dsh-office-statuschips');
    statusChips.setAttribute('role', 'group');
    titleBlock.appendChild(titleNode);
    titleBlock.appendChild(statusChips);
    const headerDescription = translate.format('page.description')
      || translate.format('page.subtitle');
    if (headerDescription !== '') titleBlock.setAttribute('title', headerDescription);

    const selectedPill = el('div', 'dsh-office-selected');
    const selectedDot = el('span', 'dsh-office-dot');
    const selectedName = el('span', 'dsh-office-selected-name');
    const selectedClear = el('button', 'dsh-office-selected-clear');
    selectedClear.type = 'button';
    selectedClear.appendChild(iconSvg('close'));
    setLabel(selectedClear, translate.format('agent.close'));
    selectedPill.appendChild(selectedDot);
    selectedPill.appendChild(selectedName);
    selectedPill.appendChild(selectedClear);
    toggle(selectedPill, false);

    const controls = el('div', 'dsh-office-controls');
    const pauseBtn = el('button', 'dsh-office-btn dsh-office-btn--icon dsh-office-control');
    pauseBtn.type = 'button';
    const speedBtn = el('button', 'dsh-office-btn dsh-office-speed dsh-office-control');
    speedBtn.type = 'button';
    const speedIcon = el('span', 'dsh-office-control-glyph');
    speedIcon.appendChild(iconSvg('speed'));
    const speedValue = el('span', 'dsh-office-speed-value', `${SPEEDS[speedIndex]}×`);
    speedBtn.appendChild(speedIcon);
    speedBtn.appendChild(speedValue);
    const zoomInBtn = el('button', 'dsh-office-btn dsh-office-btn--icon dsh-office-control');
    zoomInBtn.type = 'button';
    zoomInBtn.appendChild(iconSvg('zoom-in'));
    const zoomOutBtn = el('button', 'dsh-office-btn dsh-office-btn--icon dsh-office-control');
    zoomOutBtn.type = 'button';
    zoomOutBtn.appendChild(iconSvg('zoom-out'));
    const fitBtn = el('button', 'dsh-office-btn dsh-office-btn--icon dsh-office-control');
    fitBtn.type = 'button';
    fitBtn.appendChild(iconSvg('fit'));
    const sep = el('span', 'dsh-office-controls-sep');
    controls.appendChild(pauseBtn);
    controls.appendChild(speedBtn);
    controls.appendChild(sep);
    controls.appendChild(zoomInBtn);
    controls.appendChild(zoomOutBtn);
    controls.appendChild(fitBtn);

    header.appendChild(titleBlock);
    header.appendChild(selectedPill);
    header.appendChild(controls);

    /* body: scene + sidebar */
    const bodyNode = el('div', 'dsh-office-body');
    const sceneArea = el('div', 'dsh-office-scene-area');
    const canvasHost = el('div', 'dsh-office-canvas-host');
    const canvas = el('canvas', 'dsh-office-canvas');
    canvas.setAttribute('aria-label', translate.format('scene.hint'));
    canvasHost.appendChild(canvas);
    const sceneFallback = el('div', 'dsh-office-scene-fallback');
    sceneFallback.setAttribute('aria-hidden', 'true');
    toggle(sceneFallback, false);
    const sceneHint = el('div', 'dsh-office-scene-hint', translate.format('scene.hint'));
    canvasHost.appendChild(sceneFallback);
    canvasHost.appendChild(sceneHint);
    sceneArea.appendChild(canvasHost);

    const agentStrip = el('div', 'dsh-office-agentstrip');
    agentStrip.setAttribute('role', 'toolbar');
    agentStrip.setAttribute('aria-label', translate.format('agent.title'));
    sceneArea.appendChild(agentStrip);

    /* sidebar */
    const sidebar = el('aside', 'dsh-office-sidebar');
    const tabsRow = el('div', 'dsh-office-tabs');
    const tablist = el('div', 'dsh-office-tablist');
    tablist.setAttribute('role', 'tablist');

    const TAB_DEFS = [
      { id: 'chat', labelKey: 'chat.title', expandKey: 'chat.expand', icon: 'chat' },
      { id: 'board', labelKey: 'board.title', expandKey: 'board.expand', icon: 'board' },
      { id: 'agent', labelKey: 'agent.title', expandKey: null, icon: 'agent' },
    ];
    const tabButtons = {};
    const tabBadges = {};
    for (const def of TAB_DEFS) {
      const button = el('button', 'dsh-office-tab');
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.id = `${uid}-tab-${def.id}`;
      button.setAttribute('aria-controls', `${uid}-panel-${def.id}`);
      const iconWrap = el('span', 'dsh-office-tab-icon');
      iconWrap.setAttribute('aria-hidden', 'true');
      iconWrap.appendChild(iconSvg(def.icon, 14));
      button.appendChild(iconWrap);
      button.appendChild(el('span', 'dsh-office-tab-label', translate.format(def.labelKey)));
      const badge = el('span', 'dsh-office-badge');
      toggle(badge, false);
      tabBadges[def.id] = badge;
      button.appendChild(badge);
      tabButtons[def.id] = button;
      tablist.appendChild(button);
    }
    const tabUnderline = el('span', 'dsh-office-tab-underline');
    tabUnderline.setAttribute('aria-hidden', 'true');
    tablist.appendChild(tabUnderline);
    tabsRow.appendChild(tablist);

    /* panel bar: a real, visible expand control for chat / board */
    const panelbar = el('div', 'dsh-office-panelbar');
    const expandBtn = el('button', 'dsh-office-btn dsh-office-expandbtn');
    expandBtn.type = 'button';
    expandBtn.setAttribute('aria-pressed', 'false');
    const expandIcon = el('span', 'dsh-office-expandbtn-icon');
    expandIcon.setAttribute('aria-hidden', 'true');
    expandIcon.appendChild(iconSvg('expand', 14));
    const expandLabel = el('span', 'dsh-office-expandbtn-label');
    expandBtn.appendChild(expandIcon);
    expandBtn.appendChild(expandLabel);
    panelbar.appendChild(expandBtn);

    const panels = el('div', 'dsh-office-panels');

    /* chat panel: scroll wrapper with fade masks + jump-to-latest */
    const chatPanel = el('div', 'dsh-office-panel');
    chatPanel.setAttribute('role', 'tabpanel');
    chatPanel.id = `${uid}-panel-chat`;
    chatPanel.setAttribute('aria-labelledby', `${uid}-tab-chat`);
    const chatWrap = el('div', 'dsh-office-scrollwrap dsh-office-scrollwrap--chat');
    const chatList = el('div', 'dsh-office-chat-list');
    chatList.setAttribute('role', 'group');
    chatList.setAttribute('aria-label', translate.format('chat.title'));
    const chatEmpty = el('div', 'dsh-office-panel-empty', translate.format('chat.empty'));
    const jumpBtn = el('button', 'dsh-office-jump');
    jumpBtn.type = 'button';
    jumpBtn.appendChild(iconSvg('chevron-down'));
    const jumpLabel = translate.format('chat.now') || translate.format('chat.title');
    setLabel(jumpBtn, jumpLabel);
    toggle(jumpBtn, false);
    chatWrap.appendChild(chatList);
    chatWrap.appendChild(chatEmpty);
    chatWrap.appendChild(jumpBtn);
    chatPanel.appendChild(chatWrap);

    /* screen-reader live region: only the newest message (avoids re-reading all) */
    const srLive = el('div', 'dsh-office-sr-only');
    srLive.setAttribute('aria-live', 'polite');
    srLive.setAttribute('aria-atomic', 'true');

    /* board panel: 3 sticky-note columns, single scroller */
    const boardPanel = el('div', 'dsh-office-panel');
    boardPanel.setAttribute('role', 'tabpanel');
    boardPanel.id = `${uid}-panel-board`;
    boardPanel.setAttribute('aria-labelledby', `${uid}-tab-board`);
    const boardWrap = el('div', 'dsh-office-scrollwrap dsh-office-scrollwrap--board');
    const boardGrid = el('div', 'dsh-office-board');
    boardWrap.appendChild(boardGrid);
    boardPanel.appendChild(boardWrap);

    const agentPanel = el('div', 'dsh-office-panel');
    agentPanel.setAttribute('role', 'tabpanel');
    agentPanel.id = `${uid}-panel-agent`;
    agentPanel.setAttribute('aria-labelledby', `${uid}-tab-agent`);
    const agentPane = el('div', 'dsh-office-agent-pane');
    agentPanel.appendChild(agentPane);

    panels.appendChild(chatPanel);
    panels.appendChild(boardPanel);
    panels.appendChild(agentPanel);
    sidebar.appendChild(tabsRow);
    sidebar.appendChild(panelbar);
    sidebar.appendChild(panels);

    bodyNode.appendChild(sceneArea);
    bodyNode.appendChild(sidebar);

    /* empty state */
    const emptyState = el('div', 'dsh-office-empty');
    const emptyInner = el('div', 'dsh-office-empty-inner');
    emptyInner.appendChild(buildEmptyArt());
    const emptyTitle = el('div', 'dsh-office-empty-title', translate.format('empty.title'));
    const emptyBody = el('div', 'dsh-office-empty-body', translate.format('empty.body'));
    const emptyHint = el('div', 'dsh-office-empty-hint', translate.format('empty.hint'));
    const emptyDetail = el('div', 'dsh-office-empty-detail');
    toggle(emptyDetail, false);
    emptyInner.appendChild(emptyTitle);
    emptyInner.appendChild(emptyBody);
    emptyInner.appendChild(emptyHint);
    emptyInner.appendChild(emptyDetail);
    emptyState.appendChild(emptyInner);

    root.appendChild(header);
    root.appendChild(bodyNode);
    root.appendChild(emptyState);
    root.appendChild(srLive);
    container.appendChild(root);

    /* ---------------------------------------------------------------- *
     * CSS-only pixel-art placeholder
     * ---------------------------------------------------------------- */
    function buildEmptyArt() {
      const art = el('div', 'dsh-office-empty-art');
      art.setAttribute('aria-hidden', 'true');
      const parts = [
        'dsh-office-art-wall',
        'dsh-office-art-floor',
        'dsh-office-art-window',
        'dsh-office-art-cloud',
        'dsh-office-art-board',
        'dsh-office-art-desk',
        'dsh-office-art-leg dsh-office-art-leg--left',
        'dsh-office-art-leg dsh-office-art-leg--right',
        'dsh-office-art-agent',
        'dsh-office-art-monitor',
        'dsh-office-art-screen',
        'dsh-office-art-stand',
        'dsh-office-art-chair',
        'dsh-office-art-plantpot',
        'dsh-office-art-plant',
        'dsh-office-art-lamp',
        'dsh-office-art-mote dsh-office-art-mote--a',
        'dsh-office-art-mote dsh-office-art-mote--b',
        'dsh-office-art-mote dsh-office-art-mote--c',
      ];
      for (const part of parts) art.appendChild(el('i', part));
      return art;
    }

    /* ---------------------------------------------------------------- *
     * scene lifecycle
     * ---------------------------------------------------------------- */

    function resolveTheme() {
      const resolved = {};
      let styles = null;
      try {
        styles = window.getComputedStyle(root);
      } catch (error) {
        styles = null;
      }
      for (const key of Object.keys(SCENE_THEME_VARS)) {
        const name = SCENE_THEME_VARS[key];
        let value = '';
        if (styles !== null) {
          try {
            value = String(styles.getPropertyValue(name) || '').trim();
          } catch (error) {
            value = '';
          }
        }
        resolved[key] = value !== '' ? value : FALLBACK_THEME[key];
      }
      let confetti = [];
      if (styles !== null) {
        try {
          confetti = String(styles.getPropertyValue(SCENE_CONFETTI_VAR) || '')
            .split(',')
            .map((entry) => entry.trim())
            .filter((entry) => entry !== '');
        } catch (error) {
          confetti = [];
        }
      }
      resolved.confetti = confetti.length > 0 ? confetti : FALLBACK_THEME.confetti.slice();
      return resolved;
    }

    function sceneLabels() {
      return {
        lead: translate.format('agent.roleLead'),
        typing: translate.format('status.running'),
        idle: translate.format('status.inactive'),
        provisioning: translate.format('status.provisioning'),
        failed: translate.format('status.failed'),
        noTask: translate.format('agent.noTask'),
        // Optional scene labels: localized whiteboard column headers + empty hint.
        boardPending: translate.format('board.pending'),
        boardInProgress: translate.format('board.in_progress'),
        boardCompleted: translate.format('board.completed'),
        hint: translate.format('scene.hint'),
        emptyTitle: translate.format('empty.title'),
      };
    }

    function sceneCall(method, ...args) {
      if (scene === null || typeof scene[method] !== 'function') return false;
      try {
        scene[method](...args);
        return true;
      } catch (error) {
        return false;
      }
    }

    function ensureScene() {
      if (scene !== null || sceneCreateFailed || destroyed) return;
      const create = O.createOfficeScene;
      toggle(sceneFallback, false);
      if (typeof create !== 'function') {
        toggle(sceneFallback, true);
        return;
      }
      theme = resolveTheme();
      try {
        scene = create({
          canvas,
          theme,
          labels: sceneLabels(),
          reducedMotion,
          onSelectAgent: (agentId) => selectAgent(agentId === undefined ? null : agentId),
          onSelectTask: (taskId) => focusTask(taskId),
        });
      } catch (error) {
        scene = null;
        sceneCreateFailed = true;
        toggle(sceneFallback, true);
        return;
      }
      toggle(sceneFallback, false);
      sceneCall('setSpeed', SPEEDS[speedIndex]);
      sceneCall('setSelectedAgent', selectedId);
      updateControlsState();
    }

    /* ---------------------------------------------------------------- *
     * selection & tabs
     * ---------------------------------------------------------------- */

    function agentById(agentId) {
      if (lastState === null || agentId === null || agentId === undefined) return null;
      return lastState.agents.find((agent) => agent.id === agentId) || null;
    }

    function agentByName(name) {
      if (lastState === null || typeof name !== 'string' || name === '') return null;
      return lastState.agents.find((agent) => agent.name === name) || null;
    }

    /** One-shot ring pulse around a selected chip / roster row. */
    function pulseNode(node) {
      if (node === null) return;
      node.classList.remove('is-ring');
      /* restart the animation even if the class was just removed */
      const restart = node.offsetWidth;
      if (restart === undefined) { /* shim / non-layout environments */ }
      node.classList.add('is-ring');
      const timer = setTimeout(() => {
        ringTimers.delete(timer);
        node.classList.remove('is-ring');
      }, 720);
      ringTimers.add(timer);
    }

    /** Keep the selected agent visible in the strip + roster, pulse once. */
    function syncSelectionScroll(pulse) {
      if (selectedId === null) return;
      const chip = findByAgentId(agentStrip, selectedId);
      if (chip !== null) {
        try {
          chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch (error) {
          /* scrollIntoView is best-effort */
        }
        if (pulse) pulseNode(chip);
      }
      const row = findByAgentId(agentPane, selectedId);
      if (row !== null) {
        try {
          row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch (error) {
          /* best-effort */
        }
        if (pulse) pulseNode(row);
      }
    }

    function selectAgent(agentId, options) {
      const keepTab = isRecord(options) && options.keepTab === true;
      const agent = agentById(agentId);
      const nextId = agent === null ? null : agent.id;
      userSelected = true;
      if (nextId === selectedId) {
        if (nextId !== null && !keepTab) switchTab('agent');
        syncSelectionScroll(nextId !== null);
        return;
      }
      selectedId = nextId;
      sceneCall('setSelectedAgent', selectedId);
      if (selectedId !== null && !keepTab) switchTab('agent');
      renderSelectionPill();
      renderStrip(true);
      renderChat(true);
      renderAgentPane(true);
      syncSelectionScroll(selectedId !== null);
    }

    function collapseExpanded() {
      if (activeTab === 'chat' || activeTab === 'board') expandState[activeTab] = false;
      setExpanded(false);
    }

    function clearSelection() {
      userSelected = true;
      if (selectedId === null) {
        if (expanded) collapseExpanded();
        return;
      }
      selectedId = null;
      sceneCall('setSelectedAgent', null);
      if (expanded) collapseExpanded();
      renderSelectionPill();
      renderStrip(true);
      renderChat(true);
      renderAgentPane(true);
    }

    function switchTab(tabId) {
      if (tabId !== 'chat' && tabId !== 'board' && tabId !== 'agent') return;
      activeTab = tabId;
      let tabIndex = 0;
      for (let index = 0; index < TAB_DEFS.length; index += 1) {
        const def = TAB_DEFS[index];
        const selected = def.id === tabId;
        if (selected) tabIndex = index;
        tabButtons[def.id].setAttribute('aria-selected', selected ? 'true' : 'false');
        tabButtons[def.id].tabIndex = selected ? 0 : -1;
      }
      tablist.style.setProperty('--dsh-office-tab-index', String(tabIndex));
      chatPanel.classList.toggle('is-active', tabId === 'chat');
      boardPanel.classList.toggle('is-active', tabId === 'board');
      agentPanel.classList.toggle('is-active', tabId === 'agent');
      const expandable = tabId === 'chat' || tabId === 'board';
      toggle(panelbar, expandable);
      if (expandable) {
        expandBtn.setAttribute('title', '');
        setLabel(expandBtn, translate.format(tabId === 'chat' ? 'chat.expand' : 'board.expand'));
        expandLabel.textContent = translate.format(tabId === 'chat' ? 'chat.expand' : 'board.expand');
      }
      applyExpandForTab();
      scheduleResize();
      if (tabId === 'chat') updateChatAffordances();
      if (tabId === 'board') updateBoardAffordances();
    }

    /** Apply the remembered expansion state of the active tab. */
    function applyExpandForTab() {
      const expandable = activeTab === 'chat' || activeTab === 'board';
      const desired = expandable ? expandState[activeTab] === true : false;
      if (expanded !== desired) setExpanded(desired);
      else expandBtn.setAttribute('aria-pressed', expanded ? 'true' : 'false');
    }

    function setExpanded(next) {
      if (expanded === next) return;
      expanded = next;
      root.classList.toggle('is-expanded', expanded);
      expandBtn.setAttribute('aria-pressed', expanded ? 'true' : 'false');
      scheduleResize();
    }

    function toggleExpand() {
      if (activeTab !== 'chat' && activeTab !== 'board') return;
      expandState[activeTab] = expanded !== true;
      applyExpandForTab();
      scheduleResize();
    }

    function scheduleResize() {
      const raf = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame.bind(window)
        : null;
      if (raf === null) {
        sceneCall('resize');
        return;
      }
      const id = raf(() => {
        rafIds.delete(id);
        sceneCall('resize');
      });
      rafIds.add(id);
    }

    function focusTask(taskId) {
      if (taskId === null || taskId === undefined || lastState === null) return;
      const id = String(taskId);
      switchTab('board');
      flashTarget = id;
      applyFlash();
      scheduleResize();
    }

    function applyFlash() {
      if (flashTarget === null) return;
      const target = flashTarget;
      const cards = boardGrid.querySelectorAll('.dsh-office-card');
      let found = null;
      for (const card of cards) {
        if (card.getAttribute('data-task-id') === target) {
          found = card;
          break;
        }
      }
      if (found === null) return;
      found.classList.add('is-flash');
      try {
        found.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch (error) {
        /* best-effort */
      }
      const previous = flashTimers.get(target);
      if (previous !== undefined) clearTimeout(previous);
      const timer = setTimeout(() => {
        flashTimers.delete(target);
        found.classList.remove('is-flash');
        if (flashTarget === target) flashTarget = null;
      }, 1400);
      flashTimers.set(target, timer);
    }

    /* ---------------------------------------------------------------- *
     * header rendering
     * ---------------------------------------------------------------- */

    function countStatuses(state) {
      const counts = { running: 0, inactive: 0, provisioning: 0, failed: 0 };
      for (const agent of state.agents) {
        if (counts[agent.status] !== undefined) counts[agent.status] += 1;
        else counts.inactive += 1;
      }
      return counts;
    }

    /** Status chips: one per non-zero state, dot + count + label. */
    function renderStatusChips(counts) {
      clear(statusChips);
      let rendered = 0;
      for (const status of STATUS_ORDER) {
        const count = counts[status];
        if (count <= 0) continue;
        const chip = el('span', `dsh-office-statuschip dsh-office-statuschip--${status}`);
        chip.title = countLabel(translate, status, count);
        const dot = el('span', `dsh-office-dot dsh-office-dot--${status}`);
        dot.setAttribute('aria-hidden', 'true');
        chip.appendChild(dot);
        chip.appendChild(el('span', 'dsh-office-statuschip-count', String(count)));
        const label = statusLabel(translate, status);
        if (label !== '') chip.appendChild(el('span', 'dsh-office-statuschip-label', label));
        statusChips.appendChild(chip);
        rendered += 1;
      }
      toggle(statusChips, rendered > 0);
    }

    function renderHeader(state) {
      toggle(selectedPill, selectedId !== null);
      titleNode.textContent = translate.format('page.title') || titleNode.textContent;
      renderStatusChips(countStatuses(state));
      if (selectedId !== null) {
        const agent = agentById(selectedId);
        if (agent !== null) {
          selectedName.textContent = agent.name;
          selectedDot.className = `dsh-office-dot dsh-office-dot--${agent.status}`;
          const base = translate.raw('controls.selected');
          selectedPill.setAttribute('title', base.missing ? agent.name : `${base.text}: ${agent.name}`);
        }
      }
      updateControlsState();
    }

    function applyScenePause() {
      const empty = lastState !== null && lastState.agents.length === 0;
      const hidden = typeof document.hidden === 'boolean' ? document.hidden : false;
      sceneCall('setPaused', paused || empty || hidden);
    }

    function setTabBadge(tabId, count) {
      const badge = tabBadges[tabId];
      if (badge === undefined) return;
      const value = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
      toggle(badge, value > 0);
      badge.textContent = value > 0 ? unreadText(value) : '';
    }

    function renderTabsMeta(state) {
      let unread = 0;
      for (const agent of state.agents) unread += agent.unread;
      setTabBadge('chat', unread);
      let active = 0;
      for (const task of state.tasks) if (task.status === 'in_progress') active += 1;
      setTabBadge('board', active);
      setTabBadge('agent', 0);
    }

    function updateControlsState() {
      const hasAgents = lastState !== null && lastState.agents.length > 0;
      const hasScene = scene !== null;
      pauseBtn.disabled = !hasAgents || !hasScene;
      speedBtn.disabled = !hasAgents || !hasScene;
      zoomInBtn.disabled = !hasScene;
      zoomOutBtn.disabled = !hasScene;
      fitBtn.disabled = !hasScene;
      clear(pauseBtn);
      pauseBtn.appendChild(iconSvg(paused ? 'play' : 'pause'));
      const pauseLabel = translate.format(paused ? 'controls.play' : 'controls.pause');
      setLabel(pauseBtn, pauseLabel);
      pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      speedValue.textContent = `${SPEEDS[speedIndex]}×`;
      const speedLabel = translate.format('controls.speed');
      setLabel(speedBtn, speedLabel === '' ? '' : `${speedLabel}: ${SPEEDS[speedIndex]}×`, `${SPEEDS[speedIndex]}×`);
      setLabel(zoomInBtn, translate.format('controls.zoomIn'));
      setLabel(zoomOutBtn, translate.format('controls.zoomOut'));
      setLabel(fitBtn, translate.format('controls.fit'));
    }

    /* ---------------------------------------------------------------- *
     * agent strip
     * ---------------------------------------------------------------- */

    function renderStrip(force) {
      const state = lastState;
      if (state === null) return;
      const key = `${selectedId === null ? '' : selectedId}§${state.agents.map((agent) => (
        `${agent.id}:${agent.status}:${agent.unread}`
      )).join('|')}`;
      if (!force && key === lastStripKey) return;
      lastStripKey = key;
      clear(agentStrip);
      if (state.agents.length === 0) return;
      for (const agent of state.agents) {
        const chip = el('button', 'dsh-office-chip');
        chip.type = 'button';
        chip.setAttribute('aria-pressed', agent.id === selectedId ? 'true' : 'false');
        chip.setAttribute('data-agent-id', agent.id);
        chip.appendChild(avatarOf(agent.name, agent.id, 'dsh-office-avatar--sm'));
        chip.appendChild(el('span', 'dsh-office-chip-name', agent.name));
        const dot = el('span', `dsh-office-dot dsh-office-dot--${agent.status}`);
        dot.setAttribute('aria-hidden', 'true');
        chip.appendChild(dot);
        if (agent.unread > 0) {
          const badge = el('span', 'dsh-office-badge', unreadText(agent.unread));
          badge.setAttribute('aria-hidden', 'true');
          chip.appendChild(badge);
        }
        const label = statusLabel(translate, agent.status);
        chip.setAttribute('title', label === '' ? agent.name : `${agent.name} · ${label}`);
        chip.addEventListener('click', () => selectAgent(agent.id));
        agentStrip.appendChild(chip);
      }
    }

    /* ---------------------------------------------------------------- *
     * selection pill
     * ---------------------------------------------------------------- */

    function renderSelectionPill() {
      const agent = agentById(selectedId);
      toggle(selectedPill, agent !== null);
      if (agent === null) return;
      selectedName.textContent = agent.name;
      selectedDot.className = `dsh-office-dot dsh-office-dot--${agent.status}`;
      const base = translate.raw('controls.selected');
      selectedPill.setAttribute('title', base.missing ? agent.name : `${base.text}: ${agent.name}`);
    }

    /* ---------------------------------------------------------------- *
     * chat
     * ---------------------------------------------------------------- */

    function directionFor(message) {
      if (selectedId === null) return 'none';
      const agent = agentById(selectedId);
      if (agent === null) return 'none';
      const fromSelected = message.fromName === agent.name || message.senderName === agent.name;
      const toSelected = message.toName === agent.name;
      if (fromSelected && !toSelected) return 'out';
      if (toSelected && !fromSelected) return 'in';
      return 'none';
    }

    function chatKey(state) {
      return `${state.chat.map((message) => (
        `${message.id}:${message.at}:${message.text.length}`
      )).join('|')}§${selectedId === null ? '' : selectedId}`;
    }

    function updateChatAffordances() {
      const state = lastState;
      const hasMessages = state !== null && state.chat.length > 0;
      if (!hasMessages) {
        toggle(jumpBtn, false);
        chatWrap.classList.remove('is-fade-top', 'is-fade-bottom');
        return;
      }
      const top = chatList.scrollTop;
      const view = chatList.clientHeight;
      const height = chatList.scrollHeight;
      toggle(jumpBtn, !chatStick && hasMessages);
      chatWrap.classList.toggle('is-fade-top', top > 6);
      chatWrap.classList.toggle('is-fade-bottom', top + view < height - 6);
    }

    function updateBoardAffordances() {
      const top = boardGrid.scrollTop;
      boardWrap.classList.toggle('is-fade-top', top > 6);
      boardWrap.classList.toggle('is-fade-bottom',
        top + boardGrid.clientHeight < boardGrid.scrollHeight - 6);
    }

    function renderChat(force) {
      const state = lastState;
      if (state === null) return;
      const key = chatKey(state);
      const isEmpty = state.chat.length === 0;
      if (!force && key === lastChatKey) {
        toggle(chatEmpty, isEmpty);
        toggle(chatList, !isEmpty);
        updateChatAffordances();
        return;
      }
      lastChatKey = key;
      const previousScrollTop = chatList.scrollTop;
      clear(chatList);
      toggle(chatEmpty, isEmpty);
      toggle(chatList, !isEmpty);
      let previousSender = null;
      let previousDirection = null;
      for (let index = 0; index < state.chat.length; index += 1) {
        const message = state.chat[index];
        const direction = directionFor(message);
        const row = el('div', `dsh-office-msg${direction === 'out' ? ' dsh-office-msg--out' : ''}`);
        row.style.setProperty('--dsh-office-hue',
          String(hueOf(message.senderId || message.fromName)));
        const grouped = previousSender !== null
          && previousSender === message.senderName
          && previousDirection === direction;
        if (grouped) row.classList.add('dsh-office-msg--grouped');
        const avatar = avatarOf(message.fromName, message.senderId || message.fromName);
        avatar.classList.add('dsh-office-msg-avatar');
        row.appendChild(avatar);
        const body = el('div', 'dsh-office-msg-body');
        const meta = el('div', 'dsh-office-msg-meta');
        const route = el('div', 'dsh-office-msg-route');
        const routeTemplate = translate.format('chat.fromTo', {
          from: message.fromName,
          to: message.toName,
        });
        route.title = routeTemplate !== '' ? routeTemplate : `${message.fromName} → ${message.toName}`;
        route.appendChild(el('span', 'dsh-office-msg-from', message.fromName));
        const arrow = el('span', 'dsh-office-msg-arrow', '→');
        arrow.setAttribute('aria-hidden', 'true');
        route.appendChild(arrow);
        route.appendChild(el('span', 'dsh-office-msg-to', message.toName));
        meta.appendChild(route);
        if (index === state.chat.length - 1) {
          const nowLabel = translate.format('chat.now');
          if (nowLabel !== '') meta.appendChild(el('span', 'dsh-office-msg-time', nowLabel));
        }
        body.appendChild(meta);
        const text = el('div', 'dsh-office-msg-text');
        text.textContent = message.text;
        if (message.text !== '') text.title = message.text;
        body.appendChild(text);
        row.appendChild(body);
        chatList.appendChild(row);
        previousSender = message.senderName;
        previousDirection = direction;
      }
      if (state.chat.length > 0) {
        const newest = state.chat[state.chat.length - 1];
        const preview = `${newest.fromName} → ${newest.toName}: ${newest.text}`;
        srLive.textContent = preview.length > 180 ? `${preview.slice(0, 179)}…` : preview;
        if (chatStick) chatList.scrollTop = chatList.scrollHeight;
        else chatList.scrollTop = Math.min(previousScrollTop, chatList.scrollHeight);
      } else {
        srLive.textContent = '';
      }
      updateChatAffordances();
    }

    /* ---------------------------------------------------------------- *
     * board
     * ---------------------------------------------------------------- */

    const COLUMNS = [
      { status: 'pending', labelKey: 'board.pending' },
      { status: 'in_progress', labelKey: 'board.in_progress' },
      { status: 'completed', labelKey: 'board.completed' },
    ];

    function boardKey(state) {
      return state.tasks.map((task) => (
        `${task.id}:${task.status}:${task.ready ? 1 : 0}:${task.ownerName || ''}:`
        + `${task.blockedBy.join(',')}:${task.warnings.join(',')}`
      )).join('|');
    }

    function renderBoard(force) {
      const state = lastState;
      if (state === null) return;
      const key = boardKey(state);
      if (!force && key === lastBoardKey) {
        applyFlash();
        updateBoardAffordances();
        return;
      }
      lastBoardKey = key;
      clear(boardGrid);
      const total = state.tasks.length;
      for (const column of COLUMNS) {
        const tasks = state.tasks.filter((task) => task.status === column.status);
        const label = translate.format(column.labelKey);
        const lane = el('section', `dsh-office-lane dsh-office-lane--${column.status}`);
        lane.setAttribute('data-status', column.status);
        lane.setAttribute('aria-label', label);
        const head = el('div', 'dsh-office-lane-head');
        const dot = el('span', `dsh-office-board-dot dsh-office-board-dot--${column.status}`);
        dot.setAttribute('aria-hidden', 'true');
        head.appendChild(dot);
        head.appendChild(el('span', 'dsh-office-board-title', label));
        head.appendChild(el('span', 'dsh-office-board-count', tasks.length));
        lane.appendChild(head);
        const listNode = el('div', 'dsh-office-lane-list');
        if (total > 0) {
          const ordered = column.status === 'pending'
            ? tasks.slice().sort((left, right) => (right.ready === left.ready ? 0 : right.ready ? 1 : -1))
            : tasks;
          for (const task of ordered) listNode.appendChild(boardCard(task));
          const ghostCount = Math.max(0, 2 - tasks.length);
          for (let index = 0; index < ghostCount; index += 1) {
            const ghost = el('div', 'dsh-office-card dsh-office-card--ghost');
            ghost.setAttribute('aria-hidden', 'true');
            listNode.appendChild(ghost);
          }
        }
        lane.appendChild(listNode);
        boardGrid.appendChild(lane);
      }
      if (total === 0) {
        boardGrid.appendChild(el('div', 'dsh-office-board-all-empty', translate.format('board.empty')));
      }
      applyFlash();
      updateBoardAffordances();
    }

    /** One status/dependency chip on a sticky note. */
    function boardChip(kind, text, title) {
      const chip = el('span', `dsh-office-tag dsh-office-tag--${kind}`, text);
      if (typeof title === 'string' && title !== '') chip.title = title;
      return chip;
    }

    function boardCard(task) {
      const classes = ['dsh-office-card', `dsh-office-card--${task.status}`];
      if (task.status === 'pending' && task.ready) classes.push('dsh-office-card--ready');
      if (task.status === 'in_progress') classes.push('dsh-office-card--active');
      if (task.status === 'completed') classes.push('dsh-office-card--done');
      const card = el('button', classes.join(' '));
      card.type = 'button';
      card.setAttribute('data-task-id', task.id);
      const ownerName = typeof task.ownerName === 'string' && task.ownerName.trim() !== ''
        ? task.ownerName
        : '';
      if (ownerName !== '') {
        card.style.setProperty('--dsh-office-hue', String(hueOf(ownerName)));
      } else {
        card.classList.add('dsh-office-card--unowned');
      }
      const ownerLabel = translate.format('board.owner');
      const tooltipParts = [task.subject];
      if (typeof task.description === 'string' && task.description !== '') tooltipParts.push(task.description);
      if (ownerName !== '') tooltipParts.push(ownerLabel === '' ? ownerName : `${ownerLabel}: ${ownerName}`);
      card.title = tooltipParts.join(' — ');

      card.appendChild(el('span', 'dsh-office-card-subject', task.subject));
      /* full-width lane card: owner on the left, status/dependency chips on the right */
      const bottom = el('div', 'dsh-office-card-bottom');
      if (ownerName !== '') {
        const owner = el('span', 'dsh-office-card-owner');
        owner.appendChild(avatarOf(ownerName, ownerName, 'dsh-office-avatar--xs'));
        owner.appendChild(el('span', 'dsh-office-card-owner-name', ownerName));
        owner.title = ownerLabel === '' ? ownerName : `${ownerLabel}: ${ownerName}`;
        bottom.appendChild(owner);
      } else {
        const unowned = translate.format('board.unowned');
        if (unowned !== '') {
          bottom.appendChild(el('span', 'dsh-office-card-owner dsh-office-card-owner--none', unowned));
        }
      }
      const chips = el('div', 'dsh-office-card-chips');
      if (task.status === 'in_progress') {
        chips.appendChild(boardChip('status', translate.format('board.in_progress')));
      } else if (task.status === 'completed') {
        chips.appendChild(boardChip('done', translate.format('board.completed')));
      } else if (task.ready) {
        chips.appendChild(boardChip('ready', translate.format('board.ready')));
      }
      if (task.blockedBy.length > 0) {
        const blockedLabel = translate.format('board.blocked');
        const blockedText = blockedLabel !== ''
          ? `${blockedLabel} ${task.blockedBy.length}`
          : String(task.blockedBy.length);
        chips.appendChild(boardChip('blocked', blockedText, task.blockedBy.join(', ')));
      }
      if (task.warnings.length > 0) {
        const overlapLabel = translate.format('board.overlap');
        const overlapText = overlapLabel !== '' ? overlapLabel : String(task.warnings.length);
        chips.appendChild(boardChip('overlap', overlapText, task.warnings.join(', ')));
      }
      if (chips.childNodes.length > 0) bottom.appendChild(chips);
      card.appendChild(bottom);

      card.addEventListener('click', () => {
        const ownerAgent = agentByName(ownerName);
        if (ownerAgent !== null) selectAgent(ownerAgent.id, { keepTab: true });
        focusTask(task.id);
      });
      return card;
    }

    /* ---------------------------------------------------------------- *
     * agent tab
     * ---------------------------------------------------------------- */

    function agentTabKey(state) {
      const agent = agentById(selectedId);
      const self = agent === null
        ? 'none'
        : `${agent.id}:${agent.status}:${agent.name}:${agent.role}:${agent.completed}:`
          + `${agent.task === null ? '' : `${agent.task.id}:${agent.task.subject}:${agent.task.status}`}:`
          + `${agent.model === undefined ? '' : agent.model}:${agent.error === undefined ? '' : agent.error}`;
      const roster = state.agents.map((entry) => (
        `${entry.id}:${entry.status}:${entry.name}:${entry.completed}:${entry.unread}`
      )).join('|');
      return `${self}§${roster}`;
    }

    function renderAgentPane(force) {
      const state = lastState;
      if (state === null) return;
      const key = agentTabKey(state);
      if (!force && key === lastAgentKey) return;
      lastAgentKey = key;
      clear(agentPane);
      const agent = agentById(selectedId);
      if (agent !== null) {
        agentPane.appendChild(agentCard(agent));
      }
      agentPane.appendChild(agentRoster(state.agents));
    }

    function agentCard(agent) {
      const card = el('div', 'dsh-office-agent-card is-selected');
      const head = el('div', 'dsh-office-agent-head');
      head.appendChild(avatarOf(agent.name, agent.id, 'dsh-office-avatar--lg'));
      const idBlock = el('div', 'dsh-office-agent-id');
      idBlock.appendChild(el('div', 'dsh-office-agent-name', agent.name));
      const roleRow = el('div', 'dsh-office-agent-role');
      const dot = el('span', `dsh-office-dot dsh-office-dot--${agent.status}`);
      dot.setAttribute('aria-hidden', 'true');
      roleRow.appendChild(dot);
      const roleLabel = translate.format(agent.role === 'lead' ? 'agent.roleLead' : 'agent.roleTeammate');
      if (roleLabel !== '') roleRow.appendChild(el('span', '', roleLabel));
      const statusNode = el('span', `dsh-office-status dsh-office-status--${agent.status}`,
        statusLabel(translate, agent.status));
      roleRow.appendChild(statusNode);
      idBlock.appendChild(roleRow);
      head.appendChild(idBlock);
      const closeBtn = el('button', 'dsh-office-btn dsh-office-btn--icon dsh-office-agent-close');
      closeBtn.type = 'button';
      closeBtn.appendChild(iconSvg('close'));
      setLabel(closeBtn, translate.format('agent.close'));
      closeBtn.addEventListener('click', () => clearSelection());
      head.appendChild(closeBtn);
      card.appendChild(head);

      if (typeof agent.error === 'string' && agent.error !== '') {
        card.appendChild(el('div', 'dsh-office-agent-error', agent.error));
      }

      const rows = el('div', 'dsh-office-agent-rows');
      const taskLabel = translate.format('agent.currentTask');
      const taskRow = el('div', 'dsh-office-agent-row');
      if (taskLabel !== '') taskRow.appendChild(el('span', 'dsh-office-label', taskLabel));
      const taskValue = el('span', 'dsh-office-value dsh-office-value--task');
      if (agent.task === null) {
        taskValue.classList.add('dsh-office-value--muted');
        taskValue.textContent = translate.format('agent.noTask');
      } else {
        taskValue.textContent = agent.task.subject;
        taskValue.title = agent.task.subject;
      }
      taskRow.appendChild(taskValue);
      rows.appendChild(taskRow);

      if (typeof agent.model === 'string' && agent.model !== '') {
        const modelRow = el('div', 'dsh-office-agent-row');
        const modelLabel = translate.format('agent.model');
        if (modelLabel !== '') modelRow.appendChild(el('span', 'dsh-office-label', modelLabel));
        modelRow.appendChild(el('span', 'dsh-office-value', agent.model));
        rows.appendChild(modelRow);
      }

      const doneRow = el('div', 'dsh-office-agent-row');
      const doneLabel = translate.format('agent.tasksDone');
      const doneValue = el('span', 'dsh-office-value', String(agent.completed));
      if (doneLabel !== '') {
        const line = el('div', 'dsh-office-value-row');
        line.appendChild(el('span', 'dsh-office-label', doneLabel));
        line.appendChild(doneValue);
        doneRow.appendChild(line);
      } else {
        doneRow.appendChild(doneValue);
      }
      rows.appendChild(doneRow);
      card.appendChild(rows);

      const actions = el('div', 'dsh-office-agent-actions');
      const openBtn = el('button', 'dsh-office-btn dsh-office-btn--primary', translate.format('agent.open'));
      openBtn.type = 'button';
      openBtn.disabled = onOpenAgentSession === null;
      if (onOpenAgentSession !== null) {
        openBtn.addEventListener('click', () => {
          try {
            onOpenAgentSession(agent.id);
          } catch (error) {
            /* host callback failures must never break the panel */
          }
        });
      }
      actions.appendChild(openBtn);
      card.appendChild(actions);
      return card;
    }

    function agentRoster(agents) {
      const wrap = el('div', 'dsh-office-agent-list');
      const title = translate.format('agent.title');
      if (title !== '') wrap.appendChild(el('div', 'dsh-office-agent-list-title', title));
      for (const agent of agents) {
        const row = el('button', 'dsh-office-agent-rowbtn');
        row.type = 'button';
        row.setAttribute('aria-pressed', agent.id === selectedId ? 'true' : 'false');
        row.setAttribute('data-agent-id', agent.id);
        row.appendChild(avatarOf(agent.name, agent.id, 'dsh-office-avatar--sm'));
        const main = el('div', 'dsh-office-agent-rowbtn-main');
        main.appendChild(el('span', 'dsh-office-agent-rowbtn-name', agent.name));
        const sub = el('span', 'dsh-office-agent-rowbtn-sub');
        const subParts = [];
        const roleLabel = translate.format(agent.role === 'lead' ? 'agent.roleLead' : 'agent.roleTeammate');
        if (roleLabel !== '') subParts.push(roleLabel);
        const stateLabel = statusLabel(translate, agent.status);
        if (stateLabel !== '') subParts.push(stateLabel);
        sub.textContent = subParts.join(' · ');
        main.appendChild(sub);
        row.appendChild(main);
        const dot = el('span', `dsh-office-dot dsh-office-dot--${agent.status}`);
        dot.setAttribute('aria-hidden', 'true');
        row.appendChild(dot);
        if (agent.unread > 0) {
          const badge = el('span', 'dsh-office-badge', unreadText(agent.unread));
          badge.setAttribute('aria-hidden', 'true');
          row.appendChild(badge);
        }
        row.addEventListener('click', () => selectAgent(agent.id));
        wrap.appendChild(row);
      }
      return wrap;
    }

    /* ---------------------------------------------------------------- *
     * overall render
     * ---------------------------------------------------------------- */

    function normalizeState(value) {
      if (!isRecord(value)) {
        return { agents: [], tasks: [], chat: [], revision: 0, now: Date.now() };
      }
      return {
        agents: list(value.agents).filter(isRecord),
        tasks: list(value.tasks).filter(isRecord),
        chat: list(value.chat).filter(isRecord),
        revision: Number.isFinite(value.revision) ? value.revision : 0,
        now: Number.isFinite(value.now) ? value.now : Date.now(),
        selectedAgentId: typeof value.selectedAgentId === 'string' ? value.selectedAgentId : undefined,
        failure: typeof value.failure === 'string' ? value.failure : undefined,
      };
    }

    function renderAll() {
      const state = lastState;
      if (state === null) return;
      const hasAgents = state.agents.length > 0;
      toggle(emptyState, !hasAgents);
      toggle(bodyNode, hasAgents);
      toggle(sceneHint, hasAgents && scene !== null && !sceneCreateFailed);
      if (hasAgents) {
        renderHeader(state);
        renderTabsMeta(state);
        renderStrip(false);
        renderSelectionPill();
        renderChat(false);
        renderBoard(false);
        renderAgentPane(false);
        updateControlsState();
      } else {
        toggle(selectedPill, false);
        clear(statusChips);
        toggle(statusChips, false);
        setTabBadge('chat', 0);
        setTabBadge('board', 0);
        setTabBadge('agent', 0);
        renderEmptyState(state);
        updateControlsState();
        lastStripKey = '';
        lastChatKey = '';
        lastBoardKey = '';
        lastAgentKey = '';
      }
    }

    function renderEmptyState(state) {
      titleNode.textContent = translate.format('page.title') || titleNode.textContent;
      emptyTitle.textContent = translate.format('empty.title');
      emptyBody.textContent = translate.format('empty.body');
      emptyHint.textContent = translate.format('empty.hint');
      const failure = typeof state.failure === 'string' ? state.failure.trim() : '';
      emptyDetail.textContent = failure;
      toggle(emptyDetail, failure !== '');
    }

    /* ---------------------------------------------------------------- *
     * events
     * ---------------------------------------------------------------- */

    function listen(target, type, handler, options) {
      if (!target || typeof target.addEventListener !== 'function') return;
      target.addEventListener(type, handler, options);
      disposers.push(() => target.removeEventListener(type, handler, options));
    }

    listen(pauseBtn, 'click', () => {
      paused = !paused;
      applyScenePause();
      updateControlsState();
    });
    listen(speedBtn, 'click', () => {
      speedIndex = (speedIndex + 1) % SPEEDS.length;
      sceneCall('setSpeed', SPEEDS[speedIndex]);
      updateControlsState();
    });
    listen(zoomInBtn, 'click', () => sceneCall('zoomIn'));
    listen(zoomOutBtn, 'click', () => sceneCall('zoomOut'));
    listen(fitBtn, 'click', () => sceneCall('fit'));
    listen(expandBtn, 'click', () => toggleExpand());
    listen(selectedClear, 'click', () => clearSelection());
    listen(chatList, 'scroll', () => {
      chatStick = chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight <= 24;
      updateChatAffordances();
    }, { passive: true });
    listen(boardGrid, 'scroll', () => updateBoardAffordances(), { passive: true });
    listen(jumpBtn, 'click', () => {
      chatStick = true;
      chatList.scrollTop = chatList.scrollHeight;
      updateChatAffordances();
    });
    listen(root, 'pointerdown', (event) => {
      if (closestInteractive(event.target) !== null) return;
      try {
        root.focus({ preventScroll: true });
      } catch (error) {
        /* focus is best-effort */
      }
    });

    for (const def of TAB_DEFS) {
      listen(tabButtons[def.id], 'click', () => switchTab(def.id));
    }
    listen(tablist, 'keydown', (event) => {
      const order = TAB_DEFS.map((def) => def.id);
      const current = order.indexOf(activeTab);
      let next = null;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        next = order[(current + delta + order.length) % order.length];
      } else if (event.key === 'Home') {
        next = order[0];
      } else if (event.key === 'End') {
        next = order[order.length - 1];
      }
      if (next === null) return;
      switchTab(next);
      tabButtons[next].focus();
      event.preventDefault();
    });

    listen(document, 'keydown', (event) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      const active = document.activeElement;
      const inside = active === null || active === document.body || root.contains(active);
      if (!inside) return;
      if (event.key === '1' || event.key === '2' || event.key === '3') {
        switchTab(TAB_DEFS[Number(event.key) - 1].id);
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape') {
        if (selectedId === null && !expanded) return;
        clearSelection();
      }
    });

    listen(document, 'visibilitychange', () => applyScenePause());

    /* theme observer: DSH flips `data-ds-dark-theme` on <body> */
    function applyTheme() {
      if (destroyed) return;
      const next = detectDark() ? 'dark' : 'light';
      if (root.getAttribute('data-theme') !== next) root.setAttribute('data-theme', next);
      theme = resolveTheme();
      sceneCall('setTheme', theme);
    }

    if (typeof MutationObserver === 'function') {
      try {
        themeObserver = new MutationObserver(() => applyTheme());
        const observerOptions = {
          attributes: true,
          attributeFilter: ['data-ds-dark-theme', 'data-theme', 'class'],
        };
        if (document.body) themeObserver.observe(document.body, observerOptions);
        if (document.documentElement) themeObserver.observe(document.documentElement, observerOptions);
      } catch (error) {
        themeObserver = null;
      }
    }
    theme = resolveTheme();

    /* ---------------------------------------------------------------- *
     * public API
     * ---------------------------------------------------------------- */

    function update(nextState) {
      if (destroyed) return;
      const state = normalizeState(nextState);
      lastState = state;
      const selectionBefore = selectedId;
      ensureScene();
      if (!userSelected && typeof state.selectedAgentId === 'string') {
        if (state.agents.some((agent) => agent.id === state.selectedAgentId)) {
          selectedId = state.selectedAgentId;
          sceneCall('setSelectedAgent', selectedId);
        }
      }
      if (selectedId !== null && !state.agents.some((agent) => agent.id === selectedId)) {
        selectedId = null;
        sceneCall('setSelectedAgent', null);
      }
      renderAll();
      if (firstUpdate) {
        firstUpdate = false;
        if (state.agents.length > 0 && state.chat.length === 0 && state.tasks.length > 0) {
          switchTab('board');
        }
      }
      if (selectedId !== selectionBefore) {
        renderSelectionPill();
        syncSelectionScroll(selectedId !== null);
      }
      if (scene !== null) {
        sceneCall('setState', state);
        sceneCall('setSelectedAgent', selectedId);
        applyScenePause();
      }
    }

    function setTheme(next) {
      if (destroyed) return;
      if (typeof next === 'string') {
        const normalized = next.toLowerCase();
        if (normalized === 'dark' || normalized === 'light') {
          root.setAttribute('data-theme', normalized);
        }
        theme = resolveTheme();
      } else if (isRecord(next)) {
        theme = mergeTheme(resolveTheme(), next);
      } else {
        theme = resolveTheme();
      }
      sceneCall('setTheme', theme);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      if (themeObserver !== null) {
        try {
          themeObserver.disconnect();
        } catch (error) {
          /* ignore */
        }
        themeObserver = null;
      }
      for (const dispose of disposers) {
        try {
          dispose();
        } catch (error) {
          /* ignore */
        }
      }
      disposers.length = 0;
      for (const timer of flashTimers.values()) clearTimeout(timer);
      flashTimers.clear();
      for (const timer of ringTimers) clearTimeout(timer);
      ringTimers.clear();
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        for (const rafId of rafIds) {
          try {
            window.cancelAnimationFrame(rafId);
          } catch (error) {
            /* ignore */
          }
        }
      }
      rafIds.clear();
      if (scene !== null) {
        try {
          if (typeof scene.destroy === 'function') scene.destroy();
        } catch (error) {
          /* ignore */
        }
        scene = null;
      }
      try {
        if (root.parentNode !== null) root.parentNode.removeChild(root);
      } catch (error) {
        /* ignore */
      }
      if (injectedStyle !== null) {
        try {
          injectedStyle.remove();
        } catch (error) {
          /* ignore */
        }
        injectedStyle = null;
      }
      lastState = null;
    }

    /* first paint: empty state until the host calls update() */
    toggle(bodyNode, false);
    switchTab('chat');
    applyTheme();
    updateControlsState();

    return { update, setTheme, destroy };
  }

  O.createOfficeApp = createOfficeApp;
})();
