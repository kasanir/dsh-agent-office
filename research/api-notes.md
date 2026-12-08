# dsh-agent-office — API recon (verified against the packaged app)

App inspected: **DeepSeek Harness `0.2.1-rc.3` (commit `be72761`)**, packaged as
`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar`, package tree
`dsh/node_modules/...`.

How everything below was obtained (repeatable):

```bash
NODE=~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node
$NODE tools/asar.mjs list <substring>
$NODE tools/asar.mjs extract <path-inside-asar> <out-dir-or-file>
```

Extracted bundles that back the claims are copied into [`research/ref/`](ref/)
(1.5 MB, exact bytes from the asar). Citation style: `file:line` of the copy in
`research/ref/`, plus the asar package it came from.

| research/ref file | asar package |
|---|---|
| `renderer-client.js` | `@deepseek-ai/dsh-client-ui-renderer/lib/client.js` (slot railway + standard props) |
| `layout-client.js` | `@deepseek-ai/dsh-client-ui-layout/lib/client.js` (AppFrame, `main` slot, `ctx.layout`, theme presenter) |
| `sidebar-client.js` | `@deepseek-ai/dsh-client-ui-sidebar/lib/client.js` (`sidebar`, `sidebar.panellist`) |
| `plugin-manager-client.js` | `@deepseek-ai/dsh-client-ui-plugin-manager/lib/client.js` (canonical panel+sidebar example) |
| `agent-team-client.js` | `@deepseek-ai/dsh-experimental-client-ui-agent-team/lib/client.js` (team projection + lead resolution) |
| `ui-session-client.js` | `@deepseek-ai/dsh-client-ui-session/lib/client.js` (root hooks, session scope) |
| `ui-workspace-client.js` | `@deepseek-ai/dsh-client-ui-workspace/lib/client.js` (`ctx.uiWorkspace`, `selection`, `openSession`) |
| `api-session-controller-client.js` | `@deepseek-ai/dsh-api-session-controller/lib/client.js` (sessions list store) |
| `session-controller-control.host.js` | `@deepseek-ai/dsh-api-session-controller/lib/types/control.js` (host projection broadcast) |
| `session-projection-index.host.js` | `@deepseek-ai/dsh-session-projection/lib/index.js` (host projection registry) |
| `client-locale-client.js` | `@deepseek-ai/dsh-client-locale/lib/client.js` (locale service) |
| `client-modules-index.host.js` / `client-modules-client.js` | `@deepseek-ai/dsh-client-modules/lib/{index,client}.js` (`dsh.client` scan, boot graph, ModuleLoader) |
| `ui-theme-client.js` | `@deepseek-ai/dsh-client-ui-theme/lib/client.js` (theme service + full token table) |
| `known-event-types.host.js` | `@deepseek-ai/dsh-session/lib/types/known-event-types.js` (event vocabulary) |

`@deepseek-ai/dsh-client-ui-slots` is **not a shipped package** — its runtime
(`SlotCore`, `standardHookPropName`, `resolveSlotLabel`) is vendored into the web
frontend bundle `@deepseek-ai/dsh-web-frontend/dist/assets/index-*.js` and exposed
to ModuleLoader as `@deepseek-ai/dsh-client-ui-slots`. Extract that file to read
it: `node tools/asar.mjs extract 'dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/index-BXV-oxvX.js' /tmp/fe.js`.

---

# Q1. Registering a full-screen main panel

## The slot

`main` is declared by the layout plugin's root entry as a **keyed, root-scope**
slot (`dsh-client-ui-layout/lib/client.js`, copy `layout-client.js:623-640`):

```js
ctx.slots.register({
  name: 'root',
  locale: 'common',
  children: {
    sidebar:      { kind: 'single', scope: 'root' },
    main:         { kind: 'keyed',  scope: 'root' },   // <-- our panel
    rightbar:     { kind: 'single', scope: 'root' },
    'shell.bottom': { kind: 'single', scope: 'root' },
    'shell.overlay':{ kind: 'list',   scope: 'root' },
    'shell.leading':{ kind: 'single', scope: 'root' },
  },
  store,
}, AppFrame)
```

The shell renders **one** keyed `main` entry at a time, selected by
`ctx.layout`'s `panelInfo.activePanelId` (`layout-client.js:118-119`):

```js
function MainPanel({ usePanelInfo, renderSlot }) {
  return renderSlot('main', {}, { entryKey: usePanelInfo((info) => info.activePanelId) ?? 'conversation' })
}
```

## The registration (copy-pasteable)

```js
ctx.slots.inject('main', () =>
  ctx.slots.register(
    {
      name: 'main',
      key: 'office',      // REQUIRED for a keyed slot; this string is the panel id
      locale: NS,         // optional: adds a `t` prop bound to namespace NS
      // store: handle,   // optional: adds `useStore` + `actions` props
      // inject: () => ({...}), // optional: extra plain props for the component
      // children: {...}, // optional: declare child slots + get `renderSlot`
    },
    OfficePanel,
  ),
)
```

Show it / hide it:

```js
ctx.layout.selectPanel('office')   // throws if no live main panel has that key
ctx.layout.selectPanel(null)       // back to the conversation panel
ctx.layout.beginNavigation()       // optional: cancels a pending uiWorkspace.openSession
```

The sidebar row does `ctx.layout.selectPanel(id)` for you when the row is clicked
(see Q2).

## Why `ctx.slots.inject(...)` is mandatory

