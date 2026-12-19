# Instructions E-TOPUP
Lire docs/PROJECT_CONTEXT.md, docs/DECISIONS.md, docs/PROJECT_STATUS.md et docs/DEVELOPMENT_PROGRESS.md, puis les documents métier pertinents. Répondre en français et préserver les fonctions historiques.

Development Mode 2.0 autorise la consolidation et les publications intermédiaires dans develop. La confirmation AI Studio transmise par le propriétaire autorise la synchronisation tant qu’aucun élément contradictoire n’apparaît. Avant chaque synchronisation, vérifier origin, récupérer les références, comparer origin/main et origin/develop, analyser les commits sortants pour les secrets et les déclencheurs, pousser exclusivement develop et comparer les SHA. Main, la production, les migrations et les transactions réelles exigent une autorisation distincte. Les validations sensibles utilisent les fixtures, émulateurs et doubles.

Préserver Firebase Starter et le démarrage Node 22 ESM `node server.ts`. Employer des imports relatifs serveur explicites en `.ts`, compatibles avec le retrait natif des types. Pour les nouveaux parcours Starter, utiliser le jeton Firebase de l’utilisateur avec Firestore REST ou le SDK client et conserver le contrôle des règles. Les opérations nécessitant une autorité Firebase Admin restent confinées à l’émulateur ou désactivées si aucun remplacement sûr n’existe. Préserver les implémentations historiques, les ressources AI Studio, le contrat des variables Stripe, HEXZ, Gemini et APP_URL ainsi que les verrous. AI Studio participe à la validation finale, distincte de l’intégration dans develop.

Développer et intégrer par tranches utilisables, vérifier compilation, tests ciblés et sécurité, puis consigner l’état dans le tableau de progression et le registre unique des problèmes. Mettre à jour décisions et statut lors d’un changement significatif. Réserver les arbitrages aux règles commerciales importantes, dépenses, changements irréversibles, écarts majeurs d’identité et risques critiques impossibles à isoler. Préserver les verrous, les protections financières et les restrictions de production.

## Conformité graphique

