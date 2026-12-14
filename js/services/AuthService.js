/**
 * AuthService - Gestion multi-utilisateurs avec connexion (profil + code PIN optionnel)
 * Chaque utilisateur dispose de son propre espace isolé dans IndexedDB.
 */
const USERS_KEY = 'retrovault_users_v1';
const ACTIVE_USER_KEY = 'retrovault_active_user_v1';

export class AuthService {
  static async hashPin(pin) {
    if (!pin) return '';
    const enc = new TextEncoder().encode(String(pin));
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  static getUsers() {
    try {
      const users = JSON.parse(localStorage.getItem(USERS_KEY));
      if (Array.isArray(users) && users.length > 0) return users;
    } catch {}
    const defaultUsers = [{ id: 'user-default', name: 'Joueur 1', pinHash: '' }];
    localStorage.setItem(USERS_KEY, JSON.stringify(defaultUsers));
    return defaultUsers;
  }

  static saveUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }

  static getActiveUserId() {
    const users = this.getUsers();
    const savedId = localStorage.getItem(ACTIVE_USER_KEY);
    if (savedId && users.some((u) => u.id === savedId)) return savedId;
    return users[0].id;
  }

  static setActiveUserId(userId) {
    localStorage.setItem(ACTIVE_USER_KEY, userId);
  }

  static async createUser(name, pin = '') {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Le nom utilisateur est requis.');
    const users = this.getUsers();
    const pinHash = pin ? await this.hashPin(pin) : '';
    const newUser = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      pinHash
    };
    users.push(newUser);
    this.saveUsers(users);
    this.setActiveUserId(newUser.id);
    return newUser;
  }

  static async verifyAndLogin(userId, pin = '') {
    const users = this.getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) throw new Error('Utilisateur introuvable.');
    if (user.pinHash) {
      const enteredHash = await this.hashPin(pin);
      if (enteredHash !== user.pinHash) {
        throw new Error('Code PIN incorrect.');
      }
    }
    this.setActiveUserId(user.id);
    return user;
  }
}
