# Progression E-TOPUP Development Mode 2.0

**100 % · 24 jalons validés sur 24 en isolation**

Le dénominateur est le catalogue des jalons ci-dessous. Un jalon vaut un point lorsque son critère est utilisable et vérifié en environnement isolé. Les travaux conçus, développés ou intégrés sans validation restent à zéro. Les simulations sont signalées. La livraison production constitue une décision ultérieure distincte.

**Recette isolée terminée le 16 décembre 2026.** [Dossier A4 pour Google AI Studio](knowledge-base/A4.md). Validation hébergée et déploiement hors périmètre.

| Phase | Jalons et critère principal | État |
| --- | --- | --- |
| 1 · Admin Center | F1 Cadre, navigation et thèmes sur routes historiques | **Validé sur fixtures**. Huit modules embarqués, deux thèmes et cinq liens historiques. |
| 1 · Admin Center | F2 Authentification, session et restrictions d’accès | **Validé sur fixtures**. Session, renouvellement et refus sur interface historique et Express avec identités synthétiques, en complément des émulateurs. |
| 1 · Admin Center | F3 Indicateurs et recherche administrative | **Validé sur fixtures**. Indicateurs raccordés du tableau de bord et d’e-Wallet, recherche d’outils, états de chargement et refus, calculs et périmètres vérifiés. |
| 1 · Admin Center | F4 Continuité boutique, marchand et responsive | **Validé sur fixtures**. Boutique jusqu’au formulaire invité et historique marchand jusqu’au brouillon sur cinq largeurs. |
| 2 · Commerce | C1 Commandes en lecture, liste ciblée, fiche et RBAC+ | **Validé sur fixtures** pour une partition. Filtres de période UTC, paiement et livraison. Transfert entre deux périmètres contrôlé côté serveur. |
| 2 · Commerce | C2 Création/OCR, preuve, suivi, reçu et historique | **Validé sur fixtures**. Saisie et OCR sur double jusqu’au brouillon. Création idempotente, paiement simulé, suivi, reçu privé et historique vérifiés sur émulateurs locaux. |
| 2 · Commerce | C3 Incidents, notifications, automation et remboursement approuvé | **Validé sur fixtures**. Incident et rappel différé sous session active. Décision explicite, réservation, réponse ambiguë et rapprochement du remboursement intégral sur double. |
| 2 · Commerce | C4 Catalogue commercial, variantes, catégories et marques | **Validé sur fixtures**. Produits, variantes, référentiels et offres multi-marchés avec validation et droits distincts de publication. Aperçu d’une révision immuable. |
| 2 · Commerce | C5 Synchronisation, sources multiples, prix et disponibilité | **Validé sur fixtures**. Adaptateur du catalogue HEXZ historique, associations multi-sources, stocks versionnés et prix par marché et devise. |
| 2 · Commerce | C6 Comptes clients, historique, préférences et assistance | **Validé sur fixtures**. Profils et historique paginés, préférences de langue et thème, ouverture et clôture de dossiers d’assistance locaux. |
| 2 · Commerce | C7 Portefeuilles et rapprochements par devise | **Validé sur fixtures**. Rapprochement par portefeuille en HTG, DOP et USD, chaîne des écritures, écart et rapport privé contrôlés sur API Express. |
| 2 · Commerce | C8 Finance, export et surveillance fournisseur | **Validé sur fixtures**. Rapprochement des écritures historiques, export CSV et incidents fournisseur avec rétablissement. |
| 3 · CMS | M1 Pages, sections et contenus localisés | **Validé sur fixtures**. Pages et sections en français et espagnol avec validation des liens, médias et textes. |
| 3 · CMS | M2 Menus, navigation et priorisation commerciale | **Validé sur fixtures**. Menus classés, pages et accès commerciaux ordonnés vers les deux catégories dans le portail client local. |
| 3 · CMS | M3 Médias, bannières et thèmes de boutique | **Validé sur fixtures**. Bibliothèque restreinte au logo autorisé, réutilisation en bannière bilingue, thème du brouillon et édition locale vérifiés dans Chromium. |
| 3 · CMS | M4 Aperçu, brouillon, version et publication contrôlée | **Validé sur fixtures**. Aperçu local, publication par droit distinct, historique immuable et restauration en brouillon. |
| 4 · Extensions | E1 Gestionnaire de modules et d’extensions | **Validé sur fixtures**. Registre, dépendances, activation, conservation et raccordement CMS, campagnes et statistiques vérifiés sur API. |
| 4 · Extensions | E2 Stripe et PayPal sur doubles, autres connecteurs configurables | **Validé sur fixtures**. Quatre sources synthétiques, paramètres bornés, contrôle des preuves et du reçu. Aucun protocole marchand actif. |
| 4 · Extensions | E3 Coupons, promotions et campagnes | **Validé sur fixtures**. Campagne, création et édition du coupon, remise fixe ou proportionnelle, commande portefeuille, rejeu et dernière utilisation concurrente. |
| 4 · Extensions | E4 Notifications, automatisations et statistiques marketing | **Validé sur fixtures**. Notifications localisées, simulation différée sous session active, consentement, quota, déduplication et compteurs privés. |
| 5 · Administration | A1 Rôles, permissions et périmètres multi-modules | **Validé sur fixtures**. Trois rôles temporaires sous Auth et Firestore locaux avec second facteur simulé, changement de périmètre et révocation. Reprise du compte synthétique après interruption avec conservation des refus. |
| 5 · Administration | A2 Journal d’audit, incidents et surveillance | **Validé sur fixtures**. Journal transverse paginé, consultation des reçus, suivi des incidents et reprise explicite des campagnes différées sur API locale. |
| 5 · Administration | A3 Sauvegarde, restauration et diagnostic | **Validé sur fixtures**. Restauration Git indépendante et aller-retour chiffré des versions CMS et de trois relevés synthétiques, diagnostic comparé. |
| 5 · Administration | A4 Recette générale et version candidate | Validé en isolation sur firestore.a4.rules, 51/51. Référence inchangée, 27/51. |

## Session du 11 décembre 2026

Progression depuis la préparation de la PR #8. Base main vérifiée au SHA `f0b667b52c1bcd42bd6f1c66c9238878c3890fa9`. Fusions locales #3 `f8b2bc0`, #5 `429e566`, #4 `f038330`, #6 `588883d`. Contenus #7 `9316c3a` et #8 `a3cf3e9` consolidés sans modifier leurs PR. Les déclencheurs de déploiement externes restant indéterminés, develop demeure local.

Tranche Commandes concrète. Routes HTTP protégées par Auth Emulator, contexte commercial choisi côté serveur et lié à la finalisation. Registre, projection et audit écrits dans une seule transaction. Refus et révocation, pagination cohérente, liste et fiche intégrées derrière le mode de développement. Périmètre de démonstration explicitement attribué et données synthétiques. Le code métier normal garde ses destinations historiques.

La liste fusionne les sources dans une partition documentaire et lit deux documents de décision, plus au plus 26 lignes avec anticipation. Les index candidats combinent les filtres d’égalité effectivement sélectionnés, `createdAt DESC` et la clé du document. La vérification porte sur l’émulateur. L’activation des index physiques, le marché multiple et le parcours historique exceptionnel restent à traiter.

La recette HTTP a validé 30 commandes (25 puis 5), le rejeu identique du checkout, les accès concurrents, la révocation et le contrôle direct Firestore sur le projet démo. Le catalogue commercial permet de consulter, créer et modifier des brouillons, avec refus hors grant et contrôle des SKU et révisions. Chrome a vérifié connexion locale, liste, fiche en cinq sections, clavier, thème sombre, vue mobile et sauvegarde d’un brouillon. Lint, build et 113/113 tests de non-régression ont réussi. Les émulateurs ont été arrêtés. Les décisions et le mode de démarrage figurent dans [Déploiement](DEPLOYMENT.md). Les problèmes restent dans [le registre unique](DEVELOPMENT_ISSUES.md).

Prochaine étape concrète. Ajouter un test de transfert de périmètre et un filtre de période sur Commandes, puis poursuivre le catalogue indépendant avec l’administration des catégories et marques et la modélisation des offres par marché.

## Suite de la session du 11 décembre 2026

- Commandes. Les périodes UTC sont inclusives, avec exclusion des dates inconnues. Les filtres de paiement et de livraison s’appliquent en base. La recette de transfert vérifie la suppression de la projection d’origine, le nouvel accès, l’invalidation d’un curseur antérieur et la révocation. La limite nominale reste 26 lignes plus 2 lectures de décision sur une partition.
- Catalogue. Les offres portent une paire marché–devise et un prix décimal conservé à l’identique. La révision contrôle les modifications concurrentes. Les référentiels refusent les cycles hiérarchiques et le retrait d’une catégorie ou marque utilisée. Les anciens brouillons à prix unique sont convertis à la lecture vers l’offre du marché d’origine.
- Clients. Le checkout synthétique rattache une commande de la boutique à un profil du même périmètre. La fiche expose au plus dix commandes récentes, avec droits Clients et Commandes indépendants et masquage des coordonnées et montants. Un profil peut rester visible quand l’historique est refusé. Le transfert supprime l’accès via l’ancien profil.
- Publication. L’API GitHub signale zéro workflow, déploiement ou environnement et aucune branche develop distante. La liste des webhooks est inaccessible en lecture non authentifiée. Les déclencheurs externes restent indéterminés. La branche reste locale.

Sauvegarde du développement dans `79c8724`. TypeScript, build, 113 tests de non-régression, recette HTTP et recette Chrome réussis. Chrome a vérifié une période, une fiche accessible au clavier, une sous-catégorie, la persistance d’offres sur deux marchés et l’historique client. Les émulateurs ont été arrêtés. Les verrous sont préservés.

Prochaine tranche. Poursuivre la publication de catalogue sur fixtures, les associations fournisseur contrôlées et la pagination des clients. Pour Commandes, chiffrer les index physiques des combinaisons de filtres, puis traiter la preuve de paiement et les reçus dans le périmètre autorisé.

## Historique des critères avant les validations C7 et A3

Le **développement** compte les critères livrés en code ou en configuration locale. La **recette** compte les critères dont le fonctionnement a été démontré en environnement isolé. Dans la liste, **V** signifie développé et vérifié, **D** développé sans recette suffisante, et **—** reste à terminer. Un critère partiellement réalisé reste à terminer. Les fractions internes n’ajoutent aucun point aux 24 jalons officiels. Un jalon est validé lorsque ses critères sont tous vérifiés dans le périmètre convenu. La recette générale et la validation de mise en production restent distinctes.

