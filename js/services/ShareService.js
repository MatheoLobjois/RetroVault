/**
 * ShareService - Encodage/Décodage sans serveur de la liste de manquants dans le hash URL (#wishlist=...)
 * Idéal pour un hébergement 100% statique sur GitHub Pages.
 */
export class ShareService {
  static encodeWishlist(items, ownerName = 'Un ami') {
    const missing = items
      .filter((i) => i.status === 'missing')
      .map((i) => ({
        t: i.title,
        c: i.category,
        b: i.brand,
        p: i.platform,
        col: i.isCollector ? 1 : 0
      }));

    const payload = JSON.stringify({ o: ownerName, items: missing });
    const encoded = btoa(unescape(encodeURIComponent(payload)));
    const baseUrl = window.location.origin + window.location.pathname;
    return `${baseUrl}#wishlist=${encoded}`;
  }

  static parseSharedWishlistFromHash() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#wishlist=')) return null;
    try {
      const encoded = hash.slice('#wishlist='.length);
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json);
      return {
        ownerName: parsed.o || 'Un ami',
        items: (parsed.items || []).map((x, idx) => ({
          id: `shared-${idx}`,
          title: x.t,
          category: x.c || 'game',
          brand: x.b || 'Nintendo',
          platform: x.p || '',
          isCollector: Boolean(x.col),
          status: 'missing'
        }))
      };
    } catch {
      return null;
    }
  }
}
