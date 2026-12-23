# Démarche Supabase complète (RetroVault)

Durée : environ 20 minutes. Les intitulés du tableau de bord Supabase évoluent un peu : cherche le mot-clé en gras si un libellé diffère.

## 1. Compte
1. Va sur https://supabase.com > **Start your project** > connexion avec GitHub (ou e-mail).
2. Active le **2FA** : avatar > **Account preferences > Security** (application d'authentification).

## 2. Créer le projet
1. **New project** (organisation « Personal » au besoin).
2. **Name** : `retrovault`. **Database password** : clique sur *Generate a password*, garde-le dans un gestionnaire de mots de passe (l'app n'en a pas besoin, mais toi si tu sauvegardes la base).
3. **Region** : Europe (Paris ou Francfort) pour la rapidité et le RGPD.
4. Si une option **« Automatically enable Row Level Security »** est proposée : active-la. Laisse la **Data API** activée (l'app s'en sert).
5. **Create new project** et attends ~2 minutes.

## 3. Créer les tables, règles et fonctions
1. Menu **SQL Editor > New query**.
2. Ouvre `supabase/schema.sql` du dépôt, copie **tout** le contenu, colle, clique **Run**. Résultat attendu : `Success. No rows returned`. Le script est rejouable (à refaire après chaque mise à jour du dépôt).
3. Vérifie : **Table Editor** doit montrer `profiles`, `entries`, `friendships`, `shares`, chacune avec la mention **RLS enabled**. Contrôle aussi en SQL :
```sql
select tablename, rowsecurity from pg_tables where schemaname = 'public';   -- toutes les lignes à true
```

## 4. Réglages d'authentification (menu **Authentication**)
1. **Authentication > Sign In / Providers** :
   - En haut de la page, section réglages généraux : **Allow new users to sign up = ON** (indispensable pour s'inscrire) et **Allow anonymous sign-ins = OFF**.
   - Dans la liste des fournisseurs, clique sur la ligne **Email** pour la déplier : **Enable Email provider = ON**, **Confirm email = ON**, **Secure email change = ON**, **Secure password change = ON** (ou « Require recent login » selon la version).
   - Dans la même fenêtre **Email** : longueur minimale du mot de passe **10**, exigences (minuscules, majuscules, chiffres, symboles), et **Prevent leaked passwords = ON** si ton offre le propose.
   - Les autres fournisseurs (Google, GitHub, Phone…) restent **désactivés**. Clique **Save** après chaque modification.
2. **URL Configuration** :
   - **Site URL** : `https://TON-PSEUDO.github.io/RetroVault/`
   - **Redirect URLs** : la même URL exacte, **sans joker** (`*`).
3. **Rate Limits** : garde les valeurs par défaut ou baisse-les.
4. Ne touche pas au **CAPTCHA** (Attack Protection) : l'app ne le gère pas encore, l'activer bloquerait toutes les inscriptions.
5. **Sessions** : durée du JWT 3600 s, **Refresh token rotation = ON** (valeurs par défaut).

## 5. E-mails de confirmation (important)
Le serveur d'e-mail par défaut de Supabase est limité à **quelques messages par heure** : avec plusieurs inscriptions rapprochées, certaines échoueront (« email rate limit exceeded »). Deux options :
- **Recommandé** : un SMTP personnalisé. **Authentication > Emails > SMTP Settings** : **Enable custom SMTP**, puis les identifiants d'un service gratuit (Resend, Brevo…), un expéditeur du type `no-reply@ton-domaine`. Teste avec un compte à toi.
- **Petit groupe d'amis seulement** : désactive *Confirm email*. Plus simple, mais n'importe qui peut créer un compte avec une fausse adresse.

Avec *Confirm email = ON* : à l'inscription l'app affiche « Compte créé ! Confirme ton e-mail ». Le lien reçu rouvre l'app et te connecte. Si tu avais déjà une collection **sur cet appareil**, l'app te propose de l'envoyer vers ton compte au moment de la connexion.

## 6. Récupérer les clés et les mettre dans l'app
1. En haut de la page de ton projet, clique sur le bouton **Connect** : la fenêtre affiche le **Project URL** (`https://xxxx.supabase.co`) et la clé **publishable** (`sb_publishable_…`). Autre chemin : **Settings > API Keys**, onglet *API Keys*, section *Publishable key* (clique « Create new API Keys » s'il n'y en a pas encore).
2. Utilise la clé **publishable**. Les anciennes clés `anon` / `service_role` sont en cours de retrait par Supabase.
3. Dans le dépôt, ouvre `js/config.js` (le champ s'appelle `anonKey`, mais il accepte la clé publishable) :
```js
export const SUPABASE_CONFIG = {
  url: 'https://xxxx.supabase.co',
  anonKey: 'sb_publishable_...'
};
```
4. **Jamais** la clé `secret` (`sb_secret_…`) ni `service_role` dans le dépôt : elle contourne toute la sécurité.
5. Commit + push. Attends 1 à 2 minutes (GitHub Pages), ouvre le site et fais **Ctrl+Maj+R**. Le badge doit afficher **v11 ✓**.

## 7. Premier test
1. Sur le site : icône profil > **Compte en ligne** > pseudo (3 à 20 caractères, lettres/chiffres/_ ; c'est ton identifiant d'ami), e-mail, mot de passe > **Créer le compte**. Confirme l'e-mail si demandé, puis connecte-toi.
2. Ajoute un jeu en « Manquant ». Dans Supabase > **Table Editor > entries** : une ligne apparaît (colonne `entry` en JSON).
3. Ouvre le site dans une **fenêtre privée** (ou un autre navigateur), crée un 2e compte.
4. Onglet **Amis** : depuis le 1er compte, saisis le pseudo du 2e > **Ajouter**. Depuis le 2e : **Accepter**.
5. Teste **👀 Ses manquants** et **📤 Envoyer les miens** : le message arrive dans « Manquants reçus » de l'autre compte (badge rouge sur l'onglet).

## 8. Vérifier la sécurité
- **Visiteur non connecté** (doit être refusé) :
```bash
curl -s "https://xxxx.supabase.co/rest/v1/entries?select=*" -H "apikey: sb_publishable_..."
# attendu : une erreur « permission denied » (code 42501), jamais des données
```
- **Database > Advisors** : lance *Security Advisor* et *Performance Advisor* : aucune alerte « RLS disabled » ni « function search_path mutable ».
- **Integrations > Data API > Settings** (ou *Project Settings > Data API* selon la version) : **Exposed schemas** = `public` uniquement (retire les schémas inutiles) ; **Max rows** = 1000 ; si la page liste des **Exposed tables**, les 4 tables (`profiles`, `entries`, `friendships`, `shares`) doivent être activées (le script SQL leur donne déjà les bons droits).
- **Database > Settings** : **SSL enforcement = ON**.
- **Database > Publications** : `supabase_realtime` ne contient aucune table de l'app (Realtime n'est pas utilisé).
- Entre deux comptes : le 2e compte ne voit jamais les « J'ai » du 1er, ni ses photos, et ne voit ses manquants qu'une fois amis.

## 9. Utilisation au quotidien
- **Voir les données** : Table Editor (`profiles`, `entries`, `friendships`, `shares`) ; dans l'app, « Mon compte » > 🗄️ Voir la base de données.
- **Supprimer un compte** : Authentication > Users > ⋯ > Delete user : sa collection, ses amitiés et ses messages sont effacés en cascade.
- **Sauvegarder** : l'offre gratuite n'a **pas** de sauvegardes automatiques. Exporte régulièrement avec la chaîne de connexion (bouton **Connect**, mode *Session pooler*) : `pg_dump "CHAINE_DE_CONNEXION" --schema=public --data-only -f sauvegarde.sql`. L'offre **Pro** fait des sauvegardes quotidiennes.
- **Mettre à jour le schéma** : rejoue `supabase/schema.sql` dans le SQL Editor après chaque mise à jour du dépôt.
- **Projet en pause** (offre gratuite, ~1 semaine sans activité) : tableau de bord > **Restore project**. Pour de vrais utilisateurs, passe en **Pro** (pas de pause, sauvegardes, plus de ressources) et active le **Spend cap**.
- **Journaux** : menu **Logs** (Auth, API, Postgres) pour comprendre une erreur.

## 10. Dépannage
| Symptôme | Cause probable et remède |
|---|---|
| « Mot de passe refusé » alors qu'il est long et fort | Supabase n'accepte comme **symbole** que ``! @ # $ % ^ & * ( ) _ + - = [ ] { } ; ' : " \ | < > ? , . / ` ~`` (pas é, €, §, £…) et **72 caractères maximum**. L'app te dit précisément ce qui manque ; coche « Afficher le mot de passe » pour vérifier ta saisie |
| « Invalid path specified in request URL » | L'URL du projet contient un chemin en trop (`/rest/v1/`) : dans `config.js`, mets seulement `https://xxxx.supabase.co`. L'app retire désormais ce chemin automatiquement |
| « Invalid API key » | Mauvaise clé ou espace en trop dans `config.js` ; reprends la clé **publishable** (bouton Connect) |
| « Failed to fetch » / rien ne se connecte | URL du projet fausse ; l'URL doit finir par `.supabase.co` (avec un domaine personnalisé, ajoute-le dans `connect-src` de la CSP dans `index.html`) ; ou projet en pause |
| « Email rate limit exceeded » | Trop d'e-mails de confirmation : configure le SMTP personnalisé (étape 5) |
| « Action non autorisée (êtes-vous bien amis ?) » | `schema.sql` pas exécuté en entier, ou vous n'êtes pas encore amis |
| « Aucun utilisateur avec ce pseudo » | Le pseudo doit être **exact** ; il peut avoir été modifié à l'inscription (ex. `bob1`) : affiché en haut de l'onglet Amis |
| Compte créé mais pas de pseudo | Le déclencheur `handle_new_user` manque : rejoue `schema.sql`, puis recrée le compte |
| Le lien de confirmation ouvre une mauvaise page | *Site URL* / *Redirect URLs* incorrectes (étape 4) |
| Onglet Amis : « nécessitent Supabase » | `config.js` vide ou non déployé : vérifie le badge de version et fais Ctrl+Maj+R |

## 11. À ne jamais faire
- Mettre la clé `service_role` (ou « secret ») dans le dépôt, dans `config.js` ou dans un message.
- Désactiver la RLS d'une table « pour tester ».
- Activer le CAPTCHA Supabase avant que l'app le gère.
- Utiliser un joker (`*`) dans les Redirect URLs.
