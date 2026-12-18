# Admin Center E-TOPUP · Vérification de l’intégration v1.0

Référence visuelle approuvée le 10 décembre 2026. [Commit 22e1f96 · Design System officiel](https://github.com/caciquEmpires/e-topup/tree/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design).

## Comparaison visuelle

Les captures applicatives ci-dessous utilisent Chrome sur un serveur local. Le compte marchand et les agrégats à zéro sont des réponses de test. Le navigateur bloque les requêtes externes. Les cinq fichiers de référence proviennent du commit approuvé.

| Vue | Référence permanente | Rendu applicatif isolé |
| --- | --- | --- |
| Tableau de bord clair | [PNG](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups/dashboard-light.png) | [PNG](admin-center-captures/dashboard-light.png) |
| Tableau de bord sombre | [PNG](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups/dashboard-dark.png) | [PNG](admin-center-captures/dashboard-dark.png) |
| Tableau de bord mobile | [PNG](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups/dashboard-mobile.png) | [PNG](admin-center-captures/dashboard-mobile.png) |
| e-Wallet clair | [PNG](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups/ewallet-light.png) | [PNG](admin-center-captures/ewallet-light.png) |
| e-Wallet sombre | [PNG](https://github.com/caciquEmpires/e-topup/blob/22e1f96f4fd0e1b512a6a74efc32f7dad3d6a370/docs/design/mockups/ewallet-dark.png) | [PNG](admin-center-captures/ewallet-dark.png) |

Le cadre reprend le logo, la palette, les icônes, la typographie, les espacements, les thèmes et la sélection dorée. La barre latérale mesure 224 px sur ordinateur. Les contrôles Boutique et Déconnexion remplacent le badge de démonstration. Les écrans marchands disponibles s’ouvrent dans le panneau central et conservent leurs contrôles existants. Le raccourci Ctrl/Cmd+K ouvre la recherche d’outils.

Le formulaire ajoute une commande « Appliquer » pour appliquer ensemble les filtres. À 1 440 px, les coordonnées relevées du titre, des filtres, de la grille de cartes et du premier panneau correspondent aux quatre références de bureau. À 390 px, les commandes de filtrage occupent une ligne supplémentaire de 50 px. Les titres et les largeurs correspondent à la référence et la page ne déborde pas. Aucun débordement relevé non plus à 320 px. Les visualisations et les tableaux sans source vérifiée présentent un état « Indisponible », ce qui réduit la hauteur de ces sections par rapport à la maquette renseignée. Certaines actions rapides conduisent aux écrans existants. Dans e-Wallet, les panneaux Dépôts et Cartes cadeaux donnent accès à leurs écrans marchands. Les sous-écrans historiques conservent leurs propres composants et pourront être harmonisés progressivement.

## Sources et limites

- Compteur des commandes. Agrégat Firestore de l’historique marchand, filtré par propriétaire, période, devise de vente et nom exact du produit si renseigné. Les champs actuels ne permettent pas d’attribuer un marché commercial ou un fournisseur fiable. L’indicateur devient indisponible si l’un de ces filtres est appliqué ou si la requête échoue. L’index nécessaire à la requête combinée reste à vérifier en préproduction.
- Soldes clients. Somme du champ existant pour une seule devise, avec les autorisations Firestore existantes. Le total est distinct des stocks et des soldes fournisseurs.
- Cartes cadeaux. Compte des cartes actives du marchand, en unités, toutes devises, selon les règles existantes. Le modèle actuel ne fournit pas de stock réservé séparé.
- Chiffre d’affaires, bénéfice, clients actifs, soldes fournisseurs, détail des transactions et séries analytiques restent indisponibles jusqu’au raccordement de sources consolidées. Aucun jeu de démonstration n’est chargé par l’application.

## Vérifications techniques

- Contrôle TypeScript, compilation Vite et 106 tests de non-régression réussis sur la copie locale.
- Vérification de l’accès sans jeton sur Express. Les scénarios accès marchand, refus, indisponibilité et lecture des agrégats utilisent des réponses isolées. Chrome a confirmé les filtres, le repli de navigation, la recherche et Échap, la gestion des cartes et le catalogue dans le même onglet, le lien marchand historique et la déconnexion.
- Le compte Google du marchand, les index, les permissions Firebase et les valeurs réelles restent à valider dans un environnement de préproduction autorisé.
- Aucun changement aux mécanismes financiers et aucune transaction réelle. Aucune intégration dans main et aucun déploiement.

## Régression F3 du 12 décembre 2026

Comparaison du tableau de bord avec le prototype et les captures approuvées en clair et sombre à 1 440, 768, 390 et 320 px. Les largeurs des cartes et l’alignement du titre restent conformes, sans débordement de page. À 390 px, les cartes commencent à 639 px contre 589 px pour la référence, en raison de la ligne de commandes de filtrage déjà documentée. Les sections sans source restent plus courtes. Aucun changement de palette, d’identité ou de disposition. Recherche contrôlée avec accents, plusieurs termes, absence de résultat, Entrée et retour du focus par Échap.

## 12 décembre 2026 — modules embarqués

Le cadre conserve la barre, la navigation et les thèmes des références dashboard et e-Wallet. Les écrans historiques gardent leurs propres cartes, dont les fonds sombres de commande et catalogue en thème clair. Les boutons des opérations et les commandes de l’en-tête client peuvent passer à la ligne lorsque l’espace manque. Les tableaux larges conservent leur défilement interne. Aucun débordement de page dans les 64 combinaisons du test legacy-browser. Les contenus historiques ne disposent pas chacun d’une maquette dédiée.

## 12 décembre 2026 — aperçu CMS local dans la boutique

Comparaison des rendus clair et sombre à 320, 390, 768 et 1 440 px avec les couleurs et contrôles des références dashboard et e-Wallet. Navigation active et actions commerciales en noir sur or, logo existant sur fond blanc, textes et boutons repliables sans débordement de page. Le portail conserve sa navigation historique. Le panneau de brouillon est propre à la démonstration et ne dispose pas d’une maquette boutique dédiée. Aucun changement au cadre approuvé de l’Admin Center.
