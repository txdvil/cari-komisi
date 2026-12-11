// Berjalan di affiliate.shopee.co.id (dunia terisolasi). Menerima permintaan dari ekstensi
// dan meneruskannya ke aff-main.js, yang menjalankan fetch milik halaman Shopee.
(() => {
  const pending = new Map();
  let seq = 0;

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__ck !== 'res' || !pending.has(d.id)) return;
    const cb = pending.get(d.id);
    pending.delete(d.id);
    cb(d);
  });

  function viaPage(url, init) {
    return new Promise((resolve) => {
      const id = 'ck' + Date.now() + '_' + (++seq);
      const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'Waktu habis menunggu halaman affiliate' }); }, 30000);
      pending.set(id, (d) => { clearTimeout(t); resolve(d); });
      window.postMessage({ __ck: 'req', id, url, init }, location.origin);
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (!msg) return;
    if (msg.type === 'affPing') { send({ ok: document.readyState !== 'loading' }); return; }
    if (msg.type !== 'affFetch') return;
    viaPage(msg.url, msg.init).then((r) => send({ ok: !!r.ok, status: r.status, text: r.text, finalUrl: r.finalUrl, error: r.error }));
    return true;
  });
})();
