/**
 * CloudService - Comptes e-mail + synchronisation temps réel de la collection (Firebase Auth + Firestore).
 * users/{uid}/entries/{itemId} = { entry, catalogItem }
 * Désactivé automatiquement si js/config.js est vide.
 */
import { FIREBASE_CONFIG, SUPABASE_CONFIG } from '../config.js?v=12';
import { SupabaseCloudService } from './SupabaseCloudService.js?v=12';

const V = '10.12.2';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export class CloudService {
  constructor() {
    this.enabled = Boolean(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId);
    this.supportsSocial = false; // amis et partage : Supabase uniquement
    this.user = null;
  }

  async init() {
    if (!this.enabled) return;
    const [app, A, F] = await Promise.all([
      import(`${CDN}/firebase-app.js`), import(`${CDN}/firebase-auth.js`), import(`${CDN}/firebase-firestore.js`)
    ]);
    this.A = A; this.F = F;
    const fbApp = app.initializeApp(FIREBASE_CONFIG);
    this.auth = A.getAuth(fbApp);
    this.db = F.getFirestore(fbApp);
    await new Promise((resolve) => {
      const off = A.onAuthStateChanged(this.auth, (u) => { this.user = u; off(); resolve(); });
    });
  }

  async signUp(name, email, password) {
    const c = await this.A.createUserWithEmailAndPassword(this.auth, email, password);
    await this.A.updateProfile(c.user, { displayName: name });
    this.user = c.user;
    return c.user;
  }

  async signIn(email, password) {
    const c = await this.A.signInWithEmailAndPassword(this.auth, email, password);
    this.user = c.user;
    return c.user;
  }

  async signOut() {
    await this.A.signOut(this.auth);
    this.user = null;
  }

  #col() { return this.F.collection(this.db, 'users', this.user.uid, 'entries'); }

  async push(entry, catalogItem) {
    const item = catalogItem && { ...catalogItem, image: String(catalogItem.image || '').startsWith('data:') ? '' : catalogItem.image };
    const data = JSON.parse(JSON.stringify({ entry, catalogItem: item || null })); // retire les undefined
    await this.F.setDoc(this.F.doc(this.#col(), encodeURIComponent(entry.itemId)), data);
  }

  async remove(itemId) {
    await this.F.deleteDoc(this.F.doc(this.#col(), encodeURIComponent(itemId)));
  }

  /** Écoute en temps réel : cb(listeDesDocs). Retourne la fonction d'arrêt. */
  watch(cb, onError) {
    return this.F.onSnapshot(this.#col(), (snap) => cb({ docs: snap.docs.map((d) => d.data()), removed: [], full: true }), onError);
  }
}

/** Supabase si configuré (recommandé), sinon Firebase, sinon mode local. */
export function createCloud() {
  return SUPABASE_CONFIG.url ? new SupabaseCloudService() : new CloudService();
}
