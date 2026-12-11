# Transfert AI Studio v1.0 — synthèse publique du 11 décembre 2026

## Informations communiquées par AI Studio

SPA React et Vite, Express sous Node 22 ESM, Firebase Auth, Firestore nommé et Cloud Run. AI Studio signale des restrictions IAM sur Starter et l’échec des écritures Admin. Son bilan de 106 tests porte sur sa propre version. Conserver la configuration de l’applet, les ressources, les deux verrous et les contrats des variables Stripe, HEXZ, Gemini et APP_URL.

Conserver les reçus, OCR, cartes cadeaux, coffre QR, fidélité, parrainage, promotions, portefeuilles par devise, dépôts manuels, Stripe, HEXZ, invités, boutique et PWA. Garder IndexedDB, index publics, pagination, télémétrie, chargement progressif et synchronisation incrémentale.

## Contrôles Work

La base locale utilise deux modèles Stripe. Le parcours REST authentifié suit stripeTransactions. Le modèle Admin utilise clientDeposits et stripeEvents. Les nouveaux routeurs privilégiés sont montés par le lanceur de démonstration avec assertions sur les deux émulateurs. Ils ne constituent pas un service Starter autonome. Le SDK client et REST avec Bearer utilisateur doivent respecter les règles de la base nommée. Les paramètres privés restent réservés à l’administration. Voir le registre pour les écarts.

## Hypothèses à vérifier

IAM réel, index physiques, volumes, coûts, comportement multi-instance et disponibilité des sessions invitées ne sont pas mesurés ici. Une requête simple triée par createdAt ne prouve pas un manque d’index composite. Les cinq candidats publicCatalog correspondent aux filtres du code. Mesurer leur utilité avant déploiement, les égalités pouvant bénéficier de la fusion d’index.

## Recommandations techniques

- Corréler session, paiement, environnement, propriétaire, commande, devise et montant avec une preuve serveur. Réserver une clé unique avant toute écriture, préserver le journal et bloquer tout conflit. Ne jamais inférer le paiement du retour navigateur. Vérifier aussi les remboursements partiels et litiges.
- Distinguer marché, entité, devise et région du produit. Maintenir droits granulaires, refus prioritaires, échéance, révocation, périmètre et interdiction de s’élever soi-même. Tester chaque refus sur l’API et directement sur Firestore. Récupération propriétaire proposée par identité préenregistrée, authentification renforcée indépendante, autorisation à durée courte, audit immuable et révocation des sessions. Aucun accès de secours permanent.
- Borner les lectures et mesurer leur coût avant toute extension. Pas de repli intégral non borné. Préserver la voie manuelle et le portefeuille prioritaire selon les [décisions](../DECISIONS.md).
