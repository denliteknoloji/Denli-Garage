// Kamera / galeri: kullanıcıya kaynak sorar, izin ister, seçilen fotoğrafın adresini döner.
import * as ImagePicker from 'expo-image-picker';
import { ActionSheetIOS, Alert, Linking, Platform } from 'react-native';

export type Picked = { uri: string; mime: string };

function askSource(title: string): Promise<'camera' | 'library' | null> {
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title, options: ['Fotoğraf çek', 'Galeriden seç', 'Vazgeç'], cancelButtonIndex: 2 },
        (i) => resolve(i === 0 ? 'camera' : i === 1 ? 'library' : null),
      );
    } else {
      Alert.alert(title, undefined, [
        { text: 'Vazgeç', style: 'cancel', onPress: () => resolve(null) },
        { text: 'Galeriden seç', onPress: () => resolve('library') },
        { text: 'Fotoğraf çek', onPress: () => resolve('camera') },
      ]);
    }
  });
}

function denied(what: string) {
  Alert.alert(`${what} izni kapalı`, `Fotoğraf eklemek için ayarlardan Denli Garage'a ${what.toLowerCase()} izni ver.`, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Ayarları aç', onPress: () => Linking.openSettings() },
  ]);
}

export async function pickPhoto(title = 'Fotoğraf ekle', only?: 'camera'): Promise<Picked | null> {
  const source = only ?? (await askSource(title));
  if (!source) return null;
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7, exif: false };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return denied('Kamera'), null;
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return denied('Galeri'), null;
    result = await ImagePicker.launchImageLibraryAsync(options);
  }
  const asset = result.canceled ? null : result.assets[0];
  return asset ? { uri: asset.uri, mime: asset.mimeType ?? 'image/jpeg' } : null;
}
