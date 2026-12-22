// Synchronisation multi-appareils (Firebase, offre gratuite). Voir README pour obtenir ces valeurs.
// Laisser vide = mode local uniquement (tout reste dans le navigateur).
// Option recommandée : Supabase (base Postgres gratuite). URL + clé publique « publishable » (bouton Connect ou Settings > API Keys).
export const SUPABASE_CONFIG = {
  url: 'https://czuxcwoiczvihygomkew.supabase.co/rest/v1/',
  anonKey: 'sb_publishable_B8tbMkVecMM1Av6cGWLtKA_58QKKCCG'
};

// Alternative : Firebase (utilisée seulement si SUPABASE_CONFIG est vide).
export const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};