| Jalon en cours | Critères d’acceptation | Développement | Recette |
| --- | --- | ---: | ---: |
| F1 | V cadre Admin Center et navigation. V thèmes et réorganisation mobile du cadre. — Parcours historiques vérifiés de bout en bout depuis les entrées administratives. | 2/3 | 2/3 |
| F2 | V connexion et session sur Auth Emulator. V refus de session ou de droits sur les routes isolées. D continuité des sessions et accès historiques hors démo. | 3/3 | 2/3 |
| F3 | D indicateurs du tableau de bord. D recherche d’outils. — états et calculs vérifiés sur des volumes et droits représentatifs. | 2/3 | 0/3 |
| F4 | V interface admin mobile. D intégration des routes Boutique et Marchand historiques. — recette responsive des deux parcours de bout en bout. | 2/3 | 1/3 |
| C2 | D saisie et OCR historiques raccordés. V contexte commercial et finalisation idempotente. D suivi et historique de la commande. — preuve de paiement corrélée. — reçu disponible dans la nouvelle fiche. | 3/5 | 1/5 |
| C5 | V plusieurs références fournisseur associables à un SKU, sans modifier son prix. V connecteur historique sur double. V synchronisation contrôlée sur doubles. V offre disponible et prix exact par marché et devise sur fixtures. | 4/4 | 4/4 |
| C7 | D vues clients et soldes par devise. D séparation des portefeuilles et cartes. — rapprochement et vérification des opérations par devise. | 2/3 | 0/3 |
| C8 | V fondations financières et fournisseur historiques. V exports et rapprochements vérifiés. V surveillance fournisseur avec incidents et disponibilité simulés. | 3/3 | 3/3 |
| E2 | V scénarios Stripe existants sur doubles de paiement. — PayPal sur doubles. — autres connecteurs configurables et testés. | 1/3 | 1/3 |
| E3 | D promotions et coupons historiques accessibles. — campagnes intégrées. — parcours promotionnel cohérent, vérifié de bout en bout. | 1/3 | 0/3 |
| A1 | V droits distincts Commandes, Catalogue et Clients sur fixtures. D gestion des périmètres dans le modèle serveur. — administration transverse des rôles et des refus avec recette. | 2/3 | 1/3 |
| A2 | V écritures d’audit transactionnelles Commandes. — journal transverse. — incidents et surveillance avec recette. | 1/3 | 1/3 |
| A3 | V sauvegarde Git autonome et somme SHA-256. V restauration en dépôt propre et contrôle intégral des objets Git. — sauvegarde et restauration de données sur fixtures. — diagnostics opérationnels. | 2/4 | 2/4 |

**C4 validé sur fixtures · développement 5/5, recette 5/5.** V produits et variantes avec SKU uniques. V catégories et marques avec intégrité des références. V prix et offres par marché et devise, y compris la lecture de l’ancien format. V édition protégée par révision et permission. V publication locale versionnée, prévisualisable, réservée à un droit distinct et indépendante des modifications ultérieures du brouillon.

**C6 validé sur fixtures · développement 5/5, recette 5/5.** V liste et fiche cloisonnées avec pagination. V historique avec contrôle des deux droits. V préférences révisées et autorisées. V ouverture et clôture d’un dossier d’assistance local. V historique parcourable au-delà de la première page, avec curseur lié au profil et invalidé après changement de droits ou transfert.

## Session Catalogue, Clients et sauvegardes

- Publication Catalogue. Une révision publiée sur fixtures reste immuable. Deux demandes simultanées sur la même révision produisent une seule version. La permission de modifier un brouillon ne suffit pas pour publier.
- Fournisseurs. Un SKU peut être lié à plusieurs fournisseurs de démo. Les références restent privées. L’association ne modifie ni le prix commercial ni la disponibilité.
- Clients. La recette parcourt 29 profils en deux pages et 12 commandes d’un profil en deux pages. Les curseurs sont chiffrés et liés au périmètre. La recette contrôle aussi les préférences, l’assistance et la disparition d’une commande transférée.
- Sauvegardes. Les états `a04460546853` et `d977e691f6b0` ont été restaurés depuis des bundles complets dans des clones neufs, avec contrôle de l’arbre, des objets et de l’absence de répertoire partagé. Le script versionné permet de répéter ce contrôle pour le dernier commit.

Prochaine tranche. Intégrer une synchronisation fournisseur sur doubles dans C5, poursuivre la preuve de paiement et les reçus dans C2 et éprouver la sauvegarde des données de démo dans A3.

## 11 décembre 2026 — reprise depuis 73827d8 puis f45d372

3/24 inchangé. C2, C5, C7, E2 et A1 avancent sans clôture. C5 traite une page privée de 25 changements sur double, sans publication ni modification des prix. Les imports explicites et les constructeurs des modules ont été corrigés. Les trois routeurs se chargent sous Node 22.24.0. TypeScript sans émission passe avec une configuration temporaire de résolution vers les dépendances locales existantes.

111/113 tests historiques réussis, deux essais HTTP Stripe interrompus sur fetch local. Les cinq tests complémentaires passent (node --test scripts/orders-lot1/finance.test.mjs src/utils/supplierDelta.test.ts). Les doubles vérifient les conflits de version et les refus, sans prouver les règles. Firestore Emulator échoue à initialiser la boucle réseau Windows. Reprendre la recette HTTP, les appels directs et les essais de règles avant validation. Aucune opération réelle.

## 11 décembre 2026 — rapprochement C7 et suivi C5/C8

C7 validé sur données isolées. Le relevé est borné à 30 portefeuilles et 250 mouvements par portefeuille. La recette distingue l’écart de 0,01 DOP des soldes conformes HTG et USD, les doublons, les ruptures de chaîne, les changements de propriétaire et de devise. Un historique incomplet exige une revue. Aucun solde n’est corrigé automatiquement.

C5/C8. La prévisualisation conserve les prix par marché et devise, borne les pages et masque les références privées. Le contrôle des droits et de la révision est renouvelé après lecture. A1. Les refus globaux sont opposables aux permissions spécifiques. Aucun branchement de production.

127/127 tests séquentiels dont Stripe avec HTTP en mémoire, TypeScript sans émission réussi avec les dépendances locales. Un essai parallèle a subi un arrêt du processus catalogue sous Windows. Le passage en série est reproductible sans modifier les assertions. Les tests TCP et l’émulateur restent distincts. Voir [la recette](knowledge-base/ISOLATED_CHECKS.md).

## 11 décembre 2026 — atelier de contenu et restauration

M1, M4 et A3 validés dans le périmètre isolé décrit dans la [recette](knowledge-base/ISOLATED_CHECKS.md). 132 tests sur 132 en série. Contrôle du CMS avec Express en mémoire et double transactionnel. L’outil local a généré un scénario, affiché sa version espagnole, décrit les modules et restauré le contenu avec les mêmes écarts. Le bundle e6b23a7 a été restauré et contrôlé par fsck. Ces essais ne couvrent ni l’interface définitive ni une sauvegarde Firebase réelle.

Les interfaces de boutique, la couverture graphique, l’intégration de nouveaux modules et l’exécution des règles dans Firestore Emulator restent à vérifier avant la recette globale. Conserver les parcours manuels et privilégier la corrélation de preuves serveur dans C2.

## 11 décembre 2026 — preuve, reçu et suivi d’incident

137/137 tests séquentiels hors réseau. Les nouveaux contrôles couvrent la signature interne, le refus des preuves contradictoires et du mode réel, le rejeu, le droit documentaire, les notifications simulées, les transitions d’incident et la révocation. Le lanceur de validation inclut aussi une vérification pour Firestore Emulator qui reste à exécuter. C2, C3, E2 et E4 restent ouverts.

Priorité suivante. Raccorder la revue des conflits aux commandes, vérifier les refus directs et l’isolation des données sous émulateur, puis intégrer les écrans selon les maquettes approuvées. Poursuivre les tranches indépendantes si les sockets demeurent bloquées.

## 11 décembre 2026 — reprise contrôlée de fbb6e10

La reprise manuelle de la tâche a retrouvé le même SHA local et distant. Aucun historique horaire antérieur n’était disponible. Pas de crédit supplémentaire. Le moteur Firestore Emulator 1.22.0 embarqué a traité 73 contrôles sous règles inchangées, dont 62 refus attendus, 6 succès et 5 lectures autorisées de documents absents. La [recette](knowledge-base/ISOLATED_CHECKS.md) distingue ce résultat du test intégré Firebase Auth et REST.

## 11 décembre 2026 — incidents et délégations

139 tests applicatifs en série et 81 contrôles supplémentaires avec le moteur Firestore embarqué. Ces derniers couvrent 70 refus, 6 succès et 5 documents absents dont la lecture est permise. L’accès aux preuves de résolution, dossiers, délégations et réservations de rôles est interdit en accès direct. Les essais Express et la vérification des règles sont distincts.

C3/A2. Deux affectations simultanées sur le double sérialisé donnent une seule transition. Une résolution nécessite une preuve vérifiée liée au dossier et à sa version. Une révocation ou un transfert du rattachement empêche la consultation. Aucun remboursement n’est déclenché par la résolution.

A1. En démonstration uniquement, un gestionnaire possédant lui-même le droit peut le déléguer à une cible préenregistrée. Les droits temporaires ne confèrent ni publication, ni export financier, ni nouvelle délégation. Tests des changements de périmètre et de version, de la révocation, de l’expiration et des refus explicites. Le deuxième facteur et les délais sont simulés. Aucune migration des rôles historiques.

## 11 décembre 2026 — contrôle de reprise, catalogue et navigation

Depuis 026e077, 140 tests applicatifs réussis en série, 83 vérifications du moteur Firestore dont 72 refus attendus. Le contrôle de la nouvelle collection est indépendant du double de stockage Express. Sur C5, une génération concurrente, une révocation, une offre ambiguë ou périmée empêchent l’utilisation de l’observation. Aucune commande fournisseur.

F1–F4 et C7. Chrome confirme les huit destinations historiques à la frontière du composant, les thèmes, le clavier, les refus et la reprise, les formats français des agrégats, les cartes séparées et une devise inaccessible. Les composants historiques sont remplacés dans cet essai. Les chiffres d’affaires, bénéfices, clients actifs et soldes fournisseurs restent à raccorder. Aucun nouveau jalon crédité.

Quatre déclenchements horaires enregistrés sans résultat ni nouveau SHA. La reprise interactive a retrouvé les modifications locales et relancé intégralement les tests interrompus.

## 11 décembre 2026 — extensions et campagnes

E1 validé sur fixtures. Les tests studio.test.ts et campaign.test.ts exercent le registre de neuf entrées, le noyau obligatoire, les huit désactivations et réactivations, les dépendances invalides, la conservation des versions, les effets sur la boutique et les routes marketing, les refus explicites, la génération périmée et une écriture d’audit par changement effectif. Portée du gestionnaire limitée à l’API et au lanceur isolé.

