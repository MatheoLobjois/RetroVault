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
```

## Déploiement gratuit sur GitHub Pages
1. Créez un dépôt public sur GitHub (ex. `retrovault`).
2. Uploadez l'ensemble des fichiers à la racine du dépôt.
3. Allez dans **Settings > Pages > Build and deployment**, sélectionnez **Deploy from a branch** (`main` / `/ (root)`).
4. Votre application est accessible partout via `https://<votre-pseudo>.github.io/retrovault/`.

## Données de jeux et consoles
- **Wikidata** (gratuit, sans clé) : jeux *et* consoles, avec année et image quand elles existent.
- **RAWG** (optionnel) : renseigner `RAWG_KEY` en haut de `js/services/CatalogService.js` (clé gratuite sur rawg.io/apidocs). Ne jamais publier une clé que vous ne voulez pas rendre publique.

## Base de données en ligne (Supabase) — comptes, amis, partage
Sans configuration, les données restent **dans le navigateur de l'appareil** (IndexedDB, pas des cookies) et peuvent être perdues si le navigateur efface le stockage. Avec Supabase, tout est enregistré dans une vraie base Postgres : collection, amis, manquants partagés. Tu retrouves tout sur n'importe quel appareil, même après avoir vidé ton navigateur.

**Guide pas à pas complet (réglages, vérifications, dépannage) : [`SUPABASE.md`](SUPABASE.md).**

### Mise en place (résumé)
1. https://supabase.com : **New project** (région UE, par ex. Paris ou Francfort). Note le mot de passe de la base, il ne sert pas dans l'app.
2. **SQL Editor > New query** : colle **tout** le contenu de `supabase/schema.sql` puis **Run**. Le script est rejouable : tu peux le relancer après une mise à jour sans rien perdre.
3. Bouton **Connect** (ou **Settings > API Keys**) : copie le *Project URL* et la clé **publishable** (`sb_publishable_…`) dans `SUPABASE_CONFIG` de `js/config.js`, puis commit/push. **Jamais** la clé « secret » ou `service_role` dans le dépôt.
4. Applique les réglages de sécurité ci-dessous.
5. Dans l'app : crée un compte (le **pseudo** devient ton identifiant d'ami), puis onglet **Amis**.

### Ce que fait la base
| Fonction | Table / règle |
|---|---|
| Comptes et pseudos uniques | `auth.users` + `profiles` (créé automatiquement) |
| Ta collection, privée | `entries` : chacun ne lit et n'écrit que ses lignes (Row Level Security), 5000 éléments max, horodatage par le serveur |
| Amis | `friendships` : demande par pseudo exact, acceptation par le destinataire uniquement, impossible de forger une amitié |
| Voir les manquants d'un ami | fonction `friend_wishlist` : uniquement titre/plateforme des **manquants** d'un ami accepté, jamais les photos ni ta liste « J'ai » |
| Envoyer ses manquants | `shares` : seulement à un ami, 30 envois par heure maximum, lisibles uniquement par l'expéditeur et le destinataire |
| Nettoyage | supprimer un compte efface en cascade collection, amitiés et messages |

Les 50 contrôles de `supabase/tests/01_rls.test.sql` (isolation entre utilisateurs, faux amis, quotas…) tournent à chaque push dans la CI sur un vrai Postgres.

### Réglages Supabase pour être « full secure »
Les intitulés exacts varient un peu selon les versions du tableau de bord.

