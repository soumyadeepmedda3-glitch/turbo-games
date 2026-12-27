/* Turbo Games frontend.
   Visitors: read-only (published games + ad settings).
   Admin (one account): signs in with Supabase, then adds/edits/removes games straight from the browser.
   Permissions are enforced by the database (see supabase/setup.sql), not by this file. */
const CONFIG = {
  SUPABASE_URL: 'https://aecpasdlvmalshekkkir.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_dhzXbX4BcD_ng5dVWhrM5A_B2GImf8h', // public (publishable) key: safe in the browser
};
const CONTACT_EMAIL = (window.SITE_CONFIG && window.SITE_CONFIG.CONTACT_EMAIL) || 'hello@example.com'; // set it in config.js
const BUCKET = 'games';
const SEED = []; // no hard-coded games: every game is uploaded from the Admin panel
const FILE_OK = /^[A-Za-z0-9!_.*'()\-\/]+$/;      // characters Supabase Storage accepts in file names
const $ = (id) => document.getElementById(id);
let sb = null, games = [...SEED], adminGames = [], editId = null, previewing = false;

function esc(s = '') { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function slugify(t) { return t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }
function setMsg(t) { $('uploadMsg').textContent = t; }
function mime(p) {
  const e = p.split('.').pop().toLowerCase();
  return ({ html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg',
    jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json',
    mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm' })[e] || 'application/octet-stream';
}

/* ---------------- public site ---------------- */
function gameSrc(g) { return g.kind === 'zip' ? `/g/${g.id}/${g.entry || 'index.html'}` : g.url; }

async function loadGames() {
  let remote = [];
  if (sb) {
    try {
      const { data, error } = await sb.from('games').select('*').eq('published', true).order('created_at', { ascending: false });
      if (error) throw error;
      remote = data || [];
    } catch (e) { console.warn('Could not load games from Supabase; showing no games.', e); }
  }
  games = [...SEED, ...remote];
  renderGames();
}

function renderGames() {
  const q = $('search').value.toLowerCase(), cat = $('category').value;
  const list = games.filter((g) => (cat === 'all' || g.category === cat) && `${g.title} ${g.description}`.toLowerCase().includes(q));
  $('gameGrid').innerHTML = list.map((g) => `<article class="game-card"><div class="game-thumb">${g.image
    ? `<img src="${esc(g.image)}" alt="${esc(g.title)}" loading="lazy">`
    : `<span class="game-emoji">${g.category === 'Racing' ? '🏎️' : g.category === 'Action' ? '⚔️' : '🎮'}</span>`}</div>
    <div class="game-info"><h3>${esc(g.title)}</h3><p>${esc(g.description || 'Play this browser game on Turbo Games.')}</p>
    <div class="game-meta"><span class="tag">${esc(g.category || 'Other').toUpperCase()}</span><button class="play" data-play="${esc(g.id)}">PLAY NOW ↗</button></div></div></article>`).join('');
  $('empty').hidden = !!list.length;
  $('gameCount').textContent = games.length;
  document.querySelectorAll('[data-play]').forEach((b) => (b.onclick = () => playGame(games.find((x) => x.id === b.dataset.play))));
}

function playGame(g, fromAdmin = false) {
  if (!g) return;
  $('playingTitle').textContent = g.title;
  $('gameFrame').src = gameSrc(g);
  $('player').hidden = false;
  document.body.style.overflow = 'hidden';
  previewing = fromAdmin;
  if (fromAdmin) $('adminModal').hidden = true;
}
function closePlayer() {
  $('gameFrame').src = 'about:blank';
  $('player').hidden = true;
  document.body.style.overflow = '';
  if (previewing) { previewing = false; $('adminModal').hidden = false; }
}
$('back').onclick = closePlayer;
$('fullscreen').onclick = () => { $('gameFrame').requestFullscreen?.(); };
$('search').oninput = renderGames;
$('category').onchange = renderGames;
$('year').textContent = new Date().getFullYear();

/* ads (visible only when enabled AND code is set) */
function applyAd(section, box, html, on) {
  section.hidden = !(on && html);
  if (section.hidden) return;
  box.innerHTML = '';
  try { const r = document.createRange(); r.selectNode(box); box.append(r.createContextualFragment(html)); }
  catch { box.textContent = 'Ad code could not be displayed.'; }
}
async function renderAds() {
  if (!sb) return;
  try {
    const { data, error } = await sb.from('settings').select('*');
    if (error) throw error;
    const m = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
    applyAd($('topAd'), $('topAdContent'), m.topAd, m.topAdOn === '1');
    applyAd($('bottomAd'), $('bottomAdContent'), m.bottomAd, m.bottomAdOn === '1');
  } catch (e) { console.warn('Ad settings unavailable', e); }
}

/* ---------------- admin (hidden; open index.html#admin) ---------------- */
function showAdmin(on) {
  $('loginBox').hidden = on; $('adminBox').hidden = !on;
  $('adminOpen').hidden = !on && location.hash !== '#admin';
}
function openAdminFromHash() { if (location.hash === '#admin') { $('adminOpen').hidden = false; $('adminModal').hidden = false; } }
$('adminOpen').onclick = () => { $('adminModal').hidden = false; };
$('adminClose').onclick = () => { $('adminModal').hidden = true; };
$('adminModal').onclick = (e) => { if (e.target === $('adminModal')) $('adminModal').hidden = true; };
window.addEventListener('hashchange', openAdminFromHash);

async function enterAdmin() {
  const { data, error } = await sb.rpc('is_admin');
  if (error || data !== true) { await sb.auth.signOut(); throw new Error('This account is not the admin account.'); }
  showAdmin(true);
  await refreshManage();
  await loadAdSettings();
}
$('login').onclick = async () => {
  try {
    if (!sb) throw new Error('Supabase is not configured.');
    const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) throw error;
    await enterAdmin();
    $('loginMsg').textContent = 'Signed in.';
    $('password').value = '';
  } catch (e) { $('loginMsg').textContent = e.message; }
};
$('logout').onclick = async () => { await sb?.auth.signOut(); showAdmin(false); $('loginMsg').textContent = ''; };

function tab(name) {
  ['add', 'manage', 'ads'].forEach((x) => { $(x + 'Tab').hidden = x !== name; document.querySelector(`[data-tab="${x}"]`).classList.toggle('active', x === name); });
}
document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab(b.dataset.tab); if (b.dataset.tab === 'manage') closeEdit(); }));

