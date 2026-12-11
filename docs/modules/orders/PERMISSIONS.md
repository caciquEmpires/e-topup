# RBAC+ Commandes

Refus par défaut. Sur chaque lecture, mutation, tâche et appel direct, vérifier identité, permission nommée, périmètre courant, ressource et contraintes métier. Les actions administratives utilisent la même politique que l’interface. Les restrictions (dont marché, fournisseur, module) et refus explicites priment sur le rôle et les exceptions nominatives. Les rôles cumulables et exceptions ne peuvent élargir un périmètre interdit ni contourner un garde-fou. Tester le filtrage serveur des listes, des agrégats, des documents et de l’audit. Réévaluer à la mutation et à l’exécution différée pour tenir compte des révocations.

| Permission proposée | Effet ou contrôle supplémentaire |
| --- | --- |
| orders.read / orders.create / orders.ocr | Lecture filtrée, validation de saisie, autorisation et limites OCR. |
| orders.fulfill | Paiement, déduplication, réservation, capacité historique et contrôles fournisseur. |
| orders.finance.read | Contrôle serveur dédié avant toute projection des coûts et marges ou export. |
| incidents.manage / monitoring.read | Traiter le périmètre assigné, audit de résolution. |
| automation.configure / automation.suspend | Authentification renforcée pour la configuration, confirmation et raison pour la suspension ou reprise. |
| refunds.request / refunds.approve / refunds.execute | Séparer les capacités. Approbation humaine avec authentification récente et confirmation. L’exécuteur vérifie la version approuvée. |
| documents.read / documents.issue / documents.share | Autorisation sur la commande et vérification des données partageables. |
| notifications.configure / notifications.send | Contrôler canal, consentement, modèle et périmètre. |
| roles.manage / audit.read | Gestion renforcée bornée à la délégation autorisée, audit filtré et masqué. |

Profils de départ à examiner, sans attributions actives. Support, opérateur, finance, supervision, administrateur et lecture seule. La matrice initiale, les durées des exceptions et le cumul de rôles restent à confirmer. Interdire la suppression de transactions financières et l’effacement du journal par les opérateurs. L’audit append-only consigne acteur ou service, action, motif, cible, corrélation, instant, résultat et différence masquée. Les pièces et données brutes confidentielles restent hors du journal.
