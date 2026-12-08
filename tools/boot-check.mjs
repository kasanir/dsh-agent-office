#!/usr/bin/env node
/**
 * End-to-end boot check for the plugin against a throwaway DSH home.
 *
 * What it proves, without touching the user's profile or running app:
 *   1. the package manifest + profile loader row compose (`--dump-config`);
 *   2. the host half boots (the web app starts with the row enabled);
 *   3. the boot graph served to the browser contains `dsh-agent-office`;
 *   4. the served client bundle is our ModuleLoader bundle (HTTP 200).
 *
 * Usage: node tools/boot-check.mjs [--keep] [--profile web] [--timeout 120]
 * Exit code 0 = all checks passed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP_BINARY = '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
const CLI_ENTRY = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js';
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PATCH_BEGIN = '# >>> dsh-agent-office >>>';
const PATCH_END = '# <<< dsh-agent-office <<<';

const argv = process.argv.slice(2);
const keep = argv.includes('--keep');
const profileFlag = argv.indexOf('--profile');
const profile = profileFlag >= 0 ? argv[profileFlag + 1] : 'web';
const timeoutFlag = argv.indexOf('--timeout');
const bootTimeoutMs = (timeoutFlag >= 0 ? Number(argv[timeoutFlag + 1]) : 120) * 1000;

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-office-boot-'));
let webOutput = '';
const profileDir = path.join(home, 'profiles', profile);
let child;
let passed = 0;
let failed = 0;

function log(step, message) {
  console.log(`[${step}] ${message}`);
}
function ok(step, message) {
  passed += 1;
  console.log(`  ok   ${message}`);
}
function bad(step, message) {
  failed += 1;
  console.error(`  FAIL ${message}`);
}
function die(message) {
  console.error(`boot-check: ${message}`);
  cleanup();
  process.exit(1);
}
function cleanup() {
  if (child !== undefined && child.exitCode === null) {
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1500).unref();
  }
  if (!keep) {
    try { fs.rmSync(home, { recursive: true, force: true }); } catch {}
  } else {
    console.log(`kept temp home: ${home}`);
  }
}
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });

function runCli(args, { capture = true } = {}) {
  return new Promise((resolve) => {
    const proc = spawn(APP_BINARY, ['--expose-internals', CLI_ENTRY, ...args], {
      env: { ...process.env, DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => { stdout += chunk; });
    proc.stderr.on('data', (chunk) => { stderr += chunk; });
    proc.on('error', (error) => resolve({ code: -1, stdout, stderr: `${stderr}\n${error.message}` }));
    proc.on('close', (code) => resolve({ code, stdout: capture ? stdout : '', stderr }));
  });
}

function installIntoProfile() {
  const nodeModules = path.join(profileDir, 'node_modules');
  fs.mkdirSync(nodeModules, { recursive: true });
  const link = path.join(nodeModules, 'dsh-agent-office');
  if (fs.existsSync(link) || fs.lstatSync(link, { throwIfNoEntry: false }) !== undefined) fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(PLUGIN_ROOT, link, 'dir');
  const patchFile = path.join(profileDir, 'cordis.patch.yml');
  const current = fs.readFileSync(patchFile, 'utf8');
  if (!current.includes(PATCH_BEGIN)) {
    const block = `${PATCH_BEGIN}\n- insert:\n    - id: agent-office\n      name: dsh-agent-office\n${PATCH_END}\n`;
    // A freshly materialized profile ships the document `[]`; a second
    // top-level sequence after it is invalid YAML, so replace it.
    const body = current
      .split('\n')
      .filter((line) => !/^\s*\[\]\s*$/u.test(line))
      .join('\n')
      .replace(/\s*$/u, '');
    fs.writeFileSync(patchFile, `${body + (body === '' ? '' : '\n')}${block}`);
  }
}

async function waitForUrl(proc, timeoutMs) {
  return await new Promise((resolve, reject) => {
    let buffer = '';
    const deadline = setTimeout(() => reject(new Error(`timed out after ${timeoutMs / 1000}s waiting for the web URL`)), timeoutMs);
    const onData = (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/u);
      if (match !== null) {
        clearTimeout(deadline);
        proc.stdout.off('data', onData);
        resolve({ url: match[0], output: buffer });
      }
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', (chunk) => { buffer += chunk.toString(); });
    proc.on('error', (error) => { clearTimeout(deadline); reject(error); });
    proc.on('close', (code) => { clearTimeout(deadline); reject(new Error(`web exited with ${code}: ${buffer.slice(-2000)}`)); });
  });
}

/** Parse the boot manifest embedded in the served single-page shell. */
function parseBootManifest(html) {
  const marker = 'globalThis["__DSH_BOOT__"] = ';
  const start = html.indexOf(marker);
  if (start < 0) throw new Error('served HTML has no __DSH_BOOT__ manifest');
  const from = start + marker.length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = from; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(from, index + 1));
    }
  }
  throw new Error('unterminated __DSH_BOOT__ manifest');
}

