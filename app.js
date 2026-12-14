import { SORTS, listOffers, checkItem, shortLinks, rupiah, compact } from './lib/aff.js';
import { parsePairCode, originOf, getSites, saveSites, wpFetch, sendToWp, sendToSites, getPick, setPick, productsMap, shortName } from './lib/wp.js';

const $ = (s) => document.querySelector(s);
const state = {
  items: [],
  keyword: '',
  sort: 2,
  sel: new Set(),
  col: 'komisi',
  dir: -1,
  saved: {},
  savedCol: 'komisi',
  savedDir: -1,
  stop: false,
  busy: false,
  sites: [],
  wpMap: {},
  pick: [], // situs tujuan yang dicentang
  sg: [] // saran produk
};

// ---------- Kolom tabel ----------
const COLS = [
  { k: 'sel', t: '', sort: false },
  { k: 'name', t: 'Produk' },
  { k: 'price', t: 'Harga', num: true },
  { k: 'rate', t: 'Komisi %', num: true },
  { k: 'komisi', t: 'Komisi Rp', num: true, tip: 'Perkiraan komisi per 1 barang terjual = harga × komisi %' },
  { k: 'sold', t: 'Terjual', num: true, tip: 'Angka terjual dari Shopee (dibulatkan oleh Shopee)' },
  { k: 'potensi', t: 'Potensi', num: true, tip: 'Komisi Rp × terjual. Untuk membandingkan, bukan janji pendapatan.' },
  { k: 'rating', t: 'Rating', num: true },
  { k: 'reviews', t: 'Ulasan', num: true },
  { k: 'act', t: '', sort: false }
];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (n) => (Math.round(n * 100) / 100).toString().replace('.', ',') + '%';
const tier = (r) => (r >= 10 ? 'hi' : r >= 5 ? 'mid' : 'lo');

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), bad ? 8000 : 3500);
}
function status(msg) { $('#status').innerHTML = msg || ''; }

// ---------- Penyimpanan ----------
async function load() {
  const o = await chrome.storage.local.get(['last', 'saved', 'recent', 'filters']);
  state.saved = o.saved || {};
  if (o.last) { state.items = o.last.items || []; state.keyword = o.last.keyword || ''; state.sort = o.last.sort || 2; }
  if (o.filters) for (const [id, v] of Object.entries(o.filters)) { const el = document.getElementById(id); if (el) el.type === 'checkbox' ? (el.checked = v) : (el.value = v); }
  renderRecent(o.recent || []);
}
const saveLast = () => chrome.storage.local.set({ last: { keyword: state.keyword, sort: state.sort, items: state.items, at: Date.now() } });
const saveSaved = () => chrome.storage.local.set({ saved: state.saved });

async function addRecent(kw) {
  if (!kw) return;
  const o = await chrome.storage.local.get('recent');
  const r = [kw, ...(o.recent || []).filter((x) => x !== kw)].slice(0, 15);
  await chrome.storage.local.set({ recent: r });
  renderRecent(r);
}
function renderRecent(list) {
  $('#recent').innerHTML = list.length ? 'Terakhir: ' + list.map((k) => `<button data-kw="${esc(k)}">${esc(k)}</button>`).join('') : '';
}