/* --- helpers for adding games --- */
async function newGameBase() {
  const title = $('newTitle').value.trim();
  if (!title) throw new Error('Enter a game title.');
  const id = slugify(title);
  if (!id) throw new Error('Title must contain letters or numbers.');
  if (SEED.some((s) => s.id === id)) throw new Error('That title is reserved by a bundled game.');
  const { data: ex, error } = await sb.from('games').select('id').eq('id', id).maybeSingle();
  if (error) throw error;
  if (ex) throw new Error('A game with this title already exists. Use another title or delete the old one.');
  return { id, title, category: $('newCategory').value, description: $('newDescription').value.trim() };
}
async function uploadThumb(id, fileInput) {
  const f = fileInput.files[0];
  if (!f) return '';
  if (!f.type.startsWith('image/')) throw new Error('Thumbnail must be an image file.');
  if (f.size > 2 * 1024 * 1024) throw new Error('Thumbnail must be smaller than 2 MB.');
  const ext = (f.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const path = `thumbs/${id}-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type });
  if (error) throw error;
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
function thumbPathOf(url) { const m = /\/object\/public\/games\/(thumbs\/[^?]+)/.exec(url || ''); return m ? decodeURIComponent(m[1]) : null; }
async function listAll(prefix) {
  const out = [];
  const { data, error } = await sb.storage.from(BUCKET).list(prefix, { limit: 1000 });
  if (error) throw error;
  for (const o of data || []) { const p = prefix + '/' + o.name; if (o.id === null) out.push(...(await listAll(p))); else out.push(p); }
  return out;
}
async function purgeGame(g) {
  if (g.kind === 'zip') {
    const files = await listAll(g.id);
    for (let i = 0; i < files.length; i += 100) await sb.storage.from(BUCKET).remove(files.slice(i, i + 100));
  }
  const t = thumbPathOf(g.image);
  if (t) await sb.storage.from(BUCKET).remove([t]);
  const { error } = await sb.from('games').delete().eq('id', g.id);
  if (error) throw error;
}
async function pool(items, n, fn) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const it = items[i++]; await fn(it); done++; setMsg(`Uploading ${done}/${items.length}…`); }
  }));
}
const MB = 1024 * 1024;
function clearAddForm() {
  ['newTitle', 'newDescription', 'externalUrl', 'newImage'].forEach((id) => { $(id).value = ''; });
  ['zipFile', 'newImageFile'].forEach((id) => { $(id).value = ''; });
}

$('uploadZip').onclick = async () => {
  let created = null;
  try {
    if (!sb) throw new Error('Supabase is not configured.');
    const f = $('zipFile').files[0];
    if (!f) throw new Error('Choose a ZIP file.');
    if (f.size > 100 * MB) throw new Error('ZIP is larger than 100 MB.');
    setMsg('Reading ZIP…');
    const zip = await JSZip.loadAsync(f);
    const files = Object.values(zip.files).filter((x) => !x.dir && !x.name.startsWith('__MACOSX/') && !/(^|\/)\./.test(x.name));
    const names = files.map((x) => x.name);
    const idx = names.find((n) => n.toLowerCase() === 'index.html') || names.find((n) => /^[^/]+\/index\.html$/i.test(n));
    if (!idx) throw new Error('ZIP must contain index.html at its root or one folder deep.');
    const root = idx.slice(0, idx.length - 'index.html'.length);
    const list = files.filter((x) => x.name.startsWith(root)).map((x) => ({ f: x, path: x.name.slice(root.length) }));
    const bad = list.find((i) => !FILE_OK.test(i.path) || i.path.includes('..'));
    if (bad) throw new Error(`File name not allowed: "${bad.path}". Use only letters, numbers and - _ . ( ) in file names.`);
    const big = list.find((i) => ((i.f._data && i.f._data.uncompressedSize) || 0) > 50 * MB);
    if (big) throw new Error(`"${big.path}" is bigger than 50 MB (free-plan limit per file).`);
    const base = await newGameBase();
    const image = (await uploadThumb(base.id, $('newImageFile'))) || $('newImage').value.trim();
    const entry = idx.slice(root.length);
    const { error: e1 } = await sb.from('games').insert({ ...base, image, kind: 'zip', entry, published: false });
    if (e1) throw e1;
    created = { ...base, kind: 'zip', image };
    await pool(list, 4, async (i) => {
      const blob = await i.f.async('blob');
      const { error } = await sb.storage.from(BUCKET).upload(`${base.id}/${i.path}`, blob, { contentType: mime(i.path), upsert: true });
      if (error) throw new Error(`${i.path}: ${error.message}`);
    });
    const { error: e2 } = await sb.from('games').update({ published: true }).eq('id', base.id);
    if (e2) throw e2;
    created = null;
    clearAddForm();
    setMsg('Game uploaded and published. You can add another game now.');
    await loadGames(); await refreshManage();
  } catch (e) {
    if (created) { try { await purgeGame(created); } catch {} }
    setMsg('Upload failed: ' + e.message);
  }
};

$('addUrl').onclick = async () => {
  try {
    if (!sb) throw new Error('Supabase is not configured.');
    const url = $('externalUrl').value.trim();
    if (!/^https:\/\//i.test(url)) throw new Error('Enter a valid HTTPS URL.');
    const base = await newGameBase();
    const image = (await uploadThumb(base.id, $('newImageFile'))) || $('newImage').value.trim();
    const { error } = await sb.from('games').insert({ ...base, image, kind: 'external', url, published: true });
    if (error) throw error;
    clearAddForm();
    setMsg('Game URL added and published. You can add another game now.');
    await loadGames(); await refreshManage();
  } catch (e) { setMsg(e.message); }
};

/* --- manage / edit / publish / preview / delete --- */
async function refreshManage() {
  const { data, error } = await sb.from('games').select('*').order('created_at', { ascending: false });
  if (error) { $('manageList').textContent = error.message; return; }
  adminGames = data || [];
  const rows = [...SEED.map((g) => ({ ...g, _seed: true })), ...adminGames];
  $('manageList').innerHTML = rows.map((g) => `<div class="manage-row"><span><b>${esc(g.title)}</b><br><small>${esc(g.category)} · ${g._seed ? 'Bundled' : g.published ? 'Published' : 'Draft'} · ${esc(g.kind)}</small></span>
    <span class="row-actions"><button class="outline sm" data-act="preview" data-id="${esc(g.id)}">Preview</button>${g._seed ? '' :
    `<button class="outline sm" data-act="edit" data-id="${esc(g.id)}">Edit</button><button class="outline sm" data-act="toggle" data-id="${esc(g.id)}">${g.published ? 'Unpublish' : 'Publish'}</button><button class="danger" data-act="delete" data-id="${esc(g.id)}">Delete</button>`}</span></div>`).join('');
}
$('manageList').onclick = async (e) => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const g = [...SEED, ...adminGames].find((x) => x.id === b.dataset.id);
  if (!g) return;
  try {
    if (b.dataset.act === 'preview') playGame(g, true);
    else if (b.dataset.act === 'edit') openEdit(g);
    else if (b.dataset.act === 'toggle') {
      const { error } = await sb.from('games').update({ published: !g.published }).eq('id', g.id);
      if (error) throw error;
      await loadGames(); await refreshManage();
    } else if (b.dataset.act === 'delete' && confirm(`Delete "${g.title}" and all its stored files? This cannot be undone.`)) {
      await purgeGame(g); await loadGames(); await refreshManage();
    }
  } catch (err) { alert(err.message); }
};
function openEdit(g) {
  editId = g.id;
  $('editTitle').value = g.title; $('editCategory').value = g.category; $('editDescription').value = g.description || '';
  $('editImageFile').value = ''; $('editMsg').textContent = '';
  $('editBox').hidden = false; $('manageList').hidden = true;
}
function closeEdit() { editId = null; $('editBox').hidden = true; $('manageList').hidden = false; }
$('cancelEdit').onclick = closeEdit;
$('saveEdit').onclick = async () => {
  try {
    const g = adminGames.find((x) => x.id === editId);
    if (!g) return;
    const title = $('editTitle').value.trim();
    if (!title) throw new Error('Title cannot be empty.');
    const patch = { title, category: $('editCategory').value, description: $('editDescription').value.trim() };
    const img = await uploadThumb(g.id, $('editImageFile'));
    if (img) patch.image = img;
    const { error } = await sb.from('games').update(patch).eq('id', g.id);
    if (error) throw error;
    if (img) { const old = thumbPathOf(g.image); if (old) await sb.storage.from(BUCKET).remove([old]); }
    closeEdit(); await loadGames(); await refreshManage();
  } catch (e) { $('editMsg').textContent = e.message; }
};

/* --- ads --- */
async function loadAdSettings() {
  const { data } = await sb.from('settings').select('*');
  const m = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
  $('topAdCode').value = m.topAd || ''; $('bottomAdCode').value = m.bottomAd || '';
  $('topAdOn').checked = m.topAdOn === '1'; $('bottomAdOn').checked = m.bottomAdOn === '1';
}
$('saveAds').onclick = async () => {
  try {
    const rows = [
      { key: 'topAd', value: $('topAdCode').value }, { key: 'bottomAd', value: $('bottomAdCode').value },
      { key: 'topAdOn', value: $('topAdOn').checked ? '1' : '0' }, { key: 'bottomAdOn', value: $('bottomAdOn').checked ? '1' : '0' },
    ];
    const { error } = await sb.from('settings').upsert(rows);
    if (error) throw error;
    setMsg('Advertisement settings saved.');
    renderAds();
  } catch (e) { setMsg(e.message); }
};

/* ---------------- submit your game (email) ---------------- */
function setupSubmit() {
  const body = ['Game name:', 'Your name / studio:', 'WhatsApp number (with country code):', 'Email:', 'Category:',
    'Short description (2-3 lines):', 'Controls (keyboard / mouse / touch):', 'Game ZIP or Drive/WeTransfer link:',
    '', 'I confirm that I own this game or have permission to publish it: YES', '', '(Please attach the thumbnail image and the game ZIP)'].join('\n');
  const href = 'mailto:' + CONTACT_EMAIL + '?subject=' + encodeURIComponent('Game submission: <game name>') + '&body=' + encodeURIComponent(body);
  document.querySelectorAll('.submit-mail-link').forEach((a) => { a.href = href; });
  document.querySelectorAll('.submit-email-text').forEach((b) => { b.textContent = CONTACT_EMAIL; });
  $('contactLink').href = 'mailto:' + CONTACT_EMAIL;
}

document.querySelectorAll('.submit-open').forEach((a) => (a.onclick = (e) => { e.preventDefault(); $('submitModal').hidden = false; }));
$('submitClose').onclick = () => { $('submitModal').hidden = true; };
$('submitModal').onclick = (e) => { if (e.target === $('submitModal')) $('submitModal').hidden = true; };
document.querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => { $(b.dataset.clear).value = ''; }));
$('clearForm').onclick = () => { clearAddForm(); setMsg(''); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('submitModal').hidden = true; $('adminModal').hidden = true; } });

/* ---------------- start ---------------- */
setupSubmit();
if (window.supabase?.createClient && !CONFIG.SUPABASE_URL.includes('YOUR-')) {
  sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
}
loadGames(); renderAds(); openAdminFromHash();
if (sb) sb.auth.getSession().then(async ({ data }) => { if (data.session) { try { await enterAdmin(); } catch (e) { /* not admin */ } } });
