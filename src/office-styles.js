/* ---- src/office-styles.js — one scoped stylesheet for the office panel ---- */
/*
 * Every selector is rooted at `.dsh-office-root` (or its host
 * `.dsh-office-mount`), so the plugin cannot leak styles into the DSH shell.
 *
 * Batch 1 (P0 UI) palette rules:
 *  - panel chrome uses DSH variables with WCAG-safe fallbacks (light + dark);
 *  - status colours (dots, chips, tags) are taken from the *scene* palette
 *    (`--dsh-office-scene-*`) so the sidebar cannot argue with the room;
 *  - text-on-tint uses dedicated `*-ink` tokens (audited ≥4.5:1);
 *  - the scene palette values themselves are unchanged — `theme` is frozen.
 */
(function () {
  'use strict';

  const O = (globalThis.__DSH_OFFICE__ = globalThis.__DSH_OFFICE__ || {});

  O.officeCss = `
/* ---------- host mount (created by client-entry.js) ---------- */
.dsh-office-mount {
  height: 100%;
  min-height: 0;
  display: flex;
}

/* ---------- theme tokens ---------- */
.dsh-office-root {
  /* chrome — fallbacks are contrast-audited (see report) */
  --dso-bg: var(--dsw-alias-bg-base, #f6f7f9);
  --dso-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --dso-surface-2: var(--dsw-alias-bg-layer-2, #f1f3f7);
  --dso-surface-3: var(--dsw-alias-bg-layer-3, #e8ebf1);
  --dso-border: var(--dsw-alias-border-l1, #dfe3ea);
  --dso-border-strong: var(--dsw-alias-border-l2, #cdd3dd);
  --dso-text: var(--dsw-alias-label-primary, #0e1117);
  --dso-text-2: var(--dsw-alias-label-secondary, #3d4553);
  --dso-text-3: var(--dsw-alias-label-tertiary, #545d6c);
  /* quaternary is decorative only (never text) — kept for borders/ornaments */
  --dso-text-4: var(--dsw-alias-label-quaternary, #636c7b);
  --dso-idle: var(--dsw-alias-state-idle-primary, #707a8c);
  --dso-warn-dot: color-mix(in srgb, var(--dso-warn) 72%, #000);
  --dso-hover: var(--dsw-alias-interactive-bg-hover, rgba(16, 19, 26, 0.055));
  --dso-scroll-thumb: var(--dsh-scrollbar-thumb, #c7ccd7);
  --dso-scroll-thumb-hover: var(--dsh-scrollbar-thumb-hover, #b3bac8);

  /* state colours come from the scene palette, DSH is the fallback */
  --dso-accent: var(--dsh-office-scene-accent, var(--dsw-alias-state-business-primary, #4d6bfe));
  --dso-ok: var(--dsh-office-scene-ok, var(--dsw-alias-state-success-primary, #1f9d68));
  --dso-warn: var(--dsh-office-scene-warn, var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-warning-primary, #dda008)));
  --dso-err: var(--dsh-office-scene-err, var(--dsw-alias-state-error-primary, #e0484d));
  --dso-selection: var(--dsh-office-scene-selection, var(--dsw-alias-state-business-primary, #4d6bfe));
  --dso-focus: var(--dso-selection);

  /* text-on-tint inks (audited over 13–16% tints of the state colours) */
  --dso-accent-ink: #2f47ae;
  --dso-ok-ink: #146b47;
  --dso-warn-ink: #7a5200;
  --dso-err-ink: #a82429;
  --dso-primary: #3550c4;
  --dso-primary-hover: color-mix(in srgb, var(--dso-primary) 84%, #000);
  --dso-shadow: 0 18px 40px -28px rgba(12, 16, 27, 0.45);

  /* scene palette (resolved by office-app.js via getComputedStyle) */
  --dsh-office-scene-bg: #eef1f6;
  --dsh-office-scene-floor: #e5e9f0;
  --dsh-office-scene-floor-alt: #dde2eb;
  --dsh-office-scene-wall: #f5f7fb;
  --dsh-office-scene-wall-trim: #d6dbe5;
  --dsh-office-scene-desk: #c9a87c;
  --dsh-office-scene-desk-edge: #a8875f;
  --dsh-office-scene-chair: #6b7486;
  --dsh-office-scene-skin: #f0c8a2;
  --dsh-office-scene-hair: #3b3347;
  --dsh-office-scene-shirt: #5b7cfa;
  --dsh-office-scene-shirt-alt: #e26b8c;
  --dsh-office-scene-pants: #3f4657;
  --dsh-office-scene-screen: #243147;
  --dsh-office-scene-screen-glow: #7fd1ff;
  --dsh-office-scene-text: #10131a;
  --dsh-office-scene-text-dim: #6a7385;
  --dsh-office-scene-accent: #4d6bfe;
  --dsh-office-scene-ok: #1f9d68;
  --dsh-office-scene-warn: #dda008;
  --dsh-office-scene-err: #e0484d;
  --dsh-office-scene-bubble-bg: #ffffff;
  --dsh-office-scene-bubble-text: #10131a;
  --dsh-office-scene-bubble-border: #d3d8e2;
  --dsh-office-scene-shadow: rgba(20, 25, 40, 0.18);
  --dsh-office-scene-plant: #3f9d6b;
  --dsh-office-scene-coffee: #8a5a3b;
  --dsh-office-scene-board: #2f3b52;
  --dsh-office-scene-board-card: #f4e9c9;
  --dsh-office-scene-selection: #4d6bfe;
  --dsh-office-scene-confetti: #f4c542, #ef6f6c, #4fb3ff, #5ad1a0, #c084fc, #ff9f5a;

  /* layout */
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  background: var(--dso-bg);
  color: var(--dso-text);
  color-scheme: light;
  font-family: var(--dsh-font-family-text, var(--dsh-font-family-text-default, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif));
  font-size: var(--dsh-content-font-size, 13px);
  line-height: 1.45;
  text-align: left;
  letter-spacing: normal;
  -webkit-font-smoothing: antialiased;
}

.dsh-office-root[data-theme="dark"] {
  --dso-bg: var(--dsw-alias-bg-base, #15171c);
  --dso-surface: var(--dsw-alias-bg-layer-1, #1c1f26);
  --dso-surface-2: var(--dsw-alias-bg-layer-2, #232730);
  --dso-surface-3: var(--dsw-alias-bg-layer-3, #2b303a);
  --dso-border: var(--dsw-alias-border-l1, #2e333d);
  --dso-border-strong: var(--dsw-alias-border-l2, #3c424e);
  --dso-text: var(--dsw-alias-label-primary, #f3f5f9);
  --dso-text-2: var(--dsw-alias-label-secondary, #c3cad6);
  --dso-text-3: var(--dsw-alias-label-tertiary, #a7b0c0);
  --dso-text-4: var(--dsw-alias-label-quaternary, #8b94a4);
  --dso-idle: var(--dsw-alias-state-idle-primary, #8b94a4);
  --dso-warn-dot: var(--dso-warn);
  --dso-hover: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.07));
  --dso-scroll-thumb: var(--dsh-scrollbar-thumb, #3b414d);
  --dso-scroll-thumb-hover: var(--dsh-scrollbar-thumb-hover, #4a5160);
  --dso-accent-ink: #b9c6ff;
  --dso-ok-ink: #8ce7b8;
  --dso-warn-ink: #f6cf6e;
  --dso-err-ink: #ffb0b2;
  --dso-primary: #4a5fca;
  --dso-primary-hover: color-mix(in srgb, var(--dso-primary) 82%, #000);
  --dso-shadow: 0 18px 40px -26px rgba(0, 0, 0, 0.8);

  --dsh-office-scene-bg: #171a21;
  --dsh-office-scene-floor: #1d212a;
  --dsh-office-scene-floor-alt: #232832;
  --dsh-office-scene-wall: #232833;
  --dsh-office-scene-wall-trim: #333a47;
  --dsh-office-scene-desk: #8d6f4c;
  --dsh-office-scene-desk-edge: #6c5238;
  --dsh-office-scene-chair: #454d5e;
  --dsh-office-scene-skin: #d8a97f;
  --dsh-office-scene-hair: #231f2c;
  --dsh-office-scene-shirt: #5b7cfa;
  --dsh-office-scene-shirt-alt: #d4637f;
  --dsh-office-scene-pants: #2b3040;
  --dsh-office-scene-screen: #0e1622;
  --dsh-office-scene-screen-glow: #63c8ff;
  --dsh-office-scene-text: #eef1f7;
  --dsh-office-scene-text-dim: #8b94a6;
  --dsh-office-scene-accent: #7b93ff;
  --dsh-office-scene-ok: #4cc38a;
  --dsh-office-scene-warn: #e8b33a;
  --dsh-office-scene-err: #ff6b70;
  --dsh-office-scene-bubble-bg: #242833;
  --dsh-office-scene-bubble-text: #eef1f7;
  --dsh-office-scene-bubble-border: #3a4150;
  --dsh-office-scene-shadow: rgba(0, 0, 0, 0.4);
  --dsh-office-scene-plant: #4aa77a;
  --dsh-office-scene-coffee: #a2714d;
  --dsh-office-scene-board: #1b2230;
  --dsh-office-scene-board-card: #e8d8b0;
  --dsh-office-scene-selection: #93a7ff;
  --dsh-office-scene-confetti: #f4c542, #ff7b7f, #63c8ff, #4cc38a, #c79bff, #ffab6b;

  color-scheme: dark;
}

/* hidden must beat the layout display rules */
.dsh-office-root [hidden] {
  display: none !important;
}

/* reset inside the panel only */
.dsh-office-root *,
.dsh-office-root *::before,
.dsh-office-root *::after {
  box-sizing: border-box;
}
.dsh-office-root h1,
.dsh-office-root h2,
.dsh-office-root h3,
.dsh-office-root p,
.dsh-office-root ul,
.dsh-office-root ol,
.dsh-office-root li {
  margin: 0;
  padding: 0;
  font: inherit;
  color: inherit;
}
.dsh-office-root button {
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  margin: 0;
  padding: 0;
  appearance: none;
  -webkit-appearance: none;
  cursor: pointer;
}
.dsh-office-root canvas {
  display: block;
}

/* ---------- accessibility helpers ---------- */
.dsh-office-root :focus-visible {
  outline: 2px solid var(--dso-focus);
  outline-offset: 1px;
  border-radius: 6px;
}
.dsh-office-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
.dsh-office-svg {
  display: block;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  pointer-events: none;
}

/* ---------- scrollbars ---------- */
.dsh-office-root ::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
.dsh-office-root ::-webkit-scrollbar-thumb {
  background: var(--dso-scroll-thumb);
  border-radius: 8px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
.dsh-office-root ::-webkit-scrollbar-thumb:hover {
  background: var(--dso-scroll-thumb-hover);
  background-clip: padding-box;
}
.dsh-office-root ::-webkit-scrollbar-track {
  background: transparent;
}

/* ---------- header (44px) ---------- */
.dsh-office-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--dso-border);
  background: var(--dso-surface);
  position: relative;
  z-index: 3;
}
.dsh-office-titleblock {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  overflow: hidden;
}
.dsh-office-title {
  flex: 0 0 auto;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--dso-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-office-statuschips {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  flex-wrap: nowrap;
}
.dsh-office-statuschip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: 0 0 auto;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--dso-border);
  border-radius: 999px;
  background: var(--dso-surface-2);
  color: var(--dso-text-2);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}
.dsh-office-statuschip-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--dso-text);
}
.dsh-office-statuschip-label {
  color: var(--dso-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-office-statuschip--running { border-color: color-mix(in srgb, var(--dso-ok) 32%, var(--dso-border)); }
.dsh-office-statuschip--provisioning { border-color: color-mix(in srgb, var(--dso-warn) 34%, var(--dso-border)); }
.dsh-office-statuschip--failed { border-color: color-mix(in srgb, var(--dso-err) 34%, var(--dso-border)); }

.dsh-office-selected {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  max-width: 230px;
  height: 28px;
  padding: 0 2px 0 9px;
  border: 1px solid color-mix(in srgb, var(--dso-selection) 38%, var(--dso-border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--dso-selection) 10%, transparent);
  color: var(--dso-text-2);
  font-size: 11px;
  line-height: 1.2;
}
.dsh-office-selected-name {
  font-weight: 600;
  color: var(--dso-text);
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-selected-clear {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dso-text-2);
  flex: 0 0 auto;
}
.dsh-office-selected-clear:hover {
  background: var(--dso-hover);
  color: var(--dso-text);
}
.dsh-office-controls {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
}
.dsh-office-controls-sep {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: var(--dso-border);
}

/* ---------- buttons (28–30px hit areas) ---------- */
.dsh-office-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  min-width: 30px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dso-text-2);
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background-color 120ms ease, color 120ms ease, border-color 120ms ease;
}
.dsh-office-btn:hover {
  background: var(--dso-hover);
  color: var(--dso-text);
}
.dsh-office-btn:active {
  transform: translateY(1px);
}
.dsh-office-btn[aria-pressed="true"] {
  color: var(--dso-accent-ink);
  background: color-mix(in srgb, var(--dso-accent) 13%, transparent);
  border-color: color-mix(in srgb, var(--dso-accent) 28%, transparent);
}
.dsh-office-btn--outline {
  border-color: var(--dso-border);
  background: var(--dso-surface);
}
.dsh-office-btn--outline:hover {
  border-color: var(--dso-border-strong);
}
.dsh-office-btn--primary {
  height: 30px;
  padding: 0 12px;
  background: var(--dso-primary);
  border-color: transparent;
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 600;
}
.dsh-office-btn--primary:hover {
  background: var(--dso-primary-hover);
  color: #ffffff;
}
.dsh-office-btn:disabled,
.dsh-office-btn[aria-disabled="true"] {
  opacity: 0.42;
  cursor: default;
  transform: none;
}
.dsh-office-btn--icon {
  width: 30px;
  padding: 0;
}
.dsh-office-control {
  width: 30px;
  min-width: 30px;
  padding: 0;
}
.dsh-office-control-glyph {
  display: inline-flex;
  color: var(--dso-text-2);
}
.dsh-office-speed {
  width: auto;
  min-width: 58px;
  padding: 0 8px;
  gap: 4px;
}
.dsh-office-speed-value {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--dso-text-2);
}

/* ---------- body layout ---------- */
.dsh-office-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
.dsh-office-scene-area {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 320px;
  display: flex;
  flex-direction: column;
  background: var(--dso-surface-2);
  overflow: hidden;
}
.dsh-office-canvas-host {
  position: relative;
  flex: 1 1 auto;
  min-height: 320px;
  overflow: hidden;
}
.dsh-office-canvas-host > canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  outline: none;
}
.dsh-office-scene-hint {
  position: absolute;
  left: 12px;
  bottom: 10px;
  z-index: 3;
  max-width: calc(100% - 24px);
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid var(--dso-border);
  background: color-mix(in srgb, var(--dso-surface) 86%, transparent);
  color: var(--dso-text-2);
  font-size: 10.5px;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  backdrop-filter: blur(6px);
  opacity: 0.95;
}
.dsh-office-scene-fallback {
  position: absolute;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  background:
    repeating-linear-gradient(90deg, transparent 0 47px, color-mix(in srgb, var(--dso-border) 55%, transparent) 47px 48px),
    repeating-linear-gradient(0deg, transparent 0 47px, color-mix(in srgb, var(--dso-border) 55%, transparent) 47px 48px),
    var(--dso-surface-2);
}
.dsh-office-scene-fallback::before,
.dsh-office-scene-fallback::after {
  content: "";
  position: absolute;
  border-radius: 2px;
  background: color-mix(in srgb, var(--dso-accent) 26%, var(--dso-surface-3));
}
.dsh-office-scene-fallback::before {
  left: 12%;
  top: 30%;
  width: 44px;
  height: 34px;
  box-shadow: 78px 26px 0 0 color-mix(in srgb, var(--dso-ok) 22%, var(--dso-surface-3)),
    170px -8px 0 0 color-mix(in srgb, var(--dso-warn) 22%, var(--dso-surface-3));
  animation: dsh-office-float 5.4s ease-in-out infinite;
}
.dsh-office-scene-fallback::after {
  right: 16%;
  bottom: 24%;
  width: 60px;
  height: 12px;
  box-shadow: -52px -30px 0 0 color-mix(in srgb, var(--dso-accent) 20%, var(--dso-surface-3));
  animation: dsh-office-float 6.8s ease-in-out infinite reverse;
}

/* ---------- agent strip under the scene ---------- */
.dsh-office-agentstrip {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-top: 1px solid var(--dso-border);
  background: var(--dso-surface);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
}
.dsh-office-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  max-width: 200px;
  height: 28px;
  padding: 0 9px 0 4px;
  border: 1px solid var(--dso-border);
  border-radius: 999px;
  background: var(--dso-surface-2);
  color: var(--dso-text-2);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}
.dsh-office-chip:hover {
  background: var(--dso-surface-3);
  color: var(--dso-text);
}
.dsh-office-chip[aria-pressed="true"] {
  border-color: color-mix(in srgb, var(--dso-selection) 52%, var(--dso-border));
  background: color-mix(in srgb, var(--dso-selection) 12%, var(--dso-surface));
  color: var(--dso-text);
  box-shadow: inset 2px 0 0 var(--dso-selection);
}
.dsh-office-chip-name {
  max-width: 104px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: 500;
}

/* ---------- avatars & status dots ---------- */
.dsh-office-avatar {
  --dsh-office-hue: 218;
  flex: 0 0 auto;
  display: inline-grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: hsl(var(--dsh-office-hue) 40% 30%);
  color: #ffffff;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
}
.dsh-office-root[data-theme="dark"] .dsh-office-avatar {
  background: hsl(var(--dsh-office-hue) 36% 26%);
}
.dsh-office-avatar--xs {
  width: 14px;
  height: 14px;
  font-size: 6.5px;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
}
.dsh-office-avatar--sm {
  width: 18px;
  height: 18px;
  font-size: 8px;
}
.dsh-office-avatar--lg {
  width: 38px;
  height: 38px;
  font-size: 13px;
}
.dsh-office-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--dso-idle);
  position: relative;
}
.dsh-office-dot--running {
  background: var(--dso-ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dso-ok) 16%, transparent);
}
.dsh-office-dot--failed {
  background: var(--dso-err);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dso-err) 16%, transparent);
}
.dsh-office-dot--provisioning {
  background: var(--dso-warn-dot);
  animation: dsh-office-pulse 1.6s ease-in-out infinite;
}
.dsh-office-dot--inactive {
  background: var(--dso-idle);
}
.dsh-office-status {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--dso-text-2);
  white-space: nowrap;
}
.dsh-office-status--running { color: var(--dso-ok-ink); }
.dsh-office-status--failed { color: var(--dso-err-ink); }
.dsh-office-status--provisioning { color: var(--dso-warn-ink); }

/* ---------- sidebar ---------- */
.dsh-office-sidebar {
  flex: 0 0 340px;
  width: 340px;
  min-width: 300px;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--dso-surface);
  border-left: 1px solid var(--dso-border);
  transition: flex-basis 180ms ease, width 180ms ease, max-width 180ms ease;
}
.dsh-office-root.is-expanded .dsh-office-sidebar {
  flex-basis: 480px;
  width: 480px;
  max-width: 480px;
}
.dsh-office-tabs {
  flex: 0 0 auto;
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  padding: 4px 8px 0;
  border-bottom: 1px solid var(--dso-border);
  background: var(--dso-surface);
}
.dsh-office-tablist {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 2px;
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-office-tab {
  position: relative;
  flex: 1 1 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  min-height: 38px;
  padding: 8px 4px 9px;
  margin-bottom: -1px;
  border: 0;
  border-radius: 7px 7px 0 0;
  background: transparent;
  color: var(--dso-text-2);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  overflow: hidden;
  cursor: pointer;
  transition: color 120ms ease, background-color 120ms ease;
}
.dsh-office-tab:hover {
  color: var(--dso-text);
  background: var(--dso-hover);
}
.dsh-office-tab[aria-selected="true"] {
  color: var(--dso-text);
}
.dsh-office-tab-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  opacity: 0.85;
}
.dsh-office-tab[aria-selected="true"] .dsh-office-tab-icon {
  opacity: 1;
}
.dsh-office-tab-label {
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-office-tab-underline {
  position: absolute;
  left: 0;
  bottom: -1px;
  width: calc(100% / 3);
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--dso-accent);
  transform: translateX(calc(var(--dsh-office-tab-index, 0) * 100%));
  transition: transform 180ms ease;
  pointer-events: none;
}
.dsh-office-panelbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 3px 8px;
  border-bottom: 1px solid var(--dso-border);
  background: var(--dso-surface);
}
.dsh-office-expandbtn {
  height: 28px;
  min-width: 0;
  gap: 5px;
  padding: 0 9px;
  border: 1px solid var(--dso-border);
  border-radius: 6px;
  background: var(--dso-surface-2);
  color: var(--dso-text-2);
  font-size: 11px;
  font-weight: 500;
}
.dsh-office-expandbtn:hover {
  border-color: var(--dso-border-strong);
  color: var(--dso-text);
}
.dsh-office-expandbtn[aria-pressed="true"] {
  color: var(--dso-accent-ink);
  border-color: color-mix(in srgb, var(--dso-accent) 30%, transparent);
  background: color-mix(in srgb, var(--dso-accent) 13%, transparent);
}
.dsh-office-expandbtn-icon {
  display: inline-flex;
  transition: transform 160ms ease;
}
.dsh-office-expandbtn[aria-pressed="true"] .dsh-office-expandbtn-icon {
  transform: rotate(180deg);
}
.dsh-office-expandbtn-label {
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-badge {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--dso-accent) 18%, transparent);
  color: var(--dso-accent-ink);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.dsh-office-panels {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.dsh-office-panel {
  flex: 1 1 auto;
  min-height: 0;
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.dsh-office-panel.is-active {
  display: flex;
}
.dsh-office-panel-empty {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 22px 26px;
  color: var(--dso-text-2);
  font-size: 11.5px;
  line-height: 1.5;
}

/* scroll wrappers provide the fade masks + floating affordances */
.dsh-office-scrollwrap {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.dsh-office-scrollwrap::before,
.dsh-office-scrollwrap::after {
  content: "";
  position: absolute;
  left: 0;
  right: 8px;
  height: 16px;
  z-index: 2;
  pointer-events: none;
  opacity: 0;
  transition: opacity 140ms ease;
}
.dsh-office-scrollwrap::before {
  top: 0;
  background: linear-gradient(var(--dso-surface), transparent);
}
.dsh-office-scrollwrap::after {
  bottom: 0;
  background: linear-gradient(transparent, var(--dso-surface));
}
.dsh-office-scrollwrap.is-fade-top::before,
.dsh-office-scrollwrap.is-fade-bottom::after {
  opacity: 1;
}
.dsh-office-jump {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 4;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid var(--dso-border);
  background: var(--dso-surface);
  color: var(--dso-text-2);
  box-shadow: 0 4px 14px -6px rgba(12, 16, 27, 0.45);
}
.dsh-office-jump:hover {
  color: var(--dso-text);
  border-color: var(--dso-border-strong);
}

/* ---------- chat ---------- */
.dsh-office-chat-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 10px 10px 16px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.dsh-office-msg {
  --dsh-office-hue: 218;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  max-width: 100%;
  animation: dsh-office-msg-in 160ms ease-out;
}
.dsh-office-msg--out {
  flex-direction: row-reverse;
}
.dsh-office-msg-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  max-width: calc(100% - 34px);
}
.dsh-office-msg--out .dsh-office-msg-body {
  align-items: flex-end;
}
.dsh-office-msg-meta {
  display: flex;
  align-items: baseline;
  gap: 6px;
  max-width: 100%;
  font-size: 10.5px;
  line-height: 1.35;
  color: var(--dso-text-2);
}
.dsh-office-msg-route {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.dsh-office-msg-from {
  font-weight: 700;
  color: var(--dso-text);
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-msg-arrow {
  color: var(--dso-text-3);
  font-weight: 400;
}
.dsh-office-msg-to {
  color: var(--dso-text-2);
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-msg-time {
  color: var(--dso-text-2);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsh-office-msg-text {
  max-width: 100%;
  padding: 6px 9px;
  border: 1px solid var(--dso-border);
  border-left: 2px solid hsl(var(--dsh-office-hue) 46% 52%);
  border-radius: 10px;
  border-top-left-radius: 3px;
  background: var(--dso-surface-2);
  color: var(--dso-text);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}
.dsh-office-msg--out .dsh-office-msg-text {
  border-left: 1px solid var(--dso-border);
  border-right: 2px solid hsl(var(--dsh-office-hue) 46% 52%);
  border-top-left-radius: 10px;
  border-top-right-radius: 3px;
  border-color: color-mix(in srgb, var(--dso-accent) 26%, var(--dso-border));
  border-right-color: hsl(var(--dsh-office-hue) 46% 52%);
  background: color-mix(in srgb, var(--dso-accent) 12%, var(--dso-surface));
}
.dsh-office-msg--grouped .dsh-office-msg-avatar {
  visibility: hidden;
}
.dsh-office-msg--grouped .dsh-office-msg-meta {
  display: none;
}
.dsh-office-msg--grouped {
  margin-top: -5px;
}

/* ---------- board (sticky-note cards, 3 columns) ---------- */
.dsh-office-board {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px 10px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dsh-office-lane {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.dsh-office-lane-head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 5px 1px 5px;
  margin: 0 -1px;
  border-bottom: 1px solid var(--dso-border);
  background: var(--dso-surface);
}
.dsh-office-board-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.dsh-office-board-dot--pending { background: var(--dso-warn-dot); }
.dsh-office-board-dot--in_progress { background: var(--dso-accent); }
.dsh-office-board-dot--completed { background: var(--dso-ok); }
.dsh-office-board-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.045em;
  text-transform: uppercase;
  color: var(--dso-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-board-count {
  flex: 0 0 auto;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--dso-surface-3);
  color: var(--dso-text-2);
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dsh-office-lane-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding-top: 6px;
}
.dsh-office-card {
  --dsh-office-hue: 218;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 100%;
  min-width: 0;
  min-height: 48px;
  padding: 7px 8px 6px 9px;
  border: 1px solid color-mix(in srgb, var(--dsh-office-scene-board) 16%, var(--dso-border));
  border-left: 3px solid hsl(var(--dsh-office-hue) 46% 52%);
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsh-office-scene-board-card) 16%, var(--dso-surface));
  color: var(--dso-text);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: transform 120ms ease, border-color 140ms ease, background-color 140ms ease,
    box-shadow 140ms ease;
}
.dsh-office-root[data-theme="dark"] .dsh-office-card {
  border-color: color-mix(in srgb, var(--dsh-office-scene-board) 28%, var(--dso-border));
  border-left-color: hsl(var(--dsh-office-hue) 40% 50%);
  background: color-mix(in srgb, var(--dsh-office-scene-board-card) 7%, var(--dso-surface-2));
}
.dsh-office-card:hover {
  transform: translateY(-1px);
  border-color: var(--dso-border-strong);
  background: color-mix(in srgb, var(--dsh-office-scene-board-card) 24%, var(--dso-surface));
  box-shadow: 0 6px 16px -12px rgba(12, 16, 27, 0.5);
}
.dsh-office-root[data-theme="dark"] .dsh-office-card:hover {
  background: color-mix(in srgb, var(--dsh-office-scene-board-card) 11%, var(--dso-surface-2));
}
.dsh-office-card:active {
  transform: translateY(0);
}
.dsh-office-card--unowned {
  border-left-color: var(--dso-border-strong);
}
.dsh-office-card--ready {
  border-color: color-mix(in srgb, var(--dso-ok) 42%, var(--dso-border));
}
.dsh-office-card--active {
  border-color: color-mix(in srgb, var(--dso-accent) 46%, var(--dso-border));
}
.dsh-office-card--done {
  opacity: 0.8;
}
.dsh-office-card--done .dsh-office-card-subject {
  font-weight: 500;
}
.dsh-office-card-subject {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.32;
  color: var(--dso-text);
  overflow-wrap: anywhere;
}
.dsh-office-card-bottom {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.dsh-office-card-owner {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  max-width: 100%;
}
.dsh-office-card-owner-name {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--dso-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-card-owner--none {
  font-size: 10.5px;
  font-style: italic;
  color: var(--dso-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-card-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  min-width: 0;
  margin-left: auto;
}
.dsh-office-card-owner {
  flex: 0 1 auto;
}
.dsh-office-tag {
  max-width: 100%;
  padding: 1px 4px;
  border: 1px solid transparent;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-office-tag--status {
  background: color-mix(in srgb, var(--dso-accent) 14%, transparent);
  color: var(--dso-accent-ink);
}
.dsh-office-tag--done,
.dsh-office-tag--ready {
  background: color-mix(in srgb, var(--dso-ok) 15%, transparent);
  color: var(--dso-ok-ink);
}
.dsh-office-tag--blocked {
  background: color-mix(in srgb, var(--dso-warn) 17%, transparent);
  color: var(--dso-warn-ink);
}
.dsh-office-tag--overlap {
  background: color-mix(in srgb, var(--dso-err) 14%, transparent);
  color: var(--dso-err-ink);
}
.dsh-office-card--ghost {
  min-height: 36px;
  border: 1px dashed var(--dso-border);
  border-left: 1px dashed var(--dso-border);
  background: transparent;
  cursor: default;
  opacity: 0.75;
  box-shadow: none;
  transform: none;
}
.dsh-office-card--ghost::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 10px;
  height: 1.5px;
  margin: -1px 0 0 -5px;
  background: var(--dso-border-strong);
  border-radius: 2px;
}
.dsh-office-card--ghost::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 1.5px;
  height: 10px;
  margin: -5px 0 0 -1px;
  background: var(--dso-border-strong);
  border-radius: 2px;
}
.dsh-office-card--ghost:hover {
  transform: none;
  background: transparent;
  border-color: var(--dso-border);
  box-shadow: none;
}
.dsh-office-card.is-flash {
  animation: dsh-office-flash 1.35s ease-out;
}
.dsh-office-board-all-empty {
  grid-column: 1 / -1;
  padding: 16px 10px;
  border: 1px dashed var(--dso-border);
  border-radius: 8px;
  background: var(--dso-surface-2);
  color: var(--dso-text-2);
  font-size: 11.5px;
  line-height: 1.45;
  text-align: center;
}

/* ---------- agent tab ---------- */
.dsh-office-agent-pane {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 12px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dsh-office-agent-card {
  border: 1px solid var(--dso-border);
  border-left: 2px solid var(--dso-selection);
  border-radius: 10px;
  background: var(--dso-surface-2);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-shadow: var(--dso-shadow);
}
.dsh-office-agent-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.dsh-office-agent-id {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dsh-office-agent-name {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.dsh-office-agent-role {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--dso-text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dsh-office-agent-close {
  align-self: flex-start;
  color: var(--dso-text-2);
}
.dsh-office-agent-rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 9px;
  border-top: 1px solid var(--dso-border);
}
.dsh-office-agent-row {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dsh-office-label {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.035em;
  text-transform: uppercase;
  color: var(--dso-text-2);
}
.dsh-office-value {
  font-size: 12px;
  line-height: 1.4;
  color: var(--dso-text);
  overflow-wrap: anywhere;
}
.dsh-office-value--muted {
  color: var(--dso-text-2);
}
.dsh-office-value--task {
  font-weight: 500;
}
.dsh-office-value-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.dsh-office-agent-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dsh-office-agent-actions .dsh-office-btn--primary {
  flex: 1 1 auto;
}
.dsh-office-agent-error {
  padding: 5px 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--dso-err) 30%, var(--dso-border));
  background: color-mix(in srgb, var(--dso-err) 10%, transparent);
  color: var(--dso-err-ink);
  font-size: 10.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.dsh-office-agent-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dsh-office-agent-list-title {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.035em;
  text-transform: uppercase;
  color: var(--dso-text-2);
  padding: 0 2px 2px;
}
.dsh-office-agent-rowbtn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 6px 8px;
  border: 1px solid var(--dso-border);
  border-radius: 8px;
  background: var(--dso-surface);
  text-align: left;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.dsh-office-agent-rowbtn:hover {
  background: var(--dso-surface-2);
}
.dsh-office-agent-rowbtn[aria-pressed="true"] {
  border-color: color-mix(in srgb, var(--dso-selection) 46%, var(--dso-border));
  background: color-mix(in srgb, var(--dso-selection) 9%, var(--dso-surface));
  box-shadow: inset 2px 0 0 var(--dso-selection);
}
.dsh-office-agent-rowbtn-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dsh-office-agent-rowbtn-name {
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-office-agent-rowbtn-sub {
  font-size: 10.5px;
  color: var(--dso-text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* one-shot selection pulse */
.dsh-office-chip.is-ring,
.dsh-office-agent-rowbtn.is-ring {
  animation: dsh-office-ring 700ms ease-out;
}

/* ---------- empty state ---------- */
.dsh-office-empty {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 26px 22px;
  overflow-y: auto;
  background:
    radial-gradient(90% 70% at 50% 0%, color-mix(in srgb, var(--dso-accent) 7%, transparent), transparent 70%),
    var(--dso-bg);
}
.dsh-office-empty-inner {
  width: 100%;
  max-width: 430px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
}
.dsh-office-empty-title {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
}
.dsh-office-empty-body {
  font-size: 12px;
  line-height: 1.5;
  color: var(--dso-text-2);
}
.dsh-office-empty-hint {
  margin-top: 2px;
  padding: 5px 11px;
  border: 1px solid var(--dso-border);
  border-radius: 999px;
  background: var(--dso-surface);
  color: var(--dso-text-2);
  font-size: 11px;
  line-height: 1.4;
}
.dsh-office-empty-detail {
  max-width: 100%;
  margin-top: 4px;
  padding: 5px 10px;
  border: 1px dashed var(--dso-border);
  border-radius: 8px;
  background: var(--dso-surface-2);
  color: var(--dso-text-2);
  font-size: 10.5px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

/* pixel-art placeholder, drawn with CSS only */
.dsh-office-empty-art {
  position: relative;
  width: 180px;
  height: 108px;
  flex: 0 0 auto;
  margin-bottom: 2px;
  image-rendering: pixelated;
}
.dsh-office-empty-art > i {
  position: absolute;
  display: block;
  border-radius: 0;
}
.dsh-office-art-wall {
  left: 0;
  top: 0;
  width: 100%;
  height: 84px;
  background: color-mix(in srgb, var(--dso-surface-3) 55%, var(--dso-surface));
  border-radius: 8px 8px 0 0;
  box-shadow: inset 0 0 0 1px var(--dso-border);
}
.dsh-office-art-floor {
  left: 0;
  top: 84px;
  width: 100%;
  height: 24px;
  background:
    repeating-linear-gradient(90deg, transparent 0 11px, color-mix(in srgb, var(--dso-border) 70%, transparent) 11px 12px),
    var(--dso-surface-2);
  border-radius: 0 0 8px 8px;
  box-shadow: inset 0 0 0 1px var(--dso-border);
}
.dsh-office-art-window {
  left: 14px;
  top: 12px;
  width: 46px;
  height: 34px;
  background: color-mix(in srgb, var(--dso-accent) 10%, var(--dso-surface));
  border: 2px solid color-mix(in srgb, var(--dso-border-strong) 80%, transparent);
  box-shadow: inset 6px 0 0 -4px color-mix(in srgb, var(--dso-accent) 22%, transparent);
}
.dsh-office-art-cloud {
  left: 22px;
  top: 18px;
  width: 12px;
  height: 4px;
  background: color-mix(in srgb, var(--dso-text-4) 40%, transparent);
  box-shadow: 5px -3px 0 0 color-mix(in srgb, var(--dso-text-4) 30%, transparent),
    12px 0 0 0 color-mix(in srgb, var(--dso-text-4) 25%, transparent);
  animation: dsh-office-cloud 12s linear infinite;
}
.dsh-office-art-board {
  right: 16px;
  top: 12px;
  width: 54px;
  height: 32px;
  background: color-mix(in srgb, var(--dso-accent) 14%, var(--dso-surface));
  border: 2px solid color-mix(in srgb, var(--dso-border-strong) 80%, transparent);
  box-shadow:
    inset 4px 5px 0 -2px color-mix(in srgb, var(--dso-ok) 42%, transparent),
    inset 4px 15px 0 -2px color-mix(in srgb, var(--dso-warn) 44%, transparent),
    inset 27px 5px 0 -2px color-mix(in srgb, var(--dso-text-4) 34%, transparent),
    inset 27px 15px 0 -2px color-mix(in srgb, var(--dso-accent) 40%, transparent);
}
.dsh-office-art-desk {
  left: 34px;
  top: 62px;
  width: 104px;
  height: 11px;
  background: var(--dsh-office-scene-desk);
  border-bottom: 3px solid var(--dsh-office-scene-desk-edge);
  box-shadow: 0 3px 0 0 color-mix(in srgb, var(--dso-text) 12%, transparent);
}
.dsh-office-art-leg {
  top: 76px;
  width: 5px;
  height: 14px;
  background: var(--dsh-office-scene-desk-edge);
}
.dsh-office-art-leg--left { left: 40px; }
.dsh-office-art-leg--right { left: 126px; }
.dsh-office-art-agent {
  left: 96px;
  top: 26px;
  width: 9px;
  height: 9px;
  background: var(--dsh-office-scene-skin);
  box-shadow:
    0 9px 0 0 var(--dsh-office-scene-shirt),
    -2px -2px 0 0 var(--dsh-office-scene-hair);
}
.dsh-office-art-monitor {
  left: 70px;
  top: 36px;
  width: 40px;
  height: 26px;
  background: var(--dsh-office-scene-screen);
  border-radius: 2px;
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--dso-text) 32%, transparent);
}
.dsh-office-art-screen {
  left: 74px;
  top: 40px;
  width: 32px;
  height: 16px;
  background:
    repeating-linear-gradient(0deg, var(--dsh-office-scene-screen-glow) 0 2px, transparent 2px 5px),
    color-mix(in srgb, var(--dsh-office-scene-screen-glow) 20%, var(--dsh-office-scene-screen));
  opacity: 0.85;
  animation: dsh-office-screen 3.2s steps(2, end) infinite;
}
.dsh-office-art-stand {
  left: 87px;
  top: 62px;
  width: 6px;
  height: 3px;
  background: color-mix(in srgb, var(--dso-text) 40%, transparent);
}
.dsh-office-art-chair {
  left: 92px;
  top: 66px;
  width: 18px;
  height: 6px;
  background: var(--dsh-office-scene-chair);
  box-shadow: 0 6px 0 -2px var(--dsh-office-scene-chair);
}
.dsh-office-art-plantpot {
  left: 146px;
  top: 70px;
  width: 12px;
  height: 9px;
  background: var(--dsh-office-scene-coffee);
}
.dsh-office-art-plant {
  left: 148px;
  top: 54px;
  width: 8px;
  height: 16px;
  background: var(--dsh-office-scene-plant);
  box-shadow:
    -5px 5px 0 0 color-mix(in srgb, var(--dsh-office-scene-plant) 82%, #000),
    5px 2px 0 0 color-mix(in srgb, var(--dsh-office-scene-plant) 88%, #fff),
    0 16px 0 0 var(--dsh-office-scene-coffee);
  border-radius: 50% 50% 0 0;
}
.dsh-office-art-lamp {
  left: 20px;
  top: 30px;
  width: 2px;
  height: 36px;
  background: color-mix(in srgb, var(--dso-text-4) 55%, transparent);
}
.dsh-office-art-lamp::before {
  content: "";
  position: absolute;
  left: -5px;
  top: -6px;
  width: 12px;
  height: 7px;
  background: color-mix(in srgb, var(--dso-warn) 70%, transparent);
  border-radius: 50% 50% 2px 2px;
}
.dsh-office-art-mote {
  width: 3px;
  height: 3px;
  background: color-mix(in srgb, var(--dso-accent) 55%, transparent);
  animation: dsh-office-mote 6s ease-in-out infinite;
}
.dsh-office-art-mote--a { left: 58px; top: 26px; }
.dsh-office-art-mote--b { left: 138px; top: 44px; animation-delay: -2.2s; }
.dsh-office-art-mote--c { left: 34px; top: 50px; animation-delay: -4.1s; }

/* ---------- keyframes ---------- */
@keyframes dsh-office-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.82); }
}
@keyframes dsh-office-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-7px); }
}
@keyframes dsh-office-msg-in {
  from { opacity: 0; transform: translateY(3px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes dsh-office-flash {
  0% { outline: 2px solid transparent; outline-offset: 1px; box-shadow: 0 0 0 0 transparent; }
  30% { outline: 2px solid var(--dso-focus); outline-offset: 2px; box-shadow: 0 0 0 3px color-mix(in srgb, var(--dso-accent) 26%, transparent); }
  100% { outline: 2px solid transparent; outline-offset: 4px; box-shadow: 0 0 0 0 transparent; }
}
@keyframes dsh-office-ring {
  0% { outline: 2px solid var(--dso-focus); outline-offset: 1px; }
  100% { outline: 2px solid transparent; outline-offset: 6px; }
}
@keyframes dsh-office-cloud {
  from { transform: translateX(0); }
  50% { transform: translateX(10px); }
  to { transform: translateX(0); }
}
@keyframes dsh-office-screen {
  0%, 100% { opacity: 0.8; }
  50% { opacity: 0.55; }
}
@keyframes dsh-office-mote {
  0%, 100% { transform: translateY(0); opacity: 0.25; }
  50% { transform: translateY(-8px); opacity: 0.8; }
}

/* ---------- reduced motion ---------- */
.dsh-office-root[data-reduced-motion="true"] *,
.dsh-office-root[data-reduced-motion="true"] *::before,
.dsh-office-root[data-reduced-motion="true"] *::after {
  animation-duration: 0.001ms !important;
  animation-iteration-count: 1 !important;
  transition-duration: 0.001ms !important;
  scroll-behavior: auto !important;
}
@media (prefers-reduced-motion: reduce) {
  .dsh-office-root *,
  .dsh-office-root *::before,
  .dsh-office-root *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}

/* ---------- responsive ---------- */
@media (max-width: 1180px) {
  .dsh-office-statuschip-label {
    display: none;
  }
}
@media (max-width: 899px) {
  /* one scroll owner: the panel itself; never the page + the panel together */
  .dsh-office-body {
    flex-direction: column;
    overflow: hidden;
  }
  .dsh-office-scene-area {
    flex: 0 0 auto;
    height: 40vh;
    min-height: 320px;
  }
  .dsh-office-sidebar {
    flex: 1 1 auto;
    width: auto;
    max-width: none;
    min-width: 0;
    height: auto;
    min-height: 0;
    border-left: 0;
    border-top: 1px solid var(--dso-border);
    transition: none;
  }
  .dsh-office-root.is-expanded .dsh-office-sidebar {
    flex-basis: auto;
    width: auto;
    max-width: none;
  }
  /* the panel is already full-width here, so the expand control is hidden */
  .dsh-office-panelbar {
    display: none;
  }
  .dsh-office-header {
    flex-wrap: wrap;
    row-gap: 6px;
    padding: 7px 12px;
  }
  .dsh-office-titleblock {
    flex: 1 1 100%;
  }
  .dsh-office-statuschips {
    flex: 1 1 auto;
    justify-content: flex-end;
  }
  .dsh-office-selected {
    order: 3;
  }
  .dsh-office-controls {
    margin-left: auto;
  }
}
@media (max-width: 560px) {
  .dsh-office-title {
    font-size: 13.5px;
  }
  .dsh-office-board {
    padding: 8px 8px 14px;
  }
  .dsh-office-lane-head {
    padding-top: 4px;
  }
}
`;

  /** Remove listener/observer helpers? none — the app owns lifecycle. */
})();
