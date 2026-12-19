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
| D-02 | P2 | Résolu en isolation | Entrée et préchargements à 1 173,53 kB dont 346,33 kB gzip. Plus gros fichier à 458,10 kB. Boutique différée exercée hors ligne. Le préchargement du service worker reste distinct. |
| MET-01 | P1 | Partiel | F3 vérifié pour les trois agrégats raccordés. Confirmer les index et la lecture positive avec un administrateur autorisé en préproduction. Chiffre d’affaires consolidé, bénéfice, clients actifs et solde fournisseur restent indisponibles sans source vérifiée. Aucun calcul à partir de paiements simplement déclarés. |
| NAV-01 | P1 | Corrigé sur fixtures | Les boutons des opérations imposaient 728 px et l’en-tête client débordait à 320 px. Retour à la ligne et contrôles Chromium. |
| SES-01 | P1 | Corrigé sur fixtures | Pendant le renouvellement du même compte, masquer le cadre, fermer la recherche et conserver la saisie en mémoire. Refus ou délai dépassé entraînent le démontage. |
| FIN-01 | P0 | Isolé | IAM signalé par AI Studio, non reproduit. Deux modèles Stripe confirmés par Work. Webhook suspendu même si IAM change. Rapprocher preuves, doublons et écritures avant activation. |
| FIN-02 | P0 | Atténué sur émulateur | SDK client, opérateur fictif et commande payée préchargée. Double approbation et refus tardif vérifiés en USD, DOP et HTG. Restent le checkout complet, les litiges, le plafond et la fraîcheur de session. |
| FIN-03 | P1 | Partiel | SDK client et opérateur fictif sur émulateur. Création, approbation concurrente, refus et rejeu vérifiés dans les trois devises. Ni barème ni réception des fonds réels vérifiés. |
| FIN-06 | P1 | Partiel | Le formulaire pouvait enregistrer un montant net périmé. Le service recalcule le devis avant création. 39 refus vérifiés en isolation. La détection du catalogue vide ne garantit pas la prise en compte simultanée de sa première publication. |
| FIN-07 | P1 | Corrigé sur émulateur | Une réponse perdue pouvait créer une seconde demande. Clé de tentative en mémoire, comparaison du contenu et relecture serveur. Protection limitée à la tentative courante du formulaire. |
| FIN-05 | P0 | Isolé sur doubles | C3 couvre un remboursement intégral sur une ligne synthétique. Identités, second facteur, échec de livraison et confirmation simulés. Aucun barème actif. Restent la concurrence sur transport réel des émulateurs, les cas partiels, la revue des blocages après conflit et les paramètres métier. Ne pas raccorder au parcours financier historique. |
| SEC-01 | P0 | Partiel | 185 contrôles des règles originales et 48 supplémentaires avec liste administrative fictive. Dépôts et remboursements exercés en transactions SDK avec identités simulées. Conserver la séparation avec les droits réels. Voir LOY-01. |
| SEC-02 | P1 | Corrigé en isolation | Le gestionnaire partagé sérialisait les données du compte et le chemin Firestore dans la console et les exceptions. Messages fixes et codes bornés, quotas détectables. Vérification limitée à ce gestionnaire. |
| INF-01 | P0 | Isolé | Les routeurs de démonstration dépendent du SDK Admin. Garder hors Starter jusqu’à preuve REST ou SDK client avec règles équivalentes. |
| LOY-01 | P1 | Résolu sur candidate A4 | Référence historique —  Six conversions refusées par les règles originales à la limite de 1 000 expressions. Aucun mouvement partiel. Six réussites sur variante temporaire seulement. Lecture du profil privé retirée de la commande. Crédit unique et annulation si le profil cible manque vérifiés sur double. Crédit SDK de bout en bout encore à prouver avec O-07. |
| LOY-02 | P1 | Corrigé en isolation | Le crédit dépendait du taux local. Relecture transactionnelle du taux, contrôle du profil actif et du crédit confirmé. Six reprises sur changement de taux vérifiées en essai combiné. LOY-01 reste ouvert. |
| PROF-01 | P1 | Résolu sur candidate A4 | Référence historique —  Même limite pour rattachement du parrain et demande de suppression sur trois profils. Préférences et PIN fonctionnent. Les cinq contrôles de champs déplacés dans la variante locale permettent ces écritures et refusent le remplacement du parrain. |
| O-06 | P1 | Corrigé en isolation | Une tentative sans coupon pouvait récupérer le reçu d’un autre panier pour la même clé. Comparaison des achats et contrôle du statut de paiement avant restitution. Relance automatique limitée au même produit en attente ou en cours, sans remboursement ni référence fournisseur. |
| O-07 | P1 | Résolu sur candidate A4 | Référence historique —  La recherche bornée au propriétaire et à la clé exacte franchit la lecture initiale. En USD, DOP et HTG, la création atomique atteint ensuite la limite de 1 000 expressions sur émulateur, y compris avec la variante fidélité. Aucune mutation partielle. La variante combinée réussit les trois achats et leurs reprises sur les deux bases locales. Conserver le blocage tant que les règles de référence échouent. |
| O-08 | P1 | Corrigé en isolation | Les quantités fractionnaires étaient arrondies pour le calcul et conservées telles quelles dans la commande. Le service les refuse et vérifie les montants, le propriétaire, la devise et la précision du solde avant toute écriture. |
| O-09 | P1 | Corrigé en isolation | Le portefeuille raccourcissait la destination à la création et à la reprise. Contrôle du schéma courant avant débit et comparaison intégrale au reçu enregistré, sans dépendre du maintien du produit au catalogue. Preuves sur doubles et refus de champ inattendu sur émulateur. O-07 reste ouvert. |
| O-10 | P1 | Corrigé sur émulateur | Le formulaire manuel pouvait livrer une commande après remboursement et écraser les codes lors du changement de statut. Relecture transactionnelle avant notification, contrôle de la demande, de la version et des preuves de livraison. Vérifié avec opérateur fictif dans les trois devises. |
| O-11 | P1 | Vérifié en isolation | La lecture infructueuse d’une référence fournisseur pouvait déclencher une nouvelle création. Les deux routes séparent désormais la consultation de la création et conditionnent les écritures à la version de la commande. Conflit de remboursement vérifié sur base nommée avec Auth Emulator. La concurrence entre instances et les garanties du fournisseur restent hors preuve. |
| O-12 | P1 | Corrigé côté client | Le paiement pouvait reprendre le profil ou les paramètres de l’appelant en cas de document absent. Profil contrôlé sous émulateur, identité du reçu et repli manuel vérifiés sur double. Rejouer le succès après résolution de O-07. |
| O-13 | P1 | Corrigé en isolation | Une configuration locale périmée pouvait déclencher une demande automatique après enregistrement manuel. La confirmation exige le produit et la décision de la transaction. Une reprise refuse aussi un reçu invalide. Première création sur double, reprises sur émulateur. |
| O-14 | P1 | Corrigé en isolation | Un panier périmé ou une liste vide pouvait autoriser une devise désactivée. Contrôle commun avant débit ou devis. Refus vérifiés dans les trois devises et récupération du reçu vérifiée sur variante locale. |
| OCR-01 | P1 | Vérifié sur doubles | Authentification avant analyse JSON, refus 401 et 403, quota par UID et succès vérifiés. Les erreurs brutes ne sont plus journalisées. Annulation et reprise manuelle exercées dans Chromium. La vérification Firebase et la précision du modèle réel restent hors recette. |
| CAT-02 | P1 | Partiel | Deux appels superflus supprimés sur le trajet Clients, Commande, Clients. Le repli historique peut encore lire jusqu’à 15 000 documents par collection. Mesurer la pagination et les abonnements sans tronquer les résultats. |
| STR-01 | P1 | Corrigé sur doubles | Découverte administrative limitée à trois pages de 40 et 40 tentatives de création. Déduplication par session, transaction et intention de paiement dans la fenêtre examinée. Un échec de page conserve les enregistrements confirmés. La vérification manuelle refuse les discordances de session, paiement et mode. Aucun rapprochement global de l’historique. |
| IAM-01 | P1 | Isolé sur émulateurs | Trois rôles, second facteur simulé, révocation de session et reprise d’une décision persistée entre processus vérifiés localement. Une interruption pendant la révocation maintient le verrou et nécessite une revue. La conservation hors émulateur, la migration sous règles et les modalités de récupération réelles restent hors périmètre de cette preuve. |
| MOD-01 | P2 | Ouvert | Extraire progressivement les responsabilités des monolithes sous tests. |
| INF-02 | P2 | Partiel | Le plafond de clés du limiteur Stripe et OCR est appliqué par instance. Une clé inconnue attend une expiration quand la capacité est atteinte. Les quotas actifs sont conservés. La coordination entre instances reste ouverte. |
| GUE-01 | P2 | Partiel, HTTPS local vérifié | Chromium conserve deux preuves signées distinctes sur le serveur HTTPS local. Lien copié, référence mélangée ou cookie effacé donnent un statut indisponible. Vérifier encore le domaine cible et le suivi de livraison après validation manuelle. |
| STR-02 | P1 | Corrigé en isolation | Les retours ne prennent plus leur destination dans Origin. APP_URL est prioritaire. Une origine incompatible est refusée avant création sur les trois routes. Quantités fractionnaires et supérieures à 500 refusées au calcul et lors de la découverte. |
| STR-03 | P1 | Corrigé en isolation | Le contrôle d’existence seul permettait une décision ou un solde obsolète. Préconditions de version REST vérifiées sur émulateur pour les crédits et sur double pour les commandes produit. Le traitement externe éventuel avant commit reste hors de la garantie atomique. Maintenir le verrou FIN-01. |
| STR-04 | P1 | Corrigé sur doubles | Approbation et rejet contrôlent la référence exacte, le mode actif et la configuration. Une transaction hors mode ne peut plus être classée comme approuvée en simulation. Les états finaux sont préservés lors du rejet et de la vérification. |
| STR-05 | P1 | Résolu sur candidate A4 | Référence historique —  Avec opérateur fictif, création REST d’une commande produit refusée à la limite de 1 000 expressions dans les trois devises, invité et client. Aucun changement partiel. Reprendre avec O-07 sans séparer les écritures atomiques. Livraison GUE-01 non prouvée. |
| STR-06 | P1 | Partiel | Le premier essai permet les six créations produit mais les trois groupes de refus de champs restent non concluants. La variante temporaire --stripe-guard-trial vérifie aussi les 18 refus de champs sans dépassement. Résultat expérimental uniquement, STR-05 et les limites des règles de référence restent ouverts. |
| STR-07 | P1 | Corrigé en isolation | Une reprise pouvait associer une session ouverte à un devis différent ou recommencer après échec de lecture. Reprise connectée contrôlée sur doubles et recherche bornée sur émulateur. Une création concurrente refusée ne donne plus de faux succès. Recherche REST vérifiée aussi sur base nommée locale. La reprise navigateur après incident reste à vérifier. |
| STR-08 | P1 | Corrigé sur doubles | Les preuves Stripe incomplètes ou divergentes ne permettent plus de valider la transaction. La destination est vérifiée avant paiement et conservée entière dans la limite de la commande. Les anciennes sessions incomplètes nécessitent un contrôle manuel. STR-05 reste ouvert. |
| STR-09 | P1 | Corrigé sur doubles | Les erreurs techniques inattendues de paiement et d’administration étaient renvoyées au navigateur ou inscrites dans le dépôt historique. Messages fixes sur neuf parcours testés. Le gestionnaire de webhook ne journalise plus les identifiants d’événements ni les exceptions brutes. Verrou conservé. |
| PWA-01 | P2 | Vérifié sous Chromium | Le manifeste et les liens utilisent le PNG existant de 1758 × 1758. Décodage, intégrité du cache et navigation hors ligne vérifiés. Installation native iOS et Android non testée. |
| QA-01 | P3 | Ouvert | La suite hors réseau couvre aussi les tests hors utils. Contrôles des règles intégrés à verify-local.mjs. Nettoyer les avertissements et revoir le badge de prix en cache. |
| QA-02 | P1 | Partiel | Le routeur embarqué de Firestore Emulator applique les règles sans port. Sur la base locale par défaut, session Auth Emulator, refus REST directs et confirmations concurrentes de livraison simulée vérifiés. Le mode --audit contrôle aussi les résultats financiers par devise et signale tout blocage par un code non nul. Les quatre suites financières passent aussi par --audit-named avec vérification de la base témoin. Les 24 groupes bloqués subsistent. Sessions Auth Emulator et accès REST vérifiés sur base nommée pour la livraison et la synchronisation. Étendre la preuve aux autres modules. |
| MKT-01 | P2 | Vérifié sur fixtures | Simulation différée bornée à la requête, statistiques et suppression sur retrait du consentement. Aucune garantie de reprise après redémarrage ni de coordination des minuteries entre instances. Conserver le transport externe désactivé. |
| MKT-02 | P1 | Corrigé sur double | L’édition administrative conserve désormais le compteur et la dernière commande en transaction. Tester l’achat complet avec coupon sous règles et depuis la boutique lors de la recette générale. |
| MKT-03 | P1 | Partiel | Les conversions implicites de données de coupon sont écartées au paiement. Dernière utilisation et rejeu vérifiés avec la variante locale sur deux bases. Sous règles originales, plafond atteint sans mutation. Poursuivre les contrôles du pourcentage et du parcours boutique. |
| MKT-04 | P1 | Corrigé en isolation | Le paiement direct pouvait ignorer un coupon absent et poursuivre au plein tarif. Lecture stricte commune, refus avant création de session et contrôle du montant confirmé par le client actuel. Contrôles HTTP et REST sur doubles. Parcours visuel et consommation à la clôture Stripe hors preuve. |
| MKT-05 | P1 | Partiel | Codes incohérents et bonus nul traités. La commande avec parrain qualifié dépasse 1 000 expressions en USD, DOP et HTG, y compris sur la variante combinée. Aucun mouvement partiel. Crédit unique et rejeu vérifiés sur double et en émulation avec --referral-trial uniquement. 18 refus supplémentaires sans dépassement sur cette variante. |
| MKT-06 | P1 | Corrigé en isolation | Les valeurs par défaut de présentation pouvaient qualifier un profil incomplet. Vérification des champs persistés avant calcul du bonus. Neuf cas sur doubles et parcours valides sur émulateur expérimental. |
| FIN-04 | P1 | Corrigé sur doubles | Un reçu incohérent avec la devise, le montant ou l’événement est masqué. Un rejeu avec rattachement de paiement divergent passe en revue. Fiche vérifiée sous Chromium sur doubles et avec les émulateurs Auth et Firestore locaux. Maintenir FIN-01. |