// ---------- Saringan ----------
const FILTER_IDS = ['fRate', 'fKom', 'fSold', 'fRating', 'fPmin', 'fPmax', 'fText', 'fXtra', 'fSample', 'fMall'];
function filters() {
  const n = (id) => parseFloat($('#' + id).value) || 0;
  return {
    rate: n('fRate'), kom: n('fKom'), sold: n('fSold'), rating: n('fRating'),
    pmin: n('fPmin'), pmax: n('fPmax'), text: $('#fText').value.trim().toLowerCase(),
    xtra: $('#fXtra').checked, sample: $('#fSample').checked, mall: $('#fMall').checked
  };
}
function passes(it, f) {
  if (it.rate < f.rate) return false;
  if (it.komisi < f.kom) return false;
  if (it.sold < f.sold) return false;
  if (f.rating && it.rating < f.rating) return false;
  if (f.pmin && it.price < f.pmin) return false;
  if (f.pmax && it.price > f.pmax) return false;
  if (f.text && !it.name.toLowerCase().includes(f.text)) return false;
  if (f.xtra && !it.xtra) return false;
  if (f.sample && !it.freeSample) return false;
  if (f.mall && !(it.mall || it.star)) return false;
  return true;
}
function saveFilters() {
  const o = {};
  for (const id of FILTER_IDS) { const el = document.getElementById(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }
  chrome.storage.local.set({ filters: o });
}

// ---------- Tabel ----------
function sortItems(arr, col, dir) {
  return [...arr].sort((a, b) => {
    const x = a[col], y = b[col];
    if (typeof x === 'string') return dir * x.localeCompare(y);
    return dir * ((x || 0) - (y || 0));
  });
}

function head(col, dir) {
  return '<tr>' + COLS.map((c) => {
    if (c.k === 'sel') return '<th class="c-sel"></th>';
    if (c.sort === false) return `<th>${c.t}</th>`;
    const arrow = c.k === col ? (dir < 0 ? ' ▾' : ' ▴') : '';
    return `<th data-col="${c.k}" class="${c.num ? 'num' : ''} sortable" ${c.tip ? `title="${esc(c.tip)}"` : ''}>${c.t}${arrow}</th>`;
  }).join('') + '</tr>';
}

function row(it, { selectable = true, savedView = false } = {}) {
  const badges = [
    it.mall ? '<span class="tag mall">Mall</span>' : it.star ? '<span class="tag star">Star</span>' : '',
    it.xtra ? '<span class="tag xtra" title="Komisi XTRA dari seller">XTRA</span>' : '',
    it.freeSample ? '<span class="tag sample">Sampel gratis</span>' : ''
  ].join('');
  const priceTxt = it.priceMax > it.priceMin + 1 ? `${rupiah(it.priceMin)}<small>– ${rupiah(it.priceMax)}</small>` : rupiah(it.price);
  const rateTitle = `Seller ${pct(it.sellerRate)} · Default ${pct(it.defaultRate)}${it.maxRate ? ' · Maks ' + pct(it.maxRate) : ''}`;
  const isSaved = !!state.saved[it.itemId];
  return `<tr data-id="${it.itemId}" class="${state.sel.has(it.itemId) && selectable ? 'sel' : ''}">
    <td class="c-sel">${selectable ? `<input type="checkbox" data-sel="${it.itemId}" ${state.sel.has(it.itemId) ? 'checked' : ''}>` : ''}</td>
    <td class="prod">
      ${it.image ? `<img src="${esc(it.image)}" loading="lazy" alt="">` : '<div class="noimg"></div>'}
      <div><a href="${esc(it.url)}" target="_blank" title="${esc(it.name)}">${esc(it.name)}</a>
      <div class="meta">${esc(it.shop)}${it.location ? ' · ' + esc(it.location) : ''} ${badges}${wpMarks(it.itemId)}</div></div>
    </td>
    <td class="num">${priceTxt}</td>
    <td class="num"><span class="rate ${tier(it.rate)}" title="${esc(rateTitle)}">${pct(it.rate)}</span></td>
    <td class="num strong">${rupiah(it.komisi)}</td>
    <td class="num">${it.sold.toLocaleString('id-ID')}</td>
    <td class="num">${compact(it.potensi)}</td>
    <td class="num">${it.rating ? it.rating.toString().replace('.', ',') : '-'}</td>
    <td class="num">${it.reviews.toLocaleString('id-ID')}</td>
    <td class="acts">
      <button data-copy="${it.itemId}" title="Salin link affiliate">🔗</button>
      <button data-wp="${it.itemId}" title="Kirim ke WordPress">WP</button>
      ${savedView ? `<button data-unsave="${it.itemId}" title="Hapus dari simpanan">✕</button>` : `<button data-save="${it.itemId}" title="${isSaved ? 'Sudah disimpan' : 'Simpan'}" class="${isSaved ? 'on' : ''}">★</button>`}
    </td>
  </tr>`;
}

function visible() {
  const f = filters();
  return sortItems(state.items.filter((it) => passes(it, f)), state.col, state.dir);
}

function render() {
  const vis = visible();
  $('#tbl thead').innerHTML = head(state.col, state.dir);
  $('#tbl tbody').innerHTML = vis.slice(0, 1000).map((it) => row(it)).join('');
  $('#empty').classList.toggle('hidden', state.items.length > 0);
  const f = filters();
  const active = Object.values(f).filter((v) => v && v !== '').length;
  $('#filterInfo').textContent = active ? `(${active} aktif)` : '';
  if (state.items.length) {
    const top = vis[0];
    const avgRate = vis.length ? vis.reduce((s, x) => s + x.rate, 0) / vis.length : 0;
    $('#summary').innerHTML = `<b>${vis.length}</b> dari ${state.items.length} produk untuk “${esc(state.keyword || 'semua')}” (${SORTS[state.sort] || ''}) · rata-rata komisi <b>${pct(avgRate)}</b>` +
      (vis.length ? ` · komisi tertinggi <b>${rupiah(Math.max(...vis.map((x) => x.komisi)))}</b>/terjual` : '');
  } else $('#summary').innerHTML = '';
  const nSel = [...state.sel].length;
  $('#copyLinks').disabled = !nSel;
  $('#saveSel').disabled = !nSel;
  $('#queueSel').disabled = !nSel || !state.sites.length;
  $('#queueSel').textContent = nSel ? `Kirim ${nSel} ke antrean${state.pick.length > 1 ? ` ${state.pick.length} situs` : ' WP'}` : 'Kirim ke antrean WP';
  $('#copyLinks').textContent = nSel ? `Salin ${nSel} link affiliate` : 'Salin link affiliate';
  $('#saveSel').textContent = nSel ? `Simpan ${nSel}` : 'Simpan';
  $('#selAll').checked = vis.length > 0 && vis.every((x) => state.sel.has(x.itemId));
  renderSaved();
}

function renderSaved() {
  const arr = sortItems(Object.values(state.saved), state.savedCol, state.savedDir);
  $('#savedCount').textContent = arr.length;
  $('#tblSaved thead').innerHTML = head(state.savedCol, state.savedDir);
  $('#tblSaved tbody').innerHTML = arr.length ? arr.map((it) => row(it, { selectable: false, savedView: true })).join('') : '<tr><td colspan="10" class="emptyrow">Belum ada produk disimpan. Klik ★ di tabel hasil.</td></tr>';
}

// ---------- Pencarian ----------
async function search(kw, sort, pages) {
  if (state.busy) return;
  state.busy = true; state.stop = false;
  $('#goBtn').disabled = true; $('#stopBtn').classList.remove('hidden');
  status('<span class="spin"></span> Mengambil data…');
  try {
    const collected = [];
    const seen = new Set();
    for (let p = 0; p < pages; p++) {
      if (state.stop) break;
      const { total, items } = await listOffers({ keyword: kw, sort, offset: p * 50, limit: 50 });
      for (const it of items) if (!seen.has(it.itemId)) { seen.add(it.itemId); collected.push(it); }
      state.items = collected; state.keyword = kw; state.sort = sort; state.sel.clear();
      render();
      status(`<span class="spin"></span> ${collected.length} / ${Math.min(total, pages * 50)} produk…`);
      if (items.length < 50 || collected.length >= total) break;
      await new Promise((r) => setTimeout(r, 700));
    }
    await saveLast();
    await addRecent(kw);
    status(`Selesai: ${state.items.length} produk${state.stop ? ' (dihentikan)' : ''}.`);
  } catch (e) {
    status('');
    toast(e.message || String(e), true);
    if (e.code === 'auth') status('⚠️ <a href="https://affiliate.shopee.co.id/" target="_blank">Login ke affiliate.shopee.co.id</a>, lalu cari lagi.');
  } finally {
    state.busy = false;
    $('#goBtn').disabled = false; $('#stopBtn').classList.add('hidden');
  }
}

// ---------- Link affiliate ----------
async function linksFor(items) {
  const urls = items.map((it) => it.url);
  const out = new Map(items.map((it) => [it.itemId, it.longLink || it.url]));
  try {
    for (let i = 0; i < urls.length; i += 20) {
      const part = items.slice(i, i + 20);
      const res = await shortLinks(part.map((x) => x.url));
      res.forEach((r, j) => { if (r.shortLink) out.set(part[j].itemId, r.shortLink); });
    }
  } catch (e) {
    toast(e.message, true);
  }
  return items.map((it) => out.get(it.itemId));
}

async function copyLinks(items, withNames = true) {
  if (!items.length) return;
  status('<span class="spin"></span> Membuat link…');
  const links = await linksFor(items);
  const text = items.map((it, i) => (withNames ? `${it.name}\n${links[i]}` : links[i])).join(withNames ? '\n\n' : '\n');
  await navigator.clipboard.writeText(text);
  status('');
  toast(`${items.length} link affiliate disalin.`);
}

// ---------- CSV ----------
function csv(items, name) {
  const cols = [
    ['itemId', 'item_id'], ['shopId', 'shop_id'], ['name', 'nama'], ['shop', 'toko'], ['location', 'lokasi'],
    ['price', 'harga'], ['priceMin', 'harga_min'], ['priceMax', 'harga_maks'], ['rate', 'komisi_persen'],
    ['sellerRate', 'komisi_seller_persen'], ['defaultRate', 'komisi_default_persen'], ['komisi', 'komisi_rp'],
    ['sold', 'terjual'], ['soldTotal', 'terjual_total'], ['potensi', 'potensi_rp'], ['rating', 'rating'],
    ['reviews', 'ulasan'], ['xtra', 'xtra'], ['freeSample', 'sampel_gratis'], ['mall', 'mall'], ['url', 'url'], ['longLink', 'link_affiliate']
  ];
  const q = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [cols.map((c) => c[1]).join(','), ...items.map((it) => cols.map((c) => q(it[c[0]])).join(','))];
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const slug = (s) => String(s || 'semua').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'semua';
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Simpanan ----------
async function refreshSaved() {
  const arr = Object.values(state.saved);
  if (!arr.length) return;
  let done = 0, gone = 0;
  for (const it of arr) {
    status(`<span class="spin"></span> Memperbarui ${++done}/${arr.length}…`);
    try {
      const r = await checkItem({ itemId: it.itemId, name: it.name });
      if (r.found) state.saved[it.itemId] = { ...r.item, savedAt: it.savedAt, prevRate: it.rate };
      else { state.saved[it.itemId] = { ...it, missing: true }; gone++; }
    } catch (e) { toast(e.message, true); break; }
    await new Promise((r) => setTimeout(r, 500));
  }
  await saveSaved();
  status(`Simpanan diperbarui${gone ? ` · ${gone} produk tidak lagi ada di penawaran` : ''}.`);
  render();
}

// ---------- Event ----------
function wire() {
  const sel = $('#sort');
  sel.innerHTML = Object.entries(SORTS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  sel.value = String(state.sort);
  $('#kw').value = state.keyword;

  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    search($('#kw').value.trim(), parseInt($('#sort').value, 10), parseInt($('#pages').value, 10));
  });
  $('#stopBtn').addEventListener('click', () => { state.stop = true; });
  $('#recent').addEventListener('click', (e) => {
    const b = e.target.closest('[data-kw]');
    if (b) { $('#kw').value = b.dataset.kw; $('#searchForm').requestSubmit(); }
  });

  for (const id of FILTER_IDS) {
    const el = document.getElementById(id);
    el.addEventListener('input', () => { render(); saveFilters(); });
  }
  $('#resetF').addEventListener('click', () => {
    for (const id of FILTER_IDS) { const el = document.getElementById(id); el.type === 'checkbox' ? (el.checked = false) : (el.value = ''); }
    saveFilters(); render();
  });

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  $('#tbl thead').addEventListener('click', (e) => {
    const th = e.target.closest('[data-col]');
    if (!th) return;
    const c = th.dataset.col;
    state.dir = state.col === c ? -state.dir : (c === 'name' ? 1 : -1);
    state.col = c;
    render();
  });
  $('#tblSaved thead').addEventListener('click', (e) => {
    const th = e.target.closest('[data-col]');
    if (!th) return;
    const c = th.dataset.col;
    state.savedDir = state.savedCol === c ? -state.savedDir : (c === 'name' ? 1 : -1);
    state.savedCol = c;
    renderSaved();
  });

  const byId = (id) => state.items.find((x) => x.itemId === id) || state.saved[id];
  document.body.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.dataset.sel) {
      t.checked ? state.sel.add(t.dataset.sel) : state.sel.delete(t.dataset.sel);
      render();
    } else if (t.dataset.copy) {
      const it = byId(t.dataset.copy);
      if (it) copyLinks([it], false);
    } else if (t.dataset.save) {
      const it = byId(t.dataset.save);
      if (it) { state.saved[it.itemId] = { ...it, savedAt: Date.now() }; await saveSaved(); render(); toast('Disimpan.'); }
    } else if (t.dataset.wp) {
      const it = byId(t.dataset.wp);
      if (it) openWp(it);
    } else if (t.dataset.unsave) {
      delete state.saved[t.dataset.unsave]; await saveSaved(); render();
    }
  });

  $('#selAll').addEventListener('change', (e) => {
    const vis = visible();
    if (e.target.checked) vis.forEach((x) => state.sel.add(x.itemId));
    else vis.forEach((x) => state.sel.delete(x.itemId));
    render();
  });
  $('#copyLinks').addEventListener('click', () => copyLinks(state.items.filter((x) => state.sel.has(x.itemId))));
  $('#saveSel').addEventListener('click', async () => {
    const now = Date.now();
    state.items.filter((x) => state.sel.has(x.itemId)).forEach((it) => { state.saved[it.itemId] = { ...it, savedAt: now }; });
    await saveSaved();
    toast(`${state.sel.size} produk disimpan.`);
    state.sel.clear();
    render();
  });
  $('#csvBtn').addEventListener('click', () => {
    const vis = visible();
    if (!vis.length) return toast('Belum ada data untuk diekspor.', true);
    csv(vis, `komisi-${slug(state.keyword)}-${today()}.csv`);
  });

  $('#refreshSaved').addEventListener('click', refreshSaved);
  $('#queueSel').addEventListener('click', () => queueSelected());
  wireWp();
  wireSaran();
  $('#copySaved').addEventListener('click', () => copyLinks(Object.values(state.saved)));
  $('#csvSaved').addEventListener('click', () => csv(Object.values(state.saved), `komisi-disimpan-${today()}.csv`));
  $('#clearSaved').addEventListener('click', async () => {
    if (!Object.keys(state.saved).length) return;
    if (!confirm('Hapus semua produk yang disimpan?')) return;
    state.saved = {}; await saveSaved(); render();
  });
}

