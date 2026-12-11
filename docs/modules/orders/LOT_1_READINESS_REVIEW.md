# Lot 1 — Revue de préparation

**GO pour la préparation complémentaire. NO-GO pour l’intégration du service et de l’interface.** Le propriétaire a approuvé le travail technique complémentaire et maintenu le NO-GO d’intégration.

## État des blocages

| Blocage | Résultat de préparation | Condition avant intégration |
| --- | --- | --- |
| Rattachement commercial | Modèle de registre protégé et versionné, pipeline de preuve et projection dérivée proposés. L’expérience exclut les preuves incohérentes et les portées inconnues. | Approuver la définition des entités et marchés, les sources de preuve fiables et le point serveur d’attribution du checkout. Approuver séparément toute régularisation historique. |
| Historique sans date | Architecture hybride proposée, index ciblé comme accès ordinaire et inventaire exceptionnel par ID sous budget. | Approuver la couverture initiale visible, les seuils de consommation, les politiques d’accès au parcours exceptionnel et le mécanisme transactionnel de changement de version. |
| Sécurité expérimentale | Les scénarios de la recette sont définis dans le rapport de sécurité. | Rejouer sur les futurs points d’entrée isolés après autorisation du propriétaire. Mesurer concurrence, index physiques et coût réel dans un environnement autorisé. |

## Arbitrages à valider

1. Autorité commerciale de chaque flux de vente, taxonomie des entités et marchés, et niveau de preuve minimal pour l’historique.
2. Modèle de registre et projection privée. Responsables de preuve, gestion des contradictions, révocation, durée de conservation et audit.
3. Architecture historique hybride. Couverture exposée à l’opérateur, plafonds de lecture par requête, par utilisateur et par jour, et réservation du parcours par ID aux usages exceptionnels.
4. Règle de version et granularité des partitions. Arbitrer entre fréquence de reprise de page, cohérence de sécurité et contention à l’écriture.
5. Autorisation explicite d’intégration isolée, distincte de toute ouverture de droits, migration, mise en service, fusion ou déploiement.

Références de travail vérifiées sur GitHub. PR #3 `d827317b09896250fe64254b03fcd390de78dec5`, #4 `de12ca5aa8e97dcc40a1d6d36ac5555db7cfdf60`, #5 `22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370`, #6 `0b32b741dd6c64a0ad3ec6812df985ff31d2ee31`, #7 `88e4fde5d44ef89f0b2021cb45ae969641b7db6e`, et base du complément #8 `4a91a191670d6ce60d46b610cf29e9d4af1602e7`. Les six PR étaient ouvertes et en brouillon au début du complément.

## Non-régression

`npm ci` avec scripts d’installation désactivés, lint, build et 113/113 tests réussis. Le build conserve l’avertissement Vite sur la taille du bundle. Les tests npm utilisent les doubles existants et le préchargement qui limite les connexions TCP Node à la boucle locale. Le contrôle Bun 1.4.5 par `install --dry-run --frozen-lockfile --ignore-scripts --prefer-offline` réussit. Il vérifie la résolution verrouillée sans reproduire la copie réelle du cache qui avait échoué au lot précédent. Les verrous npm et Bun sont identiques à la base.
