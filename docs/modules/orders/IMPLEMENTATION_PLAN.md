# Plan de développement pour Work

Démarrer après validation visuelle et approbation du lot concerné. Base documentaire issue de main. Les PR de référence sont des dépendances de conception, avec base d’intégration à confirmer avant le premier lot.

| Lot | Livraison et porte de validation |
| --- | --- |
| 0 — Inventaire | Cartographier sources, collections, accès historiques et captures. Valider ambiguïtés de provenance, décisions ouvertes applicables et références graphiques. |
| 1 — Lecture unifiée | Adaptateurs et projection dans le panneau phase 1, filtres et fiche. Contrats de lecture masquée, jeux historiques synthétiques, pagination stable, non-régression de tous les anciens accès. |
| 2 — Saisie, preuve et autorisations | Relier saisie/OCR existants, vérification serveur des événements paiement, RBAC et audit. Doubles OCR et paiement, tests d’accès direct et rejeu. |
| 3 — Réservation et moteur | Politiques versionnées, simulation, réservation atomique, intention durable et rapprochement fournisseur. Double fournisseur et pannes injectées avant et après réponse, concurrence et relecture des états. Activation limitée aux environnements de test. |
| 4 — Incidents et remboursements | Files, preuves et exécuteur contrôlé par approbation. Double du prestataire et registre de test. Vérifier refus, révocation, concurrence et absence de remboursement automatique. |
| 5 — Documents et communication | Continuité des reçus, vérification QR, modèles, préférences, outbox. Doubles de génération et d’envoi. Fiscalité et canaux conditionnés aux arbitrages documentés. |
| 6 — Supervision et recette | Mesures, alertes et suspensions bornées. Tester disponibilité, portée, retour arrière et replay. Recette isolée et revue des écarts visuels. |

Chaque lot livre des tests déterministes, des preuves d’accès minimum et un plan de désactivation sans perturber les parcours historiques. Utiliser horloge contrôlée, stockage de test ou émulateur isolé, doubles de paiements, fournisseur, OCR et messagerie. Bloquer le réseau externe pendant les tests. Aucun secret, accès prod, déploiement ni transaction réelle dans ce dossier.
