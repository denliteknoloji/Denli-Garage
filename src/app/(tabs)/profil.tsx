import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { GarageMark, Icon, type IconName } from '@/components/icons';
import { Button, Card, Screen, T, tap } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { formatTR } from '@/lib/dates';
import { IS_DEMO } from '@/lib/demo';
import { useStore } from '@/lib/store';
import { FREE_VEHICLE_LIMIT } from '@/lib/types';
import { colors, space } from '@/theme';

const SITE = 'https://garage.getdenli.com';

function LinkRow({ icon, title, onPress }: { icon: IconName; title: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} color={colors.green} size={20} />
      <T style={{ flex: 1 }}>{title}</T>
      <Icon name="chevron" color={colors.muted} size={18} />
    </Pressable>
  );
}

export default function Profile() {
  const { state, clearDemo } = useStore();
  const { user, signOut, deleteAccount } = useAuth();
  const plus = !!user?.plus;
  const open = (path: string) => WebBrowser.openBrowserAsync(`${SITE}/${path}`).catch(() => {});

  return (
    <Screen>
      <T variant="title" style={{ marginTop: space.sm }}>
        Profil
      </T>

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

      <Card style={{ paddingVertical: space.xs }}>
        <LinkRow icon="shield" title="Gizlilik ve çerezler" onPress={() => open('gizlilik.html')} />
        <LinkRow icon="doc" title="KVKK aydınlatma metni" onPress={() => open('kvkk.html')} />
        <LinkRow icon="doc" title="Kullanım koşulları" onPress={() => open('kosullar.html')} />
        <LinkRow icon="home" title="garage.getdenli.com" onPress={() => open('')} />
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
        <>
          <Card style={{ gap: space.xs }}>
            <T variant="h3">Hesap</T>
            {user?.name ? <T>{user.name}</T> : null}
            <T color={colors.muted}>{user?.email ?? (user?.providers.apple ? 'Apple ile giriş' : 'Google ile giriş')}</T>
            <T variant="small">Verilerin hesabına kaydediliyor ve tüm telefonlarında aynı.</T>
          </Card>
          <Button
            title="Çıkış yap"
            variant="ghost"
            onPress={async () => {
              if (await confirm('Çıkış yapılsın mı?', 'Verilerin hesabında kalır; tekrar giriş yapınca geri gelir.', 'Çıkış yap')) {
                await signOut();
                router.replace('/hos-geldin');
              }
            }}
          />
          <Button
            title="Hesabımı sil"
            variant="danger"
            icon={<Icon name="trash" color={colors.danger} size={20} />}
            onPress={async () => {
              const sure = await confirm(
                'Hesabın kalıcı olarak silinsin mi?',
                'Hesabın, araçların, masrafların ve belgelerin sunucudan ve bu telefondan silinir. Bu işlem geri alınamaz. Plus aboneliğin varsa mağaza ayarlarından ayrıca iptal etmelisin.',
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
        </>
      )}

      <T variant="small" style={{ textAlign: 'center' }}>
        Denli Garage {Constants.expoConfig?.version ?? ''} · Bir Denli Teknoloji markası
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  plan: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.green, borderColor: colors.green },
  planMark: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
});
