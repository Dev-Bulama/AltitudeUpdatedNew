// Remembers a place: on the server for signed-in owners, else in this browser.
export function placeKeeper({ book, kind, token }) {
  const key = `place:${kind}:${book}`; let last = '';
  return {
    local: () => { try { return localStorage.getItem(key) || ''; } catch { return ''; } },
    save({ spot, percent, label }, leaving = false) {
      if (spot === last) return; last = spot;
      try { localStorage.setItem(key, spot); } catch { /* private window */ }
      if (!token) return; const body = new URLSearchParams({ _csrf: token, kind, spot, percent: String(percent), label });
      if (!leaving || !navigator.sendBeacon?.(`/progress/${book}`, body)) fetch(`/progress/${book}`, { method: 'POST', body, keepalive: true }).then((r) => { if (!r.ok) last = ''; }).catch(() => { last = ''; });
    },
  };
}
