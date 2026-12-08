#!/bin/sh
# dsh-agent-office — install / uninstall for one DSH profile.
#
#   ./install.sh                 build (if needed) + install into the profile, then verify composition
#   ./install.sh --uninstall     remove the dependency/bundle and the manual fallback rows
#   ./install.sh --manual        legacy wiring: node_modules symlink + insert row in cordis.patch.yml
#   ./install.sh --dry-run       print the commands without running them
#
# Primary path (verified end-to-end against DSH 0.2.1-rc.3):
#   dsh plugin --profile <profile> add link:<project dir>
# This adds a `link:` dependency, appends the package to `dsh.profile.bundles`,
# and the package's own `dsh.bundle.patch` contributes the loader row. No manual
# edit of cordis.patch.yml is involved.
#
# After a successful install RESTART DeepSeek Harness: the host half registers
# the `agentOffice` session projection at boot, and a restart guarantees the new
# browser boot graph. Do NOT mix the primary path with --manual: two loader rows
# with id `agent-office` break profile boot.
set -eu

PROFILE="${DSH_PROFILE:-desktop}"
DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
PROFILE_DIR="$DSH_HOME_DIR/profiles/$PROFILE"
PATCH_FILE="$PROFILE_DIR/cordis.patch.yml"
PROJECT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
APP="${DSH_APP:-/Applications/DeepSeek Harness.app}"
APP_BIN="$APP/Contents/MacOS/DeepSeek Harness"
CLI_JS="$APP/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
BEGIN_MARK="# >>> dsh-agent-office >>>"
END_MARK="# <<< dsh-agent-office <<<"
MODE=install
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --uninstall) MODE=uninstall ;;
    --manual) MODE=manual-install ;;
    --manual-uninstall) MODE=manual-uninstall ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "install.sh: unknown argument: $arg" >&2; exit 2 ;;
  esac
done