`SlotCore.register` refuses a slot that no parent entry declared
(`SlotCore.register`: `slot "<name>" is not declared (a parent entry's children
table must declare it)`). `ctx.slots.inject(name, callback)` waits for that
declaration and re-runs after a collapse/re-declaration; the callback's returned
disposer is owned by the caller's Cordis fiber
(`renderer-client.js:1368-1440`). Always return `ctx.slots.register(...)` from the
callback (it returns its own disposer; real plugins do exactly this:
`plugin-manager-client.js:4484-4490`). Generator form
`ctx.slots.inject('main', function* () { yield ctx.slots.register(...) })` is also
accepted.

## What the component receives (root scope)

`main` is scope `root`, so the props are the **root standard kit** plus your
`inject` face plus the slot owner's props (`{}` for `main`). The root kit is
assembled in `renderer-client.js` (`materializeStandardBinding:667`,
`standardProps:680`, `standardKit:736`, `renderEntry:792`):

| prop | source | notes |
|---|---|---|
| `useSessions(selector, equal?)` | `ctx.sessions.list` snapshot | `useSyncExternalStoreWithSelector`; selector receives `{ids, byId, phase, projectionsBySession}` |
| `useSessionStatus(selector, equal?)` | ui-session status map | `Map<sessionId, {running, pendingInteraction, completionUnread}>` |
| `usePanelInfo(selector, equal?)` | ui-layout | `{ activePanelId: string \| null }` |
| `useWorkspaces(selector, equal?)` | ui-workspace | workspace list (only if ui-workspace loaded — it always is in the web app) |
| `useSessionRetainInfo(key, selector?, equal?)` | ui-session keyed hook | `ctx.sessions.retainInfo(key)`; usage `useSessionRetainInfo(id)(s => s.retainedBy.mainView)` |
| `useSessionAccess(sessionId, action?)` / `useWorkspaceAccess(workspaceId, action?)` | ui-session / ui-workspace keyed hooks | remote-access sources |
| `renderFactorySlot(name, props, options?)` | renderer | always present |
| `t(key, params?)` | `ctx.locale`, namespace = registration `locale` | **only** when you pass `locale: NS`; the renderer throws if no locale face is installed |
| `useStore(selector)` + `actions` | your registration `store` handle | only when `store` is declared |
| `renderSlot` / `renderSlotChain` / `SessionProvider` | derived from `children` | only when `children` is declared |
| your `inject` face | `inject: () => ({ ...plainProps })` | root scope: `inject()` is called with **no arguments** |
| owner props | `{}` for `main` | owner wins on name collisions |

**There is no `sessionId`, `useSession`, or `useProjection` in a root-scope panel.**
Session-scope standard props exist only for slots declared `scope: 'session'`
or `'session-maybe'` (see Q3). The built-in conversation panel is a root-scope
`main` entry whose component immediately renders a `session-maybe` child
(`dsh-client-ui-conversation`):

```js
// registration
slots.register({ name: 'main', key: 'conversation',
                 children: { 'main.conversation': { kind: 'single', scope: 'session-maybe' } } },
               ConversationPanel)
// component
function ConversationPanel({ renderSlot }) { return renderSlot('main.conversation', {}) }
```

For an office panel that needs "which team is on screen", read the stores
directly (Q3) — do not add session-scope children just to get a `sessionId`.

## Root standard sources (all of them, for reference)

`ui-session` (`ui-session-client.js:1104-1114`):

```js
ctx.slots.provideRoot({
  hooks: {
    sessions: ctx.sessions.list,
    sessionStatus: service.sessionStatus,
  },
  keyedHooks: {
    sessionRetainInfo: (key) => ctx.sessions.retainInfo(key),
    sessionAccess: (sessionId, action) => ctx.remoteAccess.source('session', sessionId, action),
  },
})
```

`ui-layout` (`layout-client.js:621`): `hooks: { panelInfo: layout.panelInfo }`.
`ui-workspace` (`ui-workspace-client.js:5040`): `hooks: { workspaces: workspaces.list }`,
`keyedHooks: { workspaceAccess }`.

Hook prop names are derived mechanically:
`@deepseek-ai/dsh-client-ui-slots` `standardHookPropName(name)` returns
`` `use${name[0].toUpperCase()}${name.slice(1)}` `` (verified in the vendored
frontend bundle) — `sessions`→`useSessions`, `sessionStatus`→`useSessionStatus`,
`panelInfo`→`usePanelInfo`.

A plugin can also publish its own root data with
`ctx.slots.provideRoot({ hooks, keyedHooks, props })` (must be globally unique
names), but the office plugin does not need it.

---

# Q2. Sidebar entry (`sidebar.panellist`)

Declared by `ui-sidebar` as a **list slot, scope root**, together with the other
sidebar slots (`sidebar-client.js:611-650`). The row itself
(`sidebar-client.js:204-237`) does:

```js
function PanelRow({ id, label, wide, usePanelInfo, selectPanel, ... }) {
  const active = usePanelInfo((info) => info.activePanelId === id)
  return <button aria-current={active ? 'page' : undefined}
                 onClick={() => selectPanel(id)}>   // ctx.layout.selectPanel(id)
    {renderSlot('sidebar.panellist', { size: wide ? 16 : 18, active }, { only: id })}
    {wide && <span>{label}</span>}
  </button>
}
```

- `id` is both the row identity **and** the `main` panel key passed to
  `ctx.layout.selectPanel` (so `id` must equal the `main` `key`).
- The registered **component renders the icon glyph only**; the row text comes
  from `label`.
