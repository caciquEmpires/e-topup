# Admin Center · contrôle du 18 décembre 2026

Base GitHub 898d69123502b8ee8fc2b8f33bb4438cd854dc13. La capture et la lecture du menu de /admin sur e-topup.ai.studio montrent sept entrées désactivées. Le SHA hébergé reste inconnu. Dans AdminCenterRoute.tsx, ces entrées étaient dépourvues de target. Le bilan 24/24 de DEVELOPMENT_PROGRESS.md mesure des critères isolés et ne constitue pas une recette des écrans en production.

| Module et objectif | Existant non raccordé au menu | Disponible dans cette branche | Validé uniquement en simulation | Manque pour exploiter le périmètre complet |
|---|---|---|---|---|
| Finances C7/C8 | adminMetrics, dépôts et historique | #finance, volumes sur 7/30/90 jours, solde clients actuel par devise distinct du chiffre d’affaires | walletReport, rapprochement et CSV par périmètre | Source exhaustive de relevés, ouverture et dernière écriture fiables, droits wallets.reconcile et finance.export vérifiés côté serveur, journal et téléchargement |
| Fournisseurs C5/C8 | Catalogue HEXZ et statut marchand | #suppliers, consultation manuelle de connexion, disponible et réservé, accès catalogue et reçus | Bascule de sources, incidents et reprise | Persistance des incidents et gestion multi-source. Les appels réels exigent une clé HEXZ et un service disponible |
| Apparence M1–M4 | Thème admin, bandeaux FR/ES des réglages boutique | #appearance, thème local persistant et accès au bandeau | StudioShelf, contentRouter, brouillons, versions et restauration | Éditeur de pages, menus, médias, aperçu et publication sur stockage réel avec droits séparés |
| Extensions E1/E2 | Graphe de extensions.ts, configuration Stripe | #extensions, dépendances directes et impact théorique, interrogation du statut public Stripe | Registre modifiable, connecteurs simulés | Registre persistant et activation autorisée avec contrôle des dépendances. Stripe verrouillé dans la vue et en PUT. Les paiements réels restent hors recette |
| Utilisateurs A1 | Identité Firebase, vérification de session et dossiers clients | #users, compte courant, nouvelle vérification serveur et accès clients | delegation.ts, rôles temporaires et révocation avec MFA fictif | Annuaire marchand et politiques persistantes, authentification forte vérifiée et audit. Un client ne devient pas opérateur |
| Outils A2/A3 | Santé serveur, OCR et index de plateformes | #tools, diagnostic à la demande et accès aux opérations existantes | Journal, incidents, restauration chiffrée et reprise | Relier les événements de production, conservation et restauration contrôlée sur copie de secours |
| Paramètres F1/E2 | AdminOperationsView, Paramètres et méthodes | #settings ouvre le formulaire existant, tarifs, méthodes et bandeaux | Connecteurs de paiement simulés | Valider séparément les fournisseurs externes. Pas de nouvel écran concurrent de saisie |

## Sécurité et recette

La session /api/admin/session doit renvoyer 204. Les nouveaux panneaux sont retirés au renouvellement et au refus. Le statut HEXZ exige le jeton marchand et requireVerifiedAdmin. Les lectures agrégées restent soumises aux règles Firestore. Un refus affiche une indisponibilité. Aucun montage des routeurs de démonstration, aucun nouveau droit, secret ou changement des règles. Le verrou de configuration Stripe ne désactive pas rétroactivement une configuration qui serait déjà active.

Recette isolée avec Node 24, tsc --noEmit, vite build, npm run test:rc (245 réussites). Chromium sur doubles, scripts/orders-lot1/admin-browser.mjs et legacy-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Vérifier accès refusé, session renouvelée, menus et recherche, USD indisponible puis HTG, thèmes, diagnostic, paramètres et anciennes routes. Aucune transaction ni validation de solde réel.

## Relais Studio

Comparer la branche develop à la base avant intégration. Préserver Google Auth et tout changement concurrent. Vérifier sur une copie de prévisualisation sans clients ni clés réelles. Ne pas activer les routeurs de fixtures en production. Aucun déploiement ni passage en maintenance sur cette seule recette. Les travaux internes restants ne sont pas des dépendances externes.

## 18 décembre 2026 · après d1d5f9c

- Finances et Outils. openMerchantStore.report réutilise walletReport et vérifie les habilitations au départ, sur instantané et avant retour. CSV en mémoire, événement obligatoire avant restitution. history limite à 50 événements par périmètre avec curseur exclusif et identifiant pseudonymisé. Aucune route publique. La source exhaustive des écritures, la session serveur, le téléchargement et la rétention restent à raccorder.
- Extensions. Registre SQLite sur disque par périmètre avec contrôle de révision, dépendances et journal atomique. Le défaut reprend le graphe historique complet. Aucune action Stripe. Ce stockage local nécessite un dossier privé persistant. Ne jamais l'utiliser comme registre partagé sur instances éphémères. Prévoir une autorité durable compatible Starter et appliquer l'état aux consommateurs avant d'ouvrir les commandes.
- Mesures. Le hook partage uniquement la promesse en cours pour le même objet source. Aucun résultat conservé après succès ou erreur. 20 appels simultanés donnent 1 lecture sur double, sans estimation de facture réelle.
- Fournisseurs, Apparence, Utilisateurs et Paramètres restent au niveau décrit dans le tableau. Priorité suivante aux habilitations persistantes et à la vérification des droits côté serveur. Ne jamais accepter de politique, d'identité ou de relevé fourni par le navigateur.
- Work, Node 24.24.0, 8/8 via node --test scripts/orders-lot1/metrics.test.ts scripts/orders-lot1/merchantStore.test.ts. Base temporaire réelle, autorité et relevés synthétiques. Concurrence, refus, révocation, erreur de journal, réouverture et cache. Pas de validation distante.
- Recette AI Studio à transmettre sur clone isolé de develop. Vérifier node:sqlite sur le runtime de test, npm run test:rc, npm run lint, npm run build, session Google, agrégats après renouvellement et refus. Aucun montage du magasin local en production, aucune synchronisation vers main.

## 18 décembre 2026 · Suite de 7a779906a5ecedf6d005bc0773505b30e4ddffa7

Fonctions serveur disponibles via openMerchantStore en environnement privé mono-instance. Aucun montage HTTP ni déploiement. Les fonctions internes restantes ne sont pas des dépendances externes.

| Module | Travail et preuve Work | Suite et dépendances |
|---|---|---|
| Utilisateurs | inspectRole et changeRole, révision attendue, expiration à une heure maximum, MFA de cinq minutes maximum, annuaire de confiance, révocation et journal atomiques. analyst, editor et reviewer limités aux droits A1. | Brancher annuaire et session vérifiés. La révision du rôle doit être liée à la session serveur. Incrémenter les versions de politique à chaque changement ou récupération. Ne jamais lire ces valeurs depuis le corps HTTP. Les consommateurs editor et reviewer restent à intégrer. |
| Finances | report revalide le rôle analyst avant lecture, sur instantané et avant restitution. Le CSV reste interdit au délégué. | Relevés exhaustifs et export marchand contrôlé à raccorder. |
| Fournisseurs | syncSupply utilise supplyPreview et supplierAlerts. Autorisation de synchronisation distincte, 12 sources maximum, génération contrôlée, empreinte du brouillon, panne, reprise et journal durable. monitorSupply masque les observations après 60 secondes ou changement de brouillon. | Fournir un brouillon filtré par périmètre et des adaptateurs à délais bornés. Valider séparément les contrats fournisseurs et accès HEXZ. Aucune commande ni mise à jour du catalogue public. |
| Outils | history conserve les événements de droits avec identifiants hachés et les compteurs de synchronisation. Test de panne de journal. | Restauration sécurisée et rétention à intégrer. |
| Extensions | Régression du registre et contrôle des conflits testés. | Appliquer le registre aux consommateurs après mise en place du stockage partagé. |
| Apparence | Droit cms.edit prévu par le rôle editor. | Relier le stockage et la gestion des versions au CMS. Aucun droit de publication délégué. |
| Paramètres | Configuration historique préservée. | Centralisation technique et validation des connecteurs encore nécessaires. |

