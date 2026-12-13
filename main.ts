// Token Launch Radar — the entry program (Node 22, standard library only, no build step).
//
// Reads the sealed DefiLlama snapshot, scores every pre-token protocol with the peer-multiple model
// in lib/model.ts, and writes the hand-in to the output directory:
//
//   board.json    the ranked board (watchlist covered in full, early rows below the floor)
//   data.js       the dashboard's dataset, written beside the page it renders
//   dashboard/    a copy of this repository's static page (index.html, app.css, app.js)
//   screenshots/  a copy of this repository's three dashboard screenshots
//   dossier.json  buildDossier's summary of the dashboard and screenshots, written last because
//                 the scorer rebuilds it from the same output and compares it byte for byte
//
// Run it the way the grader does, or locally with MAKEFUN_OUTPUT_DIR standing in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

/** The dossier's text cap and the scorer's caps for the copies this program makes. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value of `--name value` or `--name=value` in the arguments, or the fallback. */
function argValue(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < args.length) return args[at + 1]!;
  const glued = args.find((a) => a.startsWith(`--${name}=`));
  return glued === undefined ? fallback : glued.slice(name.length + 3);
}

function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

// --- read and score the snapshot -------------------------------------------------------------

const inputArg = argValue('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = argValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

let snapshot;
let board;
let radar;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
  ({ board, radar } = buildRadar(snapshot));
} catch (err) {
  fail(err instanceof Error ? err.message : String(err), 2);
}
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`, 1);

// --- write the board and the dashboard's data -------------------------------------------------

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

// --- copy the page and the screenshots --------------------------------------------------------

/** Copy a directory's regular files into the output, skipping dot-names; returns the names copied. */
function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const pageFiles = copyTree(join(repoDir, 'dashboard'), join(outDir, 'dashboard'));
if (!pageFiles.includes('index.html')) fail('dashboard/ holds no index.html to hand in', 1);

const shots = copyTree(join(repoDir, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  fail(`screenshots/ holds ${shots.length} images: hand in 3 or 4 (the board, a detail view, a filtered view)`, 1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
}

// --- the dossier, last ------------------------------------------------------------------------

writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols read, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows ranked (${radar.above_floor_size} above-floor finds, ${radar.early_size} early below the floor, ${radar.live_size} trading protocols set aside as reference)\n` +
    `token radar: fitted growth weight ${radar.validation.growth_weight}, maturity span ${radar.validation.maturity_span}, size exponent ${radar.validation.size_exponent} ` +
    `by leave-one-out on ${radar.validation.protocols} tokenised protocols (median error x/${radar.validation.error_factor}, ` +
    `${radar.validation.within_2x_pct}% within 2x)\n` +
    `token radar: launch odds ${radar.odds_model.folds}-fold CV on ${radar.odds_model.total} protocols: Brier ${radar.odds_model.brier.toFixed(4)}, AUC ${radar.odds_model.auc.toFixed(4)}\n` +
    `token radar: ${radar.accounting.total}/${snapshot.protocols.length} protocols accounted across ${radar.accounting.lanes.length} lanes (asserted=${radar.accounting.asserted})\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images) and dossier.json to ${outDir}\n`,
);
