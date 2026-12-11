# Règles métier

## Commande et exécution

| Axe | États et transitions attendues |
| --- | --- |
| Paiement | En attente → En vérification, Confirmé ou Refusé. Un rapprochement peut lever une vérification. Confirmé → Partiellement remboursé ou Remboursé seulement après confirmation d’un retour. |
| Livraison | En attente → En traitement après autorisation serveur, ou Annulée avant engagement certain. En traitement → Livrée, Partielle, Échec confirmé ou Incertaine. Une livraison incertaine exige un rapprochement de la tentative initiale. |
| Incident | Ouvert → Assigné → En investigation → Résolu avec preuve. Un fait nouveau peut rouvrir le dossier. |

Les deux axes sont indépendants. Une annulation avant livraison peut laisser un paiement confirmé. Toute livraison exige un paiement rapproché côté serveur avec référence, montant, devise et commande. Vérifier la signature et l’unicité des événements du prestataire. L’OCR propose des champs à corriger. La création manuelle et la présence d’un reçu laissent le paiement en attente de preuve autorisée. Pour les anciennes données, afficher le statut source et « non vérifiable » si la preuve manque.

Valider produit, région, destinataire, quantité, disponibilité, coût et marge avant l’engagement. Recalculer à partir d’un devis fournisseur frais. Toute opération réelle exige la permission, une réservation et l’idempotence. Les montants exacts sont calculés par devise. Les rapprochements sont traçables entre les événements d’origine et les corrections.

## Documents et client

- Générer les justificatifs métier en fonction des événements confirmés et versions de modèle. Conserver l’original, relier les rééditions et tracer émission, consultation et partage. PNG et PDF sont envisagés pour les nouveaux documents. Conserver les parcours d’impression et de partage existants après contrôle d’accès. L’émission fiscale attend validation.
- Le QR d’un document contient une référence publique de vérification dédiée. La page divulgue uniquement l’état vérifiable minimal et applique les limites d’accès. Clés, identifiants personnels, codes et jetons d’autorisation sont exclus du QR. La référence seule n’accorde aucun accès au PDF ou au PNG privé.
- Notifications sur événements confirmés. Résoudre le modèle selon la langue et le canal autorisés. Appliquer préférences, consentement et limites de coûts. Le récapitulatif montre l’aperçu, l’état et l’historique des tentatives. Une reprise manuelle exige permission, motif et déduplication. Un échec de notification laisse la livraison et le paiement à leurs états établis.
- Priorité critique pour double débit présumé, livraison incertaine ou anomalie de sécurité. Priorité haute pour manque de solde ou échec confirmé, normale pour correction ou demande à traiter, faible pour échec documentaire ou communication isolée. Assigner, collecter les preuves puis consigner la résolution. Un litige et un remboursement ont des dossiers liés distincts.
