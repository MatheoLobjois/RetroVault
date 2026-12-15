/**
 * AuthService - Gestion multi-utilisateurs appuyée sur la BD interne IndexedDB (`users`)
 */
import { STORES } from './StorageService.js?v=3';

export class AuthService {
  constructor(storage) {
    this.storage = storage;
  }

  static async hashPin(pin) {
    if (!pin) return '';
    const enc = new TextEncoder().encode(String(pin));
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async ensureDefaultUsers() {
    const existing = await this.storage.getUsers();
    if (existing.length > 0) return existing;
    const defaultUser = {
      id: 'user-joueur-1',
      name: 'Joueur 1',
      pinHash: '',
      createdAt: new Date().toISOString()
    };
    await this.storage.saveUser(defaultUser);
    return [defaultUser];
  }

  getUsers() {
    return this.storage.getUsers();
  }

  async createUser(name, pin = '') {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Le nom utilisateur est requis.');
    const users = await this.getUsers();
    if (users.some((u) => u.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new Error("Ce nom d'utilisateur existe déjà.");
    }
    const user = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      pinHash: pin ? await AuthService.hashPin(pin) : '',
      createdAt: new Date().toISOString()
    };
    await this.storage.saveUser(user);
    return user;
  }

  async login(userId, pin = '') {
    const users = await this.getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) throw new Error('Utilisateur introuvable dans la base.');
    if (user.pinHash) {
      const hash = await AuthService.hashPin(pin);
      if (hash !== user.pinHash) {
        throw new Error('Code PIN incorrect.');
      }
    }
    return user;
  }
}