Work, Node 24.24.0, copie de travail réutilisée avec fichiers de la tranche actualisés depuis GitHub. 13/13 contrôles ciblés, 255/255 test:rc, TypeScript et Vite/PWA réussis. SQLite sur fichiers temporaires réels. Horloge, MFA, annuaire, relevés et flux isolés. Mesure du cache en vol inchangée, 20 appels pour 1 lecture simulée. Aucune mesure Firestore réelle. Pas de changement de règles.

Recette pour AI Studio sur clone isolé du commit contenant cette section. Rejouer node --test scripts/orders-lot1/merchantStore.test.ts scripts/orders-lot1/metrics.test.ts puis npm run test:rc, npm run lint et npm run build. Vérifier compatibilité SQLite du runtime, renouvellement Google et refus. Ne pas monter SQLite sur un système de fichiers éphémère, ne pas fusionner, publier ou activer Stripe.

## 18 décembre 2026 · CMS privé et récupération après 2121e7b933f1d2a41fd9567f8a7f70c493954730

| Module | Utilisable et preuve en environnement isolé | Suite interne et dépendances |
|---|---|---|
| Apparence | openMerchantStore conserve brouillon, menu, thème clair/sombre, pages bilingues, références média et 12 versions privées maximum. Aperçu FR/ES, validation de version et restauration en brouillon par changeContent. Relecture après fermeture. | Relier éditeur visuel, médiathèque autorisée par périmètre, sessions vérifiées et stockage partagé Starter. Aucun déploiement. |
| Extensions | Chaque édition vérifie le registre réel et sa révision. Désactivation des médias ou de la boutique testée. | Raccorder les autres consommateurs et le panneau de gestion. |
| Utilisateurs | Délégation editor exercée sur le CMS. Retrait immédiat et refus de publication vérifiés. | Annuaire de confiance et authentification forte à raccorder. |
| Outils | Archive AES-256-GCM du CMS par périmètre, clé éphémère de test, journal atomique, récupération sur base vide ouverte explicitement avec recoveryCopy. Mauvaise clé, altération, média retiré et écrasement refusés. | Réserver la copie à un fichier isolé. Clé serveur de 32 octets hors dépôt, conservation et rotation à définir avant exploitation. Aucun fichier média, secret, droit ou portefeuille dans cette sauvegarde. |
| Paramètres | Les thèmes du CMS sont versionnés. Les paramètres historiques restent séparés. | Centralisation technique à réaliser. |
| Finances | Régression des rapports et refus vérifiée sur doubles. | Source exhaustive et export protégé côté marchand à raccorder. |
| Fournisseurs | Régression de la surveillance sur flux synthétiques. | Raccordement des sources autorisées et validation HEXZ à réaliser. |

Contrat privé merchantContentRouter(verify). Le serveur doit résoudre le jeton, le périmètre et le magasin propre à la requête. GET view=draft, preview, release ou modules. POST avec generation et registryRevision issues de la lecture et command.action save, restore ou publish. Cette dernière crée une version privée, sans trafic public. Le routeur n'est pas monté dans server.ts. Aucune route HTTP de sauvegarde ou restauration de base. Ces deux opérations exigent backup.restore, cms.edit, cms.publish et MFA récent, sans délégation.

Work, Node 24.24.0, copie locale actualisée. 18/18 tests ciblés, 260/260 test:rc, lint TypeScript et build Vite/PWA réussis. Express local, SQLite temporaire et identités synthétiques. Cache en vol vérifié sur double, 20 demandes pour une lecture. Aucun appel Firestore réel. Pas de validation Studio à ce stade.

Recette AI Studio sur copie isolée du commit contenant cette note. Exécuter node --test scripts/orders-lot1/merchantContent.test.ts puis npm run test:rc, npm run lint et npm run build. Vérifier les refus, les deux langues et la séparation brouillon/version. Ne pas activer le routeur sur une instance éphémère ni synchroniser main.

## 18 décembre 2026 · Paramètres après dff984c4a5afb2aee01b48caff28840a817900ba

| Module | Fonction et vérification isolée | Action restante |
|---|---|---|
| Paramètres | Les trois enregistrements du formulaire historique passent par la même transaction Firestore avec le SDK utilisateur. Comparaison du brouillon, de sa base et du document actuel. Seuls les champs commerciaux modifiés et leurs dérivés sont mis à jour. Aucun écrasement à l’initialisation concurrente. | Recette à deux sessions sur émulateur puis vérification des règles de la base nommée. Centralisation des paramètres techniques des connecteurs encore à faire. |
| Fournisseurs | Synchronisation complète HEXZ à partir des réglages synchronisés, sans enregistrer la saisie en cours. Sur document existant seuls les compteurs et horodatages changent. | Les lots catalogue et la mise à jour finale restent distincts. Valider les flux externes hors production. |
| Finances | Taux et marges vérifiés avant le lancement du recalcul, conversions historiques préservées. Les règles régionales incompatibles avec le format enregistré sont refusées. | Pas de verrou global entre les lots de recalcul. Relevés exhaustifs et export restent à raccorder. |
| Apparence | Un changement du bandeau ne remplace plus une marge concurrente. Test avec le vrai service et un double Firestore. | Éditeur CMS visuel et médiathèque à intégrer. |
| Outils | Métriques du service par tentative de lecture et écriture confirmée. Deux lectures sur reprise simulée, zéro écriture en conflit, une en fusion compatible. Cache en vol inchangé, 20 demandes pour une lecture sur double. | Mesure des quotas réels non effectuée. |
| Utilisateurs | Session SDK et règles existantes conservées. Refus de lecture simulé, aucun enregistrement. | Annuaire et vérification d’accès en environnement isolé complet. |
| Extensions | Aucun changement des connecteurs. Tests du registre rejoués. | Raccordement du panneau au registre partagé. |

Work sur copie locale, fichiers modifiés comparés par identité de blob avec la base GitHub. Node 24.24, 24/24 tests ciblés et 266/266 test:rc, TypeScript et Vite/PWA réussis. Les tests transactionnels remplacent le SDK par un double sans réseau. Chaque tentative ajoute une lecture du document pour contrôler la concurrence. Aucun nouvel abonnement. Les écritures sans changement sont évitées. Pas de test sur données clients ni de mesure de facturation.

Recette AI Studio à effectuer sur le commit contenant cette section. Vérifier sur émulateur deux modifications du même champ, deux champs distincts, annulation de l’abandon du brouillon et saisie pendant la sauvegarde. Contrôler le refus non marchand, les paramètres historiques et la connexion Google. Aucun déploiement ni activation de paiement.