- The slot is a `list`: entries sort by `priority` then `order`
  (`order` ascending; `priority` only for shadowing).
- Owner props handed to the icon component: `{ size: number, active: boolean }`.

## Registration (copy-pasteable)

```js
ctx.slots.inject('sidebar.panellist', () =>
  ctx.slots.register(
    {
      name: 'sidebar.panellist',
      id: 'office',            // REQUIRED (list slot); == main panel key
      order: 100,              // optional, default 0
      label: () => t('panel'), // string | () => string; called on locale change
      locale: NS,              // optional; icon component then also gets `t`
    },
    OfficeIcon,                // function OfficeIcon({ size, active }) {...}
  ),
)
```

Reference implementation: `plugin-manager-client.js:4484-4490`
(`id: 'plugins'`, `order: 0`, `label: () => t('panel')`, `locale: NS`, icon
component). Panel ids used by shipped plugins: `'conversation'` (the fallback), `'plugins'`,
plus e.g. `'schedules'`; ids are arbitrary strings owned by the registrant.

Sidebar also exposes `sidebar.panellist.actions` (the "More" overflow menu rows)
and `sidebar.toggle.badge`; not needed for the office panel.

---

# Q3. Reading projections / sessions on the client

## The Session list store

`ctx.sessions` is the Session Controller service (client half).
`ctx.sessions.list` is a `createSnapshotStore` product
(`api-session-controller-client.js:3814-3820`; `projectList` publishes at
`:4146-4230`). Snapshot shape:

```ts
{
  ids: string[],
  byId: {
    [sessionId]: {
      id: string
      displayTitle: string
      title?: string
      running: boolean | undefined
      retainedBy: { [source: string]: number }   // e.g. mainView
      blank: boolean
      updatedAt: number
      formatStatus?: string
      projectionValues?: Record<string, unknown>  // same values map, for the list
      cwd?: string
      parentId?: string          // teammate/subagent sessions
      origin?: 'subagent' | ...
    }
  },
  phase: 'pending' | 'ready' | ...,
  projectionsBySession: {
    [sessionId]: { values: Record<string, unknown>, state: 'idle'|'loading'|'ready'|'error', error: ... }
  }
}
```

- `getSnapshot` / `subscribe` are closure-based and safe to call unbound:
  `createSnapshotStore` returns `{ getSnapshot: () => state, subscribe: (fn) => ..., set, update }`
  (vendored `@deepseek-ai/dsh-client-store`, verified in the frontend bundle).
- `projectionsBySession[id].values[projectionKey]` is exactly where a
  third-party projection arrives. A new client-visible projection needs **no
  client registration**: the host control baseline/live frames carry every
  registered client-visible unit for every session the connection is allowed to
  see (`session-controller-control.host.js:8-55`; client applies them in
  `api-session-controller-client.js:3452-3485`). Tail pages carry all keys.
- So: `ctx.sessions.list.getSnapshot().projectionsBySession[leadId]?.values.agentOffice`.
- `byId[teammateSessionId].running` exists: teammate rows are appended from the
  lead's `subagentCatalog` projection and from resident scopes
  (`api-session-controller-client.js:4168-4220`), `running` falls back to
  `scopes.get(childId)?.session.getSnapshot().running ?? false`. Authoritative
  running for members is `useSessionStatus` / `byId[id].running`; the agent-team
  UI uses `useSessionStatus((s) => s.get(id)?.running)` and falls back to
  `state.byId[id]?.running` (`agent-team-client.js:145-150`).

## Resolving the LEAD session id from an arbitrary session

Shipped code (`agent-team-client.js:475-477`):

```js
const leadSessionId = (sessionId) =>
  (ctx.sessions.binding(sessionId)?.session.getSnapshot().subagent?.address)?.parentSessionId
  ?? sessionId
```

`ctx.sessions.binding(id)` returns the live session binding; `.session` is the
Session object; `getSnapshot().subagent.address` is the durable direct-parent
address for a teammate session. Public shortcut:
`ctx.sessions.subagentAddress(id)` → `{parentSessionId, childSessionId, mode} |
undefined` without opening anything (`api-session-controller-client.js:3881-3890`).

The shipped UI also does the same thing with the session-scope hook
(`agent-team-client.js:238`): `useSession(snapshot => snapshot.subagent?.address.parentSessionId) ?? sessionId`.

## Which session is "current" while a global panel is showing

When a global `main` panel is active the conversation panel is unmounted, and
`retainedBy.mainView` is **not** a reliable signal for "the session the user was
looking at". Two usable sources:

1. `ctx.uiWorkspace.selection` — a persisted snapshot store
   (`ui-workspace-client.js:1369`):
   ```js
   selection = createSnapshotStore({}, { persist: { name: 'dsh.sessions.current' } })
   // snapshot: { sessionId?: string, subagentAddress?: { parentSessionId, childSessionId, mode } }
   ```
   It is set by `ctx.uiWorkspace.openSession(...)` / `replaceMain`
   (`ui-workspace-client.js:1651-1690`) and survives page reloads (localStorage
   `dsh.sessions.current`). Public field on the service
   (`super(ctx, 'uiWorkspace')`, `ui-workspace-client.js:1380`), but it is not in
   the package README → treat as *stable-in-practice, semi-internal*.
2. Scan `ctx.sessions.list.getSnapshot()` for a session whose
   `projectionsBySession[id].values.agentTeam` is defined (only the lead session
   owns the Team projection), preferring `running === true` / newest
   `updatedAt`. This is robust even when `selection` is empty.

