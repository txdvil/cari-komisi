// Akses data Shopee Affiliate memakai sesi login di affiliate.shopee.co.id.
// Dipakai oleh background.js dan app.js (keduanya halaman ekstensi, jadi boleh fetch lintas-domain).

export const AFF = 'https://affiliate.shopee.co.id';

export const SORTS = {
  1: 'Relevan',
  2: 'Terlaris',
  5: 'Komisi tertinggi',
  3: 'Harga tertinggi',
  4: 'Harga terendah',
  6: 'Terbaru'
};

export class AffError extends Error {
  constructor(msg, code) { super(msg); this.code = code; }
}

export function parseRate(s) {
  if (s == null) return 0;
  const n = parseFloat(String(s).replace('%', '').replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
}

const IMG = 'https://down-id.img.susercontent.com/file/';

// Ubah satu entri dari /api/v3/offer/product/list ke bentuk yang rapi.
export function normalize(x) {
  const c = x.batch_item_for_item_card_full || {};
  const seller = parseRate(x.seller_commission_rate);
  const def = parseRate(x.default_commission_rate);
  const max = parseRate(x.max_commission_rate);
  const rate = Math.max(seller, def, max);
  const price = Number(c.price || c.price_min || 0) / 1e5;
  const priceMin = Number(c.price_min || c.price || 0) / 1e5;
  const priceMax = Number(c.price_max || c.price || 0) / 1e5;
  const sold = Number(c.sold || 0);
  const itemId = String(x.item_id || c.itemid || '');
  const shopId = String(c.shopid || '');
  const komisi = Math.round(price * rate / 100);
  return {
    itemId, shopId,
    name: c.name || '',
    image: c.image ? IMG + c.image + '_tn' : '',
    shop: c.shop_name || '',
    location: c.shop_location || '',
    mall: !!c.is_official_shop,
    star: !!c.shopee_verified,
    price, priceMin, priceMax,
    sold,
    soldTotal: Number(c.historical_sold || 0),
    rating: c.item_rating && c.item_rating.rating_star ? Math.round(c.item_rating.rating_star * 10) / 10 : 0,
    reviews: Number(c.cmt_count || 0),
    likes: Number(c.liked_count || 0),
    stock: Number(c.stock || 0),
    ctime: Number(c.ctime || 0),
    rate, sellerRate: seller, defaultRate: def, maxRate: max,
    xtra: seller > def,
    freeSample: !!x.is_free_sample,
    komisi,
    potensi: komisi * sold,
    url: x.product_link || (shopId && itemId ? `https://shopee.co.id/product/${shopId}/${itemId}` : ''),
    longLink: x.long_link || '',
    fetchedAt: Date.now()
  };
}

// Satu halaman daftar penawaran produk.
export async function listOffers({ keyword = '', sort = 1, offset = 0, limit = 20, listType = 0 } = {}) {
  const q = new URLSearchParams({
    list_type: String(listType),
    keyword,
    sort_type: String(sort),
    page_offset: String(offset),
    page_limit: String(limit),
    client_type: '1'
  });
  const res = await affRequest(`/api/v3/offer/product/list?${q}`, { headers: { accept: 'application/json' } });
  if (res.status === 429) throw new AffError('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.', 'rate');
  let j;
  try { j = JSON.parse(res.text); } catch { j = null; }
  if (!j) {
    const login = /login|signin/i.test(res.finalUrl || '') || res.status === 401 || res.status === 403;
    throw new AffError(login ? `Sesi affiliate tidak aktif (HTTP ${res.status}). Buka affiliate.shopee.co.id, login, lalu coba lagi.` : `Balasan Shopee tidak terbaca (HTTP ${res.status}).`, login ? 'auth' : 'api');
  }
  if (j.code !== 0) {
    const auth = /login|auth|token|session/i.test(j.msg || '') || j.code === 2 || j.code === 401;
    throw new AffError(auth ? 'Sesi affiliate habis. Buka affiliate.shopee.co.id dan login ulang.' : `Shopee menolak permintaan (kode ${j.code ?? j.error ?? '?'}${j.msg || j.error_msg ? ': ' + (j.msg || j.error_msg) : ''}). Refresh tab affiliate.shopee.co.id lalu coba lagi.`, auth ? 'auth' : 'api');
  }
  const list = (j.data && j.data.list) || [];
  return { total: (j.data && j.data.total_count) || 0, items: list.map(normalize) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Pengiriman lewat tab affiliate.shopee.co.id ----------
// Shopee menolak permintaan langsung dari ekstensi, jadi permintaan dijalankan
// oleh content script di tab affiliate.shopee.co.id (same-origin, dengan login Anda).
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let tabPromise = null;

async function ping(tabId) {
  try { const r = await chrome.tabs.sendMessage(tabId, { type: 'affPing' }); return !!(r && r.ok); }
  catch { return false; }
}

async function findAffTab() {
  const tabs = await chrome.tabs.query({ url: AFF + '/*' });
  for (const t of tabs) if (t.status === 'complete' && await ping(t.id)) return t.id;
  return null;
}

async function ensureAffTab() {
  const found = await findAffTab();
  if (found) return found;
  if (tabPromise) return tabPromise;
  tabPromise = (async () => {
    const t = await chrome.tabs.create({ url: AFF + '/offer/product_offer', active: false, pinned: true });
    for (let i = 0; i < 40; i++) { // tunggu sampai ±20 detik
      await wait(500);
      if (await ping(t.id)) return t.id;
    }
    throw new AffError('Tab affiliate.shopee.co.id tidak siap. Buka situsnya, pastikan sudah login, lalu coba lagi.', 'tab');
  })();
  try { return await tabPromise; } finally { tabPromise = null; }
}

async function affRequest(path, init = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tabId = await ensureAffTab();
    let r;
    try { r = await chrome.tabs.sendMessage(tabId, { type: 'affFetch', url: AFF + path, init }); }
    catch { r = null; }
    if (r && r.ok) return r;
    if (r && !r.ok) throw new AffError('Tidak bisa menghubungi affiliate.shopee.co.id: ' + r.error, 'network');
    await wait(500); // tab ditutup / dimuat ulang: coba sekali lagi
  }
  throw new AffError('Gagal berkomunikasi dengan tab affiliate.shopee.co.id. Refresh tab tersebut lalu coba lagi.', 'tab');
}


// Ambil beberapa halaman berturut-turut, dengan jeda.
export async function listOffersPages({ keyword, sort = 1, pages = 3, limit = 50, delay = 700, onPage } = {}) {
  const all = [];
  const seen = new Set();
  let total = 0;
  for (let p = 0; p < pages; p++) {
    const { total: t, items } = await listOffers({ keyword, sort, offset: p * limit, limit });
    total = t;
    for (const it of items) if (!seen.has(it.itemId)) { seen.add(it.itemId); all.push(it); }
    if (onPage) onPage({ page: p + 1, pages, got: all.length, total });
    if (items.length < limit || all.length >= total) break;
    if (p < pages - 1) await sleep(delay);
  }
  return { total, items: all };
}

function cleanTitle(name) {
  return String(name || '')
    .replace(/[\[\]【】()|\/\\#*!+~"'`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Cek komisi satu produk: cari judulnya, cocokkan item ID.
export async function checkItem({ itemId, name }) {
  itemId = String(itemId);
  const title = cleanTitle(name);
  const words = title.split(' ');
  const tries = [];
  if (title) tries.push(words.slice(0, 14).join(' '));
  if (words.length > 6) tries.push(words.slice(0, 6).join(' '));
  for (const kw of tries) {
    const { items } = await listOffers({ keyword: kw, sort: 1, offset: 0, limit: 50 });
    const hit = items.find((x) => x.itemId === itemId);
    if (hit) return { found: true, item: hit };
    await sleep(400);
  }
  return { found: false };
}

// Short link resmi (sama seperti menu "Link Khusus"). Jika gagal, pakai long link.
export async function shortLinks(urls, subIds = []) {
  const advancedLinkParams = {};
  subIds.slice(0, 5).forEach((s, i) => { if (s) advancedLinkParams['subId' + (i + 1)] = s; });
  const body = {
    operationName: 'batchGetCustomLink',
    query: 'query batchGetCustomLink($linkParams: [CustomLinkParam!], $sourceCaller: SourceCaller){ batchCustomLink(linkParams: $linkParams, sourceCaller: $sourceCaller){ shortLink longLink failCode } }',
    variables: {
      linkParams: urls.map((u) => ({ originalLink: u, advancedLinkParams })),
      sourceCaller: 'CUSTOM_LINK_CALLER'
    }
  };
  const res = await affRequest('/api/v3/gql?q=batchCustomLink', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  });
  let j = null;
  try { j = JSON.parse(res.text); } catch {}
  const arr = j && j.data && j.data.batchCustomLink;
  if (!Array.isArray(arr)) {
    const msg = j && j.errors && j.errors[0] && j.errors[0].message;
    throw new AffError('Gagal membuat short link' + (msg ? ': ' + msg : '') + '. Long link tetap bisa dipakai.', 'link');
  }
  return arr.map((x, i) => ({ url: urls[i], shortLink: x.shortLink || '', longLink: x.longLink || '', failCode: x.failCode || 0 }));
}

export function rupiah(n) {
  if (!Number.isFinite(n)) return '-';
  return 'Rp' + Math.round(n).toLocaleString('id-ID');
}

export function compact(n) {
  if (!Number.isFinite(n)) return '-';
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace('.', ',') + 'M';
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + 'jt';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.', ',') + 'rb';
  return String(Math.round(n));
}
