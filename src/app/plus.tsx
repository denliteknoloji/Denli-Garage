import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { GarageMark, Icon } from '@/components/icons';
import { Button, Card, Screen, T, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatTR } from '@/lib/dates';
import { buy, getPackages, manageSubscriptionsUrl, purchasesAvailable, restore, type PurchasesPackage } from '@/lib/purchases';
import { useStore } from '@/lib/store';
import { FREE_VEHICLE_LIMIT } from '@/lib/types';
import { colors, fonts, space } from '@/theme';

const SITE = 'https://garage.getdenli.com';

// Yalnızca bugün çalışan özellikler; mağaza kuralı: abonelikte olmayan şey vaat edilmez.
const FEATURES = [
  'Sınırsız araç: otomobil, motosiklet, traktör',
  'Fiş okutma: fotoğrafını çek, tutar, tarih ve kategori kendiliğinden dolsun',
  'Sınırsız belge fotoğrafı (ücretsizde 3)',
  'Araç geçmişi raporu (PDF): satarken alıcıya bakım geçmişini göster',
];
const SOON = ['Aile ile ortak garaj', 'Ana ekran widget'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Plus() {
  const { state } = useStore();
  const { user, refresh } = useAuth();
  const [packages, setPackages] = useState<PurchasesPackage[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const plus = !!user?.plus;
  const atLimit = state.vehicles.length >= FREE_VEHICLE_LIMIT && !plus;

  useEffect(() => {
    if (!purchasesAvailable || plus) return;
    getPackages().then(setPackages, () => setPackages([]));
  }, [plus]);

  // Mağaza onayı sunucuya webhook ile birkaç saniyede gelir; o sırada /me yoklanır.
  const waitForPlus = async () => {
    for (let i = 0; i < 8; i++) {
      await refresh();
      await sleep(1500);
    }
  };

  const purchase = async (pkg: PurchasesPackage) => {
    setBusy(pkg.identifier);
    try {
      if (await buy(pkg)) {
        await waitForPlus();
        Alert.alert('Plus açıldı', 'Teşekkürler! Artık sınırsız araç ekleyebilirsin.');
        router.back();
      }
    } catch (e: any) {
      Alert.alert('Satın alınamadı', e?.message ?? 'Tekrar dene.');
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setBusy('restore');
    try {
      if (await restore()) {
        await waitForPlus();
        Alert.alert('Geri yüklendi', 'Plus aboneliğin bu hesaba bağlandı.');
      } else Alert.alert('Abonelik bulunamadı', 'Bu mağaza hesabında aktif bir Plus aboneliği yok.');
    } catch {
      Alert.alert('Geri yüklenemedi', 'Tekrar dene.');
    } finally {
      setBusy(null);
    }
  };

  const label = (p: PurchasesPackage) => (p.packageType === 'ANNUAL' ? 'Yıllık' : p.packageType === 'MONTHLY' ? 'Aylık' : p.product.title);
  const period = (p: PurchasesPackage) => (p.packageType === 'ANNUAL' ? 'her yıl yenilenir' : 'her ay yenilenir');

  return (
    <Screen edges={['bottom']}>
      <Card style={styles.hero}>
        <View style={styles.mark}>
          <GarageMark size={52} />
        </View>
        <T variant="h2" color={colors.cream} style={{ textAlign: 'center' }}>
          {plus ? 'Plus üyesisin' : atLimit ? 'Ücretsiz planda 1 araç eklenebilir' : 'Denli Garage Plus'}
        </T>
        <T color={colors.sage} style={{ textAlign: 'center' }}>
          {plus && user?.plusUntil
            ? `Aboneliğin ${formatTR(user.plusUntil.slice(0, 10))} tarihine kadar geçerli.`
            : 'Bütün araçların tek garajda. Ailenin arabası, motosiklet, traktör hepsi bir arada.'}
        </T>
      </Card>

      <Card style={{ gap: space.md }}>
        {FEATURES.map((f) => (
          <View key={f} style={styles.feature}>
            <Icon name="check" color={colors.green} size={20} />
            <T style={{ flex: 1 }}>{f}</T>
          </View>
        ))}
        <T variant="label" style={{ marginTop: space.xs }}>
          {"Yakında Plus'a eklenecek"}
        </T>
        {SOON.map((f) => (
          <View key={f} style={styles.feature}>
            <Icon name="star" color={colors.brassDeep} size={18} />
            <T color={colors.muted} style={{ flex: 1 }}>
              {f}
            </T>
          </View>
        ))}
      </Card>

      {plus ? (
        <Button title="Aboneliği yönet" variant="ghost" onPress={() => Linking.openURL(manageSubscriptionsUrl).catch(() => {})} />
      ) : !purchasesAvailable ? (
        <Button title="Satın alma yakında açılacak" variant="brass" disabled onPress={() => {}} />
      ) : packages === null ? (
        <ActivityIndicator color={colors.green} style={{ marginVertical: space.lg }} />
      ) : packages.length === 0 ? (
        <T color={colors.muted} style={{ textAlign: 'center' }}>
          Paketler şu an yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.
        </T>
      ) : (
        <View style={styles.prices}>
          {packages.map((p) => (
            <Pressable
              key={p.identifier}
              accessibilityRole="button"
              disabled={!!busy}
              onPress={() => {
                tap();
                purchase(p);
              }}
              style={({ pressed }) => [styles.price, p.packageType === 'ANNUAL' && styles.best, (pressed || !!busy) && { opacity: 0.7 }]}>
              <T variant="label" color={p.packageType === 'ANNUAL' ? colors.brassDeep : undefined}>
                {label(p) + (p.packageType === 'ANNUAL' ? ' · 2 ay bedava' : '')}
              </T>
              {busy === p.identifier ? <ActivityIndicator color={colors.green} /> : <Text maxFontSizeMultiplier={1.3} style={styles.amount}>{p.product.priceString}</Text>}
              <T variant="small">{period(p)}</T>
            </Pressable>
          ))}
        </View>
      )}

      {!plus && purchasesAvailable ? (
        <Button title={busy === 'restore' ? 'Bekle…' : 'Satın alımlarımı geri yükle'} variant="ghost" disabled={!!busy} onPress={doRestore} />
      ) : null}
      {!plus ? <Button title="Şimdilik geç" variant="ghost" onPress={() => router.back()} /> : null}

      <T variant="small" style={{ textAlign: 'center' }}>
        Abonelik, App Store ya da Google Play hesabından ücretlendirilir ve dönem bitmeden en az 24 saat önce iptal edilmezse
        aynı ücretle otomatik yenilenir. Mağaza hesap ayarlarından istediğin zaman iptal edebilirsin.{' '}
        <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/kosullar.html`).catch(() => {})}>
          Kullanım koşulları
        </Text>
        {' · '}
        <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/gizlilik.html`).catch(() => {})}>
          Gizlilik
        </Text>
        {' · '}
        <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => WebBrowser.openBrowserAsync(`${SITE}/abonelik.html`).catch(() => {})}>
          Abonelik ve iade koşulları
        </Text>
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.green, borderColor: colors.green, alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  mark: { width: 76, height: 76, borderRadius: 24, backgroundColor: colors.night, alignItems: 'center', justifyContent: 'center' },
  feature: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  prices: { flexDirection: 'row', gap: space.md },
  price: { flex: 1, gap: 2, padding: space.lg, borderRadius: 18, borderWidth: 1, borderColor: '#E7E3D7', backgroundColor: colors.white },
  best: { borderColor: colors.brass, borderWidth: 2 },
  amount: { fontFamily: fonts.bold, fontSize: 24, color: colors.ink },
  link: { color: colors.green, fontFamily: fonts.semibold, textDecorationLine: 'underline' },
});
