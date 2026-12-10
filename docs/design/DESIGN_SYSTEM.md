# Design System E-TOPUP v1.0

Le propriétaire a validé la création du Design System v1.0 et fourni les couleurs officielles. Les deux écrans de référence sont soumis à son approbation visuelle. Cette branche contient les références du futur CMS. L’implémentation de l’Admin Center se poursuit séparément dans la [PR #4](https://github.com/caciquEmpires/e-topup/pull/4).

## Références à ouvrir

| Écran | Prototype | Clair | Sombre | Mobile |
| --- | --- | --- | --- | --- |
| Tableau de bord | [HTML](references/dashboard.html) | [PNG](mockups/dashboard-light.png) | [PNG](mockups/dashboard-dark.png) | [PNG](mockups/dashboard-mobile.png) |
| e-Wallet | [HTML](references/ewallet.html) | [PNG](mockups/ewallet-light.png) | [PNG](mockups/ewallet-dark.png) | Responsive dans le navigateur |

Ouvrir les fichiers HTML depuis une copie complète du dépôt. Ils fonctionnent localement dans Chrome ou Edge, avec la feuille [styles.css](references/styles.css) et le logo du dépôt. Aucun serveur ni accès réseau n’est requis. Le bouton de thème utilise le choix local et suit initialement la préférence système. Ajouter `?theme=light` ou `?theme=dark` à l’adresse force le thème initial pour reproduire les captures. Les interactions utilisent uniquement les exemples embarqués.

Ordinateur à 1 440 × 1 080 px et smartphone à 390 × 844 px, en mode clair pour la capture mobile. Captures de page entière, zoom 100 %, devise DOP, filtres initiaux, menu ouvert sur ordinateur et fermé sur mobile.

## Maquettes à valider

### Tableau de bord · mode clair

[![Tableau de bord · mode clair](mockups/dashboard-light.png)](mockups/dashboard-light.png)

### Tableau de bord · mode sombre

[![Tableau de bord · mode sombre](mockups/dashboard-dark.png)](mockups/dashboard-dark.png)

### Tableau de bord · mobile

[![Tableau de bord · mobile](mockups/dashboard-mobile.png)](mockups/dashboard-mobile.png)

### e-Wallet · mode clair

[![e-Wallet · mode clair](mockups/ewallet-light.png)](mockups/ewallet-light.png)

### e-Wallet · mode sombre

[![e-Wallet · mode sombre](mockups/ewallet-dark.png)](mockups/ewallet-dark.png)

## Identité et composition

Utiliser le [logo officiel du dépôt](../../public/assets/aistudio/-topup_e251e601.png) sans modifier ses couleurs ou son rapport largeur-hauteur. Utiliser les icônes Lucide avec un libellé visible ou un nom accessible. L’or `#C99B32` sert aux actions principales, à la sélection et aux graphiques. Le texte des boutons dorés utilise `#171717`. Les couleurs officielles de succès et d’erreur restent les couleurs de marque. Les libellés emploient les déclinaisons par thème spécifiées dans [DESIGN_TOKENS.json](DESIGN_TOKENS.json).

La barre supérieure contient le contrôle de navigation, l’identité et la commande de thème. Sur ordinateur, la colonne latérale rétractable mesure 224 px. À 900 px et moins, le bouton déplie une navigation située avant le contenu. À 620 px et moins, les cartes passent sur une colonne, les filtres se réorganisent et les tableaux priorisent référence, statut et montant. Les autres champs restent accessibles dans le détail.

## Navigation du CMS

Ordre des entrées principales. Tableau de bord, Commandes, Catalogue, Clients, e-Wallet, Finances, Fournisseurs, Marketing, Boutique, Apparence, Extensions, Utilisateurs, Outils, Paramètres.

Le tableau de bord et e-Wallet proposent une navigation dans le même onglet, dans un cadre commun. Dans l’application, intégrer les modules au contenu central en conservant leurs autorisations et accès historiques. Les entrées indisponibles dans le prototype portent « Prévu » et ne sont pas activables. Cette mention décrit le prototype. Elle ne qualifie pas les fonctionnalités existantes de la boutique.

e-Wallet présente Vue d’ensemble, Portefeuilles clients, Dépôts, Transactions, Cartes cadeaux, Portefeuilles fournisseurs et Paramètres. La démo illustre la consultation. Les paramètres affichent un état prévu. Les soldes clients, le stock de cartes cadeaux et les soldes fournisseurs possèdent des sources, unités et totaux distincts. Aucun total commun ne doit les réunir.

## Règles de données

Les chiffres des prototypes sont signalés comme démonstration. Le jeu de référence contient des commandes de novembre 2026. Les fenêtres de 7, 30 et 90 jours sont calculées au 30 novembre. Les cinq filtres du tableau de bord limitent les indicateurs commerciaux, graphiques, produits et transactions. Les soldes représentent des instantanés et réagissent seulement à la devise. Le volume des cartes reste exprimé en unités.

Le chiffre d’affaires de démonstration agrège les commandes terminées. Le bénéfice net de démonstration soustrait les coûts complets de l’exemple. Dans l’application, définir les coûts, statuts, remboursements, taxes, sources et horodatages avec les responsables métier avant d’afficher les indicateurs correspondants. Pour une source absente ou en erreur, employer « Indisponible ». Afficher zéro seulement quand une réponse vérifiée indique zéro. Toujours présenter le code devise. Pour une conversion explicitement approuvée, indiquer source du taux, date, devise cible, règle d’arrondi et traitement des écarts.

## Registre pour la Knowledge Base

- Décision validée par le propriétaire. Créer le Design System officiel v1.0 avec palette, logo, navigation CMS et références pour le tableau de bord et e-Wallet.
- État de la livraison. Références de démonstration, spécifications et rapport de vérification rassemblés dans `docs/design/`.
- Décision ouverte. Validation visuelle du propriétaire préalable à l’application définitive. Les données, les règles de sécurité et les mécanismes financiers relèvent des modules existants.

Voir la [bibliothèque de composants](COMPONENTS.md) et les [critères d’acceptation et résultats](DESIGN_ACCEPTANCE.md).
