# Recette isolée sous Node 22

Depuis la racine, utiliser les dépendances verrouillées disponibles. Les essais ci-dessous ne nécessitent aucun compte prestataire.

```sh
node node_modules/typescript/bin/tsc --noEmit
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test --test-concurrency=1 "src/utils/*.test.ts" "scripts/orders-lot1/*.test.ts" scripts/orders-lot1/finance.test.mjs
node node_modules/eslint/bin/eslint.js firestore.rules
node node_modules/vite/bin/vite.js build
```

Le transport de test relie les parseurs HTTP de Node par deux flux en mémoire. Express, les contrôles et les assertions Stripe restent exécutés. Le résultat ne valide ni le réseau local, ni IAM, ni les règles Firestore en exécution. Ne jamais charger ce transport dans le serveur applicatif.

## Contrats de démonstration

- GET `/api/admin/finance/wallets` et `?format=csv` sur le lanceur isolé. Le scénario de validation attribue au seul compte finance les droits dédiés. La réponse agrégée exclut les identifiants personnels et distingue montant initial, crédits, débits, montant attendu, montant constaté et différence. Le signe est constaté moins attendu. Les montants d’entrée doivent être des décimaux exacts au centième maximum.
- GET `/api/admin/catalog-draft/supply-preview?revision=1` avec la révision effective et la permission de suivi. Relier un même SKU aux références synthétiques DEMO-A et DEMO-B des fournisseurs fixture-a et fixture-b. Vérifier la disponibilité simulée sans modification du prix commercial. Une source manquante ne prouve aucune rupture. Les pages sont limitées à 25 changements, avec au plus 12 pages par source. Les lectures de flux précèdent une nouvelle vérification du brouillon et de la permission.
- Les autres tests de sécurité restent obligatoires pour la recette générale. Distinguer les doubles de stockage des essais sous Auth et Firestore Emulator. Conserver l’isolation de la base nommée.
