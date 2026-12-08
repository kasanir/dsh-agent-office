# Local install / uninstall flow for a dev plugin (verified)

Target app: DeepSeek Harness `0.2.1-rc.3` (packaged `/Applications/DeepSeek Harness.app`).
Everything below was executed with a **temporary DSH_HOME** — the user's real
profile (`~/.dsh/profiles/desktop`) and the running app (port 51821) were never
touched.

Two flows were verified end-to-end:

1. **Manual dev wiring** (symlink + one insert row in the profile patch) — fastest
   inner loop, no pnpm, no profile manifest edits.
2. **The real CLI flow** `dsh plugin --profile <name> add link:<abs dir>` — what a
   human/plugin page effectively does: pnpm dependency + bundle selection, the
   package's own `cordis.patch.yml` (declared by `dsh.bundle.patch`) supplies the
   loader row.

Both produce the same boot graph entry and served client bundle (verified against
`/plugins/??dsh-agent-office/client.js`).

---

## 0. Environment

```bash
NODE=~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node
APP="/Applications/DeepSeek Harness.app"
CLI="$APP/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
run_dsh() { ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/DeepSeek Harness" --expose-internals "$CLI" "$@"; }
```

Notes:

- The packaged app runs the CLI with Electron-as-Node; `pnpm` used by
  `dsh plugin` is the one bundled in the Desktop runtime
  (`dsh-desktop-host/lib/cli.js`: `runCli({ manageDesktopProfile: true,
  packageManager: { command: process.execPath, args: [..., pnpm.mjs, ...] } })`).
- No network was used: a `link:` spec needs no registry. (`pnpm` printed a
  store-location warning and switched to `/private/tmp/.pnpm-store/v11`; harmless.)
- `--profile web` is auto-created from the shipped template on first use:
  `$DSH_HOME/profiles/web/{package.json,cordis.patch.yml,cordis.yml,pnpm-workspace.yaml}`.

---

## 1. Manual dev wiring (no pnpm)

```bash
export DSH_HOME=/tmp/dshtest-scout
rm -rf "$DSH_HOME" && mkdir -p "$DSH_HOME"
# 1) create the profile from the shipped template
run_dsh --profile web --dump-config >/tmp/dshtest-scout/dump1.txt   # exit 0
# 2) symlink the plugin package into the profile's node_modules
WB="$DSH_HOME/profiles/web"; mkdir -p "$WB/node_modules"
ln -sfn /Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office/probe \
        "$WB/node_modules/dsh-agent-office"
# 3) add one row to the profile patch layer
cat > "$WB/cordis.patch.yml" <<'YAML'
- insert:
    - id: agent-office
      name: 'dsh-agent-office'
YAML
# 4) check composition
run_dsh --profile web --dump-config | grep -A2 -B1 agent-office
```

Observed (dump tail, `# == /tmp/dshtest-scout/profiles/web/cordis.patch.yml`
then the row; exit code 0, empty stderr):

```yaml
- id: agent-office
  name: dsh-agent-office
```

`--dump-config` composes the tree but does not import plugin code; a wrong
`name` shows up only at boot.

### Boot and prove the bundle is served

```bash
export DSH_HOME=/tmp/dshtest-scout
nohup env ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/DeepSeek Harness" --expose-internals "$CLI" \
  --profile web --port 52431 --host 127.0.0.1 --no-open >"$DSH_HOME/web.log" 2>&1 &
sleep 12
cat "$DSH_HOME/web.log"
```

Observed:

```
[dsh-agent-office/probe] host half active: agentOffice projection registered
dsh web: http://127.0.0.1:52431/?token=t5lVecIdoNvsBkC9BN76rckSneYphayCkoiDzQ8Oe9M
```

(The `[dsh-agent-office/probe] ...` line is the probe's own activation
breadcrumb from `probe/lib/index.js`; it proves the **host half** applied and
registered the `agentOffice` projection without an activation failure.)

The root URL answers `303` (token→cookie exchange), then `200` with:
`GET /?token=<token>` → 200, 38,089 bytes.

```bash
cd "$DSH_HOME"
curl -s -L -c cookies.txt -b cookies.txt -o index.html \
  "http://127.0.0.1:52431/?token=t5lVecIdoNvsBkC9BN76rckSneYphayCkoiDzQ8Oe9M"
# boot manifest is inlined as: globalThis["__DSH_BOOT__"] = {...}
python3 - <<'PY'
import re, json
html = open('index.html', encoding='utf-8').read()
data = json.loads(re.search(r'globalThis\["__DSH_BOOT__"\] = (\{.*?\});?\s*</script>', html).group(1))
print(len(data['entries']), 'entries')
print([e for e in data['entries'] if e['id'] == 'dsh-agent-office'])
PY
```

Observed:

```
71 entries
[{'id': 'dsh-agent-office',
  'url': 'plugins/??dsh-agent-office/client.js&rev=b71a725ac989',
  'rev': 'b71a725ac989'}]
```