## 16 décembre 2026 · A4 validé en isolation

Base ddba43a5a2882f13e98e799e970b3fbb2228ffbe. [Candidate 1e386271d7dc1994545c960cf39bbacc84665485 et recette](knowledge-base/A4.md). 24/24 sur la proposition séparée. Référence inchangée à 27/51, candidate à 51/51 sur deux bases, 185 contrôles, 48 opérateur, 68 refus, six courses coupons, 239 tests, Chromium, Auth Emulator, TypeScript, ESLint et Vite/PWA réussis. La validation isolée ne vaut ni approbation Studio ni autorisation de déployer.
SEC-01 et STR-06 bénéficient des contrôles de refus sur la candidate. Les habilitations réelles et IAM restent hors périmètre. Les descriptions historiques ci-dessus concernent les règles originales.

## AC7-01 · P1 ouvert · 18 décembre 2026
Le stockage SQLite local ne garantit pas la persistance multi-instance. Maintenir les routes fermées avant autorité serveur, stockage partagé contrôlé et source exhaustive. Voir [recette](ADMIN_CENTER_7.md).

## AC7-01 · complément après 7a77990 · ouvert
Le service local sait révoquer et surveiller. Restent l’annuaire et les sessions vérifiées, la persistance partagée et les sources filtrées. Conserver les routes fermées. Voir [actions](ADMIN_CENTER_7.md).

