# research/ref — extracted evidence bundles

Byte-for-byte copies of the packaged-app bundles cited in
[`../api-notes.md`](../api-notes.md), extracted read-only from

```
/Applications/DeepSeek Harness.app/Contents/Resources/app.asar
```

with `node tools/asar.mjs extract <path-inside-asar> <dest>` (DSH `0.2.1-rc.3`,
commit `be72761`). They are here so the line citations in `api-notes.md` remain
verifiable after `/tmp` is wiped; re-extract the same paths from the asar if a
newer app version is used.

| file here | asar path |
|---|---|
| `renderer-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-renderer/lib/client.js` |
| `layout-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-layout/lib/client.js` |
| `sidebar-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-sidebar/lib/client.js` |
| `plugin-manager-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/client.js` |
| `agent-team-client.js` | `dsh/node_modules/@deepseek-ai/dsh-experimental-client-ui-agent-team/lib/client.js` |
| `ui-session-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-session/lib/client.js` |
| `ui-workspace-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-workspace/lib/client.js` |
| `api-session-controller-client.js` | `dsh/node_modules/@deepseek-ai/dsh-api-session-controller/lib/client.js` |
| `session-controller-control.host.js` | `dsh/node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/control.js` |
| `session-projection-index.host.js` | `dsh/node_modules/@deepseek-ai/dsh-session-projection/lib/index.js` |
| `client-locale-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-locale/lib/client.js` |
| `client-modules-index.host.js` | `dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js` |
| `client-modules-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/client.js` |
| `ui-theme-client.js` | `dsh/node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js` |
| `known-event-types.host.js` | `dsh/node_modules/@deepseek-ai/dsh-session/lib/types/known-event-types.js` |

Notes:

- `@deepseek-ai/dsh-client-ui-slots` is not shipped as a package; its runtime is
  vendored in the web frontend bundle
  `dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/index-BXV-oxvX.js`
  (single file, ~941 KB) — extract on demand, not copied here.
- These are build artifacts of third-party/MIT packages, kept only as local
  research evidence; they are not part of the plugin's `files` list and are not
  loaded at runtime.
