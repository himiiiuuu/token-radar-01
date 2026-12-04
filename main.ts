#!/usr/bin/env node
// Token Launch Radar: score the sealed snapshot and hand in board.json, data.js,
// the dashboard, the screenshots and dossier.json.
//
//   node main.ts                      reads /input/snapshot.json, writes /output
//   node main.ts --input <dir|file> --output <dir>
//   MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input <dir|file>
//
// Run it twice and the bytes must match.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const ARGS = process.argv.slice(2);

/** The value after `--name <value>` or `--name=<value>`, else the fallback. */
function flag(name: string, fallback: string): string {
  const i = ARGS.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < ARGS.length) return ARGS[i + 1]!;
  const eq = ARGS.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

function die(message: string): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(1);
}

const inputArg = flag('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) die(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const outDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) die(`the model wrote a board the gate refuses: ${problem}`);
if (board.length < 100 || board.length > 4000) die(`board has ${board.length} rows, needs 100..4000`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** One directory's regular files into `into`, skipping dotfiles; returns the names copied. */
function copyFlat(from: string, into: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(into, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(into, name));
    names.push(name);
  }
  return names;
}

const dashFiles = copyFlat(join(here, 'dashboard'), join(outDir, 'dashboard'));
const shotFiles = copyFlat(join(here, 'screenshots'), join(outDir, 'screenshots'));
if (shotFiles.length < 3) die(`screenshots/ holds ${shotFiles.length} image${shotFiles.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
const shotName = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
for (const name of shotFiles) {
  if (!shotName.test(name)) die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
const dossier = buildDossier(outDir, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
if (dossier.length > 1_572_864) die(`dossier ${dossier.length} bytes exceeds 1,572,864`);
writeFileSync(join(outDir, 'dossier.json'), dossier);

// A last check before the grader reads anything: the dashboard's rows must be the
// board's rows, in the same order, with the same implied values.
const boardRows = JSON.parse(readFileSync(join(outDir, 'board.json'), 'utf8')).rows as Array<Record<string, unknown>>;
const dataText = readFileSync(join(outDir, 'data.js'), 'utf8');
const parsed = JSON.parse(dataText.replace(/^window\.RADAR\s*=\s*/, '').replace(/;\s*$/, '')) as Record<string, unknown>;
const dataRows = parsed.rows as Array<Record<string, unknown>>;
if (!Array.isArray(dataRows) || dataRows.length !== boardRows.length) die(`dashboard data has ${Array.isArray(dataRows) ? dataRows.length : 0} rows against the board's ${boardRows.length}`);
for (let i = 0; i < boardRows.length; i++) {
  const a = boardRows[i]!;
  const b = dataRows[i]!;
  if (a.slug !== b.slug || a.implied_value_usd !== b.implied_value_usd || a.rank !== b.rank) {
    die(`row ${i + 1}: board ${String(a.slug)} $${String(a.implied_value_usd)} != dashboard ${String(b.slug)} $${String(b.implied_value_usd)}`);
  }
}

process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token-radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')} (${dashFiles.length} files), ${join(outDir, 'screenshots')} (${shotFiles.length} images) and ${join(outDir, 'dossier.json')}; dashboard rows match the board (${boardRows.length})\n`,
);
