// Probe client half — the exact ModuleLoader bundle shape DSH clients consume.
//
// This is NOT a build artifact placeholder: it is hand-written in the same
// wrapping that build.mjs will emit:
//   window.__ModuleLoader__.load({ id: <package name>, factory: (require) => {...} })
// The bundle must be plain CJS-in-a-factory (no `import`/`export` statements);
// `require` only reaches modules from the static table (react, react-dom, ...)
// or other client plugin rows declared in dsh.client.external.
//
// It registers the two things the real plugin registers:
//   1) a root-scoped, keyed `main` panel  — key/id 'office';
//   2) the matching `sidebar.panellist` list entry — id 'office'.
window.__ModuleLoader__.load({
  id: 'dsh-agent-office',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const react = require('react');

    /** Locale namespace owned by this plugin. */
    const NS = 'office';
    /** Main-panel key == sidebar panel id (the two MUST match). */
    const PANEL_ID = 'office';

    /** Russian dictionary (the app's shipped language pack adds the `ru` locale). */
    const ru = {
      panel: 'Офис',
      title: 'Офис команды',
      placeholder: 'Пустая панель. Здесь появится пиксельный офис.',
    };
    /** English dictionary — the required fallback for every locale. */
    const en = {
      panel: 'Office',
      title: 'Team office',
      placeholder: 'Empty panel. The pixel office will live here.',
    };

    /** Tiny createElement alias (bundle is hand-written, no JSX). */
    function h(type, props, ...children) {
      return react.createElement(type, props, ...children);
    }

    /**
     * Root-scoped main panel. A `main` registration has scope "root", so the
     * props are the root standard kit only: `useSessions`, `useSessionStatus`,
     * `usePanelInfo`, `renderFactorySlot`, plus `t` because the registration
     * declares `locale: NS`. There is NO `sessionId` / `useSession` here.
     */
    function OfficePanel({ t }) {
      return h(
        'div',
        { className: 'dsh-office-panel', style: { boxSizing: 'border-box', padding: 24, height: '100%', overflow: 'auto' } },
        h('h1', { style: { margin: '0 0 8px', fontSize: 20, fontWeight: 600 } }, t('title')),
        h('p', { style: { margin: 0, opacity: 0.7 } }, t('placeholder')),
      );
    }

    /**
     * Sidebar icon glyph. `sidebar.panellist` renders this inside the panel-row
     * button with owner props `{ size, active }`; the row text comes from the
     * registration's `label`.
     */
    function OfficeIcon({ size = 16 }) {
      return h('span', { 'aria-hidden': 'true', style: { fontSize: size, lineHeight: 1 } }, '🏢');
    }

    /** Cordis services the client half needs (`ctx.<name>`). */
    const inject = ['sessions', 'slots', 'locale', 'layout', 'uiWorkspace'];

    /**
     * Client plugin body.
     * @param {import('@deepseek-ai/cordis').Context} ctx client root context
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { ru, en }), 'dsh-agent-office: dictionaries');

      // 1) Full-screen main panel, keyed slot. MUST be registered inside
      //    slots.inject('main', ...) — the owner (ui-layout) declares the slot.
      //    ctx.layout.selectPanel('office') (or the sidebar row click) shows it.
      ctx.slots.inject('main', () =>
        ctx.slots.register(
          {
            name: 'main',
            key: PANEL_ID,
            locale: NS,
          },
          OfficePanel,
        ),
      );

      // 2) Sidebar row. List slot; `id` MUST equal the main panel key so that
      //    the row click's ctx.layout.selectPanel(id) resolves the panel.
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 100,
            locale: NS,
            label: () => ctx.locale.bind(NS)('panel'),
          },
          OfficeIcon,
        ),
      );
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
