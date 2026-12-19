# E-TOPUP — Philosophie centrale et journal institutionnel

Création : 18 décembre 2026, à la demande du propriétaire. Division numérique de Bank Empire. Ce document public synthétise les orientations connues ; il ne constitue ni un statut juridique ni un export exhaustif des échanges.

## 1. Mission et principes directeurs

E-TOPUP (anciennement GAMEMPIRE) vise une distribution fiable et accessible de recharges gaming, cartes cadeaux et services numériques, initialement pour Haïti et la République dominicaine, avec expansion américaine envisagée.

- Autonomie opérationnelle : un CMS propriétaire et un Admin Center permettant de gérer la boutique sans modifier quotidiennement le code. Architecture partagée, route /admin, évolution progressive vers une application web installable.
- Expérience fluide : portefeuille prioritaire pour le client connecté ; paiement direct facultatif, frais du prestataire applicables et choix discret. Préserver les parcours historiques, reçus, OCR et boutique.
- Commerce indépendant des fournisseurs : séparer catalogue commercial, sources d'approvisionnement, marché, région produit et devise. Préserver les prix confirmés et contrôler les marges, taux et disponibilités avant toute vente. Ne jamais assimiler deux régions sans preuve.
- Intégrité financière : soldes distincts HTG, DOP et USD ; ne pas confondre dépôt, chiffre d'affaires et bénéfice. Vérifier les paiements côté serveur ; empêcher doubles opérations, remboursements non autorisés et relances aveugles après réponse ambiguë.
- Sécurité : moindre privilège, refus par défaut, périmètres explicites, droits révocables, journalisation et validation serveur. Ne jamais affaiblir les règles pour contourner une limite technique.
- Sobriété : préserver Firebase Starter et l'objectif de budget infrastructure de 5 à 15 USD/mois ; optimiser pagination, cache et lectures, sans présenter les mesures simulées comme une facture réelle.
- Identité : logo officiel, design approuvé, thèmes clair/sombre, interfaces FR/ES. Marketing Facebook français/créole, Instagram espagnol dominicain. Préserver la cohérence visuelle.
- Gouvernance : propriétaire arbitre les règles commerciales, dépenses, risques majeurs et publication ; ChatGPT accompagne la conception et la coordination, Work/Codex développe, AI Studio participe à la recette, GitHub conserve la référence. Develop accueille les travaux autorisés ; main et production exigent une autorisation distincte.

## 2. Règles de continuité

Ne pas remplacer une décision validée sans décision explicite du propriétaire. En cas de contradiction, consigner l'écart et consulter [DECISIONS.md](DECISIONS.md). Distinguer proposition, décision, réalisation, validation isolée et disponibilité en production. Un test sur fixture n'est pas une recette hébergée. Aucun secret, donnée client, identifiant privé ou preuve financière personnelle dans ce dépôt public.

## 3. Journal chronologique initial

