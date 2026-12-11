import { SORTS, listOffers, checkItem, shortLinks, rupiah, compact } from './lib/aff.js';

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
  busy: false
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
      <div class="meta">${esc(it.shop)}${it.location ? ' · ' + esc(it.location) : ''} ${badges}</div></div>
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

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('#tab-hasil').classList.toggle('hidden', b.dataset.tab !== 'hasil');
    $('#tab-simpan').classList.toggle('hidden', b.dataset.tab !== 'simpan');
  }));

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
  $('#copySaved').addEventListener('click', () => copyLinks(Object.values(state.saved)));
  $('#csvSaved').addEventListener('click', () => csv(Object.values(state.saved), `komisi-disimpan-${today()}.csv`));
  $('#clearSaved').addEventListener('click', async () => {
    if (!Object.keys(state.saved).length) return;
    if (!confirm('Hapus semua produk yang disimpan?')) return;
    state.saved = {}; await saveSaved(); render();
  });
}

// ---------- Mulai ----------
(async () => {
  await load();
  wire();
  render();
  const m = location.hash.match(/q=([^&]+)/);
  if (m) {
    const kw = decodeURIComponent(m[1]);
    $('#kw').value = kw;
    history.replaceState(null, '', location.pathname);
    if (kw !== state.keyword || !state.items.length) search(kw, parseInt($('#sort').value, 10), parseInt($('#pages').value, 10));
  }
})();