fail() { echo "install.sh: $*" >&2; exit 1; }
say() { echo "install.sh: $*"; }
run() {
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

# `dsh` launcher: prefer a PATH install, fall back to the packaged app CLI.
resolve_cli() {
  if command -v dsh >/dev/null 2>&1; then
    echo "dsh"
    return 0
  fi
  [ -x "$APP_BIN" ] || fail "no dsh on PATH and no app binary at $APP_BIN"
  [ -f "$CLI_JS" ] || fail "packaged CLI not found: $CLI_JS"
  echo "$APP_BIN|$CLI_JS"
}
run_dsh() {
  cli=$(resolve_cli)
  if [ "$cli" = "dsh" ]; then
    run dsh "$@"
  else
    run env ELECTRON_RUN_AS_NODE=1 "$APP_BIN" --expose-internals "$CLI_JS" "$@"
  fi
}
run_node() {
  if command -v node >/dev/null 2>&1; then
    run node "$@"
  else
    # Electron's bundled Node runs plain scripts when asked to.
    [ -x "$APP_BIN" ] || fail "no node on PATH and no app binary at $APP_BIN"
    run env ELECTRON_RUN_AS_NODE=1 "$APP_BIN" "$@"
  fi
}

ensure_built() {
  if [ -f "$PROJECT_DIR/lib/client.js" ] && [ -f "$PROJECT_DIR/lib/index.js" ]; then
    [ "$DRY_RUN" -eq 0 ] && say "using existing lib/client.js ($(wc -c < "$PROJECT_DIR/lib/client.js" | tr -d ' ') bytes)"
    return 0
  fi
  say "building lib/client.js"
  run_node "$PROJECT_DIR/build.mjs"
}

manual_remove_block() {
  [ -f "$PATCH_FILE" ] || return 0
  grep -qF "$BEGIN_MARK" "$PATCH_FILE" || return 0
  run cp "$PATCH_FILE" "$PATCH_FILE.bak.dsh-agent-office"
  if [ "$DRY_RUN" -eq 0 ]; then
    tmp="$PATCH_FILE.tmp.$$"
    awk -v begin="$BEGIN_MARK" -v end="$END_MARK" '
      $0 == begin { skip = 1; next }
      $0 == end { skip = 0; next }
      skip != 1 { print }
    ' "$PATCH_FILE" > "$tmp"
    mv "$tmp" "$PATCH_FILE"
    # A comments-only document parses as null, which the loader rejects; restore
    # the empty top-level array a fresh profile ships with.
    if ! grep -qE '^[^#[:space:]]' "$PATCH_FILE"; then
      printf '[]\n' >> "$PATCH_FILE"
    fi
  fi
  say "removed the manual loader row from $PATCH_FILE"
}

manual_install() {
  [ -d "$PROFILE_DIR" ] || fail "profile not found: $PROFILE_DIR (set DSH_PROFILE/DSH_HOME)"
  [ -f "$PATCH_FILE" ] || fail "profile patch not found: $PATCH_FILE"
  if grep -q '"dsh-agent-office"' "$PROFILE_DIR/package.json" 2>/dev/null; then
    fail "the bundle path already manages dsh-agent-office in this profile; use ./install.sh --uninstall first (mixing paths duplicates the loader row)"
  fi
  ensure_built
  run mkdir -p "$PROFILE_DIR/node_modules"
  run rm -f "$PROFILE_DIR/node_modules/dsh-agent-office"
  run ln -s "$PROJECT_DIR" "$PROFILE_DIR/node_modules/dsh-agent-office"
  say "linked $PROFILE_DIR/node_modules/dsh-agent-office -> $PROJECT_DIR"
  if grep -qF "$BEGIN_MARK" "$PATCH_FILE"; then
    say "loader row already present in $PATCH_FILE"
  else
    run cp "$PATCH_FILE" "$PATCH_FILE.bak.dsh-agent-office"
    if [ "$DRY_RUN" -eq 0 ]; then
      tmp="$PATCH_FILE.tmp.$$"
      # A fresh profile ships the whole document as `[]`; appending a second
      # top-level sequence is invalid YAML, so drop the empty-array line first.
      grep -vE '^[[:space:]]*\[\][[:space:]]*$' "$PATCH_FILE" > "$tmp" || true
      {
        printf '%s\n' "$BEGIN_MARK"
        printf '%s\n' '- insert:'
        printf '%s\n' '    - id: agent-office'
        printf '%s\n' '      name: dsh-agent-office'
        printf '%s\n' "$END_MARK"
      } >> "$tmp"
      mv "$tmp" "$PATCH_FILE"
    fi
    say "added the loader row to $PATCH_FILE (backup: $PATCH_FILE.bak.dsh-agent-office)"
  fi
}

verify_composition() {
  say "verifying the composed profile (read-only)"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "[dry-run] dsh --profile $PROFILE --dump-config | grep agent-office"
    return 0
  fi
  dump=$(run_dsh --profile "$PROFILE" --dump-config 2>&1) || true
  if printf '%s\n' "$dump" | grep -q 'agent-office'; then
    printf '%s\n' "$dump" | grep -B2 -A2 'agent-office' | sed 's/^/    /'
    say "composition OK"
    return 0
  fi
  if printf '%s\n' "$dump" | grep -qi 'managed exclusively by the Electron application'; then
    # The Desktop profile refuses CLI composition reads; verify the same facts
    # from the files the loader will read on the next launch instead.
    if ! grep -q '"dsh-agent-office"' "$PROFILE_DIR/package.json" 2>/dev/null; then
      fail "dsh-agent-office is missing from $PROFILE_DIR/package.json"
    fi
    if ! grep -q 'dsh-agent-office' "$PROFILE_DIR/package.json" || ! test -e "$PROFILE_DIR/node_modules/dsh-agent-office"; then
      fail "dsh-agent-office is not resolvable from the desktop profile"
    fi
    say "desktop profile is app-managed (CLI composition reads are refused)."
    say "verified on disk: dependency present in package.json and node_modules/dsh-agent-office resolves;"
    say "the app composes and verifies the row on its next launch."
    return 0
  fi
  printf '%s\n' "$dump" | tail -20 >&2
  fail "profile composition failed after install — run ./install.sh --uninstall to roll back"
}

case "$MODE" in
  install)
    ensure_built
    # A previous --manual wiring would duplicate the loader row id and break
    # profile boot, so the primary path removes it first.
    manual_remove_block
    run rm -f "$PROFILE_DIR/node_modules/dsh-agent-office"
    run_dsh plugin --profile "$PROFILE" add "link:$PROJECT_DIR"
    verify_composition
    echo
    if [ "$DRY_RUN" -eq 1 ]; then
      say "dry run complete — no changes were made."
    else
      say "installed. Restart DeepSeek Harness (Cmd-Q, then open it again), then click «Офис» in the sidebar."
      say "uninstall: ./install.sh --uninstall"
    fi
    ;;
  uninstall)
    run_dsh plugin --profile "$PROFILE" remove dsh-agent-office || true
    manual_remove_block
    run rm -f "$PROFILE_DIR/node_modules/dsh-agent-office"
    say "removed. Restart DeepSeek Harness to unload the plugin."
    ;;
  manual-install)
    manual_install
    verify_composition
    echo
    say "installed via the manual fallback (symlink + profile patch). Restart the app."
    ;;
  manual-uninstall)
    manual_remove_block
    run rm -f "$PROFILE_DIR/node_modules/dsh-agent-office"
    say "manual fallback removed. Restart the app."
    ;;
esac
