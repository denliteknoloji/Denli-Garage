// Admin panelden yayınlanan uygulama içi duyurular: Garaj ekranının üstünde kart; kapatılan bir daha görünmez.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/icons';
import { request } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { IS_DEMO } from '@/lib/demo';
import { loadRaw, saveRaw } from '@/lib/storage';
import { colors, fonts, radius, space } from '@/theme';

const KEY = 'denli-garage:dismissed-announcements';
interface Announcement {
  id: number;
  title: string;
  body: string;
}

function dismissed(): number[] {
  try {
    return JSON.parse(loadRaw(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function Announcements() {
  const { user } = useAuth();
  const [items, setItems] = useState<Announcement[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (IS_DEMO || !user) return;
      request<{ announcements: Announcement[] }>('/announcements').then(
        (r) => {
          const hidden = dismissed();
          setItems(r.announcements.filter((a) => !hidden.includes(a.id)));
        },
        () => {}, // çevrimdışıyken sessizce geç
      );
    }, [user]),
  );

  const close = (id: number) => {
    saveRaw(KEY, JSON.stringify([...dismissed(), id].slice(-50)));
    setItems((xs) => xs.filter((x) => x.id !== id));
  };

  return (
    <>
      {items.map((a) => (
        <View key={a.id} style={styles.card} accessibilityRole="summary">
          <View style={styles.icon}>
            <Icon name="bell" color={colors.night} size={18} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text maxFontSizeMultiplier={1.3} style={styles.title}>{a.title}</Text>
            <Text maxFontSizeMultiplier={1.3} style={styles.body}>{a.body}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Duyuruyu kapat" hitSlop={12} onPress={() => close(a.id)}>
            <Icon name="close" color={colors.sage} size={18} />
          </Pressable>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.green },
  icon: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.brass, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.semibold, fontSize: 15, color: colors.cream },
  body: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.sage },
});