If a current session exists but its projections are not loaded yet, force a
read without opening the conversation:

```js
await ctx.sessions.refreshProjections(leadId)  // public on the service
```

(whole-session `session.projections` RPC → seeds `projectionStores[leadId]`,
`api-session-controller-client.js:3177-3225`, `3899-3901`).

## Session-scope standard props (only inside session/session-maybe slots)

`BUILTIN_SOURCE` in `ui-session-client.js:755-766`:

```js
hooks:      { session: binding.session }                       // -> useSession
keyedHooks: { projection: (key) => binding.session.projections.faceOf(key) } // -> useProjection(key, sel?)
props:      { sessionId: binding.sessionId }
```

So a `session`-scope component receives `sessionId`, `useSession(selector)`,
`useProjection(key, selector?)`, plus the contributor props from registered
`ctx.uiSession.provide({...})` sources (e.g. conversation adds
`useConversation`, `useInput`, `inputActions`). The office root panel gets none
of this.

## Teammate projections — what is guaranteed

- The **lead** session's `agentTeam` (and your `agentOffice`) projection is
  available whenever the lead session is attached on the host (it is, while its
  conversation exists); it also arrives live via `session/event` → registry →
  `onChanged` broadcast.
- **Teammate** sessions' projections are *not* guaranteed: they exist only once
  that session has a `ProjectionValueStore` on the client (control baseline,
  push frame, or `refreshProjections`). The shipped agent-team UI relies on
  `running`/`useSessionStatus` for members and reads member
  `projectionsBySession[id]?.values.modelSelection` tolerantly.
- `ctx.sessions.list` entries for teammates always appear (from
  `subagentCatalog` / scopes), so roster↔session mapping is safe; projections
  are optional.

## `agentOffice` message source (host → client)

The office projection folds committed session events on the host, so the client
needs no extra wire path: `messages` arrive as the projection view. The team
message event exists in this build's vocabulary:
`'team/message/queued'` in `known-event-types.host.js:48`; payload
(`@deepseek-ai/dsh-experimental-agent-team` schemas):
`{ version: 2, teamId, message: { id, senderId, senderName, targetId, content: ContentBlock[] } }`
where `content` blocks include `{ type: 'text', text }`. The committed event
envelope is `{ type, seq, time, data, surfaceOp?, sourceEventSeqs?, ignorable? }`.

---

# Q4. Theme: CSS variables and the dark switch

## The switch

- Dark mode: `<body data-ds-dark-theme>` **presence** (empty string value)
  toggles dark; light removes the attribute.
  `layout-client.js:505` (`const DARK_ATTRIBUTE = 'data-ds-dark-theme'`) and
  `:551-554` (`body.setAttribute(DARK_ATTRIBUTE, '')` / `removeAttribute`).
- Theme source on the document element:
  `html[data-ds-theme-source="system" | "light" | "dark"]`
  (`layout-client.js:515`, `:551`).
- Other useful root attributes: `html[data-platform="darwin"]`, `[data-fullscreen]`,
  `[data-sidebar-collapsed]`, `[data-windows-titlebar]`.
- The actual token values live in a stylesheet injected by the theme package
  (`ui-theme-client.js:1413` `design_platform_css_default` defines
  `body{--dsw-...}` and `body[data-ds-dark-theme]{--dsw-...}`), so canvas
  colors must be resolved with `getComputedStyle(el).getPropertyValue('--dsw-...')`,
  not from the JS snapshot.

## `ctx.theme` service (optional, for reacting to switches)

`ui-theme` does `ctx.provide('theme', new ThemeRuntime(...))`
(`ui-theme-client.js:2029`). Any plugin that lists `'theme'` in `inject` gets:

```js
ctx.theme.getTheme()
// { preference: 'system'|'light'|'dark',
//   fontSizes: {text,code,terminal}, fontFamilies: {...},
//   active: { id, colorScheme: 'light'|'dark', tokens: {...} },  // tokens often {}
//   themes: [...], revision: number }
ctx.on('theme/change', (snapshot) => { /* re-resolve colors */ })
```

