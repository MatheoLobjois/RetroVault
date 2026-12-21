// Synchronisation multi-appareils (Firebase, offre gratuite). Voir README pour obtenir ces valeurs.
// Laisser vide = mode local uniquement (tout reste dans le navigateur).
// Option recommandée : Supabase (base Postgres gratuite). URL + clé publique « publishable » (bouton Connect ou Settings > API Keys).
export const SUPABASE_CONFIG = {
  url: '',
  anonKey: ''
};

// Alternative : Firebase (utilisée seulement si SUPABASE_CONFIG est vide).
export const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};
