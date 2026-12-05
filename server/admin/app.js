// Admin panel arayüzü. Kullanıcı verisi her zaman textContent ile yazılır (XSS'e karşı).
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const nf = new Intl.NumberFormat('tr-TR');
const tl = (n) => `₺${nf.format(Math.round(n))}`;
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const SVG = 'http://www.w3.org/2000/svg';

function ago(v) {
  if (!v) return '—';
  const m = Math.round((Date.now() - new Date(v).getTime()) / 60000);
  if (m < 2) return 'şimdi';
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} sa önce`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} gün önce` : fmtDate(v);
}

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const ch of children.flat()) if (ch != null && ch !== false) el.append(ch instanceof Node ? ch : String(ch));
  return el;
}
function s(tag, attrs = {}) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/admin-api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'denli-admin' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') showLogin();
  if (!res.ok) throw new Error(json.error || 'İstek başarısız.');
  return json;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2800);
}

const initials = (name, email) => {
  const src = (name || email || '?').trim();
  const parts = src.split(/[\s@.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (name ? (parts[1]?.[0] ?? '') : '')).toLocaleUpperCase('tr-TR');
};
const providerText = (p) => [p.password && 'E-posta', p.google && 'Google', p.apple && 'Apple'].filter(Boolean).join(' · ') || '—';
const targetLabel = (t) => ({ all: 'Tüm üyeler', plus: 'Plus üyeler', free: 'Ücretsiz üyeler' })[t] ?? 'Tek üye';
const TYPE_LABEL = { otomobil: 'Otomobil', motosiklet: 'Motosiklet', traktor: 'Traktör' };
const PLATFORM_LABEL = { ios: 'iPhone', android: 'Android', web: 'Web' };

// ---- Giriş ----
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
}
function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  show(location.hash.slice(1) || 'overview');
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#login-error').textContent = '';
  try {
    await call('/login', { method: 'POST', body: { email: f.get('email'), password: f.get('password') } });
    e.target.reset();
    showApp();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

async function logout() {
  await call('/logout', { method: 'POST' }).catch(() => {});
  showLogin();
}
$('#logout').addEventListener('click', logout);
$('#logout-m').addEventListener('click', logout);

// ---- Sekmeler ----
const VIEWS = ['overview', 'users', 'notify', 'mail', 'announce', 'system', 'log'];
function show(view) {
  if (!VIEWS.includes(view)) view = 'overview';
  history.replaceState(null, '', `#${view}`);
  $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $$('.view').forEach((sec) => (sec.hidden = sec.id !== `view-${view}`));
  window.scrollTo({ top: 0 });
  const load = { overview: loadStats, users: loadUsers, notify: () => Promise.all([loadNotifications(), updateAudience()]), mail: loadMail, announce: loadAnnouncements, system: loadSystem, log: loadLog }[view];
  load().catch((err) => toast(err.message));
}
$$('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---- Genel ----
function bars(el, items, labelFn = (x) => x) {
  const total = items.reduce((a, b) => a + b.n, 0);
  if (!total) return el.replaceChildren(h('p', { class: 'empty' }, 'Henüz veri yok.'));
  const max = Math.max(...items.map((i) => i.n));
  el.replaceChildren(
    ...items.map((i) => {
      const fill = h('div', { class: 'bar-fill' });
      requestAnimationFrame(() => (fill.style.width = `${Math.max(2, (i.n / max) * 100)}%`));
      return h(
        'div',
        { class: 'bar-row' },
        h('div', { class: 'bar-label' }, h('span', {}, labelFn(i.label)), h('b', {}, `${nf.format(i.n)} `, h('span', { class: 'muted small' }, `%${Math.round((i.n / total) * 100)}`))),
        h('div', { class: 'bar-track' }, fill),
      );
    }),
  );
}

function chart(el, series) {
  const W = 600;
  const H = 220;
  const P = { l: 28, r: 8, t: 10, b: 22 };
  const max = Math.max(4, ...series.map((d) => Math.max(d.signups, d.active)));
  const step = (W - P.l - P.r) / series.length;
  const y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
  for (const f of [0, 0.5, 1]) {
    const v = Math.round(max * f);
    svg.append(s('line', { class: 'grid', x1: P.l, x2: W - P.r, y1: y(v), y2: y(v) }));
    const t = s('text', { class: 'axis', x: 0, y: y(v) + 3 });
    t.textContent = nf.format(v);
    svg.append(t);
  }
  series.forEach((d, i) => {
    const x = P.l + i * step + step * 0.2;
    const bh = H - P.b - y(d.signups);
    const r = s('rect', { class: 'bar', x, y: y(d.signups), width: step * 0.6, height: Math.max(0, bh), rx: 2 });
    const title = s('title');
    title.textContent = `${fmtDate(d.day)}: ${d.signups} yeni, ${d.active} aktif`;
    r.append(title);
    svg.append(r);
    if (i % 7 === 0 || (i === series.length - 1 && i % 7 > 3)) {
      const t = s('text', { class: 'axis', x: P.l + i * step, y: H - 6 });
      t.textContent = new Date(d.day).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
      svg.append(t);
    }
  });
  const pts = series.map((d, i) => `${P.l + i * step + step / 2},${y(d.active)}`);
  svg.append(s('path', { class: 'area', d: `M${P.l + step / 2},${H - P.b} L${pts.join(' L')} L${P.l + (series.length - 0.5) * step},${H - P.b} Z` }));
  svg.append(s('path', { class: 'line', d: `M${pts.join(' L')}` }));
  el.replaceChildren(svg);
}

async function loadStats() {
  const st = await call('/stats');
  const kpi = (label, n, sub, cls = '') => h('div', { class: `kpi ${cls}` }, h('span', {}, label), h('b', {}, typeof n === 'number' ? nf.format(n) : n), sub ? h('small', {}, sub) : null);
  const conv = st.users ? Math.round((st.plus / st.users) * 100) : 0;
  $('#kpis').replaceChildren(
    kpi('Toplam üye', st.users, st.new7 ? `+${st.new7} bu hafta` : null, 'hero'),
    kpi('Plus üye', st.plus, `%${conv} dönüşüm`),
    kpi('Bugün aktif', st.active1, `${st.active7} son 7 gün`),
    kpi('Bugün katılan', st.new1),
    kpi('E-postası doğrulanan', st.verified, st.users ? `%${Math.round((st.verified / st.users) * 100)}` : null),
    kpi('Bildirim alabilen', st.reachable),
    kpi('Kayıtlı araç', st.vehicles),
    kpi('Girilen masraf', st.expenses),
    kpi('Bakım planı', st.plans),
    kpi('Belge / fotoğraf', `${nf.format(st.docs)} / ${nf.format(st.files)}`),
    kpi('Plus bitiyor (7 gün)', st.plusExpiring, st.plusExpiring ? 'Hatırlatma gönderebilirsin' : null, st.plusExpiring ? 'alert' : ''),
  );
  chart($('#chart'), st.series);
  bars(
    $('#providers'),
    [
      { label: 'E-posta', n: st.providers.password },
      { label: 'Google', n: st.providers.google },
      { label: 'Apple', n: st.providers.apple },
    ].filter((x) => x.n),
  );
  bars($('#platforms'), st.platforms.map((p) => ({ label: p.platform, n: p.n })), (l) => PLATFORM_LABEL[l] ?? l);
  bars($('#types'), st.types.map((t) => ({ label: t.type, n: t.n })), (l) => TYPE_LABEL[l] ?? l ?? 'Diğer');
  bars($('#brands'), st.brands.map((b) => ({ label: b.brand, n: b.n })));
  $('#updated').textContent = `Güncellendi: ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
}
$('#refresh').addEventListener('click', () => loadStats().then(() => toast('Güncellendi.')).catch((e) => toast(e.message)));

// ---- Üyeler ----
let page = 1;
let current = null;
const selected = new Map(); // id → etiket (mail için çoklu seçim)

function syncSelectBar() {
  $('#select-bar').hidden = selected.size === 0;
  $('#select-count').textContent = `${selected.size} üye seçili`;
}
$('#select-clear').addEventListener('click', () => {
  selected.clear();
  syncSelectBar();
  loadUsers();
});
$('#select-mail').addEventListener('click', () => {
  $('#mail-form').elements.target.value = 'users';
  show('mail');
});

async function loadUsers() {
  const f = new FormData($('#user-search'));
  const params = new URLSearchParams({ q: f.get('q') || '', filter: f.get('filter') || 'all', page: String(page) });
  const data = await call(`/users?${params}`);
  $('#user-total').textContent = `(${nf.format(data.total)})`;
  $('#page').textContent = `Sayfa ${data.page} / ${Math.max(1, Math.ceil(data.total / 50))}`;
  $('#prev').disabled = page <= 1;
  $('#next').disabled = page * 50 >= data.total;
  const rows = data.users.map((u) => {
    const box = h('input', { type: 'checkbox', class: 'pick', 'aria-label': `${u.name || u.email || 'Üye'} seç` });
    box.checked = selected.has(u.id);
    box.addEventListener('change', () => {
      if (box.checked) selected.set(u.id, u.email || u.name || u.id);
      else selected.delete(u.id);
      syncSelectBar();
    });
    return h(
      'div',
      { class: `row-item${u.disabled ? ' off' : ''}` },
      box,
      h(
        'button',
        { type: 'button', class: 'row-open', onclick: () => openUser(u.id) },
        h('div', { class: 'avatar' }, initials(u.name, u.email)),
        h('div', { class: 'row-main' }, h('b', {}, u.name || u.email || 'İsimsiz'), h('span', {}, `${u.email || u.id} · ${providerText(u.providers)}`)),
        h(
          'div',
          { class: 'row-meta' },
          h('span', { class: 'hide-sm' }, `${u.vehicles} araç`),
          h('span', { class: 'hide-sm' }, ago(u.lastSeenAt)),
          u.email && !u.emailVerified ? h('span', { class: 'pill hide-sm' }, 'Doğrulanmadı') : null,
          u.disabled ? h('span', { class: 'pill off' }, 'Askıda') : u.plus ? h('span', { class: 'pill plus' }, 'Plus') : h('span', { class: 'pill' }, 'Ücretsiz'),
        ),
      ),
    );
  });
  $('#user-list').replaceChildren(...(rows.length ? rows : [h('p', { class: 'row-item muted' }, 'Üye bulunamadı.')]));
}

let searchTimer;
$('#user-search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => ((page = 1), loadUsers().catch((e) => toast(e.message))), 300);
});
$('#user-search').addEventListener('submit', (e) => e.preventDefault());
$('#prev').addEventListener('click', () => (page--, loadUsers()));
$('#next').addEventListener('click', () => (page++, loadUsers()));

async function openUser(id) {
  const d = await call(`/users/${id}`).catch((e) => (toast(e.message), null));
  if (!d) return;
  const u = d.user;
  current = u;
  $('#ud-avatar').textContent = initials(u.name, u.email);
  $('#ud-avatar').className = 'avatar big';
  $('#ud-title').textContent = u.name || u.email || 'İsimsiz üye';
  $('#ud-sub').textContent = u.email || 'E-posta yok';
  $('#ud-pills').replaceChildren(
    u.disabled ? h('span', { class: 'pill off' }, 'Askıda') : h('span', { class: 'pill ok' }, 'Aktif'),
    u.plus ? h('span', { class: 'pill plus' }, `Plus · ${fmtDate(u.plusUntil)}${u.plusSource === 'admin' ? ' (panel)' : ''}`) : h('span', { class: 'pill' }, 'Ücretsiz'),
    h('span', { class: 'pill' }, providerText(u.providers)),
    u.email ? (u.emailVerified ? h('span', { class: 'pill ok' }, 'E-posta doğrulandı') : h('span', { class: 'pill off' }, 'E-posta doğrulanmadı')) : null,
    ...[...new Set(d.sessions.map((x) => x.platform).filter(Boolean))].map((p) => h('span', { class: 'pill' }, PLATFORM_LABEL[p] ?? p)),
  );
  const mk = (n, label) => h('div', {}, h('b', {}, n), h('span', {}, label));
  $('#ud-kpis').replaceChildren(mk(nf.format(d.counts.expenses), 'masraf'), mk(tl(d.spend), 'toplam'), mk(nf.format(d.counts.docs), 'belge'), mk(nf.format(d.counts.plans), 'bakım planı'));
  $('#ud-vehicles').replaceChildren(
    ...(d.vehicles.length
      ? d.vehicles.map((v) =>
          h(
            'div',
            { class: 'vehicle' },
            h('div', {}, h('b', {}, [v.brand, v.model].filter(Boolean).join(' ') || 'Araç'), h('div', { class: 'muted small' }, [TYPE_LABEL[v.type], v.year, v.odometer != null ? `${nf.format(v.odometer)} ${v.type === 'traktor' ? 'saat' : 'km'}` : null].filter(Boolean).join(' · '))),
            v.plate ? h('span', { class: 'plate' }, v.plate) : null,
          ),
        )
      : [h('p', { class: 'empty' }, 'Araç yok.')]),
  );
  const info = [
    ['ID', u.id],
    ['Kayıt', fmtDateTime(u.createdAt)],
    ['Son görülme', `${fmtDateTime(u.lastSeenAt)} (${ago(u.lastSeenAt)})`],
    ['Son senkron', fmtDateTime(d.syncedAt)],
    ['Açık oturum', String(d.sessions.length)],
    ['Bildirim cihazı', d.devices.length ? d.devices.map((x) => PLATFORM_LABEL[x.platform] ?? x.platform ?? '?').join(', ') : 'Yok'],
    ['Fotoğraflar', `${d.counts.files} dosya · ${(d.fileBytes / 1048576).toFixed(1)} MB`],
  ];
  $('#ud-info').replaceChildren(...info.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  $('#ud-history').replaceChildren(
    ...(d.history.length
      ? d.history.map((x) => h('div', { class: 'row-item' }, h('div', { class: 'row-main' }, h('b', {}, x.detail || x.action), h('span', {}, fmtDateTime(x.created_at)))))
      : [h('p', { class: 'row-item muted' }, 'Henüz işlem yok.')]),
  );
  $('#ud-disable').textContent = u.disabled ? 'Askıyı kaldır' : 'Askıya al';
  $('#ud-error').textContent = '';
  if (!$('#user-dialog').open) $('#user-dialog').showModal();
}
$('#ud-close').addEventListener('click', () => $('#user-dialog').close());
$('#user-dialog').addEventListener('click', (e) => e.target === e.currentTarget && e.currentTarget.close());

async function userAction(fn, okMsg, close = false) {
  $('#ud-error').textContent = '';
  try {
    await fn();
    toast(okMsg);
    if (close) $('#user-dialog').close();
    else await openUser(current.id);
    loadUsers().catch(() => {});
  } catch (err) {
    $('#ud-error').textContent = err.message;
  }
}

$$('[data-plus]').forEach((b) =>
  b.addEventListener('click', () => {
    const days = Number(b.dataset.plus);
    if (!days && !confirm("Plus kaldırılsın mı?")) return;
    userAction(() => call(`/users/${current.id}/plus`, { method: 'POST', body: { days } }), days ? 'Plus süresi eklendi.' : 'Plus kaldırıldı.');
  }),
);
$('#ud-disable').addEventListener('click', () => {
  if (!current.disabled && !confirm('Hesap askıya alınsın mı? Tüm cihazlardan çıkış yapılır ve giriş yapamaz.')) return;
  userAction(() => call(`/users/${current.id}/disable`, { method: 'POST', body: { disabled: !current.disabled } }), current.disabled ? 'Askı kaldırıldı.' : 'Hesap askıya alındı.');
});
$('#ud-logout').addEventListener('click', () => {
  if (!confirm('Bu üye tüm cihazlardan çıkarılsın mı? Verisi silinmez.')) return;
  userAction(() => call(`/users/${current.id}/logout`, { method: 'POST' }), 'Tüm oturumlar kapatıldı.');
});
$('#ud-delete').addEventListener('click', () => {
  const label = current.email || current.id;
  if (prompt(`Bu hesap ve tüm verisi kalıcı olarak silinecek. Onaylamak için yaz:\n${label}`) !== label) return;
  userAction(() => call(`/users/${current.id}/delete`, { method: 'POST' }), 'Hesap silindi.', true);
});
$('#ud-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(current.id).catch(() => {});
  toast('ID kopyalandı.');
});
$('#ud-mail').addEventListener('click', () => {
  $('#user-dialog').close();
  selected.clear();
  selected.set(current.id, current.email || current.id);
  syncSelectBar();
  $('#mail-form').elements.target.value = 'users';
  show('mail');
  $('#mail-form').elements.subject.focus();
});
for (const [btn, kind, label] of [
  ['#ud-reset', 'reset', 'Şifre sıfırlama kodu'],
  ['#ud-verify', 'verify', 'Doğrulama kodu'],
]) {
  $(btn).addEventListener('click', () => {
    if (!current.email) return ($('#ud-error').textContent = 'Bu üyenin e-postası yok.');
    if (!confirm(`${label} ${current.email} adresine gönderilsin mi?`)) return;
    userAction(() => call(`/users/${current.id}/send/${kind}`, { method: 'POST' }), `${label} gönderildi.`);
  });
}

$('#ud-notify').addEventListener('click', () => {
  $('#user-dialog').close();
  const f = $('#notify-form');
  f.elements.target.value = 'user';
  f.elements.userId.value = current.id;
  syncNotifyForm();
  show('notify');
  f.elements.title.focus();
});

// ---- Bildirim ----
const nform = $('#notify-form');
let audienceTimer;
function updateAudience() {
  clearTimeout(audienceTimer);
  audienceTimer = setTimeout(async () => {
    const params = new URLSearchParams({ target: nform.elements.target.value, userId: nform.elements.userId.value.trim() });
    const r = await call(`/notify/count?${params}`).catch(() => ({ devices: 0 }));
    $('#audience').textContent = r.devices ? `${nf.format(r.devices)} cihaza gönderilecek.` : 'Bu hedefte bildirim alabilen cihaz yok. Uygulama içi duyuru kullanabilirsin.';
  }, 250);
  return Promise.resolve();
}
function syncNotifyForm() {
  const single = nform.elements.target.value === 'user';
  $('#notify-user').hidden = !single;
  $('#announce-row').hidden = single;
  for (const name of ['title', 'body']) {
    const el = nform.elements[name];
    $(`.count[data-for="${name}"]`).textContent = `${el.value.length}/${el.maxLength}`;
  }
  $('#pv-title').textContent = nform.elements.title.value || 'Başlık';
  $('#pv-body').textContent = nform.elements.body.value || 'Mesajın burada görünür.';
}
nform.addEventListener('input', (e) => {
  syncNotifyForm();
  if (e.target.name === 'target' || e.target.name === 'userId') updateAudience();
});
nform.elements.target.addEventListener('change', () => (syncNotifyForm(), updateAudience()));

nform.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(nform);
  const body = { ...Object.fromEntries(f.entries()), announce: nform.elements.announce.checked };
  $('#notify-error').textContent = '';
  if (body.target !== 'user' && !confirm(`${targetLabel(body.target)} için bildirim gönderilsin mi?`)) return;
  const btn = nform.querySelector('button');
  btn.disabled = true;
  try {
    const r = await call('/notify', { method: 'POST', body });
    toast(r.devices ? `${r.sent} cihaza ulaştı${r.failed ? `, ${r.failed} hata` : ''}.` : body.announce ? 'Duyuru yayında (push alacak cihaz yok).' : 'Bildirim alabilen cihaz yok.');
    nform.elements.title.value = '';
    nform.elements.body.value = '';
    nform.elements.announce.checked = false;
    syncNotifyForm();
    loadNotifications();
  } catch (err) {
    $('#notify-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

async function loadNotifications() {
  const { notifications } = await call('/notifications');
  const rows = notifications.map((n) =>
    h(
      'div',
      { class: 'row-item' },
      h('div', { class: 'row-main' }, h('b', {}, n.title), h('span', {}, n.body)),
      h('div', { class: 'row-meta' }, h('span', { class: 'hide-sm' }, targetLabel(n.target)), h('span', { class: 'pill ok' }, `${n.sent} ulaştı`), n.failed ? h('span', { class: 'pill off' }, `${n.failed} hata`) : null, h('span', { class: 'hide-sm' }, ago(n.created_at))),
    ),
  );
  $('#notify-list').replaceChildren(...(rows.length ? rows : [h('p', { class: 'row-item muted' }, 'Henüz bildirim gönderilmedi.')]));
}

// ---- Duyuru ----
$('#announce-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(e.target).entries());
  $('#announce-error').textContent = '';
  try {
    await call('/announcements', { method: 'POST', body: { ...f, days: Number(f.days) } });
    toast('Duyuru yayında.');
    e.target.elements.title.value = '';
    e.target.elements.body.value = '';
    loadAnnouncements();
  } catch (err) {
    $('#announce-error').textContent = err.message;
  }
});

async function loadAnnouncements() {
  const { announcements } = await call('/announcements');
  const live = (a) => a.active && (!a.expires_at || new Date(a.expires_at) > new Date());
  const rows = announcements.map((a) =>
    h(
      'div',
      { class: `row-item${live(a) ? '' : ' off'}` },
      h('div', { class: 'row-main' }, h('b', {}, a.title), h('span', {}, a.body)),
      h(
        'div',
        { class: 'row-meta' },
        h('span', { class: 'hide-sm' }, `${targetLabel(a.target)} · ${a.expires_at ? `${fmtDate(a.expires_at)}'e kadar` : 'süresiz'}`),
        live(a) ? h('span', { class: 'pill ok' }, 'Yayında') : h('span', { class: 'pill' }, a.active ? 'Süresi doldu' : 'Kaldırıldı'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn small ghost',
            onclick: async () => {
              await call(`/announcements/${a.id}/toggle`, { method: 'POST' }).catch((err) => toast(err.message));
              loadAnnouncements();
            },
          },
          a.active ? 'Kaldır' : 'Yayınla',
        ),
      ),
    ),
  );
  $('#announce-list').replaceChildren(...(rows.length ? rows : [h('p', { class: 'row-item muted' }, 'Henüz duyuru yok.')]));
}

// ---- Mail ----
const mform = $('#mail-form');
const kindOf = () => mform.querySelector('input[name=kind]:checked').value;
const fmtBytes = (n) => (n == null ? '—' : n > 1073741824 ? `${(n / 1073741824).toFixed(1)} GB` : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

let mailTimer;
function updateMailAudience() {
  const target = mform.elements.target.value;
  const users = target === 'users';
  $('#mail-selected').hidden = !users;
  $('#mail-selected').textContent = users
    ? selected.size
      ? `Seçili: ${[...selected.values()].slice(0, 6).join(', ')}${selected.size > 6 ? ` ve ${selected.size - 6} kişi daha` : ''}`
      : 'Üyeler sekmesinden kutucukla üye seç.'
    : '';
  $('#kind-hint').textContent =
    kindOf() === 'marketing'
      ? 'Kampanya ve tanıtım içeriği yalnızca uygulamada izin veren üyelere gider; e-postaya "Abonelikten çık" bağlantısı eklenir (6563 sayılı Kanun).'
      : 'Hizmetle ilgili bilgilendirme (bakım, güncelleme, hesap). Tanıtım içeriği eklemeyin; o zaman Kampanya seçin.';
  for (const el of mform.querySelectorAll('[data-count]')) $(`.count[data-for="${el.dataset.count}"]`).textContent = `${el.value.length}/${el.maxLength}`;
  clearTimeout(mailTimer);
  mailTimer = setTimeout(async () => {
    const params = new URLSearchParams({ target, kind: kindOf(), ids: [...selected.keys()].join(',') });
    const r = await call(`/mail/count?${params}`).catch(() => ({ recipients: 0 }));
    $('#mail-audience').textContent = r.recipients ? `${nf.format(r.recipients)} kişiye gönderilecek.` : 'Bu hedefte gönderilecek kimse yok.';
  }, 250);
}
mform.addEventListener('input', updateMailAudience);
mform.addEventListener('change', updateMailAudience);

mform.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = Object.fromEntries(new FormData(mform).entries());
  $('#mail-error').textContent = '';
  const body = { ...f, kind: kindOf(), userIds: f.target === 'users' ? [...selected.keys()] : undefined };
  if (!confirm(`"${f.subject}" — ${$('#mail-audience').textContent} Gönderilsin mi?`)) return;
  const btn = mform.querySelector('button');
  btn.disabled = true;
  try {
    const r = await call('/mail', { method: 'POST', body });
    toast(`${r.total} kişiye gönderim başladı.`);
    mform.elements.subject.value = '';
    mform.elements.body.value = '';
    updateMailAudience();
    loadMailList();
    setTimeout(() => loadMailList().catch(() => {}), 4000);
  } catch (err) {
    $('#mail-error').textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

$('#test-send').addEventListener('click', async () => {
  const to = $('#test-to').value.trim();
  const btn = $('#test-send');
  btn.disabled = true;
  try {
    await call('/mail/test', { method: 'POST', body: { to } });
    toast(`Test e-postası ${to} adresine gönderildi.`);
    loadMailList();
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

const mailTarget = (t) =>
  t.startsWith('test:')
    ? `Test · ${t.slice(5)}`
    : t.startsWith('users:')
      ? `${t.slice(6)} seçili üye`
      : ({ all: 'Tüm üyeler', plus: 'Plus üyeler', free: 'Ücretsiz üyeler', verified: 'Doğrulanmış üyeler' }[t] ?? t);

async function loadMailList() {
  const { mails } = await call('/mails');
  const rows = mails.map((m) =>
    h(
      'div',
      { class: 'row-item' },
      h('div', { class: 'row-main' }, h('b', {}, m.subject), h('span', {}, `${mailTarget(m.target)}${m.kind === 'marketing' ? ' · Kampanya' : ''}`)),
      h(
        'div',
        { class: 'row-meta' },
        m.status === 'sending' ? h('span', { class: 'pill plus' }, `Gönderiliyor ${m.sent}/${m.total}`) : h('span', { class: 'pill ok' }, `${m.sent}/${m.total} gitti`),
        m.failed ? h('span', { class: 'pill off' }, `${m.failed} hata`) : null,
        h('span', { class: 'hide-sm' }, ago(m.created_at)),
      ),
    ),
  );
  $('#mail-list').replaceChildren(...(rows.length ? rows : [h('p', { class: 'row-item muted' }, 'Henüz e-posta gönderilmedi.')]));
}

async function loadMail() {
  updateMailAudience();
  await loadMailList();
  const st = await call('/system').catch(() => null);
  const smtp = st?.smtp;
  $('#smtp-line').textContent = !smtp ? 'SMTP durumu alınamadı.' : smtp.ok ? `SMTP çalışıyor · ${smtp.user ?? ''} · ${smtp.host ?? ''}` : `SMTP çalışmıyor: ${smtp.error}`;
  $('#smtp-line').style.color = smtp?.ok ? 'var(--ok)' : 'var(--danger)';
}

// ---- Sistem ----
function statusRow(level, title, detail) {
  return h('div', { class: 'row-item' }, h('span', { class: `status-dot ${level}` }), h('div', { class: 'row-main' }, h('b', {}, title), h('span', {}, detail)));
}

async function loadSystem(fresh = false) {
  const s = await call(fresh ? '/system?smtp=1' : '/system');
  const up = s.uptime > 86400 ? `${Math.floor(s.uptime / 86400)} gün` : `${Math.floor(s.uptime / 3600)} sa ${Math.floor((s.uptime % 3600) / 60)} dk`;
  const diskUsed = s.disk ? 1 - s.disk.free / s.disk.total : null;
  const memUsed = 1 - s.memory.osFree / s.memory.osTotal;
  const kpi = (label, val, sub, cls = '') => h('div', { class: `kpi ${cls}` }, h('span', {}, label), h('b', {}, val), sub ? h('small', {}, sub) : null);
  $('#sys-kpis').replaceChildren(
    kpi('Çalışma süresi', up, `Node ${s.node}`, 'hero'),
    kpi('Veritabanı yanıtı', `${s.dbMs} ms`, `Boyut ${fmtBytes(Number(s.db.size))}`, s.dbMs > 200 ? 'alert' : ''),
    kpi('Disk', diskUsed == null ? '—' : `%${Math.round(diskUsed * 100)}`, s.disk ? `${fmtBytes(s.disk.free)} boş` : null, diskUsed > 0.85 ? 'alert' : ''),
    kpi('Bellek (sunucu)', `%${Math.round(memUsed * 100)}`, `Uygulama ${fmtBytes(s.memory.rss)}`, memUsed > 0.9 ? 'alert' : ''),
    kpi('Yük (1 dk)', s.load[0].toFixed(2)),
    kpi('Açık oturum', nf.format(s.db.sessions), `${nf.format(s.db.sessions_active)} son 24 saat`),
    kpi('Belge fotoğrafı', nf.format(s.db.files), fmtBytes(Number(s.db.files_bytes))),
    kpi('Hatalı admin girişi (24 sa)', nf.format(s.db.admin_fails), s.db.admin_fails ? 'Aşağıdaki listeye bak' : 'Temiz', s.db.admin_fails ? 'alert' : ''),
  );

  const b = s.backups;
  const last = b?.[0];
  const ageH = last ? (Date.now() - new Date(last.at).getTime()) / 3600000 : null;
  $('#sys-backups').replaceChildren(
    !b
      ? statusRow('bad', 'Yedek klasörü okunamadı', '/srv/backups konteynere bağlı değil ya da yok.')
      : !last
        ? statusRow('bad', 'Hiç yedek yok', 'Gece yedeği (cron) çalışmıyor olabilir.')
        : statusRow(ageH < 26 ? 'ok' : 'bad', ageH < 26 ? 'Yedekler güncel' : 'Son yedek eski!', `Son yedek ${ago(last.at)} · ${b.length} dosya`),
    ...(b ?? []).slice(0, 8).map((f) => h('div', { class: 'row-item' }, h('div', { class: 'row-main' }, h('b', {}, f.name), h('span', {}, `${fmtBytes(f.size)} · ${fmtDateTime(f.at)}`)))),
  );

  const sec = s.security;
  $('#sys-services').replaceChildren(
    statusRow(s.smtp?.ok ? 'ok' : 'bad', 'E-posta (SMTP)', s.smtp?.ok ? `${s.smtp.user} · ${s.smtp.host}` : (s.smtp?.error ?? 'Bilinmiyor')),
    statusRow('ok', 'Veritabanı', `${s.dbMs} ms · ${fmtBytes(Number(s.db.size))}`),
    statusRow(sec.googleLogin ? 'ok' : 'warn', 'Google ile giriş', sec.googleLogin ? 'Açık' : 'GOOGLE_CLIENT_IDS boş'),
    statusRow(sec.appleLogin ? 'ok' : 'warn', 'Apple ile giriş', sec.appleLogin ? 'Sunucu hazır (ücretli Apple hesabı gerekir)' : 'Kapalı'),
    statusRow(sec.revenuecat ? 'ok' : 'warn', 'Abonelik (RevenueCat)', sec.revenuecat ? 'Webhook anahtarı var' : 'Ayarlı değil'),
    statusRow(sec.expoToken ? 'ok' : 'warn', 'Push güvenliği (Expo token)', sec.expoToken ? 'Açık' : 'İsteğe bağlı, kapalı'),
    statusRow(s.db.locked_codes ? 'warn' : 'ok', 'Kod denemeleri', s.db.locked_codes ? `${s.db.locked_codes} kod çok yanlış denemeyle kilitlendi` : 'Şüpheli deneme yok'),
  );
  $('#sys-logins').replaceChildren(
    ...(s.logins.length ? s.logins.map((l) => statusRow(l.action === 'login' ? 'ok' : 'bad', l.detail, fmtDateTime(l.created_at))) : [h('p', { class: 'row-item muted' }, 'Kayıt yok.')]),
  );
  $('#sys-updated').textContent = `Güncellendi: ${new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
}
$('#sys-refresh').addEventListener('click', () => loadSystem(true).then(() => toast('Güncellendi.')).catch((e) => toast(e.message)));
$('#sys-revoke').addEventListener('click', async () => {
  if (!confirm('Bu oturum dahil tüm admin oturumları kapanacak. Devam edilsin mi?')) return;
  await call('/sessions/revoke-all', { method: 'POST' }).catch(() => {});
  showLogin();
});

// ---- Kayıtlar ----
const ACTION_LABEL = {
  register: ['Kayıt', 'ok'], 'user-login': ['Giriş', ''], 'user-login-fail': ['Hatalı giriş', 'warn'], verify: ['Doğrulama', 'info'],
  reset: ['Şifre sıfırlama', 'info'], password: ['Şifre', 'info'], link: ['Hesap bağlama', 'info'], consent: ['İzin', 'info'],
  'account-delete': ['Hesap silindi', 'bad'], limit: ['Sınır', 'buy'], purchase: ['Ödeme', 'buy'], receipt: ['Fiş', ''],
  'code-fail': ['Yanlış kod', 'warn'], security: ['Güvenlik', 'bad'], error: ['Hata', 'bad'], 'mail-fail': ['E-posta hatası', 'bad'],
  system: ['Sistem', ''], plus: ['Plus (panel)', 'buy'], disable: ['Askı', 'warn'], delete: ['Silme (panel)', 'bad'], notify: ['Bildirim', ''],
  announce: ['Duyuru', ''], logout: ['Oturum', ''], export: ['Dışa aktarma', ''], mail: ['E-posta (panel)', 'info'],
  login: ['Panel girişi', 'ok'], 'login-fail': ['Panel hatalı giriş', 'bad'],
};
let logCursor = null;
function logRow(l) {
  const [label, tone] = ACTION_LABEL[l.action] ?? [l.action, ''];
  const canOpen = l.user_id && l.email !== null && l.action !== 'account-delete' && l.action !== 'delete';
  return h(
    canOpen ? 'button' : 'div',
    { type: 'button', class: 'row-item', title: fmtDateTime(l.created_at), onclick: canOpen ? () => openUser(l.user_id) : null },
    h('span', { class: `pill ${tone}` }, label),
    h('div', { class: 'row-main' }, h('b', {}, l.detail || l.action), h('span', {}, l.email || l.name || (l.user_id ? 'Silinmiş üye' : 'Sistem'))),
    h('div', { class: 'row-meta' }, ago(l.created_at)),
  );
}
async function loadLog(more = false) {
  const f = new FormData($('#log-search'));
  const params = new URLSearchParams({ q: f.get('q') || '', type: f.get('type') || '' });
  if (more && logCursor) params.set('before', String(logCursor));
  const { log, counts, more: hasMore } = await call(`/log?${params}`);
  logCursor = log.length ? log[log.length - 1].id : logCursor;
  const rows = log.map(logRow);
  if (more) $('#log-list').append(...rows);
  else $('#log-list').replaceChildren(...(rows.length ? rows : [h('p', { class: 'row-item muted' }, 'Bu filtrede kayıt yok.')]));
  $('#log-more').hidden = !hasMore;
  $('#log-kpis').replaceChildren(
    h('div', { class: 'kpi' }, h('b', {}, nf.format(counts.day)), h('span', {}, 'Son 24 saatte olay')),
    h('div', { class: 'kpi' }, h('b', {}, nf.format(counts.security)), h('span', {}, 'Son 24 saatte güvenlik uyarısı')),
    h('div', { class: 'kpi' }, h('b', {}, nf.format(counts.errors)), h('span', {}, 'Son 24 saatte hata')),
  );
}
let logTimer;
$('#log-search').addEventListener('input', () => {
  clearTimeout(logTimer);
  logTimer = setTimeout(() => loadLog().catch((e) => toast(e.message)), 300);
});
$('#log-search').addEventListener('submit', (e) => e.preventDefault());
$('#log-refresh').addEventListener('click', () => loadLog().then(() => toast('Güncellendi.')).catch((e) => toast(e.message)));
$('#log-more').addEventListener('click', () => loadLog(true).catch((e) => toast(e.message)));

syncNotifyForm();
// Açılışta oturum var mı?
call('/stats').then(showApp, showLogin);
