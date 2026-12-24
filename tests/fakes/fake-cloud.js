/* Faux compte en ligne en mémoire pour tester l'interface « Amis » sans réseau. */
const people = {
  me: { uid: 'u-me', username: 'moi', name: 'Moi' },
  bob: { uid: 'u-bob', username: 'bob', name: 'Bob' }
};

export const state = {
  friendships: [{ friendship_id: 1, status: 'accepted', incoming: false, other_id: 'u-bob', username: 'bob', display_name: 'Bob' }],
  inbox: [{ id: 7, sender_username: 'bob', sender_name: 'Bob', message: 'Cherche <b>ça</b>', items: [{ t: 'Pokémon Y', p: 'Nintendo 3DS', col: 0 }], created_at: '2026-12-17T10:00:00Z', read_at: null }],
  sent: [], requests: [], pushed: []
};

globalThis.__fakeState = state; // lu par le test (le bundle a sa propre copie du module)

class FakeCloud {
  constructor() { this.enabled = true; this.supportsSocial = true; this.user = globalThis.__fakeLoggedOut ? null : { uid: people.me.uid, email: 'moi@x.io', displayName: 'Moi' }; }
  async init() {}
  async signIn() { this.user = { uid: people.me.uid, email: 'moi@x.io', displayName: 'Moi' }; return this.user; }
  async signUp() { return this.user; }
  async signOut() { this.user = null; }
  async push(entry) { state.pushed.push(entry.itemId); }
  async remove() {}
  watch() { return () => {}; }
  async myProfile() { return { username: people.me.username }; }
  async friendships() { return state.friendships; }
  async inbox() { return state.inbox; }
  async unreadCount() { return state.inbox.filter((m) => !m.read_at).length; }
  async markRead(id) { state.inbox.find((m) => m.id === Number(id)).read_at = 'now'; }
  async sendFriendRequest(u) { if (u === 'inconnu') throw new Error('Aucun utilisateur avec ce pseudo.'); state.requests.push(u); }
  async acceptFriend() {}
  async removeFriendship() {}
  async friendWishlist() { return globalThis.__bigWishlist ?? state.wishlist ?? [{ item_id: 'x', title: 'Zelda <i>Wii</i>', platform: 'Wii', is_collector: true }]; }
  async shareMissing(to, items, message) { state.sent.push({ to, n: items.length, message }); return items.length; }
}

export const createCloud = () => new FakeCloud();
