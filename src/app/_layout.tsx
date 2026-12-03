import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DemoBanner } from '@/components/demo-banner';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Notifier, unregisterPush } from '@/lib/notifications';
import { setupPurchases } from '@/lib/purchases';
import { StoreProvider } from '@/lib/store';
import { Sync } from '@/lib/sync';
import { colors, fonts } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

/** Hesaplı oturumun arka plan işleri: veri senkronu, bildirimler, abonelik kimliği. */
function Session() {
  const { user } = useAuth();
  useEffect(() => {
    if (user && Platform.OS !== 'web') setupPurchases(user.id).catch(() => {});
  }, [user]);
  return (
    <>
      <Sync />
      <Notifier />
    </>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => {});
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      <StoreProvider>
        <AuthProvider beforeSignOut={unregisterPush}>
        <Session />
        <StatusBar style="dark" />
        <DemoBanner />
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            headerStyle: { backgroundColor: colors.paper },
            headerTintColor: colors.green,
            headerTitleStyle: { fontFamily: fonts.semibold, color: colors.ink },
            headerBackButtonDisplayMode: 'minimal',
            contentStyle: { backgroundColor: colors.paper },
          }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="hos-geldin" options={{ headerShown: false }} />
          <Stack.Screen name="giris" options={{ title: '' }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="arac/yeni" options={{ headerShown: false, presentation: 'modal' }} />
          <Stack.Screen name="arac/[id]" options={{ title: '' }} />
          <Stack.Screen name="arac/duzenle" options={{ title: 'Aracı düzenle', presentation: 'modal' }} />
          <Stack.Screen name="ekle" options={{ title: 'Ne eklemek istersin?', presentation: 'modal' }} />
          <Stack.Screen name="km" options={{ title: 'Kilometre', presentation: 'modal' }} />
          <Stack.Screen name="masraf/yeni" options={{ title: 'Masraf ekle', presentation: 'modal' }} />
          <Stack.Screen name="belge/yeni" options={{ title: 'Belge ekle', presentation: 'modal' }} />
          <Stack.Screen name="belge/foto" options={{ title: 'Belge', presentation: 'modal' }} />
          <Stack.Screen name="plus" options={{ title: 'Denli Garage Plus', presentation: 'modal' }} />
          <Stack.Screen name="hesap" options={{ title: 'Hesap bilgileri' }} />
          <Stack.Screen name="dogrula" options={{ title: 'E-posta doğrulama', presentation: 'modal' }} />
          <Stack.Screen name="sifre" options={{ title: 'Şifremi unuttum' }} />
          <Stack.Screen name="istatistik" options={{ title: 'İstatistikler' }} />
          <Stack.Screen name="bakim" options={{ title: 'Bakım planı', presentation: 'modal' }} />
          <Stack.Screen name="alsat" options={{ title: 'Al-sat', presentation: 'modal' }} />
        </Stack>
        </AuthProvider>
      </StoreProvider>
    </SafeAreaProvider>
  );
}