## AC7-01 · CMS après 2121e7b · ouvert
Les éditions privées persistent en SQLite local. Ne pas monter la route sans stockage partagé, vérification des sessions et médiathèque de confiance. Prévoir gestion des clés et séparation physique des copies de secours.

## AC7-02 · après dff984c · correctif sur develop, recette ouverte
La synchronisation HEXZ pouvait enregistrer un brouillon et la sauvegarde complète pouvait écraser des réglages concurrents. Tests sur double réussis. Vérifier les parcours multi-session avec les règles sous émulateur. Les écritures de catalogue en lots restent distinctes de la transaction de paramètres.

## AC7-03 · ouvert · 18 décembre 2026 · [cf3e34c](https://github.com/caciquEmpires/e-topup/commit/cf3e34cec957024f0ad9c8b95f13a3eb7cdfc5cf)
Ne pas monter le routeur financier tant que l’inventaire indépendant, les ouvertures et identités vérifiées, l’audit partagé et la recette des règles ne sont pas disponibles. Les volumes hors plafond sont refusés. Aucun relevé tronqué présenté comme exhaustif.

## AC7-01 · actualisation Extensions · [7be7b08](https://github.com/caciquEmpires/e-topup/commit/7be7b082a8535ace9d3e21118a469944a51b05a5)
Le panneau pilote maintenant le registre privé sur serveur local. Le blocage partagé reste ouvert. Le serveur public doit rester sans montage de ce routeur tant que l’autorité et la persistance partagée ne sont pas opérationnelles.

