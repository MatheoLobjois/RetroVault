# Sécurité

## Signaler une vulnérabilité
Utilise **Security > Report a vulnerability** (signalement privé GitHub) sur ce dépôt. Merci de ne pas ouvrir d'issue publique pour une faille.

## Modèle de menaces (résumé)
| Risque | Mesure |
|---|---|
| XSS via noms de jeux, imports, liens de partage | Échappement systématique à l'affichage, validation et bornes sur le lien `#wishlist=`, liste blanche d'origines pour les images, CSP sans `unsafe-eval` ni script inline |
| Compromission d'un script CDN | Versions épinglées + SRI (sha384) sur Tesseract, SheetJS, jsPDF ; supabase-js épinglé |
| Fuite de secrets | Aucune clé dans le code ; seule la clé publique « anon » Supabase est attendue ; Gitleaks en CI + secret scanning GitHub |
| Accès aux données d'un autre utilisateur | Row Level Security Postgres sur toutes les tables, rôle `anon` sans aucun droit, droits de colonnes (impossible de réécrire `requester`/`addressee`/`items`), 50 contrôles automatisés sur un vrai Postgres |
| Espionnage via la liste d'amis | Recherche par pseudo **exact** uniquement (pas de liste d'utilisateurs), un ami ne voit que titre/plateforme des manquants (jamais photos ni « J'ai ») |
| Spam et abus | Quotas en base : 5000 éléments, 200 demandes d'amis, 30 partages/heure ; contenu des messages affiché sans interprétation HTML |
| Surcharge | Synchro par différences (requête minuscule ~20 s, pas de requête onglet caché), index sur toutes les clés de jointure, mesures de charge dans le README |
| Vol du PIN local | PBKDF2-SHA256 salé (150 000 itérations), verrouillage 30 s après 5 échecs. Le PIN est un verrou de confort : les données locales restent lisibles par qui contrôle le navigateur |
| Dépendances vulnérables | Dependabot (npm + GitHub Actions), `npm audit` en CI, actions épinglées par SHA |
| Code vulnérable | ESLint (règles no-eval etc.), CodeQL `security-extended`, tests de sécurité automatisés |

## Limites connues
- SheetJS 0.18.5 (import `.xlsx`, version npm figée) a des CVE connues (pollution de prototype, ReDoS) : n'importe que **tes propres fichiers** ; taille limitée à 5 Mo.
- GitHub Pages ne permet pas d'envoyer des en-têtes HTTP : la CSP est posée en `<meta>` (pas de `frame-ancestors`, donc pas de protection anti-clickjacking).
