# probe/ — minimal working-shaped DSH plugin (api-scout)

The smallest real dual-half plugin that exercises the exact registration shapes
`dsh-agent-office` needs. It is the reference Lead mirrors in `build.mjs` /
`src/client-entry.js`.

| file | role |
|---|---|
| `package.json` | `dsh.bundle.patch` (loader row), `dsh.client.platform: "web"`, `exports["./client"]`, `main`/`exports["."]` |
| `cordis.patch.yml` | one `insert` row (`id: agent-office`, `name: dsh-agent-office`) |
| `lib/index.js` | host half: `inject: ['sessionProjections']`, registers the `agentOffice` projection (message fold + wire view), logs an activation breadcrumb |
| `lib/client.js` | browser half: hand-written `window.__ModuleLoader__.load({id, factory})` bundle; registers a root-scope keyed `main` panel `key: 'office'` **and** the matching `sidebar.panellist` row `id: 'office'`, plus `ru`/`en` locale dicts |

Both JS files pass `node --check`:

```bash
NODE=~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node
$NODE --check probe/lib/index.js && $NODE --check probe/lib/client.js
```

## Run it (temp profile, never the user's profile)

```bash
APP="/Applications/DeepSeek Harness.app"
CLI="$APP/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
run_dsh() { ELECTRON_RUN_AS_NODE=1 "$APP/Contents/MacOS/DeepSeek Harness" --expose-internals "$CLI" "$@"; }

export DSH_HOME=/tmp/dshtest-probe
rm -rf "$DSH_HOME" && mkdir -p "$DSH_HOME"
run_dsh --profile web --dump-config >/dev/null          # create profile from template
run_dsh plugin --profile web add link:"$PWD/probe"      # dependency + bundle selection
run_dsh --profile web --dump-config | grep -A2 agent-office
run_dsh --profile web --port 52431 --host 127.0.0.1 --no-open
```

Then open the printed `http://127.0.0.1:52431/?token=...` URL: sidebar shows
"Офис"/"Office" with 🏢, the main area shows the empty panel. The server log
prints `[dsh-agent-office/probe] host half active: agentOffice projection registered`.

Exact transcripts, boot-graph evidence and uninstall/rollback steps are in
[`../research/install-flow.md`](../research/install-flow.md); the API contract
behind every call is in [`../research/api-notes.md`](../research/api-notes.md).

> This directory is research scaffolding. It is not listed in the real package's
> `files` and is not shipped; the real plugin's `lib/` is produced by
> `build.mjs` from `src/`.
