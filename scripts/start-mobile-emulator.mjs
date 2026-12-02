// pnpm mobile:emulator  -> Android emulator (or connected device) + local backend + the app
// pnpm mobile:sim       -> the app in a phone frame in the browser, no Android SDK needed
// Flags: --dry-run (report only, change nothing), --native (expo run:android), --go (Expo Go), --no-open
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MOBILE = join(ROOT, 'apps/mobile');
const WINDOWS = process.platform === 'win32';
const flags = new Set(process.argv.slice(2));
const dryRun = flags.has('--dry-run');
const API_URL = 'http://localhost:3000';
const AVD_NAME = 'SOS_Animal_Pixel';

const say = (text = '') => console.log(text);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const answers = (url) => fetch(url, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);

// ------------------------------------------------------------------ Android SDK

function findSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    WINDOWS && process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    process.platform === 'darwin' && join(homedir(), 'Library', 'Android', 'sdk'),
    process.platform === 'linux' && join(homedir(), 'Android', 'Sdk')
  ].filter(Boolean);
  const exe = (dir, name) => join(dir, WINDOWS ? `${name}.exe` : name);
  const root = candidates.find((dir) => existsSync(exe(join(dir, 'platform-tools'), 'adb')));
  if (!root) return null;
  const avdmanager = join(root, 'cmdline-tools', 'latest', 'bin', WINDOWS ? 'avdmanager.bat' : 'avdmanager');
  const emulator = exe(join(root, 'emulator'), 'emulator');
  return {
    root,
    adb: exe(join(root, 'platform-tools'), 'adb'),
    emulator: existsSync(emulator) ? emulator : null,
    avdmanager: existsSync(avdmanager) ? avdmanager : null
  };
}

const run = (command, args) => (spawnSync(command, args, { encoding: 'utf8', timeout: 30_000 }).stdout || '').trim();
const listAvds = (sdk) => (sdk.emulator ? run(sdk.emulator, ['-list-avds']).split(/\r?\n/).filter((l) => /^[\w.-]+$/.test(l)) : []);
const devices = (sdk) =>
  run(sdk.adb, ['devices'])
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(/\s+/))
    .filter(([serial, state]) => serial && state === 'device')
    .map(([serial]) => serial);

function systemImage(sdk) {
  const base = join(sdk.root, 'system-images');
  const dirs = (path) => (existsSync(path) ? readdirSync(path) : []);
  const abi = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';
  for (const api of dirs(base).sort().reverse()) {
    for (const tag of dirs(join(base, api))) {
      if (dirs(join(base, api, tag)).includes(abi)) return `system-images;${api};${tag};${abi}`;
    }
  }
  return null;
}

function printSetupGuide() {
  say('\nAndroid emulator is not ready on this machine. Three steps:');
  say('  1. Install Android Studio: https://developer.android.com/studio');
  say('  2. Android Studio > More Actions > SDK Manager: install "Android SDK Platform-Tools", "Android Emulator"');
  say('     and "Android SDK Command-line Tools".');
  say('  3. More Actions > Virtual Device Manager > Create device: pick a Pixel, download a system image, Finish.');
  say('Then run "pnpm mobile:emulator" again.\n');
}

// ------------------------------------------------------------------ processes

const children = [];

/** Runs a command line from the repo and remembers it, so Ctrl+C takes the whole tree down. */
function start(commandLine, { cwd = ROOT, env = {}, inherit = false } = {}) {
  const child = spawn(commandLine, {
    cwd,
    shell: true,
    detached: !WINDOWS && !inherit,
    stdio: inherit ? 'inherit' : ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ...env }
  });
  children.push(child);
  return child;
}

