// Cari Komisi — label komisi affiliate di halaman shopee.co.id
(() => {
  if (window.__cariKomisi) return;
  window.__cariKomisi = true;

  const ID_RE = [/-i\.(\d+)\.(\d+)/, /\/product\/(\d+)\/(\d+)/];
  const results = new Map(); // itemId -> hasil cek
  const names = new Map(); // itemId -> nama produk
  let minRate = 0;

  const send = (msg) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: 'Ekstensi dimuat ulang. Refresh halaman ini.' });
        else resolve(r || { ok: false, error: 'Tidak ada balasan' });
      });
    } catch (e) { resolve({ ok: false, error: 'Ekstensi dimuat ulang. Refresh halaman ini.' }); }
  });

  const rp = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
  const pct = (n) => (Math.round(n * 100) / 100).toString().replace('.', ',') + '%';
  const tier = (r) => (r >= 10 ? 'ck-hi' : r >= 5 ? 'ck-mid' : 'ck-lo');

  function idsFromHref(href) {
    if (!href) return null;
    const path = href.split('?')[0];
    for (const re of ID_RE) { const m = path.match(re); if (m) return { shopId: m[1], itemId: m[2] }; }
    return null;
  }

  function cardName(a) {
    const img = a.querySelector('img[alt]');
    const alt = img && img.alt && img.alt.length > 8 ? img.alt : '';
    const lines = (a.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const longest = lines.sort((x, y) => y.length - x.length)[0] || '';
    return longest.length >= alt.length ? longest : alt;
  }

  function isProductPage() {
    return !!idsFromHref(location.pathname);
  }

  // ---------- Label di kartu produk ----------
  function badgeHtml(r) {
    if (!r) return '<button class="ck-btn" data-act="check">💰 Cek komisi</button>';
    if (r.loading) return '<span class="ck-wait">Mengecek…</span>';
    if (r.error) return `<span class="ck-err" title="${esc(r.error)}">Gagal</span><button class="ck-btn ck-sm" data-act="check">Ulang</button>`;
    if (!r.found) return '<span class="ck-none" title="Produk ini tidak muncul di Penawaran Produk affiliate (mungkin hanya komisi standar Shopee atau tidak ikut program).">Tidak ada di penawaran</span><button class="ck-btn ck-sm" data-act="recheck" title="Cek ulang">↻</button>';
    const it = r.item;
    return `<span class="ck-rate ${tier(it.rate)}">${pct(it.rate)}</span>` +
      `<span class="ck-rp">±${rp(it.komisi)}</span>` +
      (it.xtra ? '<span class="ck-tag" title="Komisi XTRA dari seller">XTRA</span>' : '') +
      (it.freeSample ? '<span class="ck-tag ck-tag2" title="Sampel gratis tersedia">Sampel</span>' : '') +
      `<button class="ck-btn ck-sm" data-act="copy" title="Salin link affiliate">🔗</button>`;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function renderBadge(el) {
    const id = el.dataset.item;
    const r = results.get(id);
    el.innerHTML = badgeHtml(r);
    const card = el.__card;
    if (card) {
      const dim = minRate > 0 && r && !r.loading && !r.error && (!r.found || r.item.rate < minRate);
      card.classList.toggle('ck-dim', !!dim);
    }
  }

  function renderAll() {
    document.querySelectorAll('.ck-badge').forEach(renderBadge);
    renderPanel();
  }

  async function check(itemId, force = false) {
    const prev = results.get(itemId);
    if (prev && prev.loading) return;
    results.set(itemId, { loading: true });
    renderAll();
    const r = await send({ type: 'check', itemId, name: names.get(itemId) || '', force });
    if (r.ok) results.set(itemId, r.data);
    else {
      results.set(itemId, { error: r.error });
      if (r.code === 'auth') { stopAll = true; toast(r.error, true); }
    }
    renderAll();
  }

  async function copyLink(itemId) {
    const r = results.get(itemId);
    if (!r || !r.found) return;
    let link = r.item.longLink || r.item.url;
    const s = await send({ type: 'shortLinks', urls: [r.item.url] });
    if (s.ok && s.data[0] && s.data[0].shortLink) link = s.data[0].shortLink;
    try { await navigator.clipboard.writeText(link); toast('Link affiliate disalin: ' + link); }
    catch { prompt('Salin link affiliate:', link); }
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('.ck-badge [data-act], .ck-panel [data-act]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const act = b.dataset.act;
    const holder = b.closest('[data-item]');
    const id = holder && holder.dataset.item;
    if (act === 'check' && id) check(id);
    else if (act === 'recheck' && id) check(id, true);
    else if (act === 'copy' && id) copyLink(id);
    else if (act === 'all') checkAll();
    else if (act === 'stop') { stopAll = true; renderPanel(); }
    else if (act === 'open') {
      const q = new URLSearchParams(location.search).get('keyword') || '';
      send({ type: 'openApp', hash: q ? '#q=' + encodeURIComponent(q) : '' });
    } else if (act === 'min') { /* ditangani oleh input */ }
    else if (act === 'fold') { panelFolded = !panelFolded; renderPanel(); }
  }, true);

  function scanCards() {
    if (isProductPage()) return;
    const anchors = document.querySelectorAll('a[href*="-i."], a[href*="/product/"]');
    const fresh = [];
    for (const a of anchors) {
      if (a.closest('.ck-panel')) continue;
      const ids = idsFromHref(a.getAttribute('href'));
      if (!ids) continue;
      if (!a.querySelector('img')) continue; // hanya kartu bergambar
      const parent = a.parentElement;
      if (!parent || parent.querySelector(':scope > .ck-badge')) continue;
      names.set(ids.itemId, cardName(a));
      const el = document.createElement('div');
      el.className = 'ck-badge';
      el.dataset.item = ids.itemId;
      el.__card = parent;
      parent.appendChild(el);
      renderBadge(el);
      fresh.push(ids.itemId);
    }
    if (fresh.length) peek(fresh);
    renderPanel();
  }

  async function peek(ids) {
    const need = ids.filter((i) => !results.has(i));
    if (!need.length) return;
    const r = await send({ type: 'peek', itemIds: need });
    if (r.ok) { for (const [k, v] of Object.entries(r.data)) results.set(k, v); renderAll(); }
  }

  // ---------- Cek semua ----------
  let running = false;
  let stopAll = false;
  async function checkAll() {
    if (running) return;
    running = true; stopAll = false;
    const ids = [...new Set([...document.querySelectorAll('.ck-badge')].map((e) => e.dataset.item))]
      .filter((i) => { const r = results.get(i); return !r || r.error; })
      .slice(0, 60);
    renderPanel();
    for (const id of ids) {
      if (stopAll) break;
      await check(id);
    }
    running = false;
    renderPanel();
  }

  // ---------- Panel mengambang ----------
  let panel;
  let panelFolded = false;
  function renderPanel() {
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'ck-panel';
      document.documentElement.appendChild(panel);
      panel.addEventListener('input', (e) => {
        if (e.target.matches('.ck-min')) { minRate = parseFloat(e.target.value) || 0; document.querySelectorAll('.ck-badge').forEach(renderBadge); }
      });
    }
    if (isProductPage()) return renderProductPanel();
    if (document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('ck-min')) return;

    const badges = [...document.querySelectorAll('.ck-badge')];
    const ids = [...new Set(badges.map((b) => b.dataset.item))];
    const done = ids.map((i) => results.get(i)).filter((r) => r && !r.loading && !r.error);
    const found = done.filter((r) => r.found).map((r) => r.item).sort((a, b) => b.komisi - a.komisi);
    const top = found.slice(0, 8);

    panel.innerHTML = `
      <div class="ck-head" data-act="fold"><b>💰 Cari Komisi</b><span>${panelFolded ? '▸' : '▾'}</span></div>
      ${panelFolded ? '' : `
      <div class="ck-body">
        <div class="ck-row">${ids.length} produk di halaman · ${done.length} dicek · ${found.length} ada komisi</div>
        <div class="ck-row">
          ${running ? '<button class="ck-btn" data-act="stop">Hentikan</button>' : `<button class="ck-btn" data-act="all">Cek semua (maks 60)</button>`}
          <label class="ck-lbl">Min <input class="ck-min" type="number" min="0" step="0.5" value="${minRate || ''}" placeholder="0">%</label>
        </div>
        ${top.length ? `<div class="ck-sub">Komisi Rp tertinggi di halaman ini</div><ol class="ck-top">${top.map((it) => `
          <li data-item="${it.itemId}"><a href="${esc(it.url)}" target="_blank" title="${esc(it.name)}">${esc(it.name.slice(0, 42))}</a>
          <span class="ck-rate ${tier(it.rate)}">${pct(it.rate)}</span> <b>${rp(it.komisi)}</b>
          <button class="ck-btn ck-sm" data-act="copy" title="Salin link">🔗</button></li>`).join('')}</ol>` : ''}
        <button class="ck-btn ck-wide" data-act="open">Buka riset keyword ini ↗</button>
      </div>`}`;
  }

  function renderProductPanel() {
    const ids = idsFromHref(location.pathname);
    const id = ids.itemId;
    if (!names.has(id)) {
      const h = document.querySelector('h1');
      names.set(id, (h && h.innerText) || document.title.replace(/\|.*$/, ''));
    }
    const r = results.get(id);
    let body = '';
    if (!r) body = '<button class="ck-btn ck-wide" data-act="check">Cek komisi produk ini</button>';
    else if (r.loading) body = '<div class="ck-row">Mengecek…</div>';
    else if (r.error) body = `<div class="ck-row ck-err">${esc(r.error)}</div><button class="ck-btn" data-act="check">Coba lagi</button>`;
    else if (!r.found) body = '<div class="ck-row">Tidak ditemukan di Penawaran Produk affiliate. Kemungkinan hanya komisi standar Shopee, atau produk tidak ikut program.</div><button class="ck-btn" data-act="recheck">Cek ulang</button>';
    else {
      const it = r.item;
      body = `
        <div class="ck-big"><span class="ck-rate ${tier(it.rate)}">${pct(it.rate)}</span> ±${rp(it.komisi)} <small>/ terjual</small></div>
        <div class="ck-grid">
          <span>Komisi seller</span><b>${pct(it.sellerRate)}</b>
          <span>Komisi default</span><b>${pct(it.defaultRate)}</b>
          <span>Harga</span><b>${rp(it.priceMin)}${it.priceMax > it.priceMin ? ' – ' + rp(it.priceMax) : ''}</b>
          <span>Terjual (perk.)</span><b>${it.sold.toLocaleString('id-ID')}</b>
          <span>Potensi*</span><b>${rp(it.potensi)}</b>
          <span>Sampel gratis</span><b>${it.freeSample ? 'Ada' : 'Tidak'}</b>
        </div>
        <button class="ck-btn ck-wide" data-act="copy">🔗 Salin link affiliate</button>
        <div class="ck-note">*komisi × angka terjual dari Shopee. ${r.cached ? 'Dari cache. ' : ''}<a href="#" data-act="recheck">Cek ulang</a></div>`;
    }
    panel.innerHTML = `
      <div class="ck-head" data-act="fold"><b>💰 Cari Komisi</b><span>${panelFolded ? '▸' : '▾'}</span></div>
      ${panelFolded ? '' : `<div class="ck-body" data-item="${id}">${body}</div>`}`;
    if (!r) peek([id]);
  }

  // ---------- Toast ----------
  function toast(text, bad) {
    const t = document.createElement('div');
    t.className = 'ck-toast' + (bad ? ' ck-toast-bad' : '');
    t.textContent = text;
    document.documentElement.appendChild(t);
    setTimeout(() => t.remove(), bad ? 7000 : 3500);
  }

  // ---------- Pantau perubahan halaman (Shopee = SPA) ----------
  let timer;
  let lastUrl = location.href;
  const ours = (n) => {
    const el = n.nodeType === 1 ? n : n.parentElement;
    return !!(el && el.closest && el.closest('.ck-panel, .ck-badge, .ck-toast'));
  };
  const mo = new MutationObserver((records) => {
    const urlChanged = location.href !== lastUrl;
    if (urlChanged) { lastUrl = location.href; minRate = 0; }
    if (!urlChanged && records.every((r) => ours(r.target) || [...r.addedNodes, ...r.removedNodes].every((n) => n.nodeType === 1 && n.classList && (n.classList.contains('ck-badge') || n.classList.contains('ck-panel') || n.classList.contains('ck-toast'))))) return;
    clearTimeout(timer);
    timer = setTimeout(() => { scanCards(); renderPanel(); }, 700);
  });
  mo.observe(document.body, { childList: true, subtree: true });
  scanCards();
  renderPanel();
})();
