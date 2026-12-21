/**
 * ShareService - Partage sans serveur de la wishlist d'un utilisateur via #wishlist=...
 */
export class ShareService {
  static encodeWishlist(mergedItems, ownerName = 'Un ami') {
    const missing = mergedItems
      .filter((i) => i.status === 'missing')
      .map((i) => ({
        t: i.title,
        c: i.category,
        b: i.brand,
        p: i.platform,
        col: i.isCollector ? 1 : 0,
        f: i.format || ''
      }));

    const payload = JSON.stringify({ o: ownerName, items: missing });
    const encoded = btoa(unescape(encodeURIComponent(payload)));
    const baseUrl = window.location.origin + window.location.pathname;
    return `${baseUrl}#wishlist=${encoded}`;
  }

  static parseSharedWishlistFromHash() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#wishlist=') || hash.length > 200000) return null;
    const str = (v, n) => String(v ?? '').slice(0, n);
    const CATS = ['game', 'console'];
    const BRANDS = ['Nintendo', 'Sega', 'Atari', 'Sony', 'Microsoft', 'Autre'];
    try {
      const encoded = hash.slice('#wishlist='.length);
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json);
      const raw = Array.isArray(parsed.items) ? parsed.items : [];
      return {
        ownerName: str(parsed.o || 'Un ami', 40),
        items: raw.filter((x) => x && typeof x === 'object' && x.t).slice(0, 500).map((x, idx) => ({
          id: `shared-${idx}`,
          itemId: `shared-${idx}`,
          title: str(x.t, 120),
          category: CATS.includes(x.c) ? x.c : 'game',
          brand: BRANDS.includes(x.b) ? x.b : 'Autre',
          platform: str(x.p, 60),
          isCollector: Boolean(x.col),
          format: ['loose', 'boxed', 'complete'].includes(x.f) ? x.f : '',
          status: 'missing'
        }))
      };
    } catch {
      return null;
    }
  }
}
