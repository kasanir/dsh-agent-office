# Independent review — dsh-agent-office integration (task-5, Phase 1)

Reviewer: api-scout. Scope: `src/client-entry.js`, `src/host-projection.js`,
`lib/index.js`, `build.mjs`, `install.sh`, `tools/boot-check.mjs`, plus the facts
established in [`api-notes.md`](api-notes.md) for the packaged DSH 0.2.1-rc.3
(`buildTeamProjection`, slot registry, projection registry, client-modules).

**Snapshot.** Phase-1 review read the files at 2026-10-30 ~19:37–19:42 local
(Lead was editing concurrently; `install.sh`, `lib/index.js`,
`tools/boot-check.mjs` changed at 19:40 mid-review). **Follow-up round: all
Lead fixes re-reviewed at ~19:46–19:50 local** — every original finding below is
now annotated with its current status; the fixes were independently verified by
re-reading the current bytes, by re-running the fake-store harnesses against a
fresh build of the current sources, and by re-running `tools/boot-check.mjs`
(10/10). No Lead-owned file was modified. All experiments used `/tmp` copies and
`DSH_HOME` under `/tmp`; port 0; the user profile and port 51821 were never
touched.

## Verdict table

> **Status after Phase 11 (~22:11, 2026-11-01): ACCEPTED / SHIP-READY — the
> fit-zoom name-tag build is the definitive artifact for the user's next restart.
> `lib/client.js` = 433,085 bytes, sha256 `d1e6705b…`, boot graph rev
> `c787b23fac84`; served bundle HTTP 200 (433,158 bytes = raw + 73-byte
> source-map trailer), no host activation diagnostics, 82/82 tests, fresh
> `node build.mjs` reproduces the bundle byte-for-byte. All blockers and medium
> findings fixed (incl. N13); only nits remain.**
> Evidence: [§ Follow-up verification](#follow-up-verification--all-fixes-confirmed),
> [§ Phase 2](#phase-2--real-boot-proof) (superseded),
> [§ Phase 3](#phase-3--final-artifact-re-pin-after-polish) (superseded),
> [§ Phase 4](#phase-4--final-artifact-re-pin-after-seated-pose-fixes) (superseded),
> [§ Phase 5](#phase-5--final-artifact-re-pin-walk-directions-chairs-monitors) (superseded),
> [§ Phase 6](#phase-6--final-artifact-re-pin-v2-upgrade-art--a--interactions) (superseded),
> [§ Phase 7](#phase-7--final-artifact-re-pin-seat-reach-fix) (superseded),
> [§ Phase 8](#phase-8--final-artifact-re-pin-polish-pass-lean-hands-chair-roll-pacing) (superseded),
> [§ Phase 9](#phase-9--final-artifact-re-pin-batch-1-p0-scene-contrastlabelsboard--ui-contrastpalettesync) (superseded),
> [§ Phase 10](#phase-10--final-artifact-re-pin-batch-2-no-pendant-lamps-z-ordercache-window-light-monitor-apps-board-lanes) (superseded) and
> [§ Phase 11 — final artifact re-pin](#phase-11--final-artifact-re-pin-fit-zoom-name-tags).

| File | Verdict | Original findings | Current status |
|---|---|---|---|
| `lib/index.js` | **PASS** | B1 blocker, M1 medium | B1 ✅ fixed (default export removed, `lib/index.js:20-30`), M1 ✅ fixed (`ctx.effect` wrapper at :25-28) |
| `src/client-entry.js` | **PASS** | M4, M5, M6, nits | M4 ✅ (`hasRealTeam` at :46-52, selection authoritative at :54), M5 ✅ (`useEffect(..., [t])` + `lastStateRef` repaint), M6 ✅ (`openAgentSession(agentId, leadSessionId)` + `subagentAddress` fallback); `layout` removed from inject (N1 ✅) — nits N2–N3 remain |
| `src/host-projection.js` | **PASS** | nits only (N4–N6) | unchanged, behaviour verified unit-level; nits remain |
| `build.mjs` | **PASS** | — | definitive final artifact (Phase 11): `node build.mjs` from current `src/` reproduces the pinned 433,085 B bundle byte-for-byte (sha `d1e6705b…`), `node --check` OK, single loader id, `exports.apply`/`inject` present |
| `install.sh` | **PASS** | M3, M7, N13, N11 | M3 ✅, M7 ✅, **N13 ✅ fixed & re-verified** (Phase 2 end-to-end; unchanged behaviour re-smoke-tested in Phase 4 with the updated 8,089 B script: manual→primary `exit 0 / composition OK / rows 1 / patch []`, uninstall `exit 0 / rows 0 / patch []`). N11 ✅: `manual_install` now refuses the reverse mix, and `verify_composition` falls back to on-disk checks for the app-managed Desktop profile (CLI composition reads are refused there). |
| `tools/boot-check.mjs` | **PASS** | B2 | B2 ✅ fixed: full child stdout+stderr buffered (`webOutput`), hard failure on `/did not activate|failed to apply|cannot get property|agent-office…Error/`; independently reproduced **10 passed, 0 failed** on the real bundle. N14 ✅ (now prints `Buffer.byteLength`, i.e. real bytes) |
| `package.json` / `cordis.patch.yml` | **PASS** | — | N7 ✅ (`README.md` now exists, 13,063 B) |

---

## B1 — BLOCKER: `lib/index.js:27` `export default apply` drops the cordis `inject`

**STATUS: ✅ FIXED (verified).** Current `lib/index.js:20-30` has no default
export; it keeps named `export function apply` / `export const inject` / `name`.
Re-read at 19:46 and independently booted (see follow-up verification).

`lib/index.js` exports **both** `export function apply` and `export default apply`.
The Loader normalizes module exports before mounting
(`@deepseek-ai/cordis-plugin-loader/lib/index.js:667-673`):

```js
unwrapExports(exports) {
  if (isNullable(exports)) return exports;
  exports = exports.default ?? exports;      // <-- our default wins
  if (!exports.__esModule) return exports;
  return exports.default ?? exports;
}
```

So the plugin object becomes the **bare `apply` function**, and the
`export const inject = ['sessionProjections']` declaration is gone. Cordis then
throws when `apply` touches the service:

```
$ DSH_HOME=<temp> dsh web --port 0 --host 127.0.0.1 --no-open
dsh web: http://127.0.0.1:…/?token=…
dsh: warning: 1 entry did not activate
agent-office (dsh-agent-office): Error: cannot get property "sessionProjections" without inject
    at new apply (…/dsh-agent-office/lib/index.js:23:7)
```

(Reproduced with the current `lib/index.js` bytes; transcript in
`/tmp/office-hostprobe.log`, temp home `/tmp/office-hostprobe-*`.)

Effect in production: the app still boots, but the `agentOffice` projection is
never registered → the office panel has no chat, and `dsh web` logs the warning.

Also note `ctx.logger?.info?.()` at `lib/index.js:24` is **not visible** in
`dsh web` stdout/stderr (default export level filters it; no `logs/` dir was
created). Do not use it as the Phase-2 activation proof.

### Minimal fix (verified)

Delete line 27 (`export default apply;`). Keep only the named exports
(`apply`, `inject`, `name`) — this is what shipped host plugins do
(`@deepseek-ai/dsh-web-app/lib/index.js` exports `{ Config, apply, inject, … }`
and no default).

Verified: copied the current `lib/index.js` to `/tmp/reviewprobe`, removed the
default export (and applied M1), booted a temp profile with a stub client bundle —
log is clean, no activation warnings:

```
dsh web: http://127.0.0.1:59141/?token=…
```

---

## B2 — `tools/boot-check.mjs` can report "all passed" while the host half is dead

**STATUS: ✅ FIXED (verified).** Current `boot-check.mjs:33-34,175-188,215-224`
buffers every child stdout/stderr byte into `webOutput` and fails the run on
`/did not activate|failed to apply|cannot get property|agent-office[^\n]*Error/`.
The activation-log line is a soft `warn` (it is normally filtered, as noted);
the hard diagnostics assertion is what prevents a false green. Independently
re-ran the checker: 10 passed, 0 failed.

`waitForUrl` (`boot-check.mjs:105-124`) only scrapes stdout+stderr for the URL;
after the URL arrives nothing ever inspects the child's diagnostics. A host
plugin that fails to activate is a **warning**, not a fatal error: `/tmp/office-hostprobe.log`
shows the URL printed *and* `dsh: warning: 1 entry did not activate … cannot get
property "sessionProjections" without inject`, and the process kept serving.
With a valid client bundle, every current check (compose / graph / bundle /
panel ids) would pass, giving a false green.

This is exactly the class of bug B1 would hide from Phase 2.

### Minimal fix

Keep an accumulating `webOutput` buffer (stdout+stderr) for the web child, then
after the bundle check assert it contains no activation failure, e.g.:

```js
if (/did not activate|did not import|failed to apply|exception while loading/i.test(webOutput)
    || /agent-office\b.*\b(Error|failed)/i.test(webOutput)) {
  bad('boot', 'host plugin diagnostics are not clean');
} else ok('boot', 'host plugin diagnostics clean');
```

Also (small) `waitForUrl` leaks its `proc.stderr.on('data')` listener after
resolving, and `--keep`-less failure deletes the home that the diagnostics path
points at; consider always keeping the home on failure.

---

## M1 — `lib/index.js:23`: projection registration is not owned by the plugin fiber

**STATUS: ✅ FIXED (verified).** Current `lib/index.js:25-28` wraps
`register()` in `ctx.effect(..., 'dsh-agent-office: session projection')`, so the
unit (and its cells) unload with the plugin fiber/HMR reload; the comment now
states this correctly.

`ctx.sessionProjections.register(def)` creates its effect on the **registry's**
context, not the caller's (`@deepseek-ai/dsh-session-projection/lib/index.js:82`:
`return this.ctx.effect(function* () { … }.bind(this), 'sessionProjections.register()')`).
The returned disposer is the only way to unload it, and `lib/index.js` discards
it (the comment at :21-22 is incorrect). Consequences:

- HMR reload / plugin disable leaves the registration alive (`refs` grows on each
  reload; cells stay).
- If `stateVersion` is ever bumped during development, the reload **throws**
  `session projection "agentOffice" is already registered at stateVersion 1;
  refusing to share it with stateVersion 2` because the leaked v1 registration is
  still present (`register()` reuses the key until `refs` hits 0).

### Minimal fix (one line, verified compiling + clean boot)

```js
ctx.effect(
  () => ctx.sessionProjections.register(createOfficeProjectionDefinition()),
  'dsh-agent-office: projection',
);
```

(`register()` wraps the effect, `ctx.effect` wraps the disposer — the standard
double-wrap used by `@deepseek-ai/dsh-experimental-agent-team/lib/index.js:1474`.)

---

## M4 — `src/client-entry.js:41-64` fallback scan picks Sessions without a team

**STATUS: ✅ FIXED (verified with 7/7 scenarios).** Current
`client-entry.js:41-63`: fallback candidate requires
`members.length > 1 || tasks.length > 0` (`hasRealTeam`), while an explicit
selection stays authoritative when its projection is attached. Re-ran the
fake-store component harness against a fresh build of the current sources: a
plain chat Session is no longer selected when a real team exists (S1/S3/S9 now
resolve the team), an explicit lead-only selection still renders the lead-only
office (S6), teammate selection resolves the parent team (S7), and an empty
selection with only lead-only Sessions yields no team/empty state (S8) — all
pass. Residual product nuance: with an explicit *non-team* selection the office
deliberately shows that Session's lead-only view instead of scanning for a team.


`hasTeam()` (line 43) tests **presence** of `values.agentTeam`. But `agentTeam` is
a process-wide client-visible projection: the host snapshot carries it for
**every attached Session**, and its wire view always contains a synthetic lead
member, even for empty state
(`@deepseek-ai/dsh-experimental-agent-team/lib/index.js:684-697`:
`buildTeamProjection` starts with `members = [{ id: state.id, name: 'lead', role:
'lead', phase: 'active' }]`). Therefore `hasTeam(id)` is true for every Session
with a projection store, and the fallback scan can select a plain chat Session
rather than the real team.

Empirical, with the built bundle driven against fake stores
(`/tmp/office-component-check.mjs`; captured `deriveOfficeState` input):

```
[S3 fallback: real team first, newer plain second]
  chosen leadSessionId: sess-plain        <-- wrong: 1 synthetic lead, tasks 0
  team members: sess-plain:lead | tasks: 0
[S1 fallback: plain session listed first, real team second]
  chosen leadSessionId: sess-team         <-- only because it was `running`
[S2 selection on real team session]       -> sess-team (correct)
[S4 selection on teammate]                -> parent lead (correct)
```

The explicit-selection paths (S2/S4) are correct; the empty-selection fallback
can show a wrong/empty office even when a team exists (e.g. after a reload whose
persisted selection was cleared, or when no turn is running and another Session
is newer).

### Minimal fix

```js
const teamOf = (sessionId) => listSnapshot?.projectionsBySession?.[sessionId]?.values?.agentTeam;
const hasRealTeam = (sessionId) => {
  const team = teamOf(sessionId);
  if (team === undefined) return false;
  return (Array.isArray(team.members) && team.members.length > 1)
      || (Array.isArray(team.tasks) && team.tasks.length > 0);
};
```

- explicit selection (resolved through `subagentAddress`) stays authoritative —
  a lead-only Session legitimately shows the "no teammates yet" office;
- the fallback scan should use `hasRealTeam`, not presence.

---

## M5 — `src/client-entry.js:236-247` captures `t` once; language switch leaves stale copy

**STATUS: ✅ FIXED (verified by inspection).** Mount effect is now
`useEffect(..., [t])` and the freshly created app is repainted from
`lastStateRef.current`; a locale switch recreates the panel (transient scene
state is rebuilt from the last derived state) instead of leaving stale copy.

The React host is created once (`React.useEffect(..., [])`) and `createOfficeApp`
captures `t` (`office-app.js:298-304` builds its translate function from
`options.t`). The renderer mints a new `t` on every locale revision, and
`OfficePage` re-renders on that prop change, but the app is not recreated, so the
whole office UI (header, tabs, empty state, controls) stays in the old language
until the panel is remounted. Minimal fix: `}, [t])` on the mount effect (cheap:
panel state is transient), or expose `app.setTranslate(t)` and call it in an
effect.

## M6 — `src/client-entry.js:309-318` "open conversation" silently no-ops when selection is empty

**STATUS: ✅ FIXED (verified).** The app callback now calls
`officeContext.openAgentSession(agentId, leadIdRef.current)`; the context
resolves `leadSessionId → resolveLeadSessionId(selection) →
sessions.subagentAddress(agentId)?.parentSessionId`. Harness routing check:
teammate click → `{parentSessionId, childSessionId, mode:'continuable'}`; lead
click → plain session id; selection-empty teammate click → the
`subagentAddress` parent; unroutable id → no `openSession` call.


`openAgentSession` re-resolves the parent from `workspace.selection` at click
time. With a global panel showing, the office may have found the team through the
M4 fallback while `selection` is `{}` (fresh reload / cleared selection) — then
`resolveLeadSessionId` returns `undefined` and the click does nothing and reports
nothing. Minimal fix: pass the currently rendered `leadSessionId` into the app
(e.g. `app.update({...officeContext})` already receives it via derive input;
expose `app.setLeadSessionId` or accept `onOpenAgentSession(agentId, leadSessionId)`)
or fall back to `sessions.subagentAddress(agentId)?.parentSessionId`.

---

## M3 — `install.sh`: primary install does not clean a previous `--manual` wiring

**STATUS: ✅ FIXED (verified by inspection + re-run).** Current
`install.sh:157-161` calls `manual_remove_block` and removes the symlink before
`dsh plugin add`; the header comment still explains why. Re-ran install,
double-install (idempotent) and uninstall in a temp DSH_HOME — clean.
**Caveat: the cleanup path exposed N13 below** (comments-only patch file after
removing the manual block); with N13's one-line fix the full
manual→primary transition verifies clean and the profile stays bootable.


`install.sh:154-161` runs `dsh plugin add` without first calling
`manual_remove_block` / removing `profiles/<p>/node_modules/dsh-agent-office`.
The header comment warns "Do NOT mix the primary path with --manual: two loader
rows with id `agent-office` break profile boot", but an idempotent installer
should enforce that: run `manual_remove_block` and `rm -f` the symlink before the
primary add (and vice versa `manual_install` should refuse/warn when the package
is already a selected bundle, detectable via `dsh --dump-config`/profile
`package.json`). Minimal change: at the top of the `install)` case:

```sh
manual_remove_block
run rm -f "$PROFILE_DIR/node_modules/dsh-agent-office"
```

(Verified: primary install/uninstall are otherwise clean and idempotent —
second run keeps one dependency and one bundle entry; `--uninstall` removes
dependency, bundle selection, symlink and manual block; `--dump-config` row count
returns to 0.)

## M7 — `install.sh:92-104` `--dry-run` still edits the profile patch

**STATUS: ✅ FIXED (verified by inspection).** Current `install.sh:92-105`
guards the `awk > tmp; mv` block with `if [ "$DRY_RUN" -eq 0 ]`, so a dry-run
prints the intent and leaves the profile patch untouched.


`manual_remove_block` writes `$PATCH_FILE.tmp.$$` with `awk` and then executes
`mv "$tmp" "$PATCH_FILE"` **unconditionally** — only the `cp` goes through `run`.
So `./install.sh --dry-run --uninstall` (or `--manual-uninstall --dry-run`)
destroys the manual block while claiming to be a dry run. Minimal fix: wrap the
tmp/mv in the same `if [ "$DRY_RUN" -eq 0 ]` guard used by `manual_install`.

---

## N13 — HIGH: `manual_remove_block` leaves a non-array patch document (✅ FIXED, verified)

**STATUS: ✅ FIXED in the workspace (`install.sh`, 6,918 B, 19:49) and
re-verified end-to-end in Phase 2.** `manual_remove_block` now appends `[]` when
nothing but comments/blanks would remain (`install.sh:104-108`). Original
finding and evidence kept below for the record.

`install.sh:92-105` removes the `# >>> dsh-agent-office >>>` block but does not
restore an empty document. When the profile patch started as the shipped
template (`comments + []`) and `manual_install` stripped the `[]` line before
appending the block, the post-removal file is **comments only** → YAML parses as
`null` → app-boot rejects it:

```
Error: dsh: overlay …/profiles/web/cordis.patch.yml must be a top-level YAML array of loader patch entries
```

Reproduced with the current workspace `install.sh` in a temp DSH_HOME
(`/tmp/office-prefixev-*`, transcripts `/tmp/pre-manual.log`,
`/tmp/pre-primary.log`):

```
manual install  -> exit 0, composition OK
primary install -> pnpm add succeeds, then:
install.sh: profile composition failed after install — run ./install.sh --uninstall to roll back
exit 1
remaining cordis.patch.yml: only the 4 comment lines (no `[]`)
dsh --profile web --dump-config -> "must be a top-level YAML array of loader patch entries"
```

Impact: the exact scenario M3 was meant to make safe (`--manual` then primary
install) leaves the profile **non-bootable**; `--uninstall`/`--manual-uninstall`
on a manual-only fresh profile leave the same broken file (they do not
re-validate). The user's real desktop patch is non-empty, so it is unaffected
today, but any empty-profile install (or DSH_HOME test flow) is.

### Fix (as applied by Lead) and independent verification

`install.sh:104-108` restores the empty-array document after the block removal:

```sh
if ! grep -qE '^[^#[:space:]]' "$PATCH_FILE"; then
  printf '[]\n' >> "$PATCH_FILE"
fi
```

Re-verified in Phase 2, temp DSH_HOME, real build:

- Flow A (`--manual` → `--manual-uninstall`): both `exit 0`; patch ends with
  `[]`; `dsh --profile web --dump-config` exit 0; 0 `agent-office` rows.
- Flow B (`--manual` → primary install → `--uninstall`): manual exit 0 (1 row);
  primary exit 0 with `install.sh: composition OK`, patch `[]`, 1 row, package
  dependency `link:…/dsh-agent-office` + bundle selected; uninstall exit 0,
  0 rows, dependency/bundle removed, patch remains a valid `[]` document.

Transcripts: `/tmp/phase2-A-manual.log`, `/tmp/phase2-A-manual-uninstall.log`,
`/tmp/phase2-B1-manual.log`, `/tmp/phase2-B2-primary.log`,
`/tmp/phase2-B3-uninstall.log`.

## Nits (non-blocking)

| # | Where | What |
|---|---|---|
| N1 | `client-entry.js:164` | ✅ fixed — `OFFICE_INJECT` is now `['sessions','slots','locale','uiWorkspace']`. |
| N2 | `client-entry.js:167-177` | `useSyncExternalStore` gets fresh inline `subscribe`/`getSnapshot` arrows every render → React resubscribes the two stores on every render. Cache per-store closures in a `WeakMap` or `useRef`. |
| N3 | `client-entry.js:266-275` | `selectedSessionId: leadSessionId` — `deriveOfficeState` treats it as an *initial agent selection* (`office-data.js:488-491`), so the lead agent is highlighted by default. Probably intended, but the name/contract means "selected session"; consider `selectedAgentId: undefined` unless desired. |
| N4 | `host-projection.js:131-157` | The definition re-implements the fold inline (`:140-151`) although `applyOfficeEvent` (`:102-110`) exists; the unit tests cover the exported helper, not the definition actually registered. Drift risk — have the definition call the helper (parameterize the cap). |
| N5 | `host-projection.js:46-52` | Doc comment says tool-call-only messages "still produce a stable placeholder"; the code returns `undefined` for empty text. Align comment or behaviour. |
| N6 | `host-projection.js:74` | `data.version !== 2` silently ignores any future payload version (office silently empties). Prefer accepting `version >= 2` or dropping the guard while the stateVersion mechanism is absent. |
| N7 | `package.json:25-32` | ✅ fixed — `README.md` exists (13,063 B). |
| N8 | `build.mjs:44` | ✅ partially fixed — the unused `react-dom` require is gone (`build.mjs:43` keeps only `require("react")`). Remaining: no guard that every `src/*.js` is import/export-free (a stray `export` would only fail at bundle load). |
| N9 | `boot-check.mjs:175-188` | ✅ mostly fixed: the web child's full stdout+stderr is now buffered and asserted. Remaining: the old `waitForUrl` stderr listener is not detached (harmless), and a failing run without `--keep` still deletes the home whose diagnostics path was just printed. |
| N10 | `boot-check.mjs` (whole) | The install step is the symlink+patch manual flow; the `dsh plugin add link:` path is exercised only by `install.sh`. That is acceptable for a boot proof — just note it does not cover bundle-patch validation. |
| N11 | `install.sh` `manual-install` | ✅ fixed (20:13 revision) — `manual_install` refuses when the profile already manages the package (`fail "… use ./install.sh --uninstall first (mixing paths duplicates the loader row)"`). |
| N12 | `boot-check.mjs:184` | ✅ fixed — the always-warning soft activation check was removed; the hard diagnostics assertion remains. |
| N14 | `boot-check.mjs:204` | ✅ fixed — the message now uses `Buffer.byteLength(bundle, 'utf8')` (real bytes); Phase-3 run reports the true 256,756-byte HTTP body. |

---

## Extra question — can a root `main` panel omit `store` / `children`?

**Yes, and that is legal and correct.** The renderer's standard kit
(`research/ref/renderer-client.js:736-765`) adds props conditionally:

- `t` only when the registration declares `locale`;
- `useStore` + `actions` only when `store !== undefined`;
- `renderSlot` (and `renderSlotChain` / `SessionProvider`) only when
  `entry.children !== undefined`;
- `renderFactorySlot` **always**.

`SlotCore.register` validates only the slot-kind requirements (`single` unique
priority, `keyed` requires `key`, `list` requires `id`, `chain` requires
`select`); nothing requires `store` or `children`. Our plugin-manager precedent
declares `children` only because it renders its own child slots.

Empirical: driving the built bundle through a fake slot registry
(`/tmp/office-activation-check.mjs`) shows exactly two registrations —
`{name:'main', key:'office', locale:'agent-office', hasInject:true}` and
`{name:'sidebar.panellist', id:'office', order:25, label:()=>'…'}` — with no
throw, and the `officeContext` inject face arrives as one plain prop. So Lead's
fallback assumption is confirmed; no change needed.

## Verified good (evidence)

| Check | Result |
|---|---|
| Slot shapes / ids | main keyed `key:'office'` + locale; sidebar list `id:'office'`, order 25, `label` fn; both via `slots.inject` (`client-entry.js:340-355`). Registration order/agreement matches `layout-client.js:118` (`entryKey = activePanelId`) and `sidebar-client.js:204-237` (row click → `selectPanel(id)`). |
| Activation-time throw safety | Fake-ctx activation harness: `apply()` completes; locale registered `{en,ru}`; style tag appended (`<style data-plugin=dsh-agent-office>`, 37,922 chars) and removed by the effect disposer; React component body returns the mount `div` with ref; `officeContext` inject face = `{selectionStore, sessionsList, openAgentSession, refreshProjections}`. |
| `useSessionStatus` name/fallback | Root standard hook is `useSessionStatus` (`ui-session-client.js:1104-1112`); selector `(state)=>state` receives the `Map`; fallback `useAbsentSessionStatus` returns `selector(EMPTY_STATUS_MAP)` (fine, dead path in the shipped composition). Hook order is stable across renders. |
| `useSyncExternalStore` shapes | `ctx.sessions.list` snapshot `{ids,byId,phase,projectionsBySession}` (`api-session-controller-client.js:3814`), `ctx.uiWorkspace.selection` `{sessionId?, subagentAddress?}` (`ui-workspace-client.js:1369`); both `getSnapshot`/`subscribe` are closure-based (unbound-safe). Lead’s direct-store choice is valid. |
| Locale dictionaries | `en`/`ru`: 44 keys each, identical key sets and identical `{placeholder}` sets. |
| Panel/sidebar persistence | No `store`/`children` needed; `retainMainPanels` uses entry keys only. |
| `build.mjs` mechanics | With the two missing scene sources stubbed in `/tmp/buildprobe`, build emits 132,540 B, `node --check` OK, deterministic (two runs byte-identical), single `window.__ModuleLoader__.load({id:"dsh-agent-office",factory})`, `exports.apply`/`inject` present, no stray `import`/`export`. Bundle URL/fetch already proven in task-1. |
| Host projection behaviour | `node --test tests/host-projection.test.mjs` → 9/9 pass. Independent unit checks: unrelated event keeps state ref; `team/task` keeps ref; fold output correct (`at=seq`); 1500-char clamp + `…`; cap with `dropped`; v1 payload ignored; tool-only skipped; state JSON-roundtrips; exported helper == definition fold for the default cap. |
| `install.sh` primary path | Temp DSH_HOME: install adds `link:` dependency + appends bundle, `--dump-config` shows `# == dsh-agent-office` layer and `composition OK`; second install idempotent (single dep + single bundle entry); `--uninstall` returns profile to pristine (`dump` row count 0). `--manual` on a fresh `[]` profile now works (Lead fixed the `[]` append at 19:40). |
| `boot-check.mjs` mechanics | Temp home, port 0, token exchange 303→200, manifest brace scanner handles nested JSON/escapes; YAML replace fix confirmed on a fresh `[]` profile; current run is red only because `lib/client.js` is missing (see below). |

## Current state of Phase 2 prerequisites

Follow-up round (current sources, `lib/index.js` B1+M1 fixed): a **fresh build of
the current sources with the two scene files stubbed** (134,913 B bundle) was
produced in `/tmp/stubproj`, and the current `tools/boot-check.mjs` was run
against it:

```
[prepare] temp home …/dsh-agent-office-boot-L1uso9, profile web
  ok   profile template materialized
  ok   symlinked /private/tmp/stubproj into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:59262/?token=…)
  warn host-half activation line was not captured before the URL (soft check)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=21832ff1b951
  ok   client bundle served (134281 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log

boot-check: 10 passed, 0 failed
```

This independently reproduces Lead's result and proves B1/M1 are fixed
(the earlier run of the same checker against the broken host half failed with the
`cannot get property "sessionProjections" without inject` diagnostic).

Real-build caveat: `node build.mjs` still cannot run against the real
`src/` because `src/office-model.js` and `src/office-scene.js` are being written
by scene-artist (`build.mjs:20-33` exits with the missing list). Phase 2 starts
when Lead says the real bundle is built and copied in.

## Reproduction artifacts (host `/tmp`, disposable)

- `/tmp/office-activation-check.mjs` — fake ModuleLoader/React/slots activation harness.
- `/tmp/office-component-check.mjs` — drives `OfficePage` with fake stores, prints the chosen Session + derived input (M4 evidence).
- `/tmp/buildprobe/` — project copy with stubbed scene sources; built `lib/client.js` (132,540 B); used for build + install.sh tests.
- `/tmp/office-hostprobe.log` — B1 activation failure transcript; `/tmp/office-reviewfix.log` — clean boot after B1+M1 fixes.
- `/tmp/office-install-*.log`, `/tmp/office-manual.log`, `/tmp/office-uninstall.log` — install.sh transcripts.
- `/tmp/office-bootcheck-now.log` — boot-check red transcript against the broken host half (B1).
- `/tmp/stubproj/` — copy of the **current** sources with stubbed scene files + fresh `lib/client.js` (134,913 B); `/tmp/office-verify2.mjs` — follow-up activation + M4/M6 harness; `/tmp/office-bootcheck-verify.log` — 10/0 transcript after fixes; `/tmp/stubproj/install.sh` — candidate N13 fix (not applied to the workspace).
- `/tmp/pre-manual.log`, `/tmp/pre-primary.log`, `/tmp/office-prefixev-*` — N13 failure transcript (manual→primary with the current `install.sh`).

---

## Follow-up verification — all fixes confirmed

Independent checks run at ~19:46–19:50 against the **current** Lead-owned files
(no files edited):

1. **File read-back.** `lib/index.js` (1,198 B, 19:45): no default export; named
   `apply`/`inject`/`name`; `ctx.effect(() => ctx.sessionProjections.register(…))`
   at :25-28. `client-entry.js` (14,766 B, 19:45): `hasRealTeam` fallback
   (:46-52), selection-authoritative shortcut (:54), `[t]` mount effect (`client-entry.js:248-261`) +
   `lastStateRef` repaint (:256, :269-273), `openAgentSession(agentId,
   leadIdRef.current)` + `subagentAddress` fallback. `install.sh` (6,678 B,
   19:45): manual cleanup before primary add + dry-run guard. `boot-check.mjs`
   (10,354 B, 19:45): `webOutput` accumulation + hard diagnostics assertion.
2. **Fresh stub build of current sources** (`/tmp/stubproj`, `node build.mjs`):
   134,913 B, `node --check` OK, exports/apply/inject intact, single loader id.
3. **Activation harness on the fresh bundle** (`/tmp/office-verify2.mjs`):
   `id: dsh-agent-office`, `exports: apply,inject`,
   `inject: ["sessions","slots","locale","layout","uiWorkspace"]`,
   `locale: agent-office [en,ru]`, `main {"name":"main","key":"office",
   "locale":"agent-office"}` + inject face, `sidebar.panellist {"id":"office",
   "order":25,"label":"t:agent-office:panel"}`, style tag appended (37,922 chars,
   `data-plugin=dsh-agent-office`), `officeContext` =
   `{openAgentSession, refreshProjections, selectionStore, sessionsList}`.
4. **M4 selection harness (7/7 pass):**
   ```
   ok [S1 empty selection, plain listed first, real team second] leadSessionId=sess-team
   ok [S3 empty selection, real team first, newer plain second] leadSessionId=sess-team
   ok [S5 explicit selection on real team]                     leadSessionId=sess-team
   ok [S6 explicit lead-only selection stays authoritative]    leadSessionId=sess-solo (members 1, tasks 0)
   ok [S7 explicit teammate selection resolves parent team]    leadSessionId=sess-team
   ok [S8 empty selection, only lead-only sessions -> no team] leadSessionId=undefined
   ok [S9 selection points at a session without projections]   leadSessionId=sess-team
   ```
5. **M6 routing harness:**
   ```
   openAgentSession('m1','lead-x')  -> [{parentSessionId:'lead-x', childSessionId:'m1', mode:'continuable'}]
   openAgentSession('lead-x','lead-x') -> ['lead-x']
   openAgentSession('m1')  (selection empty, subagentAddress -> lead-y) -> [{parentSessionId:'lead-y',…}]
   openAgentSession('m2')  (no route anywhere) -> no call
   ```
6. **B2 fix:** current `boot-check.mjs` run produced the 10/0 transcript above;
   the hard diagnostics assertion is exercised by the earlier broken-host run
   (`/tmp/office-bootcheck-now.log`) which failed on exactly that diagnostic.

7. **New regression found while verifying M3 (N13, HIGH):** with the current
   `install.sh`, `--manual` followed by the primary install leaves a
   comments-only `cordis.patch.yml` and the profile becomes non-bootable
   (`overlay … must be a top-level YAML array of loader patch entries`;
   transcripts `/tmp/pre-manual.log`, `/tmp/pre-primary.log`). A one-line fix
   (restore `[]` when no entries remain) was verified in a `/tmp` copy for both
   manual→primary and `--manual-uninstall`; details in N13 above.

Remaining open items: **N13 (HIGH, install.sh only — does not affect the boot
proof, which wires its own symlink+row) and the nits** (N1–N8, N11, N12).

# Phase 2 — real boot proof

> **SUPERSEDED by [Phase 3](#phase-3--final-artifact-re-pin-after-polish).**
> Phase 2 pinned the pre-polish artifact (250,893 B / sha `eda292be…` / rev
> `b6fcb2207152`). The final shipped artifact is 256,683 B / sha `7323796e…` /
> rev `a02f6d2edb10`; all Phase-2 procedure/results remain valid for that build.

Run date: 2026-10-30 ~19:54–19:56 local. Every run used a fresh `DSH_HOME` under
`/tmp`/`$TMPDIR` and `dsh web --port 0 --host 127.0.0.1 --no-open`; the user
profile (`~/.dsh/profiles/desktop`) and the user's GUI port **51821 were never
touched**. Source/artifacts were not modified (one determinism rebuild was done
in a `/tmp/realbuild` copy).

## Tested artifact (recorded by size/hash/rev, because the label patch landed mid-run)

| | earlier run | **final run (verdict below)** |
|---|---|---|
| `lib/client.js` bytes / sha256 | 250,528 / `a564dacc416b8ebad2cc204720f33400c9e7a5bab3e250ea1b37b6e1b072ecf3` | **250,893 / `eda292be6af4f1335dcb42aea3b0ea8c0ee41f491d2c2430afb7ede1d0a1f0e2`** (mtime 19:53) |
| boot graph rev | `5b466e966d4f` | **`b6fcb2207152`** |
| served `client.js` (single-resource combo) | HTTP 200, 249,862 B (boot-check char count) | **HTTP 200, 250,966 B** (`curl -w '%{size_download}'`; = raw 250,893 + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=b6fcb2207152`) |
| `node --check lib/client.js` | OK | OK |
| tests `node --test tests/*.test.mjs` | — | **47/47 pass** |
| build determinism | — | fresh `node build.mjs` in `/tmp/realbuild` → byte-identical to the committed bundle (`cmp` + sha256) |

The label patch (`src/office-app.js`, 61,450 B at 19:53) landed between the two
runs, exactly as Lead predicted; both builds pass. The pre-label run is the first
transcript block below, the final verdict run is the second.

## `tools/boot-check.mjs --keep` — final bundle (verbatim)

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-6aBGn5, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:62406/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=b6fcb2207152
  ok   client bundle served (250227 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-6aBGn5

boot-check: 10 passed, 0 failed
```

(Reminder: the “250227 bytes” figure is boot-check's JS-string length, not the
HTTP body size — see nit N14; the real HTTP size is 250,966 B.)

Earlier pre-label run (same checker, same procedure) was also green:

```text
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:62295/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=5b466e966d4f
  ok   client bundle served (249862 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
boot-check: 10 passed, 0 failed
```

## Primary-install path boot proof (bundle layer, real build)

`boot-check` wires the plugin by symlink + profile-patch row. To prove the
shipped install path (`dsh plugin add link:` → `dsh.bundle.patch` layer), the
same boot proof was repeated in a separate temp DSH_HOME after
`./install.sh`:

```text
=== primary install (real bundle path) ===
install exit=0
    # == dsh-agent-office
    - id: agent-office
      name: dsh-agent-office
install.sh: composition OK
install.sh: installed. Restart DeepSeek Harness (Cmd-Q, then open it again), then click «Офис» in the sidebar.
--- boot web (port 0) ---
url=http://127.0.0.1:62608/?token=…
index: HTTP 200 bytes=38089
graph entries: 71
office entry: [{"id": "dsh-agent-office", "url": "plugins/??dsh-agent-office/client.js&rev=b6fcb2207152", "rev": "b6fcb2207152"}]
bundle: HTTP 200 bytes=250966 type=text/javascript; charset=utf-8
--- host diagnostics in web log? ---
(none)
--- uninstall ---
uninstall exit=0
rows after: 0
patch tail: []
```

## Install transition matrix (N13 fix, real package, temp homes)

| Flow | Steps | Result |
|---|---|---|
| A | materialize fresh `[]` profile → `--manual` → `--manual-uninstall` | manual exit 0; manual-uninstall exit 0; patch ends with `[]`; `--dump-config` exit 0; 0 `agent-office` rows |
| B | materialize fresh `[]` profile → `--manual` (1 row) → primary install → `--uninstall` | manual exit 0; primary exit 0 with `composition OK`, patch `[]`, dependency `link:…/dsh-agent-office` + bundle selected, 1 composed row; uninstall exit 0, 0 rows, dependency/bundle removed, patch stays a valid `[]` document |

This is the exact transition that failed before N13's fix (see N13) — it now
passes end-to-end with the real build.

## Phase-2 verdict

**PASS — task-5 acceptance met.**

- composed loader row ✅, web app boot ✅, boot graph entry ✅
  (`dsh-agent-office`, rev `b6fcb2207152`), served bundle HTTP 200 ✅
  (250,966 B real; ModuleLoader format, office panel + implementation present),
  no host activation diagnostics ✅ (host half registers the `agentOffice`
  projection — proven by the absence of the `inject` diagnostic that B1 caused
  and by the clean boot).
- real build: `lib/client.js` 250,893 B / sha `eda292be…`, deterministic from
  current `src/`, 47/47 tests, all `src/*.js` pass `node --check`.
- install/uninstall: both shipped paths work on a fresh profile, including the
  `--manual` → primary transition; rollback leaves a valid `[]` patch.
- safety: temp DSH_HOME only, port 0, user profile and 51821 untouched.

Residual items are **nits only**: N2 (inline `useSyncExternalStore` subscribe
churn), N3 (`selectedSessionId` pre-selects the lead agent), N4 (duplicated fold
in host-projection), N5 (tool-only doc/behaviour mismatch), N6 (strict
`data.version`), N8-remainder (no build-time import/export guard), N11 (reverse
manual/primary mix), N14 (boot-check prints char count as “bytes”). None affects
the boot proof or the office panel.

Caveat: if `lib/client.js` is rebuilt again (e.g. further UI label edits), its
bytes/rev/hash will change; the verdict above pins the tested artifact
(250,893 B, sha `eda292be…`, rev `b6fcb2207152`). The procedure is repeatable with
`node tools/boot-check.mjs --keep`.

---

# Phase 3 — final artifact re-pin (after polish)

> **SUPERSEDED by [Phase 4](#phase-4--final-artifact-re-pin-after-seated-pose-fixes).**
> Phase 3 pinned the pre-seated-pose-fix artifact (256,683 B / sha `7323796e…` /
> rev `a02f6d2edb10`). The final shipped artifact is 261,739 B / sha `58948dec…`
> / rev `61bc6124d2b8`; the Phase-3 procedure/results remain valid for that build.

Run date: 2026-10-30 ~20:04–20:06 local. Scene polish pass (characters 1.46×,
overlay anchors moved, provisioning bubble suppression) landed in
`src/office-scene.js` (80,871 B, 20:02). Same safety rules: fresh `DSH_HOME` under
`$TMPDIR`, `dsh web --port 0 --host 127.0.0.1 --no-open`, user profile
(`~/.dsh/profiles/desktop`) and GUI port **51821 untouched**, all temp servers
killed. Write scope: `research/` only.

## Pinned artifact

| property | value |
|---|---|
| `lib/client.js` bytes | **256,683** |
| `lib/client.js` sha256 | **`7323796e839209fba91b7944e3612992fe1ccf3e0edb1ee0d57cef43a055cc2a`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **48/48 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=a02f6d2edb10","rev":"a02f6d2edb10"}` |
| served bundle (HTTP body) | **HTTP 200, 256,756 bytes**, `text/javascript; charset=utf-8`, sha256 `699914a548ba3e8230ccf5e436125e7e22c4648583f0c426d59cd37bb3f7c452` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=a02f6d2edb10\n` |
| host activation diagnostics | **none** |

(The Lead's estimate “served 256,756 char count / real HTTP ~256,829” resolves
to the measured **256,756 bytes** HTTP body; `boot-check` now prints
`Buffer.byteLength(...)`, so its 256,756 is the real byte count — nit N14 is
fixed in `tools/boot-check.mjs:204`.)

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (256683 bytes) from 6 sources
256683 /tmp/finalbuild/lib/client.js
7323796e839209fba91b7944e3612992fe1ccf3e0edb1ee0d57cef43a055cc2a  /tmp/finalbuild/lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check /tmp/finalbuild/lib/client.js -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-fjFct8, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:52627/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=a02f6d2edb10
  ok   client bundle served (256756 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-fjFct8

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (curl with the page
cookie): `GET /plugins/??dsh-agent-office/client.js&rev=a02f6d2edb10` →
`HTTP 200 bytes=256756`, served sha256 `699914a5…`, body confirmed to be
`raw + 73-byte trailer`; boot-graph had 71 entries and the office row carried rev
`a02f6d2edb10`; the web log contained no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines.

## Phase-3 verdict

**PASS — final artifact re-pinned; ship-ready.**

- Pinned: **256,683 bytes**, sha256 **`7323796e…`**, boot graph rev
  **`a02f6d2edb10`**, served bundle **HTTP 200 / 256,756 bytes**, no host
  activation diagnostics, `node --check` OK, **48/48** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-2 artifact (250,893 B / sha `eda292be…` / rev
  `b6fcb2207152`); the Phase-2 install-transition results (N13 fix) remain valid
  — `install.sh`/`lib/index.js`/`tools/boot-check.mjs` are unchanged by the
  polish (only `src/office-scene.js` → `lib/client.js` bytes moved).
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder, N11
  (N14 is now fixed). None affects boot, install or the office panel.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is rebuilt again.

---

# Phase 4 — final artifact re-pin (after seated-pose fixes)

> **SUPERSEDED by [Phase 5](#phase-5--final-artifact-re-pin-walk-directions-chairs-monitors).**
> Phase 4 pinned 261,739 B / sha `58948dec…` / rev `61bc6124d2b8`. The definitive
> final artifact is 270,841 B / sha `2c0a30a4…` / rev `29b9583a19fb`; the Phase-4
> procedure/results remain valid for its build.

Run date: 2026-10-30 ~20:26–20:29 local. Two scene iterations landed after the
user reported the seated-pose orientation bug (back-view, then silhouette fix so
hands are not above the head) — `src/office-scene.js` grew 80,871 → 85,927 B
(20:24). Host half, `lib/index.js`, `tools/boot-check.mjs` are unchanged.
Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's real desktop profile (where the plugin is now installed
via `dsh plugin add link:`) and GUI port **51821 were not touched** — only a
read-only `ls` of the profile directory, no install/uninstall run against it.
All temp servers killed.

## Pinned artifact

| property | value |
|---|---|
| `lib/client.js` bytes | **261,739** |
| `lib/client.js` sha256 | **`58948dec16564483238c153765d07cb8c71a5af92f8d721c076fd5bd4f47417a`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **48/48 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=61bc6124d2b8","rev":"61bc6124d2b8"}` |
| served bundle (HTTP body) | **HTTP 200, 261,812 bytes**, `text/javascript; charset=utf-8`, sha256 `3ad9d625e81c5faa5e9056986ed9ab58381a80d73aff3e38959c61f3b514d0c1` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=61bc6124d2b8\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild4` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (261739 bytes) from 6 sources
  261739 lib/client.js
58948dec16564483238c153765d07cb8c71a5af92f8d721c076fd5bd4f47417a  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-pUvdOk, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:63992/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=61bc6124d2b8
  ok   client bundle served (261812 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-pUvdOk

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
cookie from the page): `GET /plugins/??dsh-agent-office/client.js&rev=61bc6124d2b8`
→ `HTTP 200 bytes=261812`, served sha256 `3ad9d625…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## install.sh drift note (read-only review; not part of the boot pin)

`install.sh` is the one non-bundle file that changed after Phase 3 (7,156 → 8,089
B, 20:13), presumably for the real-desktop installation:

- `manual_install` now refuses the reverse mix when the profile already manages
  `dsh-agent-office` (fixes nit **N11**);
- `verify_composition` falls back to on-disk checks when the Desktop profile
  refuses CLI composition reads (`managed exclusively by the Electron
  application`), instead of failing the install;
- dry-run now prints an explicit “no changes were made” epilogue.

`sh -n install.sh` is clean. Re-smoke-tested in a **temp** DSH_HOME with the
current 8,089 B script and the pinned build: `--manual` → primary-over-manual
(`exit 0`, `composition OK`, patch `[]`, 1 row) → `--uninstall` (`exit 0`, 0
rows, patch valid `[]`). No command was run against the user's desktop profile.

## Phase-4 verdict

**PASS — final artifact re-pinned; ship-ready.**

- Pinned: **261,739 bytes**, sha256 **`58948dec…`**, boot graph rev
  **`61bc6124d2b8`**, served bundle **HTTP 200 / 261,812 bytes**, no host
  activation diagnostics, `node --check` OK, **48/48** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-3 artifact (256,683 B / sha `7323796e…` / rev
  `a02f6d2edb10`); only `src/office-scene.js` → `lib/client.js` bytes moved, so
  the earlier host-half/install/boot-check verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are now fixed). None affects boot, install or the office panel.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is rebuilt again.

---

# Phase 5 — final artifact re-pin (walk directions, chairs, monitors)

> **SUPERSEDED by [Phase 6](#phase-6--final-artifact-re-pin-v2-upgrade-art--a--interactions).**
> Phase 5 pinned 270,841 B / sha `2c0a30a4…` / rev `29b9583a19fb`. The definitive
> final v2 artifact is 375,193 B / sha `dfa2b8f5…` / rev `ad52b5b19060`; the
> Phase-5 procedure/results remain valid for its build.

Run date: 2026-10-30 ~23:14–23:16 local. After the user reported walking/chair/
monitor problems from the live GUI, the scene iteration landed in
`src/office-scene.js` (93,980 B, 22:58) → `lib/client.js` 270,841 B (23:13).
Everything else is unchanged from Phase 4: `lib/index.js` 1,198 B @19:45,
`build.mjs` 2,669 B @19:56, `tools/boot-check.mjs` 10,109 B @19:56,
`install.sh` 8,089 B @20:13, `src/office-app.js` 61,450 B @19:53. Tests are now
**50/50** (two tests added by scene-artist).
Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's real desktop profile (plugin installed there via
`dsh plugin add link:`) and GUI port **51821 were not touched** — no
install/uninstall was run against that profile. All temp servers killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **270,841** |
| `lib/client.js` sha256 | **`2c0a30a4e11ea5f21ef854ca20a81ca83e6f78cd97d60f5c14fd33fcc31cf830`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **50/50 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=29b9583a19fb","rev":"29b9583a19fb"}` |
| served bundle (HTTP body) | **HTTP 200, 270,914 bytes**, `text/javascript; charset=utf-8`, sha256 `f669eab496e8547d0a4428af1644c29d05e6be51639c3f6d9329a01dcaa09acc` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=29b9583a19fb\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild5` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (270841 bytes) from 6 sources
  270841 lib/client.js
2c0a30a4e11ea5f21ef854ca20a81ca83e6f78cd97d60f5c14fd33fcc31cf830  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-Hgs6sT, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:63700/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=29b9583a19fb
  ok   client bundle served (270914 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-Hgs6sT

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=29b9583a19fb` →
`HTTP 200 bytes=270914`, served sha256 `f669eab4…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-5 verdict

**PASS — definitive final artifact re-pinned; ship-ready.**

- Pinned: **270,841 bytes**, sha256 **`2c0a30a4…`**, boot graph rev
  **`29b9583a19fb`**, served bundle **HTTP 200 / 270,914 bytes**, no host
  activation diagnostics, `node --check` OK, **50/50** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-4 artifact (261,739 B / sha `58948dec…` / rev
  `61bc6124d2b8`); only `src/office-scene.js` → `lib/client.js` bytes moved, so
  the earlier host-half / install.sh / boot-check verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.

This is the definitive final round. Procedure is repeatable with
`node tools/boot-check.mjs --keep`; re-run and update the pin if `lib/client.js`
is ever rebuilt again.

---

# Phase 6 — final artifact re-pin (v2 upgrade: art + A* + interactions)

> **SUPERSEDED by [Phase 7](#phase-7--final-artifact-re-pin-seat-reach-fix).**
> Phase 6 pinned 375,193 B / sha `dfa2b8f5…` / rev `ad52b5b19060`. The definitive
> final artifact is 375,652 B / sha `7a3e9093…` / rev `95f3a1a167cb`; the Phase-6
> procedure/results remain valid for its build.

Run date: 2026-10-31 ~00:41–00:43 local. The big **v2 upgrade** (art/office
redesign, collision A*, interaction choreography, animations) landed in the
scene layer: `src/office-model.js` 88,592 B (00:30, now a full model module) and
`src/office-scene.js` 151,707 B (00:35); `tests/office-model.test.mjs` grew to
54,167 B (00:28) and the suite is now **67/67**. Everything else is unchanged:
`src/client-entry.js` 14,756 B @19:49, `src/office-app.js` 61,450 B @19:53,
`src/office-data.js` 19,451 B @19:38, `src/office-styles.js` 38,568 B @19:38,
`lib/index.js` 1,198 B @19:45, `build.mjs` 2,669 B @19:56,
`tools/boot-check.mjs` 10,109 B @19:56, `install.sh` 8,089 B @20:13 — so the
integration/registration contract is untouched and every earlier verification
(steps, slots, projection, install flow) still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final v2)

| property | value |
|---|---|
| `lib/client.js` bytes | **375,193** |
| `lib/client.js` sha256 | **`dfa2b8f5e8b1324a452618e871ab0ef5864c26d463cbffa816a2e6d451075d58`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **67/67 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=ad52b5b19060","rev":"ad52b5b19060"}` |
| served bundle (HTTP body) | **HTTP 200, 375,266 bytes**, `text/javascript; charset=utf-8`, sha256 `a63b1b8ee808c674390fa649d97201132e1245c44530b6ded5071e8a9e89a87c` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=ad52b5b19060\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild6` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (375193 bytes) from 6 sources
  375193 lib/client.js
dfa2b8f5e8b1324a452618e871ab0ef5864c26d463cbffa816a2e6d451075d58  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-YyNDnc, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:53128/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=ad52b5b19060
  ok   client bundle served (375266 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-YyNDnc

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=ad52b5b19060` →
`HTTP 200 bytes=375266`, served sha256 `a63b1b8e…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-6 verdict

**PASS — definitive final v2 artifact re-pinned; ready for the user's restart.**

- Pinned: **375,193 bytes**, sha256 **`dfa2b8f5…`**, boot graph rev
  **`ad52b5b19060`**, served bundle **HTTP 200 / 375,266 bytes**, no host
  activation diagnostics, `node --check` OK, **67/67** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-5 artifact (270,841 B / sha `2c0a30a4…` / rev
  `29b9583a19fb`); the v2 upgrade changed only the scene/model sources and their
  tests, so the earlier host-half / install.sh / boot-check verifications remain
  valid. The bundle grew 270,841 → 375,193 B (+104,352 B) with the new art,
  collision A*, choreography and animation code.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.

This is the definitive final round for the v2 upgrade. Procedure is repeatable
with `node tools/boot-check.mjs --keep`; re-run and update the pin if
`lib/client.js` is ever rebuilt again.

---

# Phase 7 — final artifact re-pin (seat reach fix)

> **SUPERSEDED by [Phase 8](#phase-8--final-artifact-re-pin-polish-pass-lean-hands-chair-roll-pacing).**
> Phase 7 pinned 375,652 B / sha `7a3e9093…` / rev `95f3a1a167cb`. The definitive
> final artifact is 379,698 B / sha `7755b82d…` / rev `b818e8b7e658`; the Phase-7
> procedure/results remain valid for its build.

Run date: 2026-10-31 ~00:57–00:59 local. The **seat-reach fix** landed: chair
tucked 10 px closer, keyboard/mouse at the desk front edge, hands on the keys,
label anchor raised. Only the scene/model sources moved:
`src/office-model.js` 88,655 B @00:55 (+63 B), `src/office-scene.js` 152,103 B
@00:55 (+396 B), `tests/office-model.test.mjs` 56,647 B @00:56 (suite now
**68/68** — one test added). Everything else is unchanged from Phase 6:
`src/client-entry.js` 14,756 B @19:49, `src/office-app.js` 61,450 B @19:53,
`src/office-data.js` 19,451 B @19:38, `src/office-styles.js` 38,568 B @19:38,
`lib/index.js` 1,198 B @19:45, `build.mjs` 2,669 B @19:56,
`tools/boot-check.mjs` 10,109 B @19:56, `install.sh` 8,089 B @20:13 — the
integration/registration contract is untouched, so every earlier verification
(steps, slots, projection, install flow) still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **375,652** |
| `lib/client.js` sha256 | **`7a3e9093fa382277852682ef8d2970f3fd3cd1a22b2464c72c2a8c1282656756`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **68/68 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=95f3a1a167cb","rev":"95f3a1a167cb"}` |
| served bundle (HTTP body) | **HTTP 200, 375,725 bytes**, `text/javascript; charset=utf-8`, sha256 `7c6ccc23cbbd95c8f7914353423a19243a76135f266753c7f319ec8f0e1ffe5f` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=95f3a1a167cb\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild7` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (375652 bytes) from 6 sources
  375652 lib/client.js
7a3e9093fa382277852682ef8d2970f3fd3cd1a22b2464c72c2a8c1282656756  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-3uDA2p, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:59817/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=95f3a1a167cb
  ok   client bundle served (375725 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-3uDA2p

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=95f3a1a167cb` →
`HTTP 200 bytes=375725`, served sha256 `7c6ccc23…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-7 verdict

**PASS — definitive final artifact re-pinned; ready for the user's next restart.**

- Pinned: **375,652 bytes**, sha256 **`7a3e9093…`**, boot graph rev
  **`95f3a1a167cb`**, served bundle **HTTP 200 / 375,725 bytes**, no host
  activation diagnostics, `node --check` OK, **68/68** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-6 artifact (375,193 B / sha `dfa2b8f5…` / rev
  `ad52b5b19060`). The seat-reach fix touched only scene/model sources (+459 B
  of client bundle) and one model test, so the earlier host-half / install.sh /
  boot-check verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is ever rebuilt again.

---

# Phase 8 — final artifact re-pin (polish pass: lean, hands, chair roll, pacing)

> **SUPERSEDED by [Phase 9](#phase-9--final-artifact-re-pin-batch-1-p0-scene-contrastlabelsboard--ui-contrastpalettesync).**
> Phase 8 pinned 379,698 B / sha `7755b82d…` / rev `b818e8b7e658`. The definitive
> final artifact is 411,204 B / sha `094abf74…` / rev `ddd88ca0ab01`; the Phase-8
> procedure/results remain valid for its build.

Run date: 2026-10-31 ~03:15–03:17 local. The **polish pass** landed: typing lean,
3×3 hands on the key rows, chair roll-back spring, livelier PACE, plus a stricter
path line-of-sight fix found during testing. Only the scene/model sources moved:
`src/office-model.js` 91,380 B @03:08 (+2,725 B vs Phase 7),
`src/office-scene.js` 153,424 B @03:06 (+1,321 B),
`tests/office-model.test.mjs` 62,448 B @03:08 (suite now **71/71** — three tests
added). Everything else is unchanged from Phase 7: `src/client-entry.js`
14,756 B @19:49, `src/office-app.js` 61,450 B @19:53, `src/office-data.js`
19,451 B @19:38, `src/office-styles.js` 38,568 B @19:38, `lib/index.js` 1,198 B
@19:45, `build.mjs` 2,669 B @19:56, `tools/boot-check.mjs` 10,109 B @19:56,
`install.sh` 8,089 B @20:13 — the integration/registration contract is
untouched, so every earlier verification (steps, slots, projection, install
flow) still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **379,698** |
| `lib/client.js` sha256 | **`7755b82daa8b74aca04c420b8df45676c6b6f256a15e9599f5c1b3fb49a50d0c`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **71/71 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=b818e8b7e658","rev":"b818e8b7e658"}` |
| served bundle (HTTP body) | **HTTP 200, 379,771 bytes**, `text/javascript; charset=utf-8`, sha256 `4c7597866dea33a6e9d472c491d9d7f0c3d7fa8aab228fec038e4e6fae6aeb08` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=b818e8b7e658\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild8` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (379698 bytes) from 6 sources
  379698 lib/client.js
7755b82daa8b74aca04c420b8df45676c6b6f256a15e9599f5c1b3fb49a50d0c  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-hpHI7M, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:56959/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=b818e8b7e658
  ok   client bundle served (379771 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-hpHI7M

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=b818e8b7e658` →
`HTTP 200 bytes=379771`, served sha256 `4c759786…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-8 verdict

**PASS — definitive final artifact re-pinned; ready for the user's next restart.**

- Pinned: **379,698 bytes**, sha256 **`7755b82d…`**, boot graph rev
  **`b818e8b7e658`**, served bundle **HTTP 200 / 379,771 bytes**, no host
  activation diagnostics, `node --check` OK, **71/71** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-7 artifact (375,652 B / sha `7a3e9093…` / rev
  `95f3a1a167cb`). The polish pass touched only scene/model sources (+4,046 B of
  client bundle) and three model tests, so the earlier host-half / install.sh /
  boot-check verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is ever rebuilt again.

---

# Phase 9 — final artifact re-pin (Batch 1 P0: scene contrast/labels/board + UI contrast/palette/sync)

> **SUPERSEDED by [Phase 10](#phase-10--final-artifact-re-pin-batch-2-no-pendant-lamps-z-ordercache-window-light-monitor-apps-board-lanes).**
> Phase 9 pinned 411,204 B / sha `094abf74…` / rev `ddd88ca0ab01`. The definitive
> final artifact is 429,702 B / sha `6c335461…` / rev `0552456f150d`; the Phase-9
> procedure/results remain valid for its build.

Run date: 2026-10-31 ~03:40–03:42 local. **Batch 1 P0** landed on both fronts.
Scene (`src/office-model.js`, `src/office-scene.js`): contrast/value separation
in dark + light, pod variety (jitter/finishes/monitors), label de-overlap at fit
zoom (status dot + initial; full names above zoom 1.05), bubble stacker with seat
pointer, sticky-note canvas board with owner strips/chips/ghost slots, lamp-pool
dithering, rim light + contact shadows, animation variety, zone balance. UI
(`src/office-app.js`, `src/office-styles.js`): WCAG contrast pass (documented
ratios), scene-unified state colours, selection sync (scrollIntoView + accent +
ring), SVG controls, sticky DOM board, chat hierarchy + jump-to-latest/fades,
muted failure row, honest hit targets.

Changed vs Phase 8: `src/office-app.js` 69,929 B @03:37 (+8,479 B),
`src/office-model.js` 95,321 B @03:34 (+3,941 B), `src/office-scene.js`
166,617 B @03:33 (+13,193 B), `src/office-styles.js` 44,461 B @03:38
(+5,893 B), `tests/office-model.test.mjs` 70,154 B @03:36 (suite now **75/75** —
four tests added). Unchanged: `src/client-entry.js` 14,756 B @19:49,
`src/host-projection.js` 5,902 B @19:25, `src/office-data.js` 19,451 B @19:38,
`lib/index.js` 1,198 B @19:45, `build.mjs` 2,669 B @19:56,
`tools/boot-check.mjs` 10,109 B @19:56, `install.sh` 8,089 B @20:13 — the
registration/host/install contract is untouched (the UI batch changed
`office-app` internals under its unchanged public `createOfficeApp` contract), so
every earlier integration verification still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **411,204** |
| `lib/client.js` sha256 | **`094abf74fff1b1ba6b19e5d3cfccd94cec0894544cc159d94061f23c1379a260`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **75/75 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=ddd88ca0ab01","rev":"ddd88ca0ab01"}` |
| served bundle (HTTP body) | **HTTP 200, 411,277 bytes**, `text/javascript; charset=utf-8`, sha256 `bb7157e7142ed6b90c0e19e8df5e2848ac621597eb13271eba54cd0b348c7cf6` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=ddd88ca0ab01\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild9` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (411204 bytes) from 6 sources
  411204 lib/client.js
094abf74fff1b1ba6b19e5d3cfccd94cec0894544cc159d94061f23c1379a260  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-Oo1db4, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:52746/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=ddd88ca0ab01
  ok   client bundle served (411277 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-Oo1db4

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=ddd88ca0ab01` →
`HTTP 200 bytes=411277`, served sha256 `bb7157e7…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-9 verdict

**PASS — definitive final artifact re-pinned; ready for the user's next restart.**

- Pinned: **411,204 bytes**, sha256 **`094abf74…`**, boot graph rev
  **`ddd88ca0ab01`**, served bundle **HTTP 200 / 411,277 bytes**, no host
  activation diagnostics, `node --check` OK, **75/75** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-8 artifact (379,698 B / sha `7755b82d…` / rev
  `b818e8b7e658`). Batch 1 P0 added +31,506 B of client bundle across scene, UI
  and styles plus four model tests; the host half, entry, build and boot-check
  are unchanged, so earlier integration/install verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is ever rebuilt again.

---

# Phase 10 — final artifact re-pin (Batch 2: no pendant lamps, z-order/cache, window light, monitor apps, board lanes)

> **SUPERSEDED by [Phase 11](#phase-11--final-artifact-re-pin-fit-zoom-name-tags).**
> Phase 10 pinned 429,702 B / sha `6c335461…` / rev `0552456f150d`. The definitive
> final artifact is 433,085 B / sha `d1e6705b…` / rev `c787b23fac84`; the Phase-10
> procedure/results remain valid for its build.

Run date: 2026-10-31 ~03:54–03:56 local. **Batch 2 part 1** landed on both
fronts. Scene (`src/office-model.js`, `src/office-scene.js`): hanging pendant
lamps **removed per the user's request** — only diffuse ambient pools remain,
retuned per zone; explicit z-order contract; static-layer cache with measured
−46% frame time / 5.8× fewer rects at 16 agents (pixel-identical on refresh
frames); window day/night light shaft + second skyline + weather variants; five
monitor apps (editor/terminal/graph/spreadsheet/lead dashboard). UI
(`src/office-app.js`, `src/office-styles.js`): board as vertical status lanes at
340 px, expand control 340↔480, tab icons/underline, single-scroll below 900 px.
**Not in this artifact** (explicitly a follow-up): interaction additions —
printer/coffee handoff, pair walk, board standup, plant watering.

Changed vs Phase 9: `src/office-app.js` 72,785 B @03:43 (+2,856 B),
`src/office-model.js` 95,360 B @03:43 (+39 B), `src/office-scene.js` 180,247 B
@03:50 (+13,630 B), `src/office-styles.js` 46,434 B @03:44 (+1,973 B),
`tests/office-model.test.mjs` 74,456 B @03:51 (suite now **78/78** — three tests
added). Unchanged: `src/client-entry.js` 14,756 B @19:49,
`src/host-projection.js` 5,902 B @19:25, `src/office-data.js` 19,451 B @19:38,
`lib/index.js` 1,198 B @19:45, `build.mjs` 2,669 B @19:56,
`tools/boot-check.mjs` 10,109 B @19:56, `install.sh` 8,089 B @20:13 — the
registration/host/install contract is untouched, so every earlier integration
verification still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **429,702** |
| `lib/client.js` sha256 | **`6c33546192d5eb9ac12e69896c6d215f1821d75d806305a6b9a1de0926193505`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **78/78 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=0552456f150d","rev":"0552456f150d"}` |
| served bundle (HTTP body) | **HTTP 200, 429,775 bytes**, `text/javascript; charset=utf-8`, sha256 `438804bcd099f63deaf70cc5fee5240228b426b0c49d20697d67534c375547a8` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=0552456f150d\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild10` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (429702 bytes) from 6 sources
  429702 lib/client.js
6c33546192d5eb9ac12e69896c6d215f1821d75d806305a6b9a1de0926193505  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-QNoY7V, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:51705/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=0552456f150d
  ok   client bundle served (429775 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-QNoY7V

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=0552456f150d` →
`HTTP 200 bytes=429775`, served sha256 `438804bc…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-10 verdict

**PASS — definitive final artifact re-pinned; ready for the user's next restart.**

- Pinned: **429,702 bytes**, sha256 **`6c335461…`**, boot graph rev
  **`0552456f150d`**, served bundle **HTTP 200 / 429,775 bytes**, no host
  activation diagnostics, `node --check` OK, **78/78** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-9 artifact (411,204 B / sha `094abf74…` / rev
  `ddd88ca0ab01`). Batch 2 part 1 added +18,498 B of client bundle across scene,
  UI and styles plus three model tests; the host half, entry, build and
  boot-check are unchanged, so earlier integration/install verifications remain
  valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.
- The planned interaction additions (printer/coffee handoff, pair walk, board
  standup, plant watering) are **not** part of this artifact — they remain a
  follow-up and would require another re-pin when they land.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is ever rebuilt again.

---

# Phase 11 — final artifact re-pin (fit-zoom name tags)

Run date: 2026-11-01 ~22:10–22:12 local. The **fit-zoom label fix** landed:
compact mode used to draw a single initial; it now draws real compact name tags
(status dot + truncated name on a pill), with greedy stacking, dot-only fallback
when crowded, hidden while a bubble is open, and full names above zoom 1.05.

Changed vs Phase 10: `src/office-scene.js` 183,630 B @22:04 (+3,383 B) and
`tests/office-model.test.mjs` 82,901 B @22:08 (suite now **82/82** — four tests
added). Unchanged: `src/client-entry.js` 14,756 B @19:49,
`src/host-projection.js` 5,902 B @19:25, `src/office-data.js` 19,451 B @19:38,
`src/office-app.js` 72,785 B @03:43, `src/office-styles.js` 46,434 B @03:44,
`src/office-model.js` 95,360 B @03:43, `lib/index.js` 1,198 B @19:45,
`build.mjs` 2,669 B @19:56, `tools/boot-check.mjs` 10,109 B @19:56,
`install.sh` 8,089 B @20:13 — the registration/host/install contract is
untouched, so every earlier integration verification still applies.

Safety: fresh `DSH_HOME` under `$TMPDIR`, `dsh web --port 0 --host 127.0.0.1
--no-open`; the user's installed desktop profile and GUI port **51821 were not
touched** — no install/uninstall was run against that profile. All temp servers
killed.

## Pinned artifact (definitive final)

| property | value |
|---|---|
| `lib/client.js` bytes | **433,085** |
| `lib/client.js` sha256 | **`d1e6705b97c92a277e612a24221559d0bdba2a00a2e987d7372ac248a75184c9`** |
| `node --check lib/client.js` | OK |
| tests `node --test tests/*.test.mjs` | **82/82 pass** |
| boot graph entry | `{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=c787b23fac84","rev":"c787b23fac84"}` |
| served bundle (HTTP body) | **HTTP 200, 433,158 bytes**, `text/javascript; charset=utf-8`, sha256 `aa40e2a96f68af88b82321631523cf54e01b489143bbe2c0f3fa5f902974a4a4` |
| relation to source | served body == raw bytes + 73-byte source-map trailer `;\n//# sourceMappingURL=??dsh-agent-office/client.js.map&rev=c787b23fac84\n` |
| host activation diagnostics | **none** |

## Determinism — `node build.mjs` in a `/tmp` copy

Copied `src/`, `build.mjs`, `package.json` to `/tmp/finalbuild11` (no workspace
writes) and ran the build:

```text
build: wrote lib/client.js (433085 bytes) from 6 sources
  433085 lib/client.js
d1e6705b97c92a277e612a24221559d0bdba2a00a2e987d7372ac248a75184c9  lib/client.js
cmp -> identical to pinned workspace lib/client.js
node --check -> OK
```

**Deterministic: yes — byte-for-byte identical to the pinned artifact.**

## `node tools/boot-check.mjs --keep` — verbatim transcript

```text
[prepare] temp home /var/folders/7p/ctp2fy_j04z1tzzgd_g704km0000gn/T/dsh-agent-office-boot-VbVgAT, profile web
  ok   profile template materialized
  ok   symlinked /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office into the temp profile
  ok   loader row `agent-office` -> `dsh-agent-office` is composed
  ok   web app is serving (http://127.0.0.1:63214/?token=…)
  ok   index page served (38089 bytes)
  ok   boot graph entry present: dsh-agent-office rev=c787b23fac84
  ok   client bundle served (433158 bytes, ModuleLoader format)
  ok   office panel registration found
  ok   office implementation found
  ok   no plugin activation diagnostics in the web log
kept temp home: …/dsh-agent-office-boot-VbVgAT

boot-check: 10 passed, 0 failed
```

Independent HTTP re-measurement against the same kept home (second temp server,
page cookie): `GET /plugins/??dsh-agent-office/client.js&rev=c787b23fac84` →
`HTTP 200 bytes=433158`, served sha256 `aa40e2a9…`, body confirmed to be
`raw + 73-byte trailer`; boot graph had 71 entries; no
`did not activate|failed to apply|cannot get property|agent-office…Error` lines
in the web log.

## Phase-11 verdict

**PASS — definitive final artifact re-pinned; ready for the user's next restart.**

- Pinned: **433,085 bytes**, sha256 **`d1e6705b…`**, boot graph rev
  **`c787b23fac84`**, served bundle **HTTP 200 / 433,158 bytes**, no host
  activation diagnostics, `node --check` OK, **82/82** tests, fresh build
  **byte-identical**.
- Supersedes the Phase-10 artifact (429,702 B / sha `6c335461…` / rev
  `0552456f150d`). The label fix touched only `office-scene` (+3,383 B) and the
  model tests (+4 tests), so the earlier host-half / install.sh / boot-check
  verifications remain valid.
- Residual items are nits only: N2, N3, N4, N5, N6, N8-remainder
  (N11 and N14 are fixed). None affects boot, install or the office panel.
- The planned interaction additions (printer/coffee handoff, pair walk, board
  standup, plant watering) are still **not** part of this artifact.

Procedure is repeatable with `node tools/boot-check.mjs --keep`; re-run and
update the pin if `lib/client.js` is ever rebuilt again.