// ---------- Tab ----------
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === name));
  for (const t of ['hasil', 'simpan', 'saran', 'wp']) $('#tab-' + t).classList.toggle('hidden', t !== name);
}

// ---------- WordPress: situs ----------
function wpMarks(itemId) {
  const m = state.wpMap[itemId];
  if (!m) return '';
  return Object.entries(m).map(([sid, kind]) => {
    const s = state.sites.find((x) => x.id === sid);
    const nm = s ? s.name.replace(/\.(com|id|net|org|co\.id)$/, '') : sid;
    return kind === 'product'
      ? `<span class="wpmark" title="Sudah jadi produk di ${esc(sid)}">✓ ${esc(nm)}</span>`
      : `<span class="wpmark q" title="Ada di antrean ${esc(sid)}">⏳ ${esc(nm)}</span>`;
  }).join('');
}

async function refreshMap(force) {
  if (!state.sites.length) return;
  try { state.wpMap = await productsMap(force); render(); } catch { /* abaikan */ }
}

function siteOptions(selId) {
  if (!state.sites.length) return '<option value="">(belum ada situs)</option>';
  return state.sites.map((s) => `<option value="${esc(s.id)}" ${s.id === selId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
}
function defSiteId() {
  const d = state.sites.find((s) => s.def) || state.sites[0];
  return d ? d.id : '';
}
function fillSiteSelects() {
  for (const el of document.querySelectorAll('select.wpsite')) {
    const cur = el.value || defSiteId();
    el.innerHTML = siteOptions(cur);
    el.disabled = !state.sites.length;
  }
  $('#wpCount').textContent = state.sites.length;
  // Pilihan situs harus selalu valid: buang situs yang dihapus, dan kalau kosong pakai situs bawaan.
  state.pick = state.pick.filter((id) => state.sites.some((x) => x.id === id));
  if (!state.pick.length && state.sites.length) state.pick = [defSiteId()];
  renderPickers();
}

// Tombol pilih situs (bisa lebih dari satu), dipakai di bar tabel riset dan dialog.
function renderPickers() {
  for (const el of document.querySelectorAll('.sitepick')) {
    el.innerHTML = state.sites.length
      ? state.sites.map((x) => `<button type="button" data-pickid="${esc(x.id)}" aria-pressed="${state.pick.includes(x.id)}">${esc(x.name.replace(/\.(com|id|net|org|co\.id)$/, ''))}</button>`).join('')
      : '<span class="muted" style="padding:4px 8px">belum ada situs</span>';
  }
}
async function togglePick(id) {
  const has = state.pick.includes(id);
  if (has && state.pick.length === 1) return toast('Minimal satu situs dipilih.', true);
  state.pick = has ? state.pick.filter((x) => x !== id) : [...state.pick, id];
  await setPick(state.pick);
  renderPickers();
  render();
}
const pickedSites = () => state.pick.map(siteById).filter(Boolean);

// Ringkasan hasil per situs.
function resultsHtml(res, mode) {
  return '<ul class="wpres">' + res.map((r) => {
    if (!r.ok) return `<li class="bad">✗ ${esc(r.site)}: ${esc(r.error)}</li>`;
    const d = r.data;
    if (mode === 'queue') {
      const s = d.summary || {};
      const fail = d.results.filter((x) => !x.ok).length;
      return `<li>✓ ${esc(r.site)}: ${s.added || 0} baru, ${s.updated || 0} diperbarui${s.exists ? `, ${s.exists} sudah jadi produk` : ''}${fail ? `, ${fail} gagal` : ''} · <a href="${esc(d.admin)}" target="_blank">antrean ↗</a></li>`;
    }
    const x = d.results[0] || {};
    if (!x.ok) return `<li class="bad">✗ ${esc(r.site)}: ${esc(x.error || 'gagal')}</li>`;
    return `<li>✓ ${esc(r.site)}: ${x.status === 'updated' ? 'diperbarui' : 'disimpan'} <b>${esc(x.name)}</b> · <code>${esc(x.link)}</code> · <a href="${esc(x.edit)}" target="_blank">detail ↗</a>${d.linkTagged ? '' : ' (tanpa tag)'}</li>`;
  }).join('') + '</ul>';
}
const siteById = (id) => state.sites.find((s) => s.id === id) || null;

async function loadSites() {
  state.sites = await getSites();
  state.pick = await getPick();
  fillSiteSelects();
  renderWpTab();
}

function renderWpTab() {
  const el = $('#wpList');
  if (!state.sites.length) {
    el.innerHTML = '<p class="muted">Belum ada situs. Tempel kode dari plugin di kolom sebelah kanan.</p>';
    return;
  }
  el.innerHTML = state.sites.map((s) => `
    <div class="site" data-site="${esc(s.id)}">
      <div class="grow"><b>${esc(s.name)}</b> ${s.def ? '<span class="pill">bawaan</span>' : ''}
        <div class="muted">Tag link: <code>${esc(s.tag || '(kosong)')}</code> · <span class="st" data-st="${esc(s.id)}">${s.info ? esc(s.info) : 'belum dites'}</span></div></div>
      <button data-wpact="test">Tes</button>
      ${s.def ? '' : '<button data-wpact="def">Jadikan bawaan</button>'}
      <button data-wpact="open">Buka antrean ↗</button>
      <button data-wpact="del" class="danger">Hapus</button>
    </div>`).join('');
}

async function testSite(s) {
  const st = document.querySelector(`[data-st="${CSS.escape(s.id)}"]`);
  if (st) { st.className = 'st'; st.textContent = 'mengetes…'; }
  try {
    const granted = await chrome.permissions.request({ origins: [originOf(s)] });
    if (!granted) throw new Error('Izin akses ke situs ditolak. Klik Tes lagi lalu pilih Izinkan.');
    const r = await wpFetch(s, 'ping');
    s.info = `terhubung · plugin ${r.version} · ${r.products} produk · ${r.queue} antrean`;
    s.admin = r.admin;
    if (r.tag !== undefined) s.tag = r.tag;
    await saveSites(state.sites);
    if (st) { st.className = 'st ok'; st.textContent = s.info; }
    return true;
  } catch (e) {
    if (st) { st.className = 'st bad'; st.textContent = e.message; }
    return false;
  }
}

function wireWp() {
  $('#wpAdd').addEventListener('click', async () => {
    let s;
    try { s = parsePairCode($('#wpCode').value); } catch (e) { return toast(e.message, true); }
    // Minta izin dulu (harus langsung dari klik pengguna).
    const granted = await chrome.permissions.request({ origins: [originOf(s)] }).catch(() => false);
    if (!granted) return toast('Izin akses ke ' + s.name + ' ditolak. Klik Tambah situs lagi lalu pilih Izinkan.', true);
    const i = state.sites.findIndex((x) => x.id === s.id);
    if (i >= 0) state.sites[i] = { ...state.sites[i], ...s };
    else state.sites.push({ ...s, def: !state.sites.length });
    await saveSites(state.sites);
    $('#wpCode').value = '';
    fillSiteSelects(); renderWpTab(); render();
    const ok = await testSite(state.sites.find((x) => x.id === s.id));
    toast(ok ? `${s.name} terhubung.` : `${s.name} ditambahkan, tapi tes gagal. Lihat keterangannya.`, !ok);
    if (ok) refreshMap(true);
  });
  $('#wpList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wpact]');
    if (!b) return;
    const s = siteById(b.closest('[data-site]').dataset.site);
    if (!s) return;
    const act = b.dataset.wpact;
    if (act === 'test') { if (await testSite(s)) refreshMap(true); }
    else if (act === 'def') { state.sites.forEach((x) => { x.def = x === s; }); await saveSites(state.sites); fillSiteSelects(); renderWpTab(); }
    else if (act === 'open') chrome.tabs.create({ url: s.admin || new URL(s.url).origin + '/wp-admin/admin.php?page=shopee-auto-linker-ext' });
    else if (act === 'del') {
      if (!confirm(`Hapus ${s.name} dari ekstensi?`)) return;
      state.sites = state.sites.filter((x) => x !== s);
      if (state.sites.length && !state.sites.some((x) => x.def)) state.sites[0].def = true;
      await saveSites(state.sites);
      fillSiteSelects(); renderWpTab(); render();
    }
  });
  document.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pickid]');
    if (b) togglePick(b.dataset.pickid);
  });
  $('#wpRefresh').addEventListener('click', async () => { await refreshMap(true); toast('Tanda produk diperbarui.'); });

  // Dialog kirim satu produk
  $('#wpForm').addEventListener('submit', (e) => { e.preventDefault(); sendOne('product'); });
  $('#wpClose').addEventListener('click', () => $('#wpDlg').close());
  $('#wpQueueOne').addEventListener('click', () => sendOne('queue'));
}

let dlgItem = null;
function openWp(it) {
  if (!state.sites.length) { showTab('wp'); return toast('Tambahkan situs WordPress dulu.', true); }
  dlgItem = it;
  $('#wpProd').innerHTML = `${it.image ? `<img src="${esc(it.image)}" alt="">` : '<div class="noimg"></div>'}<div><a href="${esc(it.url)}" target="_blank">${esc(it.name)}</a><div class="meta">${rupiah(it.price)} · komisi ${pct(it.rate)} (±${rupiah(it.komisi)})${wpMarks(it.itemId)}</div></div>`;
  $('#wpName').value = shortName(it.name);
  $('#wpMsg').className = 'wpmsg'; $('#wpMsg').innerHTML = '';
  $('#wpSaveOne').disabled = $('#wpQueueOne').disabled = false;
  $('#wpDlg').showModal();
  $('#wpName').focus(); $('#wpName').select();
}

async function sendOne(mode) {
  const it = dlgItem;
  const sites = pickedSites();
  const name = $('#wpName').value.trim();
  if (mode === 'product' && !name) { $('#wpName').focus(); return; }
  if (!sites.length) return toast('Pilih minimal satu situs.', true);
  const msg = $('#wpMsg');
  msg.className = 'wpmsg'; msg.innerHTML = `<span class="spin"></span> Membuat link affiliate dan mengirim ke ${sites.length} situs…`;
  $('#wpSaveOne').disabled = $('#wpQueueOne').disabled = true;
  try {
    const res = await sendToSites(sites, mode, [{ ...it, keywords: name }]);
    const bad = res.some((r) => !r.ok || (mode === 'product' && !(r.data.results[0] || {}).ok));
    msg.className = 'wpmsg ' + (bad ? 'bad' : 'ok');
    msg.innerHTML = resultsHtml(res, mode);
    state.wpMap = await productsMap(false);
    render();
  } catch (e) {
    msg.className = 'wpmsg bad'; msg.textContent = e.message;
  } finally {
    $('#wpSaveOne').disabled = $('#wpQueueOne').disabled = false;
  }
}

async function queueSelected() {
  const items = state.items.filter((x) => state.sel.has(x.itemId));
  const sites = pickedSites();
  if (!items.length || !sites.length) return;
  status(`<span class="spin"></span> Membuat link & mengirim ${items.length} produk ke ${sites.map((x) => esc(x.name)).join(', ')}…`);
  try {
    const res = await sendToSites(sites, 'queue', items);
    status('Antrean: ' + resultsHtml(res, 'queue'));
    state.sel.clear();
    state.wpMap = await productsMap(false);
    render();
  } catch (e) {
    status('');
    toast(e.message, true);
  }
}

// ---------- Saran Produk ----------
const tokens = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}+]+/u).filter((w) => w.length > 0);
function matchScore(name, title) {
  const want = tokens(name);
  const have = new Set(tokens(title));
  if (!want.length) return 0;
  return want.filter((w) => have.has(w)).length / want.length;
}

function renderSaran() {
  const el = $('#sgList');
  if (!state.sg.length) { el.innerHTML = ''; return; }
  el.innerHTML = state.sg.map((g, i) => {
    const posts = (g.posts || []).slice(0, 3).map((p) => `<a href="${esc(p.u)}" target="_blank">${esc(p.t)}</a>`).join(' · ');
    let cands = '';
    if (g.loading) cands = '<div class="sg-note"><span class="spin"></span> Mencari di Penawaran Produk…</div>';
    else if (g.error) cands = `<div class="sg-note" style="color:#b91c1c">${esc(g.error)}</div>`;
    else if (g.cands) {
      cands = g.cands.length ? `${g.loose ? '<div class="sg-note">Tidak ada judul yang memuat semua kata nama ini. Ditampilkan hasil terdekat, periksa baik-baik.</div>' : ''}
        <table><tbody>${g.cands.map((it) => `<tr>
          <td class="prod">${it.image ? `<img src="${esc(it.image)}" loading="lazy" alt="">` : '<div class="noimg"></div>'}<div><a href="${esc(it.url)}" target="_blank" title="${esc(it.name)}">${esc(it.name)}</a><div class="meta">${esc(it.shop)} ${it.mall ? '<span class="tag mall">Mall</span>' : it.star ? '<span class="tag star">Star</span>' : ''}${wpMarks(it.itemId)}</div></div></td>
          <td class="num">${rupiah(it.price)}</td>
          <td class="num"><span class="rate ${tier(it.rate)}">${pct(it.rate)}</span></td>
          <td class="num strong">${rupiah(it.komisi)}</td>
          <td class="num">${it.sold.toLocaleString('id-ID')} terjual</td>
          <td class="num">${it.rating ? '★' + it.rating.toString().replace('.', ',') : ''}</td>
          <td class="acts"><button class="primary" data-sguse="${i}:${it.itemId}">Pakai ini</button></td>
        </tr>`).join('')}</tbody></table>` : '<div class="sg-note">Tidak ditemukan di Penawaran Produk. Coba nama lain lewat tab Hasil riset.</div>';
    }
    return `<div class="sg ${g.done ? 'done' : ''}" data-sg="${i}">
      <div class="sg-head">
        <b>${esc(g.name)}</b>${g.category ? ` <span class="pill">${esc(g.category)}</span>` : ''}
        <span class="grow sg-meta">disebut ${g.count}× di ${g.n_posts} artikel${(g.variants || []).length > 1 ? ' · variasi: ' + esc(g.variants.slice(1).join(', ')) : ''}</span>
        ${g.done ? `<span class="wpmark">✓ ${esc(g.done)}</span>` : `<button data-sgfind="${i}">Cari di Shopee</button><button data-sgign="${i}" title="Jangan sarankan lagi">Abaikan</button>`}
      </div>
      ${posts ? `<div class="sg-meta">${posts}</div>` : ''}
      ${g.done ? '' : `<div class="sg-cands">${cands}</div>`}
    </div>`;
  }).join('');
}

async function loadSaran() {
  const site = siteById($('#sgSite').value);
  if (!site) { showTab('wp'); return toast('Tambahkan situs WordPress dulu.', true); }
  $('#sgInfo').innerHTML = '<span class="spin"></span> Memuat saran dari ' + esc(site.name) + ($('#sgRescan').checked ? ' (memindai artikel, bisa ±1 menit)…' : '…');
  $('#sgLoad').disabled = true;
  try {
    const r = await wpFetch(site, 'suggestions', { query: $('#sgRescan').checked ? { rescan: 1 } : undefined });
    state.sg = (r.items || []).map((x) => ({ ...x }));
    state.sgSite = site.id;
    $('#sgInfo').innerHTML = `<b>${state.sg.length}</b> saran dari ${esc(site.name)} · pemindaian ${esc(r.time || '-')} atas ${r.posts} artikel${r.ai ? ' · sudah dirapikan AI' : ''}.`;
    $('#sgRescan').checked = false;
    renderSaran();
  } catch (e) {
    $('#sgInfo').textContent = '';
    toast(e.message, true);
  } finally { $('#sgLoad').disabled = false; }
}

async function findSaran(i) {
  const g = state.sg[i];
  g.loading = true; g.error = ''; renderSaran();
  try {
    const { items } = await listOffers({ keyword: g.name, sort: parseInt($('#sgSort').value, 10) || 1, offset: 0, limit: 50 });
    const scored = items.map((it) => ({ it, s: matchScore(g.name, it.name) }));
    let pick = scored.filter((x) => x.s >= 0.99).map((x) => x.it);
    g.loose = false;
    if (!pick.length) { pick = scored.filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s).map((x) => x.it); g.loose = pick.length > 0; }
    g.cands = pick.sort((a, b) => (b.komisi * Math.log10(10 + b.sold)) - (a.komisi * Math.log10(10 + a.sold))).slice(0, 8);
  } catch (e) {
    g.error = e.message;
  } finally {
    g.loading = false; renderSaran();
  }
}

async function useSaran(i, itemId) {
  const g = state.sg[i];
  const it = (g.cands || []).find((x) => x.itemId === itemId);
  const site = siteById(state.sgSite);
  if (!it || !site) return;
  const btn = document.querySelector(`[data-sguse="${i}:${itemId}"]`);
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; }
  try {
    const kw = [...new Set([g.name, ...(g.variants || [])])].join(' | ');
    const r = await sendToWp(site, 'product', [{ ...it, keywords: kw }]);
    const x = r.results[0];
    if (!x || !x.ok) throw new Error((x && x.error) || 'Gagal.');
    g.done = `${site.name}: ${x.name}`;
    toast(`${x.name} disimpan di ${site.name} dengan link ${x.link}. Artikel yang menyebutnya otomatis ter-link.`);
    renderSaran();
  } catch (e) {
    toast(e.message, true);
    if (btn) { btn.disabled = false; btn.textContent = 'Pakai ini'; }
  }
}

async function ignoreSaran(i) {
  const g = state.sg[i];
  const site = siteById(state.sgSite);
  try {
    await wpFetch(site, 'suggestions/ignore', { method: 'POST', body: { key: g.key } });
    state.sg.splice(i, 1);
    renderSaran();
  } catch (e) { toast(e.message, true); }
}

function wireSaran() {
  $('#sgLoad').addEventListener('click', loadSaran);
  $('#sgList').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.sgfind) findSaran(+t.dataset.sgfind);
    else if (t.dataset.sgign) ignoreSaran(+t.dataset.sgign);
    else if (t.dataset.sguse) { const [i, id] = t.dataset.sguse.split(':'); useSaran(+i, id); }
  });
}

// ---------- Mulai ----------
(async () => {
  await load();
  wire();
  await loadSites();
  render();
  refreshMap(false);
  if (location.hash === '#wp') { showTab('wp'); history.replaceState(null, '', location.pathname); }
  const m = location.hash.match(/q=([^&]+)/);
  if (m) {
    const kw = decodeURIComponent(m[1]);
    $('#kw').value = kw;
    history.replaceState(null, '', location.pathname);
    if (kw !== state.keyword || !state.items.length) search(kw, parseInt($('#sort').value, 10), parseInt($('#pages').value, 10));
  }
})();
