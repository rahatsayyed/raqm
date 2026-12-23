import { Alert } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { addReceipt, removeReceipt } from '../db/database';
import { showToast } from '../utils/toast';
import { logEvent } from './logger';

// Backup includes everything in this folder; the DB holds bare filenames only.
const receiptsDir = () => new Directory(Paths.document, 'receipts');

export const receiptUri = (fileName: string) => new File(receiptsDir(), fileName).uri;

function chooseSource(): Promise<'camera' | 'gallery' | null> {
  return new Promise((resolve) => {
    Alert.alert(
      'Receipt photo',
      undefined,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
        { text: 'Gallery', onPress: () => resolve('gallery') },
        { text: 'Camera', onPress: () => resolve('camera') },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/** Asks camera or gallery; resolves null when the user backs out or access is denied. */
export async function pickReceiptPhoto(): Promise<string | null> {
  const source = await chooseSource();
  if (!source) return null;
  try {
    if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      showToast('Camera access is off. Allow it in Settings or use Gallery.');
      return null;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    return result.canceled ? null : result.assets[0].uri;
  } catch (e) {
    logEvent('receipt.pick.failed', e instanceof Error ? e.message : String(e));
    showToast("Couldn't open the photo");
    return null;
  }
}

/** Deletes the picker's temporary copy; never touches anything outside the app cache. */
export function discardPickedPhoto(uri: string): void {
  if (!uri.startsWith(Paths.cache.uri)) return;
  try {
    new File(uri).delete();
  } catch {
    // the OS clears the cache anyway
  }
}

export async function attachReceipt(txId: number, sourceUri: string): Promise<void> {
  receiptsDir().create({ idempotent: true, intermediates: true });
  const ext = sourceUri.match(/\.(jpe?g|png|webp|heic)$/i)?.[1].toLowerCase() ?? 'jpg';
  const file = new File(receiptsDir(), `${Crypto.randomUUID()}.${ext}`);
  await new File(sourceUri).copy(file);
  try {
    await addReceipt(txId, file.name);
  } catch (e) {
    file.delete();
    throw e;
  }
  discardPickedPhoto(sourceUri);
}

export async function detachReceipt(id: number, fileName: string): Promise<void> {
  if (!(await removeReceipt(id))) return;
  const file = new File(receiptsDir(), fileName);
  if (file.exists) file.delete();
}
