// Runs the Python scanner (or its tests) inside services/ai-scanner/.venv, creating it on first use.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const cwd = resolve('services/ai-scanner');
const python = resolve(cwd, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

if (!existsSync(python)) {
  run(process.platform === 'win32' ? 'python' : 'python3', ['-m', 'venv', '.venv']);
  run(python, ['-m', 'pip', 'install', '-q', '-r', 'requirements-dev.txt']);
}
run(python, process.argv[2] === 'test' ? ['-m', 'pytest', '-q'] : ['-m', 'uvicorn', 'app:app', '--port', '8000']);
