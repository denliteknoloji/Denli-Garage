// Giriş / kayıt: Apple (iOS), Google ve e-posta. Başarılı girişte garaja geçer.
import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { GarageMark } from '@/components/icons';
import { Button, Field, T, tap } from '@/components/ui';
import { appleSignInAllowed, Cancelled, googleAvailable, useAuth } from '@/lib/auth';
import { colors, fonts, radius, space } from '@/theme';

const SITE = 'https://garage.getdenli.com';

function GoogleLogo() {
  return (
    <Svg width={20} height={20} viewBox="0 0 48 48">
      <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </Svg>
  );
}

export default function SignIn() {
  const { signInEmail, signInApple, signInGoogle } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<null | 'email' | 'apple' | 'google'>(null);
  const [error, setError] = useState<string | null>(null);
  const [appleOk, setAppleOk] = useState(false);

  useEffect(() => {
    if (appleSignInAllowed) AppleAuthentication.isAvailableAsync().then(setAppleOk, () => setAppleOk(false));
  }, []);

  const run = async (kind: 'email' | 'apple' | 'google', fn: () => Promise<void>) => {
    setError(null);
    setBusy(kind);
    try {
      await fn();
      router.replace('/(tabs)');
      if (kind === 'email' && mode === 'register') router.push('/dogrula'); // yeni hesap: kodu hemen gir
    } catch (e: any) {
      if (!(e instanceof Cancelled)) setError(e?.message ?? 'Giriş yapılamadı.');
    } finally {
      setBusy(null);
    }
  };

  const submitEmail = () => {
    const mail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return setError('Geçerli bir e-posta yaz.');
    if (password.length < 8) return setError('Şifre en az 8 karakter olmalı.');
    run('email', () => signInEmail(mode, mail, password, mode === 'register' ? name.trim() : undefined));
  };

  const open = (path: string) => WebBrowser.openBrowserAsync(`${SITE}/${path}`).catch(() => {});

  return (
    <SafeAreaView style={styles.root} edges={['bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.head}>
            <View style={styles.mark}>
              <GarageMark size={48} />
            </View>
            <T variant="title">{mode === 'register' ? 'Garajını oluştur' : 'Tekrar hoş geldin'}</T>
            <T color={colors.muted}>Verilerin hesabına kaydedilir; telefon değişse de garajın seninle gelir.</T>
          </View>

          {appleOk ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={
                mode === 'register'
                  ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
                  : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
              }
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radius.md}
              style={[styles.social, busy && { opacity: 0.5 }]}
              onPress={() => !busy && run('apple', signInApple)}
            />
          ) : null}

          {googleAvailable ? (
            <Pressable
              accessibilityRole="button"
              disabled={!!busy}
              onPress={() => {
                tap();
                run('google', signInGoogle);
              }}
              style={({ pressed }) => [styles.social, styles.google, (pressed || busy) && { opacity: 0.6 }]}>
              {busy === 'google' ? <ActivityIndicator color={colors.ink} /> : <GoogleLogo />}
              <Text maxFontSizeMultiplier={1.3} style={styles.googleText}>Google ile devam et</Text>
            </Pressable>
          ) : null}

          {appleOk || googleAvailable ? (
            <View style={styles.divider}>
              <View style={styles.line} />
              <T variant="small">ya da e-posta ile</T>
              <View style={styles.line} />
            </View>
          ) : null}

          {mode === 'register' ? (
            <Field label="Adın" value={name} onChangeText={setName} placeholder="İsteğe bağlı" autoComplete="name" textContentType="name" />
          ) : null}
          <Field
            label="E-posta"
            value={email}
            onChangeText={setEmail}
            placeholder="ornek@mail.com"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType={mode === 'register' ? 'username' : 'emailAddress'}
          />
          <Field
            label="Şifre"
            value={password}
            onChangeText={setPassword}
            placeholder="En az 8 karakter"
            secureTextEntry
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            textContentType={mode === 'register' ? 'newPassword' : 'password'}
            onSubmitEditing={submitEmail}
            returnKeyType="go"
          />

          {mode === 'login' ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push({ pathname: '/sifre', params: { email: email.trim() } })}
              style={{ alignSelf: 'flex-end' }}>
              <Text maxFontSizeMultiplier={1.3} style={styles.forgot}>Şifremi unuttum</Text>
            </Pressable>
          ) : null}

          {error ? <T color={colors.danger}>{error}</T> : null}

          <Button
            title={busy === 'email' ? 'Bekle…' : mode === 'register' ? 'Hesap oluştur' : 'Giriş yap'}
            disabled={!!busy}
            onPress={submitEmail}
          />

          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              setError(null);
              setMode(mode === 'register' ? 'login' : 'register');
            }}
            style={{ alignSelf: 'center', padding: space.sm }}>
            <Text maxFontSizeMultiplier={1.3} style={styles.switch}>{mode === 'register' ? 'Zaten hesabın var mı? Giriş yap' : 'Hesabın yok mu? Kayıt ol'}</Text>
          </Pressable>

          <T variant="small" style={{ textAlign: 'center' }}>
            Devam ederek{' '}
            <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => open('kosullar.html')}>
              Kullanım koşullarını
            </Text>{' '}
            kabul etmiş olursun. Verilerin{' '}
            <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => open('kvkk.html')}>
              KVKK aydınlatma metnine
            </Text>{' '}
            ve{' '}
            <Text maxFontSizeMultiplier={1.3} style={styles.link} onPress={() => open('gizlilik.html')}>
              Gizlilik politikasına
            </Text>{' '}
            göre işlenir.
          </T>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  body: { padding: space.xl, gap: space.md, paddingBottom: space.xxl },
  head: { gap: space.sm, marginBottom: space.sm },
  mark: { width: 72, height: 72, borderRadius: 22, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  social: { height: 52, width: '100%' },
  google: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.white,
  },
  googleText: { fontFamily: fonts.semibold, fontSize: 16, color: colors.ink },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginVertical: space.xs },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  switch: { fontFamily: fonts.semibold, color: colors.green, fontSize: 15 },
  forgot: { fontFamily: fonts.semibold, color: colors.green, fontSize: 14 },
  link: { color: colors.green, fontFamily: fonts.semibold, textDecorationLine: 'underline' },
});