**Authentication**
- *Sign In / Providers > Email* : **Confirm email = ON**, **Secure email change = ON**, **Secure password change = ON**. Longueur minimale du mot de passe **10**, avec minuscules, majuscules, chiffres et symboles. « Prevent leaked passwords » si ton offre le propose (Pro).
- **Allow anonymous sign-ins = OFF**. Désactive tous les fournisseurs inutilisés (Google, GitHub, téléphone…).
- *URL Configuration* : **Site URL** = `https://<pseudo>.github.io/RetroVault/` ; **Redirect URLs** = cette seule URL exacte, sans joker `*`.
- **SMTP personnalisé** (Resend, Brevo… offres gratuites) : le serveur d'e-mail par défaut est limité à quelques messages par heure, donc des inscriptions échoueraient dès que plusieurs amis s'inscrivent en même temps. Sans SMTP, désactive « Confirm email » (moins sûr : e-mails non vérifiés).
- *Rate Limits* : garde les valeurs par défaut ou baisse-les. *Attack Protection > CAPTCHA* : pas encore supporté par l'app (demande-moi de l'ajouter avant de l'activer, sinon plus personne ne peut s'inscrire).
- *Sessions* : expiration du JWT 3600 s (défaut), **Refresh token rotation = ON** (défaut).

**API et base de données**
- *Integrations > Data API > Settings* : **Exposed schemas = `public` seulement**, Max rows = 1000.
- *Database > Settings* : **SSL enforcement = ON**.
- *Database > Advisors* (Security et Performance) : lance l'analyse après le script SQL ; il ne doit rester aucune alerte « RLS disabled » ni « function search_path mutable ».
- *Database > Publications* : la publication `supabase_realtime` ne doit contenir **aucune** de ces tables (l'app n'utilise pas Realtime).
- Un compte Supabase et un compte GitHub protégés par **2FA**.

**Ce qui ne s'automatise pas** : la clé *service_role* ne doit exister nulle part hors du tableau de bord. Si elle a fuité, régénère le secret JWT (*Settings > API*).

