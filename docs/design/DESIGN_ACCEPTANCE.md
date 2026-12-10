# Rapport de conformité et acceptation visuelle

Statut. Contrôles de la référence réalisés. Approbation du propriétaire en attente avant l’application à l’Admin Center.

| Exigence | Résultat contrôlé |
| --- | --- |
| Identité | Huit couleurs officielles définies. Logo du dépôt chargé dans chaque rendu. Icônes Lucide. Sélection dorée, cartes et contrôles cohérents dans les deux thèmes. |
| Mise en page | Cinq PNG générés directement par Chrome à partir des deux HTML. Vérification à 1 440, 768, 390 et 320 px sans débordement horizontal de page. |
| Navigation | Quatorze entrées, douze modules identifiés comme prévus dans le prototype et sept sous-entrées e-Wallet. Repli ordinateur/mobile et ouverture d’e-Wallet dans le même onglet vérifiés. |
| Données | Cinq filtres testés, réinitialisation, recherche sans résultat, pagination. Zéro monétaire visible en USD et solde fournisseur indisponible en HTG. Stock indépendant de la devise. |
| Clavier | Ctrl+K, focus de recherche, fermeture du menu et du dialogue par Échap, retour du focus au bouton d’ouverture. |
| Autonomie | Prototypes ouverts via fichier local, requêtes HTTP externes bloquées pendant le test et zéro erreur JavaScript. |
| Continuité | Changements limités aux références et à la documentation. Aucune intégration dans l’application, aucun accès à Firebase et aucun changement aux paiements. |

## Contrastes

Ratios calculés à partir des couleurs sRGB des tokens, arrondis à deux décimales.

| Couple texte ou contour / fond | Ratio |
| --- | ---: |
| Noir sur or d’action | 7,02:1 |
| Texte secondaire sur fond clair | 6,06:1 |
| Texte de sélection en mode clair | 6,11:1 |
| Succès et erreur sur fond clair | 6,25:1 / 6,73:1 |
| Texte secondaire sur surface sombre | 8,42:1 |
| Texte de sélection en mode sombre | 7,84:1 |
| Succès et erreur sur surface sombre | 9,19:1 / 8,17:1 |
| Focus sur fond clair / surface sombre | 5,81:1 / 8,52:1 |
| Contour de champ sur surface claire / sombre | 3,86:1 / 4,33:1 |

L’or principal sur blanc atteint 2,56:1 et sert d’accent. Le libellé actif et le repère de page active restent discernables par le texte et l’état de sélection.

## Comparaison avec l’Admin Center existant

La [phase 1 de l’Admin Center](https://github.com/caciquEmpires/e-topup/pull/4) propose une navigation plus courte, des raccourcis qui ouvrent les écrans marchands en onglets distincts et un indicateur de commandes issu de l’historique marchand. La référence v1.0 ajoute la navigation complète, un contenu central partagé visuellement, cinq filtres, des indicateurs commerciaux et un espace e-Wallet structuré. Les nouvelles mesures visibles dans les maquettes proviennent du jeu de démonstration. Aucun de ces écarts n’a été appliqué à la phase 1.

## Critère d’acceptation des interfaces à venir

1. Attendre la validation visuelle de ces références par le propriétaire.
2. Ouvrir la capture et le prototype du thème et de la taille correspondants. Comparer la hiérarchie, les espacements, la position des actions, les états et le comportement de repli.
3. Capturer le rendu applicatif avec des données de test contrôlées. Documenter l’écart mesuré, le motif et son impact dans la PR.
4. Faire approuver les écarts importants de structure, de navigation ou d’identité avant de modifier la référence.
5. Vérifier les données, permissions, états de lecture et usages clavier dans l’application. La certification complète d’accessibilité et le test avec lecteur d’écran restent hors des contrôles de cette livraison.
