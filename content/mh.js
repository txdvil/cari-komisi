// Cari Komisi — kirim harga pasaran Shopee (bekas) ke Mercari Hunt (mercari.gwigwi.com).
// Hanya aktif di halaman hasil pencarian shopee.co.id. Data diambil dari kartu yang terlihat di layar,
// lalu dikirim dari halaman ini (origin shopee.co.id) ke /api/shopee-market dengan token extension.
(() => {
  if (window.__ckMercariHunt) return;
  window.__ckMercariHunt = true;

  const DEF_URL = 'https://mercari.gwigwi.com';
  const ID_RE = [/-i\.(\d+)\.(\d+)/, /\/product\/(\d+)\/(\d+)/];
  const store = chrome.storage.local;

  // Kata yang menandakan bukan kaset fisik bekas.
  const NOT_CART = /\b(digital|voucher|e-?shop|eshop|akun|account|kode|code|redeem|dlc|amiibo|case|casing|pouch|tas|bag|cover|skin|tempered|anti ?gores|charger|dock|joy-?con|joycon|controller|stik|stick|grip|holder|rak|stand|console|konsol|oled|lite\b|unit|mesin|figure|figur|poster|kartu amiibo|strap|kabel|cable|headset|sd ?card|memory|rental|sewa|isi ?game|install|jasa|virtual|cfw|hack|mod|emulator|beli ?\d+ ?gratis|sd ?kartu|flashcard|r4)\b/i;
  // Kaset Nintendo Switch 2 (termasuk "Nintendo Switch 2 Edition"). "Switch 2" di judul game seperti "Splatoon 2" tidak cocok
  // karena harus menempel pada kata switch/NS.
  const SW2_RE = /(switch\s?-?\s?2(?![0-9])|\bns\s?2\b|\bnsw\s?2\b|\bns2\b|\bs2e\b|switch2|スイッチ\s?2)/i;
  // Kemasan dari nama listing.
  const LOOSE_RE = /\b(no ?box|nobox|tanpa ?box|tanpa ?dus|cart(ridge)? ?only|kaset ?only|kaset ?saja|loose|chip ?only)\b/i;
  const BOX_RE = /\b(full ?set|fullset|box ?lengkap|lengkap ?(dengan|dgn|box|dus)|with ?box|w\/ ?box|dus ?lengkap|complete|cib|ada ?box|plus ?box|\+ ?box|box ?ori|case ?ori)\b/i;
  function packOf(name) {
    if (LOOSE_RE.test(name)) return 'kaset';
    if (BOX_RE.test(name)) return 'box';
    return '';
  }
  const NEW_RE = /\b(segel|sealed|bnib|brand ?new|new ?seal|masih segel|baru)\b/i; // 'new' saja tidak dipakai (New Pokemon Snap, New Super Mario)
  const USED_RE = /\b(bekas|second|seken|2nd|preloved|pre-?owned|used|ex ?pemakaian|no ?box|nobox|cart(ridge)? ?only|kaset ?only|loose)\b/i;

  let state = {
    open: false, busy: false, msg: '', bad: false,
    titleId: '', keyword: '', items: [], checked: new Set(),
    token: '', base: DEF_URL, showCfg: false,
    platform: 'switch1', // 'switch1' | 'switch2'
    onlyUsed: true, // hanya listing yang jelas bekas
    pack: 'kaset', // 'kaset' | 'box' — format yang sedang dicari pasarannya
  };

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rp = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');

  function isSearchPage() {
    return location.pathname.startsWith('/search') || new URLSearchParams(location.search).has('keyword');
  }

  // mh_title dari URL (Shopee bisa menghapus parameter saat navigasi, jadi disimpan per tab).
  function readPackParam() {
    const p = new URLSearchParams(location.search).get('mh_pack');
    if (p === 'box' || p === 'kaset') { sessionStorage.setItem('ck_mh_pack', p); return p; }
    return sessionStorage.getItem('ck_mh_pack') || 'kaset';
  }
  function readTitleParam() {
    const p = new URLSearchParams(location.search);
    const t = p.get('mh_title');
    if (t) { sessionStorage.setItem('ck_mh_title', t); return t; }
    return sessionStorage.getItem('ck_mh_title') || '';
  }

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
    const longest = lines.slice().sort((x, y) => y.length - x.length)[0] || '';
    return longest.length >= alt.length ? longest : alt;
  }

  function parsePrice(text) {
    // Ambil harga pertama "Rp123.456" (rentang → harga terendah). Format Shopee kadang "Rp" dan angka di elemen terpisah.
    const t = text.replace(/\s+/g, ' ');
    const m = t.match(/Rp\s?(\d{1,3}(?:\.\d{3})+|\d{3,})/);
    if (!m) return 0;
    return Number(m[1].replace(/\./g, '')) || 0;
  }

  function parseSold(text) {
    const m = text.replace(/\s+/g, ' ').match(/([0-9]+(?:[.,][0-9]+)?)\s*(rb|RB|k|K|jt|JT)?\+?\s*terjual/);
    if (!m) return 0;
    let n = Number(m[1].replace(',', '.'));
    const u = (m[2] || '').toLowerCase();
    if (u === 'rb' || u === 'k') n *= 1000;
    if (u === 'jt') n *= 1000000;
    return Math.round(n);
  }

  // Kata penting dari keyword pencarian (judul). Listing yang namanya tidak memuat SEMUA kata ini = judul lain.
  const STOP = new Set(['kaset','switch','nintendo','game','games','cartridge','cart','bekas','second','ns','fisik','original','ori','for','the','of','and','dan','nsw','jepang','japan','jp','eng','english']);
  const norm = (s) => String(s || '').normalize('NFKC').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  function keyTokens(keyword) {
    return String(keyword || '').normalize('NFKC').toLowerCase().split(/\s+/).map(norm).filter((t) => t && !STOP.has(t));
  }
  function matchesTitle(name, tokens) {
    if (!tokens.length) return true;
    const n = norm(name);
    return tokens.every((t) => n.includes(t));
  }

  // Filter "Kondisi → Bekas" di sidebar Shopee. Dicari dari teks, karena nama class Shopee sering berubah.
  function bekasFilterEl() {
    for (const el of document.querySelectorAll('label, [role="checkbox"], div, span')) {
      if (el.closest('.mh-panel, .ck-panel')) continue;
      if (el.childElementCount > 3) continue;
      if ((el.textContent || '').trim() !== 'Bekas') continue;
      return el.closest('label, [role="checkbox"]') || el.parentElement || el;
    }
    return null;
  }
  function bekasFilterOn() {
    const u = location.search.toLowerCase();
    if (/(condition|kondisi)[^&]*=(?:[^&]*)(used|bekas|2)/.test(u)) return true;
    const el = bekasFilterEl();
    if (!el) return false;
    const box = el.querySelector('input[type="checkbox"]');
    if (box) return box.checked;
    const aria = el.getAttribute('aria-checked') || (el.querySelector('[aria-checked]') || {}).getAttribute?.('aria-checked');
    if (aria) return aria === 'true';
    return /checked|selected|active/i.test((el.className || '') + ' ' + ((el.querySelector('[class]') || {}).className || ''));
  }

  function condOf(name) {
    if (USED_RE.test(name)) return 'bekas';
    if (NEW_RE.test(name)) return 'baru';
    return '';
  }

  function collect() {
    const seen = new Map();
    const tokens = keyTokens(new URLSearchParams(location.search).get('keyword') || state.keyword);
    state.filterBekas = bekasFilterOn();
    for (const a of document.querySelectorAll('a[href*="-i."], a[href*="/product/"]')) {
      if (a.closest('.ck-panel, .mh-panel')) continue;
      if (!a.querySelector('img')) continue;
      const ids = idsFromHref(a.getAttribute('href'));
      if (!ids || seen.has(ids.itemId)) continue;
      const card = a.closest('li') || a.parentElement || a;
      const text = (card.innerText || a.innerText || '');
      const name = cardName(a);
      const price = parsePrice(text);
      if (!name || !price) continue;
      let condition = condOf(name);
      if (!condition && state.filterBekas) condition = 'bekas';
      const sw = SW2_RE.test(name) ? 'switch2' : 'switch1';
      const pk = packOf(name);
      const excluded = NOT_CART.test(name) ? 'bukan kaset' : condition === 'baru' ? 'baru/segel'
        : state.onlyUsed && condition !== 'bekas' ? 'kondisi tidak disebut'
        : sw !== state.platform ? (sw === 'switch2' ? 'Switch 2' : 'bukan Switch 2')
          : state.pack === 'box' && pk !== 'box' ? (pk === 'kaset' ? 'kaset saja' : 'box tidak disebut')
          : state.pack === 'kaset' && pk === 'box' ? 'ada box'
          : !matchesTitle(name, tokens) ? 'judul lain' : '';
      seen.set(ids.itemId, {
        el: card,
        sw,
        pk,
        no: seen.size + 1,
        id: ids.itemId,
        name: name.slice(0, 200),
        price_rp: price,
        sold: parseSold(text),
        shop: ids.shopId,
        url: `https://shopee.co.id/product/${ids.shopId}/${ids.itemId}`,
        condition,
        excluded,
      });
    }
    return [...seen.values()];
  }

  async function loadCfg() {
    const o = await store.get(['mh_token', 'mh_base', 'mh_platform', 'mh_only_used']);
    state.onlyUsed = o.mh_only_used !== false;
    state.platform = o.mh_platform === 'switch2' ? 'switch2' : 'switch1';
    state.token = o.mh_token || '';
    state.base = (o.mh_base || DEF_URL).replace(/\/+$/, '');
  }

  function scan() {
    const prevItems = new Set(state.items.map((x) => x.id));
    const prevChecked = state.checked;
    state.items = collect();
    // Pilihan manual dipertahankan saat baca ulang; listing baru memakai pilihan otomatis.
    state.checked = new Set(state.items.filter((x) => (prevItems.has(x.id) ? prevChecked.has(x.id) : !x.excluded)).map((x) => x.id));
    paintCards();
    state.titleId = state.titleId || readTitleParam();
    if (!state.keyword) state.keyword = new URLSearchParams(location.search).get('keyword') || '';
    state.msg = ''; state.bad = false;
    render();
  }

  async function sendData() {
    if (state.busy) return;
    if (!state.token) { state.showCfg = true; state.msg = 'Isi token extension dari Mercari Hunt dulu.'; state.bad = true; return render(); }
    const items = state.items.filter((x) => state.checked.has(x.id));
    if (items.length < 3) { state.msg = 'Pilih minimal 3 listing supaya pasarannya masuk akal.'; state.bad = true; return render(); }
    if (!state.titleId && !state.keyword.trim()) { state.msg = 'Isi ID judul (mh_title) atau keyword judul.'; state.bad = true; return render(); }
    state.busy = true; state.msg = 'Mengirim…'; state.bad = false; render();
    const body = {
      ...(state.titleId ? { title_id: state.titleId } : { keyword: state.keyword.trim() }),
      platform: state.platform,
      packaging: state.pack,
      captured_at: new Date().toISOString(),
      source_url: location.href,
      items: items.map(({ name, price_rp, sold, shop, url, condition }) => ({ name, price_rp, sold, shop, url, condition })),
    };
    try {
      const res = await fetch(state.base + '/api/shopee-market', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.token },
        body: JSON.stringify(body),
      });
      let j = {};
      try { j = await res.json(); } catch { /* bukan JSON */ }
      if (!res.ok) {
        const why = j.error || j.detail || j.message || res.statusText;
        state.bad = true;
        state.msg = res.status === 401 ? 'Token salah atau sudah tidak berlaku. Buat token baru di Mercari Hunt.'
          : res.status === 422 ? 'Judul tidak dikenali / ambigu: ' + esc(why) + '. Buka lewat tombol "Cek pasaran Shopee" di Mercari Hunt supaya ID judul ikut.'
            : 'Gagal (' + res.status + '): ' + esc(why);
      } else {
        const d = j.data || j.market || j;
        const med = d.market_median ?? d.median;
        const p25 = d.market_p25 ?? d.p25;
        const n = d.n ?? items.length;
        state.msg = `Terkirim ${n} listing` + (med ? ` · median ${rp(med)}` : '') + (p25 ? ` · p25 ${rp(p25)}` : '') +
          ` · <a href="${esc(state.base)}/" target="_blank">buka Mercari Hunt ↗</a>`;
      }
    } catch (e) {
      state.bad = true;
      state.msg = 'Tidak bisa menghubungi Mercari Hunt: ' + esc(e.message || e);
    }
    state.busy = false;
    render();
  }

  // ---------- Kotak pilihan di kartu Shopee ----------
  function paintCards() {
    document.querySelectorAll('.mh-chip').forEach((c) => { if (!state.open) c.remove(); });
    if (!state.open) return;
    for (const it of state.items) {
      const el = it.el;
      if (!el || !el.isConnected) continue;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      let chip = el.querySelector(':scope > .mh-chip');
      if (!chip) {
        chip = document.createElement('button');
        chip.className = 'mh-chip';
        chip.dataset.chip = it.id;
        el.appendChild(chip);
      }
      const on = state.checked.has(it.id);
      chip.className = 'mh-chip' + (on ? ' mh-on' : '') + (it.excluded ? ' mh-exc' : '');
      chip.textContent = (on ? '☑' : '☐') + ' #' + it.no;
      chip.title = (on ? 'Dihitung' : 'Tidak dihitung') + ' dalam pasaran' + (it.excluded ? ' (' + it.excluded + ')' : '') + ' — klik untuk mengubah';
      el.classList.toggle('mh-card-off', !on);
    }
  }
  document.addEventListener('click', (e) => {
    const chip = e.target.closest && e.target.closest('.mh-chip');
    if (!chip) return;
    e.preventDefault(); e.stopPropagation();
    const id = chip.dataset.chip;
    if (state.checked.has(id)) state.checked.delete(id); else state.checked.add(id);
    paintCards();
    render();
    const row = panel && panel.querySelector(`[data-row="${id}"]`);
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, true);

  // ---------- Panel ----------
  let panel;
  function render() {
    if (!isSearchPage()) { if (panel) panel.style.display = 'none'; return; }
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'mh-panel';
      document.documentElement.appendChild(panel);
      panel.addEventListener('click', onClick, true);
      panel.addEventListener('input', onInput);
    }
    panel.style.display = '';
    const ae = document.activeElement;
    if (ae && panel.contains(ae) && ae.tagName === 'INPUT' && ae.type !== 'checkbox') return; // jangan ganggu yang mengetik

    if (!state.open) {
      panel.innerHTML = `<button class="mh-fab" data-mh="open" title="Kirim harga pasaran ke Mercari Hunt">🎮 Kirim harga ke Mercari Hunt</button>`;
      return;
    }
    const sel = state.items.filter((x) => state.checked.has(x.id));
    const prices = sel.map((x) => x.price_rp).sort((a, b) => a - b);
    const med = prices.length ? prices[Math.floor((prices.length - 1) / 2)] : 0;
    panel.innerHTML = `
      <div class="mh-head"><b>🎮 Pasaran Shopee → Mercari Hunt</b><button class="mh-x" data-mh="close" title="Tutup">✕</button></div>
      <div class="mh-body">
        <div class="mh-row">
          <label>ID judul <input class="mh-in" data-f="titleId" value="${esc(state.titleId)}" placeholder="dari tombol di Mercari Hunt"></label>
        </div>
        ${state.titleId ? '' : `<div class="mh-row"><label>atau keyword judul <input class="mh-in" data-f="keyword" value="${esc(state.keyword)}"></label></div>`}
        <div class="mh-row mh-plat">Kaset:
          <label><input type="radio" name="mh-plat" value="switch1" ${state.platform === 'switch1' ? 'checked' : ''}> Switch 1</label>
          <label><input type="radio" name="mh-plat" value="switch2" ${state.platform === 'switch2' ? 'checked' : ''}> Switch 2</label>
        </div>
        <div class="mh-row mh-plat">Format:
          <label><input type="radio" name="mh-pack" value="kaset" ${state.pack === 'kaset' ? 'checked' : ''}> Kaset saja</label>
          <label><input type="radio" name="mh-pack" value="box" ${state.pack === 'box' ? 'checked' : ''}> Box lengkap</label>
        </div>
        <div class="mh-row mh-used">
          <label><input type="checkbox" data-f="onlyUsed" ${state.onlyUsed ? 'checked' : ''}> Hanya bekas</label>
          ${state.filterBekas ? '<span class="mh-ok">✓ filter Shopee "Bekas" aktif</span>'
            : '<button class="mh-btn mh-sm" data-mh="bekas" title="Centang Kondisi → Bekas di filter kiri Shopee">Pakai filter Bekas Shopee</button>'}
        </div>
        ${state.onlyUsed && !state.filterBekas ? '<div class="mh-note">Tanpa filter "Bekas" Shopee, hanya listing yang menyebut bekas/second/preloved/no box di namanya yang dihitung.</div>' : ''}
        <div class="mh-row mh-sum">${state.items.length} listing terbaca · ${sel.length} dipilih${med ? ' · median ' + rp(med) : ''}
          <button class="mh-btn mh-sm" data-mh="scan" title="Baca ulang kartu di layar (scroll dulu untuk memuat lebih banyak)">↻ Baca ulang</button></div>
        <div class="mh-list">${state.items.length ? state.items.map((x) => `
          <label class="mh-item${x.excluded ? ' mh-ex' : ''}" data-row="${x.id}">
            <input type="checkbox" data-id="${x.id}" ${state.checked.has(x.id) ? 'checked' : ''}>
            <span class="mh-p"><button class="mh-no" data-mh="goto" data-goto="${x.id}" title="Tunjukkan di halaman">#${x.no}</button> ${rp(x.price_rp)}</span>
            <span class="mh-n" title="${esc(x.name)}">${esc(x.name)}</span>
            <span class="mh-t">${x.sw === 'switch2' ? '<b class="mh-s2">Switch 2</b> · ' : ''}${x.pk ? (x.pk === 'box' ? '📦 box · ' : 'kaset saja · ') : ''}${x.sold ? x.sold.toLocaleString('id-ID') + ' terjual' : ''}${x.condition ? ' · ' + x.condition : ''}${x.excluded ? ' · ' + x.excluded : ''}</span>
          </label>`).join('') : '<div class="mh-note">Belum ada kartu terbaca. Tunggu hasil muncul / scroll, lalu ↻ Baca ulang.</div>'}</div>
        <div class="mh-note">Centang/hapus centang juga bisa langsung di kartu Shopee (kotak <b>#nomor</b> di pojok kiri atas kartu). Klik <b>#nomor</b> di daftar untuk menggulir ke kartunya.</div>
        <div class="mh-note">Semua yang dicentang dihitung sebagai pasaran judul ini. Listing judul lain, digital/aksesori, dan baru/segel otomatis tidak dicentang — periksa sisanya.</div>
        <button class="mh-btn mh-wide" data-mh="send" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Mengirim…' : `Kirim ${sel.length} harga (${state.pack === 'box' ? 'box' : 'kaset'}) ke Mercari Hunt`}</button>
        ${state.msg ? `<div class="mh-note ${state.bad ? 'mh-err' : 'mh-ok'}">${state.msg}</div>` : ''}
        <div class="mh-cfgline"><a href="#" data-mh="cfg">${state.showCfg ? 'Tutup pengaturan' : 'Pengaturan'}</a>${state.token ? ' · token tersimpan' : ' · <b class="mh-err">token belum diisi</b>'}</div>
        ${state.showCfg ? `<div class="mh-cfg">
          <label>Alamat Mercari Hunt <input class="mh-in" data-f="base" value="${esc(state.base)}"></label>
          <label>Token extension <input class="mh-in" data-f="token" type="password" value="${esc(state.token)}" placeholder="Mercari Hunt → Dibeli → Pengaturan → Token extension Shopee"></label>
          <button class="mh-btn mh-sm" data-mh="savecfg">Simpan</button>
        </div>` : ''}
      </div>`;
  }

  async function onClick(e) {
    const b = e.target.closest('[data-mh]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const act = b.dataset.mh;
    if (act === 'open') { state.open = true; await loadCfg(); scan(); }
    else if (act === 'close') { state.open = false; paintCards(); document.querySelectorAll('.mh-card-off').forEach((c) => c.classList.remove('mh-card-off')); render(); }
    else if (act === 'scan') scan();
    else if (act === 'bekas') {
      const el = bekasFilterEl();
      if (!el) { state.msg = 'Filter "Bekas" tidak ditemukan di halaman. Centang manual: filter kiri → Kondisi → Bekas, lalu ↻ Baca ulang.'; state.bad = true; return render(); }
      el.scrollIntoView({ block: 'center' });
      (el.querySelector('input,[role="checkbox"]') || el).click();
      state.msg = 'Filter Bekas diterapkan, menunggu hasil…'; state.bad = false; render();
      setTimeout(() => { state.items = []; state.checked = new Set(); scan(); }, 3000);
    }
    else if (act === 'goto') {
      const it = state.items.find((x) => x.id === b.dataset.goto);
      if (it && it.el && it.el.isConnected) {
        it.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        it.el.classList.add('mh-flash'); setTimeout(() => it.el.classList.remove('mh-flash'), 1600);
      } else { state.msg = 'Kartu tidak ada di layar lagi. Klik ↻ Baca ulang.'; state.bad = true; render(); }
    }
    else if (act === 'send') sendData();
    else if (act === 'cfg') { state.showCfg = !state.showCfg; render(); }
    else if (act === 'savecfg') {
      const base = (panel.querySelector('[data-f="base"]').value || DEF_URL).trim().replace(/\/+$/, '');
      const token = panel.querySelector('[data-f="token"]').value.trim();
      if (!/^https:\/\//.test(base)) { state.msg = 'Alamat harus diawali https://'; state.bad = true; return render(); }
      await store.set({ mh_base: base, mh_token: token });
      state.base = base; state.token = token; state.showCfg = false;
      state.msg = 'Pengaturan disimpan.'; state.bad = false;
      document.activeElement && document.activeElement.blur();
      render();
    }
  }

  function onInput(e) {
    const t = e.target;
    if (t.name === 'mh-pack') {
      state.pack = t.value === 'box' ? 'box' : 'kaset';
      sessionStorage.setItem('ck_mh_pack', state.pack);
      state.items = []; state.checked = new Set();
      scan();
      return;
    }
    if (t.name === 'mh-plat') {
      state.platform = t.value === 'switch2' ? 'switch2' : 'switch1';
      store.set({ mh_platform: state.platform });
      state.items = []; state.checked = new Set(); // pilihan otomatis dihitung ulang untuk platform baru
      scan();
      return;
    }
    if (t.type === 'checkbox' && t.dataset.id) {
      if (t.checked) state.checked.add(t.dataset.id); else state.checked.delete(t.dataset.id);
      paintCards();
      const sum = panel.querySelector('.mh-sum');
      const btn = panel.querySelector('[data-mh="send"]');
      const n = state.checked.size;
      if (btn && !state.busy) btn.textContent = `Kirim ${n} harga (${state.pack === "box" ? "box" : "kaset"}) ke Mercari Hunt`;
      if (sum && sum.firstChild && sum.firstChild.nodeType === 3) sum.firstChild.textContent = `${state.items.length} listing terbaca · ${n} dipilih `;
      return;
    }
    const f = t.dataset.f;
    if (f === 'onlyUsed') {
      state.onlyUsed = t.checked; store.set({ mh_only_used: t.checked });
      state.items = []; state.checked = new Set(); scan(); return;
    }
    if (f === 'titleId') state.titleId = t.value.trim();
    else if (f === 'keyword') state.keyword = t.value;
  }

  // Shopee = SPA: tampilkan/sembunyikan saat URL berganti.
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    const t = new URLSearchParams(location.search).get('mh_title');
    if (t) { state.titleId = t; sessionStorage.setItem('ck_mh_title', t); }
    const pkp = new URLSearchParams(location.search).get('mh_pack');
    if (pkp === 'box' || pkp === 'kaset') { state.pack = pkp; sessionStorage.setItem('ck_mh_pack', pkp); }
    state.keyword = new URLSearchParams(location.search).get('keyword') || state.keyword;
    if (state.open) setTimeout(scan, 1500); else render();
  }, 1000);

  state.titleId = readTitleParam();
  state.pack = readPackParam();
  // Buka otomatis kalau datang dari tombol "Cek pasaran Shopee" di Mercari Hunt.
  if (new URLSearchParams(location.search).get('mh_title')) {
    state.open = true;
    loadCfg().then(() => setTimeout(scan, 2500));
  } else {
    render();
  }
})();
