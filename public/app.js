/* Turbo Games frontend (Supabase direct).
   Everyone can browse and play. A free account lets people like/save games and send a game request.
   Permissions are enforced by the database rules in supabase/setup.sql + setup_v2.sql, not by this file. */
const CONFIG = {
  SUPABASE_URL: 'https://aecpasdlvmalshekkkir.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_dhzXbX4BcD_ng5dVWhrM5A_B2GImf8h', // public (publishable) key: safe in the browser
};
const CONTACT_EMAIL = (window.SITE_CONFIG && window.SITE_CONFIG.CONTACT_EMAIL) || 'hello@example.com'; // set it in config.js
const BUCKET = 'games';
const PAGE = 12;
const CATS = ['Racing', 'Arcade', 'Action', 'Puzzle', 'Other'];
const FILE_OK = /^[A-Za-z0-9!_.*'()\-\/]+$/;
const MB = 1024 * 1024;
const $ = (id) => document.getElementById(id);

let sb = null, user = null, isAdmin = false, lastUid = undefined, afterLogin = null;
let games = [], liked = new Set(), saved = new Set(), settings = {};
let flt = { q: '', cat: 'all', sort: 'views', saved: false }, shown = PAGE;
let adminGames = [], owners = {}, editId = null, previewing = false, authMode = 'login', currentGame = null;

/* ---------- small helpers ---------- */
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const fmt = (n) => { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n); };
const money = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateStr = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const ok = async (p) => { const { data, error } = await p; if (error) throw error; return data; };
function msg(id, text, kind = '') { const el = $(id); el.textContent = text; el.className = 'msg ' + kind; }
let toastT;
function toast(t, kind = '') { const el = $('toast'); el.textContent = t; el.className = 'toast ' + kind; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3400); }
function mime(p) {
  const e = p.split('.').pop().toLowerCase();
  return ({ html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json', mp3: 'audio/mpeg',
    ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm' })[e] || 'application/octet-stream';
}
function friendly(e) {
  const m = (e && e.message) || String(e);
  if (/invalid login/i.test(m)) return 'Wrong email or password.';
  if (/not confirmed/i.test(m)) return 'Please confirm your email first (check Inbox and Spam).';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Too many tries. Please wait a minute and try again.';
  if (/password should be at least/i.test(m)) return 'Password must be at least 8 characters.';
  if (/already registered/i.test(m)) return 'This email already has an account. Please login.';
  return m;
}
function syncScroll() { const open = document.querySelector('.modal:not([hidden])') || !$('player').hidden; document.body.style.overflow = open ? 'hidden' : ''; }
function openModal(id) { $(id).hidden = false; syncScroll(); }
function closeModal(id) { $(id).hidden = true; syncScroll(); }
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal').forEach((m) => (m.onclick = (e) => { if (e.target === m) closeModal(m.id); }));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.modal').forEach((m) => { m.hidden = true; }), syncScroll(); });
document.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => { $(b.dataset.clear).value = ''; }));