## 18 décembre 2026 · Finances C7/C8 · [cf3e34c](https://github.com/caciquEmpires/e-topup/commit/cf3e34cec957024f0ad9c8b95f13a3eb7cdfc5cf)

Base eddfd489b47aad5476a49b01ad616ee0a7cc5c37. La livraison ci-dessous est privée sur develop. Le routeur ne figure pas dans server.ts.

| Module | Fonction et preuve Work | Suite |
|---|---|---|
| Finances | financeReport reprend walletReport, vérifie inventaire, ouvertures et ordre des écritures. GET /wallets donne les totaux par devise en centimes exacts. Le statut reste en révision si deux écarts se compensent. POST /wallets/export produit un CSV minimisé sans identifiant. | Relier le panneau et fournir un inventaire indépendant et exhaustif par périmètre, avec date de clôture, ouvertures fiables et liste ordonnée des écritures. Ne jamais le reconstruire depuis le lot à vérifier. |
| Utilisateurs | Session et périmètre injectés par le serveur. Droits relus après la source. Export réservé à wallets.reconcile et finance.export avec second facteur de moins de cinq minutes et sans délégation. | Raccorder le vérificateur de sessions et la source de droits réels. Authentification doublée dans les tests. |
| Outils | Journal avant restitution. Échec du journal, révocation ou inventaire incomplet bloquent la réponse. | Stockage d’audit partagé requis. Les mesures locales ne sont pas la facturation réelle. |
| Paramètres | Plafond de 60 documents par transaction de relevés, une tentative, hors coût de préparation de l’inventaire. | Prévoir un découpage comptable validé pour les lots supérieurs, sans troncature automatique. |
| Fournisseurs | Régression de la surveillance sur flux synthétique. | Valider les accès et les flux externes. |
| Apparence | Régression du CMS privé sur SQLite. | Éditeur visuel et médiathèque à raccorder. |
| Extensions | Registre couvert par les tests de non-régression. | Relier le panneau au stockage partagé. |

Source firestoreFinanceSource via SDK client lié à la session utilisateur. Seuls les documents clientWallets et clientLedger explicitement attendus sont demandés. Aucun résultat financier mis en cache. Sur double, quatre lectures distinctes pour deux portefeuilles et deux écritures. Zéro lecture pour les inventaires hors budget, hors périmètre ou avec identifiants répétés. Cache des mesures générales inchangé, 20 demandes simultanées pour une lecture sur double.

Work, Node 24.24.0, Express local, SQLite temporaire, identités et documents synthétiques. 30/30 contrôles ciblés inclus dans 272/272 test:rc, lint TypeScript et Vite/PWA réussis. Aucun accès Firebase réel ni essai du SDK sur émulateur pour cette tranche.

