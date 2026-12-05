-- Denli Garage veritabanı şeması. Her açılışta çalışır; IF NOT EXISTS ile tekrar güvenli.
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext UNIQUE,
  password_hash text,
  name          text,
  google_sub    text UNIQUE,
  apple_sub     text UNIQUE,
  plus_until    timestamptz,
  plus_source   text,                 -- 'store' (RevenueCat) | 'admin'
  disabled      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   bytea PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform     text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- Kullanıcının garaj verisi (araçlar, masraflar, belgeler) tek JSON belge olarak; version ile çakışma kontrolü.
CREATE TABLE IF NOT EXISTS user_data (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       jsonb NOT NULL,
  version    integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS push_tokens (
  token      text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform   text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id         bigserial PRIMARY KEY,
  title      text NOT NULL,
  body       text NOT NULL,
  target     text NOT NULL,          -- all | plus | free | user:<id>
  sent       integer NOT NULL DEFAULT 0,
  failed     integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash bytea PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Belge fotoğrafları (dosyanın kendisi FILES_DIR/<user_id>/<id>.jpg)
CREATE TABLE IF NOT EXISTS files (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'doc',
  size       integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS files_user_idx ON files(user_id);

-- Uygulama içi duyuru: push'tan bağımsız, uygulama açılınca Garaj ekranında görünür
CREATE TABLE IF NOT EXISTS announcements (
  id         bigserial PRIMARY KEY,
  title      text NOT NULL,
  body       text NOT NULL,
  target     text NOT NULL DEFAULT 'all',   -- all | plus | free
  active     boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Admin işlem geçmişi
CREATE TABLE IF NOT EXISTS admin_log (
  id         bigserial PRIMARY KEY,
  action     text NOT NULL,
  detail     text NOT NULL DEFAULT '',
  user_id    uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_log_created_idx ON admin_log(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_log_action_idx ON admin_log(action, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_log_user_idx ON admin_log(user_id, created_at DESC);

-- E-posta doğrulama
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;
-- Sosyal girişle gelen e-postalar sağlayıcı tarafından doğrulanmıştır
UPDATE users SET email_verified = true WHERE NOT email_verified AND password_hash IS NULL AND email IS NOT NULL;
CREATE TABLE IF NOT EXISTS email_codes (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    text NOT NULL,            -- verify | reset
  code_hash  bytea NOT NULL,
  attempts   integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, purpose)
);

-- Admin panelden gönderilen e-postalar
CREATE TABLE IF NOT EXISTS emails (
  id         bigserial PRIMARY KEY,
  subject    text NOT NULL,
  body       text NOT NULL,
  target     text NOT NULL,           -- all | plus | free | verified | users:<n> | test:<adres>
  total      integer NOT NULL DEFAULT 0,
  sent       integer NOT NULL DEFAULT 0,
  failed     integer NOT NULL DEFAULT 0,
  status     text NOT NULL DEFAULT 'sending',   -- sending | done
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ticari elektronik ileti (kampanya e-postası) izni — 6563 sayılı Kanun: yalnız onay verenlere gönderilir
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in_at timestamptz;
ALTER TABLE emails ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'info';   -- info (hizmet bilgilendirme) | marketing
