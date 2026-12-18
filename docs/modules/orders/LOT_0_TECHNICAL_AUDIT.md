# Commandes E-TOPUP v1.0 — Lot 0

## Validation graphique

Le propriétaire a officiellement validé les références graphiques de la PR #6 le 11 décembre 2026, au commit [0b32b741dd6c64a0ad3ec6812df985ff31d2ee31](https://github.com/caciquEmpires/e-topup/commit/0b32b741dd6c64a0ad3ec6812df985ff31d2ee31). Cette décision fixe les références visuelles. Les huit décisions commerciales restent celles du [registre](https://github.com/caciquEmpires/e-topup/blob/0b32b741dd6c64a0ad3ec6812df985ff31d2ee31/docs/modules/orders/DECISIONS.md).

## Dépendances GitHub

Les quatre PR sont ouvertes en brouillon et non fusionnées. Elles ciblent toutes `main` au SHA `f0b667b52c1bcd42bd6f1c66c9238878c3890fa9`.

| PR | Rôle et dépendance |
| --- | --- |
| [#3](https://github.com/caciquEmpires/e-topup/pull/3) · d827317 | Référentiel métier et sécurité. Consigne l’approbation du Design System, cite #4 et #5. |
| [#5](https://github.com/caciquEmpires/e-topup/pull/5) · 22e1f96 | Tokens et références du tableau de bord et d’e-Wallet. Référence visuelle de #4 et #6. |
| [#4](https://github.com/caciquEmpires/e-topup/pull/4) · de12ca5 | Cadre /admin, routes historiques, contrôles de session, agrégats et verrou npm. Point de départ applicatif du lot 1. |
| [#6](https://github.com/caciquEmpires/e-topup/pull/6) · 0b32b74 | Contrats Commandes et références visuelles approuvées. Dépendances de navigation sur #4 et de rendu sur #5. |

Les chemins modifiés sont disjoints deux à deux sur cette base. Un conflit fonctionnel reste possible autour de la navigation Commandes, de la réutilisation d’AdminOperationsView, de la signification du compteur marchand et des contrôles Admin Center. Le compteur phase 1 ne représente que la source marchande. Sur un futur changement de main, recalculer les deltas avant intégration. Ordre de revue conseillé : #3, #5, #4, #6. Pour le lot 1, créer une branche isolée depuis le SHA exact de #4 et référencer #3, #5 et #6 par leurs commits. Préparer un rebasage lorsque la phase 1 aura une base d’intégration approuvée. La branche du présent rapport part de main et ajoute seulement ce journal.

## Inventaire de l’existant au SHA de la PR #4

| Parcours | Observations et réutilisation |
| --- | --- |
| Marchand | `users/{uid}/orders/{id}`, type `SavedOrder` dans `src/types/receipt.ts`. `subscribeOrders` filtre par `ownerId`, limite à 200 et normalise la représentation historique. Statuts PAYÉ, EN ATTENTE, ANNULÉ, REMBOURSÉ. Aucun axe de livraison dédié. Préserver OrderForm, OrdersHistoryView et le flux de reçus dans App. Le statut marchand est une déclaration historique. |
| Client | `clientOrders/{id}`, type ClientOrder dans `src/types/client.ts`. `subscribeClientOrders` utilise le propriétaire pour le client (100) et la date pour la vue admin (150). Paiement PAYE/ANNULE/REMBOURSE, livraison EN_ATTENTE/EN_COURS/LIVRE/ECHEC et état de remboursement séparé. Réutiliser les types et les règles de normalisation, conserver ClientOrdersView et les services historiques. |
| Paiements | Wallet et Stripe. `createClientOrderAtomic` est une écriture historique. `stripeTransactions` et `stripeEvents` suivent les transactions et l’idempotence du webhook. `clientLedger`, `clientWallets` et `clientDeposits` décrivent des faits financiers distincts. Exiger une preuve corrélée et un état explicite « non vérifiable » quand elle manque. Un dépôt n’établit pas le paiement d’une commande. |
| OCR et reçus | SupplierScanModal appelle /api/scan-supplier-screenshot. Conserver la correction, l’édition, le partage et l’ouverture du reçu historiques. Le modèle marchand contient coordonnées, codes et coût fournisseur. Le modèle client contient codes livrés, cible et erreurs. Construire des DTO en liste blanche. Préserver les références de reçu. Exclure les codes et secrets de la nouvelle projection et du QR. |
| Fournisseur | Les routes de détail, synchronisation, exécution et retry HEXZ existent. La liste et la fiche du lot 1 lisent uniquement les références locales et l’état persisté. Une requête de lecture n’appelle pas HEXZ et ne provoque ni retry ni synchronisation. Une référence commune sert au rapprochement explicite, jamais à dédupliquer automatiquement. |
| Permissions | Règles Firebase globales de refus par défaut. Les commandes marchandes exigent le propriétaire vérifié et admin selon le chemin. Les commandes clientes sont visibles au propriétaire ou admin vérifié d’après les règles. Le contrôle admin de #4 est un premier filtre. Firebase Admin contourne ces règles, donc portée et projection doivent être imposées dans chaque chemin serveur. Un rôle admin global ne démontre pas une appartenance à un marché ou marchand. |

Points à traiter avec les responsables métier : portée des commandes clientes exploitable côté serveur, autorité de confirmation par moyen historique, traitement des documents dépourvus d’horodatage et droits initiaux. La liste commune doit rendre visibles l’indisponibilité partielle et l’origine de chaque état.

## Contrat proposé pour le lot 1

- Panneau central de #4 sous Commandes. Composants proposés `OrdersListView`, `OrderFilters`, `OrderStatusPair` et `OrderDetailView`. Sections Résumé, Paiement, Livraison, Historique, Reçu. Prévoir chargement, liste vide, panne partielle, refus, nouvelle tentative de lecture et retour avec filtre conservé. Préserver les liens historiques.
- Service serveur GET liste et GET détail. Vérifier jeton et identité, puis droit `orders.read` et périmètre sur chaque appel. Répondre uniformément aux références hors périmètre pour éviter l’énumération. Une requête sans grant explicite reste refusée. Le droit financier `orders.finance.read` gouverne coûts et marges avant projection. Même contrôle pour exports et documents s’ils entrent ultérieurement dans le périmètre.
- Deux adaptateurs en lecture seule, marchands et clients. Clé composée source, périmètre, identifiant source. Conserver la valeur brute normalisée côté serveur et fournir un libellé d’état explicite. Le marchand sans livraison stockée retourne « inconnue ». Garder les montants et devises par ligne. Aucune somme entre devises. Utiliser une liste blanche de champs et réserver preuves détaillées et historique à la fiche.
- Pagination bornée avec tri déterministe date décroissante et identifiant, fusion des deux flux côté serveur, curseur opaque lié à l’identité et aux filtres, réservé aux positions consommées. Pour les historiques sans date indexable, prévoir une voie bornée dédiée après inventaire. Firestore omet ces documents avec `orderBy` sur le champ absent. Ne pas remplacer le champ avant décision de compatibilité. Refuser ou guider les combinaisons de filtres sans plan ni budget.
- Couverture sur fixtures : états et montants des deux sources, documents anciens sans date, mêmes identifiants intersources, égalités de date entre pages, pagination avec source indisponible et reprise, absence de preuve de paiement, refus par défaut et accès hors périmètre liste/détail, masquage financier et des codes, preuve d’absence d’écriture, d’appel fournisseur et de régression des routes historiques. Tester les règles compilées et les jetons sur Auth/Firestore Emulator avec projet `demo-*`, doubles HTTP et sortie réseau bloquée. Tester le panneau avec les deux jeux et les états accessibles au clavier.

## Index, performances et coûts

Le dépôt audité ne fournit pas de manifeste `firestore.indexes.json` ni `firebase.json`. `publicIndexes` désigne une collection métier. Recueillir les requêtes exactes avant de fixer des index : sous-collection marchande par `ownerId` et date, commandes clientes par portée autorisée et date, puis index réellement nécessaires pour les filtres d’égalité validés. Tri secondaire par identifiant. Pour une éventuelle collection group, vérifier placement du champ d’autorisation et portée d’index. L’émulateur permet de valider la forme des requêtes et les droits. Il ne suffit pas à démontrer la nécessité ou la disponibilité des index composites en production.

Les abonnements historiques peuvent récupérer jusqu’à 200 documents marchands et 150 documents de la vue admin cliente à l’ouverture. Ne pas les monter ensemble pour alimenter la liste du lot 1. Pour une page candidate de 25 lignes avec 1 ligne d’anticipation par source, borne théorique de 52 documents retournés par le premier lot de requêtes, hors index, lectures d’autorisation, agrégats et éventuels remplissages. Ce plafond est un choix de conception, sans estimation financière ni mesure de production. Instrumenter séparément documents examinés et renvoyés, requêtes, pages, p50/p95 et lectures par filtre. Mesurer sur fixtures de volumes croissants et cas de filtres sélectifs. Tester sans écoute temps réel ni N+1. Reporter les mesures facturables et exigences d’index avant activation.

## Résultats techniques

| Vérification | Résultat observé |
| --- | --- |
| Reproductibilité | Sources de la PR #4 extraites de de12ca5aa8e97dcc40a1d6d36ac5555db7cfdf60. Node 24.24.0, npm 11.6.4, Bun 1.4.5. Stripe 23.2.0 dans les deux verrous. |
| npm | `npm ci --no-audit --no-fund --ignore-scripts` réussi, 746 paquets. L’essai hors ligne a échoué faute de cache pour TypeScript. Avertissements de dépendances homologues typescript-eslint avec TypeScript 7.0.2. |
| Bun | `bun install --frozen-lockfile --ignore-scripts` réussi dans une copie distincte, 721 paquets. La première exécution a rencontré EBADF sur le répertoire temporaire. Scripts d’installation désactivés pour les deux gestionnaires. |
| TypeScript et build | `npm run lint` et `npm run build` terminés avec code 0 après installation npm. Build local 59,3 s, dont 40,5 s pour le hook PWA. Ce temps ne mesure pas la latence de lecture. |
| Tests existants | 106 réussis, 0 échec et 0 ignoré au rejeu sur dépendances npm fraîches. Les deux premiers échecs étaient des refus EACCES sur les serveurs de test Stripe locaux. Rejeu avec secrets fournisseur retirés, réseau TCP limité à la boucle locale et services de paiement doublés. |
| Firebase | Inspection statique et tests existants du fichier de règles et des chemins simulés. Aucun résultat de recette Auth/Firestore Emulator dans cette session. Java et l’émulateur Firestore n’étaient pas disponibles dans l’environnement inspecté. |
| Index et coût | Inventaire statique et borne de lecture proposée. Latence des requêtes, index réellement nécessaires et lectures facturées non mesurés. |

## Recommandation

Autoriser la préparation du lot 1 sur la base isolée indiquée et réserver l’intégration fonctionnelle à la confirmation de la portée cliente, de la compatibilité des dates historiques et à la recette négative Auth/Firestore sur émulateur. Fixer la chaîne d’installation reproductible et mesurer le coût de lecture sur fixtures avant de valider le service. L’automatisation, les remboursements et les nouveaux droits relèvent d’étapes distinctes.
