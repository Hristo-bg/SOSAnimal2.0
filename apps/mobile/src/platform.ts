// Everything that touches the device. platform.web.ts replaces this file in the browser phone simulator.
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as SecureStore from 'expo-secure-store';

export const secure = {
  get: (key: string): Promise<string | null> => SecureStore.getItemAsync(key),
  set: (key: string, value: string): Promise<void> => SecureStore.setItemAsync(key, value),
  remove: (key: string): Promise<void> => SecureStore.deleteItemAsync(key)
};

/** Moves a prepared photo somewhere the system will not purge. */
export async function persistPhoto(uri: string, name: string): Promise<string> {
  const file = new File(Paths.document, `${name}.webp`);
  await new File(uri).copy(file);
  return file.uri;
}

export function removePhoto(uri: string): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

export async function appendPhoto(form: FormData, uri: string): Promise<void> {
  // Expo's fetch reads bytes from a File; the React Native { uri } shape is not supported.
  form.append('file', new File(uri) as unknown as Blob);
}

export async function pickPhoto(source: 'camera' | 'library'): Promise<{ uri: string; width: number } | null> {
  if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return null;
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9, exif: false };
  const picked = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return picked.assets?.[0] ?? null;
}

/** `null` when the user refused the permission. */
export async function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return null;
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { lat: coords.latitude, lng: coords.longitude };
}
