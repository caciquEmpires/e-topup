# E-TOPUP Agent Program 1.0

19 décembre 2026 — cahier des charges commercial validé par le propriétaire. Développement exclusivement sur develop. Aucun déploiement autorisé.

## Mission et architecture
Distribution indépendante de produits numériques, marchés initiaux Haïti et République dominicaine, USD/HTG/DOP. Réutiliser authentification, catalogue, commandes, e-Wallet, commissions, reçus et composants marchands existants. Pas de plateforme ni de page Agent indépendante. Rôle agent distinct de tout rôle admin, permissions minimales côté serveur. Interface existante adaptée, logo officiel, FR/ES, responsive et PWA.

## Recrutement et statut
Client existant demande admission depuis son compte, reçoit formulaire, transmet candidature, vérification progressive (simple puis justificatifs selon risque et obligations), approbation administrative, attente de capital disponible équivalent à 10 USD, activation. États candidat, dossier transmis, examen, approuvé en attente de capital, actif, refusé, suspendu, ancien agent. Transformation complète et exclusive du compte en Agent (option A), même identité/authentification, aucun mode client parallèle. Préserver fonds, droits acquis, historiques et justificatifs. Règles de migration des soldes et récompenses à valider avant toute conversion effective. Aucun changement de rôle auto-déclaré.

## Économie et portefeuille
Même prix public que le client, pas de tarif de gros. Commission hybride globale, catégorie, produit et agent, protection obligatoire de marge. Crédit seulement après paiement et livraison confirmés; aucune commission sur dépôt, échec, doublon ou commande remboursée; rapprochement et contre-écritures en cas de remboursement. Pas de cumul incompatible avec fidélité. Taux initial, priorité exacte des exceptions et formule de plafonnement à arbitrer; 1 % est une simulation, non un tarif.
Capital initial et chaque dépôt externe minimum équivalent à 10 USD, fonds de roulement et non frais d'adhésion. Aucune réserve permanente, tout capital disponible utilisable, statut conservé à zéro. Pas de crédit ni solde négatif. Commissions comptablement séparées, transfert volontaire vers capital dans même devise sans frais ni minimum; fonds réinvestis soumis aux règles du capital. Réutiliser moteur existant. Écritures atomiques, idempotentes, montants exacts par devise, audit et rapprochement.

## Devises
Devise principale choisie à la candidature; devises supplémentaires autorisées par administration. Soldes indépendants, aucune conversion automatique. Taux client par défaut, taux Agent général et exceptions par devise/profil configurables, historisés, non rétroactifs, sans modification automatique du prix public. Protection de rentabilité. Aucun taux numérique officiel fixé ici.

## Retraits
Standard : commissions disponibles uniquement, retrait intégral possible, sans minimum ni plafond de fréquence E-TOPUP, sans frais E-TOPUP. Traitement manuel après validation, OTOSOL premier partenaire, autres configurables dans Extensions. Frais éventuels du partenaire sur commissions à arbitrer pour respecter la volonté de retrait sans frais.
Exceptionnel : capital disponible, uniquement depuis la rubrique fermeture du compte. Motif A « retirer mon capital » affiche clairement que la fermeture n'est pas nécessaire et ouvre demande montant/motif; motif B « autre » exige explication et poursuit véritable fermeture. Une opération exceptionnelle réussie par période glissante de 30 jours depuis confirmation du dernier paiement. Demande en cours bloque seconde demande; refus ne consomme pas le quota. Seuls frais réels du partenaire, sans majoration, affichés avant confirmation. Approbation partielle/intégrale ou refus motivé. Véritable fermeture et restitutions légalement dues indépendantes du quota.
Réserver fonds à la demande, vérifier bénéficiaire et droits, preuve du paiement avant débit définitif et reçu; refus libère réserve; résultat incertain maintient réserve et impose rapprochement, jamais double paiement. Partenaires configurables par marché/devise/frais/statut; contrat et capacités réelles OTOSOL à vérifier. Aucun transfert automatique au lancement.

## Ventes et clientèle
Ventes financées exclusivement par e-Wallet Agent; pas de paiement direct ni lien de paiement Agent. Agent encaisse son client indépendamment. Prix public, contrôle du solde, réservation atomique, exécution, preuve de livraison, commission, reçu. Remboursement autorisé seulement par administration, devise et portefeuille d'origine, contre-écriture commission. Aucun plafond commercial supplémentaire par commande/jour/mois; contrôles antifraude, obligations légales, limites fournisseur et disponibilité restent applicables. Pas de répétition aveugle d'un résultat incertain.
Vente rapide sans fiche ou répertoire privé facultatif: nom/pseudonyme, coordonnées facultatives, identifiants et région selon produit, historique et notes nécessaires, totaux par devise. Pas de création automatique de compte client. Isolation entre agents et minimisation des données.

