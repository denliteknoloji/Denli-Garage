// Admin panel arayüzü. Kullanıcı verisi her zaman textContent ile yazılır (XSS'e karşı).
const $ = (s) => document.querySelector(s);
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const ch of children.flat()) if (ch != null) el.append(ch instanceof Node ? ch : String(ch));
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
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

// ---- Giriş ----
function showLogin() {
  $('#app').hidden = true;
  $('#login').hidden = false;
}
function showApp() {
  $('#login').hidden = true;
  $('#app').hidden = false;
  show('overview');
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

$('#logout').addEventListener('click', async () => {
  await call('/logout', { method: 'POST' }).catch(() => {});
  showLogin();
});

// ---- Sekmeler ----
function show(view) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach((s) => (s.hidden = s.id !== `view-${view}`));
  if (view === 'overview') loadStats();
  if (view === 'users') loadUsers();
  if (view === 'notify') loadNotifications();
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

// ---- Genel ----
async function loadStats() {
  const s = await call('/stats');
  const tiles = [
    ['Toplam üye', s.users],
    ['Plus üye', s.plus],
    ['Son 7 günde katılan', s.new7],
    ['Son 7 günde aktif', s.active7],
    ['Bildirim alabilen', s.reachable],
    ['Kayıtlı araç', s.vehicles],
    ['Girilen masraf', s.expenses],
  ];
  $('#stats').replaceChildren(...tiles.map(([label, n]) => h('div', { class: 'stat' }, h('b', {}, n.toLocaleString('tr-TR')), h('span', {}, label))));
}

// ---- Üyeler ----
let page = 1;
let current = null;

async function loadUsers() {
  const f = new FormData($('#user-search'));
  const params = new URLSearchParams({ q: f.get('q') || '', filter: f.get('filter') || 'all', page: String(page) });
  const data = await call(`/users?${params}`);
  $('#user-total').textContent = `(${data.total})`;
  $('#page').textContent = `Sayfa ${data.page} / ${Math.max(1, Math.ceil(data.total / 50))}`;
  $('#prev').disabled = page <= 1;
  $('#next').disabled = page * 50 >= data.total;
  const rows = data.users.map((u) => {
    const providers = [u.providers.password && 'E-posta', u.providers.google && 'Google', u.providers.apple && 'Apple'].filter(Boolean).join(', ');
    return h(
      'tr',
      { class: u.disabled ? 'off' : '', tabindex: '0', onclick: () => openUser(u), onkeydown: (e) => e.key === 'Enter' && openUser(u) },
      h('td', { class: 'cell-who' }, h('div', { class: 'who' }, u.name || u.email || 'İsimsiz'), h('div', { class: 'muted small' }, u.email || u.id)),
      h('td', { 'data-label': 'Giriş' }, providers),
      h('td', { 'data-label': 'Plan' }, u.plus ? h('span', { class: 'pill plus' }, `Plus · ${fmtDate(u.plusUntil)}`) : h('span', { class: 'pill' }, 'Ücretsiz')),
      h('td', { 'data-label': 'Araç' }, u.vehicles),
      h('td', { 'data-label': 'Cihaz' }, u.devices),
      h('td', { 'data-label': 'Son görülme' }, fmtDate(u.lastSeenAt)),
      h('td', { 'data-label': 'Kayıt' }, fmtDate(u.createdAt)),
    );
  });
  $('#user-rows').replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: '7', class: 'muted' }, 'Üye bulunamadı.'))]));
}

$('#user-search').addEventListener('submit', (e) => {
  e.preventDefault();
  page = 1;
  loadUsers();
});
$('#prev').addEventListener('click', () => (page--, loadUsers()));
$('#next').addEventListener('click', () => (page++, loadUsers()));