### Tenir 50 utilisateurs simultanés, et plus
- **Synchro légère** : chaque appareil connecté envoie une requête minuscule toutes les ~20 s (avec un décalage aléatoire pour éviter les pics, et aucune requête quand l'onglet est caché). Seules les lignes modifiées sont retéléchargées. 50 utilisateurs = environ 2,5 requêtes par seconde ; 500 utilisateurs = environ 25.
- **Mesuré** sur la base du projet (Postgres 16, **1 seul cœur**, 100 comptes de 500 éléments, 60 clients simultanés) : environ 1 700 vérifications de synchro par seconde et 1 600 écritures par seconde, 0 erreur. La base a donc plusieurs ordres de grandeur de marge ; les limites viennent plutôt de l'offre Supabase.
- **Photos** : compressées à ~540 px (≈ 30 Ko) ; c'est le principal poste de bande passante (offre gratuite : 5 Go/mois). Une collection de 500 photos coûte environ 15 Mo au premier chargement sur un nouvel appareil.
- **Offre gratuite** : adaptée aux tests et à un petit groupe, mais le projet est **mis en pause après environ 1 semaine sans activité**, sans sauvegardes automatiques. Pour de vrais utilisateurs : offre **Pro** (pas de pause, sauvegardes quotidiennes, plus de ressources). Active aussi le *Spend cap*.
- **Quotas anti-abus** (dans la base) : 5000 éléments par compte, 200 demandes d'amis, 30 partages par heure.

## Alternative : Firebase (utilisée seulement si Supabase n'est pas configuré)
Sans configuration, l'app marche en **mode local** (mode invité : données dans le navigateur). Pour des comptes utilisables sur PC, mobile et tablette, avec synchro en temps réel :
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
- **Photo** : voir « Reconnaissance d'image » ci-dessous.
- **PDF des manquants** : onglet Sauvegarde > « PDF des manquants » (nom du jeu, console, cases à cocher, regroupé par console).
- **Paires de jeux** : « Pokémon X et Y » est proposé en deux jeux séparés (X et Y), idem Rouge/Bleu, Soleil/Lune…
- **Import** : `.txt` (format `=== PLATEFORME ===` + `[X]`), `.csv`, `.xlsx`/`.xls` (colonnes reconnues : titre, plateforme, statut, état, année, prix), `.json` (export RetroVault) ou simple liste d'un titre par ligne.

## Reconnaissance d'image (photo)
Bouton 📸 : prends en photo une **jaquette, une cartouche, une étiquette ou une console**. RetroVault utilise deux « yeux » qui travaillent ensemble :
- **📖 Le texte** (toujours actif) : le texte visible est lu dans le navigateur (Tesseract.js, ~10 Mo au premier usage), puis cherché dans ta base, la base de consoles intégrée (58 consoles) et Wikidata. Les fautes de lecture sont tolérées (« COLOKF » → Color).
- **👁️ L'image** (optionnel, à activer dans la fenêtre) : un modèle d'IA (CLIP, via Transformers.js) compare la photo à des descriptions de consoles et de supports de jeux. Il identifie une **console sans aucun texte lisible** et confirme la plateforme d'un jeu (cartouche, boîtier). Premier usage : téléchargement d'environ 150 Mo, une seule fois, avec ton accord ; l'analyse se fait sur ton appareil et **la photo n'est envoyée nulle part**. Si le modèle ne peut pas se charger, le texte reste analysé.

Les résultats sont classés avec leur provenance (📖 texte, 👁️ image) et un niveau de confiance. Le meilleur remplit la fiche ; tu peux choisir un autre résultat, chercher par nom, et corriger tout à la main :
- **Statut** : « J'ai » par défaut, ou « Manquant » ;
- **Format** : **Loose / En boîte / Complet**, à choisir toi-même (un 2ᵉ clic retire le choix) ;
- **Type** : 🎮 Jeu ou 🕹️ Console ;
- puis **Ajouter à la collection**, ou **Ajouter et photo suivante** pour enchaîner (statut et format conservés).

**Limites** : la lecture du texte demande une photo nette (pas de reflet) ; le modèle visuel distingue bien les consoles très différentes (Game Boy / PS2 / Dreamcast) mais moins bien les variantes proches (DS Lite / DSi). Il ne reconnaît pas un jeu précis sans titre lisible : c'est la plateforme qu'il confirme. Dans tous les cas, vérifie la fiche avant d'ajouter.

## Console ou jeu
La collection est séparée en deux blocs bien distincts : **🕹️ Consoles** (par constructeur et année) puis **🎮 Jeux** (par plateforme). Même séparation dans la visionneuse des amis et dans le PDF.
- **Détection automatique à l'import** : nom du matériel (« Game Boy (DMG-01) », « Nintendo Wii Mini », « NES Top-Loader », « Super Famicom Jr. »…), section nommée « consoles », ou section presque entièrement composée de matériel. « Wii Sports » ou « Nintendo Switch Sports » restent des jeux.
- **À la main** : chaque carte a un sélecteur **🎮 Jeu / 🕹️ Console** ; la liste déroulante « Ce que contient la liste » de l'import permet d'imposer « uniquement des consoles » ou « uniquement des jeux ».
- **Déjà importé ?** Onglet Données > **🔧 Corriger le classement console / jeu** reclasse automatiquement les consoles rangées par erreur parmi les jeux, sans toucher à tes réglages manuels.
- **Formats de liste acceptés** : `[X] Titre | Région | Loose : … | Complet : …` (plusieurs éléments possibles sur la même ligne), avec ou sans colonne « Type » (`Principal`, `Console`…). Les régions (PAL, NTSC-J, « Exclu Japon »…) sont reconnues.

## Voir les manquants d'un ami (et les listes reçues)
Onglet **Amis** > **👀 Ses manquants** (ou **Voir les N éléments** dans un message reçu) ouvre une visionneuse faite pour les grosses listes : groupes par console (repliés quand la liste est longue), recherche instantanée, filtres Jeux / Consoles / Collectors, choix d'une console, pagination par groupe, étiquettes de format, et repérage 🎁 **« Tu l'as »** pour les jeux que tu possèdes déjà (idéal pour offrir ou échanger). Le bouton 📄 PDF exporte la liste affichée.

## Formats : Loose, En boîte, Complet
Chaque jeu ou console peut avoir un **format** :
- **Loose** : l'objet seul (cartouche, disque, console nue), sans boîte ;
- **En boîte** : avec sa boîte, mais sans la notice ;
- **Complet** : boîte + notice (+ calages), le « CIB » des collectionneurs.

Pour un élément **J'ai**, c'est le format que tu possèdes ; pour un **Manquant**, c'est le format que tu **cherches** (« je veux Zelda en complet »). Tu le choisis sur la carte, à l'ajout depuis la recherche ou la photo, et tu peux filtrer par format (avec compteurs). Il apparaît dans le PDF des manquants, dans les envois aux amis, dans leur vue de tes manquants et dans la vue base de données.
**Import** : colonne `Format` (CSV/Excel), ou colonnes `Boîte` + `Notice` cochées (x/oui), ou dans une liste texte `[X] Zelda (complet)`, `| Format : Complet`, ou prix étiquetés `| Loose : 25 € | En boîte : 60 € | Complet : 120 €`.
Un élément n'a qu'un format à la fois (si tu possèdes le même jeu en loose **et** en complet, garde le meilleur, ou ajoute-le deux fois sous des noms distincts).
**Mise à jour Supabase** : rejoue `supabase/schema.sql` (la fonction `friend_wishlist` renvoie désormais le format).

## DevSecOps
| Étape | Outil | Où |
|---|---|---|
| Lint + tests (unitaires, sécurité, e2e) | ESLint, `node --test`, jsdom | `.github/workflows/ci.yml` (`npm run check` en local) |
| Audit des dépendances | `npm audit`, Dependabot | `ci.yml`, `.github/dependabot.yml` |
| Détection de secrets | Gitleaks | `ci.yml` |
| Analyse statique | CodeQL `security-extended` | `.github/workflows/codeql.yml` |
| Chaîne d'approvisionnement | Actions épinglées par SHA, scripts CDN avec SRI + versions figées | workflows, `ScannerService.js`, `PdfService.js` |
| Durcissement du site | CSP stricte (`<meta>`), entrées validées et bornées, Row Level Security | `index.html`, `passwordPolicy.js`, SQL ci-dessus |

Modèle de menaces et limites : voir `SECURITY.md`.

**À activer à la main sur GitHub (Settings)** : *Code security* → Secret scanning + **Push protection**, Dependabot alerts + security updates, Private vulnerability reporting ; *Branches* → règle sur `main` exigeant les checks `Lint, tests, audit` et `Détection de secrets`.
**Clé RAWG historique** : l'ancienne clé (`56509a2b…`) est dans l'historique git public. Révoque-la sur rawg.io si elle est à toi, ou ignore-la si elle ne l'est pas : elle n'est plus utilisée.

## Si la page reste vide
- Le badge **v14 ✓** à côté du logo confirme que le JavaScript a démarré. Sinon : Ctrl+Maj+R (rechargement forcé) ou navigation privée — GitHub Pages garde les fichiers en cache ~10 min. Une bannière rouge affiche l'erreur exacte.
- Après chaque mise à jour, augmente le numéro `?v=14` (index.html et imports) pour forcer le rechargement.

## Stockage local bloqué
Si ton navigateur bloque le stockage du site (navigation privée, « bloquer les cookies et données de sites »), l'app démarre quand même en **mémoire** avec un bandeau d'avertissement : les données ne sont pas conservées. Autorise le stockage pour le site, ou utilise un compte en ligne (Supabase).

## Limites
- Le partage entre amis se fait uniquement dans l'application (onglet Amis), pas par lien. Le seul export est le PDF des manquants.
- Hors compte en ligne, les données restent dans le navigateur de l'appareil.
