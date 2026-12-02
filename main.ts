// Sunset Apex GP — the hand-in program.
//
// "Make the best racing game" (best-racing-game-20261202-2000) asks for a
// Node 22 program at the root of the entry repository that hands the game
// in: it stages the playable game and its screenshots into the output
// directory and writes the dossier the scorer compares byte for byte.
//
// What it stages:
//   game/         the playable game — Sunset Apex GP, a top-down 2D circuit
//                 racer: 3 laps of the Sunset Apex circuit against three AI
//                 rivals, with drifting, wall scrapes, lap times, a live
//                 position, a speed readout and a minimap. Static files a
//                 desktop browser loads offline from game/index.html.
//   screenshots/  four real renders of the game (the first by name is the
//                 cover): the start lights, a mid-race duel, a battle for
//                 position and the finish.
//
// What it writes:
//   dossier.json  the dossier buildDossier writes from the staged game/ and
//                 screenshots/, under the bounty gate's caps.
//
// How it runs:
//   node main.ts                          (in the grader: /output is the target)
//   MAKEFUN_OUTPUT_DIR=out node main.ts  (locally: out/ is the target)
//
// The output directory is emptied of its own entries first — never the
// directory itself, which the grader mounts writable — then filled with
// exactly game/, screenshots/ and dossier.json, so two runs write the
// same bytes. Standard library only; no network, no build step.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

/** The caps the bounty gate hands buildDossier (competition.yaml, "The gate"). */
const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** The most bytes the gate allows dossier.json (competition.yaml, "The gate"). */
const DOSSIER_MAX_BYTES = 1572864;

/** The folders of this repository the hand-in stages, in staging order. */
const STAGED_DIRS = ['game', 'screenshots'] as const;

/** Where the hand-in goes: the grader's /output, or MAKEFUN_OUTPUT_DIR outside it. */
function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? '';
  return resolve(fromEnv === '' ? '/output' : fromEnv);
}

/** The repository root: the directory this file sits in. */
function repoRoot(): string {
  return resolve(fileURLToPath(new URL('.', import.meta.url)));
}

/**
 * Empty a directory of its own entries, leaving the directory itself in
 * place: the grader mounts /output writable but read-only above it, so
 * removing the directory itself would fail where removing its children
 * succeeds.
 */
function emptyDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

/** Copy one of the repository's staged folders into the output directory. */
function stageFolder(root: string, out: string, name: (typeof STAGED_DIRS)[number]): void {
  const source = join(root, name);
  if (!existsSync(source)) throw new Error(`main.ts: ${name}/ is missing from the repository`);
  cpSync(source, join(out, name), { recursive: true });
}

/** Count the files under a directory, for the run summary. */
function countFiles(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    total += entry.isDirectory() ? countFiles(join(dir, entry.name)) : 1;
  }
  return total;
}

function main(): void {
  const root = repoRoot();
  const out = outputDir();
  emptyDir(out);
  for (const name of STAGED_DIRS) stageFolder(root, out, name);
  const dossier = buildDossier(out, DOSSIER_CAPS);
  if (dossier.byteLength > DOSSIER_MAX_BYTES) {
    throw new Error(`main.ts: dossier.json would be ${dossier.byteLength} bytes, over the ${DOSSIER_MAX_BYTES} the gate allows`);
  }
  writeFileSync(join(out, 'dossier.json'), dossier);
  const gameFiles = countFiles(join(out, 'game'));
  const shots = readdirSync(join(out, 'screenshots')).length;
  console.log(`Sunset Apex GP handed in to ${out}: game/ (${gameFiles} files), screenshots/ (${shots} images), dossier.json (${dossier.byteLength} bytes)`);
}

main();