E3 et E4. Le montant provient du profil synthétique. Le calcul historique produit une remise simulée de 125 centimes sur 1 250. Deux demandes sur le double sérialisé ne consomment qu’une unité de quota. Un refus de consentement ne consomme rien. Aucune utilisation de coupon, commande ou communication externe.

141 tests Node réussis, TypeScript sans erreur, 89 contrôles des règles sur moteur embarqué (78 refus, 6 succès et 5 absences autorisées). Les événements de campagne et les audiences sont privés.

## 11 décembre 2026 — C5 et C8 validés sur fixtures

C5. Le normaliseur historique HEXZ est utilisé sur une page synthétique. Les contrôles de région produit, référence, section, devise fournisseur, coût et disponibilité précèdent toute sélection commerciale. Les épreuves de supply.test.ts et http-access.test.ts couvrent les sources concurrentes, les pages, les prix de vente en USD et HTG, la révocation, la péremption et un brouillon modifié à révision constante.

C8. Les écritures issues des fonctions historiques de remboursement et de conversion sur double sont rapprochées puis exportées. Le solde passe de 10 à 19 USD fictifs. Une inversion d’ordre déclenche la revue. Les essais wallets.test.ts portent sur trois devises et les droits d’export. Le suivi fournisseur consolide deux erreurs successives, distingue une observation expirée et signale une seule fois le rétablissement. Aucun fournisseur externe ni flux financier réel.

## 11 décembre 2026 — contrôle des règles et reprise A1

101 contrôles Firestore, dont 90 refus attendus. Les douze nouveaux refus concernent les écritures de remboursement et de fidélité sans justification, seules ou groupées avec le portefeuille, dans les trois devises. Aucune règle modifiée. Le build Vite et PWA réussit avec un avertissement de taille du paquet principal.

Le mécanisme expérimental de récupération du propriétaire reste isolé des comptes. Il vérifie deux signatures distinctes, la version, la révocation, une opposition, la durée et le rejeu. Le scénario préserve les refus et invalide la version précédente dans le modèle local. Le stockage persistant et la révocation des sessions Firebase sont hors de cette preuve. A1 reste ouvert.

Pour la reprise, lire le HEAD distant de develop et vérifier la copie locale avant la commande verify-local.mjs documentée dans la base de connaissances. Priorité aux contrôles positifs des écritures autorisées et aux parcours historiques. A4 attend les treize autres jalons.

## 11 décembre 2026 — dépôts manuels et cohérence du portefeuille

Départ develop `96893bbcf83480907a6c3e6211b6c331da3f9810`. L’approbation historique compare la fiche examinée au dépôt relu en transaction et contrôle le portefeuille et les montants au centième. Sur double, deux approbations simultanées ne créditent qu’une fois, y compris lors de la création du portefeuille. Les divergences testées laissent tous les documents intacts.

146 tests applicatifs, TypeScript, lint des règles et build Vite/PWA réussis. Le moteur Firestore embarqué vérifie 140 cas dont 123 refus, 12 succès et 5 absences autorisées. Les nouveaux succès concernent la création et la lecture de demandes en attente. Les approbations privilégiées sous règles et le contrôle du barème restent ouverts. Aucun jalon supplémentaire, 10/24.

## 11 décembre 2026 — E4 validé en simulation

Départ develop `28e25cd86909b3067d5a649ca2cfc03ec89ce70f`. La file de confirmation (proof.test.ts), les modèles localisés (actions.test.ts) et la campagne (campaign.test.ts) sont éprouvés séparément. Sur la route de campagne, huit attentes simultanées donnent une seule simulation et sept doublons. La neuvième demande est limitée. Une révocation de session empêche les écritures. Un retrait du consentement à l’échéance compte une suppression sans débit de quota. Les statistiques exigent le droit de lecture d’audit.

150 tests applicatifs et 140 contrôles Firestore réussis, TypeScript, lint des règles et build Vite/PWA réussis. Les contrôles des règles vérifient le cloisonnement direct. La transaction de campagne utilise un double sérialisé. Pas de transport externe ni de planification durable. E3 reste ouvert pour le parcours de commande avec promotion.

## 12 décembre 2026 — E3 validé sur fixtures

Départ develop `399e7b49aa94187641b6e994ccd27f19738b013c`. La simulation de campagne fournit le code et le détail du montant à une cible éligible. Le lanceur coupon-local.ts réutilise la sauvegarde administrative et la transaction historique sur double. Pour 12,50 USD fictifs, la remise vaut 1,25 et le débit unique 11,25. Le rejeu restitue le même numéro de reçu. La livraison reste en attente.

Les tests vérifient aussi la dernière utilisation concurrente, les changements de remise au centième, l’expiration invalide, le refus des rejeux divergents et la conservation du compteur pendant une édition. 153 tests applicatifs, 147 contrôles du moteur Firestore, TypeScript, lint des règles et build Vite/PWA réussis. L’écriture privilégiée et le parcours navigateur restent à recetter séparément. Aucun changement de règles.

## 12 décembre 2026 — E2 validé sur doubles

Départ develop `ea881102d1af11080b89dd0e09b35a772e87b732`. Trois critères exercés en isolation. Stripe conserve sa suite HTTP en mémoire et son scénario de confirmation. Le double PayPal exige une capture finale complète. Les doubles mobile et bancaire acceptent une configuration par périmètre, devise, état et plafond. Les formats et signatures de ces quatre sources sont des conventions de simulation. Le lanceur local ne charge aucun compte, ne crédite aucun portefeuille et ne livre aucune commande.

Les tests couvrent le refus des réponses incomplètes et hors périmètre, les signatures croisées, une seule confirmation concurrente, les conflits entre sources et le masquage du reçu incohérent. 158 tests applicatifs, 147 contrôles Firestore indépendants, TypeScript, lint des règles et build Vite/PWA réussis. Les preuves de paiement sont exercées sur double transactionnel. C2 reste ouvert pour l’historique et le raccordement du reçu à la fiche.

## 12 décembre 2026 — fiche commande C2

Départ develop `63a3a8be1948cc9c0494fd5fd1209609e9614cda`. La fiche conserve ses cinq panneaux. Elle présente les dates disponibles de création, du rattachement courant et de confirmation simulée. La preuve exige la même version, le même client, le même périmètre et le même montant. Le reçu non fiscal est réservé au droit documentaire. Après actualisation et refus, la liste est relue à la fermeture.

160 tests applicatifs, TypeScript, lint des règles, 147 contrôles Firestore et build Vite/PWA réussis. Chromium a contrôlé la fiche dans les deux thèmes à 1440, 768, 390 et 320 px, le retour clavier et les retraits successifs des droits. Les essais navigateur utilisent le service de lecture avec stockage synthétique et interception HTTP. Express est testé séparément en mémoire. Le lancement intégré Auth et Firestore avec --receipt-demo reste à vérifier. C2 ouvert, 13/24.

## 12 décembre 2026 — C2, saisie OCR et vérification manuelle

Départ develop `ef08e04ecfec3bcc73c2835f8718af98f2887732`. La route historique vérifie la session avant de décoder la capture et interdit la mise en cache. Les tests contrôlent le refus des jetons invalides et des comptes non autorisés, les limites par UID, le rejet de fichiers incorrects et les réponses dégradées du modèle sur double.

Chromium a transmis une image synthétique du composant de saisie à Express en mémoire. La première analyse annulée ne remplace pas la suivante. Les deux choix de validation produisent un brouillon en attente, sans reprendre le code ni la référence de paiement antérieurs. La saisie sans OCR reste inchangée.

165 tests applicatifs, 147 contrôles indépendants des règles, TypeScript, lint et build Vite/PWA réussis. Avertissement de taille Vite suivi par D-02. Aucun appel externe d’analyse. C2 reste ouvert pour la provenance de livraison et la recette intégrée sous émulateurs. Progression inchangée à 13/24.

## 12 décembre 2026 — C2, suivi de livraison simulé

Base `593437c0ddb343bd0167138fc104ee69b27811f4`. La fiche distingue un statut déclaré d’un suivi simulé lié à la commande, à sa version, au périmètre et au reçu. Deux confirmations simultanées produisent une inscription et un rejeu. Une incohérence retire la mention de suivi vérifié. Les deux événements privés sont inaccessibles au client par REST.

Recettes complémentaires sur données synthétiques. Chromium vérifie séparément la saisie OCR avec contrôle manuel et la fiche DEMO-02 servie par Express avec Auth et Firestore locaux. Aucun passage automatique de l’OCR au paiement, aucun envoi fournisseur. C2 porte le total à 14/24 dans ce périmètre. TypeScript, lint, 168 tests, 151 contrôles Firestore, build Vite/PWA et huit rendus réussis. L’avertissement de taille D-02 subsiste.

## 12 décembre 2026 — C3, incident et remboursement sur doubles

Base `7fae4571012aff80e5f932c5114a917422b2bfe2`. Le rappel après affectation a attendu une minute, revérifié la session puis produit un aperçu unique. Les tests couvrent aussi le retrait de permission, le consentement, la concurrence et l’annulation à l’ouverture de l’investigation. Aucun rappel ne déclenche un remboursement.

Le lanceur interactif a été exercé sans décision, avec rejet motivé et avec confirmation explicite simulée. Le double réserve une seule fois, garde la réservation après réponse ambiguë et rapproche sur la même référence. Les essais de concurrence utilisent le stockage sérialisé en mémoire. TypeScript, lint des règles, 174 tests, 169 contrôles Firestore et build Vite/PWA réussis. D-02 reste ouvert. Total de 15/24 dans le périmètre isolé. Voir FIN-05 pour les limites.

## 12 décembre 2026 — A1, délégations et récupération en environnement isolé

Base `12d7235a78c753df1438b25e0c8a7fc7dfc4edb4`. Sous Auth Emulator et Firestore Emulator, deux attributions simultanées pour chacun des trois rôles produisent une réussite et un conflit. Les accès à l’atelier, aux incidents et au rapprochement restent cloisonnés. Changement de marché, révocation et lecture REST directe des journaux vérifiés.

Un second processus reprend la décision à deux signatures enregistrée dans Firestore. Une seule reprise concurrente aboutit. L’ancien jeton est rejeté et une nouvelle authentification restitue l’aperçu et les statistiques, sans lever le refus de publication. Aucune clé durable ni route de secours. Recette A1 sur fixtures, soit 16/24. TypeScript, lint des règles, 175 tests, 179 contrôles Firestore et build Vite/PWA réussis. L’avertissement D-02 subsiste. Voir IAM-01.