Recette Studio sur clone isolé de [cf3e34c](https://github.com/caciquEmpires/e-topup/commit/cf3e34cec957024f0ad9c8b95f13a3eb7cdfc5cf). Rejouer node --test scripts/orders-lot1/merchantFinance.test.ts, npm run test:rc, npm run lint et npm run build. Sous émulateur nommé, vérifier les règles, le refus hors marchand et le changement de session. Aucun montage public, aucune activation Stripe ni fusion.

## 18 décembre 2026 · Commandes Extensions · [7be7b08](https://github.com/caciquEmpires/e-topup/commit/7be7b082a8535ace9d3e21118a469944a51b05a5)

Base cc98d012425ae082f7b01990128d351f512a3cab. Le panneau demande explicitement le registre privé. Les états proviennent du serveur. Le graphe reste consultable en cas d’indisponibilité, sans commande de modification.

| Module | Preuve Work | Action restante |
|---|---|---|
| Extensions | Panneau React, GET et POST /api/admin/extensions, registre SQLite sur fichier temporaire. Révision et périmètre contrôlés. Dépendances, annulation, confirmation, concurrence, refus du noyau et des identifiants non prévus. | Monter merchantRouter sous /api/admin seulement avec vérification réelle par requête et stockage partagé. Aucun montage dans server.ts. |
| Apparence | Désactiver storefront suspend l’aperçu CMS privé. Réactiver retrouve le brouillon. | Relier l’éditeur visuel et la médiathèque. La boutique publique reste indépendante. |
| Utilisateurs | extensions.manage vérifié à la lecture et à la mutation. Retrait des commandes après refus. | Connecter l’annuaire et les sessions de confiance. |
| Outils | Deux changements confirmés donnent deux entrées de journal. La requête concurrente refusée ne crée pas d’événement. | Durabilité du journal partagé. |
| Finances | Routeur privé regroupé avec le CMS et Extensions. Tests de rapprochement et refus rejoués. | Inventaire indépendant et branchement du panneau requis. |
| Fournisseurs | Régression de la synchronisation sur données synthétiques. | Contrats et adaptateurs externes à valider. |
| Paramètres | Contrôles des réglages et des compteurs rejoués. Aucun contrôle de paiement via Extensions. | Recette Firestore multi-session et centralisation des connecteurs. |

Node 24, 32/32 ciblés, 274/274 test:rc, lint TypeScript et build Vite/PWA réussis. Chromium avec identité fictive et serveur Express local, persistance SQLite entre requêtes. Contrôles graphiques sur 320, 390, 768 et 1440 px en clair et sombre, sans débordement. Reprise de la carte, du thème et de la navigation approuvés, sans maquette dédiée à Extensions. Les autres parcours historiques du script admin-browser sont restés verts. Aucun appel Firestore pour le registre local. Mesure en vol inchangée sur double, 20 demandes pour une lecture. Aucun coût réel mesuré.

Recette AI Studio sur copie isolée de [7be7b08](https://github.com/caciquEmpires/e-topup/commit/7be7b082a8535ace9d3e21118a469944a51b05a5). Lancer npm run test:rc, npm run lint et npm run build puis node scripts/orders-lot1/admin-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Tester la perte de session et la révision périmée. Ne pas activer les comptes de test hors environnement isolé ni synchroniser main.

## 18 décembre 2026 · Finances · [b8ca4b3](https://github.com/caciquEmpires/e-topup/commit/b8ca4b3289c831aedb27074c58f3c63f02343a51)

Le panneau conserve les agrégats historiques. Sur demande, il consulte le routeur privé avec la session courante, sans transmettre de périmètre ni de filtre. Le relevé indique la clôture UTC, les totaux, le nombre de concordances et les anomalies par numéro de ligne sans identifiant client. Le serveur contrôle et journalise chaque accès. Le téléchargement exige finance.export, une authentification renforcée récente et une réponse CSV correspondant au relevé affiché, date et lignes comprises. Une erreur efface le relevé.

Preuve Work en isolation avec Express, SQLite temporaire, identité et inventaire fictifs. Deux écarts de +0,01 et −0,01 USD donnent deux lignes à examiner malgré le total nul. Un seul fichier téléchargé. Refus après changement de clôture, retrait du droit d’export et inventaire incomplet. Aucun chargement automatique du rapprochement, une consultation de source au premier clic, aucune consultation supplémentaire sur refus de permission. Réponses no-store. Le test distinct des métriques groupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

Node 24, 274/274 tests dont contrôles du cache, 32/32 ciblés rejoués, TypeScript et Vite/PWA réussis. Chromium en clair et sombre sur 320, 390, 768 et 1440 px sans débordement horizontal. Carte et navigation existantes conservées. Les listes de synthèse ont un texte partiellement rogné sur les captures du navigateur isolé, à comparer dans Studio. Extensions et parcours historiques rejoués. Aucun changement fonctionnel des six autres modules.

Recette AI Studio à effectuer avec le compte personnel uniquement sur clone isolé de [b8ca4b3](https://github.com/caciquEmpires/e-topup/commit/b8ca4b3289c831aedb27074c58f3c63f02343a51). Rejouer npm run test:rc, npm run lint, npm run build puis node scripts/orders-lot1/admin-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Vérifier la lisibilité des filtres et les refus. Aucun envoi effectué, navigateur connecté indisponible. Le montage public reste bloqué par AC7-03.

## 18 décembre 2026 · Fournisseurs · [d97850f](https://github.com/caciquEmpires/e-topup/commit/d97850fb7772eafca01c1763df81623f07558814)

Sur serveur privé, le panneau lit le suivi des sources liées et lance une synchronisation des observations si le relevé manque ou a expiré. Le moteur existant enregistre la génération et les incidents avec leur audit dans SQLite. Le panneau indique pour chaque source le nombre de pages, les flux complets, partiels, indisponibles ou sans liaison, les échecs consécutifs et les rétablissements. Le statut du flux ne garantit pas la disponibilité d’un produit. Le catalogue et le parcours HEXZ historique restent indépendants.

GET et POST /api/admin/supply imposent suppliers.monitor et le périmètre de la session. L’écriture exige aussi canSync et la concordance de la génération, du catalogue et de l’opérateur avec sa version. Aucun choix de source par le navigateur. Réponses privées sans mise en cache HTTP, aucun prix, référence produit ou détail d’erreur fournisseur restitué. Le relevé disparaît à expiration ou sur refus. La synchronisation est manuelle et bornée par le moteur existant.

Preuve Work en isolation, Express et SQLite temporaires, identité et flux fictifs. Deux flux interrogés une fois chacun, dix relectures du relevé de moins de 60 secondes sans nouvel appel de flux. Aucun accès Firestore réel mesuré. Refus de session, de commande modifiée, de contexte périmé et de synchronisation non autorisée. Chromium sur 320, 390, 768 et 1440 px, clair et sombre, sans débordement horizontal. Réutilisation de la carte et des boutons existants. Finances, Extensions et parcours historiques rejoués. Autres modules inchangés. Node 24, 276/276 sur test:rc, 34/34 ciblés, TypeScript et build Vite/PWA réussis.

AC7-04 reste ouvert. Recette Studio sur copie isolée de [d97850f](https://github.com/caciquEmpires/e-topup/commit/d97850fb7772eafca01c1763df81623f07558814) avec compte personnel uniquement. Rejouer npm run test:rc, npm run lint, npm run build puis node scripts/orders-lot1/admin-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Contrôler les refus et la récupération après panne. Navigateur connecté indisponible, aucune validation Studio revendiquée.

## 18 décembre 2026 · Outils · [d922ca0](https://github.com/caciquEmpires/e-topup/commit/d922ca0e999ba3c6e0a5d7a13d16fd987d0c6f1b)

Sur serveur privé, Outils consulte les événements enregistrés du périmètre marchand en UTC. Filtrage serveur par action, pagination décroissante par séquence, retour aux événements récents par Lire le journal. L’écran présente seulement les dates et les libellés prédéfinis. Il ne restitue ni identité, ni empreinte d’opérateur, ni contenu libre. Le journal couvre les actions consignées par le magasin privé, sans prétendre recenser les refus HTTP, les erreurs Firebase ou les diagnostics de production.

GET /api/admin/history exige audit.read à chaque page. Curseur chiffré et authentifié via le mécanisme existant, lié à l’opérateur, sa version, sa délégation, son périmètre et son filtre. Validité de cinq minutes. Clé éphémère du routeur, reprise depuis la première page après redémarrage. Aucune lecture automatique, aucun cache HTTP. Une requête SQLite indexée sur les événements lit au plus onze lignes pour en afficher dix, sans décompte complet. Aucun appel Firestore du journal local. Le test distinct des métriques groupe 20 demandes simultanées en une lecture sur double. Aucune mesure de facturation réelle.

Preuve Work en isolation avec Express, SQLite temporaire et identité fictive. Tests de pagination pendant une insertion, filtre, curseur modifié, changement de version, révocation, paramètres interdits et journal vide. Chromium confirme la lecture, la page suivante, le filtre fournisseur et le retrait des résultats après refus. Quatre largeurs de 320 à 1440 px en clair et sombre sans débordement horizontal. Filtre dépliable pour éviter le texte rogné du sélecteur initial. Navigation et carte existantes conservées. Node 24, 278/278 sur test:rc, 36/36 ciblés, TypeScript et Vite/PWA réussis.

| Module | Portée de cette tranche |
| --- | --- |
| Outils | Consultation du journal uniquement. L’archive et la récupération sur copie isolée restent côté serveur. AC7-05 ouvert. |
| Finances | Événements de rapprochement et production CSV. Aucun montant transmis par le journal. |
| Fournisseurs | Filtre de synchronisation contrôlé dans Chromium. Adaptateurs externes toujours requis. |
| Extensions | Pagination sur changements du registre privé, y compris après insertion concurrente. |
| Utilisateurs | Libellés d’attribution et de révocation. Administration des rôles à raccorder séparément. |
| Apparence | Libellés des événements du CMS privé. Aucun changement du circuit de publication. |
| Paramètres | Régression des tests de configuration. Aucun nouveau raccordement au journal. |

Recette Studio à effectuer sur clone isolé de [d922ca0](https://github.com/caciquEmpires/e-topup/commit/d922ca0e999ba3c6e0a5d7a13d16fd987d0c6f1b), compte personnel uniquement. Rejouer npm run test:rc, npm run lint, npm run build puis node scripts/orders-lot1/admin-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Vérifier les pages après révocation et le retour au début sur expiration. Navigateur connecté indisponible, aucun envoi effectué.

## 18 décembre 2026 · Utilisateurs · [dd2bf3e](https://github.com/caciquEmpires/e-topup/commit/dd2bf3ea6369354c0cd9be16ab8a9b110a1fdf23)

Le panneau privé réutilise les trois rôles existants. Un gestionnaire saisit un identifiant de collaborateur connu, choisit éditeur (cms.edit), réviseur (incidents.manage) ou analyste (wallets.reconcile), puis vérifie et confirme une attribution ou une révocation. Les durées proposées sont 15, 30 ou 60 minutes à partir de la vérification. L’échéance enregistrée ne prouve pas un accès effectif. Modifier la sélection invalide la prévisualisation. Pas de recherche dans les comptes clients.

POST /api/admin/roles/review et /confirm. Le serveur impose le périmètre de session, roles.manage et un second facteur récent de cinq minutes maximum. Il contrôle l’éligibilité, les refus explicites et les droits transmis. Confirmation opaque valable deux minutes liée au destinataire, à son profil, au gestionnaire, au rôle, au périmètre, à la durée et à la révision. Relecture en transaction et audit atomique. Aucun identifiant dans la chaîne de requête. Aucune mise en cache HTTP ni lecture automatique. Clé éphémère du routeur, nouvelle vérification après redémarrage ou changement d’instance.

Preuve Work sur annuaire et second facteur fictifs, serveur Express et SQLite temporaire. Deux confirmations concurrentes donnent une attribution et un conflit. Refus sur changement de profil, de durée, de périmètre, verrouillage, auto-attribution et second facteur absent ou périmé. Chromium vérifie l’annulation, la modification de durée, l’attribution éditeur, la révocation et le refus sans second facteur. Navigation et carte existantes conservées, quatre largeurs de 320 à 1440 px en clair et sombre sans débordement horizontal. Node 24, 280/280 sur test:rc, 38/38 ciblés, TypeScript et Vite/PWA réussis. Aucun accès Firestore réel. Le test distinct des métriques groupe 20 demandes en une lecture sur double.

| Module | Portée de la vérification |
| --- | --- |
| Utilisateurs | Gestion sur annuaire privé isolé. AC7-06 reste ouvert. |
| Finances | L’analyste lit le rapprochement, ne peut exporter et perd son accès dès la requête suivant la révocation. |
| Outils | Attribution, rapprochement puis révocation consignés dans l’ordre. |
| Apparence | Attribution éditeur via panneau et tests existants du CMS privé rejoués. |
| Fournisseurs | Suivi rejoué. Le parcours de traitement délégué des incidents reste à raccorder. |
| Extensions | Registre et refus rejoués. Aucun droit de gestion transmis par ces rôles. |
| Paramètres | Tests de configuration rejoués. Aucun nouveau droit délégué. |

Recette Studio à effectuer depuis le compte personnel sur clone isolé de [dd2bf3e](https://github.com/caciquEmpires/e-topup/commit/dd2bf3ea6369354c0cd9be16ab8a9b110a1fdf23). Lancer npm run test:rc, npm run lint, npm run build puis node scripts/orders-lot1/admin-browser.mjs avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Contrôler le retrait d’accès entre deux sessions fictives. Le navigateur connecté reste indisponible, aucun envoi effectué.

## 19 décembre 2026 · Apparence · [f3696b6](https://github.com/caciquEmpires/e-topup/commit/f3696b697544b2ebc3d2df5035736a6dac55bf64)

Le panneau privé charge et enregistre un brouillon via le CMS existant. Création de pages, titres et textes FR/ES, ajout et ordre des liens du menu, édition et déplacement des sections, sélection de bannières locales autorisées, textes alternatifs et pages cibles, catégories cartes cadeaux et jeux, thèmes clair et sombre. L’aperçu local permet de changer de langue et de page. Les catégories sont représentées par leurs libellés, sans lecture du catalogue. Quitter le panneau perd les changements non enregistrés.

La validation partagée limite le contenu à 32 000 octets UTF-8. Le routeur privé contrôle cms.edit, le périmètre de session, la génération et la révision du registre. Chaque client privé doit renvoyer le contexte obtenu à la lecture. Le composant historique StudioMedia transmet les deux champs supplémentaires lorsqu’ils sont disponibles. Un conflit préserve la saisie locale, un rechargement avec modifications exige confirmation et un refus d’accès masque le brouillon. Aucun bouton de publication dans cette tranche.

Preuve Work sur Express, SQLite temporaire et identité fictive. Chromium vérifie le refus des traductions manquantes, l’aperçu espagnol, la sauvegarde de deux pages, le média, le réordonnancement du menu, le conflit, le rechargement et le refus d’accès. État publié nul sur le parcours de création. Quatre largeurs de 320 à 1440 px en clair et sombre, sans débordement horizontal. Carte et navigation historiques conservées. Contraste du menu de prévisualisation corrigé pour les thèmes opposés. Node 24, 280/280 sur test:rc, 38/38 ciblés, TypeScript et build Vite/PWA réussis. Parcours historiques des neuf modules et de StudioMedia rejoués. Aucun accès Firestore réel. Aperçu sans requête CMS par frappe. Le test séparé des métriques groupe 20 demandes simultanées en une lecture sur double.

| Module | Portée |
| --- | --- |
| Apparence | Brouillons et aperçu privés. Médiathèque limitée aux images locales autorisées. AC7-07 ouvert. |
| Extensions | Contrôle des révisions du registre et désactivation de l’aperçu privé rejoués. |
| Utilisateurs | Refus après retrait de cms.edit et contrôles de délégation rejoués. |
| Outils | Journal existant et récupération sur copie isolée rejoués. |
| Finances | Rapprochement et export en isolation inchangés. |
| Fournisseurs | Suivi des flux et révocation rejoués sur doubles. |
| Paramètres | Bandeau historique conservé séparément, tests de configuration rejoués. |

Recette Studio sur clone isolé de [f3696b6](https://github.com/caciquEmpires/e-topup/commit/f3696b697544b2ebc3d2df5035736a6dac55bf64) avec le compte personnel uniquement. Rejouer npm run test:rc, npm run lint, npm run build puis les scripts admin-browser.mjs et legacy-browser.mjs sous scripts/orders-lot1 avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH. Vérifier le conflit entre deux éditions sans publier. Navigateur connecté indisponible, aucun envoi effectué.

## 19 décembre 2026 · Incidents fournisseurs · [5022074](https://github.com/caciquEmpires/e-topup/commit/5022074887997e4cb719509734b5c74fb04bf24c)

| Module | Fonction et limites |
| --- | --- |
| Fournisseurs | GET /api/admin/supply-incidents retourne les incidents du dernier relevé valide. POST accepte id, action, context, generation et version. Actions claim, investigate et release. Une panne persistante conserve son attribution. Un flux rétabli quitte la liste, une nouvelle panne démarre sans attribution. Un changement de liaison invalide le relevé. Aucun appel externe pour instruire un dossier. |
| Utilisateurs | incidents.manage permet au réviseur de traiter les incidents sans accès au suivi complet ni à la synchronisation. Seul le titulaire lance la vérification. Le titulaire peut remettre le dossier en attente. Un gestionnaire ayant aussi roles.manage peut le libérer après révocation. Aucun droit financier ajouté. |
| Outils | Journal atomique des prises en charge, vérifications, remises en attente et rétablissements. Aucun identifiant d’opérateur ou détail de flux restitué au réviseur. Le journal privé reconnaît les quatre libellés. |
| Finances | Tests de rapprochement et de refus d’export rejoués en isolation. |
| Apparence | Parcours bilingue et refus du CMS rejoués. |
| Extensions | Registre et contrôle des dépendances rejoués. |
| Paramètres | Tests de configuration et de reprise sur doubles rejoués. |

Les décisions du réviseur ne déclarent jamais un fournisseur rétabli. Seule la synchronisation des observations peut constater ce rétablissement. La lecture et l’écriture exigent une session autorisée. Toute commande périmée, hors contexte ou visant un relevé vieux de 60 secondes ou plus est refusée. Le gestionnaire peut réattribuer le travail par remise en attente puis nouvelle prise en charge.

Preuve Work en isolation, serveur Express, SQLite temporaire et deux sources fictives. Deux prises concurrentes donnent un succès et un conflit. Révocation effective à la requête suivante. Échec du journal sans modification persistée. Panne récurrente, changement de catalogue et expiration testés. Deux appels de flux lors de la synchronisation initiale, aucun appel supplémentaire durant le traitement. Cache des métriques testé séparément sur double, 20 demandes pour une lecture. Aucun quota Firebase réel mesuré. Node 24, 284/284 tests, 42/42 ciblés, TypeScript et build Vite/PWA réussis. Chromium vérifie les parcours existants, les nouvelles commandes sont testées via HTTP.

AC7-04 et AC7-06 restent ouverts. Le panneau de suivi existant ne pilote pas encore ces commandes. Référence du parcours à fournir par Zah et à faire approuver selon la gouvernance du 19 décembre. Annuaire, sessions, persistance partagée et adaptateurs fournisseurs à valider. Recette Studio sur copie isolée de [5022074](https://github.com/caciquEmpires/e-topup/commit/5022074887997e4cb719509734b5c74fb04bf24c) avec compte personnel uniquement. Rejouer npm run test:rc, npm run lint, npm run build et node --test scripts/orders-lot1/merchantIncidents.test.ts. Navigateur connecté indisponible, aucune validation Studio revendiquée.

## 19 décembre 2026 · UI-AC-01 · [d36491d](https://github.com/caciquEmpires/e-topup/commit/d36491d73e00ada553db3a431956475bab321a82)

Fournisseurs et Utilisateurs · Depuis Fournisseurs, ouvrir Incidents fournisseurs ou /admin#suppliers/incidents. La liste et les trois compteurs utilisent uniquement le relevé autorisé. Le réviseur prend un dossier libre. Seul le titulaire lance l’investigation. Il peut remettre le dossier en attente. La reprise par un tiers impose incidents.manage, roles.manage et révocation prouvée du titulaire. Un conflit impose une relecture explicite. Aucune résolution manuelle. La synchronisation reste seule compétente pour constater le retour du fournisseur.

Node 24 en isolation, 284/284 tests applicatifs, 42/42 contrôles ciblés, TypeScript et Vite/PWA réussis. Chromium a validé les parcours historiques et 48 configurations du panneau (320, 390, 768, 1024, 1440 et 1920 px, deux orientations, clair/sombre, FR/ES). Aucun débordement horizontal détecté. Deux sessions, tactile émulé, clavier, annulation, chargement, conflit, révocation, échec du journal, expiration en confirmation et retour à vide après synchronisation vérifiés avec Express et SQLite temporaires.

Le navigateur appelle /api/admin/supply-incidents à l’ouverture, sur relecture ou commande. Aucun sondage, aucun appel fournisseur supplémentaire sur les interventions (4 appels de préparation, toujours 4 après traitement), aucune lecture Firestore ajoutée par le panneau. Cache HTTP désactivé. Aucun quota réel mesuré. Recette Google AI Studio à rejouer sur copie isolée avec le compte personnel uniquement. Vérifier l’admission des réviseurs sur l’hôte privé, l’annuaire, la persistance partagée et les adaptateurs. Aucune activation en production. Finances, Apparence, Extensions, Outils et Paramètres conservent leurs réserves de recette.


## 19 décembre 2026 · UI-PWA-01 v1.1 · [dca355f](https://github.com/caciquEmpires/e-topup/commit/dca355f2a513e06ac8a2bf624a37352d40a899cb)

La commande partagée est accessible dans la navigation de l’espace marchand, indépendamment du rôle admis par la session. Invitation sur le tableau de bord. Aucune extension des permissions. Les réserves propres aux sept modules restent ouvertes.


## 19 décembre 2026 · Reprise après expiration · [6d8ea16](https://github.com/caciquEmpires/e-topup/commit/6d8ea167b5043bda5cebc36ba792cf2e38b0b12f)

### Utilisateurs

Dans Utilisateurs, saisir le collaborateur, choisir Réviseur et Révoquer ce rôle, vérifier puis confirmer. Une délégation expirée peut maintenant être révoquée explicitement sans réouverture des accès. Le gestionnaire doit toujours présenter un second facteur récent et le droit roles.manage dans le périmètre. La confirmation dépend de la révision, de l’échéance et de son état. Après renouvellement ou franchissement de l’échéance, refaire la vérification. Les rôles analyste et éditeur gardent leurs conditions antérieures.

### Fournisseurs

Après révocation, relire les incidents puis remettre séparément le dossier en attente avec les droits incidents.manage et roles.manage. Aucun changement automatique de titulaire ni déclaration de rétablissement. Deux appels fournisseur à la synchronisation du test HTTP, toujours deux après traitement. Aucun ajout de lecture Firestore. Quotas et cache réels non mesurés.

### Outils

Le journal enregistre séparément la révocation et la remise en attente. En cas d’échec de journalisation, la révocation est annulée et la reprise reste refusée.

Deux tests HTTP reproduisaient le blocage avant correction. Après correction sur Node 24, 286/286 tests applicatifs, 44/44 contrôles ciblés dont 6 scénarios incidents, TypeScript et Vite/PWA réussis. Chromium isolé a parcouru Utilisateurs puis Fournisseurs, les 48 configurations UI-AC-01 et les sept destinations marchandes. Contrôle PWA hors ligne réussi sur 35 ressources. AC7-04 et AC7-06 restent ouverts. La recette utilise Express, SQLite temporaire, annuaire et sessions de test. Une attribution sans preuve exploitable ou un profil retiré de l’annuaire demeure bloqué. Vérifier les profils désactivés, la persistance partagée et les adaptateurs privés avant livraison. Recette AI Studio à rejouer sur copie isolée du commit avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Outils · Journal multi-instance · [e7d480c](https://github.com/caciquEmpires/e-topup/commit/e7d480cf8d9e3686dee802eec8268de5ebdcd713)

Depuis Outils, utiliser Lire le journal puis Événements précédents. L’hôte privé peut maintenant appeler `merchantRouter(verify, {journal, key})`. Fournir un identifiant stable et distinct par journal (1 à 64 lettres ASCII, chiffres, tirets ou traits de soulignement) et une clé dédiée de 32 octets en mémoire, partagée uniquement entre instances qui lisent la même source. Ne jamais les accepter du navigateur. Sans cette option, la clé reste locale au routeur. Une configuration invalide est refusée dès le montage.

Chaque requête vérifie audit.read. La reprise expire cinq minutes après la première page, sans prolongation. Le curseur protège la séquence, la date et le type de la prochaine ligne attendue. Après rupture, changement de version du curseur ou rotation, relire le journal depuis la première page. Toujours une lecture SQLite bornée à onze lignes par page, sans décompte global, sans nouvelle lecture Firestore. Le test distinct des métriques regroupe 20 requêtes simultanées en une seule lecture sur double. Aucun quota réel mesuré.

Trois scénarios reproduits avant correction. Six tests du journal réussis sur Node 22.22 et 24.24. Deux serveurs Express locaux distincts lisent le même fichier SQLite temporaire, avec arrêt du premier après la première page. Sur 24 événements filtrés, les pages contiennent 10, 10 et 4 lignes. Refus vérifiés après révocation, changement de journal, rotation de clé, disparition de la ligne attendue et dépassement de cinq minutes. Node 24, 290/290 tests applicatifs, 48/48 ciblés, TypeScript et Vite/PWA réussis. Chromium isolé a vérifié le journal sur huit combinaisons de thème et largeur, les sept destinations, UI-AC-01 et 35 ressources hors ligne. AC7-05 reste ouvert. L’hôte privé doit fournir une identité vérifiée, une source commune cohérente et la configuration dédiée. Définir la rétention, tester la rotation sur l’hébergement cible et valider la récupération sur copie isolée. Le contrôle de continuité porte sur la prochaine ligne visible, sans garantie d’exhaustivité de tout l’historique. Aucune purge effectuée hors tests.


## 19 décembre 2026 · Contrôle de restauration CMS · [86a21f2](https://github.com/caciquEmpires/e-topup/commit/86a21f2e61bb29a75937ddc0a735eebdf1c301da)

### Outils

Sur une copie de secours distincte ouverte avec recoveryCopy, appeler checkContentRecovery(scope, archive, secret) sur un périmètre sans édition. Les droits backup.restore, cms.edit et cms.publish et un second facteur récent sont obligatoires, sans délégation. L’opération écrit puis relit les éditions dans une transaction SQLite. Elle annule les écritures de contenu, vérifie le retour à vide, recontrôle la session et consigne cms.check. Le résumé privé indique génération, révision du brouillon, révision publiée et nombre de versions. Le journal visible conserve seulement date et action. La récupération effective reste un appel séparé à recoverContentCopy, avec nouvelle vérification et refus d’écrasement. La sauvegarde et la récupération contrôlent également les droits avant journalisation finale.

### Apparence

Le contrôle génère les représentations française et espagnole du brouillon et de chaque version privée en utilisant les modules et la médiathèque autorisés sur la destination. Le test à deux versions vérifie la récupération séparée et la relecture en espagnol. Une référence média retirée, une relecture incohérente, une session révoquée ou un échec de journal empêchent le succès. Les fichiers média eux-mêmes ne sont pas inclus dans l’archive. Aucun appel Firestore ajouté. Le test distinct du cache de métriques regroupe 20 demandes simultanées en une lecture sur double. Quotas réels non mesurés.

SQLite temporaire et sessions de test. 10/10 tests CMS sur Node 22 et 24, dont cinq nouveaux tests. Sur Node 24, 295/295 tests applicatifs et 53/53 ciblés. TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, le journal, les aperçus, les parcours historiques administratifs et le démarrage dégradé. 35 ressources contrôlées hors ligne. AC7-05 et AC7-07 restent ouverts. La commande est réservée au serveur privé. Aucun bouton de restauration ni route publique. L’hôte doit garantir un fichier de secours distinct, la conservation sécurisée des archives et des clés, leur rotation et la disponibilité réelle des médias. Rejouer sur copie isolée du commit dans AI Studio avec le compte personnel. Navigateur connecté indisponible à ce contrôle.


## 19 décembre 2026 · Extensions et Apparence · [b85274a](https://github.com/caciquEmpires/e-topup/commit/b85274a75e56ec124e3d7ef10c24ae714cf0257c)

### Extensions

Le formulaire du registre dépend désormais du module, de l’opérateur, de sa version de droits, de la délégation et du périmètre. La transaction vérifie encore les droits et le contexte avant d’écrire. Si le gestionnaire change, aucune modification ni entrée partielle dans le journal. La révision et les dépendances restent obligatoires.

### Apparence

Les commandes CMS refusent un contexte provenant du registre ou d’un autre opérateur. La session est recontrôlée après résolution des médias, avant restitution des éditions ou écriture. Une révocation entraîne un refus. Le contexte sert à comparer les versions et ne confère aucun droit.

### Utilisateurs

Une délégation renouvelée impose de relire le brouillon. Les formulaires ouverts avant cette mise à jour doivent aussi être rechargés. En cas de conflit, relire avant de soumettre de nouveau. Aucun accès Firestore ajouté par la comparaison. La mesure indépendante du cache en vol confirme une lecture pour 20 requêtes simultanées sur double. Aucun quota réel mesuré.

Deux tests échouaient sur ec99243 avant correction. Quatre tests ajoutés sur Express local et SQLite temporaire. 16/16 tests Extensions et CMS sous Node 22 et 24. Node 24, 299/299 tests applicatifs, 57/57 ciblés, TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, les dépendances du registre, les brouillons bilingues, les refus et la concurrence. 35 ressources vérifiées hors ligne. AC7-01 et AC7-07 restent ouverts. L’hôte privé doit fournir une session vérifiée à chaque requête, actualiser la version de la politique après changement de droits et garantir une persistance commune. Tester le changement de compte sur cet hôte et rejouer la recette sur copie isolée avec le compte personnel AI Studio. Navigateur connecté indisponible.


## 19 décembre 2026 · Finances · [b5c978c](https://github.com/caciquEmpires/e-topup/commit/b5c978c79ecc36e34cd1ff0ae31882b4580cf04f)

La source Firestore privée vérifie dans la même transaction le propriétaire, la devise, le sens, le montant et les soldes de l’écriture d’ouverture avec le moteur existant. Sans référence antérieure, seule une ouverture à zéro est admise. L’écriture justificative reste hors cumul. Les dates Firestore doivent être ordonnées sans dépasser la clôture asOf exprimée en millisecondes, avec contrôle des nanosecondes. Les dates absentes sont refusées.

Sur double, deux portefeuilles, deux écritures et deux justificatifs demandent six lectures distinctes contre quatre auparavant. Un portefeuille avec justificatif et 58 mouvements passe à 60 lectures. Avec 59 mouvements, refus avant toute lecture. Une tentative, sans cache financier ni troncature, hors constitution de l’inventaire. Le cache des métriques regroupe 20 requêtes simultanées en une lecture sur double. Aucun quota réel mesuré.

Deux tests en échec avant correction sur f6a7ce0. Trois tests ajoutés. En isolation, 9/9 Finances sous Node 22, 302/302 applicatifs et 60/60 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, 35 ressources contrôlées hors ligne.

AC7-03 reste ouvert. Une écriture antérieure cohérente ne démontre ni son immédiate antériorité ni l’exhaustivité du lot. Fournir un inventaire indépendant ordonné, confirmer la couverture des historiques et les horodatages serveur, vérifier les identités, l’audit partagé et les règles sous émulateur avant montage privé. Recette AI Studio sur copie isolée avec compte personnel en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Fournisseurs · [91d6fa0](https://github.com/caciquEmpires/e-topup/commit/91d6fa0c3e5187c8a1a886146f73f4c712873358)

La synchronisation réserve le périmètre pendant 60 secondes au maximum avant la collecte. Les demandes concurrentes perdantes reçoivent un conflit sans interroger le flux. Aucune transaction SQLite ne reste ouverte pendant les appels. Après expiration, le travailleur précédent ne peut ni valider son résultat ni supprimer la nouvelle réservation. Un changement de catalogue ou un refus de permission détecté avant une page interrompt la collecte sans créer de faux incident. Un échec du journal annule la mise à jour et permet une reprise immédiate.

Sur 20 connexions SQLite au même fichier temporaire et deux sources fictives, 40 appels avant correction sur 2c6ca81, deux après correction, une seule entrée de journal. Le cache des métriques regroupe 20 requêtes simultanées en une lecture sur double. Aucune lecture Firestore ajoutée au verrou. Le brouillon doit être disponible localement pour les contrôles par page. Aucun quota réel mesuré.

Cinq tests ajoutés. En isolation, 23/23 contrôles fournisseurs, incidents et stockage sous Node 22, 307/307 applicatifs et 65/65 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium réussis, dont 48 configurations UI-AC-01 et 35 ressources hors ligne.

AC7-04 reste ouvert. La réservation suppose une base SQLite commune et une horloge cohérente. Une requête déjà partie peut survivre à l’expiration. Configurer les délais, les limites contractuelles et les adaptateurs autorisés, puis tester la reprise en environnement fournisseur isolé. Vérifier la persistance sur l’hôte privé avant raccordement. Recette AI Studio sur compte personnel en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Utilisateurs · [946ecdd](https://github.com/caciquEmpires/e-topup/commit/946ecdddba541b266bc64b6ce1b57ddeac2a6e10)

Le troisième argument optionnel de merchantRouter accepte RoleOptions avec un identifiant de registre et une clé dédiée de 32 octets injectée par l’hôte privé, distincte de celle du journal. Partager cette configuration uniquement entre instances utilisant le même annuaire et le même registre de délégations. Par défaut chaque instance reste indépendante. Le passage entre instances préserve la durée initiale et le délai de confirmation de deux minutes. Un changement de registre, de clé ou de date d’authentification impose de recommencer la revue. Les anciennes confirmations doivent être renouvelées. Aucun droit ajouté.

Trois échecs reproduits avant correction sur 86b4f9e. Quatre tests ajoutés. Avec Express local, annuaire fictif et SQLite temporaire, deux confirmations concurrentes produisent une réussite et un conflit. La révocation sur une autre instance interrompt le prochain accès de la session déléguée déjà ouverte. Node 22, 28/28 contrôles. Node 24, 311/311 applicatifs et 69/69 ciblés. TypeScript, Vite/PWA et Chromium réussis, dont huit configurations du panneau Utilisateurs et 35 ressources hors ligne.

Aucun accès Firestore ajouté par la confirmation. Sur double, le cache des métriques regroupe 20 demandes simultanées en une lecture. Aucun quota réel mesuré.

AC7-06 reste ouvert. Sur hôte privé, vérifier l’annuaire, les sessions et la preuve MFA serveur, l’horodatage authTime stable et les horloges synchronisées, puis rejouer les révocations avec un stockage commun durable. La liaison à authTime ne distingue pas deux authentifications ayant le même horodatage. Recette AI Studio personnelle en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Paramètres · [59afcc2](https://github.com/caciquEmpires/e-topup/commit/59afcc24e543efc8f8ac498c4b632c6e37db9442)

Le panneau conserve la méthode de départ pendant la saisie. Une actualisation ne remplace plus cette référence. Le bouton d’activation est bloqué pendant la modification du compte. Après conflit, le brouillon périmé est écarté et la liste est redemandée. Ressaisir après vérification. Le service relit la méthode à chaque tentative et met à jour uniquement active ou accountValue et isConfigured, avec horodatage. Aucune recréation de méthode supprimée, réécriture des frais ou commande de passerelle.

Sur double, une lecture par tentative. Deux écritures par changement validé, méthode et version du cache public, dans une transaction unique. Zéro écriture pour une saisie identique. Le cache de métriques indépendant regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

Trois tests de transaction ajoutés, en échec sur 53e54bc puis réussis sur double Firestore. Cinq changements entre deux tentatives refusés sans écriture, dont suppression et passage en passerelle. Sous Node 22, 9/9 tests Paramètres. Sous Node 24, 314/314 applicatifs et 72/72 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis. Le scénario scripts/orders-lot1/settings-method-browser.mjs utilise les mêmes variables Playwright et Chromium que admin-browser.mjs. Il vérifie le formulaire réel avec service fictif et réseau bloqué, y compris le retour à la version distante après conflit.

AC7-02 reste ouvert. Rejouer sous émulateur avec deux sessions et les règles cibles, y compris refus administrateur et absence de storeSettings/public. La transaction exige désormais ce document initialisé par le parcours historique. Si la mise à jour de sa version échoue, la modification de méthode est annulée. Recette AI Studio personnelle en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Outils et restauration CMS · [92c143d](https://github.com/caciquEmpires/e-topup/commit/92c143d90cfee1c3b1e3f6707bdd64a6d7c11a72)

### Outils

Le serveur privé vérifie le nombre de lignes insérées et relit chaque trace par son identifiant dans la transaction. Un enregistrement ignoré, supprimé ou différent provoque une annulation. Le changement d’horodatage MFA pendant la sauvegarde, le contrôle ou la récupération interrompt l’opération.

### Apparence

La récupération effective sur copie vide exige le même rendu français et espagnol du brouillon et de toutes les versions que le contrôle préalable. Une boutique désactivée empêche la reprise. La copie est relue après journalisation avant validation. Aucun écrasement ni publication.

### Extensions et Utilisateurs

Les modifications de registre et les délégations utilisent le même contrôle. Les tests confirment que les deux révisions restent à zéro quand la trace est ignorée, supprimée ou modifiée.

### Finances

Le rapport et le CSV sont refusés en cas d’insertion silencieusement ignorée. Le test confirme la reprise après rétablissement du journal.

### Fournisseurs

Les synchronisations et interventions utilisent le journal commun. Les scénarios existants sur flux fictifs ont été rejoués. Aucun raccordement fournisseur ajouté.

### Paramètres

Les contrôles de transaction sur double restent verts. La validation des règles en émulateur reste ouverte.

Une relecture SQLite locale par trace et aucune lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

Trois échecs reproduits sur 5762bd4. Cinq tests ajoutés avec SQLite temporaire et identités fictives. Sous Node 22, 48/48 contrôles. Sous Node 24, 319/319 tests applicatifs et 77/77 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne.

AC7-05 et AC7-07 restent ouverts. Valider sur hôte privé la séparation physique des copies, les clés, la médiathèque, la preuve MFA serveur et la rétention du journal. La relecture vérifie la ligne au moment de son insertion. Elle ne détecte pas les altérations ultérieures du journal. Recette personnelle AI Studio en attente, navigateur connecté indisponible.


## 19 décembre 2026 · Extensions et Fournisseurs · [497746e](https://github.com/caciquEmpires/e-topup/commit/497746e05acf41f7bfd945762cc2b56f3ae03b6d)

### Extensions

Le registre est relu dans la transaction après journalisation. Une écriture ignorée ou un état différent annule la modification et son événement. Les dépendances existantes demeurent obligatoires. La révision du registre entier entre dans le contexte de collecte. Toute modification, même sur un autre module du même périmètre, impose de relire le suivi avant de relancer.

### Fournisseurs

Le service privé conditionne la collecte du catalogue multisource à l’extension catalog. La désactivation interdit la synchronisation directe et HTTP sans appel au flux. La réactivation invalide les anciennes commandes. Contrôle à la réservation, avant chaque page et à la validation finale. Les observations antérieures et attributions restent soumises aux droits et au délai de 60 secondes. Aucune déclaration manuelle de rétablissement.

Sur double, zéro appel au flux lorsque le catalogue est désactivé, une seule page si la révision change entre deux sources, aucun résultat enregistré en cas de changement durant la dernière page. Les vérifications du registre utilisent SQLite sans lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

Quatre tests en échec sur 12a613e avant correction. Cinq tests ajoutés sur Express local, SQLite temporaire et flux fictifs. Sous Node 22, 32/32 contrôles. Sous Node 24, 324/324 tests applicatifs et 82/82 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne.

AC7-01 et AC7-04 restent ouverts. Vérifier les sessions et la persistance commune sur hôte privé, les délais des adaptateurs et la reprise sur flux fournisseur autorisé en environnement isolé. Un appel déjà parti peut se terminer. La synchronisation historique HEXZ et la boutique publique restent inchangées. Recette AI Studio personnelle en attente, navigateur connecté indisponible.