Entry lives in the `application` batch; the batch combo URL is
`plugins/??@deepseek-ai/dsh-client-ui-user-questions/client.js,@deepseek-ai/dsh-client-ui-trajectory/client.js,dsh-agent-office/client.js,...&rev=b37c64f73afa`.

```bash
curl -s -b cookies.txt -o office-bundle.js \
  "http://127.0.0.1:52431/plugins/??dsh-agent-office/client.js&rev=b71a725ac989"
curl -s -b cookies.txt -o batch.js \
  "http://127.0.0.1:52431/plugins/??...&rev=b37c64f73afa"
```

Observed:

```
single: HTTP 200 bytes=4359 type=text/javascript; charset=utf-8
batch : HTTP 200 bytes=2017776
unknown plugin row: HTTP 404  (sanity check: /plugins/??nope/client.js&rev=deadbeef)
```

The served single-resource body is the probe's `lib/client.js` byte-for-byte
(`id: 'dsh-agent-office'` and `ctx.slots.inject('main', ...)` present), i.e. the
host serves hand-written bundles verbatim — no build step required by DSH.

Stop the server when done: `kill <pid>` (the pid is the number `nohup` printed
for the backgrounded process). Never bind the user's GUI port (51821).

---

## 2. The real CLI flow (`dsh plugin ... add`)

Fresh temp home, no manual symlink/patch edit:

```bash
export DSH_HOME=/tmp/dshtest-scout2
rm -rf "$DSH_HOME" && mkdir -p "$DSH_HOME"
run_dsh --profile web --dump-config >/dev/null          # create template profile
run_dsh plugin --profile web add \
  link:/Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office/probe
```

Observed output (exit 0):

```
[WARN] The store at /Users/vladislav/Library/pnpm/store/v11 is not used because packages cannot be hard linked ...
Already up to date

dependencies:
+ dsh-agent-office 0.1.0 <- ../../../../../Users/.../dsh-agent-office/probe

[WARN] The package dsh-agent-office, which you have just pnpm linked, has the following peerDependencies ...
  - @deepseek-ai/cordis@>=4.0.0
The linked in dependency will not resolve the peer dependencies from the target node_modules.
...
Done in 234ms using pnpm v11.28.5
```

Files changed by that one command:

`$DSH_HOME/profiles/web/package.json` (before → after):

```json
{
  "name": "dsh-profile-web",
  "private": true,
  "dependencies": {},
  "dsh": { "profile": { "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"] } }
}
```
```json
{
  "name": "dsh-profile-web",
  "private": true,
  "dependencies": {
    "dsh-agent-office": "link:/Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office/probe"
  },
  "dsh": { "profile": { "bundles": [
    "@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-agent-office"
  ] } }
}
```

- `dependencies.<name>` added with the exact spec (`link:` kept as `link:`).
- `dsh.profile.bundles` got the package appended at the end.
- `pnpm-lock.yaml` created/updated; `node_modules/` populated
  (`node_modules/dsh-agent-office -> ../../../../../../Users/.../probe`).
- **`cordis.patch.yml` is NOT touched** — the package's own
  `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }` supplies the loader row
  as an extra bundle layer.
- `.plugin-manager/` may appear in the profile if the operation ran through the
  in-app manager (not for the bare CLI here).

Verify composition (no restart needed for this step):

```bash
run_dsh --profile web --dump-config | grep -B3 -A2 agent-office
```

Observed — the package now appears as its **own bundle layer** at the end of the
composed stack (`# == dsh-agent-office`):

```yaml
# == dsh-agent-office
- id: agent-office
  name: dsh-agent-office
```

Boot proof (same as §1): port 52432, log line
`[dsh-agent-office/probe] host half active: agentOffice projection registered`,
HTML 200, boot graph entry
`{"id":"dsh-agent-office","url":"plugins/??dsh-agent-office/client.js&rev=b71a725ac989"}`,
single bundle `HTTP 200 4359 bytes`, batch `HTTP 200 2017776 bytes`, unknown row
`404`.

### Uninstall / rollback (same command family)

```bash
run_dsh plugin --profile web remove dsh-agent-office
```

Observed (exit 0): pnpm removes the dependency (`- dsh-agent-office link:...`),
and `package.json` returns to the original: no `dependencies` key, `bundles`
back to `["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"]`.
`--dump-config | grep -c agent-office` → `0` (row gone, because the bundle layer
is gone).

---

## 3. Installing into the real `~/.dsh/profiles/desktop` (the user's profile)

> Do this only when the app can be restarted (or when you accept the HMR
> behavior below). The steps are the same; `desktop` is an app-owned profile but
> the Desktop CLI is allowed to manage it (`manageDesktopProfile: true` in
> `dsh-desktop-host/lib/cli.js`).

Recommended sequence (idempotent):