async function main() {
  if (!fs.existsSync(APP_BINARY)) die(`app binary missing: ${APP_BINARY}`);
  log('prepare', `temp home ${home}, profile ${profile}`);

  const first = await runCli(['--profile', profile, '--dump-config']);
  if (first.code !== 0) die(`profile materialization failed (${first.code}): ${first.stderr.slice(-800)}`);
  ok('prepare', 'profile template materialized');

  installIntoProfile();
  ok('install', `symlinked ${PLUGIN_ROOT} into the temp profile`);

  const dump = await runCli(['--profile', profile, '--dump-config']);
  if (dump.code !== 0) die(`dump-config failed after install (${dump.code}): ${dump.stderr.slice(-1200)}`);
  if (!dump.stdout.includes('agent-office') || !dump.stdout.includes('dsh-agent-office')) {
    die('composed profile does not contain the agent-office row');
  }
  ok('compose', 'loader row `agent-office` -> `dsh-agent-office` is composed');

  child = spawn(APP_BINARY, ['--expose-internals', CLI_ENTRY, 'web', '--port', '0', '--host', '127.0.0.1', '--no-open'], {
    env: { ...process.env, DSH_HOME: home, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Host-plugin activation failures are warnings, not fatal: the web app keeps
  // serving. Keep every byte so the final checks can reject a false green.
  child.stdout.on('data', (chunk) => { webOutput += chunk.toString(); });
  child.stderr.on('data', (chunk) => { webOutput += chunk.toString(); });
  const { url } = await waitForUrl(child, bootTimeoutMs);
  ok('boot', `web app is serving (${url.replace(/token=.*/u, 'token=…')})`);

  const tokenRes = await fetch(url, { redirect: 'manual' });
  const setCookie = tokenRes.headers.getSetCookie();
  if (tokenRes.status !== 303 && tokenRes.status !== 302) die(`token exchange returned ${tokenRes.status}`);
  const cookie = setCookie.map((row) => row.split(';')[0]).join('; ');
  const indexUrl = new URL(tokenRes.headers.get('location') ?? './', url);
  const indexRes = await fetch(indexUrl, { headers: { cookie } });
  if (indexRes.status !== 200) die(`index fetch returned ${indexRes.status}`);
  const html = await indexRes.text();
  ok('serve', `index page served (${html.length} bytes)`);

  const boot = parseBootManifest(html);
  const entry = boot.entries.find((row) => row.id === 'dsh-agent-office');
  if (entry === undefined) die(`boot graph has no dsh-agent-office entry (ids: ${boot.entries.map((row) => row.id).join(', ')})`);
  ok('graph', `boot graph entry present: ${entry.id} rev=${entry.rev}`);

  const bundleUrl = new URL(entry.url, indexUrl);
  const bundleRes = await fetch(bundleUrl, { headers: { cookie } });
  if (bundleRes.status !== 200) die(`client bundle fetch returned ${bundleRes.status}`);
  const bundle = await bundleRes.text();
  if (!bundle.includes('__ModuleLoader__.load') || !bundle.includes('"dsh-agent-office"')) {
    die('served bundle is not the dsh-agent-office ModuleLoader bundle');
  }
  ok('bundle', `client bundle served (${Buffer.byteLength(bundle, 'utf8')} bytes, ModuleLoader format)`);
  const hasPanel = bundle.includes("'office'");
  if (!hasPanel) bad('bundle', 'bundle does not contain the `office` panel id');
  else ok('bundle', 'office panel registration found');
  const hasProjection = bundle.includes('deriveOfficeState') || bundle.includes('Office');
  if (!hasProjection) bad('bundle', 'bundle does not contain the office implementation');
  else ok('bundle', 'office implementation found');

  // A host half that fails to activate still serves a green client bundle.
  const diagnostics = webOutput
    .split('\n')
    .filter((line) => /did not activate|failed to apply|cannot get property|agent-office[^\n]*Error/i.test(line));
  if (diagnostics.length > 0) {
    for (const line of diagnostics.slice(0, 5)) bad('host', line.trim());
  } else {
    ok('host', 'no plugin activation diagnostics in the web log');
  }
}

try {
  await main();
} catch (error) {
  failed += 1;
  console.error(`  FAIL ${error instanceof Error ? error.message : String(error)}`);
}
cleanup();
console.log(`\nboot-check: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
