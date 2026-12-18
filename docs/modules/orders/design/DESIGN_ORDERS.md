# Références graphiques Commandes v1.0

**Direction générale validée sous réserve lors de la revue de la PR #6.** La validation visuelle définitive de cette révision reste requise avant implémentation. La [spécification](../SPECIFICATION.md) décrit les comportements attendus.

## Ouvrir le prototype

Ouvrir [references/index.html](references/index.html) dans un navigateur depuis une copie locale du dépôt. Le menu, les adresses des vues et le bouton de thème donnent accès aux dix écrans. Le paramètre `?theme=dark` fixe le thème initial, suivi du fragment d’écran, par exemple `?theme=dark#fiche/BRAVO`. Les données de démonstration et les aperçus sont locaux. Les commandes, messages et rôles simulés restent en mémoire pour la session du prototype. Les fichiers sélectionnés restent dans le navigateur. Le script ne transmet, ne lit et n’enregistre aucun fichier sélectionné.

## Références et écarts à arbitrer

- [Design System officiel PR #5 au commit approuvé](https://github.com/caciquEmpires/e-topup/tree/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design). Les [tokens](DESIGN_TOKENS.json) reprennent ce référentiel, de même que la feuille CSS de base. Logo officiel du dépôt réutilisé depuis `public/assets/aistudio/-topup_e251e601.png`. Or d’action `#C99B32`, fonds/surfaces `#111111/#222222` et `#F4F5F8/#FFFFFF`. En-tête 68 px, 62 px sur téléphone, sidebar 224 px sur ordinateur et focus visible.
- [Phase 1 PR #4](https://github.com/caciquEmpires/e-topup/pull/4). Prototype construit dans le panneau central avec les quatorze entrées globales dans l’ordre de la phase 1. Les icônes Lucide de la référence officielle sont reprises dans la navigation et l’en-tête. Vue d’ensemble, accès filtrés et chemin Utilisateurs → Rôles et permissions sont proposés pour Commandes. Les autres destinations restent passives dans le prototype.
- [Knowledge Base PR #3](https://github.com/caciquEmpires/e-topup/pull/3) et [descriptions de la discussion](https://chatgpt.com/c/6b10c857-2178-83ea-b70e-124991201e4e). Reconstruction d’après le texte et le Design System. Les pixels et interactions des maquettes originales du chat ne sont pas disponibles. La disposition, les libellés, la navigation secondaire et l’adaptation en cartes sont des propositions à valider.
- Sur petit écran, le menu se replie et les cartes Commandes gardent les deux statuts visibles. Les formulaires se réorganisent sans masquer les champs. Les montants, seuils et mesures fournisseur inconnus restent signalés. Paiement, livraison, OCR, QR, notifications, RBAC et remboursements sont illustrés par des états ou aperçus. Les intégrations et les politiques effectives restent à valider.

## Vérification du prototype

Chrome 159, fichiers locaux et requêtes HTTP bloquées. Vérification des onze vues en clair et sombre à 1 440 px, et en clair à 768, 390 et 320 px. Contrôle du chargement du logo, du thème, de l’absence de débordement horizontal et des erreurs JavaScript. Vérifications clavier du saut au contenu, du menu, du thème, de l’accès à une fiche et de la fermeture d’un dialogue avec retour du focus. Les interactions vérifiées couvrent aussi les accès filtrés, les statuts indépendants, la relecture OCR, les champs de création, le masquage financier, le plafond hérité, le remboursement désactivé, les filtres documentaires, la surveillance et la priorité d’un refus RBAC. Aucun test de lecteur d’écran ni intégration applicative.

## Corrections de la revue PR #6

| Écran | Correction |
| --- | --- |
| Navigation | Vue d’ensemble, icônes du Design System, accès directs aux traitements automatiques et aux livraisons en attente. |
| Liste | Indicateurs tirés du jeu fictif, montants dans leur devise, dates, moyens de paiement et modes de traitement. Paiement et livraison restent indépendants. |
| Création | Produit, marché, région, destinataire, prix, devise, paiement et traitement. La saisie et la correction OCR restent accessibles. |
| Fiche | Cinq sections et masquage des coûts et marges jusqu’à la simulation d’une permission financière dédiée. |
| Automatisation | Interrupteurs locaux, portée, valeurs financières de scénario et comparaison d’un montant avec le plafond le plus restrictif. Budgets, réserves, marges et seuils de référence restent non configurés. |
| Remboursement | Dossier fictif avec devise, paiement, preuves, motifs et approbateur pressenti. L’approbation effective reste humaine, soumise aux contrôles obligatoires. |
| Surveillance | Indicateurs de démonstration, alertes, réserves fournisseurs et journal filtrable. Les mesures indisponibles sont signalées. |
| Permissions | Dix-neuf actions, rôles de démonstration indépendants, rôle personnalisable, exceptions nominatives et simulateur par module, marché et fournisseur. Une restriction ou un refus prévaut. Aucun droit réel attribué. |

Merci de valider la navigation, la densité en mobile et les parcours sensibles. Les cas et montants datés constituent un jeu fictif. Les maquettes ont été reconstruites à partir des descriptions et des références approuvées. Les huit décisions commerciales et les arbitrages ouverts restent consignés dans [DECISIONS.md](../DECISIONS.md).

## Captures de référence

Captures Chrome pleine page. Les colonnes présentent respectivement le bureau clair (1 440 px), le bureau sombre (1 440 px) et le téléphone clair (390 px). La création montre la saisie manuelle sur bureau et le scénario OCR sur téléphone.

### Vue d’ensemble

[Ouvrir la vue du prototype](references/index.html#ensemble)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Vue d’ensemble en clair](mockups/ensemble-clair.png) | ![Vue d’ensemble en sombre](mockups/ensemble-sombre.png) | ![Vue d’ensemble sur téléphone](mockups/ensemble-mobile.png) |

### Commandes

[Ouvrir la vue du prototype](references/index.html#liste)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Commandes en clair](mockups/liste-clair.png) | ![Commandes en sombre](mockups/liste-sombre.png) | ![Commandes sur téléphone](mockups/liste-mobile.png) |

### Fiche commande

[Ouvrir la vue du prototype](references/index.html#fiche/BRAVO)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Fiche commande en clair](mockups/fiche-clair.png) | ![Fiche commande en sombre](mockups/fiche-sombre.png) | ![Fiche commande sur téléphone](mockups/fiche-mobile.png) |

### Nouvelle commande

[Ouvrir la vue du prototype](references/index.html#creation)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Nouvelle commande en clair](mockups/creation-clair.png) | ![Nouvelle commande en sombre](mockups/creation-sombre.png) | ![Nouvelle commande sur téléphone](mockups/creation-mobile.png) |

### Paramètres d’automatisation

[Ouvrir la vue du prototype](references/index.html#automation)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Paramètres d’automatisation en clair](mockups/automation-clair.png) | ![Paramètres d’automatisation en sombre](mockups/automation-sombre.png) | ![Paramètres d’automatisation sur téléphone](mockups/automation-mobile.png) |

### Incidents et litiges

[Ouvrir la vue du prototype](references/index.html#incidents)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Incidents et litiges en clair](mockups/incidents-clair.png) | ![Incidents et litiges en sombre](mockups/incidents-sombre.png) | ![Incidents et litiges sur téléphone](mockups/incidents-mobile.png) |

### Remboursement manuel

[Ouvrir la vue du prototype](references/index.html#remboursements)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Remboursement manuel en clair](mockups/remboursements-clair.png) | ![Remboursement manuel en sombre](mockups/remboursements-sombre.png) | ![Remboursement manuel sur téléphone](mockups/remboursements-mobile.png) |

### Centre des documents

[Ouvrir la vue du prototype](references/index.html#documents)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Centre des documents en clair](mockups/documents-clair.png) | ![Centre des documents en sombre](mockups/documents-sombre.png) | ![Centre des documents sur téléphone](mockups/documents-mobile.png) |

### Notifications

[Ouvrir la vue du prototype](references/index.html#notifications)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Notifications en clair](mockups/notifications-clair.png) | ![Notifications en sombre](mockups/notifications-sombre.png) | ![Notifications sur téléphone](mockups/notifications-mobile.png) |

### Surveillance commerciale

[Ouvrir la vue du prototype](references/index.html#surveillance)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Surveillance commerciale en clair](mockups/surveillance-clair.png) | ![Surveillance commerciale en sombre](mockups/surveillance-sombre.png) | ![Surveillance commerciale sur téléphone](mockups/surveillance-mobile.png) |

### Rôles et permissions

[Ouvrir la vue du prototype](references/index.html#permissions)

| Clair | Sombre | Mobile |
| --- | --- | --- |
| ![Rôles et permissions en clair](mockups/permissions-clair.png) | ![Rôles et permissions en sombre](mockups/permissions-sombre.png) | ![Rôles et permissions sur téléphone](mockups/permissions-mobile.png) |
