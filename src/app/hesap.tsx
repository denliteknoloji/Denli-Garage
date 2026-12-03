// Hesap bilgileri: ad, e-posta ile giriş (Apple/Google kullanıcıları için ekleme) ve şifre değiştirme.
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, View } from 'react-native';

import { Button, Card, Field, Screen, T } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { colors, space } from '@/theme';

const isRelay = (email: string | null | undefined) => !!email && email.endsWith('@privaterelay.appleid.com');

export default function Account() {
  const { user, updateName, setCredentials } = useAuth();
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
