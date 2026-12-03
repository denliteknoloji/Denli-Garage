// Belge fotoğrafını tam ekran gösterir.
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { imageSource } from '@/lib/api';
import { colors } from '@/theme';

export default function DocPhoto() {
  const { id, title } = useLocalSearchParams<{ id: string; title?: string }>();
  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: title ?? 'Belge' }} />
      {id ? <Image source={imageSource(id)} style={StyleSheet.absoluteFill} contentFit="contain" accessibilityLabel={title ?? 'Belge fotoğrafı'} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: colors.night } });
