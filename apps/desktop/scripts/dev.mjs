// Vite dev server plus an Electron window pointed at it.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';

const server = await createServer();
await server.listen();
spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, SOS_DEV_URL: 'http://localhost:5174' } }).on('exit', async () => {
  await server.close();
  process.exit(0);
});
