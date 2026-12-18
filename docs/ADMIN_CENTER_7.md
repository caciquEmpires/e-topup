# Admin Center · contrôle du 18 décembre 2026

Base GitHub 898d69123502b8ee8fc2b8f33bb4438cd854dc13. La capture et la lecture du menu de /admin sur e-topup.ai.studio montrent sept entrées désactivées. Le SHA hébergé reste inconnu. Dans AdminCenterRoute.tsx, ces entrées étaient dépourvues de target. Le bilan 24/24 de DEVELOPMENT_PROGRESS.md mesure des critères isolés et ne constitue pas une recette des écrans en production.

| Module et objectif | Existant non raccordé au menu | Disponible dans cette branche | Validé uniquement en simulation | Manque pour exploiter le périmètre complet |
|---|---|---|---|---|
| Finances C7/C8 | adminMetrics, dépôts et historique | #finance, volumes sur 7/30/90 jours, solde clients actuel par devise distinct du chiffre d’affaires | walletReport, rapprochement et CSV par périmètre | Source exhaustive de relevés, ouverture et dernière écriture fiables, droits wallets.reconcile et finance.export vérifiés côté serveur, journal et téléchargement |
| Fournisseurs C5/C8 | Catalogue HEXZ et statut marchand | #suppliers, consultation manuelle de connexion, disponible et réservé, accès catalogue et reçus | Bascule de sources, incidents et reprise | Persistance des incidents et gestion multi-source. Les appels réels exigent une clé HEXZ et un service disponible |
| Apparence M1–M4 | Thème admin, bandeaux FR/ES des réglages boutique | #appearance, thème local persistant et accès au bandeau | StudioShelf, contentRouter, brouillons, versions et restauration | Éditeur de pages, menus, médias, aperçu et publication sur stockage réel avec droits séparés |
| Extensions E1/E2 | Graphe de extensions.ts, configuration Stripe | #extensions, dépendances directes et impact théorique, interrogation du statut public Stripe | Registre modifiable, connecteurs simulés | Registre persistant et activation autorisée avec contrôle des dépendances. Stripe verrouillé dans la vue et en PUT. Les paiements réels restent hors recette |
| Utilisateurs A1 | Identité Firebase, vérification de session et dossiers clients | #users, compte courant, nouvelle vérification serveur et accès clients | delegation.ts, rôles temporaires et révocation avec MFA fictif | Annuaire marchand et politiques persistantes, authentification forte vérifiée et audit. Un client ne devient pas opérateur |
| Outils A2/A3 | Santé serveur, OCR et index de plateformes | #tools, diagnostic à la demande et accès aux opérations existantes | Journal, incidents, restauration chiffrée et reprise | Relier les événements de production, conservation et restauration contrôlée sur copie de secours |
| Paramètres F1/E2 | AdminOperationsView, Paramètres et méthodes | #settings ouvre le formulaire existant, tarifs, méthodes et bandeaux | Connecteurs de paiement simulés | Valider séparément les fournisseurs externes. Pas de nouvel écran concurrent de saisie |

## Sécurité et recette

La session /api/admin/session doit renvoyer 204. Les nouveaux panneaux sont retirés au renouvellement et au refus. Le statut HEXZ exige le jeton marchand et requireVerifiedAdmin. Les lectures agrégées restent soumises aux règles Firestore. Un refus affiche une indisponibilité. Aucun montage des routeurs de démonstration, aucun nouveau droit, secret ou changement des règles. Le verrou de configuration Stripe ne désactive pas rétroactivement une configuration qui serait déjà active.

Recette isolée avec Node 24, tsc --noEmit, vite build, npm run test:rc (245 réussites). Chromium sur doubles, scripts/orders-lot1/admin-browser.mjs et legacy-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Vérifier accès refusé, session renouvelée, menus et recherche, USD indisponible puis HTG, thèmes, diagnostic, paramètres et anciennes routes. Aucune transaction ni validation de solde réel.

## Relais Studio

Comparer la branche develop à la base avant intégration. Préserver Google Auth et tout changement concurrent. Vérifier sur une copie de prévisualisation sans clients ni clés réelles. Ne pas activer les routeurs de fixtures en production. Aucun déploiement ni passage en maintenance sur cette seule recette. Les travaux internes restants ne sont pas des dépendances externes.

## 18 décembre 2026 · après d1d5f9c

- Finances et Outils. openMerchantStore.report réutilise walletReport et vérifie les habilitations au départ, sur instantané et avant retour. CSV en mémoire, événement obligatoire avant restitution. history limite à 50 événements par périmètre avec curseur exclusif et identifiant pseudonymisé. Aucune route publique. La source exhaustive des écritures, la session serveur, le téléchargement et la rétention restent à raccorder.
- Extensions. Registre SQLite sur disque par périmètre avec contrôle de révision, dépendances et journal atomique. Le défaut reprend le graphe historique complet. Aucune action Stripe. Ce stockage local nécessite un dossier privé persistant. Ne jamais l'utiliser comme registre partagé sur instances éphémères. Prévoir une autorité durable compatible Starter et appliquer l'état aux consommateurs avant d'ouvrir les commandes.
- Mesures. Le hook partage uniquement la promesse en cours pour le même objet source. Aucun résultat conservé après succès ou erreur. 20 appels simultanés donnent 1 lecture sur double, sans estimation de facture réelle.
- Fournisseurs, Apparence, Utilisateurs et Paramètres restent au niveau décrit dans le tableau. Priorité suivante aux habilitations persistantes et à la vérification des droits côté serveur. Ne jamais accepter de politique, d'identité ou de relevé fourni par le navigateur.
- Work, Node 24.24.0, 8/8 via node --test scripts/orders-lot1/metrics.test.ts scripts/orders-lot1/merchantStore.test.ts. Base temporaire réelle, autorité et relevés synthétiques. Concurrence, refus, révocation, erreur de journal, réouverture et cache. Pas de validation distante.
- Recette AI Studio à transmettre sur clone isolé de develop. Vérifier node:sqlite sur le runtime de test, npm run test:rc, npm run lint, npm run build, session Google, agrégats après renouvellement et refus. Aucun montage du magasin local en production, aucune synchronisation vers main.
