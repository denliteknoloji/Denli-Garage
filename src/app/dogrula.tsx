// E-posta doğrulama: 6 haneli kodu gir. Kayıttan sonra açılır; profilden de ulaşılır.
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, View } from 'react-native';

import { Icon } from '@/components/icons';
import { Button, Field, Screen, T } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors, space } from '@/theme';

export default function VerifyEmail() {
  const { user, verifyEmail, sendVerification } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  if (user?.emailVerified) {
    return (
      <Screen edges={[]}>
        <View style={{ alignItems: 'center', gap: space.md, paddingTop: space.xl }}>
          <Icon name="check" color={colors.ok} size={40} />
          <T variant="h2">E-postan doğrulandı</T>
          <T color={colors.muted}>{user.email}</T>
        </View>
        <Button title="Devam et" onPress={done} />
      </Screen>
    );
  }

  const submit = async () => {
    if (!/^\d{6}$/.test(code)) return setError('Kodu 6 rakam olarak yaz.');
    setBusy(true);
    setError(null);
    try {
      await verifyEmail(code);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Doğrulanamadı. İnternetini kontrol et.');
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    try {
      await sendVerification();
      Alert.alert('Kod gönderildi', `${user?.email} adresini kontrol et. Gelmediyse gereksiz klasörüne bak.`);
    } catch (e) {
      Alert.alert('Gönderilemedi', e instanceof ApiError ? e.message : 'Biraz sonra tekrar dene.');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        <View style={{ gap: space.sm }}>
          <Icon name="mail" color={colors.green} size={36} />
          <T variant="h2">E-postanı doğrula</T>
          <T color={colors.muted}>
            {user?.email ? `${user.email} adresine` : 'E-posta adresine'} 6 haneli bir kod gönderdik. Doğrulanmış e-posta, şifreni unutursan hesabını geri almanı sağlar.
          </T>
        </View>
        <Field
          label="Doğrulama kodu"
          value={code}
          onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          placeholder="000000"
          maxLength={6}
          autoFocus
          onSubmitEditing={submit}
          error={error}
        />
        <Button title={busy ? 'Bekle…' : 'Doğrula'} disabled={busy} onPress={submit} />
        <Button title="Kodu tekrar gönder" variant="ghost" onPress={resend} />
        <Button title="Sonra yaparım" variant="ghost" onPress={done} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
