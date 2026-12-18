# Automatisation et surveillance

## Résolution des politiques

Résoudre global → marché → fournisseur → produit dans le périmètre de la commande. Un niveau non renseigné hérite. Un plafond effectif prend la valeur la plus restrictive de tous les plafonds applicables et un plancher la plus élevée des valeurs minimales. Une suspension applicable prévaut. Afficher provenance, version et raison de chaque décision. Un paramètre obligatoire absent ou périmé impose une revue. Publier une version avec contrôle de concurrence et permission renforcée. Les changements s’appliquent à la prochaine décision et le serveur revalide au moment de réserver puis d’autoriser la transmission.

| Ordre | Contrôle | Effet |
| --- | --- | --- |
| 1 | Permission, identité du produit et périmètre, absence de doublon | Si anomalie, bloque et journalise. |
| 2 | Paiement confirmé côté serveur avec montant et devise concordants | Attend ou bloque selon le motif. |
| 3 | Disponibilité, marge, coût frais, risque, budget/réserve et circuit de suspension | Route en revue ou suspend le périmètre concerné. |
| 4 | Réservation et entrée de transmission dans une transaction interne | Un conflit concurrent empêche le dépassement. |
| 5 | Tentative fournisseur identifiée avant envoi | Succès confirmé → consommer la réserve. Échec certain → libérer selon la politique. Résultat incertain → conserver la réserve et lancer le rapprochement. |

L’opérateur et le moteur passent par les mêmes garde-fous. La simulation explique la règle qui bloque sans réserver. Le calcul du budget tient compte du dépensé et du réservé dans la devise et la fenêtre de la politique. Gérer les transitions réserver/consommer/libérer avec la clé de réservation et version atomique. Aucun appel externe dans la transaction interne. Un worker reprend l’état durable après interruption sans refaire un envoi ambigu. Les clés internes et références fournisseur sont corrélées. En cas de timeout, consulter la tentative initiale par référence et escalader si le résultat reste inconnu. Aucun retry de livraison tant que le fournisseur n’a pas établi avec certitude l’absence d’exécution.

## Surveillance

Observer santé des fournisseurs, incidents, anomalies de paiements, variation des coûts, réserves, disponibilité et volume d’interventions. Sourcer chaque mesure et afficher période, marché, fraîcheur et disponibilité. Les contrôles configurés peuvent alerter ou suspendre automatiquement un périmètre fournisseur/produit/marché. Laisser les périmètres sains fonctionner. Dédupliquer les alertes, journaliser cause et impact, et exiger un contrôle d’état récent et une reprise autorisée. Une alerte ou suspension ne déclenche aucun remboursement.