## 12 décembre 2026 — A2, journal et surveillance par périmètre

Base `e5a4c444d03da98f566200c83a1baa7211761abb`. Les nouvelles traces de paiement, consultation de reçu, incident, délégation, CMS et reprise sont créées avec l’opération dans la même transaction. La projection masque les références. Les anciens journaux restent en place. Aucun transfert rétroactif.

Sur Auth et Firestore locaux, la recette a lu 31 événements en deux pages de 25 et 6, sans exposer la devise voisine. Elle vérifie les refus directs, la révocation et le rejet des curseurs altérés ou réutilisés hors contexte. Un conflit répété ouvre un seul incident. Sa résolution ne relance pas la campagne. Deux reprises simultanées après contrôle donnent une réussite et un conflit. La suspension pendant l’attente et le maintien de la simulation manuelle sont vérifiés sur double. Aucun remboursement déclenché.

17/24 en environnement isolé. TypeScript, lint des règles, 179 tests applicatifs, 185 contrôles Firestore et build Vite/PWA réussis. D-02 reste ouvert. La recette globale et l’audit de la version candidate restent à faire.

## 12 décembre 2026 — F3, indicateurs et recherche administrative

Base `2ee97b063b1db739b78ec7d30babf27fa4e6c135`. Sur 1 205 commandes synthétiques, Firestore Emulator a compté 401, 801 et 1 201 commandes DOP du marchand sur 7, 30 et 90 jours. Le compteur exclut les dates futures. Le produit exact Alpha donne 401 sur 30 jours. Les tests couvrent la séparation des propriétaires, les cartes actives et les soldes par devise. Le SDK client vérifie deux accès personnels et trois refus. Le calcul des agrégats administratifs autorisés utilise le SDK Admin local. Les valeurs de l’interface proviennent de doubles.

Chromium vérifie 10 destinations ordinaires et 3 supplémentaires en démonstration, les raccourcis, les filtres, le zéro, le refus et une réponse tardive. Les huit rendus du tableau de bord ont été comparés aux références. TypeScript, lint des règles, 182 tests applicatifs, 185 contrôles Firestore, build Vite/PWA et régression OCR réussis. D-02 et MET-01 restent suivis. Total de 18/24 sur fixtures.

## 12 décembre 2026 — F1, F2 et F4

Base GitHub develop `ec5d8615360df04a1c8ce99b639f7e5603061e7e`. 21/24. Dans Chromium, les huit outils ouvrent les composants marchands historiques. Le brouillon reste disponible après le retour du tableau de bord et un renouvellement accepté. Une réponse tardive ne rétablit pas un accès refusé. Les entrées directes et le parcours invité sont exercés sans envoi de commande. Les essais ne valident ni Google en ligne ni un paiement.

TypeScript, lint, 183 tests et 185 contrôles des règles réussis avec verify-local.mjs. Build Vite/PWA réussi avec avertissement D-02. Recettes legacy-browser, admin-browser et scan-browser réussies. Poursuivre M2 et M3 avant la recette générale A4.

## 12 décembre 2026 — menus et médias de la boutique

Base GitHub develop `c8fbe0c38a1539ad209f1b440114f9afd01bc443`. M2 et M3 portent la recette isolée à 23/24. Les accès commerciaux suivent l’ordre des sections de chaque page. Les seules destinations commerciales acceptées sont les jeux et les cartes cadeaux. L’éditeur affiche les usages du logo, le thème et la destination. Il enregistre uniquement un brouillon soumis à la génération lue et aux droits courants. Aucun téléversement ni média externe.

Chromium avec Express, comptes et stockage simulés. Huit rendus à quatre largeurs, navigation clavier, changement de catégorie et de thème, enregistrement puis relecture dans les deux langues, maintien de l’édition antérieure, refus, déconnexion et verrou client. Les contrôles legacy-browser, admin-browser et scan-browser passent. verify-local valide TypeScript, lint, 184 tests et 185 contrôles des règles. Restauration chiffrée studio-local réussie sur données synthétiques.

A4 reste ouvert. Build Vite/PWA réussi, paquet principal de 1 835,82 kB avant compression et 516,89 kB gzip (D-02). Poursuivre les vérifications de coûts et de lectures CAT-02, les refus et la cohérence financière SEC-01, FIN-02 et FIN-03, puis rejouer les parcours sur émulateurs et préparer le retour arrière. Les preuves de démonstration ne lèvent aucun verrou Starter ou financier.

## 12 décembre 2026 — audit A4, décisions financières et catalogue

Base develop `25df4b90993225647f3a000648793218e1c352da`. 23/24 maintenu. Le refus manuel passait par une mise à jour directe susceptible de remplacer une décision concurrente. Il relit désormais la demande en transaction. L’approbation relit aussi le débit initial de la commande, soit une lecture supplémentaire par tentative après les premiers contrôles. Une pièce absente, une référence divergente ou un solde impossible à représenter en centimes bloque le crédit. Les décisions de dépôt contrôlent aussi la date de modification et la note examinées.

Le parcours Clients → Commande → Clients déclenchait quatre appels à loadPublicStorefrontCached. Il en déclenche deux sur le même double Chromium. L’entrée attend l’état d’abonnement du compte courant et la sortie ne relance plus le catalogue. Cette mesure ne quantifie pas les lectures Firestore facturées.

Résultats locaux. TypeScript, lint, 188 tests applicatifs dont dix financiers, 185 contrôles sur les règles inchangées, 48 contrôles supplémentaires avec liste administrative fictive. Build Vite/PWA et recettes legacy-browser, admin-browser et scan-browser réussis. Le paquet principal mesure 1 837,17 kB, soit 517,46 kB gzip. D-02 reste ouvert. A4 doit encore couvrir les transactions complètes sous émulateurs, les limites de pagination, la compatibilité Starter, le retour arrière et le dossier de candidature.

## 12 décembre 2026 — audit A4 des transactions SDK

Base develop `38702a8bb8eeef599ba2275ebd128d58e67e065d`. Maintien à 23/24. Sur une instance locale jetable, le SDK client a exécuté les fonctions historiques de dépôt et de remboursement dans les trois devises. L’approbation concurrente ne crédite qu’une fois. L’accès croisé et le refus tardif sont rejetés. L’identité privilégiée est simulée. Les remboursements partent de commandes payées et de débits synthétiques préchargés.

LOY-01 bloque la candidate. Avec les règles du dépôt, le SDK retourne permission-denied pour 50 et 100 points en USD, DOP et HTG. Le moteur signale la limite de 1 000 expressions. Profil, solde et journal inchangés. La variante expérimentale générée hors dépôt accepte les six conversions, refuse le taux excessif testé et conserve les 185 résultats de référence. Cette variante ne remplace pas les règles en vigueur. Le client refuse également les crédits et soldes non représentables au centime.

TypeScript, lint, 189 tests, 185 contrôles sur les règles inchangées et 48 contrôles additionnels avec opérateur fictif réussis. Build Vite/PWA réussi avec avertissement D-02. Les trois scénarios SDK restent distincts de verify-local.

### 12 décembre 2026 — A4, chargement initial et cache hors ligne

Départ develop 1d2e01eada1f5bdcf13c1583a1617c606d3c634a. Les écrans secondaires client et marchand sont chargés à la demande. Les quatre références d’icônes absentes utilisent désormais le PNG existant. Vite 8.4.1 ne signale plus de fichier supérieur à 500 kB. Le plus gros atteint 458,10 kB. L’entrée avec ses préchargements JS passe de 1 837,38 à 1 173,53 kB et de 517,50 à 346,33 kB gzip. Le cache complet Workbox augmente de 4 493,16 à 4 501,91 Kio. Le gain concerne le démarrage JS.

verify-local avec Firestore Emulator 1.22.0 réussit TypeScript, lint, 189 tests, 185 contrôles des règles originales et 48 contrôles supplémentaires avec opérateur fictif. admin-browser, scan-browser, legacy-browser et pwa-browser réussis. Serveur coupé, 35 fichiers identiques au build, accueil, boutique et écran de connexion admin accessibles. La navigation API ne renvoie pas le HTML de secours. Aucune authentification réelle. 23/24 inchangé. LOY-01 bloque toujours A4.

### 12 décembre 2026 — A4, reprise de commande et profils

Départ develop fe78f31cccd8bea1afad34128a05f0dd6ee3b305. Le reçu d’une commande portefeuille payée est lié au panier même sans coupon. Les changements de produit, devise, prix, quantité, remise, destinataire ou message sont refusés. La relance de livraison tient compte du produit initial et des états de livraison et de remboursement. Sur double, deux tentatives identiques donnent un seul débit.

verify-local réussit TypeScript, lint, 190 tests, 185 contrôles des règles originales et 48 contrôles avec opérateur fictif. Build Vite/PWA réussi. Sur Firestore Emulator 1.22.0, préférences, PIN et reprise du reçu existant vérifiés en USD, DOP et HTG. Avec les règles originales, --profiles, --loyalty et --checkout sortent en code 2. Les six conversions, trois rattachements et trois demandes de suppression atteignent la limite d’expressions. Les trois premières lectures de commande absente sont refusées sans mutation. La variante temporaire réussit les tests de profil, les six conversions et les 185 contrôles de référence. Aucune modification des règles du dépôt. Les 24 critères restent inchangés, A4 ouvert à 23/24.

### 12 décembre 2026 — A4, recherche de commande et validation du portefeuille

Départ develop cbc6ba55dd885f780210205283eb1beeff046393. O-07 avance jusqu’à l’écriture. La recherche serveur limitée au propriétaire et à la clé exacte ne requiert plus la lecture directe d’un document absent. Le reçu existant reste contrôlé dans la transaction. O-08 ajoute les contrôles de quantité entière, de prix confirmé, de devise, de propriétaire et de précision du solde.

verify-local sous Node 22.24.0 et Firestore Emulator 1.22.0 réussit TypeScript, lint, 192 tests, 185 contrôles originaux et 48 contrôles avec opérateur fictif. Build Vite/PWA réussi. En USD, DOP et HTG, les deux scénarios checkout rejettent les entrées invalides mais renvoient le code 2 sur l’écriture valide à cause de la limite de 1 000 expressions, sans mutation partielle. Les reçus préchargés restent accessibles au seul acheteur testé. Le scénario profiles renvoie 2 et profiles-trial réussit. A4 reste ouvert à 23/24. Règles inchangées.

### 12 décembre 2026 — A4, découverte des sessions et vérification manuelle

