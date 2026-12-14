// Koneksi ke plugin WordPress "Shopee Auto Affiliate Linker" (v1.10.0+).
// Dipakai oleh background.js dan app.js (halaman ekstensi, boleh fetch lintas-domain
// selama izin situsnya sudah diberikan lewat chrome.permissions).
import { shortLinks, rupiah } from './aff.js';

export class WpError extends Error {
  constructor(msg, code) { super(msg); this.code = code; }
}

const MAP_TTL = 10 * 60 * 1000; // daftar produk per situs disimpan 10 menit

// ---------- Kode pairing ----------
// Format dari halaman Shopee Linker -> Cari Komisi: SAL1:<base64 JSON {v,u,k,n,t}>
export function parsePairCode(code) {
  const s = String(code || '').trim().replace(/\s+/g, '');
  if (!s.startsWith('SAL1:')) throw new WpError('Kode tidak dikenal. Salin dari WordPress: Shopee Linker → Cari Komisi.', 'code');
  let d;
  try { d = JSON.parse(decodeURIComponent(escape(atob(s.slice(5))))); } catch { throw new WpError('Kode rusak atau terpotong. Salin ulang seluruh kodenya.', 'code'); }
  if (!d || !/^https?:\/\//.test(d.u || '') || !d.k) throw new WpError('Kode tidak lengkap. Salin ulang dari WordPress.', 'code');
  const url = d.u.endsWith('/') ? d.u : d.u + '/';
  return { id: d.n || new URL(url).hostname, name: d.n || new URL(url).hostname, url, key: d.k, tag: d.t || '' };
}

export const originOf = (site) => new URL(site.url).origin + '/*';

// ---------- Daftar situs ----------
export async function getSites() {
  const o = await chrome.storage.local.get('wpSites');
  return Array.isArray(o.wpSites) ? o.wpSites : [];
}
export async function saveSites(list) {
  await chrome.storage.local.set({ wpSites: list });
}
export async function getSite(id) {
  const list = await getSites();
  return list.find((s) => s.id === id) || list.find((s) => s.def) || list[0] || null;
}
// Versi tanpa kunci, untuk dikirim ke content script.
export async function publicSites() {
  return (await getSites()).map(({ id, name, tag, def }) => ({ id, name, tag, def: !!def }));
}

// ---------- Permintaan ke WordPress ----------
export async function wpFetch(site, path, { method = 'GET', body, query } = {}) {
  if (!site) throw new WpError('Belum ada situs WordPress. Buka Cari Komisi → tab WordPress, lalu tempel kode dari plugin.', 'nosite');
  const allowed = await chrome.permissions.contains({ origins: [originOf(site)] }).catch(() => true);
  if (!allowed) throw new WpError(`Izin akses ke ${site.name} belum diberikan. Buka Cari Komisi → tab WordPress, lalu klik Tes di situs itu.`, 'perm');
  const url = site.url + path + (query ? '?' + new URLSearchParams(query) : '');
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { 'X-SAL-Key': site.key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'omit',
      cache: 'no-store'
    });
  } catch (e) {
    throw new WpError(`Tidak bisa menghubungi ${site.name}: ${e.message || e}`, 'network');
  }
  const text = await res.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  if (res.ok && j) return j;
  if (j && j.code === 'rest_no_route') throw new WpError(`Plugin Shopee Linker di ${site.name} belum versi 1.10.0. Perbarui plugin dulu.`, 'old');
  if (res.status === 401 && j && j.code === 'sal_ext_key') throw new WpError(`${site.name}: ${j.message}`, 'auth');
  if (j && j.message) throw new WpError(`${site.name}: ${j.message}`, j.code || 'api');
  throw new WpError(`${site.name} membalas HTTP ${res.status}${/<html/i.test(text) ? ' (halaman HTML: mungkin diblokir firewall/keamanan situs)' : ''}.`, 'api');
}

// ---------- Data produk ----------
// Nama pendek dari judul listing: buang isi kurung, ambil bagian pertama, maksimal 6 kata.
export function shortName(title) {
  let t = String(title || '').replace(/[\[(【][^\])】]*[\])】]/g, ' ');
  t = t.split(/\s[|\/\-–—,]\s|[|,]/)[0];
  t = t.replace(/[^\p{L}\p{N}+.\-\/ ]/gu, ' ').replace(/\s+/g, ' ').trim();
  return t.split(' ').slice(0, 6).join(' ');
}

const pct = (n) => (Math.round((n || 0) * 100) / 100).toString().replace('.', ',') + '%';

// Item hasil normalize() di aff.js (+ description/specs dari halaman produk bila ada) -> data untuk plugin.
export function toPayload(it, extra = {}) {
  const price = it.priceMax > it.priceMin + 1 ? `${rupiah(it.priceMin)} – ${rupiah(it.priceMax)}` : (it.price ? rupiah(it.price) : (it.priceText || ''));
  return {
    item_id: it.itemId,
    shop_id: it.shopId,
    title: it.name || '',
    price,
    image: String(it.image || '').replace(/_tn$/, ''),
    source: it.url || '',
    description: it.description || '',
    specs: it.specs || '',
    commission: it.rate ? `${pct(it.rate)} · ±${rupiah(it.komisi)}/terjual` : '',
    rate: it.rate || 0,
    komisi: it.komisi || 0,
    sold: it.sold || 0,
    ...extra
  };
}

