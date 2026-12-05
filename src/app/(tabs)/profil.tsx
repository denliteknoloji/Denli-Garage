import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { GarageMark, Icon, type IconName } from '@/components/icons';
import { Button, Card, Screen, T, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { formatTR, todayISO } from '@/lib/dates';
import { IS_DEMO } from '@/lib/demo';
import { formatTL } from '@/lib/format';
import { flipSummary } from '@/lib/insights';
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

/** Tüm masrafları CSV olarak verir (KVKK veri taşınabilirliği; Excel'de açılır) */
function expensesCsv(state: ReturnType<typeof useStore>['state']): string {
  const name = (id: string) => {
    const v = state.vehicles.find((x) => x.id === id);
    return v ? v.plate || `${v.brand} ${v.model}` : '';
  };
  const cell = (x: string | number | null | undefined) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const lines = [['Tarih', 'Araç', 'Kategori', 'Tutar (TL)', 'Km', 'Litre', 'Not'].map(cell).join(';')];
  for (const e of [...state.expenses].sort((a, b) => (a.date < b.date ? -1 : 1)))
    lines.push([e.date, name(e.vehicleId), e.category, String(e.amount).replace('.', ','), e.odometer, e.liters, e.note].map(cell).join(';'));
  return lines.join('\n');
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text maxFontSizeMultiplier={1.3} style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <T variant="small">{label}</T>
    </View>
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

  const year = todayISO().slice(0, 4);
  const yearTotal = state.expenses.filter((e) => e.date.startsWith(year)).reduce((s, e) => s + e.amount, 0);
  const flips = state.vehicles.map((v) => flipSummary(v, state.expenses)).filter((f) => f != null);
  const realized = flips.filter((f) => f.sold && f.profit != null).reduce((s, f) => s + f.profit!, 0);
  const inStock = flips.filter((f) => !f.sold);
  const stockCost = inStock.reduce((s, f) => s + f.purchase + f.costs, 0);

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
            <Text maxFontSizeMultiplier={1.3} style={styles.avatarText}>{initials(user.name, user.email)}</Text>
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

      {!IS_DEMO && user?.email && user.providers.password && !user.emailVerified ? (
        <Pressable accessibilityRole="button" onPress={() => router.push('/dogrula')} style={styles.verify}>
          <Icon name="mail" color={colors.warn} size={20} />
          <View style={{ flex: 1 }}>
            <T variant="h3">E-postanı doğrula</T>
            <T variant="small">Şifreni unutursan hesabını geri alabilmen için gerekli.</T>
          </View>
          <Icon name="chevron" color={colors.muted} size={18} />
        </Pressable>
      ) : null}

      <Pressable accessibilityRole="button" accessibilityLabel="İstatistikleri aç" onPress={() => router.push('/istatistik')} style={styles.stats}>
        <Stat value={String(state.vehicles.length)} label="araç" />
        <View style={styles.statDiv} />
        <Stat value={formatTL(Math.round(yearTotal))} label={`${year} masrafı`} />
        <View style={styles.statDiv} />
        <Stat value={String(state.expenses.length)} label="kayıt" />
      </Pressable>

      {flips.length > 0 ? (
        <Card style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Icon name="tag" color={colors.green} size={20} />
            <T variant="h3">Al-sat özeti</T>
          </View>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <T variant="small">Gerçekleşen kâr</T>
              <T variant="h2" color={realized >= 0 ? colors.ok : colors.danger}>
                {formatTL(realized)}
              </T>
            </View>
            <View style={{ flex: 1 }}>
              <T variant="small">Eldeki {inStock.length} araç</T>
              <T variant="h2">{formatTL(stockCost)}</T>
            </View>
          </View>
          <T variant="small">Eldeki araçların alış fiyatı ve masrafları toplamı. Her aracın detayından düzenleyebilirsin.</T>
        </Card>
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
          <Row icon="lock" title="Hesap ve giriş yöntemleri" onPress={() => router.push('/hesap')} />
          <Row icon="chart" title="İstatistikler" onPress={() => router.push('/istatistik')} />
          <Row
            icon="download"
            title="Masraflarımı dışa aktar"
            value="CSV"
            onPress={() => {
              if (state.expenses.length === 0) return Alert.alert('Dışa aktarılacak masraf yok');
              Share.share({ title: 'Denli Garage masraflar.csv', message: expensesCsv(state) }).catch(() => {});
            }}
          />
          <Row
            icon="share"
            title="Arkadaşına öner"
            onPress={() =>
              Share.share({ message: `Aracının muayene, sigorta ve masraflarını tek yerde tut: Denli Garage ${SITE}` }).catch(() => {})
            }
          />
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
        <Row icon="doc" title="Abonelik ve iade koşulları" onPress={() => open('abonelik.html')} />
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
  verify: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.warn,
    backgroundColor: '#FBF1D3',
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: space.lg,
    paddingHorizontal: space.sm,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E7E3D7',
    backgroundColor: colors.white,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  statValue: { fontFamily: fonts.bold, fontSize: 20, color: colors.ink, letterSpacing: -0.3 },
  statDiv: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.line },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
});