Départ develop 6888f7e8a5ba972b29292dfebc721da773def3a8. STR-01 est intégré aux deux lectures administratives Stripe. Au plus trois pages de 40 sessions et 40 tentatives de création par actualisation. Les identifiants de session, de transaction et de paiement servent au dédoublonnage. Deux achats distincts du même invité restent séparés. Une vérification ne peut plus utiliser une transaction reconstruite dont la sauvegarde n’est pas confirmée.

Neuf tests Stripe sur doubles réussis. verify-local réussit TypeScript, lint, 193 tests, 185 contrôles des règles originales et 48 contrôles avec opérateur fictif. Build Vite/PWA réussi. Le premier achat sur émulateur renvoie toujours le code 2 en USD, DOP et HTG à la limite des 1 000 expressions, sans mutation partielle. Aucun appel fournisseur réel. A4 reste ouvert à 23/24.

### 12 décembre 2026 — A4, retour de paiement invité

Départ develop ef6d70f26967aeb19e9ed84ced2edacf5a24e67d. GUE-01 avance sur le retour de paiement. Les trois parcours Checkout qui utilisent return-status reçoivent une preuve temporaire propre à la session. Le retour invité ne transporte plus l’identifiant interne de transaction dans son URL. Sans preuve valable, aucun détail de paiement n’est demandé au prestataire. Le bandeau FR/ES distingue le statut indisponible du paiement en attente de validation manuelle. Le suivi ultérieur de la livraison reste ouvert.

Dix tests Stripe sur doubles réussis, dont l’expiration de la preuve. legacy-browser vérifie le bandeau à 320 px et les parcours client et marchand de 320 à 1440 px. Build Vite/PWA réussi. verify-local sous Node 22.24.0 réussit TypeScript, lint, 194 tests, 185 contrôles des règles originales et 48 contrôles avec opérateur fictif. A4 reste à 23/24. Aucun appel fournisseur réel.

### 12 décembre 2026 — A4, destinations de retour et cookies HTTPS

Départ develop aadcf31a4a3425e6e64683492c69dc5b89b78b41. Les parcours portefeuille, produit et invité contrôlent l’origine avant création. Les quantités de produits ne sont plus tronquées, et les sessions découvertes avec une quantité invalide sont ignorées. Le test HTTPS local avec le routeur Express et Chromium couvre deux retours distincts, un autre contexte, une référence mélangée et la suppression des cookies. Seules les deux lectures légitimes atteignent le double Stripe.

Onze tests Stripe réussis sur doubles. verify-local sous Node 22.24.0 réussit TypeScript, lint, 195 tests, 185 contrôles sur les règles originales et 48 contrôles avec opérateur fictif. Build Vite/PWA réussi. Le scénario SDK --checkout a de nouveau renvoyé 2 sur les trois devises sans mutation partielle. A4 reste ouvert à 23/24. Aucun déploiement ni appel fournisseur réel.

### 12 décembre 2026 — A4, parrainage et audit financier

Départ GitHub develop `47ba66398fdbbe1f0d7cec3dca5c6785c80b373b`, copie propre et main ancêtre. La commande vérifie l’éligibilité après remise avant de lire le code du parrain. Elle ne lit plus le profil tiers. Rejeu concurrent, bonus unique et annulation sur cible manquante vérifiés sur double. Avec le SDK et les règles originales, le code est accessible et le profil privé refusé en USD, DOP et HTG.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `7f2234736a86c1d686a99a826ffdc95952fd3a336a192cf82d95363f58da7a77`. TypeScript, lint, 199 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit SDK local, 18 réussites dont 6 avec opérateur fictif et 15 blocages sans mutation partielle (code 2). La limite de 1 000 expressions touche six conversions, trois rattachements, trois demandes de suppression et trois premières commandes. LOY-01, PROF-01 et O-07 restent ouverts. A4 en cours, 23/24, aucune version candidate.

### 12 décembre 2026 — A4, décisions Stripe concurrentes

Départ GitHub develop `77b00a58f0c3fc3c7e15f63d8d3a25c4a2abcd4b`, copie propre et main ancêtre. STR-03 lie les écritures REST à la version serveur exacte de chaque transaction et du portefeuille existant. Le routeur renvoie HTTP 409 en cas de conflit. L’émulateur avec opérateur fictif confirme en USD, DOP et HTG le refus des soldes obsolètes et des décisions contradictoires sans mutation partielle. La création de commande produit est contrôlée sur double uniquement.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `f373f16c2b8d8aedf946051e9d8c66c673c6c75ed677dacb0753469698ca9155`. TypeScript, lint, 201 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier local, 21 réussites dont 9 avec opérateur fictif et 15 blocages sans mutation partielle (code 2). LOY-01, PROF-01 et O-07 restent ouverts. A4 en cours, 23/24.

### 12 décembre 2026 — A4, séparation des modes et commandes produit

Départ GitHub develop `7f92d312bc13c2350767486482f17ad9d28f2777`, copie propre et main ancêtre. STR-04 vérifié sur doubles pour les décisions manuelles. STR-05 reproduit le refus de création produit sur l’adaptateur REST et Firestore Emulator 1.22.0 avec opérateur fictif, dans les deux parcours et les trois devises. Les six nouveaux scénarios restent bloqués sans mutation partielle. Aucune livraison ni intervention fournisseur.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `faaa82e5ce2e234a12f004c94ff74ccde549b542f642e649b6344b57a0a18e42`. TypeScript, lint, 202 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier local, 21 réussites et 21 blocages (code 2) dont les 15 précédents de LOY-01, PROF-01 et O-07. A4 en cours, 23/24.

### 13 décembre 2026 — A4, limite de validation Stripe

Départ GitHub develop `b9ba00c8fb9a6e637de7ff2fc9a0e61752558994`, copie propre et main ancêtre. Le routeur distingue désormais HTTP 422 pour la limite des expressions et 409 pour un conflit. Sur émulateur avec opérateur fictif, --stripe-trial permet les six créations produit avec contrôle du rejeu. Cette variante ne crédite aucun jalon. Les trois groupes de modifications interdites restent non concluants sur les deux versions, sans changement des transactions. Les refus du propriétaire et de l’opérateur non vérifié sont confirmés dans chaque devise.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `9d244120c79dda29f5fd297210fe4d6715b17a3147c5972cfc82f4ba748fce11`. TypeScript, lint, 203 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 24 groupes réussis et 24 bloqués (code 2) dont 21 blocages connus et trois nouveaux groupes de refus non concluants. A4 en cours, 23/24.

### 13 décembre 2026 — A4, reprise du paiement connecté

Départ GitHub develop `17c99e29c7a1e2c1d7f369df77c961c603e13eb0`, copie propre et main ancêtre. STR-07 lie la reprise portefeuille et produit au propriétaire, au devis et à la session ouverte. Conservation temporaire de la clé sur erreur dans les formulaires connectés. Contrôles sur doubles HTTP et vérification de la lecture REST sur émulateur en USD, DOP et HTG. Le rechargement du navigateur, la base nommée et les appels simultanés au prestataire restent hors preuve.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `80ab916e663e69b01fb31af48b29471272cec98748ad2704e27449dfb44c5587`. TypeScript, lint, 206 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 24 groupes réussis et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, concordance des preuves et destination

Départ GitHub develop `e6888474511800a2f54b5be3e5577a57f5b98751`, copie propre et main ancêtre. STR-08 vérifié sur doubles. Seize divergences de session refusées sans changement de transaction, quatre destinations invalides bloquées avant livraison et contrôle de la longueur JSON à 400 et 401 caractères. Aucun appel réel.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `ca3cbbb2aa7b24dfc2b30e0fe5c7e29a67596c674536de0f0bf0be8b2dcd81c9`. TypeScript, lint, 208 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 24 groupes réussis et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, destinataire du portefeuille

Départ GitHub develop `473aa6e09bcf152ea74ccb08271325db7c057732`, copie propre, main ancêtre. O-09 vérifié sur doubles pour le devis, le coupon et la reprise. Le refus de champ inattendu avant débit est aussi vérifié sur émulateur en USD, DOP et HTG.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `2331ddf6cefbde40b95533eef6934101cd18514fe36a7b8a18bbf9047f068864`. TypeScript, lint des règles, 210 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 24 groupes réussis et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, livraison manuelle et conflits de remboursement

Départ GitHub develop `cf6672107da3fd77e284b178f09cebcb722f9a6c`, copie propre, main ancêtre. O-10 vérifié sur émulateur en USD, DOP et HTG. Les trois nouveaux groupes couvrent la commande remboursée, le formulaire obsolète, la double validation et la conservation des codes. Aucun changement des 24 critères.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `6570b0de5290c660e2ac3bb9ec15ccf6368b695d07bbf0cf36127e2ede97e021`. TypeScript, lint des règles, 210 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 27 groupes réussis sur 51 et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, reprise de livraison sans seconde création sur erreur de lecture

Départ GitHub develop `127862bb20c300f4fd22681009972c016128c7a9`, copie propre, main ancêtre. O-11 vérifié par six tests HTTP sur doubles. Démarrage de server.ts sous Node 22 en mémoire, sans secrets. Les deux routes refusent une requête sans authentification (401). Aucun appel fournisseur réel.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `21737d52c649b9c3bc7fb507ced3d735ca6dbf57fb97fb9bb907a0c675fce549`. TypeScript, lint des règles, 216 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 27 groupes réussis sur 51 et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, refus de champs Stripe sur émulateur

Départ GitHub develop `2d3de7b2409f60ca56688d3b3dcb4da395325310`, copie propre, main ancêtre. STR-06 sur variante temporaire uniquement, 185 contrôles embarqués, 48 supplémentaires avec opérateur fictif et 24 groupes financiers de ce même opérateur réussis (code 0). Les 18 refus de champs et six créations produit passent en USD, DOP et HTG. L’essai distinct sur la première commande portefeuille reste bloqué, y compris avec un taux de fidélité fictif nul. Règles du dépôt inchangées.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit` sur les sources modifiées, empreinte SHA-256 `1a76d7d964ec5248fee0ccde204d61f13755b12e3a85d7006aa00cc948106076`. TypeScript, lint des règles, 217 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Audit financier de référence, 27 groupes réussis sur 51 et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, isolement des transactions sur base nommée

Départ GitHub develop `bdbd934844d18b2b26b11f6e028060bacf728c4d`, copie propre, main ancêtre. QA-02 et STR-07 contrôlés sur Firestore Emulator. Les quatre suites confirment le ciblage de la base nommée et la conservation du portefeuille témoin sur la base par défaut. La variante STR-06 sur base nommée réussit les 24 groupes opérateur (code 0), hors critères officiels.

`node scripts/orders-lot1/verify-local.mjs java "$JAR"` avec --audit-named puis --audit, empreinte SHA-256 `63a7e3d5bc37c38eac6447c3501635e5f94647d567f1778e2a6092b710864bef`. Résultats identiques sur les deux bases, TypeScript, lint des règles, 218 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. Les mêmes 27 groupes financiers sur 51 réussissent et 24 restent bloqués (code 2). Aucun double comptage, A4 en cours, 23/24.

### 13 décembre 2026 — A4, livraison avec sessions Auth Emulator

Départ GitHub develop `41801870bc099b400311e270bd990789279f8782`, copie propre et main ancêtre. QA-02 et O-11, cinq contrôles réussis avec `finance-emulator.mjs java "$JAR" --named --auth-delivery` (code 0), dont huit refus HTTP, refus REST directs et conflit de version sans divulgation du code fictif. Démarrage Node 22 de server.ts en mémoire, HTTP 401 sans jeton sur les deux routes.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named`, empreinte SHA-256 `e0e499fc652a0a698327386ed3c0304a4f9f3716a70e3e5aa035dce82add6f6b`. TypeScript, lint des règles, 219 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. 27 groupes financiers réussis sur 51 et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — A4, confidentialité des erreurs Stripe et quotas

