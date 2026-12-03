import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { GarageMark, Icon, type IconName } from '@/components/icons';
import { Button, Card, Screen, T, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { formatTR } from '@/lib/dates';
import { IS_DEMO } from '@/lib/demo';
import { useStore } from '@/lib/store';
import { FREE_VEHICLE_LIMIT } from '@/lib/types';
import { colors, fonts, space } from '@/theme';

const SITE = 'https://garage.getdenli.com';
const SUPPORT = 'info@getdenli.com';

function Row({ icon, title, value, onPress, danger }: { icon: IconName; title: string; value?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} color={danger ? colors.danger : colors.green} size={20} />
      <T style={{ flex: 1 }} color={danger ? colors.danger : undefined}>
        {title}
      </T>
      {value ? <T variant="small">{value}</T> : null}
      <Icon name="chevron" color={colors.muted} size={18} />
    </Pressable>
  );
}

function initials(name: string | null | undefined, email: string | null | undefined) {
  const src = (name || email || '?').trim();
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (name ? (parts[1]?.[0] ?? '') : '')).toLocaleUpperCase('tr-TR');
}

export default function Profile() {
  const { state, clearDemo } = useStore();
  const { user, signOut, deleteAccount } = useAuth();
  const plus = !!user?.plus;
  const [notif, setNotif] = useState<boolean | null>(null);
  const open = (path: string) => WebBrowser.openBrowserAsync(`${SITE}/${path}`).catch(() => {});

  // Ayarlardan dönünce bildirim izni güncel görünsün
  useFocusEffect(
    useCallback(() => {
      if (IS_DEMO) return;
      Notifications.getPermissionsAsync().then(
        (p) => setNotif(p.granted),
        () => setNotif(null),
      );
    }, []),
  );

  const providers = user
    ? [user.providers.apple && 'Apple', user.providers.google && 'Google', user.providers.password && 'E-posta'].filter(Boolean).join(' · ')
    : '';

  return (
    <Screen>
      <T variant="title" style={{ marginTop: space.sm }}>
        Profil
      </T>

      {!IS_DEMO && user ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Hesap bilgilerini düzenle"
          onPress={() => {
            tap();
            router.push('/hesap');
          }}
          style={({ pressed }) => [styles.account, pressed && { opacity: 0.8 }]}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials(user.name, user.email)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="h3">{user.name || 'Adını ekle'}</T>
            <T variant="small" numberOfLines={1}>
              {user.email ?? 'E-posta yok'}
            </T>
            <T variant="small" color={colors.green}>
              {providers}
            </T>
          </View>
          <Icon name="edit" color={colors.muted} size={20} />
        </Pressable>
      ) : null}

      <Card style={styles.plan}>
        <View style={styles.planMark}>
          <GarageMark size={44} />
        </View>
        <View style={{ flex: 1 }}>
          <T variant="h3" color={colors.cream}>
            {plus ? 'Denli Garage Plus' : 'Ücretsiz plan'}
          </T>
          <T variant="small" color={colors.sage}>
            {plus && user?.plusUntil
              ? `${formatTR(user.plusUntil.slice(0, 10))} tarihine kadar · ${state.vehicles.length} araç`
              : `${state.vehicles.length} / ${FREE_VEHICLE_LIMIT} araç kullanılıyor`}
          </T>
        </View>
      </Card>
      <Button
        title={plus ? 'Aboneliğim' : "Plus'ı incele"}
        variant="brass"
        icon={<Icon name="star" color={colors.night} size={20} />}
        onPress={() => router.push('/plus')}
      />

      {!IS_DEMO ? (
        <Card style={{ paddingVertical: space.xs }}>
          <Row icon="lock" title="Giriş ve şifre" onPress={() => router.push('/hesap')} />
          <Row
            icon="bell"
            title="Bildirimler"
            value={notif === null ? '' : notif ? 'Açık' : 'Kapalı'}
            onPress={() => Linking.openSettings().catch(() => {})}
          />
          <Row
            icon="mail"
            title="Bize yaz"
            value={SUPPORT}
            onPress={() =>
              Linking.openURL(`mailto:${SUPPORT}?subject=${encodeURIComponent('Denli Garage destek')}`).catch(() =>
                Alert.alert('E-posta uygulaması açılamadı', SUPPORT),
              )
            }
          />
        </Card>
      ) : null}

      <Card style={{ paddingVertical: space.xs }}>
        <Row icon="shield" title="Gizlilik politikası" onPress={() => open('gizlilik.html')} />
        <Row icon="doc" title="KVKK aydınlatma metni" onPress={() => open('kvkk.html')} />
        <Row icon="doc" title="Kullanım koşulları" onPress={() => open('kosullar.html')} />
        <Row icon="home" title="garage.getdenli.com" onPress={() => open('')} />
      </Card>

      {IS_DEMO ? (
        <>
          <Card style={{ gap: space.sm }}>
            <T variant="h3">Deneme sürümü</T>
            <T color={colors.muted}>
              {
                "Bu, Denli Garage'ın web üzerinde denenebilen sürümü. Girdiğin bilgiler sunucuya gönderilmez, yalnızca bu tarayıcıda tutulur ve denemeye başladıktan 24 saat sonra kendiliğinden silinir. Uygulama Google Play'de, ardından App Store'da yayınlanacak."
              }
            </T>
          </Card>
          <Button
            title="Denemeyi sıfırla"
            variant="danger"
            icon={<Icon name="trash" color={colors.danger} size={20} />}
            onPress={async () => {
              if (await confirm('Deneme sıfırlansın mı?', 'Bu tarayıcıdaki tüm deneme verileri silinir.', 'Sıfırla')) {
                clearDemo();
                router.replace('/hos-geldin');
              }
            }}
          />
        </>
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          <Row
            icon="user"
            title="Çıkış yap"
            onPress={async () => {
              if (await confirm('Çıkış yapılsın mı?', 'Verilerin hesabında kalır; tekrar giriş yapınca geri gelir.', 'Çıkış yap')) {
                await signOut();
                router.replace('/hos-geldin');
              }
            }}
          />
          <Row
            icon="trash"
            title="Hesabımı sil"
            danger
            onPress={async () => {
              const sure = await confirm(
                'Hesabın kalıcı olarak silinsin mi?',
                'Hesabın, araçların, masrafların, belgelerin ve fotoğrafların sunucudan ve bu telefondan silinir. Bu işlem geri alınamaz. Plus aboneliğin varsa mağaza ayarlarından ayrıca iptal etmelisin.',
                'Hesabımı sil',
              );
              if (!sure) return;
              try {
                await deleteAccount();
                router.replace('/hos-geldin');
              } catch (e: any) {
                Alert.alert('Hesap silinemedi', e?.message ?? 'Tekrar dene.');
              }
            }}
          />
        </Card>
      )}

      <T variant="small" style={{ textAlign: 'center' }}>
        Denli Garage {Constants.expoConfig?.version ?? ''} · Bir Denli Teknoloji markası
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  account: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E7E3D7',
    backgroundColor: colors.white,
  },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.brass, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.bold, fontSize: 20, color: colors.night },
  plan: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.green, borderColor: colors.green },
  planMark: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
});
