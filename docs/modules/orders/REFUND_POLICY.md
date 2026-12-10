# Remboursements exclusivement approuvés manuellement

Le système peut ouvrir un dossier, rapprocher les preuves et préparer une estimation conditionnelle. Toute approbation est donnée explicitement par une personne autorisée, authentifiée récemment. L’exécution éventuelle suit cette approbation et doit reprendre exactement la version, le montant, la devise, la méthode et les références approuvés. Une modification invalide l’approbation. Aucune alerte, règle, anomalie de livraison ou échéance ne vaut approbation.

1. Ouvrir un dossier lié au paiement et aux lignes concernées, avec motif et pièces. Montrer les remboursements confirmés ou en cours et les litiges.
2. Vérifier moyen d’origine, paiement serveur confirmé, résultat de livraison, montant éligible, paramètres approuvés et absence de conflit. Placer le dossier en revue si la livraison est incertaine, une règle manque ou un litige recoupe la demande.
3. Présenter l’instantané complet à l’approbateur. Zones de confirmation et étape de rejet avec motif. Séparation demandeur/approbateur proposée, en attente de matrice initiale.
4. Réserver atomiquement le montant remboursable, vérifier que le cumul confirmé et engagé ne dépasse pas le plafond applicable ni le montant encaissé, puis enregistrer l’autorisation et l’intention idempotente.
5. Exécuter par mécanisme autorisé avec clé stable. Incertitude → rapprochement sur la référence existante et conservation de l’engagement. Refus confirmé → libération auditée. Succès confirmé → écriture compensatoire immuable, états du paiement mis à jour et communication selon configuration.

Le dossier distingue demande, revue, approbation, rejet, exécution en cours, incertitude, échec confirmé et exécution confirmée. Conditions d’éligibilité, délais, frais, devises, partiels, exceptions et modalités exactes à valider. Aucun barème actif dans le prototype.
