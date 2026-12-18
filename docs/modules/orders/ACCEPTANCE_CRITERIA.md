# Critères d’acceptation

Les scénarios ci-dessous forment la recette de l’implémentation future. Les vérifications déjà réalisées sur le prototype figurent dans le [dossier graphique](design/DESIGN_ORDERS.md).

| ID | Scénario observable |
| --- | --- |
| AC01 | Une commande historique et une commande boutique apparaissent avec leur provenance, leurs deux statuts et leurs capacités. Une source en panne produit un avertissement de liste partielle. Saisie, OCR, correction, reçus, partage, historique et stock conservent leurs parcours. |
| AC02 | Un OCR lisible et une saisie manuelle préremplissent ou créent un brouillon. Même avec un reçu visible, une requête de livraison sans preuve serveur valide échoue. Signature, montant ou devise incohérents placent le paiement en revue. |
| AC03 | Des événements répétés, hors ordre ou reçus après redémarrage ne créent ni deuxième livraison ni régression d’état. Une même clé et des données divergentes provoquent un refus audité. |
| AC04 | Deux demandes concurrentes en limite de budget ne peuvent l’engager au-delà du plafond. Une politique enfant plus permissive ne l’élargit pas. Une suspension bloque le périmètre visé et laisse les autres continuer. |
| AC05 | Une réponse fournisseur ambiguë ouvre un incident et conserve la réservation. Après redémarrage, le double reçoit une consultation de la référence initiale et aucun nouvel envoi. La réserve suit le résultat confirmé. |
| AC06 | Sans approbation humaine et authentification récente, l’exécuteur refuse. Une version modifiée invalide l’accord. Les demandes concurrentes, rejeux et retours ambigus ne provoquent aucun dépassement ni double retour. |
| AC07 | Un reçu généré sur événement confirmé reste disponible après réédition. Le QR ne contient ni secret, ni code, ni donnée personnelle et ne donne aucun accès au fichier privé. Les règles fiscales ouvertes bloquent l’émission fiscale. |
| AC08 | Seul un canal configuré et autorisé reçoit un événement éligible. Préférence absente ou canal indisponible entraîne l’état prévu sans cascade improvisée. Un envoi répété est dédupliqué. |
| AC09 | Un indicateur absent s’affiche comme indisponible. Une alerte de risque simulée suspend uniquement son périmètre et crée une entrée d’audit, sans remboursement. |
| AC10 | Une action serveur sans grant ou hors périmètre échoue même appelée directement. Un refus explicite prévaut sur les rôles, l’audit masque les données sensibles et une révocation s’applique aux opérations différées. |
| AC11 | La revue valide les captures clair, sombre et mobile, les deux axes de statut et l’intégration sidebar. Les dialogues et contrôles sont utilisables au clavier avec focus visible, accès direct, Échap et retour du focus. |
