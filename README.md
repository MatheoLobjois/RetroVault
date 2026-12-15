# RetroVault — Gestionnaire de Collection Rétro (Jeux, Consoles & Collectors)

Application web légère, responsive (PC, tablette, mobile) et 100 % statique, conçue pour être hébergée gratuitement sur **GitHub Pages**.

## Architecture du projet
```
retrovault/
├── index.html                      # Point d'entrée (Explorer, Photo, Sauvegarde)
├── css/
│   └── styles.css                  # Design system sombre responsive
└── js/
    ├── app.js                      # Contrôleur principal & rendu DOM sécurisé
    ├── store/
    │   └── CollectionStore.js      # État centralisé réactif
    └── services/
        ├── StorageService.js       # Persistance IndexedDB (supporte les photos)
        ├── CatalogService.js       # Catalogue rétro + connecteur API RAWG.io
        ├── ScannerService.js       # Capture photo mobile & compression Canvas
        └── ShareService.js         # Partage de wishlist via URL sans serveur
```

## Déploiement gratuit sur GitHub Pages
1. Créez un dépôt public sur GitHub (ex. `retrovault`).
2. Uploadez l'ensemble des fichiers à la racine du dépôt.
3. Allez dans **Settings > Pages > Build and deployment**, sélectionnez **Deploy from a branch** (`main` / `/ (root)`).
4. Votre application est accessible partout via `https://<votre-pseudo>.github.io/retrovault/`.

## Données de jeux et consoles
- **Wikidata** (gratuit, sans clé) : jeux *et* consoles, avec année et image quand elles existent.
- **RAWG** (optionnel) : renseigner `RAWG_KEY` en haut de `js/services/CatalogService.js` (clé gratuite sur rawg.io/apidocs). Ne jamais publier une clé que vous ne voulez pas rendre publique.

## Base de données en ligne (Supabase, gratuit) — recommandé
Sans configuration, les données restent **dans le navigateur de l'appareil** (IndexedDB, une base locale — pas des cookies — mais propre à cet appareil). Avec Supabase, comptes et collections sont enregistrés dans une vraie base Postgres, accessible depuis tous tes appareils :
1. Sur https://supabase.com : **New project** (retiens le mot de passe de la base, il ne sert pas dans l'app).
2. **SQL Editor > New query**, coller puis **Run** :
```sql
create table public.entries (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null,
  entry jsonb not null,
  catalog_item jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, item_id)
);
alter table public.entries enable row level security;
create policy "chacun sa collection" on public.entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
```
3. **Authentication > Sign In / Providers > Email** : pour simplifier, désactiver « Confirm email » (sinon chaque nouveau compte doit cliquer un lien reçu par mail avant de se connecter).
4. **Authentication > URL Configuration** : *Site URL* = `https://<votre-pseudo>.github.io/RetroVault/`.
5. **Project Settings > API** : copier *Project URL* et la clé **anon public** dans `SUPABASE_CONFIG` de `js/config.js`, puis commit/push.

La clé *anon* est publique par conception : c'est la règle `auth.uid() = user_id` (Row Level Security) qui garantit que chacun ne lit et n'écrit que sa propre collection. **Ne mets jamais la clé `service_role` dans le dépôt.**
La synchronisation se fait par relecture toutes les 15 s et au retour sur l'onglet (pas instantanée).

## Alternative : Firebase (utilisée seulement si Supabase n'est pas configuré)
Sans configuration, l'app marche en **mode local** (profils + PIN dans le navigateur). Pour des comptes utilisables sur PC, mobile et tablette, avec synchro en temps réel :
1. Sur https://console.firebase.google.com : **Ajouter un projet** (Analytics inutile).
2. **Build > Authentication > Commencer > E-mail/Mot de passe** : activer.
3. **Authentication > Paramètres > Domaines autorisés** : ajouter `<votre-pseudo>.github.io`.
4. **Build > Firestore Database > Créer** (mode production), puis onglet **Règles** et coller :
```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```
5. **Paramètres du projet > Vos applications > Web (</>)** : copier `apiKey`, `authDomain`, `projectId`, `appId` dans `js/config.js`, puis commit/push.

La clé Firebase web n'est pas secrète : ce sont les règles Firestore ci-dessus qui protègent les données (chacun ne lit que sa collection).

## Photo, import
- **Photo** : le texte visible (titre sur la jaquette, nom sur la console) est lu dans le navigateur (Tesseract.js, téléchargé à la 1re utilisation) puis cherché sur Wikidata. Résultat à vérifier : la lecture marche surtout sur du texte net, pas sur les logos très stylisés. Le bouton « 🔎 Auto » refait la recherche depuis le nom saisi.
- **PDF des manquants** : onglet Sauvegarde > « PDF des manquants » (nom du jeu, console, cases à cocher, regroupé par console).
- **Paires de jeux** : « Pokémon X et Y » est proposé en deux jeux séparés (X et Y), idem Rouge/Bleu, Soleil/Lune…
- **Import** : `.txt` (format `=== PLATEFORME ===` + `[X]`), `.csv`, `.xlsx`/`.xls` (colonnes reconnues : titre, plateforme, statut, état, année, prix), `.json` (export RetroVault) ou simple liste d'un titre par ligne.

## Si la page reste vide
- Le badge **v4 ✓** à côté du logo confirme que le JavaScript a démarré. Sinon : Ctrl+Maj+R (rechargement forcé) ou navigation privée — GitHub Pages garde les fichiers en cache ~10 min. Une bannière rouge affiche l'erreur exacte.
- Après chaque mise à jour, augmente le numéro `?v=4` (index.html et imports) pour forcer le rechargement.

## Limites
- Partage entre amis : par **lien** (liste des manquants encodée dans l'URL), pas de liste d'amis dans l'app.
- Hors configuration Firebase, les données restent dans le navigateur de l'appareil.
