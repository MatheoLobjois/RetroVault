/**
 * AuthService - Profils locaux (IndexedDB). Le PIN est un simple verrou de confort entre profils d'un même
 * appareil (les données locales restent lisibles par qui contrôle le navigateur) : la vraie authentification
 * est celle du compte en ligne. Le PIN est quand même stocké salé + étiré (PBKDF2), jamais en clair.
 */
const ITERATIONS = 150000;
const MAX_FAILS = 5;
const LOCK_MS = 30000;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export class AuthService {
  constructor(storage) {
    this.storage = storage;
    this.fails = new Map(); // userId -> { count, lockedUntil }
  }

  static async #derive(pin, salt, iterations) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  }

  static async hashPin(pin) {
    if (!pin) return '';
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const bits = await AuthService.#derive(pin, salt, ITERATIONS);
    return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(bits)}`;
  }

  /** Accepte aussi l'ancien format (SHA-256 non salé) pour ne pas bloquer les profils existants. */
  static async verifyPin(pin, stored) {
    if (!stored) return true;
    if (stored.startsWith('pbkdf2$')) {
      const [, iter, salt, hash] = stored.split('$');
      const bits = await AuthService.#derive(pin, unb64(salt), Number(iter));
      return b64(bits) === hash;
    }
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(pin)));
    return Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, '0')).join('') === stored;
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
    const cleanName = String(name || '').trim().slice(0, 40);
    if (!cleanName) throw new Error('Le nom utilisateur est requis.');
    if (pin && !/^\d{4,12}$/.test(String(pin))) throw new Error('Le PIN doit contenir 4 à 12 chiffres.');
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
      const f = this.fails.get(userId) || { count: 0, lockedUntil: 0 };
      if (Date.now() < f.lockedUntil) throw new Error('Trop d\'essais : réessaie dans 30 secondes.');
      if (!(await AuthService.verifyPin(pin, user.pinHash))) {
        f.count += 1;
        if (f.count >= MAX_FAILS) { f.count = 0; f.lockedUntil = Date.now() + LOCK_MS; }
        this.fails.set(userId, f);
        throw new Error('Code PIN incorrect.');
      }
      this.fails.delete(userId);
      if (!user.pinHash.startsWith('pbkdf2$')) { // migration transparente de l'ancien format
        user.pinHash = await AuthService.hashPin(pin);
        await this.storage.saveUser(user);
      }
    }
    return user;
  }
}
