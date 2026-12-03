// Hesap bilgileri: ad, e-posta ile giriş (Apple/Google kullanıcıları için ekleme) ve şifre değiştirme.
import { router } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Switch, View } from 'react-native';

import { Button, Card, Field, Screen, T } from '@/components/ui';
import { appleSignInAllowed, Cancelled, googleAvailable, useAuth } from '@/lib/auth';
import { IS_DEMO } from '@/lib/demo';
import { colors, space } from '@/theme';

const isRelay = (email: string | null | undefined) => !!email && email.endsWith('@privaterelay.appleid.com');

export default function Account() {
  const { user, updateName, setCredentials, linkProvider, unlinkProvider, setMarketing } = useAuth();
  const [appleOk, setAppleOk] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  useEffect(() => {
    if (appleSignInAllowed) AppleAuthentication.isAvailableAsync().then(setAppleOk, () => setAppleOk(false));
  }, []);
  const [name, setName] = useState(user?.name ?? '');
  const [savingName, setSavingName] = useState(false);

  const hasPassword = !!user?.providers.password;
  const [email, setEmail] = useState(user?.email && !isRelay(user.email) ? user.email : '');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  if (!user) return null;

  const saveName = async () => {
    setSavingName(true);
    try {
      await updateName(name.trim());
      Alert.alert('Kaydedildi', 'Adın güncellendi.');
    } catch (e) {
      Alert.alert('Kaydedilemedi', (e as Error).message);
    } finally {
      setSavingName(false);
    }
  };

  const savePassword = async () => {
    setError(null);
    if (!hasPassword && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('Geçerli bir e-posta yaz.');
    if (password.length < 8) return setError('Yeni şifre en az 8 karakter olmalı.');
    if (password !== password2) return setError('Şifreler aynı değil.');
    setSavingPw(true);
    try {
      await setCredentials(hasPassword ? { currentPassword: current, password } : { email: email.trim(), password });
      setCurrent('');
      setPassword('');
      setPassword2('');
      Alert.alert(
        hasPassword ? 'Şifren değişti' : 'E-postayla giriş açıldı',
        hasPassword ? 'Diğer telefonlardaki oturumların kapatıldı.' : `Artık ${email.trim()} ve şifrenle de giriş yapabilirsin.`,
      );
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSavingPw(false);
    }
  };

  const toggleLink = async (kind: 'google' | 'apple') => {
    const label = kind === 'google' ? 'Google' : 'Apple';
    const linked = user.providers[kind];
    if (linked) {
      const sure = await new Promise<boolean>((res) =>
        Alert.alert(`${label} bağlantısı kaldırılsın mı?`, `Bundan sonra ${label} ile giriş yapamazsın; diğer giriş yöntemlerin çalışmaya devam eder.`, [
          { text: 'Vazgeç', style: 'cancel', onPress: () => res(false) },
          { text: 'Kaldır', style: 'destructive', onPress: () => res(true) },
        ]),
      );
      if (!sure) return;
    }
    setLinking(kind);
    try {
      if (linked) await unlinkProvider(kind);
      else {
        await linkProvider(kind);
        Alert.alert(`${label} bağlandı`, `Artık ${label} ile de giriş yapabilirsin.`);
      }
    } catch (e) {
      if (!(e instanceof Cancelled)) Alert.alert('İşlem yapılamadı', e instanceof Error ? e.message : 'Tekrar dene.');
    } finally {
      setLinking(null);
    }
  };

  const providers = [user.providers.apple && 'Apple', user.providers.google && 'Google', user.providers.password && 'E-posta ve şifre']
    .filter(Boolean)
    .join(', ');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={['bottom']}>
        <Card style={{ gap: space.md }}>
          <T variant="h3">Adın</T>
          <Field label="Ad soyad" value={name} onChangeText={setName} placeholder="İsteğe bağlı" autoComplete="name" textContentType="name" />
          <Button
            title={savingName ? 'Kaydediliyor…' : 'Adı kaydet'}
            variant="ghost"
            disabled={savingName || name.trim() === (user.name ?? '')}
            onPress={saveName}
          />
        </Card>

        {!IS_DEMO && (googleAvailable || appleOk || user.providers.google || user.providers.apple) ? (
          <Card style={{ gap: space.md }}>
            <View style={{ gap: 2 }}>
              <T variant="h3">Bağlı hesaplar</T>
              <T variant="small">{"Google ya da Apple'ı bağlarsan şifre yazmadan tek dokunuşla girersin."}</T>
            </View>
            {(['google', 'apple'] as const)
              .filter((k) => user.providers[k] || (k === 'google' ? googleAvailable : appleOk))
              .map((k) => (
                <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <View style={{ flex: 1 }}>
                    <T variant="h3">{k === 'google' ? 'Google' : 'Apple'}</T>
                    <T variant="small" color={user.providers[k] ? colors.ok : colors.muted}>
                      {user.providers[k] ? 'Bağlı' : 'Bağlı değil'}
                    </T>
                  </View>
                  <Button
                    title={linking === k ? 'Bekle…' : user.providers[k] ? 'Kaldır' : 'Bağla'}
                    variant={user.providers[k] ? 'danger' : 'primary'}
                    disabled={!!linking}
                    onPress={() => toggleLink(k)}
                    style={{ minWidth: 110 }}
                  />
                </View>
              ))}
          </Card>
        ) : null}

        {!IS_DEMO && user.email ? (
          <Card style={{ gap: space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="h3">Kampanya ve yenilik e-postaları</T>
                <T variant="small">Yeni özellikler, Plus fırsatları. İstediğin zaman kapatabilirsin.</T>
              </View>
              <Switch
                value={!!user.marketingOptIn}
                onValueChange={(v) => setMarketing(v).catch((e) => Alert.alert('Kaydedilemedi', (e as Error).message))}
                trackColor={{ true: colors.green3, false: colors.line }}
                accessibilityLabel="Kampanya ve yenilik e-postaları"
              />
            </View>
            <T variant="small">Doğrulama ve şifre sıfırlama gibi hesabınla ilgili e-postalar bu ayardan bağımsız olarak gönderilir.</T>
          </Card>
        ) : null}

        <Card style={{ gap: space.md }}>
          <View style={{ gap: 2 }}>
            <T variant="h3">{hasPassword ? 'Şifreyi değiştir' : 'E-posta ve şifreyle giriş'}</T>
            <T variant="small">Giriş yöntemlerin: {providers || '—'}</T>
          </View>
          {!hasPassword ? (
            <>
              <T color={colors.muted}>Apple ya da Google hesabına erişemezsen de garajına ulaşabilmek için bir e-posta ve şifre belirle.</T>
              <Field
                label="E-posta"
                value={email}
                onChangeText={setEmail}
                placeholder="ornek@mail.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                autoComplete="email"
                textContentType="username"
                hint={isRelay(user.email) ? 'Apple gizli e-postası yerine kendi adresini yazabilirsin.' : undefined}
              />
            </>
          ) : (
            <Field label="Mevcut şifre" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" />
          )}
          <Field
            label="Yeni şifre"
            value={password}
            onChangeText={setPassword}
            placeholder="En az 8 karakter"
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
          />
          <Field label="Yeni şifre (tekrar)" value={password2} onChangeText={setPassword2} secureTextEntry textContentType="newPassword" />
          {error ? <T color={colors.danger}>{error}</T> : null}
          <Button
            title={savingPw ? 'Kaydediliyor…' : hasPassword ? 'Şifreyi değiştir' : 'E-postayla girişi aç'}
            disabled={savingPw}
            onPress={savePassword}
          />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}