## AC7-03 · suivi du 18 décembre 2026 · [b8ca4b3](https://github.com/caciquEmpires/e-topup/commit/b8ca4b3289c831aedb27074c58f3c63f02343a51)
Raccordement du panneau validé localement. Fournir l’inventaire indépendant et exhaustif avec clôture stable, les ouvertures et écritures ordonnées, l’autorité de session et l’audit partagé. Tester les refus sous émulateur Firestore avant montage public. Vérifier aussi les filtres de synthèse dans Studio, texte rogné sous Chromium isolé.

## AC7-04 · Fournisseurs · ouvert le 18 décembre 2026 · [d97850f](https://github.com/caciquEmpires/e-topup/commit/d97850fb7772eafca01c1763df81623f07558814)
Fournir les adaptateurs autorisés de catalogue et de flux, leurs délais et limites contractuelles. Vérifier les identifiants techniques affichables et la reprise en environnement de test fournisseur. Avant tout montage public, relier les sessions vérifiées et le stockage partagé, contrôler la concurrence entre instances et mesurer les lectures des adaptateurs. Les doubles ne valident aucun contrat externe.

## AC7-05 · Outils · ouvert le 18 décembre 2026 · [d922ca0](https://github.com/caciquEmpires/e-topup/commit/d922ca0e999ba3c6e0a5d7a13d16fd987d0c6f1b)
Raccorder le journal à une autorité de session et une persistance partagée, vérifier rétention et reprise de pagination entre instances. Préparer séparément la gestion des clés de sauvegarde et le parcours de récupération sur copie isolée. Aucun montage public ni restauration sur base active.