Départ GitHub develop `48103c0bc3e1939b6363dbc2f28f1b4f536f4128`, copie propre et main ancêtre. STR-09 et INF-02, 16 tests ciblés réussis dans stripeTopup.test.ts et rateLimit.test.ts. Neuf parcours vérifiés avec erreurs fictives et 1 000 clés refusées à saturation. Aucun appel réel.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named`, empreinte SHA-256 `1186b70977ceadae5476fa35e301ae16e9c8c2391f41cd860da459af06680783`. TypeScript, lint des règles, 222 tests, 185 contrôles originaux et 48 supplémentaires avec opérateur fictif réussis. Build Vite/PWA réussi séparément. 27 groupes financiers réussis sur 51 et 24 bloqués (code 2). A4 en cours, 23/24.

### 13 décembre 2026 — O-12, profil et paramètres au paiement

Départ GitHub `665a0db0115000da3db209f7d06a5271305e912e`. Pour un nouvel achat par portefeuille, la transaction contrôle le profil enregistré et utilise son nom et son courriel. Sans paramètres publics, elle utilise les valeurs par défaut avec livraison manuelle. Les 17 tests de campagne passent, dont les contrôles du reçu et de la fidélité sur double.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte SHA-256 `3a095e4d97d8b253cd526c578b2fecf8d5f36fc0694636a806b825d16e0a6888`. TypeScript, lint, 224 tests, 185 contrôles des règles et 48 supplémentaires avec opérateur fictif réussis. Compilation Vite/PWA réussie. Sur base nommée, 27/51 groupes financiers passent, 24 restent bloqués (code 2), dont les trois premiers achats. A4 reste ouvert à 23/24.

### 13 décembre 2026 — O-13, décision de livraison et reçu

Départ GitHub `2e734f562144bae27f478a8a5e968cc2b2f0210e`. La fenêtre de paiement affiche le statut enregistré et exige l’accord de la transaction pour solliciter la livraison automatique. Une reprise éligible relit la configuration publique. Un reçu absent ou invalide entraîne un conflit sans numéro de substitution.

Sous Node 22, `node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named`, empreinte SHA-256 `b93fdb8373ae41fcb62d02fa3035285b9f5bc30fb6a377b8c071f0c130eb9b30`. TypeScript, lint, 225 tests, 185 contrôles des règles et 48 avec opérateur fictif réussis. Compilation Vite/PWA réussie. L’audit retourne 2 avec 27 groupes financiers réussis et 24 bloqués sur 51. Les reprises sur base nommée passent dans les trois devises. Le premier achat reste bloqué sous règles. A4 ouvert, 23/24.

### 13 décembre 2026 — O-07 et SEC-02

Départ GitHub `fbf9b4cb5f7a049bcd537812266d67b768e398c6`. Sur la variante combinée locale, `node scripts/orders-lot1/verify-combined.mjs java "$JAR"` puis la même commande avec `--named` réussissent chacune 51/51 groupes et 68 refus supplémentaires sans écriture partielle. Les premières tentatives dépassant le plafond sur plusieurs refus ont été écartées. Les scripts contrôlent ce motif explicitement. Voir la recette isolée pour les empreintes et limites.

Avec les règles de référence, `node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` retourne 2 sur l’empreinte source `1cbab441251849a1edc8201afcf4619f7726468962af18b1dd753f292dcffaf0`. TypeScript, lint, 227 tests, 185 contrôles des règles, 48 supplémentaires avec opérateur fictif et compilation Vite/PWA réussis. Le gestionnaire partagé masque désormais les détails privés des erreurs. Audit financier de référence inchangé à 27/51, 24 groupes bloqués. A4 reste en cours, 23/24.

### 13 décembre 2026 — MKT-03, dernière utilisation d’un coupon

Départ GitHub `4278551b98d93d574130898b4dfb7ba8c5c8078d`. La transaction vérifie le code avant lecture et les données persistées avant conversion. Huit refus côté client par devise sur émulateur. Avec la variante locale, `verify-combined.mjs` puis `--named` réussissent sur chaque base 51 groupes, 68 mutations refusées et trois courses pour le dernier coupon. Une seule commande est débitée et le rejeu conserve le reçu. Avec les règles de référence, `finance-emulator.mjs java "$JAR" --named --coupons` retourne 2 sans mutation dans les trois devises. Les scénarios coupon sont supplémentaires.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` retourne 2 sur l’empreinte source `079ed4da1af0321d1a62a1a7eab7834869177d82d5b7a0311444df0e2a41ed6a`. TypeScript, lint, 228 tests, 185 contrôles des règles et 48 supplémentaires avec opérateur fictif réussis. Compilation Vite/PWA réussie séparément. 27/51 groupes financiers de référence réussis et 24 bloqués. A4 ouvert, 23/24.

### 13 décembre 2026 — MKT-04, cohérence des coupons

Départ GitHub `291ccfe011c0d9b1439cc641cdef4fac96dec84a`. La boutique, le portefeuille et le paiement direct authentifié utilisent la même lecture stricte. Sur doubles, un coupon introuvable ou un montant modifié ne crée aucune session. La remise arrondie à zéro est refusée. Sur base nommée, `verify-combined.mjs` réussit les 51 groupes, 68 mutations refusées et six scénarios de dernière utilisation. Les trois scénarios en pourcentage passent aussi séparément avec la variante sur base par défaut. Les règles de référence bloquent toujours ces trois achats sur base nommée sans changement des documents.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `93e90d4e0dd7fea7cd79aca9c584d4aee75749d7b9a0bdfe93b22da2c4cef876`. TypeScript, lint, 229 tests, 185 contrôles des règles et 48 supplémentaires avec opérateur fictif réussis. Compilation Vite/PWA réussie. Référence à 27/51, 24 groupes bloqués (code 2). A4 reste ouvert à 23/24.

### 16 décembre 2026 — MKT-05, attribution du parrainage

Départ GitHub `66128e83e7b9106388565502ff147f7193c5b667`. La saisie rejette les codes mal formés avant conversion en majuscules. La commande exige la concordance du code public et un propriétaire valide distinct de l’acheteur. Les anciens documents sans champ code ne donnent pas de bonus. Le seuil et le bonus respectent une valeur explicite de zéro. Sur doubles, les correspondances incohérentes laissent la commande manuelle aboutir sans consommer le parrainage.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `1afa0c6366f75d72dba96ce1fa4998398cdcb34683cffaea0137d33c1aa4d26e`. TypeScript, lint des règles, 231 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Compilation Vite réussie. Audit financier officiel en sortie 2, 27/51 réussites et 24 blocages. Le nouveau scénario hors grille échoue également sur la variante combinée dans les trois devises. A4 reste ouvert, 23/24.

### 16 décembre 2026 — LOY-02, conversion au montant confirmé

Départ GitHub `8b2d3943fb8e36c8370db6c238f927cb7a89fbd5`. La transaction relit le profil, le portefeuille et le taux public à chaque tentative. Elle exige un profil actif du propriétaire et un crédit identique à la confirmation après arrondi. Le taux absent garde la valeur historique de 100 points par unité. Un taux présent invalide interrompt la conversion.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `73d6c76ce09b313f1b5eab69f6c18757150c855f53b29d50c6a2d3f1ea6eb68f`. TypeScript, lint des règles, 232 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Vite réussi. Audit en sortie 2, 27/51 scénarios officiels réussis et 24 bloqués. Six reprises sur changement de taux vérifiées séparément avec la variante combinée. A4 ouvert, 23/24.

### 16 décembre 2026 — MKT-05, parrainage sur émulateur