Prefer `MutationObserver` on `document.body` attributes + `getComputedStyle`
(the contract's plan) — it works even without injecting the theme service and
also catches the initial paint. `theme/change` is the clean notification channel
when you do inject it.

## Tokens a plugin should use

Surfaces:

| purpose | variable (fallback in parentheses) |
|---|---|
| app/panel background | `--dsw-alias-bg-base` |
| raised surface (cards) | `--dsw-alias-bg-layer-1` |
| nested surface | `--dsw-alias-bg-layer-2`, `--dsw-alias-bg-layer-3` |
| overlay/popover | `--dsw-alias-bg-overlay`, `--dsw-specific-menu`, `--dsw-menu-surface-fill` |
| sidebar fill | `--dsw-specific-sidebar-fill` |
| bubble / input | `--dsw-specific-bubble`, `--dsw-specific-bubble-highlight`, `--dsw-specific-input-major` |
| card fill/stroke (settings-style) | `--dsw-alias-settings-card-fill`, `--dsw-alias-settings-card-stroke` |
| selected docs | `--dsw-alias-bg-document-selection` |

Text:

| purpose | variable |
|---|---|
| primary | `--dsw-alias-label-primary` |
| secondary | `--dsw-alias-label-secondary` |
| tertiary/caption | `--dsw-alias-label-tertiary`, `--dsw-alias-label-caption` |
| dimmed | `--dsw-alias-label-dimmed` |
| inverted | `--dsw-alias-label-primary-inverted` |
| link | `--dsw-alias-link` |

Borders / elevation / shape:

`--dsw-alias-border-l1` (subtle), `--dsw-alias-border-l2`, `--dsw-alias-border-l3`,
`--dsw-alias-border-l4`; `--dsw-elevation-stroke`, `--dsw-elevation-panel`,
`--dsw-elevation-prominent`, `--dsw-elevation-soft`, `--dsw-elevation-stroke-color`;
`--dsw-radius-xs|sm|md|lg|xl|panel`; `--dsw-focus-ring-color`, `--dsw-focus-ring-width`.

Accent / state:

| purpose | variable |
|---|---|
| brand/accent | `--dsw-alias-brand-primary`, `--dsw-alias-brand-text`, `--dsw-alias-state-business-primary`, `--dsw-alias-state-business-tertiary` |
| success / ok | `--dsw-alias-state-success-primary`, `-secondary`, `-tertiary` |
| warning | `--dsw-alias-state-warn-primary`, `-secondary`, `-tertiary`, `--dsw-alias-state-warn-label` |
| error | `--dsw-alias-state-error-primary`, `-secondary` |
| idle/inactive | `--dsw-alias-state-idle-primary` |
| interactive hover | `--dsw-alias-interactive-bg-hover`, `-active`, `-hover-accent`, `-hover-danger` |
| buttons | `--dsw-alias-button-primary-fill`, `-primary-hover`, `-elevated-fill`, `-floating-fill`, `-floating-hover`, `-ghost-active-fill`, `-ghost-active-border` |
| scrollbars | `--dsw-alias-scrollbar-bg-l1|l2`, `--dsw-alias-scrollbar-hover-l1|l2` |

Static (mode-independent) palette for the pixel art if CSS vars are not enough:
`--dsw-static-neutral-bluish-*`, `--dsw-static-blue-*`, `--dsw-static-deepseek-*`,
`--dsw-static-green-*`, `--dsw-static-red-*`, `--dsw-static-amber-*`
(full 400+ name list is in `ui-theme-client.js:1413`).

Fonts: `--dsw-font-family`, `--ds-font-family-code`, and the `--dsw-font-*`
shorthand/slot families (`--dsw-font-s-14`, `--dsw-font-xxs-12`, ...).

Suggested `theme` object defaults for the canvas (resolve each with
`getComputedStyle`, then fall back): `bg=--dsw-alias-bg-base`,
`floor=--dsw-alias-bg-layer-2`, `wall=--dsw-alias-bg-overlay`,
`desk=--dsw-alias-bg-layer-1`, `text=--dsw-alias-label-primary`,
`textDim=--dsw-alias-label-tertiary`, `accent=--dsw-alias-state-business-primary`,
`ok=--dsw-alias-state-success-primary`, `warn=--dsw-alias-state-warn-primary`,
`err=--dsw-alias-state-error-primary`, `selection=--dsw-alias-bg-document-selection`,
`border=--dsw-alias-border-l2`.

## Plugin CSS injection

Bundles own their styles: inject a `<style>` element during the **factory body**
(not at script top level) and the module loader claims it and tags the owner, so
HMR can remove it (`client-modules README`: "claim and inventory the <style>
tags a factory injected"). The contract's approach (`O.officeCss` string injected
by `client-entry.js`) is exactly right; add `data-plugin`-free tags inside the
factory and keep an idempotence guard (`if (!document.querySelector('style[data-dsh-office]'))`).
No external CSS asset is needed (and `dsh.client` has no CSS entry point).

---

# Q5. Locale: `ctx.locale.register` / `bind`

Service: `ctx.provide('locale', locale)` (`client-locale-client.js:1518-1545`),
implemented by `LocaleRuntime`.

## Signatures

```js
// register either a locale map or one locale:
const dispose = ctx.locale.register('office', { ru, en })
const dispose2 = ctx.locale.register('office', 'ru', ruDict)   // 3-arg form
// dictionaries are flat { key: string } records; ids must match
// /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/ (BCP 47 style)
// duplicate (namespace, locale) throws; returns a disposer that removes those dicts
```

`client-locale-client.js:1387-1412`. The shipped Russian language pack
(`@goodandready/dsh-russian-lang`, installed in this machine's desktop profile)
uses exactly this 3-arg form: `ctx.locale.register(ns, 'ru', RU[ns])`.

```js
const t = ctx.locale.bind('office')     // (key, params?) => string
t('chat.fromTo', { from: 'A', to: 'B' }) // {name} placeholders replaced
```

`client-locale-client.js:1414-1435`. Lookup order: active locale's declared
fallback chain (e.g. `ru` → `en`) in the namespace, then the same chain in the
shared `common` namespace, then the raw key. Bind results are cached per
namespace (identity-stable within a revision) — and the renderer's slot `t` seat
mints a fresh `t` per namespace per locale revision so memoized components
re-render on switch.

## Is `ru` accepted?

Yes. Built-ins are `zh`/`en` (`client-locale-client.js:919-920`,
`BUILT_IN_LOCALES` `:1148`); any additional language must be added by a language
pack through `ctx.locale.addLanguage({ id: 'ru', label: 'Русский', fallback: 'en' })`
(`client-locale-client.js:1297-1330`) — the installed Russian pack does that
(`.../dsh-russian-lang/lib/client.js:697`). Registering `{ ru, en }` from a
plugin is safe even if the pack is absent: the catalog simply has no `ru`, so
`ru` dicts are inert and lookups fall back to `en`.

## Reading the current locale / reacting

```js
ctx.locale.getLocale()      // alias getSnapshot(): { active, locales, revision }
ctx.locale.subscribe(fn)    // uSES-friendly (revision changes on switch AND on dict registration)
ctx.on('locale/change', (snapshot) => {})  // only on active-locale switch
```

Slot registration `locale: NS` is the preferred way to get `t` inside a
component: the renderer binds `ctx.locale.bind(NS)` and re-renders outlets on
revision changes (`renderer-client.js:531-548`).

For "plain localized text" in package metadata, `ctx.locale.resolveText(text)`
accepts a string or `{ en, zh, ru, ... }` map.

---

# Q6. Opening a session / teammate conversation

`ctx.uiWorkspace.openSession(target)` (`ui-workspace-client.js:1471-1473`) →
`replaceMain(target, ..., 'reveal')` → `ctx.sessions.retain(target, { source: 'mainView' })`,
updates the selection store, then `ctx.layout.selectPanel(null)` (returns the
center column to the conversation). Target shapes:

```js
ctx.uiWorkspace.openSession(sessionId)                       // regular session
ctx.uiWorkspace.openSession({                                // teammate (continuable child)
  parentSessionId,        // lead session id
  childSessionId,         // teammate session id
  mode: 'continuable',    // the address mode the app uses for Agent Teams
})
```

Exact shipped call (`agent-team-client.js:478-492`):

```js
if (childSessionId === parentSessionId) { ctx.uiWorkspace.openSession(parentSessionId); return }
ctx.uiWorkspace.openSession({ parentSessionId, childSessionId, mode: 'continuable' })
```

Related calls: `ctx.uiWorkspace.openWorkspace(workspaceId, beforeOpen?, options?)`,
`ctx.uiWorkspace.startSession(workspaceId?, { agentPreset?, prompt?, ... }?)`.
Requires `'uiWorkspace'` in the plugin `inject` list.

---

# Q7. Local install / enable flow

Verified end-to-end with a temp home and a real package (see
[`install-flow.md`](install-flow.md) for exact commands and captured output).
Summary: **`dsh plugin --profile <name> add link:/abs/path` is the whole install
for a bundle-shaped local plugin**; it runs pnpm, saves a `link:` dependency,
and appends the package to `dsh.profile.bundles` in the profile's `package.json`
(the bundle patch then supplies the loader row automatically). Re-launch (or
HMR recomposition) is what makes it run.

Key facts (source: `@deepseek-ai/dsh-plugin-manager/README.md`,
`@deepseek-ai/dsh-app-boot/README.md`, `@deepseek-ai/dsh-hmr/README.md`, plus the
observed CLI behavior):

- A package is a *bundle* when its `package.json` has
  `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`. Bundle patches are
  layered in `dsh.profile.bundles` order; a profile's own
  `cordis.patch.yml` comes last and can override/disable rows.
- `dsh plugin --profile <name> <pnpm args>` forwards to the bundled pnpm **inside
  the profile directory**; for `add`/`remove` the DSH launcher additionally
  maintains `dsh.profile.bundles` (add appends the new bundle at the end and
  enables it; remove deselects it).
- Local path specs: use `link:<abs dir>` for a dev checkout (symlink; source
  edits visible immediately, peers are *not* resolved from the target — pnpm
  warns) or `file:<abs dir>` for a copied install (peers resolved, needs
  reinstall after changes). `dsh plugin` accepts both.
- Explicit row control without a bundle: add
  `- insert: [{ id: <row-id>, name: '<package>' }]` to the profile's
  `cordis.patch.yml` (this is what the probe uses too) and make sure the package
  is resolvable under `profiles/<name>/node_modules/`.
- Restart/HMR: web/desktop app profiles run HMR with profile configuration
  reloads enabled (`dsh-base` patch comment: "Profile configuration reloads by
  default; module roots are opt-in", `root: []`). A changed
  `dsh.profile.bundles` list or a profile-patch edit recomposes the loader live
  and the open page follows the module graph (`dsh-client-modules` README:
  "An open Web page follows the Host's complete module graph through the HMR
  transport. Enabling an ordinary plugin adds its Loader entry"). Headless/ACP
  profiles are startup-only templates → restart needed. When in doubt, restart
  the app: the plugin-manager reports `restart-required` with
  `restartReason: no-hmr | package-moved | <pending module>` in the cases it
  cannot hot-apply.
- A linked package's **file edits** are not watched by default (`root: []`);
  the rebuilt file is picked up at the next recomposition (e.g. profile patch /
  bundles-list change, Plugins page action) or app restart.

The exact file changes for `~/.dsh/profiles/desktop` and rollback are in
[`install-flow.md`](install-flow.md).

---

# Q8. `dsh.client` manifest + ModuleLoader bundle format

## package.json (minimal, dual-half web plugin)

```json
{
  "name": "dsh-agent-office",
  "version": "0.1.0",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": { "default": "./lib/index.js" },
    "./client": { "default": "./lib/client.js" },
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web" }
  }
}
```

Validation rules (host half `client-modules-index.host.js`):

- `parseDshClient` (`:62-87`): `dsh.client` must be an object; **`platform` must be
  a string**; optional `inject: string[]`, `external: string[]`,
  `immediately: boolean`. `platform` must equal exactly `'web'` to be a client
  package (`resolveMeta` `:720-760`).
- `exports["./client"]` must exist as a string or `{ default: string }`
  (`clientExportOf` `:172-185`), otherwise boot fails with
  "declares dsh.client but exports no './client' bundle".
- The client path is resolved relative to the package root and read at boot; a
  missing file fails composition loudly (`MissingClientBundleError`).
- `dsh.client.inject` / `dsh.client.external` are **module-arrival ordering
  metadata only** — they are not Cordis services and do not sequence `apply`.
  `external` names static-require targets (platform seeds such as `react`, or
  other plugin packages); `inject` names plugin packages whose bundle must
  arrive first (`client-modules-client.js:783-792`). Neither is needed when the
  bundle only `require`s platform seeds (`react`, `react-dom`,
  `react/jsx-runtime`, `@deepseek-ai/cordis`, `@deepseek-ai/dsh-client-store`,
  `@deepseek-ai/dsh-client-ui-slots`, `@deepseek-ai/dsh-client-ui-primitives`,
  `@tanstack/react-virtual`, ... — the static table).
- `dsh.client.immediately: true` is for bootstrap/early rows (used by
  `dsh-client-modules` and `dsh-client-locale`); ordinary panels leave it off.

## Bundle format (`lib/client.js`)

The bundle is a classic script registering a lazy CJS factory; it must not use
top-level `import`/`export`. Real bundles all start with:

```js
window.__ModuleLoader__.load({
  id: 'dsh-agent-office',              // MUST equal the package name (boot graph row id)
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    let react = require('react');      // static-table module

    // ...all module-body side effects, including <style> injection, live here...

    function apply(ctx) { /* register slots, locale, provideRoot, ... */ }
    const inject = ['sessions', 'slots', 'locale', 'layout', 'uiWorkspace']

    exports.apply = apply;
    exports.inject = inject;           // Cordis service dependencies of the plugin
    return module.exports;
  },
});
```

- Executing the script only registers the factory; the factory runs on first
  import/materialization, memoized. `exports` is the plugin object Cordis
  consumes: `apply(ctx)` + `inject: string[]` (or `Config`, `name`, etc., all
  optional).
- `require()` may only reach the static table or boot-graph rows. Require cycles
  throw. Dynamic `import()` in source compiles to `require.async()`, which needs
  a compiler-generated sibling chunk (not hand-written).
- `<style>` tags inserted while the factory runs are claimed and owned by the
  bundle (removed by HMR on disable/replacement). Keep them idempotent.
- Hand-written bundles are served verbatim: the host reads the file and serves
  it at `plugins/??<package>/client.js&rev=<hash>`; there is no build step
  required by DSH itself (a build is only needed if the source uses TS/JSX/ESM
  modules).

## Boot graph wire (what the page receives)

`window.__DSH_BOOT__ = { rev, release: {version, commit}, entries: [{ id, url, rev, inject?, external?, immediately? }], batches: [{ phase: 'bootstrap'|'application', url, rev, entries: string[] }] }`
(`client-modules-index.host.js:400-425`, `:460-505`; parser
`client-modules-client.js:100-190`). A plugin appears as one `entries` row plus
its id inside one batch's `entries` array; the batch URL is a combo
(`plugins/??a/client.js,b/client.js&rev=...`). Verified for the probe:
`{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=b71a725ac989"}`
in the `application` batch, HTTP 200 both for the single row and the combo.

---

# Q9 (bonus, asked by Lead). Host projection registration — verified

`@deepseek-ai/dsh-session-projection` (`session-projection-index.host.js`):

- Service name is exactly **`sessionProjections`** (`super(ctx, 'sessionProjections')`
  `:48`); a functional plugin declares `inject: ['sessionProjections']` and gets
  it as a ready Cordis service (`README.md`: "A domain that requires projected
  state declares `sessionProjections` as a Cordis service dependency"). The
  built-in Agent Teams service injects the same name
  (`@deepseek-ai/dsh-experimental-agent-team/lib/index.js:1435`).
- `register(definition)` is public (`:68-105`); it validates only
  `stateVersion` (must be a non-negative safe integer) and duplicate-key version
  conflicts; returns a disposer. Registering classes/definitions of the same key
  + version share one cell set (refcounted). Registration is applied on the
  registry's own fiber, so keep it inside your plugin's `ctx.effect(() => ...)`.
- Definition shape:

  ```js
  {
    key: 'agentOffice',
    stateVersion: 1,
    stateSchema: <{ parse(value) }>,     // used when restoring persisted checkpoints
    init: (header, inheritedEventCount) => state,
    apply: (state, event) => nextState,  // sync; same reference when unrelated
    wire: {
      viewSchema: <{ parse(value) }>,    // used on every published/read view
      view: (state) => plainJson,        // cached/compared by Object.is
    },
  }
  ```
- **Only `.parse(value)` is ever called** on both schemas
  (`stateSchema.parse` at `:254`/`:296`, `wire.viewSchema.parse` at `:258`,
  `:304`, `:421`, `:432`). No `.safeParse`, no JSON-Schema validation, no
  registration-time schema check. `{ parse: (v) => v }` is accepted (identity);
  use real zod/schemastery schemas in production to catch contract drift, but
  `{ parse }` is enough.
- **Every committed event reaches every registered unit — no event-type
  allowlist.** The drive subscribes `ctx.on('session/event', ...)` once and
  calls `def.apply(cell.state, event)` for every committed event
  (`:60-66`, `drive()` `:401-427`). There is no filtering before `apply`; the
  unit itself must ignore unrelated types and return the same state reference.
  Payload the unit receives is the full committed envelope
  `{ type, seq, time, data }` — exactly the `team/message/queued` shape Lead
  described (`team` events are in `KNOWN_SESSION_EVENT_TYPES`,
  `known-event-types.host.js:48`).
- **Nothing to register on the wire side.** Every registered unit that declares
  `wire` becomes client-visible automatically:
  - `wire.view(state)` + `viewSchema.parse` run on each published change;
  - host control stream baseline calls `ctx.sessionProjections.snapshot(session)`
    for every attached session and broadcasts `{type:'baseline', value:{projections}}`
    plus live `{type:'projection', sessionId, key, value, seq}` frames for every
    key (`session-controller-control.host.js:8-55`);
  - the client list RPC path returns the same values
    (host `@deepseek-ai/dsh-api-session-controller/lib/types/index.js:623-632`; client pull path `api-session-controller-client.js:3177-3225`).
  Client-side they land in `projectionsBySession[sessionId].values[key]` (Q3).
- Caveats: the unit table is process-wide, so `agentOffice` will exist (as
  `{messages: [], dropped: 0}`) on **every** session snapshot; the client must
  pick the session that actually carries data. State must be plain JSON
  (checkpoints `structuredClone` it). Persisted-log reads reject *unknown*
  event types unless the event has `ignorable: true` — do not invent event types
  for the office projection; fold the existing `team/*` events (and
  `user/message`/`assistant/message` if text is ever needed).

Verified live: the probe host half registered the definition in a headless
`dsh web` boot and the log line
`[dsh-agent-office/probe] host half active: agentOffice projection registered`
appeared with no activation failure (see `install-flow.md`).

---

# Gotchas (the ones that actually bite)

1. **`ctx.slots.register` before declaration throws.** Always wrap in
   `ctx.slots.inject('<slot>', ...)`. For `main` + `sidebar.panellist` this is
   always necessary because owner plugins activate independently (and
   `dsh.client.inject` does *not* sequence apply).
2. **A root-scope `main` panel gets no `sessionId`.** The standard props are
   only `useSessions/useSessionStatus/usePanelInfo/useWorkspaces/...` plus `t`.
   Discover the team session from stores (Q3) or add a `session-maybe` child if
   you truly need session scopes.
3. **`id` of `sidebar.panellist` must equal the `main` `key`.** `layout.selectPanel`
   throws `main panel "<id>" is not registered` otherwise; the sidebar row would
   be a dead button.
4. **A keyed `main` registration requires `key`; a list `sidebar.panellist`
   requires `id`; duplicates at the same priority throw.** Registering the same
   key twice at priority 0 (e.g. hot-reload leftovers) is an error — always
   return the disposer from the `slots.inject` callback.
5. **`locale: NS` without a locale face throws the whole entry.** If you pass
   `locale` on a registration, `t` is delivered; the renderer throws
   `entry declares locale namespace '<NS>' but no locale face is installed` if
   the locale plugin is missing. In the shipped web app the face always exists.
6. **CSS-variable values are not in the JS theme snapshot.** `ctx.theme.getTheme()`
   gives identity/preference and (usually empty) `tokens`; the real `--dsw-*`
   values are on `<body>` via stylesheet. Resolve with `getComputedStyle`.
7. **Message-heavy projections: return the same state reference for unrelated
   events** and keep `wire.view` reference-stable for resends that did not change
   the visible data (`Object.is` gates on both). Otherwise every session event
   re-publishes the whole office view.
8. **Out-of-repo custom session event types need `ignorable: true`** or the
   persistence read path refuses the log. The office plugin should fold existing
   `team/*` events instead of inventing types.
9. **`ctx.sessions.list` is coarse.** Every projection/status/list change mints
   a new list snapshot; a plain `subscribe` + `getSnapshot` in a React effect
   re-renders the office panel on unrelated session changes — selectors or a
   revision check (`revision` in `deriveOfficeState` cancels the diff cost) keep
   it cheap.
10. **Teammate projections are optional**; treat
    `projectionsBySession[member.id]` as possibly absent and rely on
    `byId[id].running` / `useSessionStatus` for member status.
11. **`require` in the client bundle is not Node's require.** Only platform
    seeds and boot-graph rows resolve; anything else throws
    `require("<spec>") missed the module table`. Add the package to
    `dsh.client.external` if you genuinely require another plugin package.
12. **Linked local package + peers:** `link:` does not resolve the target's
    peerDependencies (pnpm warns); fine for a `ctx`-only plugin, use `file:` if
    you import `@deepseek-ai/cordis` types at runtime.
13. **HMR `root: []`:** editing `lib/client.js`/`lib/index.js` of a linked plugin
    does not hot-reload by itself; trigger a recomposition or restart, and the
    browser gets a new bundle revision (mtime/size based) live.

---

# Appendix — commands used

```bash
NODE=~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node
CLI="/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
ELECTRON_RUN_AS_NODE=1 "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  --expose-internals "$CLI" ...
# help / config
... --help
... --profile web --dump-config
... plugin --profile web --help
# install proof (temp home, never the user profile)
DSH_HOME=/tmp/dshtest-scout2 ... plugin --profile web add link:/abs/path/probe
DSH_HOME=/tmp/dshtest-scout2 ... --profile web --port 52432 --host 127.0.0.1 --no-open
curl -sL -c c.txt -b c.txt 'http://127.0.0.1:52432/?token=<token>'
curl -s -b c.txt 'http://127.0.0.1:52432/plugins/??dsh-agent-office/client.js&rev=<rev>'
DSH_HOME=/tmp/dshtest-scout2 ... plugin --profile web remove dsh-agent-office
```
