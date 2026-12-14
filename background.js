import { checkItem, listOffers, shortLinks, AffError } from './lib/aff.js';
import { getSite, publicSites, productsMap, sendToWp, sendToSites, getPick, setPick, sitesByIds, WpError } from './lib/wp.js';

const CACHE_MS = 6 * 60 * 60 * 1000; // 6 jam
const GAP_MS = 500; // jeda antar pengecekan

chrome.action.onClicked.addListener(() => openApp());

function openApp(hash = '') {
  chrome.tabs.create({ url: chrome.runtime.getURL('app.html') + hash });
}

// Antrean agar pengecekan berjalan satu per satu.
let chain = Promise.resolve();
function enqueue(fn) {
  const p = chain.then(fn, fn);
  chain = p.then(() => new Promise((r) => setTimeout(r, GAP_MS)), () => new Promise((r) => setTimeout(r, GAP_MS)));
  return p;
}

async function getCached(itemId) {
  const key = 'c:' + itemId;
  const o = await chrome.storage.local.get(key);
  const v = o[key];
  if (v && Date.now() - v.t < CACHE_MS) return v.r;
  return null;
}
async function setCached(itemId, r) {
  await chrome.storage.local.set({ ['c:' + itemId]: { t: Date.now(), r } });
}

async function handleCheck({ itemId, name, force }) {
  if (!force) {
    const c = await getCached(itemId);
    if (c) return { ...c, cached: true };
  }
  const r = await enqueue(() => checkItem({ itemId, name }));
  await setCached(itemId, r);
  return r;
}

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case 'check':
          return send({ ok: true, data: await handleCheck(msg) });
        case 'peek': {
          const out = {};
          const keys = (msg.itemIds || []).map((i) => 'c:' + i);
          const o = keys.length ? await chrome.storage.local.get(keys) : {};
          for (const k of keys) if (o[k] && Date.now() - o[k].t < CACHE_MS) out[k.slice(2)] = o[k].r;
          return send({ ok: true, data: out });
        }
        case 'list':
          return send({ ok: true, data: await listOffers(msg) });
        case 'shortLinks':
          return send({ ok: true, data: await shortLinks(msg.urls, msg.subIds || []) });
        case 'wpSites':
          return send({ ok: true, data: await publicSites() });
        case 'wpMap':
          return send({ ok: true, data: await productsMap(!!msg.force) });
        case 'wpSend': {
          const site = await getSite(msg.siteId);
          return send({ ok: true, data: await sendToWp(site, msg.mode === 'queue' ? 'queue' : 'product', msg.items || []) });
        }
        case 'wpSendMany': {
          const ids = Array.isArray(msg.siteIds) && msg.siteIds.length ? msg.siteIds : await getPick();
          if (Array.isArray(msg.siteIds) && msg.siteIds.length) await setPick(msg.siteIds);
          const sites = await sitesByIds(ids);
          if (!sites.length) throw new WpError('Belum ada situs WordPress dipilih.', 'nosite');
          return send({ ok: true, data: await sendToSites(sites, msg.mode === 'queue' ? 'queue' : 'product', msg.items || []) });
        }
        case 'wpPick':
          return send({ ok: true, data: await getPick() });
        case 'openApp':
          openApp(msg.hash || '');
          return send({ ok: true });
        default:
          return send({ ok: false, error: 'Perintah tidak dikenal' });
      }
    } catch (e) {
      send({ ok: false, error: e.message || String(e), code: e instanceof AffError || e instanceof WpError ? e.code : 'error' });
    }
  })();
  return true;
});