Départ GitHub `834409f5bdc087ee84d88762d4496eba62b00293`. La variante locale `--referral-trial` vérifie le crédit unique du parrain, le rejeu et une seconde commande dans les trois devises. 18 refus sans dépassement ni mutation et 68 contrôles de refus de commande réussis. Les règles originales et la variante combinée précédente restent bloquées sur les trois achats avec bonus.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named`, empreinte source `3b8780b07c4036f2298be1268d8c558f55c64ab667eb4ff0331e24665f479f6b`. TypeScript, lint des règles, 232 tests, 185 contrôles des règles et 48 contrôles avec opérateur fictif réussis. Audit financier en sortie 2, 27/51 réussites et 24 blocages. A4 ouvert, 23/24.

### 16 décembre 2026 — MKT-06, conditions de parrainage des anciens profils

Départ GitHub `13975070434b6c2ef8a06ffcf8c06b91c1bd74f3`. Le calcul du bonus utilise le code texte, le marqueur explicitement faux et l’horodatage Firestore enregistrés. Neuf cas de profil sur doubles et régression expérimentale intégrée avec `--named --referral-trial` réussis. Les 51 réussites expérimentales restent hors grille.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `104463a1fa61b693f15be8e4ca68709559ea84bb957b16259a6076e307a93e2a`. TypeScript, lint des règles, 233 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Compilation Vite réussie. Sortie 2 pour l’audit officiel, 27/51 réussites et 24 blocages. A4 ouvert, 23/24.

### 16 décembre 2026 — O-14, contrôle des devises actives

Départ GitHub `81d90ba8a1214ef6f466968096dacfff059a462f`. La commande portefeuille vérifie la devise au moment de la transaction. Les devis de recharge et de produit respectent une liste vide ou invalide. Une lecture REST refusée ne rétablit plus les devises par défaut. Les paramètres historiques absents conservent les trois devises. Sur émulateur nommé, douze refus avant écriture et, sur variante expérimentale, trois reçus relus après désactivation sans deuxième débit.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `2b90df094dc7c98d5f71211130ce7354873c0c1fc53de368b0bed501ae90df9f`. TypeScript, lint des règles, 235 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Compilation Vite réussie. Audit officiel en sortie 2 avec 27/51 réussites et 24 blocages. A4 ouvert, 23/24.

### 16 décembre 2026 — FIN-06, validation du devis de dépôt manuel

Départ GitHub `e40ac02ec732461c4936333f9eadcfd68f3f4734`. Vérification de la méthode publiée, de la devise, des frais et du net avant création en attente. Sur émulateur nommé, 13 refus par devise, dont un changement de frais pendant la transaction. Approbation concurrente, rejet et méthode par défaut USD vérifiés. La première publication concurrente dans un catalogue vide reste une limite de la détection du mode historique.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `28ec88f6bc09cf0d822bd95041985b8355b7c8916c1f5c0418af229cd798b902`. TypeScript, lint des règles, 236 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Compilation Vite réussie. Audit officiel en sortie 2 avec 27/51 réussites et 24 blocages. A4 ouvert, 23/24.

### 16 décembre 2026 — FIN-07, reprise du dépôt manuel

Départ GitHub `4857aae24d84f755fa80fd4fa46f5c0c99f2957f`. Le formulaire conserve la clé de la tentative tant que la demande reste identique et non confirmée. Sur émulateur nommé, réponse perdue, lecture indisponible puis rétablie, soumissions concurrentes, demande divergente et reprise après décision vérifiées en USD, DOP et HTG. Aucun crédit supplémentaire.

`node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named` sur empreinte source `66cc179c751dae4d332b9e5ab63617ba58eaea3eb53773a37127521b4196b408`. TypeScript, lint des règles, 236 tests, 185 contrôles des règles et 48 contrôles supplémentaires avec opérateur fictif réussis. Vite réussi. Audit officiel en sortie 2 avec 27/51 réussites et 24 blocages. A4 ouvert, 23/24.

## 16 décembre 2026 · A4 validé en isolation

Base ddba43a5a2882f13e98e799e970b3fbb2228ffbe. [Candidate 1e386271d7dc1994545c960cf39bbacc84665485 et recette](knowledge-base/A4.md). 24/24 sur la proposition séparée. Référence inchangée à 27/51, candidate à 51/51 sur deux bases, 185 contrôles, 48 opérateur, 68 refus, six courses coupons, 239 tests, Chromium, Auth Emulator, TypeScript, ESLint et Vite/PWA réussis. La validation isolée ne vaut ni approbation Studio ni autorisation de déployer.

### A4 · vérification indépendante des deux bases

Sur la révision 2cefd4b9d9060d1ebd8b321e5fd777258628b393, correction du choix de base du routeur embarqué. Les deux suites referralTrial passent, ainsi que 198 contrôles directs sur chaque base et les parcours RBAC+ sous émulateurs. [Preuves et limites](knowledge-base/A4.md). Aucun point supplémentaire.

## Admin Center · 18 décembre 2026
Après d1d5f9c, registre SQLite local, rapport audité et mutualisation des mesures en vol. 8/8 contrôles ciblés. Suivi séparé des 24 jalons dans [ADMIN_CENTER_7](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Admin Center A1 et C5 après 7a77990
Délégation persistante et surveillance multisource locales. 13 contrôles ciblés inclus dans 255/255. [Recette par module](ADMIN_CENTER_7.md).

## 18 décembre 2026 · CMS après 2121e7b
Versions privées, API locale, droits et récupération chiffrée. 18 tests ciblés inclus dans 260/260. [Détails](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Paramètres après dff984c
Enregistrements transactionnels du formulaire existant, compteurs HEXZ séparés et détection des conflits. 24/24 contrôles ciblés inclus dans 266/266. [Détails](ADMIN_CENTER_7.md).

## 18 décembre 2026 · [cf3e34c](https://github.com/caciquEmpires/e-topup/commit/cf3e34cec957024f0ad9c8b95f13a3eb7cdfc5cf)
Synthèse financière, contrôle de couverture et export privé. 30/30 contrôles ciblés et 272/272 sur la suite. [État par module](ADMIN_CENTER_7.md).

## 18 décembre 2026 · [7be7b08](https://github.com/caciquEmpires/e-topup/commit/7be7b082a8535ace9d3e21118a469944a51b05a5)
Commandes du registre privé reliées au panneau Extensions et au CMS local. 32/32 ciblés et 274/274 sur la suite. [Preuves et limites](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Finances · [b8ca4b3](https://github.com/caciquEmpires/e-topup/commit/b8ca4b3289c831aedb27074c58f3c63f02343a51)
Panneau relié au routeur privé, export contrôlé et refus vérifiés dans Chromium. 274/274 et 32/32 ciblés. [Recette et dépendances](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Fournisseurs · [d97850f](https://github.com/caciquEmpires/e-topup/commit/d97850fb7772eafca01c1763df81623f07558814)
Suivi multisource, incidents et synchronisation des observations reliés au panneau privé. 276/276 et 34/34 ciblés. [Preuves et limites](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Outils · [d922ca0](https://github.com/caciquEmpires/e-topup/commit/d922ca0e999ba3c6e0a5d7a13d16fd987d0c6f1b)
Journal privé consultable, filtré et paginé. 278/278, 36/36 ciblés et Chromium réussis en isolation. [Preuves et limites](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Utilisateurs · [dd2bf3e](https://github.com/caciquEmpires/e-topup/commit/dd2bf3ea6369354c0cd9be16ab8a9b110a1fdf23)
Délégation temporaire et révocation reliées au panneau privé. 280/280 tests, 38/38 ciblés et Chromium réussis en isolation. [Preuves](ADMIN_CENTER_7.md).

## 19 décembre 2026 · Apparence · [f3696b6](https://github.com/caciquEmpires/e-topup/commit/f3696b697544b2ebc3d2df5035736a6dac55bf64)
Éditeur de brouillons bilingues relié au CMS privé, aperçu, navigation et médias locaux testés. 280/280 tests et 38/38 ciblés. [Preuves et limites](ADMIN_CENTER_7.md).

## 19 décembre 2026 · Agent Program 1.0
[Conception commerciale validée](AGENT_PROGRAM.md), ad3741ef. Chantier distinct des 24 jalons et de la recette Admin Center. Développement spécifique non attesté; commencer par audit de réutilisation et fondations communes. Aucun test fonctionnel revendiqué.

## 19 décembre 2026 · Fournisseurs et Utilisateurs · [5022074](https://github.com/caciquEmpires/e-topup/commit/5022074887997e4cb719509734b5c74fb04bf24c)
Traitement délégué des incidents sur API privée, audit et rétablissement contrôlés. 284/284 et 42/42 ciblés. [Preuves et limites](ADMIN_CENTER_7.md).

## 19 décembre 2026 · UI-AC-01 · [d36491d](https://github.com/caciquEmpires/e-topup/commit/d36491d73e00ada553db3a431956475bab321a82)

Parcours Fournisseurs raccordé aux commandes de 5022074. Node 24 en isolation, 284/284 tests applicatifs, 42/42 contrôles ciblés, TypeScript et Vite/PWA réussis. Chromium a validé les parcours historiques et 48 configurations du panneau (320, 390, 768, 1024, 1440 et 1920 px, deux orientations, clair/sombre, FR/ES). Aucun débordement horizontal détecté. Deux sessions, tactile émulé, clavier, annulation, chargement, conflit, révocation, échec du journal, expiration en confirmation et retour à vide après synchronisation vérifiés avec Express et SQLite temporaires. Rejouer npm run test:rc, npm run lint, npm run build puis scripts/orders-lot1/admin-browser.mjs et legacy-browser.mjs avec Chromium et Playwright configurés. Recette Google AI Studio à rejouer sur copie isolée avec le compte personnel uniquement. Vérifier l’admission des réviseurs sur l’hôte privé, l’annuaire, la persistance partagée et les adaptateurs. Aucune activation en production.


## 19 décembre 2026 · UI-PWA-01 v1.1 · [dca355f](https://github.com/caciquEmpires/e-topup/commit/dca355f2a513e06ac8a2bf624a37352d40a899cb)

Node 24, 284/284 tests applicatifs dont Google Auth sur doubles, 42/42 contrôles ciblés, TypeScript et Vite/PWA réussis. Chromium isolé, 48 configurations de l’invitation boutique (320, 390, 768, 1024, 1440, 1920 px en portrait et paysage, clair/sombre, FR/ES), sans débordement horizontal détecté. Parcours historiques et 48 configurations UI-AC-01 revérifiés. Service worker installé sur boucle locale, 35 ressources contrôlées hors ligne, guide accessible et requête API hors ligne refusée. Rejouer npm run test:rc, npm run lint, npm run build puis les scripts legacy-browser.mjs, admin-browser.mjs et pwa-browser.mjs de scripts/orders-lot1 avec Chromium et Playwright. Acceptation, refus, mode autonome, appinstalled, profil iPad, délai J+7, stockage bloqué et changements de compte testés par simulation. Vérifier sur iPhone/iPad, Android et ordinateur compatibles l’installation, le lancement, la détection et la connexion Google réelle. Recette Studio sur compte personnel en attente.


## 19 décembre 2026 · Démarrage UI-PWA-01 v1.1 · [19898c6](https://github.com/caciquEmpires/e-topup/commit/19898c618f92f9c9c0fb9ede70ab02e90f159aee)

Sur le build local, 72 combinaisons de démarrage sous Chromium (six largeurs, deux orientations, deux thèmes, trois scénarios). Texte FR et ES visible sans débordement horizontal avec JavaScript désactivé, ressources secondaires bloquées ou scripts retardés. Après libération des scripts, React remplace le message et affiche la connexion. Le service worker prend le contrôle, 35 ressources vérifiées hors ligne, API de contrôle indisponible hors ligne. Contrôle reproductible via scripts/orders-lot1/pwa-browser.mjs après npm run build. Les 48 configurations d’invitation et les 48 configurations des incidents fournisseurs restent validées en isolation. Les états natifs d’installation, le délai J+7 et les comptes restent simulés. Installation physique, authentification Google réelle et recette Studio à vérifier sur appareils compatibles avec le compte personnel. Le message de démarrage nécessite la réception du HTML. Il ne permet pas de démarrer la boutique sans JavaScript.


## 19 décembre 2026 · Reprise après expiration · [6d8ea16](https://github.com/caciquEmpires/e-topup/commit/6d8ea167b5043bda5cebc36ba792cf2e38b0b12f)

Deux tests HTTP reproduisaient le blocage avant correction. Après correction sur Node 24, 286/286 tests applicatifs, 44/44 contrôles ciblés dont 6 scénarios incidents, TypeScript et Vite/PWA réussis. Chromium isolé a parcouru Utilisateurs puis Fournisseurs, les 48 configurations UI-AC-01 et les sept destinations marchandes. Contrôle PWA hors ligne réussi sur 35 ressources. Rejouer node --test scripts/orders-lot1/merchantIncidents.test.ts et les suites admin-browser.mjs et pwa-browser.mjs après build. AC7-04 et AC7-06 restent ouverts. La recette utilise Express, SQLite temporaire, annuaire et sessions de test. Une attribution sans preuve exploitable ou un profil retiré de l’annuaire demeure bloqué. Vérifier les profils désactivés, la persistance partagée et les adaptateurs privés avant livraison. Recette AI Studio à rejouer sur copie isolée du commit avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Outils · Journal multi-instance · [e7d480c](https://github.com/caciquEmpires/e-topup/commit/e7d480cf8d9e3686dee802eec8268de5ebdcd713)

Trois scénarios reproduits avant correction. Six tests du journal réussis sur Node 22.22 et 24.24. Deux serveurs Express locaux distincts lisent le même fichier SQLite temporaire, avec arrêt du premier après la première page. Sur 24 événements filtrés, les pages contiennent 10, 10 et 4 lignes. Refus vérifiés après révocation, changement de journal, rotation de clé, disparition de la ligne attendue et dépassement de cinq minutes. Node 24, 290/290 tests applicatifs, 48/48 ciblés, TypeScript et Vite/PWA réussis. Chromium isolé a vérifié le journal sur huit combinaisons de thème et largeur, les sept destinations, UI-AC-01 et 35 ressources hors ligne. Rejouer node --test scripts/orders-lot1/merchantHistory.test.ts sur la copie isolée puis la suite admin-browser.mjs. AC7-05 reste ouvert. L’hôte privé doit fournir une identité vérifiée, une source commune cohérente et la configuration dédiée. Définir la rétention, tester la rotation sur l’hébergement cible et valider la récupération sur copie isolée. Le contrôle de continuité porte sur la prochaine ligne visible, sans garantie d’exhaustivité de tout l’historique. Aucune purge effectuée hors tests.


## 19 décembre 2026 · Contrôle de restauration CMS · [86a21f2](https://github.com/caciquEmpires/e-topup/commit/86a21f2e61bb29a75937ddc0a735eebdf1c301da)

SQLite temporaire et sessions de test. 10/10 tests CMS sur Node 22 et 24, dont cinq nouveaux tests. Sur Node 24, 295/295 tests applicatifs et 53/53 ciblés. TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, le journal, les aperçus, les parcours historiques administratifs et le démarrage dégradé. 35 ressources contrôlées hors ligne. Rejouer node --test scripts/orders-lot1/merchantContent.test.ts. Vérifier le refus sur destination occupée et l’absence de contenu après contrôle. AC7-05 et AC7-07 restent ouverts. La commande est réservée au serveur privé. Aucun bouton de restauration ni route publique. L’hôte doit garantir un fichier de secours distinct, la conservation sécurisée des archives et des clés, leur rotation et la disponibilité réelle des médias. Rejouer sur copie isolée du commit dans AI Studio avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Extensions et Apparence · [b85274a](https://github.com/caciquEmpires/e-topup/commit/b85274a75e56ec124e3d7ef10c24ae714cf0257c)

Deux tests échouaient sur ec99243 avant correction. Quatre tests ajoutés sur Express local et SQLite temporaire. 16/16 tests Extensions et CMS sous Node 22 et 24. Node 24, 299/299 tests applicatifs, 57/57 ciblés, TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, les dépendances du registre, les brouillons bilingues, les refus et la concurrence. 35 ressources vérifiées hors ligne. Rejouer node --test scripts/orders-lot1/merchantExtensions.test.ts scripts/orders-lot1/merchantContent.test.ts. AC7-01 et AC7-07 restent ouverts. L’hôte privé doit fournir une session vérifiée à chaque requête, actualiser la version de la politique après changement de droits et garantir une persistance commune. Tester le changement de compte sur cet hôte et rejouer la recette sur copie isolée avec le compte personnel AI Studio. Navigateur connecté indisponible.


## 19 décembre 2026 · Finances · [b5c978c](https://github.com/caciquEmpires/e-topup/commit/b5c978c79ecc36e34cd1ff0ae31882b4580cf04f)

La source Firestore privée vérifie dans la même transaction le propriétaire, la devise, le sens, le montant et les soldes de l’écriture d’ouverture avec le moteur existant. Sans référence antérieure, seule une ouverture à zéro est admise. L’écriture justificative reste hors cumul. Les dates Firestore doivent être ordonnées sans dépasser la clôture asOf exprimée en millisecondes, avec contrôle des nanosecondes. Les dates absentes sont refusées.

Deux tests en échec avant correction sur f6a7ce0. Trois tests ajoutés. En isolation, 9/9 Finances sous Node 22, 302/302 applicatifs et 60/60 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, 35 ressources contrôlées hors ligne. AC7-03 reste ouvert. Une écriture antérieure cohérente ne démontre ni son immédiate antériorité ni l’exhaustivité du lot. Fournir un inventaire indépendant ordonné, confirmer la couverture des historiques et les horodatages serveur, vérifier les identités, l’audit partagé et les règles sous émulateur avant montage privé. Recette AI Studio sur copie isolée avec compte personnel en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Fournisseurs · [91d6fa0](https://github.com/caciquEmpires/e-topup/commit/91d6fa0c3e5187c8a1a886146f73f4c712873358)

Sur 20 connexions SQLite au même fichier temporaire et deux sources fictives, 40 appels avant correction sur 2c6ca81, deux après correction, une seule entrée de journal. Le cache des métriques regroupe 20 requêtes simultanées en une lecture sur double. Aucune lecture Firestore ajoutée au verrou. Le brouillon doit être disponible localement pour les contrôles par page. Aucun quota réel mesuré.

Cinq tests ajoutés. En isolation, 23/23 contrôles fournisseurs, incidents et stockage sous Node 22, 307/307 applicatifs et 65/65 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium réussis, dont 48 configurations UI-AC-01 et 35 ressources hors ligne. AC7-04 reste ouvert. La réservation suppose une base SQLite commune et une horloge cohérente. Une requête déjà partie peut survivre à l’expiration. Configurer les délais, les limites contractuelles et les adaptateurs autorisés, puis tester la reprise en environnement fournisseur isolé. Vérifier la persistance sur l’hôte privé avant raccordement. Recette AI Studio sur compte personnel en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Utilisateurs · [946ecdd](https://github.com/caciquEmpires/e-topup/commit/946ecdddba541b266bc64b6ce1b57ddeac2a6e10)

Trois échecs reproduits avant correction sur 86b4f9e. Quatre tests ajoutés. Avec Express local, annuaire fictif et SQLite temporaire, deux confirmations concurrentes produisent une réussite et un conflit. La révocation sur une autre instance interrompt le prochain accès de la session déléguée déjà ouverte. Node 22, 28/28 contrôles. Node 24, 311/311 applicatifs et 69/69 ciblés. TypeScript, Vite/PWA et Chromium réussis, dont huit configurations du panneau Utilisateurs et 35 ressources hors ligne.

Aucun accès Firestore ajouté par la confirmation. Sur double, le cache des métriques regroupe 20 demandes simultanées en une lecture. Aucun quota réel mesuré. AC7-06 reste ouvert. Sur hôte privé, vérifier l’annuaire, les sessions et la preuve MFA serveur, l’horodatage authTime stable et les horloges synchronisées, puis rejouer les révocations avec un stockage commun durable. La liaison à authTime ne distingue pas deux authentifications ayant le même horodatage. Recette AI Studio personnelle en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Paramètres · [59afcc2](https://github.com/caciquEmpires/e-topup/commit/59afcc24e543efc8f8ac498c4b632c6e37db9442)

Trois tests de transaction ajoutés, en échec sur 53e54bc puis réussis sur double Firestore. Cinq changements entre deux tentatives refusés sans écriture, dont suppression et passage en passerelle. Sous Node 22, 9/9 tests Paramètres. Sous Node 24, 314/314 applicatifs et 72/72 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis. Le scénario scripts/orders-lot1/settings-method-browser.mjs utilise les mêmes variables Playwright et Chromium que admin-browser.mjs. Il vérifie le formulaire réel avec service fictif et réseau bloqué, y compris le retour à la version distante après conflit.

Sur double, une lecture par tentative. Deux écritures par changement validé, méthode et version du cache public, dans une transaction unique. Zéro écriture pour une saisie identique. Le cache de métriques indépendant regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré. AC7-02 reste ouvert. Rejouer sous émulateur avec deux sessions et les règles cibles, y compris refus administrateur et absence de storeSettings/public. La transaction exige désormais ce document initialisé par le parcours historique. Si la mise à jour de sa version échoue, la modification de méthode est annulée. Recette AI Studio personnelle en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Outils et restauration CMS · [92c143d](https://github.com/caciquEmpires/e-topup/commit/92c143d90cfee1c3b1e3f6707bdd64a6d7c11a72)

Trois échecs reproduits sur 5762bd4. Cinq tests ajoutés avec SQLite temporaire et identités fictives. Sous Node 22, 48/48 contrôles. Sous Node 24, 319/319 tests applicatifs et 77/77 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne.

Une relecture SQLite locale par trace et aucune lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré. AC7-05 et AC7-07 restent ouverts. Valider sur hôte privé la séparation physique des copies, les clés, la médiathèque, la preuve MFA serveur et la rétention du journal. La relecture vérifie la ligne au moment de son insertion. Elle ne détecte pas les altérations ultérieures du journal. Recette personnelle AI Studio en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Extensions et Fournisseurs · [497746e](https://github.com/caciquEmpires/e-topup/commit/497746e05acf41f7bfd945762cc2b56f3ae03b6d)

Quatre tests en échec sur 12a613e avant correction. Cinq tests ajoutés sur Express local, SQLite temporaire et flux fictifs. Sous Node 22, 32/32 contrôles. Sous Node 24, 324/324 tests applicatifs et 82/82 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne.

Sur double, zéro appel au flux lorsque le catalogue est désactivé, une seule page si la révision change entre deux sources, aucun résultat enregistré en cas de changement durant la dernière page. Les vérifications du registre utilisent SQLite sans lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré. AC7-01 et AC7-04 restent ouverts. Vérifier les sessions et la persistance commune sur hôte privé, les délais des adaptateurs et la reprise sur flux fournisseur autorisé en environnement isolé. Un appel déjà parti peut se terminer. La synchronisation historique HEXZ et la boutique publique restent inchangées. Recette AI Studio personnelle en attente, navigateur connecté indisponible.
