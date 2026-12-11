# Développement, déploiement et AI Studio

Main reste protégée. Le 11 décembre 2026, le propriétaire a transmis la confirmation d’AI Studio selon laquelle publier develop ne déclenche pas le déploiement automatique dans l’organisation actuelle. Il autorise la synchronisation en l’absence de contradiction. Les vérifications indépendantes couvrent l’état des références GitHub et les workflows versionnés. Elles ne donnent pas accès à la configuration externe AI Studio ou Cloud Run ni à la liste privée des webhooks. Suspendre la publication si un déclencheur contradictoire apparaît.

Le remote approuvé est `https://github.com/caciquEmpires/e-topup.git`. Exécuter `git fetch origin`, vérifier que les branches distantes pertinentes figurent dans l’historique local ou intégrer les modifications compatibles, analyser les commits sortants et leurs chemins pour les secrets et workflows, puis exécuter `git push -u origin develop`. Comparer la tête locale avec `git ls-remote --heads origin refs/heads/develop`. Aucun force-push ni publication de main.

Conserver la compatibilité AI Studio et les verrous npm et Bun. Avant une livraison, vérifier le SHA réellement déployé, exporter l’état de référence, préparer sauvegarde et retour arrière. La recette s’effectue avec émulateurs et doubles. Une éventuelle migration de données et la fusion ou publication depuis main exigent l’autorisation du propriétaire.

## Compatibilité Firebase Starter et Node 22

Conserver `firebase-applet-config.json`, `metadata.json`, `.gitignore`, `.env.example`, les configurations Firebase et le script `start` avec `node server.ts`. Les variables existantes `GEMINI_API_KEY`, `APP_URL`, `HEXZ_API_KEY`, `STRIPE_MODE`, `STRIPE_SECRET_KEY_TEST`, `STRIPE_PUBLISHABLE_KEY_TEST`, `STRIPE_SECRET_KEY_LIVE` et `STRIPE_PUBLISHABLE_KEY_LIVE` restent inchangées. Ne jamais publier leurs valeurs privées ni les fichiers `.env`.

Dans l’environnement Starter décrit par AI Studio, les nouveaux parcours ne doivent pas dépendre d’opérations Firebase Admin privilégiées. Les lectures et mutations admissibles passent par le SDK client ou Firestore REST sous le jeton de l’utilisateur et les règles applicables. Les opérations nécessitant une autorité serveur qui ne peut pas être déléguée sûrement restent sur émulateur. Les flux historiques Firebase Admin, Stripe et HEXZ restent en place. Le passage vers une mise en service requiert la validation finale avec AI Studio.

## Commandes sur émulateurs

Suivre la configuration Auth/Firestore `demo-orders-lot1` du [rapport de préparation](modules/orders/LOT_1_PREPARATION.md#recette-locale). Dans une instance neuve, lancer :

```sh
firebase emulators:exec --config .orders-lot1.firebase.json --only auth,firestore --project demo-orders-lot1 "node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/develop-orders.ts"
```

Ouvrir `http://127.0.0.1:4178/admin#orders` et sélectionner « Ouvrir la session locale ». Le menu Catalogue ouvre le brouillon commercial synthétique. Le menu Clients expose les profils de démonstration et leur historique borné. Ce serveur expose uniquement la session et les routes locales Commandes, Catalogue et Clients. Ajouter `--validate` pour lancer les assertions HTTP et arrêter automatiquement la recette. Arrêter la session avec Ctrl+C.

Les requêtes Commandes restent bornées à une partition locale. Les cinq filtres d’égalité (origine, référence, état de date, paiement et livraison) donnent au maximum 31 sous-ensembles non vides à considérer si chacun exige un index composite propre. La période porte sur le champ déjà trié, `createdAt DESC`, suivi de `__name__ DESC`. Le tri sans filtre reste le cas de référence sur index simple. Commencer par les cinq filtres simples, puis la combinaison origine–paiement–livraison avec période et les combinaisons réellement utilisées. Firestore peut fusionner certains index pour les égalités. Le nombre physique reste à mesurer hors émulateur, sur une infrastructure autorisée. Pour l’historique Clients, le candidat combine les égalités `customerId` et `source`, puis le même tri. La page des profils utilise l’ID du document dans une collection déjà restreinte au périmètre. [Index Firestore](https://firebase.google.com/docs/firestore/query-data/index-overview)

Pour la recette Chrome, renseigner `ETOPUP_PLAYWRIGHT_MODULE` avec le chemin du module Playwright local. `ETOPUP_CHROME_PATH` peut désigner un exécutable Chrome existant. Exécuter le script à la racine du dépôt dans une session Emulator neuve :

```sh
firebase emulators:exec --config .orders-lot1.firebase.json --only auth,firestore --project demo-orders-lot1 "node scripts/orders-lot1/smoke-admin.mjs"
```

## Sauvegarde locale pendant la suspension GitHub

Les bundles Git complets sont stockés hors du dépôt de travail dans le répertoire voisin `e-topup-sauvegardes`. Chaque bundle est accompagné d’une somme SHA-256. La vérification clone le bundle dans un dépôt neuf, compare la tête et l’arbre du commit, puis exécute `git fsck --full --no-reflogs`. Le clone de restauration ne partage aucun répertoire d’objets avec le dépôt de travail. Les données Firebase, les fichiers ignorés et les dépendances d’installation sont en dehors de cette sauvegarde de code.

Depuis la racine du dépôt, avec le dossier voisin déjà créé :

```powershell
./scripts/backup-develop.ps1 -Destination ../e-topup-sauvegardes
```
