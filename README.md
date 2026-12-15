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

## Limites actuelles
- Les comptes et collections sont stockés **dans le navigateur** (IndexedDB) : plusieurs profils sur le même appareil, mais pas de synchronisation entre appareils. Un vrai multi-appareils demande un backend gratuit (Firebase ou Supabase).
- Le partage d'amis se fait par **lien** (liste des manquants encodée dans l'URL).
- La photo est stockée et compressée ; les infos se chargent via le bouton « 🔎 Auto » à partir du nom saisi.