## AC7-06 · Utilisateurs · ouvert le 18 décembre 2026 · [dd2bf3e](https://github.com/caciquEmpires/e-topup/commit/dd2bf3ea6369354c0cd9be16ab8a9b110a1fdf23)
Raccorder annuaire de confiance, sessions déléguées, preuve serveur du second facteur et persistance partagée. Vérifier les révocations entre instances et le renouvellement des confirmations. Relier le droit incidents.manage au traitement des incidents. Aucun montage public ni modification de comptes réels.

## AC7-07 · Apparence · ouvert le 19 décembre 2026 · [f3696b6](https://github.com/caciquEmpires/e-topup/commit/f3696b697544b2ebc3d2df5035736a6dac55bf64)
Relier la gestion des versions et le circuit de validation au panneau, prévoir la suppression sûre des pages référencées et la gestion des nouveaux médias. Compléter la prévisualisation du catalogue. Valider sessions, stockage partagé et droits en isolation avec Studio. L’édition privée ne déploie rien sur la boutique publique.

## AGENT-01 · ouvert · 19 décembre 2026
[Agent Program 1.0](AGENT_PROGRAM.md) : arbitrer migration fonds/récompenses, retour éventuel au statut client, taux et priorité des commissions, marge/arrondis, seuils de vérification, frais partenaire et contrat OTOSOL. Dépendances : autorité serveur, persistance partagée, audit, règles sous émulateur. Aucun parcours financier réel avant validation; travaux indépendants autorisés en isolation.

