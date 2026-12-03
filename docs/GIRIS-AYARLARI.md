# Google ve Apple ile giriş: kurulum

Kod hazır. Eksik olan yalnızca Google ve Apple tarafındaki kimlikler. Bunlar girilmeden düğmeler gizli kalır (Google) ya da hata verir (Apple).

## Google ile giriş

1. https://console.cloud.google.com → yeni proje: **Denli Garage**.
2. **APIs & Services → OAuth consent screen**: External, uygulama adı "Denli Garage", destek e-postası, gizlilik linki `https://garage.getdenli.com/gizlilik.html`. Yayınla (Publish app).
3. **Credentials → Create credentials → OAuth client ID**, üç tane:
   - **Web application** (adı: Denli Garage Web). Kimliği `xxx.apps.googleusercontent.com` → bu "web client ID".
   - **iOS**: Bundle ID `com.getdenli.garage`. Kimliği → "iOS client ID".
   - **Android**: paket `com.getdenli.garage`, SHA-1 parmak izi (EAS: `npx eas-cli@latest credentials` → Android → keystore → SHA-1; Play'e yükleyince Play Console → App integrity'deki SHA-1'i de ekle).
4. `app.json` → `expo.extra`:
   ```json
   "googleIosClientId": "<iOS client ID>",
   "googleWebClientId": "<web client ID>"
   ```
5. Sunucu `.env` (`/srv/garage-api/.env`):
   ```
   GOOGLE_CLIENT_IDS=<web client ID>,<iOS client ID>,<Android client ID>
   ```
   Sonra: `docker compose up -d`.
6. Uygulamayı yeniden derle (`npx expo run:ios --device` ya da EAS build). Google düğmesi giriş ekranında görünür.

## Apple ile giriş (ücretli Apple Developer hesabı gerekir)

1. https://developer.apple.com/account → Certificates, IDs & Profiles → Identifiers → `com.getdenli.garage` → **Sign In with Apple** işaretle → Save.
2. Sunucu `.env`'de `APPLE_AUDIENCES=com.getdenli.garage` (zaten böyle).
3. Derlemeyi `FREE_SIGNING=1` **olmadan** yap: `npx expo run:ios --device --configuration Release` ya da `npx eas-cli@latest build -p ios`.
4. App Store kuralı: Google ile giriş varsa Apple ile giriş de olmalı. İkisi de hazır.

## Push bildirimi (ücretli hesap gerekir)

1. `npx eas-cli@latest init` → `app.json`'a `extra.eas.projectId` eklenir.
2. `npx eas-cli@latest credentials` → iOS → Push Notifications key oluştur (EAS yönetir).
3. Android için Firebase projesi + `google-services.json` (EAS dokümanı: "FCM credentials").
4. Admin panelden test bildirimi gönder.