```bash
# 0) stop the app first (Cmd-Q) if you want the deterministic path
APP="/Applications/DeepSeek Harness.app"
CLI="$APP/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
run_dsh() { ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/DeepSeek Harness" --expose-internals "$CLI" "$@"; }
PROJ=/Users/vladislav/Documents/deepseek-harness/default-workspace/dsh-agent-office

# 1) backup the profile (cheap insurance; user-authored file)
cp ~/.dsh/profiles/desktop/package.json        ~/.dsh/profiles/desktop/package.json.bak.$(date +%s)
cp ~/.dsh/profiles/desktop/cordis.patch.yml    ~/.dsh/profiles/desktop/cordis.patch.yml.bak.$(date +%s)

# 2) build the client bundle first (the host reads lib/client.js at boot)
cd "$PROJ" && node build.mjs     # -> lib/client.js  (Lead's build)

# 3) install + select the bundle
run_dsh plugin --profile desktop add link:"$PROJ"

# 4) sanity: composed tree contains the row of the plugin's cordis.patch.yml
run_dsh --profile desktop --dump-config | grep -B2 -A3 'agent-office'

# 5) start the app again
open -a "DeepSeek Harness"
```

Explicit row fallback (if you prefer NOT to select the package as a bundle —
e.g. it has no `dsh.bundle.patch`): keep/add `- insert: [{id, name}]` in
`~/.dsh/profiles/desktop/cordis.patch.yml` and make the package resolvable in
`~/.dsh/profiles/desktop/node_modules/` (symlink or `pnpm add link:`). This is
the §1 flow applied to the desktop profile; the user's profile patch file is
user-authored and must be edited as text (keep a `.bak.<ts>` copy).

### What has to restart

- `dsh-plugin-manager` / `dsh-app-boot` semantics: profile/bundle changes are
  applied by HMR when the composition runs with `profileContext` (the Desktop and
  Web apps do); otherwise the change waits for the next launch. `dsh-base` patch
  comment: *"Profile configuration reloads by default; module roots are opt-in"*
  (`root: []`). Headless/ACP/SDK templates are **startup-only** (restart
  required).
- A package whose resolved location changed, or a changed host module, yields
  `restart-required` (`restartReason: package-moved | no-hmr | <pending module>`)
  from the in-app Plugins page. The safe rule: **restart after installing a new
  local plugin**; it also guarantees the browser gets the new boot graph.
- The browser page follows module-graph updates over the HMR transport
  (`dsh-client-modules` README) and can load a newly enabled ordinary plugin
  without a page refresh. A hard refresh (`Cmd-R`) is a harmless fallback.
- Editing `lib/client.js`/`lib/index.js` of a **linked** package later: HMR
  watches profile configuration, not arbitrary module roots (`root: []`), so the
  modified file is picked up at the next recomposition (page Plugins action /
  profile patch edit) or on app restart. The browser bundle revision is derived
  from file mtime/ctime/size, so a rebuilt `lib/client.js` is reloaded then.

### Rollback

```bash
# full uninstall (dependency + bundle selection + loader layer)
run_dsh plugin --profile desktop remove dsh-agent-office
# then restart the app
```

If the app no longer boots because of the plugin:
1. Quit the app.
2. Restore the backups: `cp package.json.bak.<ts> package.json` and
   `cp cordis.patch.yml.bak.<ts> cordis.patch.yml`.
3. Or let DSH recover the profile: `dsh rescue --from-default-profile desktop`
   (per `dsh --help`), which resets the profile patch/bundle list while keeping
   installed packages and other manifest fields.
4. Start the app; the plugin package under `node_modules` can be removed later
   with `pnpm remove` / `dsh plugin remove`.

Nothing outside `~/.dsh/profiles/desktop/` is modified by an install
(`package.json`, `pnpm-lock.yaml`, `node_modules/`, optionally
`.plugin-manager/` logs). Application data/sessions are untouched.

---

## 4. Why this proves the real plugin will load

- The probe's `package.json` is the same shape as `dsh-agent-office`
  (`dsh.bundle.patch`, `dsh.client.platform: "web"`, `exports["./client"]`,
  `main`/`exports["."]` for the host half).
- The probe's `lib/client.js` is the exact hand-written ModuleLoader bundle shape
  Lead's `build.mjs` will emit: `window.__ModuleLoader__.load({id, factory})`,
  `require('react')`, `exports.apply/inject`, the same two registrations
  (`main` keyed `office` + `sidebar.panellist` id `office`) and the same
  `ctx.slots.inject` usage.
- The probe's `lib/index.js` registers a real `agentOffice` projection with
  `inject: ['sessionProjections']` and the exact definition shape from
  `api-notes.md` Q9; the headless boot logged successful activation.
- Artifacts of the proof (left under `/tmp`, disposable):
  - `/tmp/dshtest-scout/` — manual flow: `dump1.txt`, `web.log`, `index.html`,
    `cookies.txt`, `boot.json`, `office-bundle.js`, `batch.js`
  - `/tmp/dshtest-scout2/` — CLI flow: `plugin-add.log`, `dump.txt`, `web.log`,
    `index.html`, `boot.json`, `entry.js`, `batch.js`, `plugin-remove.log`
