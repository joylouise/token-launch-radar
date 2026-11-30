// Vivid Falcon Labs token launch radar — entrypoint (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot (default /input/snapshot.json, or --input <file|dir>),
// scores the pre-token protocols with the comparables model in lib/model.ts, and writes the
// hand-in to the output directory (default /output, or MAKEFUN_OUTPUT_DIR outside the grader):
//   board.json    the ranked board the gate reads
//   data.js       window.RADAR, the dashboard's data, written beside dashboard/
//   dashboard/    this repository's static page, copied across
//   screenshots/  this repository's three dashboard screenshots, copied across
//   dossier.json  the judge's summary, built last with vendor/makefun-board.ts
//
// The program is deterministic: the same snapshot writes the same bytes on every run.
//
// Run it locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

/** The gate's own caps, restated so a bad hand-in fails here first, not on the server. */
const DOSSIER_TEXT_MAX = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--name value` or `--name=value` from the arguments, else the fallback. */
function argument(name: string, fallback: string): string {
  const at = process.argv.indexOf('--' + name);
  if (at >= 0 && process.argv[at + 1] !== undefined) return process.argv[at + 1]!;
  const inline = process.argv.find((a) => a.startsWith('--' + name + '='));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write('falcon radar: ' + message + '\n');
  process.exit(1);
}

const inputArg = argument('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath} — pass --input <snapshot.json|directory> or mount the sealed /input`);
}
const outputDir = argument('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model produced a board the gate refuses: ${issue}`);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy a directory's regular files (dotfiles skipped) into the output; returns the names. */
function copyDirectory(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

const dashboardFiles = copyDirectory(join(repoRoot, 'dashboard'), join(outputDir, 'dashboard'));
if (!dashboardFiles.includes('index.html')) fail('dashboard/ holds no index.html to hand in');

const shots = copyDirectory(join(repoRoot, 'screenshots'), join(outputDir, 'screenshots'));
if (shots.length < 3) fail(`screenshots/ holds ${shots.length} image(s) — hand in 3: the board, a detail view, a filtered view`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: names are letters, digits and . _ -, 1 to 128 characters`);
}

// The dossier goes last: the scorer rebuilds it from this same output and compares bytes.
const dossier = buildDossier(outputDir, {
  text_max_bytes: DOSSIER_TEXT_MAX,
  screenshots: SCREENSHOT_CAPS,
  dashboard: DASHBOARD_CAPS,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

process.stdout.write(
  `falcon radar: ${snapshot.protocols.length} protocols in the snapshot, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows on the board\n` +
    `falcon radar: wrote board.json, data.js, dashboard/ (${dashboardFiles.length} files), screenshots/ (${shots.length} images) and dossier.json to ${outputDir}\n`,
);