function stopAll() {
  for (const child of children.splice(0)) {
    if (child.exitCode !== null) continue;
    if (WINDOWS) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else {
      try {
        process.kill(-child.pid);
      } catch {
        child.kill();
      }
    }
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => (stopAll(), process.exit(0)));
process.on('exit', stopAll);

async function waitFor(url, label, seconds) {
  for (let i = 0; i < seconds; i++) {
    if (await answers(url)) return;
    await sleep(1000);
  }
  throw new Error(`${label} did not answer at ${url} within ${seconds} s.`);
}

const backend = async () => ({ api: await answers(`${API_URL}/health`), scanner: await answers('http://localhost:8000/health') });

async function startBackend() {
  const up = await backend();
  if (up.api && up.scanner) return say('Backend already running (API :3000, scanner :8000).');
  say(`Starting ${[!up.api && 'API :3000', !up.scanner && 'AI scanner :8000'].filter(Boolean).join(' and ')} ...`);
  spawnSync(process.execPath, ['scripts/setup-env.mjs'], { cwd: ROOT, stdio: 'inherit' });
  if (!up.scanner) start('pnpm dev:scanner');
  if (!up.api) start('pnpm --filter @sos/api dev');
  // The first scanner start creates a Python environment, which takes a while.
  await waitFor('http://localhost:8000/health', 'AI scanner', 300);
  await waitFor(`${API_URL}/health`, 'API', 120);
  say('Backend is up.');
}

// ------------------------------------------------------------------ browser simulator

function openBrowser(url) {
  if (flags.has('--no-open')) return;
  const [command, args] = WINDOWS ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

async function simulator() {
  if (dryRun) {
    say('Browser simulator plan: backend, "expo start --web --port 8081", bezel page on http://localhost:8090.');
    return;
  }
  await startBackend();
  const page = readFileSync(join(ROOT, 'scripts/mobile-web-sim.html'));
  const server = createServer((request, response) => {
    if (request.url !== '/') return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(8090, '127.0.0.1', resolve));
  const expo = start('npx expo start --web --port 8081', { cwd: MOBILE, env: { EXPO_PUBLIC_API_URL: API_URL, BROWSER: 'none' } });
  await waitFor('http://localhost:8081/status', 'Expo', 120).catch(() => waitFor('http://localhost:8081', 'Expo', 30));
  say('\nPhone simulator: http://localhost:8090   (Ctrl+C stops it)');
  openBrowser('http://localhost:8090');
  expo.on('exit', (code) => process.exit(code ?? 0));
}

// ------------------------------------------------------------------ emulator

async function waitForBoot(sdk) {
  for (let i = 0; i < 300; i++) {
    const serial = devices(sdk)[0];
    if (serial && run(sdk.adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']) === '1') return serial;
    await sleep(1000);
  }
  throw new Error('The emulator did not finish booting within 5 minutes.');
}

async function emulator() {
  const sdk = findSdk();
  const avds = sdk ? listAvds(sdk) : [];
  const connected = sdk ? devices(sdk) : [];
  const image = sdk ? systemImage(sdk) : null;
  const canCreate = Boolean(sdk?.avdmanager && image);
  // The local Windows native build fails on path length (see .claude/skills/android-apk-ci), so Expo Go is the default there.
  const native = flags.has('--native') || (!flags.has('--go') && !WINDOWS && existsSync(join(MOBILE, 'android', 'gradlew')));
  const launch = native ? 'npx expo run:android' : 'npx expo start --go --android --localhost';

  if (dryRun) {
    const up = await backend();
    say(`Platform:          ${process.platform} (${process.arch})`);
    say(`Android SDK:       ${sdk?.root ?? 'not found'}`);
    say(`adb / emulator:    ${sdk ? 'found' : 'missing'} / ${sdk?.emulator ? 'found' : 'missing'}`);
    say(`avdmanager:        ${sdk?.avdmanager ? 'found' : 'missing'}`);
    say(`System image:      ${image ?? 'none'}`);
    say(`AVDs:              ${avds.join(', ') || 'none'}`);
    say(`Connected devices: ${connected.join(', ') || 'none'}`);
    say(`API :3000          ${up.api ? 'running' : 'would be started'}`);
    say(`Scanner :8000      ${up.scanner ? 'running' : 'would be started'}`);
  }

  if (!sdk || (!connected.length && (!sdk.emulator || (!avds.length && !canCreate)))) {
    printSetupGuide();
    say('Falling back to the browser phone simulator (pnpm mobile:sim).');
    return simulator();
  }

  const avd = avds[0] ?? AVD_NAME;
  if (dryRun) {
    if (!connected.length && !avds.length) say(`Would create AVD ${AVD_NAME} from ${image}`);
    say(`Would ${connected.length ? `use ${connected[0]}` : `boot ${avd}`}, then adb reverse tcp:3000 and tcp:8000`);
    say(`Would launch:      ${launch}  (EXPO_PUBLIC_API_URL=${API_URL})`);
    return;
  }

  await startBackend();
  if (!connected.length) {
    if (!avds.length) {
      say(`No virtual device yet. Creating ${AVD_NAME} from ${image} ...`);
      const made = spawnSync(`"${sdk.avdmanager}" create avd -n ${AVD_NAME} -k "${image}" -d pixel_7`, { shell: true, input: 'no\n', stdio: ['pipe', 'inherit', 'inherit'] });
      if (made.status !== 0) {
        printSetupGuide();
        return simulator();
      }
    }
    say(`Booting ${avd} (a cold boot takes a minute or two) ...`);
    // A cold boot: a stale snapshot can come up "offline" to adb. The emulator keeps running after this script ends.
    spawn(sdk.emulator, ['-avd', avd, '-no-snapshot-load'], { detached: true, stdio: 'ignore' }).unref();
    spawnSync(sdk.adb, ['wait-for-device'], { timeout: 180_000 });
  }
  const serial = await waitForBoot(sdk);
  for (const port of ['3000', '8000']) run(sdk.adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`]);
  say(`${serial} is ready. Launching the app (${launch}) ...`);

  const app = start(launch, {
    cwd: MOBILE,
    inherit: true,
    // Reached through "adb reverse", so this works for the emulator and a USB phone alike.
    env: { EXPO_PUBLIC_API_URL: API_URL, ANDROID_HOME: sdk.root, ANDROID_SERIAL: serial }
  });
  app.on('exit', (code) => process.exit(code ?? 0));
}

(flags.has('--sim') ? simulator() : emulator()).catch((error) => {
  console.error(`\n${error.message}`);
  stopAll();
  process.exit(1);
});
