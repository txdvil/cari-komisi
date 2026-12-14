// Cari Komisi — label komisi affiliate di halaman shopee.co.id
(() => {
  if (window.__cariKomisi) return;
  window.__cariKomisi = true;

  const ID_RE = [/-i\.(\d+)\.(\d+)/, /\/product\/(\d+)\/(\d+)/];
  const results = new Map(); // itemId -> hasil cek
  const names = new Map(); // itemId -> nama produk
  let minRate = 0;
  let sites = null; // situs WordPress (tanpa kunci)
  let wpMap = {}; // itemId -> { siteId: 'product' | 'queue' }
  let wp = { itemId: '', name: '', msg: '', bad: false, busy: false };
  let pick = []; // situs tujuan yang dicentang (disimpan bersama halaman riset)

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
      `<button class="ck-btn ck-sm" data-act="copy" title="Salin link affiliate">🔗</button>` +
      (sites && sites.length ? `<button class="ck-btn ck-sm" data-act="wpq" title="Masukkan antrean WordPress (situs yang dicentang di panel)">+WP</button>` : '') +
      wpMarks(it.itemId);
  }

  // ---------- WordPress ----------
  function defSite() { return (sites || []).find((x) => x.def) || (sites || [])[0] || { id: '', name: '' }; }
  function shortSite(id) { return String(id).replace(/\.(com|id|net|org|co\.id)$/, ''); }
  function wpMarks(itemId) {
    const m = wpMap[itemId];
    if (!m) return '';
    return Object.entries(m).map(([sid, k]) => `<span class="ck-wpm${k === 'queue' ? ' ck-wpq' : ''}" title="${k === 'queue' ? 'Di antrean' : 'Sudah jadi produk di'} ${esc(sid)}">${k === 'queue' ? '⏳' : '✓'} ${esc(shortSite(sid))}</span>`).join('');
  }
  function shortName(title) {
    let t = String(title || '').replace(/[\[(【][^\])】]*[\])】]/g, ' ');
    t = t.split(/\s[|\/\-–—,]\s|[|,]/)[0];
    t = t.replace(/[^\p{L}\p{N}+.\-\/ ]/gu, ' ').replace(/\s+/g, ' ').trim();
    return t.split(' ').slice(0, 6).join(' ');
  }
  async function loadWp(force) {
    const r = await send({ type: 'wpSites' });
    sites = r.ok ? r.data : [];
    const pk = await send({ type: 'wpPick' });
    pick = pk.ok ? pk.data : [];
    if (sites.length) {
      const m = await send({ type: 'wpMap', force: !!force });
      if (m.ok) wpMap = m.data || {};
    }
    renderAll();
  }

  // Detail listing dari halaman produk (sama seperti bookmarklet di plugin).
  function scrapeDetail() {
    const d = { title: '', price: '', image: '', description: '', specs: '' };
    try {
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
        const j = JSON.parse(s.textContent);
        (Array.isArray(j) ? j : [j]).forEach((o) => {
          if (!o || o['@type'] !== 'Product') return;
          d.title = o.name || d.title;
          d.description = o.description || d.description;
          const im = Array.isArray(o.image) ? o.image[0] : o.image;
          d.image = im || d.image;
          const f = Array.isArray(o.offers) ? o.offers[0] : (o.offers || {});
          d.price = String(f.price || f.lowPrice || d.price || '');
        });
      });
    } catch { /* abaikan */ }
    const h = document.querySelector('h1');
    if (h && !d.title) d.title = h.innerText.trim();
    if (!d.image) { const og = document.querySelector('meta[property="og:image"]'); if (og) d.image = og.content; }
    const sec = (t) => {
      for (const e of document.querySelectorAll('h1,h2,h3,h4,div,span,section')) {
        if (e.childElementCount !== 0 || e.textContent.trim().toLowerCase() !== t) continue;
        let n = e;
        for (let u = 0; u < 3 && n; u++) {
          let x = '';
          for (let sib = n.nextElementSibling; sib; sib = sib.nextElementSibling) if (sib.tagName !== 'SCRIPT') x += sib.innerText + '\n';
          x = x.trim();
          if (x.length > 3) return x;
          n = n.parentElement;
        }
      }
      return '';
    };
    const de = sec('deskripsi produk');
    if (de.length > d.description.length) d.description = de;
    d.specs = sec('spesifikasi produk');
    if (!d.price) { const mm = document.body.innerText.match(/Rp ?[0-9][0-9.]{3,}/); if (mm) d.price = mm[0]; }
    if (/^\d+(\.\d+)?$/.test(d.price)) d.price = rp(Number(d.price));
    d.description = d.description.slice(0, 6000);
    d.specs = d.specs.slice(0, 3000);
    return d;
  }

  function productItem() {
    const ids = idsFromHref(location.pathname);
    const r = results.get(ids.itemId);
    const d = scrapeDetail();
    const base = r && r.found ? { ...r.item } : {
      itemId: ids.itemId, shopId: ids.shopId, name: d.title,
      url: `https://shopee.co.id/product/${ids.shopId}/${ids.itemId}`,
      image: d.image, priceText: d.price
    };
    if (!base.image) base.image = d.image;
    base.description = d.description;
    base.specs = d.specs;
    if (!base.price) base.priceText = d.price;
    return base;
  }

  // Kirim ke beberapa situs. Hasil: [{site, ok, error?, x?, admin?}]
  async function wpSend(mode, item, siteIds) {
    const r = await send({ type: 'wpSendMany', mode, siteIds, items: [item] });
    if (!r.ok) throw new Error(r.error);
    return r.data.map((res) => {
      const x = res.ok ? res.data.results[0] : null;
      const ok = res.ok && x && x.ok;
      if (ok) {
        const m = (wpMap[item.itemId] ||= {});
        if (mode === 'product' || !m[res.siteId]) m[res.siteId] = mode;
      }
      return { site: res.site, ok, error: res.ok ? (x && x.error) || '' : res.error, x, admin: res.ok ? res.data.admin : '' };
    });
  }
  function wpResultHtml(list, mode) {
    return list.map((r) => r.ok
      ? (mode === 'queue'
        ? `✓ ${esc(r.site)}: masuk antrean · <a href="${esc(r.admin)}" target="_blank">buka ↗</a>`
        : `✓ ${esc(r.site)}: ${r.x.status === 'updated' ? 'diperbarui' : 'disimpan'} <b>${esc(r.x.name)}</b> · <a href="${esc(r.x.edit)}" target="_blank">detail ↗</a>`)
      : `<span class="ck-err">✗ ${esc(r.site)}: ${esc(r.error || 'gagal')}</span>`).join('<br>');
  }

  async function queueCard(itemId) {
    const r = results.get(itemId);
    if (!r || !r.found) return;
    const names = sites.filter((x) => pick.includes(x.id)).map((x) => x.name).join(', ') || defSite().name;
    toast('Mengirim ke antrean ' + names + '…');
    try {
      const res = await wpSend('queue', r.item, pick);
      const bad = res.filter((x) => !x.ok);
      toast(bad.length ? bad.map((x) => x.site + ': ' + x.error).join(' · ') : 'Masuk antrean ' + names + '. Beri nama di WordPress: Shopee Linker → Cari Komisi.', !!bad.length);
    } catch (e) { toast(e.message, true); }
    renderAll();
  }

  function wpSection(id) {
    if (!sites) return '';
    if (!sites.length) return `<div class="ck-wp"><div class="ck-sub">Kirim ke WordPress</div><div class="ck-note">Belum ada situs terhubung. <a href="#" data-act="wpsetup">Hubungkan situs</a></div></div>`;
    if (wp.itemId !== id) {
      const h = document.querySelector('h1');
      wp = { itemId: id, name: shortName(names.get(id) || (h && h.innerText) || ''), msg: '', bad: false, busy: false };
    }
    return `<div class="ck-wp">
      <div class="ck-sub">Kirim ke WordPress ${wpMarks(id)}</div>
      <div class="ck-picks">${sites.map((x) => `<label class="ck-pick"><input type="checkbox" class="ck-wpsite" value="${esc(x.id)}" ${pick.includes(x.id) ? 'checked' : ''}> ${esc(shortSite(x.id))}</label>`).join('')}</div>
      <input class="ck-wpname" value="${esc(wp.name)}" placeholder="Nama produk | variasi">
      <div class="ck-row" style="margin:6px 0 0">
        <button class="ck-btn" data-act="wpsave" ${wp.busy ? 'disabled' : ''}>${wp.busy ? 'Mengirim…' : 'Simpan produk'}</button>
        <button class="ck-btn ck-sm" data-act="wpqueue" ${wp.busy ? 'disabled' : ''}>Antrean</button>
      </div>
      ${wp.msg ? `<div class="ck-note ${wp.bad ? 'ck-err' : 'ck-ok'}">${wp.msg}</div>` : '<div class="ck-note">Link affiliate dibuat otomatis dengan tag situs. Detail listing (spesifikasi, deskripsi, gambar) ikut terkirim.</div>'}
    </div>`;
  }

  async function wpFromPanel(mode) {
    if (wp.busy) return;
    if (mode === 'product' && !wp.name.trim()) { wp.msg = 'Isi nama produk dulu.'; wp.bad = true; return renderPanel(); }
    if (!pick.length) { wp.msg = 'Centang minimal satu situs.'; wp.bad = true; return renderPanel(); }
    const ae = document.activeElement;
    if (ae && panel.contains(ae)) ae.blur(); // supaya panel boleh dirender ulang
    wp.busy = true; wp.msg = ''; renderPanel();
    try {
      const item = { ...productItem(), keywords: wp.name.trim() };
      const res = await wpSend(mode, item, pick);
      wp.bad = res.every((x) => !x.ok);
      wp.msg = wpResultHtml(res, mode);
    } catch (e) {
      wp.bad = true; wp.msg = esc(e.message);
    }
    wp.busy = false;
    renderAll();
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
    else if (act === 'wpq' && id) queueCard(id);
    else if (act === 'wpsave') wpFromPanel('product');
    else if (act === 'wpqueue') wpFromPanel('queue');
    else if (act === 'wpsetup') send({ type: 'openApp', hash: '#wp' });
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
      panel.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.ck-wpname')) { e.preventDefault(); wpFromPanel('product'); } });
      panel.addEventListener('input', (e) => {
        if (e.target.matches('.ck-min')) { minRate = parseFloat(e.target.value) || 0; document.querySelectorAll('.ck-badge').forEach(renderBadge); }
        else if (e.target.matches('.ck-wpname')) wp.name = e.target.value;
        else if (e.target.matches('.ck-wpsite')) {
          const ids = [...panel.querySelectorAll('.ck-wpsite:checked')].map((x) => x.value);
          if (!ids.length) { e.target.checked = true; return; } // minimal satu situs
          pick = ids;
        }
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
    const ae = document.activeElement;
    if (ae && panel.contains(ae) && /^(INPUT|SELECT)$/.test(ae.tagName)) return; // jangan ganggu yang sedang mengetik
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
      ${panelFolded ? '' : `<div class="ck-body" data-item="${id}">${body}${wpSection(id)}</div>`}`;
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
  loadWp(false);
})();