## AC7-04 et AC7-06 · suivi du 19 décembre 2026 · [5022074](https://github.com/caciquEmpires/e-topup/commit/5022074887997e4cb719509734b5c74fb04bf24c)
Droit incidents.manage raccordé au service privé. Restent le parcours visuel approuvé, l’annuaire et la persistance partagée, puis la recette des adaptateurs en isolation. Prévoir le traitement des dossiers après expiration de délégation par le gestionnaire habilité. Ne pas clôturer sur simple déclaration du réviseur.

## 19 décembre 2026 · UI-AC-01 · [d36491d](https://github.com/caciquEmpires/e-topup/commit/d36491d73e00ada553db3a431956475bab321a82)

AC7-04 et AC7-06 · Panneau incidents raccordé. Le serveur refusait déjà l’investigation par un tiers, mais autorisait la reprise par un gestionnaire avant révocation. Correction contrôlée en HTTP et Chromium. Reprise refusée par défaut pour une ancienne attribution sans preuve, une délégation simplement expirée ou une révocation non vérifiable. Tester la réattribution après renouvellement avec l’annuaire cible avant clôture. Recette Google AI Studio à rejouer sur copie isolée avec le compte personnel uniquement. Vérifier l’admission des réviseurs sur l’hôte privé, l’annuaire, la persistance partagée et les adaptateurs. Aucune activation en production.


## 19 décembre 2026 · UI-PWA-01 v1.1 · [dca355f](https://github.com/caciquEmpires/e-topup/commit/dca355f2a513e06ac8a2bf624a37352d40a899cb)

Recette appareils ouverte. L’absence d’événement natif ne prouve ni installation ni incompatibilité. Le stockage bloqué limite le report à la page courante. Acceptation, refus, mode autonome, appinstalled, profil iPad, délai J+7, stockage bloqué et changements de compte testés par simulation. Vérifier sur iPhone/iPad, Android et ordinateur compatibles l’installation, le lancement, la détection et la connexion Google réelle. Recette Studio sur compte personnel en attente.


## 19 décembre 2026 · Démarrage UI-PWA-01 v1.1 · [19898c6](https://github.com/caciquEmpires/e-topup/commit/19898c618f92f9c9c0fb9ede70ab02e90f159aee)

