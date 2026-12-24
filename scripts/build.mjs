#!/usr/bin/env node
/**
 * Baut die Oberfläche (`dist/`) aus dem Quellbaum. Nur dort sinnvoll — im
 * installierten Paket liegt `dist/` bereits bei.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const child = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', 'build'],
  { cwd: root, stdio: 'inherit' },
);
child.on('exit', (code) => process.exit(code ?? 1));