function openUser(u) {
  current = u;
  $('#ud-title').textContent = u.name || u.email || 'İsimsiz üye';
  const info = [
    ['ID', u.id],
    ['E-posta', u.email || '—'],
    ['Plan', u.plus ? `Plus (${u.plusSource === 'admin' ? 'panelden verildi' : 'mağaza'}) · ${fmtDate(u.plusUntil)} tarihine kadar` : 'Ücretsiz'],
    ['Araç', u.vehicles],
    ['Bildirim alan cihaz', u.devices],
    ['Kayıt', fmtDateTime(u.createdAt)],
    ['Son görülme', fmtDateTime(u.lastSeenAt)],
    ['Durum', u.disabled ? 'Askıda' : 'Aktif'],
  ];
  $('#ud-info').replaceChildren(...info.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  $('#ud-disable').textContent = u.disabled ? 'Askıyı kaldır' : 'Askıya al';
  $('#ud-error').textContent = '';
  $('#user-dialog').showModal();
}

async function userAction(fn, okMsg) {
  $('#ud-error').textContent = '';
  try {
    await fn();
    toast(okMsg);
    $('#user-dialog').close();
    loadUsers();
  } catch (err) {
    $('#ud-error').textContent = err.message;
  }
}

document.querySelectorAll('[data-plus]').forEach((b) =>
  b.addEventListener('click', () => {
    const days = Number(b.dataset.plus);
    userAction(() => call(`/users/${current.id}/plus`, { method: 'POST', body: { days } }), days ? 'Plus süresi eklendi.' : "Plus kaldırıldı.");
  }),
);
$('#ud-disable').addEventListener('click', () =>
  userAction(() => call(`/users/${current.id}/disable`, { method: 'POST', body: { disabled: !current.disabled } }), current.disabled ? 'Askı kaldırıldı.' : 'Hesap askıya alındı.'),
);
$('#ud-delete').addEventListener('click', () => {
  const label = current.email || current.id;
  if (prompt(`Bu hesap ve tüm verisi kalıcı olarak silinecek. Onaylamak için yaz:\n${label}`) !== label) return;
  userAction(() => call(`/users/${current.id}/delete`, { method: 'POST' }), 'Hesap silindi.');
});
$('#ud-copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(current.id).catch(() => {});
  toast('ID kopyalandı.');
});
$('#ud-notify').addEventListener('click', () => {
  $('#user-dialog').close();
  show('notify');
  const f = $('#notify-form');
  f.elements.target.value = 'user';
  f.elements.userId.value = current.id;
  $('#notify-user').hidden = false;
  f.elements.title.focus();
});

// ---- Bildirim ----
const targetLabel = (t) => ({ all: 'Tüm üyeler', plus: 'Plus üyeler', free: 'Ücretsiz üyeler' })[t] ?? `Tek üye`;

$('#notify-form').elements.target.addEventListener('change', (e) => ($('#notify-user').hidden = e.target.value !== 'user'));

$('#notify-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const body = Object.fromEntries(f.entries());
  $('#notify-error').textContent = '';
  if (body.target !== 'user' && !confirm(`${targetLabel(body.target)} için bildirim gönderilsin mi?`)) return;
  try {
    const r = await call('/notify', { method: 'POST', body });
    toast(r.devices ? `${r.sent} cihaza ulaştı${r.failed ? `, ${r.failed} hata` : ''}.` : 'Bildirim alabilen cihaz yok.');
    e.target.elements.title.value = '';
    e.target.elements.body.value = '';
    loadNotifications();
  } catch (err) {
    $('#notify-error').textContent = err.message;
  }
});

async function loadNotifications() {
  const { notifications } = await call('/notifications');
  const rows = notifications.map((n) =>
    h(
      'tr',
      {},
      h('td', { class: 'cell-who' }, h('div', { class: 'who' }, n.title), h('div', { class: 'muted small' }, n.body)),
      h('td', { 'data-label': 'Tarih' }, fmtDateTime(n.created_at)),
      h('td', { 'data-label': 'Kime' }, targetLabel(n.target)),
      h('td', { 'data-label': 'Ulaştı' }, n.sent),
      h('td', { 'data-label': 'Hata' }, n.failed),
    ),
  );
  $('#notify-rows').replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: '5', class: 'muted' }, 'Henüz bildirim gönderilmedi.'))]));
}

// Açılışta oturum var mı?
call('/stats').then(showApp, showLogin);
