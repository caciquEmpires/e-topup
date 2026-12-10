# Commandes E-TOPUP v1.0

Dossier de conception pour Work. Les [huit décisions](DECISIONS.md) sont validées. Le [prototype et les captures](design/DESIGN_ORDERS.md) attendent l’approbation visuelle du propriétaire.

## Périmètre et continuité

Dans l’Admin Center phase 1, Commandes ouvre une liste unifiée des ventes de la boutique et des commandes marchandes. Des adaptateurs projettent les sources existantes en lecture avec référence canonique et provenance. Conserver les entrées historiques, la saisie manuelle, le scan OCR et ses corrections, la génération/édition de reçus PNG, le partage, l’historique et le stock de cartes cadeaux. Aucun déplacement ni réécriture des données historiques en v1. Vérifier les capacités et provenances de chaque source avant de rendre une action disponible. Une source indisponible rend la liste partielle et l’indique. Aucun rapprochement par similarité seule.

| Écran | Usage |
| --- | --- |
| Liste | Recherche par référence, filtres période, origine, marché, fournisseur, paiement et livraison. Détail contextuel et état vide avec réinitialisation. |
| Fiche | Vue client masquée, produit/destinataire, paiements, coûts/marge, fournisseur, documents, incidents et chronologie. Actions selon capacité, état et périmètre. |
| Nouvelle commande | Saisie ou OCR, relecture/correction puis création de brouillon. Le justificatif OCR reste une pièce du dossier. |
| Automatisation | Règles, héritage global/marché/fournisseur/produit, garde-fous verrouillés, simulation et suspension. |
| Incidents | Files par priorité, rapprochement, assignation et clôture motivée. |
| Remboursements | Demande, contrôle et approbation explicite, puis suivi du résultat. |
| Documents | Reçus, justificatifs, preuves et factures sous réserve de validation fiscale. |
| Notifications | Préférences, modèles par événement/langue/canal, état d’envoi et intervention manuelle. |
| Surveillance | Volumes, alertes, disponibilité et budget engagé. |
| Utilisateurs → Rôles et permissions | Simulation et paramétrage des droits applicables aux Commandes. |

Les états de chargement, d’erreur, d’absence de résultats, d’indisponibilité et de refus d’accès sont explicites. La supervision distingue une mesure égale à zéro d’une mesure indisponible. Les [règles métier](BUSINESS_RULES.md), l’[automatisation](AUTOMATION_RULES.md), les [permissions](PERMISSIONS.md) et le [plan par lots](IMPLEMENTATION_PLAN.md) fixent les contrats attendus.
