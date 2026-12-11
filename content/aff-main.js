// Berjalan di "dunia" halaman affiliate.shopee.co.id (world: MAIN), supaya permintaan
// memakai fetch milik halaman yang menambahkan header keamanan Shopee.
(() => {
  if (window.__ckMain) return;
  window.__ckMain = true;
  window.addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.__ck !== 'req') return;
    try {
      const res = await window.fetch(d.url, { ...(d.init || {}), credentials: 'include' });
      const text = await res.text();
      window.postMessage({ __ck: 'res', id: d.id, ok: true, status: res.status, text, finalUrl: res.url }, location.origin);
    } catch (err) {
      window.postMessage({ __ck: 'res', id: d.id, ok: false, error: String((err && err.message) || err) }, location.origin);
    }
  });
})();
