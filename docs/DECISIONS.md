# Registre des décisions
- Validé : CMS propriétaire niveau 3 ; architecture A /admin et infrastructure partagée.
- Validé : portefeuille prioritaire, paiement direct facultatif et frais applicables.
- Validé : langues marketing Facebook FR/créole et Instagram espagnol dominicain ; logo officiel.
- Validé le 2026-12-09 : base documentaire sur branche dédiée, sans modification main ni code fonctionnel.
- Proposition : navigation C, validation parallèle npm/Bun, réparation locale du verrou npm, préproduction isolée, protection main et CI.
- Inconnues : déploiement effectif, gestionnaire production, modalités détaillées des anciens choix numérotés, statut juridique. Ne pas transformer une proposition en décision sans accord.
- Validé par le propriétaire. Création du Design System E-TOPUP v1.0 avec palette officielle, logo existant, navigation du CMS et références du tableau de bord et d’e-Wallet. L’application définitive attend la validation visuelle du propriétaire.

- Validé le 2026-12-10. Le propriétaire approuve visuellement les cinq maquettes du Design System v1.0 au commit `22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370` et autorise leur intégration progressive sur la [PR #4](https://github.com/caciquEmpires/e-topup/pull/4). La fusion et le déploiement restent soumis à une autorisation distincte.
## Development Mode 2.0 · 11 décembre 2026

- Le propriétaire autorise la consolidation dans develop, les tests isolés et l’intégration concrète de Commandes. Il conserve les restrictions sur main, la production et les flux réels.
- Rattachement commercial approuvé par registre Firestore privé et versionné, preuves privées, projection minimale dérivée, révocation cohérente et vérification serveur de l’identité, des droits et de l’affectation. Une portée inconnue est refusée, même pour un grant global. Attribuer la portée des futures commandes via le contexte de vente côté serveur. Couverture initiale limitée aux preuves vérifiées et régularisation réelle soumise à une autorisation séparée.
- Historique sans date selon l’option hybride C. Index ordinaire et parcours exceptionnel plafonné à 100 documents par bloc et 1 000 par exécution. Date inconnue explicite. Cible de 25 résultats et 54 documents nominaux par page sur deux sources. Quotas journaliers et permissions exceptionnelles configurables avant activation.
- Conserver les décisions métier et l’identité validées. Les comportements sensibles insuffisamment démontrés restent sur fixtures ou désactivés.

## Synchronisation et compatibilité AI Studio

- La confirmation d’absence de déclenchement automatique de develop, transmise par le propriétaire, permet de publier develop après vérification du remote, des références et du contenu. Main conserve ses restrictions.
- Les nouveaux parcours ciblent Firebase Starter et Node 22 ESM. Préserver les ressources AI Studio ainsi que les règles, le stockage et les mécanismes Stripe et HEXZ historiques. Confiner les nouvelles opérations privilégiées aux émulateurs tant qu’aucun chemin Starter sûr n’est démontré.

## Transfert AI Studio v1.0

Directive propriétaire du 11 décembre 2026. Le transfert complète Development Mode 2.0. Conserver le traitement manuel, le portefeuille prioritaire, RBAC+ et les 24 jalons. Aucune transaction réelle, dépense supplémentaire, modification de main ou intervention en production.

## 16 décembre 2026 · Décision du propriétaire

Autorisation de consolider et versionner firestore.a4.rules séparément sur develop en isolation. Préserver firestore.rules, main, les données réelles et la production. Conserver le suivi horaire ciblé sur A4.

## 19 décembre 2026 · UI-AC-01 · [d36491d](https://github.com/caciquEmpires/e-topup/commit/d36491d73e00ada553db3a431956475bab321a82)

Conserver [la référence approuvée](design/UI-AC-01.md) hors ressources publiques. Interdire la reprise d’un dossier actif par un tiers sans preuve de révocation. Ne jamais déduire un rétablissement d’une action humaine.


## 19 décembre 2026 · UI-PWA-01 v1.1 · [dca355f](https://github.com/caciquEmpires/e-topup/commit/dca355f2a513e06ac8a2bf624a37352d40a899cb)

Conserver une seule application avec id, démarrage et portée à la racine. Langue du manifeste français, guides français et espagnol. Aucun raccourci garanti, aucun stockage d’identité pour le rappel.