Écran vide avant montage de React corrigé pour les cas vérifiés. La racine HTML vide et le script synchrone registerSW pouvaient retarder tout affichage. Le message HTML bilingue reprend le symbole officiel et le style existant, sans données privées ni commandes fictives. Le mode script-defer du plugin exige de rétablir explicitement skipWaiting et clientsClaim. Le test de prise de contrôle a détecté cette régression puis validé la correction. Les états natifs d’installation, le délai J+7 et les comptes restent simulés. Installation physique, authentification Google réelle et recette Studio à vérifier sur appareils compatibles avec le compte personnel. Le message de démarrage nécessite la réception du HTML. Il ne permet pas de démarrer la boutique sans JavaScript.


## 19 décembre 2026 · Reprise après expiration · [6d8ea16](https://github.com/caciquEmpires/e-topup/commit/6d8ea167b5043bda5cebc36ba792cf2e38b0b12f)

AC7-04 / AC7-06 · L’expiration fermait l’accès et empêchait aussi de confirmer le retrait requis pour libérer les dossiers. Correction vérifiée avec refus sans second facteur, annulation si le journal échoue et rejet d’une confirmation concurrente ou antérieure au renouvellement. AC7-04 et AC7-06 restent ouverts. La recette utilise Express, SQLite temporaire, annuaire et sessions de test. Une attribution sans preuve exploitable ou un profil retiré de l’annuaire demeure bloqué. Vérifier les profils désactivés, la persistance partagée et les adaptateurs privés avant livraison. Recette AI Studio à rejouer sur copie isolée du commit avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Outils · Journal multi-instance · [e7d480c](https://github.com/caciquEmpires/e-topup/commit/e7d480cf8d9e3686dee802eec8268de5ebdcd713)

AC7-05 · Le changement d’instance interrompait les pages du journal. La reprise est vérifiée sur deux serveurs locaux avec échéance fixe et refus de ligne manquante. AC7-05 reste ouvert. L’hôte privé doit fournir une identité vérifiée, une source commune cohérente et la configuration dédiée. Définir la rétention, tester la rotation sur l’hébergement cible et valider la récupération sur copie isolée. Le contrôle de continuité porte sur la prochaine ligne visible, sans garantie d’exhaustivité de tout l’historique. Aucune purge effectuée hors tests.


## 19 décembre 2026 · Contrôle de restauration CMS · [86a21f2](https://github.com/caciquEmpires/e-topup/commit/86a21f2e61bb29a75937ddc0a735eebdf1c301da)

AC7-05 / AC7-07 · Contrôle de récupération sans persistance du contenu vérifié. Une modification de droits ou du second facteur pendant l’opération bloque désormais la restitution de l’archive ou la validation de la reprise. AC7-05 et AC7-07 restent ouverts. La commande est réservée au serveur privé. Aucun bouton de restauration ni route publique. L’hôte doit garantir un fichier de secours distinct, la conservation sécurisée des archives et des clés, leur rotation et la disponibilité réelle des médias. Rejouer sur copie isolée du commit dans AI Studio avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Extensions et Apparence · [b85274a](https://github.com/caciquEmpires/e-topup/commit/b85274a75e56ec124e3d7ef10c24ae714cf0257c)

AC7-01 / AC7-07 · Les formulaires partageaient le même contexte par périmètre. Une révocation pendant la résolution de la médiathèque pouvait aussi laisser aboutir une sauvegarde. Les contrôles rejettent les contextes périmés et les retraits d’accès intervenant pendant l’opération. AC7-01 et AC7-07 restent ouverts. L’hôte privé doit fournir une session vérifiée à chaque requête, actualiser la version de la politique après changement de droits et garantir une persistance commune. Tester le changement de compte sur cet hôte et rejouer la recette sur copie isolée avec le compte personnel AI Studio. Navigateur connecté indisponible.


## 19 décembre 2026 · Finances · [b5c978c](https://github.com/caciquEmpires/e-topup/commit/b5c978c79ecc36e34cd1ff0ae31882b4580cf04f)

AC7-03 reste ouvert. Une écriture antérieure cohérente ne démontre ni son immédiate antériorité ni l’exhaustivité du lot. Fournir un inventaire indépendant ordonné, confirmer la couverture des historiques et les horodatages serveur, vérifier les identités, l’audit partagé et les règles sous émulateur avant montage privé. Recette AI Studio sur copie isolée avec compte personnel en attente, navigateur connecté indisponible. Tester également les références manquantes, collisions entre portefeuilles, écritures postérieures à la clôture et lots de 60 et 61 documents.


## 19 décembre 2026 · Fournisseurs · [91d6fa0](https://github.com/caciquEmpires/e-topup/commit/91d6fa0c3e5187c8a1a886146f73f4c712873358)

AC7-04 reste ouvert. La réservation suppose une base SQLite commune et une horloge cohérente. Une requête déjà partie peut survivre à l’expiration. Configurer les délais, les limites contractuelles et les adaptateurs autorisés, puis tester la reprise en environnement fournisseur isolé. Vérifier la persistance sur l’hôte privé avant raccordement. Recette AI Studio sur compte personnel en attente, navigateur connecté indisponible. Rejouer une interruption de processus et confirmer la reprise après 60 secondes.


## 19 décembre 2026 · Utilisateurs · [946ecdd](https://github.com/caciquEmpires/e-topup/commit/946ecdddba541b266bc64b6ce1b57ddeac2a6e10)

AC7-06 reste ouvert. Sur hôte privé, vérifier l’annuaire, les sessions et la preuve MFA serveur, l’horodatage authTime stable et les horloges synchronisées, puis rejouer les révocations avec un stockage commun durable. La liaison à authTime ne distingue pas deux authentifications ayant le même horodatage. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Vérifier également le renouvellement de la revue après rotation de la clé dédiée sur copie isolée.


## 19 décembre 2026 · Paramètres · [59afcc2](https://github.com/caciquEmpires/e-topup/commit/59afcc24e543efc8f8ac498c4b632c6e37db9442)

AC7-02 reste ouvert. Rejouer sous émulateur avec deux sessions et les règles cibles, y compris refus administrateur et absence de storeSettings/public. La transaction exige désormais ce document initialisé par le parcours historique. Si la mise à jour de sa version échoue, la modification de méthode est annulée. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Contrôler aussi la visibilité du changement après invalidation des caches sur un second navigateur.


## 19 décembre 2026 · Outils et restauration CMS · [92c143d](https://github.com/caciquEmpires/e-topup/commit/92c143d90cfee1c3b1e3f6707bdd64a6d7c11a72)

AC7-05 et AC7-07 restent ouverts. Valider sur hôte privé la séparation physique des copies, les clés, la médiathèque, la preuve MFA serveur et la rétention du journal. La relecture vérifie la ligne au moment de son insertion. Elle ne détecte pas les altérations ultérieures du journal. Recette personnelle AI Studio en attente, navigateur connecté indisponible. Rejouer la récupération sur copie vide avec boutique désactivée puis réactivée en environnement isolé.


## 19 décembre 2026 · Extensions et Fournisseurs · [497746e](https://github.com/caciquEmpires/e-topup/commit/497746e05acf41f7bfd945762cc2b56f3ae03b6d)

AC7-01 et AC7-04 restent ouverts. Vérifier les sessions et la persistance commune sur hôte privé, les délais des adaptateurs et la reprise sur flux fournisseur autorisé en environnement isolé. Un appel déjà parti peut se terminer. La synchronisation historique HEXZ et la boutique publique restent inchangées. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Rejouer la désactivation puis la réactivation entre deux pages depuis deux instances de test.
