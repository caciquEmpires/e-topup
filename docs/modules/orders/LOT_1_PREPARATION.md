# Commandes E-TOPUP — préparation du lot 1

**Décision du 11 décembre 2026. GO pour la préparation sur fixtures. NO-GO pour l’intégration.** Le propriétaire a validé le contrôle commercial RBAC+ côté serveur. Le rattachement fiable des commandes historiques et le parcours borné sans date restent à démontrer. Cette décision et l’état ci-dessous constituent la mise à jour du registre pour ce lot.

## Références

GitHub a confirmé les têtes des cinq PR et leur statut brouillon.

| PR | Tête vérifiée | Usage |
| --- | --- | --- |
| [#3](https://github.com/caciquEmpires/e-topup/pull/3) | `d827317b09896250fe64254b03fcd390de78dec5` | Instructions, contexte, décisions et état du projet. |
| [#4](https://github.com/caciquEmpires/e-topup/pull/4) | `de12ca5aa8e97dcc40a1d6d36ac5555db7cfdf60` | Base exacte du lot. |
| [#5](https://github.com/caciquEmpires/e-topup/pull/5) | `22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370` | Design System et critères de conformité. |
| [#6](https://github.com/caciquEmpires/e-topup/pull/6) | `0b32b741dd6c64a0ad3ec6812df985ff31d2ee31` | Plan, modèle, critères, permissions, décisions et références de liste et de fiche. |
| [#7](https://github.com/caciquEmpires/e-topup/pull/7) | `88e4fde5d44ef89f0b2021cb45ae969641b7db6e` | Audit du lot 0 et validation graphique officielle. |

Le brouillon du lot 1 cible `feature/admin-center-phase-1`, tête de la PR #4. Le diff se limite ainsi à la préparation Commandes. Les PR documentaires restent des références épinglées. Recalculer le diff lorsque la base d’intégration change.

## Conditions de reprise

| Condition | État et preuve requise |
| --- | --- |
| Portée cliente | **Architecture approuvée, renseignement historique ouvert.** Firebase Auth vérifie l’identité et Firestore fait autorité pour les affectations. L’appartenance commerciale doit être vérifiable et le périmètre explicitement attribué. Le type historique `ClientOrder` expose un owner et une région produit. La région n’établit pas le marché commercial. Aucune source historique de rattachement fiable n’a été identifiée dans la base. Toute portée inconnue entraîne un refus, y compris avec un grant global. |
| Dates historiques | **Ouverte.** `orderBy('createdAt')` exclut un document dépourvu du champ. Un parcours séparé par ID de document avec portée appliquée avant la requête peut conserver toutes les lignes sans migration. Afficher « Date inconnue » et fournir un curseur de progression même pour un lot vide après filtrage. Le test montre le coût d’un filtre local sur des dates manquantes peu fréquentes. Faire valider le parcours et son budget dans un inventaire synthétique représentatif. |
| Auth et Firestore Emulator | **Recette sur fixtures réussie.** Les règles historiques et le contrat RBAC+ ont été exercés sur `demo-orders-lot1`. Les contrôles des futurs points d’entrée serveur restent à tester après leur mise en œuvre. |

## Autorité RBAC+

La règle historique de lecture directe reconnaît le propriétaire ou l’administrateur vérifié. Le nouveau serveur doit vérifier le jeton puis charger les attributions Firestore pour l’UID authentifié. Un propriétaire E-TOPUP peut recevoir un grant global explicite. Les autres affectations ciblent un marché, une entité commerciale ou une commande précise. Tout refus applicable prime. La permission financière exige également la permission de lecture de cette même commande.

La base relue contient des helpers administrateur et propriétaire, sans collection ni contrat RBAC+ de commandes identifié. Proposition à rattacher à une seule autorité d’accès dans l’Admin Center. Des documents de rôles définissent les permissions. Les affectations versionnées ajoutent sujet Firebase, rôle, portée, restrictions et refus. Un rattachement de commande doit référencer une preuve commerciale vérifiable, comme une relation de vente persistée et contrôlée côté serveur. Les liaisons directes par commande comportent l’ID stable de la commande. Les documents ambigus restent inaccessibles dans la projection. Les parcours historiques demeurent accessibles selon leurs contrôles propres.

Les écritures de politique relèvent d’une gestion autorisée et doivent produire un événement d’audit append-only avec auteur, cible, version, motif, horodatage et changement masqué. Les lectures de décision restent protégées côté serveur et les attributions sont réévaluées à chaque appel. Les collections `ordersFixtureGrants` et `ordersFixtureScopeBindings` servent uniquement à la recette. Le stockage synthétique utilise le refus global existant et le script prépare ses données via l’identité privilégiée de l’émulateur.

## Contrats et scénarios

- Les adaptateurs purs modélisent `users/{uid}/orders/{id}` et `clientOrders/{id}`. La clé est un triplet source–périmètre–ID. L’adaptateur client exige un rattachement commercial vérifié fourni par la fixture. Les projections n’exposent ni contacts, ni codes, ni références privées. Le droit financier est distinct. Un coût dont la devise demeure ambiguë est indisponible. Les montants restent séparés par devise.
- L’état de paiement déclaré et la preuve serveur ont deux champs. La preuve reste non vérifiable pour ces données. Une absence d’état de livraison est représentée par « inconnue ». La conservation d’une date absente ou malformée est vérifiée sur des entrées synthétiques. Le tri sur le DTO applique une date décroissante puis la clé composée et place les dates inconnues à la fin. Le modèle ne prescrit pas la conversion des types de dates physiques historiques.
- L’implémentation serveur devra réévaluer l’identité et les grants à chaque requête. Résoudre le détail dans le périmètre courant et donner une réponse identique pour identifiant absent et hors périmètre. Signer ou stocker côté serveur les curseurs liés à l’identité, au périmètre, au mode de tri et aux filtres. Avancer chaque source uniquement après consommation. Si une source échoue, la signaler et garder sa position. Une reprise de source ne garantit pas un ordre global continu si des résultats partiels ont déjà été affichés. La reprise doit permettre de refaire la page à partir de son curseur d’entrée.
- Le lot d’anticipation proposé demande au plus 26 documents par source pour 25 résultats, donc 52 documents retournés pour deux requêtes candidates hors autorisation, lectures de détail, agrégats et historique sans date. Ni abonnement global ni lecture par ligne dans ce plan. Une source avec plusieurs périmètres peut changer ce budget. Les combinaisons de filtres restent à borner avant intégration.

### Dates et index

Dans la simulation triée par ID, avec lots de 25 et une date absente tous les 100 documents, les parcours de 25, 250 et 2 500 lignes examinent respectivement 25, 250 et 2 500 documents pour 0, 2 et 25 résultats sans date. Chaque appel simulé reste borné. Le nombre d’appels avant un résultat utile peut augmenter avec la rareté. Ces chiffres mesurent les documents parcourus en mémoire. Les index consultés, le coût facturé, la latence Firestore et les index requis sur l’environnement cible restent à établir.

Pour les requêtes datées, examiner les index par collection `ownerId ASC, createdAt DESC, __name__ DESC` côté marchand et par champ de portée client validé, `createdAt DESC, __name__ DESC` côté client. Pour une consultation d’historique par ID, examiner la portée d’égalité suivie de `__name__`. Vérifier le sens, la portée de collection et les filtres effectivement retenus avant de produire un manifeste. Le test sur émulateur ne valide pas les index ni la facturation en production.

Si le rattachement commercial vérifié vit dans une collection séparée, une requête Firestore ne peut pas joindre cette collection à `clientOrders`. Il faudrait d’abord lister les références autorisées puis les résoudre par lot, avec un budget qui compte les deux ensembles de documents. Le tri par date exige alors que la date interrogeable provienne également d’une source fiable. Le modèle physique et le choix entre ces requêtes restent ouverts.

## Recette locale

Le script `scripts/orders-lot1/check-emulator.mjs` se lance après démarrage des émulateurs Auth et Firestore sur `127.0.0.1`, ports 9099 et 8080, avec les règles de la base et le projet `demo-orders-lot1`. Définir `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` et `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080` dans l’environnement du script. Utiliser une instance vierge locale et l’arrêter à la fin de la recette. Les identités et les documents sont synthétiques et éphémères.

Avec la configuration suivante dans `.orders-lot1.firebase.json` à la racine, la CLI démarre et arrête les deux émulateurs autour du test.

```json
{
  "firestore": { "rules": "firestore.rules" },
  "emulators": {
    "auth": { "host": "127.0.0.1", "port": 9099 },
    "firestore": { "host": "127.0.0.1", "port": 8080 },
    "ui": { "enabled": false },
    "singleProjectMode": true
  }
}
```

```sh
firebase emulators:exec --config .orders-lot1.firebase.json --only auth,firestore --project demo-orders-lot1 "node --require ./scripts/orders-lot1/loopback-only.cjs scripts/orders-lot1/check-emulator.mjs"
```

## Résultats observés

| Contrôle | Résultat |
| --- | --- |
| Installation npm | `npm ci --no-audit --no-fund --ignore-scripts` réussi, 746 paquets. Le premier essai hors ligne a échoué faute de cache npm pour TypeScript. Avertissements de dépendances homologues TypeScript existants. |
| Verrous et Bun | `package-lock.json` et `bun.lock` conservés à l’identique. L’essai Bun 1.4.5 à partir du cache local a rencontré des erreurs de copie `ENOENT`. Les vérifications applicatives ont utilisé l’installation npm fraîche. |
| TypeScript | `npm run lint` réussi sur l’installation fraîche. |
| Build | `npm run build` réussi sur l’installation fraîche. Vite signale un bundle minifié au-delà du seuil de 500 kB et le temps du hook PWA. |
| Tests | `npm test` réussi sur l’installation fraîche, 113 sur 113, dont 7 tests Commandes. Connexions TCP Node limitées à la boucle locale par le préchargement du dépôt et doubles existants de paiement. Les accès à des canaux IPC locaux de tsx restent permis. |
| Auth et Firestore | Java 21 et Firebase CLI 15.39.0 installés localement. Binaire Firestore 1.22.0 vérifié par SHA-256 d’après le manifeste de la CLI. Premier démarrage réussi avec expiration du délai de requête. Rejeu réussi avec un délai maximal de 45 secondes par requête. Les émulateurs se sont arrêtés après la recette. |
| Règles et RBAC+ | Règles historiques compilées. Huit refus et trois lectures positives dans la recette historique. La requête par date a écarté la fixture sans `createdAt`, que la lecture par propriétaire a retrouvée. Les fixtures RBAC+ ont ensuite vérifié la portée de marché, le droit finance seul, la portée inconnue, le refus explicite après changement d’attribution et le blocage de l’accès direct aux collections privées de test. |
| Références visuelles | Six PNG de liste et de fiche consultés en clair, sombre et mobile. Leurs empreintes Git correspondent à la PR #6. |

Les parcours saisie, OCR, reçus et stock conservent leur code et leurs routes sur ce diff. La recette de liste et de fiche avec logo officiel, cinq sections, clavier et captures comparatives clair, sombre et mobile reste liée à l’intégration autorisée. Aucun rendu applicatif de ce lot n’est inclus dans la préparation.

## Complément approuvé le 11 décembre 2026

Le propriétaire confirme le **GO pour la préparation complémentaire** et le **NO-GO pour l’intégration**. Les propositions ci-dessous précisent les deux conditions ouvertes du rapport initial. Elles n’autorisent aucune mutation réelle ni reprise des écritures historiques.

- [Rattachement commercial](LOT_1_SCOPE_BINDING.md) · registre privé versionné et projection dérivée proposés. Les preuves commerciales acceptables et le point serveur d’attribution doivent être approuvés. Les portées historiques inconnues restent exclues de la projection opérateur.
- [Historique sans date](LOT_1_HISTORICAL_INDEX.md) · architecture hybride recommandée. La requête indexée sert la liste, le parcours par ID reste exceptionnel, séparé et borné.
- [Coûts et performances](LOT_1_PERFORMANCE_REPORT.md) · métriques locales, plafond nominal de 54 documents proposé sur deux sources et scénarios économiques illustratifs.
- [Validation de sécurité](LOT_1_SECURITY_VALIDATION.md) · couverture du harnais et limites avant recette applicative.
- [Revue de préparation](LOT_1_READINESS_REVIEW.md) · décisions à prendre et conditions avant intégration isolée.