## Interface et reçus
Adapter l'espace existant : tableau de bord, commandes, catalogue, contacts privés, e-Wallet, commissions, reçus, assistance, compte. Statistiques propres et par devise; pas de coûts fournisseurs, marges internes, autres agents, soldes clients, réglages globaux, extensions ou gestion des rôles. Pas de droit de remboursement ni de modification de soldes/prix/commissions. Contrôles serveur et règles Firestore, refus par défaut, révocation, audit.
Réutiliser générateur de reçus et partage/export existants. Identité E-TOPUP ou personnalisation facultative nom/logo/contact/message agent; logo officiel et mention Agent agréé E-TOPUP protégés. Référence, produit, montant enregistré, statut et preuve non modifiables. Distinguer paiement Agent à E-TOPUP et encaissement externe non vérifié; ne pas attester un paiement externe sans preuve. Aucun reçu de livraison avant confirmation.

## Plan et recette
1. Fondations : audit des composants existants, candidature, statut et permissions.
2. Portefeuille : capital, dépôts, devises, migration après arbitrage.
3. Ventes : commandes, contacts, reçus.
4. Commissions : moteur partagé, marge, crédit, réinvestissement.
5. Retraits : standard, exceptionnel, partenaire manuel.
6. Recette : concurrence, idempotence, isolation, révocation, refus, émulateurs Auth/Firestore, régression historique, TypeScript, Vite/PWA, Chromium FR/ES clair/sombre mobile/desktop, mesures de lectures et validation Studio.
7. Pilote après autorisation distincte du propriétaire.

Préserver les 24 jalons et finalisation des sept modules Admin Center. Mutualiser autorité vérifiée, persistance durable partagée et audit; aucun contournement Firebase Starter, aucun montage public si dépendances non satisfaites. Budget infrastructure 5–15 USD/mois, aucune dépense nouvelle sans autorisation. Aucun main, publication, migration réelle, donnée réelle, transaction, activation Stripe ou appel fournisseur réel. Fixtures et émulateurs uniquement. Rapports datés avec SHA, tests réellement exécutés, limites et état de livraison.

## Arbitrages ouverts
Migration anciens fonds/récompenses et retour éventuel au statut client; taux de commission initial et priorité des exceptions; formule exacte de marge et arrondis; seuils de vérification et obligations locales; frais partenaire sur commissions et contrat OTOSOL. Les exemples et maquettes de conception ne sont ni tarifs ni preuves de fonctionnement. Les travaux indépendants de ces arbitrages peuvent avancer; les parcours financiers concernés restent bloqués jusqu'à validation. Conception commerciale validée, développement spécifique et recette non attestés.

## Addendum 1 — 19 décembre 2026 : liberté tarifaire de revente
Décision du propriétaire : l'agent peut fixer les prix de son propre catalogue à un montant supérieur ou égal au prix public E-TOPUP. Cette décision complète le modèle de commissions et ne permet pas de modifier le catalogue général ni le prix d'achat Agent. La différence de revente revient à l'agent; commission E-TOPUP sur le prix d'achat selon les règles de marge existantes. Aucun plafond commercial supplémentaire fixé. Propositions techniques : surcharge tarifaire privée par offre/devise, prix public par défaut, contrôle serveur du plancher courant avant confirmation, conservation des prix historiques, distinction sur reçu entre prix de revente déclaré et paiement Agent vérifié. Ne pas attester l'encaissement externe sans preuve. Réutiliser le catalogue existant, sans boutique indépendante. Tester isolation, égalité au plancher, refus sous plancher et changement concurrent du prix public. Aucun code ni déploiement dans cette mise à jour documentaire.


## Addendum décision propriétaire — 19 décembre 2026
Devise initiale automatique selon pays : Haïti HTG, République dominicaine DOP, autres pays USD. Choix libre HTG/DOP/USD sans autorisation administrative; cette décision prévaut sur les restrictions antérieures de choix de devise. Préférence manuelle respectée, soldes indépendants, aucune conversion implicite ni modification historique. Contrôles de disponibilité et de paiement inchangés. Mécanisme de détermination du pays à préciser. Référence UI-AG-11 approuvée avec correction obligatoire avant implémentation. Aucune implémentation autorisée.