| Date | Événement | Motif / résultat | Référence et niveau de preuve |
|---|---|---|---|
| 2026-12-09 | Formalisation du contexte et du CMS propriétaire | Autonomie et continuité de l'existant | [Contexte](PROJECT_CONTEXT.md), [Décisions](DECISIONS.md) |
| 2026-12-10 | Approbation visuelle du Design System | Identité commune et responsive | [Référence approuvée](https://github.com/caciquEmpires/e-topup/commit/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370) |
| 2026-12-11 | Development Mode 2.0 | Développement isolé et consolidation des 24 jalons | [Progression](DEVELOPMENT_PROGRESS.md) |
| 2026-12-16 | Recette A4 isolée | 24/24 jalons en isolation, sans équivalence production | [A4](knowledge-base/A4.md) |
| 2026-12-18 | Synchronisation du correctif Google Auth | Réduire les connexions concurrentes ; test utilisateur positif rapporté | [898d691](https://github.com/caciquEmpires/e-topup/commit/898d69123502b8ee8fc2b8f33bb4438cd854dc13) |
| 2026-12-18 | Raccordement des sept menus administratifs | Corriger l'écart entre jalons isolés et interfaces accessibles | [d1d5f9c](https://github.com/caciquEmpires/e-topup/commit/d1d5f9ccb28c34ff7afa95e9bb1c35f26da754e0) |
| 2026-12-18 | Rapports, registre et audit locaux | Préparer les fonctions avancées ; stockage partagé encore requis | [7a779906](https://github.com/caciquEmpires/e-topup/commit/7a779906a5ecedf6d005bc0773505b30e4ddffa7) |
| 2026-12-18 | Délégations et surveillance multisource | Contrôles isolés ; sessions et sources réelles à raccorder | [2121e7b](https://github.com/caciquEmpires/e-topup/commit/2121e7b933f1d2a41fd9567f8a7f70c493954730) |
| 2026-12-18 | CMS versionné et sauvegarde chiffrée | Préparer édition, aperçu et récupération ; interface et stockage réel attendus | [Suivi des sept modules](ADMIN_CENTER_7.md) |
| 2026-12-18 | Paramètres transactionnels | Prévenir les écrasements concurrents et préserver les marges ; 266 tests rapportés, émulateur multi-session et Studio attendus | [dfcebba](https://github.com/caciquEmpires/e-topup/commit/dfcebbae56e775b88bc5c89d52c082727978efb6) |
| 2026-12-18 | Création du journal institutionnel | Pérenniser la philosophie et les raisons des changements | Présent document ; documentation seule |

## 4. Format des futures entrées

Ajouter une entrée datée à chaque tranche significative, sans effacer l'historique. Indiquer : date, module, problème ou objectif, décision et motif, modifications, référence Git/PR, tests et environnement, limites, impact commercial/sécurité/coût, état de livraison et prochaine action. Pour une correction historique, ajouter un rectificatif daté. Regrouper les détails techniques dans les registres existants plutôt que les dupliquer.

## 5. Index documentaire

- [Contexte](PROJECT_CONTEXT.md) : périmètre et architecture.
- [Décisions](DECISIONS.md) : arbitrages validés et propositions.
- [Progression](DEVELOPMENT_PROGRESS.md) : jalons et preuves.
- [Statut](PROJECT_STATUS.md) : état courant.
- [Problèmes](DEVELOPMENT_ISSUES.md) : risques et blocages.
- [Admin Center](ADMIN_CENTER_7.md) : finalisation opérationnelle.
- [Base de connaissances](knowledge-base/README.md) : références métier et techniques.

État initial : développement actif, maintenance différée. Les rapports de tests sont ceux des équipes ; ce journal ne certifie pas leur exécution indépendante ni la révision hébergée.

## 18 décembre 2026 · Fiabilité des rapprochements · [cf3e34c](https://github.com/caciquEmpires/e-topup/commit/cf3e34cec957024f0ad9c8b95f13a3eb7cdfc5cf)

Un total net nul peut masquer des écarts opposés. Le rapport conserve désormais leur nombre et exige une couverture contrôlée. Le téléchargement privé exige une autorisation distincte et laisse une trace avant restitution. La lecture est plafonnée pour protéger Starter. Tests locaux sur données fictives, 272 réussites. Développement sur develop, sans effet sur les paiements ni la production. Prochaine action, relier les preuves d’ouverture et de périmètre puis valider sous émulateur. [Recette et limites](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Extensions · [7be7b08](https://github.com/caciquEmpires/e-topup/commit/7be7b082a8535ace9d3e21118a469944a51b05a5)

Le graphe seul ne permettait pas d’administrer les modules. La commande exige désormais une lecture du registre, une confirmation et la vérification des droits et de la révision afin de préserver le travail concurrent. Le CMS privé consomme cet état. Chromium et SQLite locaux, 274 tests réussis avec identités fictives. Aucune dépense ni modification de la boutique publique. Développement sur develop. Prochaine action, raccorder sessions et persistance partagée avant toute intégration. [Preuves](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Finances · [b8ca4b3](https://github.com/caciquEmpires/e-topup/commit/b8ca4b3289c831aedb27074c58f3c63f02343a51)
Pour prévenir un export différent du relevé examiné, le panneau compare la clôture et toutes les lignes du CSV autorisé. Aucune modification des règles financières. Chromium, 274 tests, TypeScript et PWA réussis en isolation. Livraison sur develop uniquement. Inventaire indépendant, autorité vérifiée, audit partagé et recette Firestore puis Studio restent requis. [Preuves](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Fournisseurs · [d97850f](https://github.com/caciquEmpires/e-topup/commit/d97850fb7772eafca01c1763df81623f07558814)
Pour rendre les incidents consultables sans solliciter les fournisseurs à chaque lecture, le panneau réutilise les observations privées pendant au plus 60 secondes. Synchronisation explicite, droits revérifiés et conflits refusés. 276 tests, TypeScript, PWA et Chromium réussis en isolation. Livraison develop uniquement. Adaptateurs, autorité partagée et recette Studio restent requis. [Preuves](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Outils · [d922ca0](https://github.com/caciquEmpires/e-topup/commit/d922ca0e999ba3c6e0a5d7a13d16fd987d0c6f1b)
Pour consulter les opérations sans exposer les identifiants, le panneau lit une projection limitée aux dates et actions. Pagination authentifiée et filtrage serveur. 278 tests, TypeScript, PWA et Chromium réussis en isolation. Livraison develop uniquement. Autorité partagée, durabilité et recette Studio restent requises. [Preuves](ADMIN_CENTER_7.md).

## 18 décembre 2026 · Utilisateurs · [dd2bf3e](https://github.com/caciquEmpires/e-topup/commit/dd2bf3ea6369354c0cd9be16ab8a9b110a1fdf23)
Pour prévenir les attributions sur une sélection périmée, vérification et confirmation sont liées aux versions du gestionnaire, du profil et du rôle. Réutilisation des droits existants, échéances proposées dans la limite d’une heure. 280 tests, TypeScript, PWA et Chromium réussis en isolation. Livraison develop uniquement. Annuaire, preuve du second facteur, persistance partagée et recette Studio restent requis. [Preuves](ADMIN_CENTER_7.md).

## 19 décembre 2026 · Apparence · [f3696b6](https://github.com/caciquEmpires/e-topup/commit/f3696b697544b2ebc3d2df5035736a6dac55bf64)
Pour permettre l’édition sans écraser un autre périmètre, le panneau réutilise le CMS et sa validation avec contrôle du contexte et des versions. Brouillons FR/ES, thèmes, menu et médias locaux. 280 tests, TypeScript, PWA et Chromium réussis en isolation. Livraison develop uniquement. Circuit éditorial, stockage partagé, médias et recette Studio à poursuivre. [Preuves](ADMIN_CENTER_7.md).

## 19 décembre 2026 · Programme Agent 1.0
Décision du propriétaire : réseau de distribution à commission, même prix public, capital et dépôt externe minimum 10 USD équivalent, compte transformé exclusivement en Agent, aucun espace indépendant, ventes par portefeuille, aucun plafond commercial supplémentaire, clientèle facultative, reçus personnalisables, commissions séparées et retraits manuels via partenaire OTOSOL, capital exceptionnel tous les 30 jours. [Cahier des charges](AGENT_PROGRAM.md), commit ad3741ef87588b8afbf12ebb0dd6504b35d4bbfb. Documentation uniquement sur develop, aucun test fonctionnel ni déploiement. Préserver les sept modules et les fondations partagées; arbitrages financiers ouverts avant activation. Aucun changement de production.

## 19 décembre 2026 · Agent Program · liberté tarifaire
Décision complémentaire du propriétaire : prix de revente libre, supérieur ou égal au prix public E-TOPUP, sans modification du prix d'achat ni du catalogue général. Marge de revente distincte de la commission. [Addendum au cahier des charges](AGENT_PROGRAM.md), commit c4f8d14a8bdbebfb4bf06a22cdd8645e37f6cda3. Documentation develop uniquement; contrôle du plancher, isolation et reçus à tester. Aucun changement de production.

## 19 décembre 2026 · Gouvernance graphique
Décision du propriétaire : Zah (ChatGPT) conçoit les plans UI/UX et maquettes; Work/Codex implémente et teste leur conformité. Le propriétaire approuve les références et les écarts significatifs. Préserver le Design System existant et poursuivre les travaux techniques indépendants en attente des maquettes. Documentation uniquement sur develop, aucune modification graphique ni publication.

## 19 décembre 2026 · Réviseur et incidents · [5022074](https://github.com/caciquEmpires/e-topup/commit/5022074887997e4cb719509734b5c74fb04bf24c)
Pour rendre le rôle réviseur utilisable sans exposer le catalogue, le service limite ses actions aux incidents observés. Réutilisation des transitions, du contrôle des droits et du journal. La synchronisation seule constate un rétablissement. 284 tests, TypeScript, PWA et régression Chromium réussis en isolation. Développement sur develop uniquement. Référence visuelle, sessions de confiance, stockage partagé et adaptateurs à poursuivre. [Preuves](ADMIN_CENTER_7.md).


## 19 décembre 2026 · Validation graphique UI-AC-01
Le propriétaire approuve les six critères de la maquette incidents fournisseurs, observation « Très responsive sur mobile ou tablette ». [Référence et contrat d'intégration](design/UI-AC-01.md), commit aa3caaecc1a500975f9dcd085cd32d61b0fe5c18. HTML original à joindre à Work puis archiver sous docs/design, empreinte consignée. Autorisation de raccordement visuel sur develop uniquement, sans publication. Recette technique et Studio encore requises. Aucun code applicatif modifié.


## 19 décembre 2026 · UI-PWA-01
Approbation propriétaire sans réserve de la maquette HTML d'installation universelle. Bouton navigation, invitation facultative, rappel local J+7, tous profils, FR/ES, clair/sombre et responsive. [Référence](design/UI-PWA-01.md), commit 1f50da293c22b5c6ce28a3c1bd23f47ca83c30b4. Raccordement autorisé sur develop uniquement, HTML original à archiver, recette technique et Studio à réaliser. Aucun changement applicatif ni publication.

## 19 décembre 2026 · UI-AC-01 · [d36491d](https://github.com/caciquEmpires/e-topup/commit/d36491d73e00ada553db3a431956475bab321a82)

Le propriétaire a approuvé le raccordement et relevé « Très responsive sur mobile ou tablette ». Prototype original archivé sans modification sous docs/design, logos extraits à l’identique. Le parcours utilise les autorisations privées, sans commandes de démonstration. La remise en attente par un tiers exige désormais une révocation vérifiable. Node 24 en isolation, 284/284 tests applicatifs, 42/42 contrôles ciblés, TypeScript et Vite/PWA réussis. Chromium a validé les parcours historiques et 48 configurations du panneau (320, 390, 768, 1024, 1440 et 1920 px, deux orientations, clair/sombre, FR/ES). Aucun débordement horizontal détecté. Deux sessions, tactile émulé, clavier, annulation, chargement, conflit, révocation, échec du journal, expiration en confirmation et retour à vide après synchronisation vérifiés avec Express et SQLite temporaires. Recette Google AI Studio à rejouer sur copie isolée avec le compte personnel uniquement. Vérifier l’admission des réviseurs sur l’hôte privé, l’annuaire, la persistance partagée et les adaptateurs. Aucune activation en production. Aucun programme Agent, paiement, déploiement ou changement des règles actives.


## 19 décembre 2026 · UI-PWA-01 v1.1 et standard de design
Après écran vide dans l'aperçu iPhone de v1.0, le propriétaire confirme l'affichage de v1.1 et demande des termes épurés, modernes et simples. Référence [UI-PWA-01](design/UI-PWA-01.md) actualisée, empreinte du fichier local vérifiée, original à archiver par Work. Standard transversal inscrit dans AGENTS.md. Affichage confirmé par le propriétaire, installation réelle et recette Studio non validées. Documentation develop uniquement; aucune modification applicative, publication, dépense ou lancement Agent.


## 19 décembre 2026 · UI-PWA-01 v1.1 · [dca355f](https://github.com/caciquEmpires/e-topup/commit/dca355f2a513e06ac8a2bf624a37352d40a899cb)

Décision du propriétaire appliquée sur develop après prise en compte de d39e5f5. [Original v1.1](design/E-TOPUP-UI-PWA-01-v1.1.html) archivé à l’identique, hors dist. Commande permanente dans la boutique, la navigation administrative et l’espace historique. Invitation facultative à l’accueil. Un composant partagé reçoit l’événement natif et attend le geste utilisateur. Sans événement, il propose un guide contextualisé sans garantir de raccourci. La détection positive masque invitation et commande. Fermeture, report et refus mémorisent une échéance locale de sept jours par navigateur, partagée entre comptes. Si le stockage est indisponible, le report ne survit pas au rechargement. Aucun profil, droit, identifiant ou appel Firebase ajouté.

Node 24, 284/284 tests applicatifs dont Google Auth sur doubles, 42/42 contrôles ciblés, TypeScript et Vite/PWA réussis. Chromium isolé, 48 configurations de l’invitation boutique (320, 390, 768, 1024, 1440, 1920 px en portrait et paysage, clair/sombre, FR/ES), sans débordement horizontal détecté. Parcours historiques et 48 configurations UI-AC-01 revérifiés. Service worker installé sur boucle locale, 35 ressources contrôlées hors ligne, guide accessible et requête API hors ligne refusée.

Acceptation, refus, mode autonome, appinstalled, profil iPad, délai J+7, stockage bloqué et changements de compte testés par simulation. Vérifier sur iPhone/iPad, Android et ordinateur compatibles l’installation, le lancement, la détection et la connexion Google réelle. Recette Studio sur compte personnel en attente. Aucun déploiement, programme Agent, paiement ou changement des règles actives.


## 19 décembre 2026 · Démarrage UI-PWA-01 v1.1 · [19898c6](https://github.com/caciquEmpires/e-topup/commit/19898c618f92f9c9c0fb9ede70ab02e90f159aee)

Le prototype archivé s’affiche sans JavaScript dans Chromium à 390 px. Empreinte SHA-256 vérifiée sur l’original et la copie de travail, identiques à l’objet Git d2c03b98d9d3aecc7bd998286b3f3110ed453f3f. La v1.1 remplace définitivement la v1.0. Le propriétaire a confirmé son affichage sur iPhone.

La racine HTML vide et le script synchrone registerSW pouvaient retarder tout affichage. Le message HTML bilingue reprend le symbole officiel et le style existant, sans données privées ni commandes fictives. Le mode script-defer du plugin exige de rétablir explicitement skipWaiting et clientsClaim. Le test de prise de contrôle a détecté cette régression puis validé la correction.

Sur le build local, 72 combinaisons de démarrage sous Chromium (six largeurs, deux orientations, deux thèmes, trois scénarios). Texte FR et ES visible sans débordement horizontal avec JavaScript désactivé, ressources secondaires bloquées ou scripts retardés. Après libération des scripts, React remplace le message et affiche la connexion. Le service worker prend le contrôle, 35 ressources vérifiées hors ligne, API de contrôle indisponible hors ligne. Tests applicatifs 284/284, contrôles ciblés 42/42, TypeScript et Vite/PWA réussis. Parcours historiques, installation et UI-AC-01 rejoués. Les états natifs d’installation, le délai J+7 et les comptes restent simulés. Installation physique, authentification Google réelle et recette Studio à vérifier sur appareils compatibles avec le compte personnel. Le message de démarrage nécessite la réception du HTML. Il ne permet pas de démarrer la boutique sans JavaScript. Aucun changement de droits, de données, de règles ni de production.


## 19 décembre 2026 · UI-AG-01 et UI-AG-02 v1.1
Approbation graphique propriétaire sans réserve (7/7). [Référence](design/UI-AG-01-02.md), commit be09a635061d5f166406fc366cee6fd2b1062873. Empreinte HTML vérifiée localement; original à archiver ultérieurement. Développement Agent explicitement différé; Work poursuit E-TOPUP 2.0. Aucun changement applicatif ni publication. Prochaine conception UI-AG-03.


## 19 décembre 2026 · UI-AG-03 v1.0
Approbation propriétaire sans réserve, 7/7. [Référence](design/UI-AG-03.md), commit 3696450a92898a27aeb3aa2e06bbd40c2bca6c82. Empreinte SHA-256 et taille du HTML vérifiées localement; original à archiver ultérieurement. Trois interfaces Agent approuvées sur douze. Conception uniquement, implémentation Work différée, aucun changement applicatif ni publication. Prochaine conception UI-AG-04.


## 19 décembre 2026 · Reprise après expiration · [6d8ea16](https://github.com/caciquEmpires/e-topup/commit/6d8ea167b5043bda5cebc36ba792cf2e38b0b12f)

Blocage reproduit sur 9389011. Un réviseur expiré ne pouvait plus agir et son gestionnaire ne pouvait plus révoquer la délégation. La procédure existante de retrait en deux temps accepte maintenant cette échéance passée pour le réviseur uniquement. La reprise du dossier reste une action distincte soumise aux droits et au journal. Deux tests HTTP reproduisaient le blocage avant correction. Après correction sur Node 24, 286/286 tests applicatifs, 44/44 contrôles ciblés dont 6 scénarios incidents, TypeScript et Vite/PWA réussis. Chromium isolé a parcouru Utilisateurs puis Fournisseurs, les 48 configurations UI-AC-01 et les sept destinations marchandes. Contrôle PWA hors ligne réussi sur 35 ressources. AC7-04 et AC7-06 restent ouverts. La recette utilise Express, SQLite temporaire, annuaire et sessions de test. Une attribution sans preuve exploitable ou un profil retiré de l’annuaire demeure bloqué. Vérifier les profils désactivés, la persistance partagée et les adaptateurs privés avant livraison. Recette AI Studio à rejouer sur copie isolée du commit avec le compte personnel. Navigateur connecté indisponible à ce contrôle. Aucun changement de main, de production, des règles actives ou du programme Agent.


## 19 décembre 2026 · UI-AG-04 v1.0
Approbation officielle propriétaire sans observation. [Référence](design/UI-AG-04.md), commit 60fa2c094a71de282d256698e194c081ec2a6947. Taille et SHA-256 du HTML vérifiés localement; original à archiver ultérieurement. Quatre interfaces Agent approuvées sur douze. Conception uniquement, implémentation Work différée, aucun changement applicatif ni publication. Prochaine conception UI-AG-05.


## 19 décembre 2026 · UI-AG-05 v1.0
Approbation officielle propriétaire avec observation « Design moderne épure pas forcément simple ». [Référence](design/UI-AG-05.md), commit f623eba9350cbeeb5994eaa59c096b22197bd07d. Cinq interfaces Agent approuvées sur douze. Direction graphique moderne, épurée et cohérente, sans simplification visuelle excessive; usage intuitif. Original HTML à archiver et empreinte à vérifier. Conception uniquement, implémentation Work différée, aucun changement applicatif ni publication. Prochaine conception UI-AG-06.


## 19 décembre 2026 · Direction artistique premium
Le propriétaire adopte le standard moderne, épuré, premium et cohérent permanent, sans simplification excessive. AGENTS.md actualisé. UI-AG-05 v1.1 proposée, non approuvée, [référence](design/UI-AG-05.md). Conception uniquement; aucune refonte applicative ni implémentation Agent, Work poursuit E-TOPUP 2.0.


## 19 décembre 2026 · Approbation UI-AG-05 v1.1 Premium
Le propriétaire approuve officiellement sans observation la v1.1, qui remplace la v1.0 comme référence graphique active. [Référence](design/UI-AG-05.md) et AGENTS.md actualisés. Cinq interfaces Agent approuvées sur douze; prochaine conception UI-AG-06. Original HTML à archiver, recette réelle différée. Aucun changement applicatif, aucune publication, aucune implémentation Work autorisée.


## 19 décembre 2026 · Approbation UI-AG-05 v1.1 Premium
Le propriétaire valide sans réserve la v1.1, remplaçant v1.0 et devenant la référence visuelle principale E-TOPUP. Référence docs/design/UI-AG-05.md et AGENTS.md actualisés. Cinq interfaces Agent approuvées sur douze. Original à archiver; recette navigateur différée. Aucun changement applicatif, aucune refonte ni implémentation Work autorisée.


## 19 décembre 2026 · Approbation UI-AG-06 v1.0 Premium
Le propriétaire approuve sans réserve la gestion des clients Agent. [Référence](design/UI-AG-06.md), commit 73654cc20be80fc554e299ad1664fc370c6f2859. Six interfaces conçues et approuvées sur douze, aucune implémentation Agent autorisée. Répertoire privé, aucune création automatique de compte client, devises séparées. Référence graphique UI-AG-05 v1.1 Premium inchangée. Original HTML à archiver et empreinte à vérifier; recette navigateur différée. Aucun changement applicatif ni publication. Prochaine conception UI-AG-07 e-Wallet Agent Premium.


## 19 décembre 2026 · Approbation UI-AG-07 v1.0 Premium
Le propriétaire approuve sans réserve e-Wallet Agent. [Référence](design/UI-AG-07.md), commit e77eda4b87a19fb0549807621fb28f6daeff8e1c. Sept interfaces conçues et approuvées sur douze, aucune implémentation Agent autorisée. Devises indépendantes, disponible/réservé/commissions distincts, dépôt soumis à vérification, réinvestissement même devise. Prototype fictif; original à archiver, empreinte à vérifier et recette navigateur différée. Aucun changement applicatif ni publication. Prochaine conception UI-AG-08 Commissions et réinvestissement Premium.


## 19 décembre 2026 · Approbation UI-AG-08 v1.0 Premium
Le propriétaire approuve sans réserve Commissions et réinvestissement Agent. [Référence](design/UI-AG-08.md), commit af768fa50b9cffa6c6b6e227a568eea83053c5fd. Huit interfaces conçues et approuvées sur douze, aucune implémentation Agent autorisée. Marge distincte des commissions, gains confirmés disponibles réinvestissables dans la même devise. Taux fictifs non officiels. Original HTML à archiver, empreinte à vérifier, recette navigateur différée. Aucun changement applicatif ni publication. Prochaine conception UI-AG-09 Retraits Agent Premium.


## 19 décembre 2026 · Approbation UI-AG-09 v1.0 Premium
Le propriétaire approuve sans réserve Retraits Agent. [Référence](design/UI-AG-09.md), commit b3cb5788e44d42f5e864d91fff56288cca30a80e. Neuf interfaces conçues et approuvées sur douze, aucune implémentation Agent autorisée. Profits via OTOSOL, réservation et preuve avant débit définitif, refus libérant les fonds, incertitude maintenant la réserve. Capital exceptionnel distinct de la clôture, une réussite par 30 jours glissants. Prototype fictif, frais partenaire simulés, original HTML à archiver, empreinte à vérifier, recette navigateur différée. Aucun changement applicatif ni publication. Prochaine conception UI-AG-10 Personnalisation des reçus électroniques Premium.


## 19 décembre 2026 · Approbation UI-AG-10 v1.0 Premium
Le propriétaire approuve sans réserve Agent Receipt Studio. [Référence](design/UI-AG-10.md), commit 35b0a65abb025f38d7b83d7e67a7ee5d0f8fe0ae. Dix interfaces conçues et approuvées sur douze, aucune implémentation Agent autorisée. Identité commerciale personnalisable, identité institutionnelle et données transactionnelles protégées, prix déclaré distinct du paiement vérifié. Reçus fictifs non valables, aucun QR réel. Original HTML à archiver, empreinte à vérifier, recette navigateur différée. Aucun changement applicatif ni publication. Prochaine conception UI-AG-11 Paramètres du compte Agent Premium.


## 19 décembre 2026 · Outils · Journal multi-instance · [e7d480c](https://github.com/caciquEmpires/e-topup/commit/e7d480cf8d9e3686dee802eec8268de5ebdcd713)

La clé locale du journal ne permettait pas la reprise sur une autre instance. Ajout d’une configuration facultative côté hôte privé. Les droits sont revérifiés par page et la lecture s’interrompt si la ligne attendue manque. Aucun secret enregistré. Trois scénarios reproduits avant correction. Six tests du journal réussis sur Node 22.22 et 24.24. Deux serveurs Express locaux distincts lisent le même fichier SQLite temporaire, avec arrêt du premier après la première page. Sur 24 événements filtrés, les pages contiennent 10, 10 et 4 lignes. Refus vérifiés après révocation, changement de journal, rotation de clé, disparition de la ligne attendue et dépassement de cinq minutes. Node 24, 290/290 tests applicatifs, 48/48 ciblés, TypeScript et Vite/PWA réussis. Chromium isolé a vérifié le journal sur huit combinaisons de thème et largeur, les sept destinations, UI-AC-01 et 35 ressources hors ligne. AC7-05 reste ouvert. L’hôte privé doit fournir une identité vérifiée, une source commune cohérente et la configuration dédiée. Définir la rétention, tester la rotation sur l’hébergement cible et valider la récupération sur copie isolée. Le contrôle de continuité porte sur la prochaine ligne visible, sans garantie d’exhaustivité de tout l’historique. Aucune purge effectuée hors tests. Recette Studio à effectuer sur copie isolée avec le compte personnel. Le navigateur connecté reste indisponible. Aucun montage public, changement de production ou développement Agent.


## 19 décembre 2026 · Approbation UI-AG-11 v1.0 Premium avec observation
Le propriétaire approuve les paramètres Agent avec correction obligatoire : devise initiale Haïti HTG, République dominicaine DOP, autres pays USD; choix libre sans autorisation administrative, soldes indépendants. Référence 22f1db864c6bed84aab0b48812c73c4fcd620643; addendum programme 8a9a89c5c242f79ff1deff2b441bc7525568eb1c. Onze interfaces conçues et approuvées sur douze. Prototype original non modifié, archivage et recette différés. Aucun changement applicatif ni instruction Work. Prochaine conception UI-AG-12 Administration du réseau Agent Premium.


## 19 décembre 2026 · Approbation UI-AG-12 v1.0 Premium et clôture de la conception initiale Agent
Le propriétaire approuve Agent Management Center avec observation : tout le site doit conserver le standard Premium. Référence cc845d874bbb788d9d7b34fd335870ffe875461f; confirmation AGENTS.md ec6239aeb39cc6f09747fb24df8ba3bec5616f3e. Douze interfaces conçues et approuvées sur douze (observations UI-AG-11 et UI-AG-12 à respecter), zéro implémentation Agent autorisée. Original HTML à archiver, empreinte et recette navigateur différées. Revue globale de cohérence et harmonisation Premium proposées avant transmission à Work. Aucun changement applicatif, publication ou opération réelle.


## 19 décembre 2026 · Contrôle de restauration CMS · [86a21f2](https://github.com/caciquEmpires/e-topup/commit/86a21f2e61bb29a75937ddc0a735eebdf1c301da)

Pour vérifier une sauvegarde CMS sans laisser une édition restaurée, Outils réutilise la procédure de récupération sur copie isolée. Apparence vérifie les rendus FR/ES de chaque version. Seul le contrôle réussi persiste au journal après annulation des écritures de contenu. SQLite temporaire et sessions de test. 10/10 tests CMS sur Node 22 et 24, dont cinq nouveaux tests. Sur Node 24, 295/295 tests applicatifs et 53/53 ciblés. TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, le journal, les aperçus, les parcours historiques administratifs et le démarrage dégradé. 35 ressources contrôlées hors ligne. AC7-05 et AC7-07 restent ouverts. La commande est réservée au serveur privé. Aucun bouton de restauration ni route publique. L’hôte doit garantir un fichier de secours distinct, la conservation sécurisée des archives et des clés, leur rotation et la disponibilité réelle des médias. Rejouer sur copie isolée du commit dans AI Studio avec le compte personnel. Navigateur connecté indisponible à ce contrôle. Aucun changement de main, de production, des règles actives ou du programme Agent.


## 19 décembre 2026 · Extensions et Apparence · [b85274a](https://github.com/caciquEmpires/e-topup/commit/b85274a75e56ec124e3d7ef10c24ae714cf0257c)

Séparation des contextes des formulaires Extensions et Apparence. Relecture nécessaire après changement d’opérateur, de version des droits ou de délégation. Le serveur vérifie les permissions avant restitution du contenu et avant les modifications. Deux tests échouaient sur ec99243 avant correction. Quatre tests ajoutés sur Express local et SQLite temporaire. 16/16 tests Extensions et CMS sous Node 22 et 24. Node 24, 299/299 tests applicatifs, 57/57 ciblés, TypeScript et Vite/PWA réussis. Chromium a rejoué les sept destinations, les dépendances du registre, les brouillons bilingues, les refus et la concurrence. 35 ressources vérifiées hors ligne. AC7-01 et AC7-07 restent ouverts. L’hôte privé doit fournir une session vérifiée à chaque requête, actualiser la version de la politique après changement de droits et garantir une persistance commune. Tester le changement de compte sur cet hôte et rejouer la recette sur copie isolée avec le compte personnel AI Studio. Navigateur connecté indisponible. Aucun changement de main, des règles actives, des paiements, du programme Agent ou de la production.


## 19 décembre 2026 · Finances · [b5c978c](https://github.com/caciquEmpires/e-topup/commit/b5c978c79ecc36e34cd1ff0ae31882b4580cf04f)

Base develop f6a7ce0, main 898d691 inchangée. La source Firestore privée vérifie dans la même transaction le propriétaire, la devise, le sens, le montant et les soldes de l’écriture d’ouverture avec le moteur existant. Sans référence antérieure, seule une ouverture à zéro est admise. L’écriture justificative reste hors cumul. Les dates Firestore doivent être ordonnées sans dépasser la clôture asOf exprimée en millisecondes, avec contrôle des nanosecondes. Les dates absentes sont refusées.

Sur double, deux portefeuilles, deux écritures et deux justificatifs demandent six lectures distinctes contre quatre auparavant. Un portefeuille avec justificatif et 58 mouvements passe à 60 lectures. Avec 59 mouvements, refus avant toute lecture. Une tentative, sans cache financier ni troncature, hors constitution de l’inventaire. Le cache des métriques regroupe 20 requêtes simultanées en une lecture sur double. Aucun quota réel mesuré.

Deux tests en échec avant correction sur f6a7ce0. Trois tests ajoutés. En isolation, 9/9 Finances sous Node 22, 302/302 applicatifs et 60/60 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, 35 ressources contrôlées hors ligne. AC7-03 reste ouvert. Une écriture antérieure cohérente ne démontre ni son immédiate antériorité ni l’exhaustivité du lot. Fournir un inventaire indépendant ordonné, confirmer la couverture des historiques et les horodatages serveur, vérifier les identités, l’audit partagé et les règles sous émulateur avant montage privé. Recette AI Studio sur copie isolée avec compte personnel en attente, navigateur connecté indisponible. Aucun accès client, paiement, changement de règle active ou déploiement.


## 19 décembre 2026 · Fournisseurs · [91d6fa0](https://github.com/caciquEmpires/e-topup/commit/91d6fa0c3e5187c8a1a886146f73f4c712873358)

Base develop 2c6ca81, main 898d691 inchangée. La synchronisation réserve le périmètre pendant 60 secondes au maximum avant la collecte. Les demandes concurrentes perdantes reçoivent un conflit sans interroger le flux. Aucune transaction SQLite ne reste ouverte pendant les appels. Après expiration, le travailleur précédent ne peut ni valider son résultat ni supprimer la nouvelle réservation. Un changement de catalogue ou un refus de permission détecté avant une page interrompt la collecte sans créer de faux incident. Un échec du journal annule la mise à jour et permet une reprise immédiate.

Sur 20 connexions SQLite au même fichier temporaire et deux sources fictives, 40 appels avant correction sur 2c6ca81, deux après correction, une seule entrée de journal. Le cache des métriques regroupe 20 requêtes simultanées en une lecture sur double. Aucune lecture Firestore ajoutée au verrou. Le brouillon doit être disponible localement pour les contrôles par page. Aucun quota réel mesuré.

Cinq tests ajoutés. En isolation, 23/23 contrôles fournisseurs, incidents et stockage sous Node 22, 307/307 applicatifs et 65/65 ciblés sous Node 24. TypeScript, Vite/PWA et Chromium réussis, dont 48 configurations UI-AC-01 et 35 ressources hors ligne. AC7-04 reste ouvert. La réservation suppose une base SQLite commune et une horloge cohérente. Une requête déjà partie peut survivre à l’expiration. Configurer les délais, les limites contractuelles et les adaptateurs autorisés, puis tester la reprise en environnement fournisseur isolé. Vérifier la persistance sur l’hôte privé avant raccordement. Recette AI Studio sur compte personnel en attente, navigateur connecté indisponible. Aucun appel fournisseur réel, accès client, paiement, changement de règle active ou déploiement.


## 19 décembre 2026 · Utilisateurs · [946ecdd](https://github.com/caciquEmpires/e-topup/commit/946ecdddba541b266bc64b6ce1b57ddeac2a6e10)

Base develop 86b4f9e, main 898d691 inchangée. La bascule entre instances interrompait la validation et une confirmation restait utilisable après changement de date d’authentification. Le troisième argument optionnel de merchantRouter accepte RoleOptions avec un identifiant de registre et une clé dédiée de 32 octets injectée par l’hôte privé, distincte de celle du journal. Partager cette configuration uniquement entre instances utilisant le même annuaire et le même registre de délégations. Par défaut chaque instance reste indépendante. Le passage entre instances préserve la durée initiale et le délai de confirmation de deux minutes. Un changement de registre, de clé ou de date d’authentification impose de recommencer la revue. Les anciennes confirmations doivent être renouvelées. Aucun droit ajouté.

Trois échecs reproduits avant correction sur 86b4f9e. Quatre tests ajoutés. Avec Express local, annuaire fictif et SQLite temporaire, deux confirmations concurrentes produisent une réussite et un conflit. La révocation sur une autre instance interrompt le prochain accès de la session déléguée déjà ouverte. Node 22, 28/28 contrôles. Node 24, 311/311 applicatifs et 69/69 ciblés. TypeScript, Vite/PWA et Chromium réussis, dont huit configurations du panneau Utilisateurs et 35 ressources hors ligne. Aucun accès Firestore ajouté par la confirmation. Sur double, le cache des métriques regroupe 20 demandes simultanées en une lecture. Aucun quota réel mesuré.

AC7-06 reste ouvert. Sur hôte privé, vérifier l’annuaire, les sessions et la preuve MFA serveur, l’horodatage authTime stable et les horloges synchronisées, puis rejouer les révocations avec un stockage commun durable. La liaison à authTime ne distingue pas deux authentifications ayant le même horodatage. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Aucun secret réel manipulé, compte modifié, paiement ou déploiement.


## 19 décembre 2026 · Consolidation Agent Premium / Foundation 01
Plan et audit approuvés par propriétaire, commit f3dd75b59adc6d5c05ee60962bfae31a50dd633d. Référence Foundation HTML proposée à validation, documentation ab3b5c50cb49690cc872ac7d18ed496e009ef603. Contrôles locaux syntaxe, logos, interactions Chromium et largeurs; original à archiver, recette exhaustive différée. Aucun changement applicatif ni lancement Work, production ou dépense.


## 19 décembre 2026 · Paramètres · [59afcc2](https://github.com/caciquEmpires/e-topup/commit/59afcc24e543efc8f8ac498c4b632c6e37db9442)

Base develop 53e54bc, main 898d691 inchangée. La sauvegarde complète pouvait remplacer les réglages d’un autre opérateur. Le panneau conserve la méthode de départ pendant la saisie. Une actualisation ne remplace plus cette référence. Le bouton d’activation est bloqué pendant la modification du compte. Après conflit, le brouillon périmé est écarté et la liste est redemandée. Ressaisir après vérification. Le service relit la méthode à chaque tentative et met à jour uniquement active ou accountValue et isConfigured, avec horodatage. Aucune recréation de méthode supprimée, réécriture des frais ou commande de passerelle.

Trois tests de transaction ajoutés, en échec sur 53e54bc puis réussis sur double Firestore. Cinq changements entre deux tentatives refusés sans écriture, dont suppression et passage en passerelle. Sous Node 22, 9/9 tests Paramètres. Sous Node 24, 314/314 applicatifs et 72/72 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis. Le scénario scripts/orders-lot1/settings-method-browser.mjs utilise les mêmes variables Playwright et Chromium que admin-browser.mjs. Il vérifie le formulaire réel avec service fictif et réseau bloqué, y compris le retour à la version distante après conflit. Sur double, une lecture par tentative. Deux écritures par changement validé, méthode et version du cache public, dans une transaction unique. Zéro écriture pour une saisie identique. Le cache de métriques indépendant regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

AC7-02 reste ouvert. Rejouer sous émulateur avec deux sessions et les règles cibles, y compris refus administrateur et absence de storeSettings/public. La transaction exige désormais ce document initialisé par le parcours historique. Si la mise à jour de sa version échoue, la modification de méthode est annulée. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Aucun compte, paiement, accès Firestore réel, changement de règle ou déploiement.


## 19 décembre 2026 · Outils et restauration CMS · [92c143d](https://github.com/caciquEmpires/e-topup/commit/92c143d90cfee1c3b1e3f6707bdd64a6d7c11a72)

Base develop 5762bd4, main 898d691 inchangée. Le contrôle préalable vérifiait les rendus que la récupération effective pouvait omettre. Une insertion silencieusement ignorée pouvait laisser aboutir une opération sans trace. Les chemins privés relisent désormais la trace et la récupération vérifie les deux langues ainsi que la copie après journalisation.

Trois échecs reproduits sur 5762bd4. Cinq tests ajoutés avec SQLite temporaire et identités fictives. Sous Node 22, 48/48 contrôles. Sous Node 24, 319/319 tests applicatifs et 77/77 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne. Une relecture SQLite locale par trace et aucune lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

AC7-05 et AC7-07 restent ouverts. Valider sur hôte privé la séparation physique des copies, les clés, la médiathèque, la preuve MFA serveur et la rétention du journal. La relecture vérifie la ligne au moment de son insertion. Elle ne détecte pas les altérations ultérieures du journal. Recette personnelle AI Studio en attente, navigateur connecté indisponible. Aucun compte réel, accès Firebase réel, paiement, changement de règles ou déploiement.


## 19 décembre 2026 · Extensions et Fournisseurs · [497746e](https://github.com/caciquEmpires/e-topup/commit/497746e05acf41f7bfd945762cc2b56f3ae03b6d)

Base develop 12a613e, main 898d691 inchangée. Le service privé pouvait collecter malgré la désactivation du catalogue. La vérification de révision interrompt désormais la collecte et empêche la validation de résultats périmés. Contrôle de la persistance du registre après audit.

Quatre tests en échec sur 12a613e avant correction. Cinq tests ajoutés sur Express local, SQLite temporaire et flux fictifs. Sous Node 22, 32/32 contrôles. Sous Node 24, 324/324 tests applicatifs et 82/82 ciblés. TypeScript, Vite/PWA et Chromium Admin et PWA réussis, dont les sept destinations et 35 ressources hors ligne. Sur double, zéro appel au flux lorsque le catalogue est désactivé, une seule page si la révision change entre deux sources, aucun résultat enregistré en cas de changement durant la dernière page. Les vérifications du registre utilisent SQLite sans lecture Firestore supplémentaire. Le cache des métriques regroupe 20 demandes simultanées en une lecture sur double. Aucun quota réel mesuré.

AC7-01 et AC7-04 restent ouverts. Vérifier les sessions et la persistance commune sur hôte privé, les délais des adaptateurs et la reprise sur flux fournisseur autorisé en environnement isolé. Un appel déjà parti peut se terminer. La synchronisation historique HEXZ et la boutique publique restent inchangées. Recette AI Studio personnelle en attente, navigateur connecté indisponible. Aucun compte réel, accès fournisseur réel, paiement, changement de règles ou déploiement.
