# Bibliothèque de composants E-TOPUP v1.0

Les exemples se trouvent dans les [prototypes](DESIGN_SYSTEM.md#références-à-ouvrir). Les rôles de couleur sont définis dans [les tokens](DESIGN_TOKENS.json). Les contrôles visent une hauteur minimale de 40 px et une zone de focus visible. Conserver un ordre de tabulation cohérent avec l’ordre de lecture.

| Composant | Contrat d’usage | Exemple de référence |
| --- | --- | --- |
| Bouton | Principal doré avec texte noir, secondaire sur surface, icône seule avec nom accessible. Gérer repos, survol, focus, attente et désactivation. Les liens ouvrent une destination, les boutons déclenchent une action. | Ouvrir e-Wallet, Réinitialiser, commande de thème |
| Carte statistique | Libellé, mesure dominante, unité ou devise et champ de contexte. Le texte donne le sens de l’icône. Afficher séparément zéro, chargement et indisponibilité. | Indicateurs commerciaux |
| Tableau | En-têtes explicites et alignement numérique à droite. Prioriser les colonnes essentielles sur petit écran. Conserver les autres détails dans le dialogue. | Transactions récentes |
| Graphique | Titre, série, unité et valeurs textuelles équivalentes dans le même ordre que les barres. Ne pas dépendre de la couleur seule ou du survol. | Évolution des ventes |
| Formulaire | Libellés visibles associés aux champs, valeurs initiales explicites et instructions contextualisées. Associer les erreurs au champ et conserver les entrées lors d’un échec. | Filtrage |
| Menu et sous-menu | Navigation sémantique, page courante avec `aria-current`, repli annoncé et destinations prévues non activables. Ajouter les modules par leur droit d’accès et leur route centrale. | Barre latérale et sections e-Wallet |
| Fenêtre modale | Titre accessible, focus initial sur une commande sûre, touche Échap, retour du focus à l’élément déclencheur. Utiliser `dialog` natif pour les nouveaux composants compatibles. | Détail des transactions |
| Notification | Niveau et texte explicite. Employer un statut non interruptif pour une confirmation et une alerte pour un échec qui nécessite une action immédiate. | Exemples d’états |
| Badge d’état | Texte distinct, couleurs de statut conformes au thème. Un badge informatif n’est pas un bouton. | Terminée, En attente, Annulée |
| Filtre | Afficher les dimensions, la devise active et la portée. Réinitialiser ensemble et annoncer le nombre de résultats. | Période, devise, marché, produit, fournisseur |
| Recherche | Champ nommé, possibilité d’effacer et état sans résultat. Le raccourci Ctrl/Cmd+K complète l’accès par tabulation. | Rechercher une référence |
| Pagination | Commandes précédente et suivante, page courante, nombre de résultats et limites désactivées. Revenir à la première page après une modification de recherche ou de filtre. | Tableau des transactions |
| Chargement | Gabarit stable avec texte annoncé, animation discrète désactivée avec la préférence de mouvement réduit. | Dialogue des états |
| État vide | Expliquer ce qui manque et donner une action pertinente si elle existe. Employer « Aucun résultat » pour un ensemble vide. | Recherche sans résultat |
| Message d’erreur | Expliquer l’échec dans la langue de l’interface. Prévoir une reprise selon la cause et annoncer l’erreur. Ne jamais exposer de détails techniques sensibles. | Lecture indisponible |
| Navigation mobile | Contrôle nommé avec `aria-expanded`, contenu replié inaccessible à la tabulation, Échap pour fermer et retour du focus au bouton. | Menu à 390 px |

## Accessibilité

Viser WCAG 2.2 AA pour l’implémentation. Texte standard à 4,5:1 minimum, texte de grande taille et contours qui identifient les contrôles à 3:1 minimum. Consulter les [couples mesurés](DESIGN_ACCEPTANCE.md#contrastes). Prévoir un lien d’évitement, des repères sémantiques et un ordre de titres logique. À vérifier avec un lecteur d’écran lors de l’intégration applicative. Les cibles, états et libellés doivent rester compréhensibles au zoom et sans perception des couleurs.