/* ---------- games: load + render ---------- */
const gameSrc = (g) => (g.kind === 'zip' ? `/g/${g.id}/${g.entry || 'index.html'}` : g.url);
const EMOJI = { Racing: '🏎️', Arcade: '🕹️', Action: '⚔️', Puzzle: '🧩' };
function hue(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

async function loadGames() {
  if (sb) {
    try { games = await ok(sb.from('games').select('*').eq('published', true).order('created_at', { ascending: false })); }
    catch (e) { console.warn('Could not load games', e); games = []; }
  }
  renderAll();
}

function cardHTML(g) {
  const h = hue(g.id), isL = liked.has(g.id), isS = saved.has(g.id);
  const thumb = g.image ? `<img src="${esc(g.image)}" alt="${esc(g.title)}" loading="lazy">`
    : `<div class="ph" style="background:linear-gradient(135deg,hsl(${h},65%,30%),hsl(${(h + 50) % 360},70%,14%))">${EMOJI[g.category] || '🎮'}</div>`;
  return `<article class="card" data-id="${esc(g.id)}"><div class="thumb">${thumb}<span class="badge">${esc((g.category || 'Other').toUpperCase())}</span>
    <div class="fab"><button data-like="${esc(g.id)}" class="${isL ? 'on' : ''}" aria-label="Like"><svg class="ico"><use href="#i-heart"/></svg></button>
    <button data-save="${esc(g.id)}" class="sv ${isS ? 'on' : ''}" aria-label="Save"><svg class="ico"><use href="#i-bookmark"/></svg></button></div></div>
    <div class="info"><h3>${esc(g.title)}</h3><p>${esc(g.description || 'Play this browser game on Turbo Games.')}</p>
    <div class="meta"><span><svg class="ico"><use href="#i-eye"/></svg>${fmt(g.views)}</span><span><svg class="ico"><use href="#i-heart"/></svg>${fmt(g.likes)}</span>
    <button class="btn primary play" tabindex="-1">Play</button></div></div></article>`;
}

function filtered() {
  const q = flt.q.trim().toLowerCase();
  let list = games.filter((g) => (flt.cat === 'all' || g.category === flt.cat) && (!flt.saved || saved.has(g.id))
    && (!q || `${g.title} ${g.description} ${g.category}`.toLowerCase().includes(q)));
  const by = { views: (a, b) => b.views - a.views || b.likes - a.likes, likes: (a, b) => b.likes - a.likes || b.views - a.views, new: (a, b) => new Date(b.created_at) - new Date(a.created_at) };
  return list.sort(by[flt.sort]);
}

function renderChips() {
  const cats = [...new Set([...CATS.filter((c) => games.some((g) => g.category === c)), ...games.map((g) => g.category).filter((c) => c && !CATS.includes(c))])];
  const chips = [['all', 'All']].concat(cats.map((c) => [c, c]));
  if (user) chips.push(['__saved', '🔖 Saved']);
  $('chips').innerHTML = chips.map(([v, l]) => `<button class="chip ${(v === '__saved' ? flt.saved : !flt.saved && flt.cat === v) ? 'on' : ''}" data-chip="${esc(v)}">${esc(l)}</button>`).join('');
}
function renderGrid() {
  const list = filtered();
  $('gameGrid').innerHTML = list.slice(0, shown).map(cardHTML).join('');
  $('empty').hidden = list.length > 0;
  $('empty').textContent = flt.saved ? 'You have not saved any games yet. Tap the bookmark on a game.' : 'No games found.';
  $('showMore').hidden = list.length <= shown;
  $('shownInfo').textContent = list.length ? `Showing ${Math.min(shown, list.length)} of ${list.length} games` : '';
}
function renderTrending() {
  const top = [...games].sort((a, b) => b.views - a.views).slice(0, 8);
  $('trendingBlock').hidden = games.length < 4;
  $('trendingRow').innerHTML = top.map(cardHTML).join('');
}
function renderAll() {
  $('gameCount').textContent = games.length;
  $('playCount').textContent = fmt(games.reduce((s, g) => s + (g.views || 0), 0));
  renderChips(); renderGrid(); renderTrending();
}

$('chips').onclick = (e) => {
  const b = e.target.closest('[data-chip]'); if (!b) return;
  if (b.dataset.chip === '__saved') { flt.saved = true; flt.cat = 'all'; } else { flt.saved = false; flt.cat = b.dataset.chip; }
  shown = PAGE; renderChips(); renderGrid();
};
let st; $('search').oninput = (e) => { clearTimeout(st); st = setTimeout(() => { flt.q = e.target.value; shown = PAGE; renderGrid(); }, 150); };
$('sort').onchange = (e) => { flt.sort = e.target.value; shown = PAGE; renderGrid(); };
$('showMore').onclick = () => { shown += PAGE; renderGrid(); };
$('searchJump').onclick = () => { $('games').scrollIntoView({ behavior: 'smooth' }); setTimeout(() => $('search').focus(), 350); };
$('menuBtn').onclick = () => $('mainNav').classList.toggle('open');
$('mainNav').onclick = () => $('mainNav').classList.remove('open');
$('year').textContent = new Date().getFullYear();
$('contactLink').href = 'mailto:' + CONTACT_EMAIL;

/* card clicks (play / like / save) */
document.addEventListener('click', (e) => {
  const l = e.target.closest('[data-like]'), s = e.target.closest('[data-save]');
  if (l) { e.stopPropagation(); return toggle('like', l.dataset.like); }
  if (s) { e.stopPropagation(); return toggle('save', s.dataset.save); }
  const c = e.target.closest('.card[data-id]');
  if (c) playGame(games.find((g) => g.id === c.dataset.id));
});

/* ---------- like / save ---------- */
function needLogin(note, then) { if (user) return false; openAuth('login', note, then); return true; }
async function toggle(kind, id) {
  if (needLogin(kind === 'like' ? 'Login to like games.' : 'Login to save games.', () => toggle(kind, id))) return;
  const set = kind === 'like' ? liked : saved, table = kind === 'like' ? 'game_likes' : 'game_saves', g = games.find((x) => x.id === id);
  const had = set.has(id);
  const apply = (on) => { on ? set.add(id) : set.delete(id); if (kind === 'like' && g) g.likes = Math.max(0, (g.likes || 0) + (on ? 1 : -1)); refreshViews(); };
  apply(!had);
  try {
    if (had) await ok(sb.from(table).delete().eq('game_id', id).eq('user_id', user.id));
    else await ok(sb.from(table).insert({ game_id: id }));
  } catch (e) { apply(had); toast(friendly(e), 'err'); }
}
function refreshViews() { renderGrid(); renderTrending(); if (flt.saved) renderChips(); paintPlayerActions(); if (!$('accountModal').hidden) renderAcc(); }

/* ---------- player ---------- */
function paintPlayerActions() {
  if (!currentGame) return;
  $('pLike').classList.toggle('on', liked.has(currentGame.id));
  $('pSave').classList.toggle('on', saved.has(currentGame.id)); $('pSave').classList.add('sv');
  $('pLikeN').textContent = fmt(currentGame.likes);
  $('playingMeta').textContent = `${currentGame.category || 'Other'} · ${fmt(currentGame.views)} plays`;
}
function countView(g) {
  if (!sb || !g || g.__preview) return;
  const k = 'tg_v_' + g.id; if (sessionStorage.getItem(k)) return;
  try { sessionStorage.setItem(k, '1'); } catch {}
  sb.rpc('record_view', { p_game: g.id }).then(() => {}, () => {});
  g.views = (g.views || 0) + 1;
}
const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
const isPhone = () => mq('(max-width:820px)');
const slotKey = {};
function paintSlot(id, boxId, code, on) {            // re-draws a slot only when its code or screen type changed
  const key = on && code ? (isPhone() ? 'm|' : 'd|') + code : '';
  if (key === slotKey[id]) return Promise.resolve();
  slotKey[id] = key;
  return applyAd($(id), $(boxId), code, !!key);
}
const adCode = (k) => (isPhone() ? settings[k + 'M'] : settings[k]) || '';
function paintHomeAd() { paintSlot('topAd', 'topAdContent', adCode('topAd'), settings.topAdOn === '1'); }
function paintPlayerAds() {
  const top = paintSlot('playerTopAd', 'playerTopAdContent', adCode('playerTopAd'), settings.playerTopAdOn === '1');
  const wide = mq('(min-width:1100px)');             // side ad: large screens only
  const side = paintSlot('playerSideAd', 'playerSideAdContent', wide ? settings.playerSideAd : '', settings.playerSideAdOn === '1');
  return Promise.all([top, side]);
}
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { paintHomeAd(); if (!$('player').hidden) paintPlayerAds(); }, 300); });
let playToken = 0;
function playGame(g, fromAdmin = false) {
  if (!g) return;
  const token = ++playToken;
  currentGame = fromAdmin ? { ...g, __preview: true } : g;
  $('playingTitle').textContent = g.title;
  $('gameFrame').src = 'about:blank';
  $('player').hidden = false; syncScroll();
  previewing = fromAdmin;
  if (fromAdmin) closeModal('adminModal'); else countView(g);
  paintPlayerActions();
  // wait (max ~1.2 s) for the thin ad strip, so the game does not get resized after it starts
  paintPlayerAds().then(() => { if (token === playToken && currentGame) $('gameFrame').src = gameSrc(g); });
}
function closePlayer() {
  playToken++; $('gameFrame').src = 'about:blank'; $('player').hidden = true; currentGame = null; syncScroll();
  if (previewing) { previewing = false; openModal('adminModal'); }
  renderAll();
}
$('back').onclick = closePlayer;
$('fullscreen').onclick = () => { const f = $('gameFrame'); (f.requestFullscreen || f.webkitRequestFullscreen || (() => {})).call(f); };
$('pLike').onclick = () => currentGame && toggle('like', currentGame.id);
$('pSave').onclick = () => currentGame && toggle('save', currentGame.id);

