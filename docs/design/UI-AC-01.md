# UI-AC-01 — Incidents fournisseurs

Approuvé par le propriétaire le 19 décembre 2026, six critères sur six. Observation : « Très responsive sur mobile ou tablette ».

Référence originale : E-TOPUP-UI-AC-01.html, 754955 octets, SHA-256 ed79b398e7ef90b065ffbc878b3df78c21a7b96b29b8f27a23910bd615b3ff31. Le fichier HTML original doit être transmis à Work et ajouté sans modification sous docs/design/ (hors ressources publiques). Il n'est pas encore présent dans ce commit.

## Référence graphique approuvée
Sidebar sombre 238px sur ordinateur, en-tête avec symbole officiel et commande thème, titre et description, trois compteurs (ouverts, en attente, en traitement), liste et détail en deux colonnes (1.25:1), panneaux arrondis 12px, sélection bordure or. À 850px et moins, une colonne, navigation adaptée au shell existant; à 420px et moins, densité réduite. Préserver le responsive apprécié par le propriétaire. Clair #f4f5f8/#fff/#202020, sombre #171717/#222/#f5f5f5, accent #c99b32, texte or clair #926814 et sombre #e5b84c. Logos originaux intégrés sans redessin. Réutiliser les composants et traductions FR/ES existants. Ne pas remplacer la navigation globale par les éléments fictifs du prototype.

## Contrat fonctionnel
Réutiliser GET/POST /api/admin/supply-incidents et le code 5022074887997e4cb719509734b5c74fb04bf24c. POST id, action, context, generation, version. claim pour dossier disponible, investigate pour titulaire, release pour titulaire ou gestionnaire autorisé après révocation du titulaire (incidents.manage et roles.manage selon contrat serveur). Ne pas déduire les droits du seul nom de rôle. Aucun détail de flux ni identité d'opérateur exposé au réviseur. Aucun bouton de résolution manuelle, aucun appel fournisseur pendant traitement. Relevé expiré à 60 secondes : masquer observations et actions; refus de session : masquer données et commandes. Conflit : aucune mutation optimiste persistée, relire explicitement; échec journal : annulation. Rétablissement constaté uniquement par synchronisation. Compteurs limités au relevé autorisé, aucun agrégat global ajouté. Retirer le banc de démonstration, identités et données fictives de l'interface réelle.

## Recette
Tester 320/390/768/1440px, clair/sombre, FR/ES, clavier, états vide/chargement/refus/expiration/conflit/échec journal/rétablissement, deux sessions et révocation. Préserver les parcours historiques et budget Starter. Tests HTTP et Chromium sur fixtures; recette Studio distincte. Develop uniquement, aucun main, déploiement, transaction réelle ou dépense. Toute divergence graphique majeure requiert approbation du propriétaire. La validation graphique ne constitue pas une recette technique ni une autorisation de publication.
