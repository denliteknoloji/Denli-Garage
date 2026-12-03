// Şifremi unuttum: e-postaya kod gönder, kodla yeni şifre belirle; başarılıysa giriş yapılmış olur.
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { Button, Field, Screen, T } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { colors } from '@/theme';

export default function ResetPassword() {
  const params = useLocalSearchParams<{ email?: string }>();
  const { forgotPassword, resetPassword } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wrap = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Bağlantı kurulamadı. İnternetini kontrol et.');
    } finally {
      setBusy(false);
    }
  };

  const send = () => {
    const mail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return setError('Geçerli bir e-posta yaz.');
    wrap(async () => {
      await forgotPassword(mail);
      setStep('code');
    });
  };

  const reset = () => {
    if (!/^\d{6}$/.test(code)) return setError('Kodu 6 rakam olarak yaz.');
    if (password.length < 8) return setError('Yeni şifre en az 8 karakter olmalı.');
    wrap(async () => {
      await resetPassword(email.trim(), code, password);
      router.replace('/(tabs)');
    });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges={[]}>
        {step === 'email' ? (
          <>
            <T color={colors.muted}>Hesabının e-postasını yaz; şifreni yenilemen için 6 haneli bir kod gönderelim.</T>
            <Field
              label="E-posta"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              onSubmitEditing={send}
              error={error}
            />
            <Button title={busy ? 'Bekle…' : 'Kod gönder'} disabled={busy} onPress={send} />
          </>
        ) : (
          <>
            <T color={colors.muted}>
              {email.trim()} bu e-postayla bir hesap varsa kod gönderdik. Gelmediyse gereksiz klasörüne bak.
            </T>
            <Field
              label="Kod"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              placeholder="000000"
              maxLength={6}
              autoFocus
            />
            <Field
              label="Yeni şifre"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="En az 8 karakter"
              autoComplete="new-password"
              textContentType="newPassword"
              onSubmitEditing={reset}
              error={error}
            />
            <Button title={busy ? 'Bekle…' : 'Şifremi yenile'} disabled={busy} onPress={reset} />
            <View>
              <Button title="Kodu tekrar gönder" variant="ghost" onPress={send} />
            </View>
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