- Avant toute modification graphique, consulter les [maquettes PNG](https://github.com/caciquEmpires/e-topup/tree/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups), les [prototypes HTML/CSS](https://github.com/caciquEmpires/e-topup/tree/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/references) et les [critères de conformité](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/DESIGN_ACCEPTANCE.md) du Design System. Utiliser les références locales dans `docs/design/` lorsqu’elles sont présentes dans la branche.
- Prendre pour référence les maquettes approuvées par le propriétaire. Avant de terminer, comparer le rendu aux maquettes correspondantes pour chaque thème et taille concernés. Documenter les écarts et leur justification dans la PR.
- Obtenir l’approbation du propriétaire avant tout écart important de disposition, de navigation ou d’identité, ainsi qu’avant l’intégration définitive des maquettes dans l’Admin Center.

Lire docs/knowledge-base/README.md et docs/DEVELOPMENT_ISSUES.md avant chaque tranche. Distinguer source AI Studio, preuve Work, hypothèse, recommandation et décision validée. Ne jamais publier le transfert brut ni un identifiant privé. Maintenir les 24 critères. Aucun webhook financier actif, jeton administrateur persistant, élargissement de règles, dépense ou donnée réelle. Tester les refus API et Firestore en environnement isolé. Préparer les index sans les déployer.

## Mémoire institutionnelle

Lire `docs/INSTITUTIONAL_JOURNAL.md` avant toute tranche significative. À chaque tranche significative, ajouter une entrée datée avec motif, décision, modifications, référence Git/PR, preuves, limites et état de livraison. Préserver les entrées antérieures et les décisions validées ; documenter les rectifications sans réécrire l'historique. Ne pas dupliquer les registres techniques ni publier de données privées. Cette obligation documentaire ne change aucune autorisation de production.

## Gouvernance UI/UX — 19 décembre 2026
Le propriétaire confie la conception UI/UX, les parcours, plans de maquettes et références graphiques à Zah (ChatGPT, coordination du projet). Work/Codex assure l'implémentation technique et la conformité aux maquettes approuvées par le propriétaire. Work peut signaler des contraintes et proposer des corrections, mais ne décide pas seul d'une nouvelle disposition, navigation ou identité visuelle. En l'absence de maquette approuvée pour un changement visuel significatif, poursuivre les travaux techniques indépendants et demander la référence; ne pas bloquer les corrections mineures conformes au Design System. Aucun changement des autorisations de production.

## Standard HTML-first — 19 décembre 2026
Maquettes UI/UX en HTML/CSS/JS interactif, sans génération d'images, logos originaux, clair/sombre, FR/ES, responsive mobile/tablette/ordinateur. Les références approuvées sont archivées sous docs/design, hors ressources publiques. UI-AC-01 approuvée : lire docs/design/UI-AC-01.md. Le programme Agent reste en conception, sans implémentation Work pour le moment.

UI-PWA-01 approuvée : lire docs/design/UI-PWA-01.md avant raccordement de l'installation universelle. Réutiliser la PWA existante, aucun accès Firebase supplémentaire, aucune implémentation anticipée Agent.

## Standard de design et rédaction — 19 décembre 2026
Toutes les interfaces E-TOPUP : design épuré, moderne, simple et intuitif, priorité mobile/tablette, hiérarchie claire, textes courts et naturels FR/ES, icônes cohérentes, animations discrètes et utiles. Préserver accessibilité, informations financières et de sécurité indispensables. Maquettes HTML-first avec affichage initial HTML natif même sans JavaScript; interactions enrichies progressivement, logos originaux. UI-PWA-01 v1.1 remplace v1.0; lire docs/design/UI-PWA-01.md. Aucun changement des autorisations de production.


### Direction artistique permanente — 19 décembre 2026
Décision propriétaire : moderne, épuré, premium et cohérent, pas forcément simple visuellement. Usage intuitif, composants soignés, hiérarchie claire, relief subtil, icônes cohérentes, animations utiles et accessibles. Conserver logos originaux, noir/or, FR/ES, clair/sombre, mobile-first, HTML-first et affichage initial sans JS pour les prototypes. Ne pas simplifier au détriment des informations financières ou de la sécurité. Cette règle affine le standard précédent, ne déclenche aucune refonte ni implémentation Agent. UI-AG-05 v1.1 reste à approuver.


### Référence Premium approuvée — 19 décembre 2026
UI-AG-05 v1.1 Premium est approuvée sans réserve et remplace v1.0 comme référence graphique active. Voir docs/design/UI-AG-05.md. Elle guide les prochaines conceptions E-TOPUP; aucune refonte automatique, aucune implémentation Agent avant autorisation explicite. La mention antérieure d'approbation en attente est supersédée.


### Référence visuelle principale Premium — 19 décembre 2026
UI-AG-05 v1.1 Premium, approuvée sans réserve par le propriétaire, remplace v1.0 et devient la référence visuelle principale des futures conceptions E-TOPUP (boutique, client, Agent, e-Wallet, e-Pay, Admin Center). Voir docs/design/UI-AG-05.md. Appliquer la cohérence visuelle sans modifier les règles métier, droits ou sécurité. Cette approbation ne déclenche aucune refonte ni implémentation Work; programme Agent différé.


## Standard Premium universel — confirmation du propriétaire, 19 décembre 2026
Toute interface E-TOPUP doit conserver une direction artistique moderne, épurée, intuitive et Premium, avec UI-AG-05 v1.1 comme référence graphique : boutique, client, Agent, e-Wallet, e-Pay, Admin Center, PWA, authentification, reçus et futures interfaces. Premium désigne le niveau de qualité, pas une offre payante ni une obligation d'afficher le mot sur chaque écran. Logos officiels, FR/ES, clair/sombre, responsive et accessibilité maintenus; aucune perte d'information financière ou de sécurité. Harmonisation des références antérieures à examiner avec le propriétaire. Cette confirmation n'autorise aucune refonte, implémentation Agent, publication ni interruption du développement E-TOPUP 2.0.
