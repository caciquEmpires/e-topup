# Modèle de données proposé

Modèle logique à mapper aux collections et capacités existantes après inventaire. Aucun schéma physique ni migration v1.

| Agrégat | Identité et données |
| --- | --- |
| OrderProjection | Clé canonique stable formée de la source, du périmètre et de l’identifiant historique. Date, canal, marché, références client et lignes. Deux axes d’état, date de fraîcheur et capacités exposées par l’adaptateur. |
| OrderLine | Référence produit/région, quantité, destinataire protégé, prix et devise, coût instantané/version, résultat de livraison. |
| Payment / PaymentEvent | Références prestataire et commande, devise, montants exacts, provenance, preuve vérifiée et état. Unicité prestataire + compte + événement, y compris en cas de rejeu. |
| FulfillmentAttempt / Reservation | Clé idempotente par intention et ligne, version de politique, référence externe, états d’envoi, de rapprochement et de réserve. Agrégat budget versionné par périmètre/devise/fenêtre. |
| Incident / Refund | Dossier lié à commande et tentative/paiement. Priorité, état, motifs, acteurs, preuves. Pour le remboursement, approbation immuable liée à l’instantané et intention unique. |
| Document / Notification | Événement source, version, code de vérification dédié ou canal/langue, historique de réédition ou tentative et visibilité. Clé de déduplication événement + type + portée/destinataire + version lorsque la version définit une nouvelle émission autorisée. |
| PolicyVersion / RoleGrant | Portée effective, hiérarchie et provenance, version, restrictions et dates d’effet. |
| AuditEvent / Outbox | Identifiants, corrélation, version, horodatage serveur, acteur, action et résultat masqués. Commit de l’intention externe avec changement d’état interne. |

Conserver unités mineures ou décimales exactes cohérentes pour chaque devise, sans addition interdevises implicite. Valider l’unicité par transaction et réagir à une clé identique avec contenu différent par un refus. Ordonner les événements avec versions et transitions autorisées, sans régression due à un événement tardif. Projections éventuellement cohérentes pour lecture seulement. En production future, accès minimal et durée de conservation à valider. Aucun jeu de données réel dans les références.
