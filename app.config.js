// app.json'a derleme ayarları ekler.
// - Google girişi: extra.googleIosClientId doluysa google-signin eklentisi ve iOS URL şeması eklenir.
// - FREE_SIGNING=1: ücretsiz Apple hesabıyla Xcode'dan 7 günlük kurulum. Ücretsiz hesap "Apple ile giriş" ve
//   push yetkisi vermediği için bu iki yetki kaldırılır, uygulamada Apple düğmesi gizlenir.
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = ({ config }) => {
  const extra = { ...(config.extra ?? {}) };
  const plugins = [...(config.plugins ?? [])];

  const iosClientId = extra.googleIosClientId;
  if (iosClientId) {
    const scheme = `com.googleusercontent.apps.${iosClientId.replace('.apps.googleusercontent.com', '')}`;
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme: scheme }]);
  }

  const free = process.env.FREE_SIGNING === '1';
  extra.freeSigning = free;
  if (free) {
    // Başa eklenir: mod zincirinde en son çalışır, diğer eklentilerin yazdığı yetkileri temizler.
    plugins.unshift((c) =>
      withEntitlementsPlist(c, (mod) => {
        delete mod.modResults['aps-environment'];
        delete mod.modResults['com.apple.developer.applesignin'];
        return mod;
      }),
    );
  }

  return { ...config, extra, plugins, ios: { ...config.ios, usesAppleSignIn: !free } };
};
