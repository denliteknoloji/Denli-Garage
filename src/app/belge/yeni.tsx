import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { Icon } from '@/components/icons';
import { Button, Card, Chips, Field, Screen, T, tap } from '@/components/ui';
import { ApiError, imageSource, request, uploadImage } from '@/lib/api';
import { pickPhoto } from '@/lib/camera';
import { IS_DEMO } from '@/lib/demo';
import { useStore } from '@/lib/store';
import { DOC_TYPES, type DocType } from '@/lib/types';
import { colors, fonts, radius, space } from '@/theme';

export default function NewDoc() {
  const { state, addDoc, updateVehicle } = useStore();
  const { vehicles } = state;
  const labels = vehicles.map((v) => v.plate || `${v.brand} ${v.model}`);

  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? '');
  const [type, setType] = useState<DocType | null>('Trafik sigortası');
  const [number, setNumber] = useState('');
  const [endDate, setEndDate] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const addPhoto = async () => {
    tap();
    const picked = await pickPhoto('Belge fotoğrafı');
    if (!picked) return;
    setUploading(true);
    try {
      const { id } = await uploadImage<{ id: string }>('/files', picked.uri, picked.mime);
      if (photoId) request(`/files/${photoId}`, { method: 'DELETE' }).catch(() => {});
      setPhotoId(id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 402)
        Alert.alert('Fotoğraf sınırı', e.message, [
          { text: 'Vazgeç', style: 'cancel' },
          { text: "Plus'ı incele", onPress: () => router.push('/plus') },
        ]);
      else Alert.alert('Fotoğraf eklenemedi', (e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = () => {
    if (photoId) request(`/files/${photoId}`, { method: 'DELETE' }).catch(() => {});
    setPhotoId(null);
  };

  const save = () => {
    if (!vehicleId || !type) return;
    addDoc({ vehicleId, type, number: number.trim(), endDate, note: note.trim(), photoId });
    // Poliçe ve muayene tarihleri aracın hatırlatmalarına da yazılır
    if (endDate && type === 'Trafik sigortası') updateVehicle(vehicleId, { insuranceEnd: endDate });
    if (endDate && type === 'Kasko') updateVehicle(vehicleId, { cascoEnd: endDate });
    if (endDate && type === 'Muayene raporu') updateVehicle(vehicleId, { inspectionDate: endDate });
    router.back();
  };

  if (vehicles.length === 0) {
    return (
      <Screen edges={[]}>
        <T>Belge eklemek için önce bir araç ekle.</T>
      </Screen>
    );
  }

  const endLabel = type === 'Muayene raporu' ? 'Sonraki muayene tarihi' : 'Bitiş tarihi (varsa)';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        {vehicles.length > 1 ? (
          <Chips
            label="Araç"
            options={labels}
            value={labels[vehicles.findIndex((v) => v.id === vehicleId)] ?? null}
            onChange={(l) => setVehicleId(vehicles[labels.indexOf(l)]?.id ?? vehicleId)}
          />
        ) : null}
        <Card style={{ gap: space.lg }}>
          <Chips label="Belge türü" options={DOC_TYPES} value={type} onChange={setType} />
          <Field label="Belge / poliçe no (isteğe bağlı)" value={number} onChangeText={setNumber} autoCapitalize="characters" />
          <DateField label={endLabel} value={endDate} onChange={setEndDate} hint="Sigorta ve muayene tarihleri hatırlatmalara da eklenir." />
          <Field label="Not (isteğe bağlı)" value={note} onChangeText={setNote} placeholder="Örn. Acente adı" />
        </Card>
        {!IS_DEMO ? (
          photoId ? (
            <View style={styles.photoWrap}>
              <Image source={imageSource(photoId)} style={styles.photo} contentFit="cover" accessibilityLabel="Belge fotoğrafı" />
              <Pressable accessibilityRole="button" accessibilityLabel="Fotoğrafı kaldır" onPress={removePhoto} style={styles.photoRemove}>
                <Icon name="close" color={colors.white} size={18} />
              </Pressable>
            </View>
          ) : (
            <Pressable accessibilityRole="button" onPress={addPhoto} disabled={uploading} style={styles.photoAdd}>
              {uploading ? <ActivityIndicator color={colors.green} /> : <Icon name="camera" color={colors.green} size={24} />}
              <T style={{ fontFamily: fonts.semibold, color: colors.green }}>{uploading ? 'Yükleniyor…' : 'Fotoğrafını ekle'}</T>
              <T variant="small">Ruhsatın ya da poliçenin fotoğrafı torpidonda dursun.</T>
            </Pressable>
          )
        ) : null}
        <Button title="Torpido'ya ekle" onPress={save} disabled={!type || uploading} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  photoAdd: {
    alignItems: 'center',
    gap: 6,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.sage,
    backgroundColor: colors.white,
  },
  photoWrap: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.line },
  photo: { width: '100%', aspectRatio: 4 / 3 },
  photoRemove: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(10,42,32,.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
