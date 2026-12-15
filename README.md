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

## Synchronisation entre appareils (Firebase, gratuit)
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
- **Import** : `.txt` (format `=== PLATEFORME ===` + `[X]`), `.csv`, `.xlsx`/`.xls` (colonnes reconnues : titre, plateforme, statut, état, année, prix), `.json` (export RetroVault) ou simple liste d'un titre par ligne.

## Si la page reste vide
- Le badge **v3 ✓** à côté du logo confirme que le JavaScript a démarré. Sinon : Ctrl+Maj+R (rechargement forcé) ou navigation privée — GitHub Pages garde les fichiers en cache ~10 min. Une bannière rouge affiche l'erreur exacte.
- Après chaque mise à jour, augmente le numéro `?v=3` (index.html et imports) pour forcer le rechargement.

## Limites
- Partage entre amis : par **lien** (liste des manquants encodée dans l'URL), pas de liste d'amis dans l'app.
- Hors configuration Firebase, les données restent dans le navigateur de l'appareil.