/* ---------- ads ---------- */
function applyAd(section, box, html, on) {
  section.hidden = !(on && html);
  if (section.hidden) return Promise.resolve();
  box.innerHTML = '';
  if (/adsbygoogle/i.test(html)) {                       // Google AdSense: runs directly in the page
    try { const r = document.createRange(); r.selectNode(box); box.append(r.createContextualFragment(html)); } catch { section.hidden = true; }
    return Promise.resolve();
  }
  // Any other network (e.g. Adsterra): run its code inside an isolated sandboxed frame.
  // (many of these scripts use document.write, which would wipe our page, and we do not want
  // third-party code to read the site's login session.)
  const w = /['"]?width['"]?\s*:\s*(\d+)/i.exec(html), h = /['"]?height['"]?\s*:\s*(\d+)/i.exec(html);
  const f = document.createElement('iframe');
  f.width = w ? w[1] : 300; f.height = h ? h[1] : 250; f.title = 'Advertisement';
  f.setAttribute('scrolling', 'no'); f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
  f.srcdoc = '<!doctype html><html><body style="margin:0;overflow:hidden">' + html + '</body></html>';
  section.hidden = true;                                  // no empty gap: show the slot only after the ad has loaded
  return new Promise((done) => {
    f.addEventListener('load', () => { section.hidden = false; done(); });
    setTimeout(done, 1200);
    box.append(f);
  });
}
async function loadSettings() {
  if (!sb) return;
  try {
    const rows = await ok(sb.from('settings').select('*'));
    settings = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
    paintHomeAd();
  } catch (e) { console.warn('Settings unavailable', e); }
}

/* ---------- auth ---------- */
function openAuth(mode = 'login', note = '', then = null) { afterLogin = then; setAuthMode(mode, note); openModal('authModal'); }
function setAuthMode(mode, note = '') {
  authMode = mode;
  const T = { login: ['WELCOME BACK', 'Login', 'Login'], signup: ['JOIN FREE', 'Create account', 'Create free account'], forgot: ['NO WORRIES', 'Reset password', 'Send reset link'], reset: ['ALMOST DONE', 'Set new password', 'Save new password'] }[mode];
  $('authEyebrow').textContent = T[0]; $('authTitle').textContent = T[1]; $('authGo').textContent = T[2];
  $('authNote').textContent = note;
  $('authTabs').hidden = mode === 'forgot' || mode === 'reset';
  $('authTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.auth === mode));
  $('emailRow').hidden = mode === 'reset'; $('passRow').hidden = mode === 'forgot';
  $('passLabel').textContent = mode === 'reset' ? 'New password' : 'Password';
  $('authPass').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('forgotLink').hidden = mode !== 'login'; $('backToLogin').hidden = !(mode === 'forgot');
  msg('authMsg', '');
}
$('authTabs').onclick = (e) => { const b = e.target.closest('[data-auth]'); if (b) setAuthMode(b.dataset.auth); };
$('forgotLink').onclick = () => setAuthMode('forgot', 'Enter your email. We will send you a link to set a new password.');
$('backToLogin').onclick = () => setAuthMode('login');
$('authForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!sb) return msg('authMsg', 'Site is not configured.', 'err');
  const email = $('authEmail').value.trim().toLowerCase(), pass = $('authPass').value, btn = $('authGo');
  btn.disabled = true; msg('authMsg', 'Please wait…');
  try {
    if (authMode !== 'reset' && !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter a valid email address.');
    if ((authMode === 'signup' || authMode === 'reset') && pass.length < 8) throw new Error('Password must be at least 8 characters.');
    if (authMode === 'login') {
      await ok(sb.auth.signInWithPassword({ email, password: pass }));
      closeModal('authModal'); toast('Welcome back!', 'ok');
    } else if (authMode === 'signup') {
      const d = await ok(sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: location.origin + '/' } }));
      if (d.session) { closeModal('authModal'); toast('Account created!', 'ok'); }
      else msg('authMsg', 'Almost there! We sent a confirmation link to your email. Open it (check Inbox and Spam), then come back and login.', 'ok');
    } else if (authMode === 'forgot') {
      await ok(sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/' }));
      msg('authMsg', 'If this email has an account, a reset link is on its way. Check Inbox and Spam.', 'ok');
    } else {
      await ok(sb.auth.updateUser({ password: pass }));
      closeModal('authModal'); toast('Password updated. You are logged in.', 'ok'); $('authPass').value = '';
    }
  } catch (err) { msg('authMsg', friendly(err), 'err'); }
  btn.disabled = false;
};
$('loginOpen').onclick = () => openAuth('login');

function paintHeader() {
  $('authArea').innerHTML = user
    ? `<button id="accountBtn" class="avatar" aria-label="My account">${esc((user.email || '?')[0].toUpperCase())}</button>`
    : '<button id="loginOpen" class="btn primary sm">Login</button>';
  const lo = $('loginOpen'); if (lo) lo.onclick = () => openAuth('login');
  const ab = $('accountBtn'); if (ab) ab.onclick = () => openAccount('saved');
}
async function afterAuthChange() {
  paintHeader();
  isAdmin = false; liked = new Set(); saved = new Set();
  if (user) {
    try { isAdmin = (await sb.rpc('is_admin')).data === true; } catch {}
    try {
      liked = new Set((await ok(sb.from('game_likes').select('game_id'))).map((r) => r.game_id));
      saved = new Set((await ok(sb.from('game_saves').select('game_id'))).map((r) => r.game_id));
    } catch (e) { console.warn('likes/saves unavailable', e); }
  } else flt.saved = false;
  renderAll(); paintPlayerActions();
  if (!$('accountModal').hidden) user ? renderAcc() : closeModal('accountModal');
  if (user && afterLogin) { const f = afterLogin; afterLogin = null; f(); }
  handleHash();
}
$('logout').onclick = async () => { await sb.auth.signOut(); closeModal('accountModal'); closeModal('adminModal'); toast('Signed out.'); };

function handleHash() {
  if (location.hash !== '#admin') return;
  history.replaceState(null, '', location.pathname + location.search);
  if (!user) return openAuth('login', 'Admin login. Use the admin email and password.', () => { if (isAdmin) openAdmin(); else toast('This account is not the admin account.', 'err'); });
  if (isAdmin) openAdmin(); else toast('This account is not the admin account.', 'err');
}
window.addEventListener('hashchange', handleHash);

/* ---------- account ---------- */
let accTab = 'saved';
function openAccount(tab = 'saved') { accTab = tab; openModal('accountModal'); renderAcc(); }
$('accTabs').onclick = (e) => { const b = e.target.closest('[data-acc]'); if (b) { accTab = b.dataset.acc; renderAcc(); } };
$('openAdmin').onclick = () => { closeModal('accountModal'); openAdmin(); };
async function renderAcc() {
  if (!user) return;
  $('accAvatar').textContent = (user.email || '?')[0].toUpperCase(); $('accEmail').textContent = user.email;
  $('accRole').textContent = isAdmin ? 'Admin' : 'Player'; $('openAdmin').hidden = !isAdmin;
  $('accTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.acc === accTab));
  ['saved', 'subs', 'mine', 'money'].forEach((t) => { $('acc' + t[0].toUpperCase() + t.slice(1)).hidden = t !== accTab; });
  try { await ({ saved: accSaved, subs: accSubs, mine: accMine, money: accMoney })[accTab](); }
  catch (e) { $('acc' + accTab[0].toUpperCase() + accTab.slice(1)).innerHTML = `<p class="msg err">${esc(friendly(e))}</p>`; }
}
function accSaved() {
  const list = games.filter((g) => saved.has(g.id));
  $('accSaved').innerHTML = list.length ? list.map((g) => `<div class="list-row"><div class="t"><b>${esc(g.title)}</b><small>${esc(g.category)} · ${fmt(g.views)} plays</small></div>
    <div class="row-actions"><button class="btn primary sm" data-acc-play="${esc(g.id)}">Play</button><button class="btn ghost sm" data-save="${esc(g.id)}">Remove</button></div></div>`).join('')
    : '<p class="muted">No saved games yet. Tap the bookmark on any game to keep it here.</p>';
}
async function accSubs() {
  const rows = await ok(sb.from('submissions').select('*').order('created_at', { ascending: false }));
  $('accSubs').innerHTML = (rows.length ? rows.map((r) => `<div class="list-row"><div class="t"><b>${esc(r.game_name)}</b><small>${esc(r.category)} · sent ${dateStr(r.created_at)}${r.zip_path ? ' · 📦 ZIP uploaded' : ''}${r.admin_note ? ' · Note: ' + esc(r.admin_note) : ''}</small></div>
    <div class="row-actions"><span class="st ${r.status}">${r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Rejected' : 'Pending'}</span>${r.status === 'pending' ? `<button class="danger" data-sub-del="${r.id}" data-zip="${esc(r.zip_path || '')}">Cancel</button>` : ''}</div></div>`).join('')
    : '<p class="muted">You have not sent any game requests yet.</p>') + '<button class="btn primary full submit-open">Submit a game</button>';
}
async function accMine() {
  const own = await ok(sb.from('game_owners').select('game_id'));
  const ids = own.map((o) => o.game_id);
  if (!ids.length) { $('accMine').innerHTML = '<p class="muted">When your game goes live, it shows up here with its plays graph. Send a game request from the “My requests” tab.</p>'; return; }
  const gs = await ok(sb.from('games').select('id,title,category,views,likes,published').in('id', ids));
  const since = new Date(Date.now() - 13 * 864e5).toISOString().slice(0, 10);
  const daily = await ok(sb.from('game_daily_views').select('game_id,day,views').in('game_id', ids).gte('day', since));
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * 864e5).toISOString().slice(0, 10));
  $('accMine').innerHTML = gs.map((g) => {
    const m = Object.fromEntries(daily.filter((d) => d.game_id === g.id).map((d) => [d.day, d.views]));
    const pts = days.map((d) => ({ day: d, views: m[d] || 0 }));
    return `<div class="card-lite" style="margin-bottom:14px"><div class="list-row" style="border:0;padding-top:0"><div class="t"><b style="font-size:18px">${esc(g.title)}</b><small>${esc(g.category)}</small></div>
      <span class="st ${g.published ? 'live' : 'draft'}">${g.published ? '✓ Successful · Live' : 'In review'}</span></div>
      <div class="stats3"><div class="stat"><b>${fmt(g.views)}</b><small>TOTAL PLAYS</small></div><div class="stat"><b>${fmt(pts.reduce((s, p) => s + p.views, 0))}</b><small>LAST 14 DAYS</small></div><div class="stat"><b>${fmt(g.likes)}</b><small>LIKES</small></div></div>
      ${chartSVG(pts)}</div>`;
  }).join('');
}
function chartSVG(pts) {
  const W = 560, H = 150, pad = 24, max = Math.max(1, ...pts.map((p) => p.views)), bw = (W - 2 * pad) / pts.length;
  const bars = pts.map((p, i) => { const h = (H - 2 * pad) * p.views / max; return `<rect x="${(pad + i * bw + 3).toFixed(1)}" y="${(H - pad - h).toFixed(1)}" width="${(bw - 6).toFixed(1)}" height="${p.views ? Math.max(h, 2).toFixed(1) : 0}" rx="3" fill="url(#bg)"><title>${p.day}: ${p.views}</title></rect>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plays per day"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb347"/><stop offset="1" stop-color="#ff6b35"/></linearGradient></defs>
    <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#223048"/>${bars}
    <text x="${pad}" y="${H - 6}">${pts[0].day.slice(5)}</text><text x="${W - pad}" y="${H - 6}" text-anchor="end">${pts[pts.length - 1].day.slice(5)}</text><text x="${pad}" y="12">max ${max}/day</text></svg>`;
}
async function accMoney() {
  const rows = await ok(sb.from('credits').select('*').order('created_at', { ascending: false }));
  const cr = rows.filter((r) => r.kind === 'credit').reduce((s, r) => s + Number(r.amount), 0), po = rows.filter((r) => r.kind === 'payout').reduce((s, r) => s + Number(r.amount), 0);
  const rate = Number(settings.ratePer1000) || 0;
  let est = '';
  if (rate > 0) {
    const own = await ok(sb.from('game_owners').select('game_id'));
    if (own.length) { const gs = await ok(sb.from('games').select('views').in('id', own.map((o) => o.game_id))); est = `<p class="muted small">Estimate from plays: ${money(gs.reduce((s, g) => s + g.views, 0) / 1000 * rate)} (at ${money(rate)} per 1000 plays). This is only an estimate. Real credits depend on actual ad revenue and are added by the Turbo Games team.</p>`; }
  }
  $('accMoney').innerHTML = `<div class="card-lite"><small class="muted">AVAILABLE BALANCE</small><div class="bal grad">${money(cr - po)}</div>
    <div class="stats3"><div class="stat"><b>${money(cr)}</b><small>TOTAL CREDITED</small></div><div class="stat"><b>${money(po)}</b><small>PAID OUT</small></div><div class="stat"><b>${rows.length}</b><small>ENTRIES</small></div></div>${est}</div>
    <h3>History</h3>` + (rows.length ? rows.map((r) => `<div class="list-row"><div class="t"><b>${r.kind === 'credit' ? '+' : '−'} ${money(r.amount)}</b><small>${esc(r.note || (r.kind === 'credit' ? 'Credit' : 'Payout'))} · ${dateStr(r.created_at)}</small></div><span class="st ${r.kind === 'credit' ? 'live' : 'pending'}">${r.kind}</span></div>`).join('')
    : '<p class="muted">No credits yet. Earnings from ads and players are credited here after your game goes live.</p>');
}
$('accountModal').addEventListener('click', async (e) => {
  const p = e.target.closest('[data-acc-play]'); if (p) { closeModal('accountModal'); return playGame(games.find((g) => g.id === p.dataset.accPlay)); }
  const d = e.target.closest('[data-sub-del]');
  if (d && confirm('Cancel this request?')) { try { await ok(sb.from('submissions').delete().eq('id', d.dataset.subDel)); if (d.dataset.zip) await sb.storage.from('submissions').remove([d.dataset.zip]); renderAcc(); } catch (err) { toast(friendly(err), 'err'); } }
});

/* ---------- submit a game (login required) ---------- */
function openSubmit() {
  $('submitLocked').hidden = !!user; $('submitForm').hidden = !user; msg('sMsg', '');
  openModal('submitModal');
}
document.addEventListener('click', (e) => { if (e.target.closest('.submit-open')) { e.preventDefault(); closeModal('accountModal'); closeModal('authModal'); openSubmit(); } });
$('submitLogin').onclick = () => { closeModal('submitModal'); openAuth('login', 'Login or create a free account to submit your game.', openSubmit); };
$('sGo').onclick = async () => {
  let uploaded = null;
  try {
    const name = $('sName').value.trim(), wa = $('sWa').value.trim(), desc = $('sDesc').value.trim(), link = $('sLink').value.trim(), zf = $('sZip').files[0];
    if (!name) throw new Error('Enter your game name.');
    if (wa.replace(/\D/g, '').length < 8) throw new Error('Enter a valid WhatsApp number with country code.');
    if (link && !/^https:\/\//i.test(link)) throw new Error('The download link must start with https://');
    if (!zf && !link) throw new Error('Upload your game ZIP, or paste a download link if it is bigger than 50 MB.');
    $('sGo').disabled = true;
    if (zf) {
      if (!/\.zip$/i.test(zf.name)) throw new Error('Please choose a .zip file.');
      if (zf.size > 50 * MB) throw new Error('Your ZIP is bigger than 50 MB. Upload it to Google Drive or WeTransfer and paste the link instead.');
      msg('sMsg', 'Checking your ZIP…'); await inspectZip(zf);
    }
    let zip_path = null;
    if (zf) {
      msg('sMsg', 'Uploading your game… please wait and keep this page open.');
      zip_path = `${user.id}/${Date.now()}.zip`;
      await ok(sb.storage.from('submissions').upload(zip_path, zf, { contentType: 'application/zip' }));
      uploaded = zip_path;
    }
    await ok(sb.from('submissions').insert({ game_name: name, category: $('sCat').value, whatsapp: wa, description: desc, link, zip_path }));
    uploaded = null;
    const body = [`Game name: ${name}`, `Category: ${$('sCat').value}`, `My account email: ${user.email}`, `WhatsApp: ${wa}`, `Description / controls: ${desc}`,
      `Game ZIP: ${zf ? 'uploaded on the website (see my request in the admin panel)' : 'not uploaded, download link: ' + link}`, '',
      'Hello Turbo Games team, I have sent my game. Please review it and publish it.', 'I confirm that I own this game or have permission to publish it: YES', '', '(Please attach the thumbnail image to this email)'].join('\n');
    const mail = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Game submission: ' + name)}&body=${encodeURIComponent(body)}`;
    msg('sMsg', `Game uploaded. Request saved as Pending. Your email app is opening: attach your thumbnail and send it to ${CONTACT_EMAIL}.`, 'ok');
    ['sName', 'sWa', 'sDesc', 'sLink', 'sZip'].forEach((id) => { $(id).value = ''; });
    window.location.href = mail;
  } catch (e) {
    if (uploaded) { try { await sb.storage.from('submissions').remove([uploaded]); } catch {} }
    msg('sMsg', friendly(e), 'err');
  }
  $('sGo').disabled = false;
};

/* ---------- admin ---------- */
function openAdmin() {
  openModal('adminModal');
  $('adminLocked').hidden = isAdmin; $('adminBox').hidden = !isAdmin;
  if (!isAdmin) { $('adminLocked').firstChild.textContent = user ? 'This account is not the admin account.' : 'Please log in with the admin account first.'; $('adminLogin').hidden = !!user; return; }
  adminTab('add'); loadAdminData();
}
$('adminLogin').onclick = () => { closeModal('adminModal'); openAuth('login', 'Admin login.', () => isAdmin && openAdmin()); };
function adminTab(name) {
  ['add', 'manage', 'subs', 'credits', 'ads'].forEach((x) => { $(x + 'Tab').hidden = x !== name; });
  $('adminTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'manage') closeEdit();
  if (name === 'subs') loadSubs(); if (name === 'credits') loadCredits(); if (name === 'ads') loadAdForm();
}
$('adminTabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) adminTab(b.dataset.tab); };
async function loadAdminData() {
  adminGames = await ok(sb.from('games').select('*').order('created_at', { ascending: false }));
  owners = Object.fromEntries((await ok(sb.from('game_owners').select('*'))).map((o) => [o.game_id, o.owner_email]));
  renderManage();
  $('crGame').innerHTML = '<option value="">— none —</option>' + adminGames.map((g) => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('');
}
const upMsg = (t, k = '') => msg('uploadMsg', t, k);

async function newGameBase() {
  const title = $('newTitle').value.trim();
  if (!title) throw new Error('Enter a game title.');
  const id = slugify(title); if (!id) throw new Error('Title must contain letters or numbers.');
  const ex = await ok(sb.from('games').select('id').eq('id', id).maybeSingle());
  if (ex) throw new Error('A game with this title already exists. Use another title or delete the old one.');
  const owner = $('newOwner').value.trim().toLowerCase();
  if (owner && !/^\S+@\S+\.\S+$/.test(owner)) throw new Error('Owner email is not valid.');
  return { id, title, category: $('newCategory').value, description: $('newDescription').value.trim(), owner };
}
async function uploadThumb(id, input) {
  const f = input.files[0]; if (!f) return '';
  if (!f.type.startsWith('image/')) throw new Error('Thumbnail must be an image file.');
  if (f.size > 2 * MB) throw new Error('Thumbnail must be smaller than 2 MB.');
  const ext = (f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const path = `thumbs/${id}-${Date.now()}.${ext}`;
  await ok(sb.storage.from(BUCKET).upload(path, f, { contentType: f.type }));
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
const thumbPathOf = (url) => { const m = /\/object\/public\/games\/(thumbs\/[^?]+)/.exec(url || ''); return m ? decodeURIComponent(m[1]) : null; };
async function listAll(prefix) {
  const out = []; const data = await ok(sb.storage.from(BUCKET).list(prefix, { limit: 1000 }));
  for (const o of data || []) { const p = prefix + '/' + o.name; if (o.id === null) out.push(...(await listAll(p))); else out.push(p); }
  return out;
}
async function purgeGame(g) {
  if (g.kind === 'zip') { const files = await listAll(g.id); for (let i = 0; i < files.length; i += 100) await ok(sb.storage.from(BUCKET).remove(files.slice(i, i + 100))); }
  const t = thumbPathOf(g.image); if (t) await sb.storage.from(BUCKET).remove([t]);
  await ok(sb.from('games').delete().eq('id', g.id));
}
async function pool(items, n, fn) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); done++; upMsg(`Uploading ${done}/${items.length}…`); } }));
}
function clearAddForm() { ['newTitle', 'newDescription', 'externalUrl', 'newImage', 'newOwner', 'zipFile', 'newImageFile'].forEach((id) => { $(id).value = ''; }); setPendingZip(null); }
$('clearForm').onclick = () => { clearAddForm(); upMsg(''); };

async function finishPublish(base) {
  if (base.owner) await ok(sb.from('game_owners').upsert({ game_id: base.id, owner_email: base.owner }));
  let hit = null;
  if (pendingZip) hit = { id: pendingZip.subId, zip_path: pendingZip.path };
  else if (base.owner) {
    const pend = await ok(sb.from('submissions').select('id,game_name,zip_path').eq('status', 'pending').eq('user_email', base.owner));
    hit = pend.find((p) => p.game_name.trim().toLowerCase() === base.title.toLowerCase()) || (pend.length === 1 ? pend[0] : null);
  }
  if (hit) {
    await ok(sb.from('submissions').update({ status: 'approved', game_id: base.id, zip_path: null }).eq('id', hit.id));
    if (hit.zip_path) await sb.storage.from('submissions').remove([hit.zip_path]);   // free the storage
  }
  setPendingZip(null);
}
/* ZIP from a user's request, held in memory until the admin publishes it */
let pendingZip = null;
function setPendingZip(o) {
  pendingZip = o;
  $('pendingZipNote').hidden = $('pendingZipRemove').hidden = !o;
  if (o) { $('pendingZipNote').textContent = `📦 Using the ZIP from the request: ${o.name} (${(o.blob.size / MB).toFixed(1)} MB). Click "Upload ZIP game" to publish it.`; $('zipFile').value = ''; }
}
$('pendingZipRemove').onclick = () => setPendingZip(null);
async function inspectZip(src) {
  const zip = await JSZip.loadAsync(src);
  const files = Object.values(zip.files).filter((x) => !x.dir && !x.name.startsWith('__MACOSX/') && !/(^|\/)\./.test(x.name));
  const names = files.map((x) => x.name);
  const idx = names.find((n) => n.toLowerCase() === 'index.html') || names.find((n) => /^[^/]+\/index\.html$/i.test(n));
  if (!idx) throw new Error('The ZIP must contain index.html at its top level (or one folder deep).');
  const root = idx.slice(0, idx.length - 'index.html'.length);
  const list = files.filter((x) => x.name.startsWith(root)).map((x) => ({ f: x, path: x.name.slice(root.length) }));
  const bad = list.find((i) => !FILE_OK.test(i.path) || i.path.includes('..'));
  if (bad) throw new Error(`File name not allowed: "${bad.path}". Use only letters, numbers and - _ . ( ) in file names (no spaces).`);
  const big = list.find((i) => ((i.f._data && i.f._data.uncompressedSize) || 0) > 50 * MB);
  if (big) throw new Error(`"${big.path}" is bigger than 50 MB (free-plan limit per file).`);
  return { list, entry: idx.slice(root.length) };
}
$('uploadZip').onclick = async () => {
  let created = null;
  try {
    const src = $('zipFile').files[0] || (pendingZip && pendingZip.blob);
    if (!src) throw new Error('Choose a ZIP file.');
    if (src.size > 100 * MB) throw new Error('ZIP is larger than 100 MB.');
    upMsg('Reading ZIP…');
    const { list, entry } = await inspectZip(src);
    const base = await newGameBase();
    const image = (await uploadThumb(base.id, $('newImageFile'))) || $('newImage').value.trim();
    await ok(sb.from('games').insert({ id: base.id, title: base.title, category: base.category, description: base.description, image, kind: 'zip', entry, published: false }));
    created = { id: base.id, kind: 'zip', image };
    await pool(list, 4, async (i) => {
      const blob = await i.f.async('blob');
      const { error } = await sb.storage.from(BUCKET).upload(`${base.id}/${i.path}`, blob, { contentType: mime(i.path), upsert: true });
      if (error) throw new Error(`${i.path}: ${error.message}`);
    });
    await ok(sb.from('games').update({ published: true }).eq('id', base.id));
    await finishPublish(base);
    created = null; clearAddForm(); upMsg('Game uploaded and published. You can add another game now.', 'ok');
    await loadGames(); await loadAdminData();
  } catch (e) { if (created) { try { await purgeGame(created); } catch {} } upMsg('Upload failed: ' + friendly(e), 'err'); }
};
$('addUrl').onclick = async () => {
  try {
    const url = $('externalUrl').value.trim(); if (!/^https:\/\//i.test(url)) throw new Error('Enter a valid HTTPS URL.');
    const base = await newGameBase();
    const image = (await uploadThumb(base.id, $('newImageFile'))) || $('newImage').value.trim();
    await ok(sb.from('games').insert({ id: base.id, title: base.title, category: base.category, description: base.description, image, kind: 'external', url, published: true }));
    await finishPublish(base);
    clearAddForm(); upMsg('Game URL added and published. You can add another game now.', 'ok');
    await loadGames(); await loadAdminData();
  } catch (e) { upMsg(friendly(e), 'err'); }
};

function renderManage() {
  $('manageList').innerHTML = adminGames.length ? adminGames.map((g) => `<div class="list-row"><div class="t"><b>${esc(g.title)}</b><small>${esc(g.category)} · ${esc(g.kind)} · ${fmt(g.views)} plays · ${fmt(g.likes)} likes${owners[g.id] ? '<br>Owner: ' + esc(owners[g.id]) : ''}</small></div>
    <div class="row-actions"><span class="st ${g.published ? 'live' : 'draft'}">${g.published ? 'Live' : 'Draft'}</span><button class="btn ghost sm" data-act="preview" data-id="${esc(g.id)}">Preview</button><button class="btn ghost sm" data-act="edit" data-id="${esc(g.id)}">Edit</button>
    <button class="btn ghost sm" data-act="toggle" data-id="${esc(g.id)}">${g.published ? 'Unpublish' : 'Publish'}</button><button class="danger" data-act="delete" data-id="${esc(g.id)}">Delete</button></div></div>`).join('')
    : '<p class="muted">No games yet. Use “Add game”.</p>';
}
$('manageList').onclick = async (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const g = adminGames.find((x) => x.id === b.dataset.id); if (!g) return;
  try {
    if (b.dataset.act === 'preview') playGame(g, true);
    else if (b.dataset.act === 'edit') openEdit(g);
    else if (b.dataset.act === 'toggle') { await ok(sb.from('games').update({ published: !g.published }).eq('id', g.id)); await loadGames(); await loadAdminData(); }
    else if (b.dataset.act === 'delete' && confirm(`Delete "${g.title}" and all its stored files? This cannot be undone.`)) { await purgeGame(g); await loadGames(); await loadAdminData(); }
  } catch (err) { alert(friendly(err)); }
};
function openEdit(g) {
  editId = g.id; $('editTitle').value = g.title; $('editCategory').value = CATS.includes(g.category) ? g.category : 'Other'; $('editDescription').value = g.description || '';
  $('editOwner').value = owners[g.id] || ''; $('editImageFile').value = ''; msg('editMsg', ''); $('editBox').hidden = false; $('manageList').hidden = true;
}
function closeEdit() { editId = null; $('editBox').hidden = true; $('manageList').hidden = false; }
$('cancelEdit').onclick = closeEdit;
$('saveEdit').onclick = async () => {
  try {
    const g = adminGames.find((x) => x.id === editId); if (!g) return;
    const title = $('editTitle').value.trim(); if (!title) throw new Error('Title cannot be empty.');
    const owner = $('editOwner').value.trim().toLowerCase(); if (owner && !/^\S+@\S+\.\S+$/.test(owner)) throw new Error('Owner email is not valid.');
    const patch = { title, category: $('editCategory').value, description: $('editDescription').value.trim() };
    const img = await uploadThumb(g.id, $('editImageFile')); if (img) patch.image = img;
    await ok(sb.from('games').update(patch).eq('id', g.id));
    if (owner) await ok(sb.from('game_owners').upsert({ game_id: g.id, owner_email: owner })); else await ok(sb.from('game_owners').delete().eq('game_id', g.id));
    if (img) { const old = thumbPathOf(g.image); if (old) await sb.storage.from(BUCKET).remove([old]); }
    closeEdit(); await loadGames(); await loadAdminData();
  } catch (e) { msg('editMsg', friendly(e), 'err'); }
};

async function loadSubs() {
  try {
    const rows = await ok(sb.from('submissions').select('*').order('created_at', { ascending: false }).limit(100));
    $('subsList').innerHTML = rows.length ? rows.map((r) => `<div class="list-row"><div class="t"><b>${esc(r.game_name)}</b> <span class="st ${r.status}">${r.status}</span>
      <small>${esc(r.category)} · ${dateStr(r.created_at)}<br>Email: ${esc(r.user_email)} · WhatsApp: ${esc(r.whatsapp)}${r.zip_path ? '<br>📦 Game ZIP uploaded' : ''}${r.link ? '<br>Link: <a href="' + esc(r.link) + '" target="_blank" rel="noopener noreferrer">' + esc(r.link) + '</a>' : ''}${r.description ? '<br>' + esc(r.description) : ''}</small></div>
      <div class="row-actions">${r.zip_path ? `<button class="btn ghost sm" data-sub="zipdl" data-id="${r.id}">Download ZIP</button><button class="btn ghost sm" data-sub="zipdel" data-id="${r.id}">Delete ZIP</button>` : ''}<button class="btn ghost sm" data-sub="use" data-id="${r.id}">Use in Add game</button><button class="btn ghost sm" data-sub="approved" data-id="${r.id}">Approve</button><button class="btn ghost sm" data-sub="rejected" data-id="${r.id}">Reject</button><button class="btn ghost sm" data-sub="pending" data-id="${r.id}">Pending</button></div></div>`).join('')
      : '<p class="muted">No requests yet.</p>';
    $('subsList').dataset.rows = JSON.stringify(rows.map((r) => ({ id: r.id, game_name: r.game_name, category: r.category, user_email: r.user_email, description: r.description, zip_path: r.zip_path })));
  } catch (e) { $('subsList').innerHTML = `<p class="msg err">${esc(friendly(e))}</p>`; }
}
$('subsList').onclick = async (e) => {
  const b = e.target.closest('[data-sub]'); if (!b) return;
  try {
    const row = JSON.parse($('subsList').dataset.rows).find((x) => x.id === b.dataset.id);
    if (b.dataset.sub === 'zipdl') {
      const { data, error } = await sb.storage.from('submissions').createSignedUrl(row.zip_path, 300);
      if (error) throw error; window.open(data.signedUrl, '_blank', 'noopener'); return;
    }
    if (b.dataset.sub === 'zipdel') {
      if (!confirm('Delete the uploaded ZIP of this request?')) return;
      await ok(sb.storage.from('submissions').remove([row.zip_path])); await ok(sb.from('submissions').update({ zip_path: null }).eq('id', row.id)); return loadSubs();
    }
    if (b.dataset.sub === 'use') {
      $('newTitle').value = row.game_name; $('newCategory').value = CATS.includes(row.category) ? row.category : 'Other'; $('newOwner').value = row.user_email; $('newDescription').value = row.description || '';
      adminTab('add');
      if (row.zip_path) {
        toast('Downloading the ZIP…');
        const { data, error } = await sb.storage.from('submissions').download(row.zip_path); if (error) throw error;
        setPendingZip({ blob: data, path: row.zip_path, subId: row.id, name: row.game_name + '.zip' }); toast('Form and ZIP are ready. Check the details, then upload.', 'ok');
      } else toast('Form filled. Choose the ZIP and upload.');
      return;
    }
    const note = b.dataset.sub === 'rejected' ? (prompt('Short note for the user (optional):') || '') : '';
    await ok(sb.from('submissions').update({ status: b.dataset.sub, admin_note: note }).eq('id', b.dataset.id)); loadSubs();
  } catch (err) { toast(friendly(err), 'err'); }
};

async function loadCredits() {
  $('rateInput').value = settings.ratePer1000 || '';
  try {
    const rows = await ok(sb.from('credits').select('*').order('created_at', { ascending: false }).limit(40));
    $('creditsList').innerHTML = rows.length ? rows.map((r) => `<div class="list-row"><div class="t"><b>${r.kind === 'credit' ? '+' : '−'} ${money(r.amount)}</b> <span class="st ${r.kind === 'credit' ? 'live' : 'pending'}">${r.kind}</span><small>${esc(r.user_email)} · ${esc(r.note)} · ${dateStr(r.created_at)}</small></div><button class="danger" data-cr-del="${r.id}">Delete</button></div>`).join('') : '<p class="muted">No entries yet.</p>';
  } catch (e) { $('creditsList').innerHTML = `<p class="msg err">${esc(friendly(e))}</p>`; }
}
$('crAdd').onclick = async () => {
  try {
    const email = $('crEmail').value.trim().toLowerCase(), amt = Number($('crAmount').value);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Enter the user email.'); if (!(amt > 0)) throw new Error('Enter an amount above 0.');
    await ok(sb.from('credits').insert({ user_email: email, game_id: $('crGame').value || null, kind: $('crKind').value, amount: amt, note: $('crNote').value.trim() }));
    $('crAmount').value = ''; $('crNote').value = ''; msg('crMsg', 'Entry added.', 'ok'); loadCredits();
  } catch (e) { msg('crMsg', friendly(e), 'err'); }
};
$('saveRate').onclick = async () => {
  try { await ok(sb.from('settings').upsert({ key: 'ratePer1000', value: String(Number($('rateInput').value) || 0) })); settings.ratePer1000 = String(Number($('rateInput').value) || 0); msg('crMsg', 'Rate saved.', 'ok'); }
  catch (e) { msg('crMsg', friendly(e), 'err'); }
};
$('creditsList').onclick = async (e) => {
  const d = e.target.closest('[data-cr-del]'); if (!d || !confirm('Delete this entry?')) return;
  try { await ok(sb.from('credits').delete().eq('id', d.dataset.crDel)); loadCredits(); } catch (err) { toast(friendly(err), 'err'); }
};

const AD_TEXT = [['topAd', 'topAdCode'], ['topAdM', 'topAdMCode'], ['playerTopAd', 'playerTopAdCode'], ['playerTopAdM', 'playerTopAdMCode'], ['playerSideAd', 'playerSideAdCode']];
const AD_ON = ['topAdOn', 'playerTopAdOn', 'playerSideAdOn'];
function loadAdForm() { AD_TEXT.forEach(([k, id]) => { $(id).value = settings[k] || ''; }); AD_ON.forEach((k) => { $(k).checked = settings[k] === '1'; }); }
$('saveAds').onclick = async () => {
  try {
    const rows = AD_TEXT.map(([k, id]) => ({ key: k, value: $(id).value })).concat(AD_ON.map((k) => ({ key: k, value: $(k).checked ? '1' : '0' })));
    await ok(sb.from('settings').upsert(rows));
    msg('adsMsg', 'Advertisement settings saved.', 'ok'); loadSettings();
  } catch (e) { msg('adsMsg', friendly(e), 'err'); }
};

/* ---------- start ---------- */
if (window.supabase && window.supabase.createClient) sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    user = session ? session.user : null;
    if (event === 'PASSWORD_RECOVERY') setTimeout(() => openAuth('reset', 'Choose a new password for your account.'), 0);
    const uid = user ? user.id : null;
    if (uid !== lastUid) { lastUid = uid; setTimeout(afterAuthChange, 0); }   // never await supabase calls inside this callback
  });
}
paintHeader();
loadGames(); loadSettings();
if (!sb) renderAll();