// Short link resmi dengan Tag ke 1 = tag situs. Gagal -> pakai long link dari penawaran (tanpa tag).
export async function makeLinks(items, tag) {
  const out = new Map();
  let err = null;
  for (let i = 0; i < items.length; i += 20) {
    const part = items.slice(i, i + 20);
    try {
      const res = await shortLinks(part.map((x) => x.url), tag ? [tag] : []);
      res.forEach((r, j) => { if (r.shortLink) out.set(part[j].itemId, r.shortLink); });
    } catch (e) { err = e; }
  }
  for (const it of items) if (!out.has(it.itemId) && it.longLink) out.set(it.itemId, it.longLink);
  return { links: out, error: err };
}

// Kirim ke WordPress. mode 'product' = langsung jadi produk (butuh keywords), 'queue' = antrean.
export async function sendToWp(site, mode, items) {
  if (!site) throw new WpError('Belum ada situs WordPress. Tambahkan di Cari Komisi → tab WordPress.', 'nosite');
  const { links, error } = await makeLinks(items, site.tag);
  const missing = items.filter((it) => !links.has(it.itemId));
  if (missing.length === items.length) throw new WpError('Gagal membuat link affiliate' + (error ? ': ' + error.message : '') + '. Pastikan tab affiliate.shopee.co.id sudah login.', 'link');

  const ok = items.filter((it) => links.has(it.itemId));
  const results = missing.map((it) => ({ itemId: it.itemId, ok: false, error: 'Link affiliate gagal dibuat' }));
  if (mode === 'queue') {
    const r = await wpFetch(site, 'queue', { method: 'POST', body: { items: ok.map((it) => toPayload(it, { url: links.get(it.itemId) })) } });
    ok.forEach((it) => results.push({ itemId: it.itemId, ok: true, link: links.get(it.itemId) }));
    await markLocal(site.id, ok.map((x) => x.itemId), 'queue');
    return { mode, site: site.name, summary: r, results, admin: r.admin };
  }
  for (const it of ok) {
    try {
      const r = await wpFetch(site, 'product', { method: 'POST', body: toPayload(it, { url: links.get(it.itemId), keywords: it.keywords || '', rule_id: it.ruleId || '' }) });
      results.push({ itemId: it.itemId, ok: true, link: links.get(it.itemId), status: r.status, name: r.name, edit: r.edit });
      await markLocal(site.id, [it.itemId], 'product');
    } catch (e) {
      results.push({ itemId: it.itemId, ok: false, error: e.message });
    }
  }
  return { mode, site: site.name, results, linkTagged: !error };
}

// Kirim ke beberapa situs sekaligus. Link dibuat per situs (tag berbeda), jadi
// laporan Shopee tetap bisa membedakan komisi dari tiap situs.
export async function sendToSites(sites, mode, items) {
  const out = [];
  for (const site of sites) {
    try {
      out.push({ site: site.name, siteId: site.id, ok: true, data: await sendToWp(site, mode, items) });
    } catch (e) {
      out.push({ site: site.name, siteId: site.id, ok: false, error: e.message });
    }
  }
  return out;
}

// Situs yang terakhir dicentang (dipakai bersama halaman riset, panel shopee.co.id, dan +WP).
export async function getPick() {
  const list = await getSites();
  const o = await chrome.storage.local.get('wpPick');
  const ids = (Array.isArray(o.wpPick) ? o.wpPick : []).filter((id) => list.some((s) => s.id === id));
  if (ids.length) return ids;
  const d = list.find((s) => s.def) || list[0];
  return d ? [d.id] : [];
}
export async function setPick(ids) {
  await chrome.storage.local.set({ wpPick: ids });
}
export async function sitesByIds(ids) {
  const list = await getSites();
  return ids.map((id) => list.find((s) => s.id === id)).filter(Boolean);
}

// ---------- Tanda "sudah ada di situs" ----------
// Bentuk: { [itemId]: { [siteId]: 'product' | 'queue' } }
export async function productsMap(force = false) {
  const o = await chrome.storage.local.get('wpMap');
  if (!force && o.wpMap && Date.now() - o.wpMap.t < MAP_TTL) return o.wpMap.map;
  const map = {};
  for (const site of await getSites()) {
    try {
      const r = await wpFetch(site, 'products');
      for (const p of r.items || []) if (p.item) (map[p.item] ||= {})[site.id] = 'product';
      for (const q of r.queue || []) (map[q] ||= {})[site.id] ||= 'queue';
    } catch { /* situs sedang tidak bisa dihubungi: lewati */ }
  }
  await chrome.storage.local.set({ wpMap: { t: Date.now(), map } });
  return map;
}

export async function markLocal(siteId, itemIds, kind) {
  const o = await chrome.storage.local.get('wpMap');
  const w = o.wpMap || { t: 0, map: {} };
  for (const id of itemIds) {
    const m = (w.map[id] ||= {});
    if (kind === 'product' || !m[siteId]) m[siteId] = kind;
  }
  await chrome.storage.local.set({ wpMap: w });
}
