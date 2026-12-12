# Registre des problèmes E-TOPUP

P0 couvre la sécurité critique, la perte de données et le risque financier. P1 bloque le fonctionnement du module ou sa consolidation. P2 couvre les anomalies non bloquantes. P3 couvre la finition.

| ID | Priorité | État | Écart et reprise |
| --- | --- | --- | --- |
| D-01 | P1 | Autorisation reçue | Publication develop autorisée après contrôle des références, des secrets et des déclencheurs. Vérifier le SHA après chaque publication. |
| O-01 | P1 | Ouvert, isolé | Rattachement au checkout réel et sources historiques autorisées non branchés. Le contexte et la finalisation sont exercés sur commandes synthétiques. |
| O-02 | P1 | Ouvert, isolé | Index physiques, parcours exceptionnel, politiques multi-périmètres complètes et frais réels à valider. Le harnais lit une partition explicite et la fonction exceptionnelle reste désactivée. Cinq index catalogue candidats préparés, tri Stripe simple à vérifier séparément. |
| O-03 | P1 | Vérifié sur fixtures | Reçu non fiscal, suivi simulé et journal de consultation transactionnel. Sans région vérifiée ou droit documentaire, la fiche ne transmet pas de reçu. Ne jamais accepter l’OCR seul. |
| AUD-01 | P1 | Isolé | Journal transverse des nouveaux événements sur API de démonstration. Une seule zone autorisée par lecteur. Vérifier avant toute extension les règles de conservation, la couverture des sources historiques, les écrans et les coûts. La suspension des campagnes différées reste une hypothèse de test. |
| O-04 | P2 | Ouvert | Période UTC, paiement et livraison ajoutés à la référence exacte, l’origine et la date inconnue. Fournisseur, marché et index physiques à traiter. |
| O-05 | P2 | Ouvert | Le flux lecture utilise une seule projection. Prévoir reprise partielle et traitement des pages épuisées dans une future configuration multi-partitions. |
| C-01 | P1 | Résolu sur fixtures | Publication locale immuable et associations contrôlées en place. C5 dispose de la lecture simulée. Persistance et fraîcheur restent à vérifier. |
| CL-01 | P2 | Résolu sur fixtures | Profils et historique paginés avec curseurs chiffrés. Préférences et assistance locale vérifiées. La recette générale et le branchement des données réelles restent distincts. |
| CMS-01 | P1 | Résolu sur fixtures | Navigation du portail client vers les jeux et cartes, bibliothèque locale et thème vérifiés sur doubles. Le verrou client reste actif dans le même onglet. Bibliothèque limitée au logo existant. |
| D-02 | P2 | Ouvert | Le bundle principal dépasse le seuil de taille Vite. Mesuré au début de A4 à 1 835,82 kB, soit 516,89 kB gzip. Étudier le chargement différé et vérifier la continuité hors ligne. |
| MET-01 | P1 | Partiel | F3 vérifié pour les trois agrégats raccordés. Confirmer les index et la lecture positive avec un administrateur autorisé en préproduction. Chiffre d’affaires consolidé, bénéfice, clients actifs et solde fournisseur restent indisponibles sans source vérifiée. Aucun calcul à partir de paiements simplement déclarés. |
| NAV-01 | P1 | Corrigé sur fixtures | Les boutons des opérations imposaient 728 px et l’en-tête client débordait à 320 px. Retour à la ligne et contrôles Chromium. |
| SES-01 | P1 | Corrigé sur fixtures | Pendant le renouvellement du même compte, masquer le cadre, fermer la recherche et conserver la saisie en mémoire. Refus ou délai dépassé entraînent le démontage. |
| FIN-01 | P0 | Isolé | IAM signalé par AI Studio, non reproduit. Deux modèles Stripe confirmés par Work. Webhook suspendu même si IAM change. Rapprocher preuves, doublons et écritures avant activation. |
| FIN-02 | P0 | Atténué sur émulateur | SDK client, opérateur fictif et commande payée préchargée. Double approbation et refus tardif vérifiés en USD, DOP et HTG. Restent le checkout complet, les litiges, le plafond et la fraîcheur de session. |
| FIN-03 | P1 | Partiel | SDK client et opérateur fictif sur émulateur. Création, approbation concurrente, refus et rejeu vérifiés dans les trois devises. Ni barème ni réception des fonds réels vérifiés. |
| FIN-05 | P0 | Isolé sur doubles | C3 couvre un remboursement intégral sur une ligne synthétique. Identités, second facteur, échec de livraison et confirmation simulés. Aucun barème actif. Restent la concurrence sur transport réel des émulateurs, les cas partiels, la revue des blocages après conflit et les paramètres métier. Ne pas raccorder au parcours financier historique. |
| SEC-01 | P0 | Partiel | 185 contrôles des règles originales et 48 supplémentaires avec liste administrative fictive. Dépôts et remboursements exercés en transactions SDK avec identités simulées. Conserver la séparation avec les droits réels. Voir LOY-01. |
| INF-01 | P0 | Isolé | Les routeurs de démonstration dépendent du SDK Admin. Garder hors Starter jusqu’à preuve REST ou SDK client avec règles équivalentes. |
| LOY-01 | P1 | Bloquant pour A4 | Six conversions sur six refusées avec les règles originales par Firestore Emulator 1.22.0, limite de 1 000 expressions. Aucun débit de points ni crédit partiel. Six réussites sur la variante temporaire. Avant toute modification des règles, vérifier les autres mises à jour de profil et faire arbitrer la variante. Aucun déploiement. |
| OCR-01 | P1 | Vérifié sur doubles | Authentification avant analyse JSON, refus 401 et 403, quota par UID et succès vérifiés. Les erreurs brutes ne sont plus journalisées. Annulation et reprise manuelle exercées dans Chromium. La vérification Firebase et la précision du modèle réel restent hors recette. |
| CAT-02 | P1 | Partiel | Deux appels superflus supprimés sur le trajet Clients, Commande, Clients. Le repli historique peut encore lire jusqu’à 15 000 documents par collection. Mesurer la pagination et les abonnements sans tronquer les résultats. |
| STR-01 | P1 | Ouvert | Découverte limitée à 40 sessions. Préparer pagination bornée et dédoublonnage des invités. |
| IAM-01 | P1 | Isolé sur émulateurs | Trois rôles, second facteur simulé, révocation de session et reprise d’une décision persistée entre processus vérifiés localement. Une interruption pendant la révocation maintient le verrou et nécessite une revue. La conservation hors émulateur, la migration sous règles et les modalités de récupération réelles restent hors périmètre de cette preuve. |
| MOD-01 | P2 | Ouvert | Extraire progressivement les responsabilités des monolithes sous tests. |
| INF-02 | P2 | Ouvert | Limiteurs en mémoire par instance. Évaluer une coordination sans dépense. |
| GUE-01 | P2 | Ouvert | Suivi invité sécurisé à concevoir sans exposer les autres commandes. |
| PWA-01 | P2 | Ouvert | Icônes signalées absentes. Vérifier le manifeste et la recette hors ligne. |
| QA-01 | P3 | Ouvert | La suite hors réseau couvre aussi les tests hors utils. Contrôles des règles intégrés à verify-local.mjs. Nettoyer les avertissements et revoir le badge de prix en cache. |
| QA-02 | P1 | Partiel | Le routeur embarqué de Firestore Emulator applique les règles sans port. Sur la base locale par défaut, session Auth Emulator, refus REST directs et confirmations concurrentes de livraison simulée vérifiés. Étendre la recette aux autres modules et à la base nommée. |
| MKT-01 | P2 | Vérifié sur fixtures | Simulation différée bornée à la requête, statistiques et suppression sur retrait du consentement. Aucune garantie de reprise après redémarrage ni de coordination des minuteries entre instances. Conserver le transport externe désactivé. |
| MKT-02 | P1 | Corrigé sur double | L’édition administrative conserve désormais le compteur et la dernière commande en transaction. Tester l’achat complet avec coupon sous règles et depuis la boutique lors de la recette générale. |
| FIN-04 | P1 | Corrigé sur doubles | Un reçu incohérent avec la devise, le montant ou l’événement est masqué. Un rejeu avec rattachement de paiement divergent passe en revue. Fiche vérifiée sous Chromium sur doubles et avec les émulateurs Auth et Firestore locaux. Maintenir FIN-01. |
