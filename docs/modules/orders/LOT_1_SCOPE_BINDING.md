# Lot 1 — Rattachement commercial vérifiable

## Constat sur la base de phase 1

| Source examinée | Ce qu’elle permet d’établir | Limite pour le périmètre |
| --- | --- | --- |
| Commandes portefeuille dans `src/services/clientFirestore.ts` | UID, ligne d’achat, devise, région de l’article et horodatage serveur au commit | Les règles et le format d’écriture ne portent ni ID d’entité ni marché de vente. |
| Commandes Stripe dans `src/server/stripeRestStore.ts` | La transaction est liée à la commande créée par `createdOrderId` dans la même écriture atomique. | La transaction documente le paiement. Aucun identifiant de contexte commercial stable n’a été identifié dans ce flux. Un rapprochement de paiement ne suffit pas. |
| Sous-collection marchande `users/{uid}/orders` | UID du chemin et concordance avec `ownerId` | Ce lien ne rattache aucune commande de `clientOrders` à une entité, et la similitude de références ne constitue pas une preuve. |
| Profil client, catalogue et configuration | Pays déclaré, région de l’article, devise et disponibilité | Valeurs modifiables ou descriptives. Elles ne constituent pas une preuve de marché historique. |
| Règles Firestore et contrôle admin de la phase 1 | Authentification vérifiée et contrôles historiques propriétaire/administrateur | Le contrôle admin historique ne représente pas un grant commercial. |

Le dépôt audité fournit des références de rapprochement. Aucune relation commerciale fiable n’a été établie pour un document historique à partir des seuls champs du dépôt. Conserver le refus sur les cas indéterminés, y compris avec grant global. Exclure UID, devise, région produit et pays actuel du client de toute inférence de marché.

## Choix de stockage

| Option | Avantage | Coût et risque |
| --- | --- | --- |
| Champs dans `clientOrders` | Filtre Firestore direct sur la commande, une lecture par ligne. L’écriture atomique est possible sur une nouvelle commande. | Change le contrat strict des règles et la lecture historique. L’historique resterait incomplet ou demanderait des écritures sur les commandes. Mélange affectation sensible et document de transaction. |
| Registre dédié | Identité et provenance versionnées, données de preuve privées, correction possible en préservant le document d’origine. | Firestore ne fait pas de jointure. Un listing basé sur ce seul registre impose une résolution d’IDs et des lectures supplémentaires ou un tri non indexable. |
| Projection seule | Requêtes ciblées avec peu de champs et une lecture par ligne. | La projection devient une autorité implicite si sa provenance et sa révocation ne sont pas ancrées dans un registre. |
| Registre et projection minimale | Autorité séparée, requêtes serveur bornées, historique préservé. | Écritures dérivées, contrôle de cohérence et audit nécessaires. |

Retenir comme proposition un registre dédié comme source d’autorité et une projection minimale dérivée pour les lectures ciblées. Le registre et la projection sont inaccessibles directement aux clients. L’ID stable d’une commande est le couple source et chemin d’origine canonique. Les IDs Firestore proposés utilisent un encodage ou un hachage injectivement contrôlé de cette clé, avec vérification de la clé d’origine pour détecter toute collision. Un changement de périmètre ne change pas l’identité d’origine.

| Document proposé | Champs essentiels |
| --- | --- |
| Rattachement courant | Clé canonique, référence de commande, `entityId`, `marketId`, identifiant du périmètre, `state` (`pending`, `verified`, `conflict`, `revoked`), provenance, référence privée de preuve, version entière, vérificateur et horodatage serveur. |
| Preuve privée | Type et source autorisée, référence de l’événement ou de la pièce, clé de commande, entité et marché constatés, date de constat, évolution ou invalidation. Références internes privées, jamais de secrets ni de codes de livraison. |
| Journal immuable | Auteur ou service, version avant/après, motif, horodatage serveur, corrélation, référence interne de preuve et changement masqué. |
| Ligne indexable | Clé canonique, `entityId`, `marketId`, `scopeId`, version du rattachement, état de date, date nullable et champs publics minimaux. Aucun détail financier protégé ni contenu privé. |

Le serveur authentifie via Firebase Auth, charge la politique Firestore, vérifie sa validité et l’affectation de la commande. Les interdictions explicites priment. Le grant global est une affectation explicite applicable aux périmètres vérifiés. Une permission financière seule échoue. Les champs financiers de détail exigent lecture et finance sur la ressource, puis projection minimale. La liste peut traiter les refus par commande dans le lot déjà borné, sans les exposer et sans remplissage illimité. Le détail répond uniformément pour absence et hors périmètre.

## Écritures futures et régularisation proposée

1. Sur un futur checkout serveur, résoudre la configuration d’offre au moment de la vente à partir d’une entité et d’un marché explicites et valides. Sceller cette décision dans un contexte de checkout versionné lié à la commande future ou à l’intention créée côté serveur.
2. Réconcilier la finalisation portefeuille ou paiement avec ce contexte et avec l’ID de commande assigné. Une reprise réutilise l’ID et la version. Les entrées client, redirections et webhooks dépourvus de correspondance ne peuvent pas établir l’affectation. Une finalisation sans preuve peut suivre son parcours historique autorisé, avec rattachement en attente et sans projection opérateur.
3. Écrire registre, ligne indexable et journal de la modification dans une transaction Firestore avec préconditions sur la version et clé idempotente. Invalidation, correction ou contradiction retire la ligne ou la remplace atomiquement et incrémente le marqueur de la partition touchée. Pour une transposition de marché, modifier les deux partitions concernées dans cette transaction. En cas d’échec, garder la dernière version cohérente ou suspendre la lecture de la partition si sa cohérence ne peut être établie.
4. Une régularisation historique future commencera par une liste de sources de preuve autorisées et un inventaire par blocs bornés. Pour chaque commande, une preuve doit être contemporaine de la vente, identifier la même commande et fournir le marché et l’entité de façon explicite. Versionner les critères, examiner les cas ambigus et faire approuver chaque classe de preuves avant toute écriture. Dédupliquer par clé et version, puis traiter en lots contrôlés avec contrôle d’arrêt, journal et reprise sur dernier ID validé.
5. Les preuves absentes, contradictoires, retirées ou falsifiées restent hors projection. Une correction validée produit une nouvelle version et conserve l’audit. Le retour arrière agit uniquement sur le registre et ses projections avec préconditions. Aucun parcours de commande historique ne dépend de cette régularisation.

L’expérience du lot simule une preuve explicite, une contradiction de l’entité et une référence falsifiée. L’existence d’une source métier réelle et la liste des autorités de preuve restent à approuver.
