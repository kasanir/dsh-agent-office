#!/usr/bin/env node
// Read-only access to the packaged DSH application (app.asar) — for API research.
//
//   node tools/asar.mjs list [substring]
//   node tools/asar.mjs extract <path-inside-asar> <out-dir>
//
// Paths inside the archive start with "dsh/node_modules/..." (no leading slash).
import fs from 'node:fs';
import path from 'node:path';

const ASAR = process.env.DSH_ASAR
  || '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar';

function readHeader() {
  const fd = fs.openSync(ASAR, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const headerSize = head.readUInt32LE(4);
  const jsonSize = head.readUInt32LE(12);
  const json = Buffer.alloc(jsonSize);
  fs.readSync(fd, json, 0, jsonSize, 16);
  return { fd, header: JSON.parse(json.toString('utf8')), dataStart: 8 + headerSize };
}

function walk(node, prefix, out) {
  for (const [name, value] of Object.entries(node.files)) {
    const next = prefix ? `${prefix}/${name}` : name;
    if (value.files) walk(value, next, out);
    else out.push({ path: next, size: value.size, offset: Number(value.offset) });
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === 'list') {
  const { fd, header } = readHeader();
  fs.closeSync(fd);
  const all = [];
  walk(header, '', all);
  const needle = args[0];
  const rows = needle === undefined ? all : all.filter((row) => row.path.includes(needle));
  for (const row of rows) console.log(`${String(row.size).padStart(9)}  ${row.path}`);
  console.log(`\n${rows.length} entries of ${all.length}`);
} else if (command === 'extract') {
  const [inside, outDir] = args;
  if (inside === undefined || outDir === undefined) {
    console.error('usage: node tools/asar.mjs extract <path-inside-asar> <out-dir>');
    process.exit(2);
  }
  const { fd, header, dataStart } = readHeader();
  let node = header;
  for (const part of inside.split('/').filter(Boolean)) {
    if (node.files === undefined || node.files[part] === undefined) {
      console.error(`not found: ${inside}`);
      process.exit(1);
    }
    node = node.files[part];
  }
  if (node.files === undefined) {
    const dest = path.resolve(outDir);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const body = Buffer.alloc(node.size);
    fs.readSync(fd, body, 0, node.size, dataStart + Number(node.offset));
    fs.writeFileSync(dest, body);
    console.log(`file -> ${dest}`);
  } else {
    const root = path.resolve(outDir);
    const files = [];
    walk(node, '', files);
    for (const file of files) {
      const dest = path.join(root, file.path);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const body = Buffer.alloc(file.size);
      fs.readSync(fd, body, 0, file.size, dataStart + file.offset);
      fs.writeFileSync(dest, body);
    }
    console.log(`dir (${files.length} files) -> ${root}`);
  }
  fs.closeSync(fd);
} else {
  console.error('usage: node tools/asar.mjs list [substring] | extract <path> <out-dir>');
  process.exit(2);
}
