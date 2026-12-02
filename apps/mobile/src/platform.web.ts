// Browser stand-ins for the phone, used only by `pnpm mobile:sim`. Not a supported way to ship the app.
import * as ImagePicker from 'expo-image-picker';

export const secure = {
  // Cleared when the tab closes.
  get: async (key: string): Promise<string | null> => sessionStorage.getItem(key),
  set: async (key: string, value: string): Promise<void> => sessionStorage.setItem(key, value),
  remove: async (key: string): Promise<void> => sessionStorage.removeItem(key)
};

/** A data URL survives reloads, so offline drafts keep their photos. */
export async function persistPhoto(uri: string, _name: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function removePhoto(_uri: string): void {}

export async function appendPhoto(form: FormData, uri: string): Promise<void> {
  form.append('file', await (await fetch(uri)).blob(), 'photo.webp');
}

/** The simulator's "camera": a drawn placeholder, different on every shot. */
function mockShot(): { uri: string; width: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 900;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#6f7d68';
  g.fillRect(0, 0, 1200, 900);
  g.fillStyle = '#b08a64';
  g.beginPath();
  g.ellipse(600, 520, 300, 170, 0, 0, Math.PI * 2);
  g.ellipse(860, 380, 110, 100, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = '40px sans-serif';
  g.fillText(`Simulated camera ${new Date().toISOString()}`, 40, 70);
  return { uri: canvas.toDataURL('image/jpeg', 0.9), width: 1200 };
}

export async function pickPhoto(source: 'camera' | 'library'): Promise<{ uri: string; width: number } | null> {
  if (source === 'camera') return mockShot();
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
  return picked.assets?.[0] ?? null;
}

// The bezel page picks the simulated GPS position and posts it into this frame.
const SIMULATOR = 'http://localhost:8090';
let position = { lat: 42.6977, lng: 23.3219 };
window.addEventListener('message', (event) => {
  if (event.origin !== SIMULATOR || event.data?.type !== 'sos-sim-gps') return;
  const { lat, lng } = event.data;
  if (typeof lat === 'number' && typeof lng === 'number') position = { lat, lng };
});
if (window.parent !== window) window.parent.postMessage({ type: 'sos-sim-ready' }, SIMULATOR);

export async function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  return position;
}
