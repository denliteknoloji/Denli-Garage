// Mevsim kartı: Kasım–15 Aralık arası kış lastiği, Nisan ayı yaz lastiği hatırlatması. Kapatılınca o mevsim bir daha çıkmaz.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icons';
import { loadRaw, saveRaw } from '@/lib/storage';
import type { Vehicle } from '@/lib/types';
import { colors, fonts, radius, space } from '@/theme';

const KEY = 'denli-garage:season-dismissed';

export function seasonFor(d: Date): { id: string; title: string; text: string } | null {
  const m = d.getMonth();
  const day = d.getDate();
  if (m === 10 || (m === 11 && day <= 15))
    return { id: `kis-${d.getFullYear()}`, title: 'Kış lastiği zamanı', text: 'Hava 7°C altına inince kış lastiği daha iyi tutar. Taktırınca masrafını ekle.' };
  if (m === 3) return { id: `yaz-${d.getFullYear()}`, title: 'Yaz lastiğine geçiş', text: 'Hava ısındı, kış lastiği hızlı aşınır. Değiştirince masrafını ekle.' };
  return null;
}

export function SeasonCard({ vehicle }: { vehicle: Vehicle }) {
  const season = seasonFor(new Date());
  const [hidden, setHidden] = useState(() => loadRaw(KEY) === season?.id);
  if (!season || hidden || vehicle.type === 'traktor' || vehicle.soldDate) return null;
  return (
    <View style={styles.card}>
      <Icon name="star" color={colors.brassDeep} size={20} />
      <Pressable
        accessibilityRole="button"
        style={{ flex: 1, gap: 2 }}
        onPress={() => router.push({ pathname: '/masraf/yeni', params: { kategori: 'Lastik', vehicleId: vehicle.id } })}>
        <Text maxFontSizeMultiplier={1.3} style={styles.title}>{season.title}</Text>
        <Text maxFontSizeMultiplier={1.3} style={styles.text}>{season.text}</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Kartı kapat"
        hitSlop={12}
        onPress={() => {
          saveRaw(KEY, season.id);
          setHidden(true);
        }}>
        <Icon name="close" color={colors.muted} size={18} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: '#FBF1D3' },
  title: { fontFamily: fonts.semibold, fontSize: 15, color: colors.ink },
  text: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 19, color: colors.muted },
});
