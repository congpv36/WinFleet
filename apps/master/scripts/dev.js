import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { fileURLToPath } from 'node:url';

const masterDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.join(masterDir, '..', '..');
const outDir = path.join(masterDir, 'dist-dev');
const typescriptDir = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'));

fs.rmSync(outDir, { recursive: true, force: true });

const children = [];
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}

function start(args, options) {
  const child = spawn(process.execPath, args, options);
  children.push(child);
  child.on('error', (e) => {
    console.error(e.message);
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 0));
  return child;
}

const compiler = start(
  [path.join(typescriptDir, 'bin', 'tsc'), '-p', 'tsconfig.json', '--outDir', outDir, '--watch', '--preserveWatchOutput', '--noEmitOnError', '--pretty'],
  { cwd: masterDir, stdio: ['ignore', 'pipe', 'inherit'] },
);

let output = '';
let serverStarted = false;
compiler.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  if (serverStarted) return;
  output += chunk;
  if (!stripVTControlCharacters(output).includes('Found 0 errors')) return;
  serverStarted = true;
  start(['--watch', '--watch-preserve-output', '--env-file-if-exists=.env', path.join(outDir, 'main.js')], { cwd: rootDir, stdio: 'inherit' });
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
