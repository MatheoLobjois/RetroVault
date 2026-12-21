/**
 * AuthService - Mode invité local : un seul profil technique qui sert d'ancrage aux données tant qu'on n'est pas
 * connecté. Les vrais comptes (création, mot de passe, amis) sont gérés en ligne par Supabase (SupabaseCloudService).
 */
export class AuthService {
  constructor(storage) {
    this.storage = storage;
  }

  async ensureDefaultUsers() {
    const existing = await this.storage.getUsers();
    if (existing.length > 0) return existing;
    const guest = { id: 'user-joueur-1', name: 'Invité', pinHash: '', createdAt: new Date().toISOString() };
    await this.storage.saveUser(guest);
    return [guest];
  }

  getUsers() {
    return this.storage.getUsers();
  }
}
