# Lot 1 — Validation de sécurité

La recette exécute les règles Firestore de la phase 1 sur le projet local `demo-orders-lot1`, avec Auth Emulator, cinq identités synthétiques et des commandes fictives. Le harnais utilise une identité privilégiée propre à l’émulateur pour écrire les jeux de données et lire les attributions protégées. Les appels clients utilisent les vrais jetons émis par Auth Emulator. Aucune collection de ce harnais n’est raccordée à l’application.

| Scénario | Assertion dans les scripts |
| --- | --- |
| Sans permission ou hors périmètre | Une identité vérifiée sans grant ou avec uniquement le grant d’un autre marché n’obtient aucune projection. |
| Marché autorisé et propriétaire global | Un opérateur du marché obtient le DTO. Une identité avec grant global explicite obtient une commande vérifiée. Une commande de portée inconnue demeure refusée. |
| Preuve falsifiée et contradiction | Rejeter une preuve liée à une autre clé ou une divergence d’entité. La génération du corpus exclut ces cas de l’index et en compte le nombre avec les cas sans rattachement. |
| Refus et révocation | Un refus ciblé prévaut sur l’autorisation de marché. Le rechargement des attributions après révocation échoue en lecture. |
| Finance seule et masquage | Finance seule échoue. Le DTO client de l’opérateur du marché exclut finance et codes. Les tests unitaires existants contrôlent aussi le masquage marchand des coûts et références. Les résultats du parcours historique expérimental contiennent uniquement ID et date inconnue. |
| Accès direct et modification | Appels directs avec jeton opérateur refusés sur les attributions, le registre synthétique et les trois collections expérimentales. L’écriture opérateur sur ses propres grants est refusée. |
| Formats historiques | Champ absent, nul, invalide ou chaîne ISO sans preuve classés inconnus. Timestamp et chaîne ISO canonique avec provenance autorisée classés datés. |
| Continuation et budget | Résultats identiques malgré la reprise sur jeu stable. Curseur d’un autre opérateur, filtres changés et signature altérée refusés. Une donnée modifiée avec changement atomique de version invalide l’ancien curseur. Une panne injectée préserve la position. Un plafond inférieur aux besoins est rejeté. |

Les assertions Auth et Firestore protègent les accès directs aux collections de préparation. Le modèle d’autorisation est exercé par un harnais, sans points d’entrée applicatifs. La comparaison de volume emploie des documents de politique simplifiés et un opérateur de test fixe. Elle mesure le coût de lecture et le contrôle du curseur après autorisation, sans prétendre reproduire un moteur RBAC complet.

Le rejeu des règles historiques a réussi avec 8 refus et 3 lectures positives. Le harnais RBAC+ a réussi pour les accès de marché et global, les refus de marché et de portée inconnue, la finance seule et la révocation. Les tests de lecture et d’écriture directes des nouvelles collections expérimentales ont été refusés avec le jeton d’opérateur.

Les contrôles des futurs points d’entrée devront tester en plus la cohérence concurrente des versions, les règles ou IAM du stockage final, le masquage complet par champ, le comportement en cas d’expiration du jeton et l’uniformité du détail absent ou hors portée. La cohérence transactionnelle à la publication d’une projection reste à prouver lorsque le modèle physique sera approuvé.
