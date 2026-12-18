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

## Atelier de contenu local

Sous Node 22.24, créer un nouveau scénario hors du dépôt. Le fichier ne contient que les opérations de démonstration. Ne jamais y placer de données client.

```sh
node scripts/orders-lot1/studio-local.ts example ../studio-demo.json
node scripts/orders-lot1/studio-local.ts check ../studio-demo.json
node scripts/orders-lot1/studio-local.ts preview ../studio-demo.json fr
node scripts/orders-lot1/studio-local.ts release ../studio-demo.json es
node scripts/orders-lot1/studio-local.ts modules ../studio-demo.json
node scripts/orders-lot1/studio-local.ts recovery ../studio-demo.json
```

Modifier les pages et sections du scénario dans les deux langues. Les cibles de bannière et les menus doivent pointer sur une page existante. Le rang le plus faible vient en premier. Le scénario accepte save, publish, restore avec revision et toggle avec id et enabled. Restore crée un nouveau brouillon. Publish ne concerne que la copie de démonstration. Le noyau et toute dépendance encore requise restent actifs. Le mode recovery utilise une clé éphémère pour un contrôle de restauration immédiat. Ce contrôle ne remplace pas une politique de conservation de clés de production.

Le lanceur isolé propose GET /api/admin/studio avec view=draft, preview, release ou modules et lang=fr ou es. POST attend generation et command. La révision courante et les droits sont relus dans la transaction avec écriture du journal. Les doubles HTTP ont testé publication, révocation et refus de génération obsolète. L’affichage dans le navigateur et la validation sous émulateur restent indépendants.

## Preuve et communication sur doubles

Les scénarios proof.test.ts et actions.test.ts sont inclus dans la commande de recette. Une signature interne éphémère authentifie exclusivement un événement de démonstration. Elle ne reproduit pas les signatures Stripe ou PayPal réelles. Le rapprochement exige la version du rattachement, la commande, le contexte checkout, le client, le périmètre, la devise et le montant en unités mineures. Une seconde preuve concurrente incompatible place le conflit en revue. L’accès au reçu non fiscal exige une permission documentaire distincte.

Le succès enregistre une intention de notification de démonstration si la région du produit est connue. Aucune région n’est déduite du marché. La simulation ne possède aucun transport externe. Un canal indisponible, un quota insuffisant ou un consentement absent bloque l’aperçu. Les essais ne constituent ni une intégration marchande ni une preuve d’accès aux collections réelles.

## Firestore Emulator sans port réseau

Depuis la racine, avec les dépendances npm verrouillées, Java 21 et le JAR local de Firestore Emulator 1.22.0, exécuter la commande suivante en remplaçant les deux arguments par leurs chemins locaux.

```sh
node scripts/orders-lot1/embedded-rules.mjs java /chemin/cloud-firestore-emulator-v1.22.0.jar
```

Le script contrôle le SHA-256 du JAR, utilise le routeur CloudFirestoreV1Router du moteur installé, charge firestore.rules, puis transmet des messages protobuf au projet synthétique demo-et-isolated, base etopup-fixtures. Il produit une classe JVM temporaire pour le JRE sans compilateur. Aucune écoute réseau, aucun compte administrateur et aucun accès à une base distante. Les identités sont des jetons de démonstration non signés acceptés uniquement par le moteur local. Les messages de validation du JAR nécessitent la locale anglaise. Tester en série sur une machine à mémoire limitée.

Les essais distinguent une lecture refusée d’un document absent. Ils créent les trois portefeuilles à solde nul, les relisent, refusent les crédits directs, les suppressions et les écritures intercomptes. Une opération groupée mixte doit être entièrement annulée. Des accès directs aux collections de rôles, preuves, publications, incidents et paramètres sont également refusés. La suite ne valide pas la transmission REST, la vérification de signature Firebase Auth ou les autorisations IAM. Cette interface interne est dépendante de la version du JAR.

## Incidents et autorisations temporaires

Les tests proof.test.ts et roles.test.ts utilisent les routes réelles du lanceur local avec un double de stockage. GET et POST /api/admin/incidents/{id} vérifient les refus de commande, le rattachement courant, la devise et la région du produit. La preuve de résolution provient exclusivement du stockage de test. Les trois transitions autorisées sont assign, investigate et resolve. Le journal contient l’empreinte du responsable et la version, sans texte client.

POST /api/admin/delegations/{role}/{target} est absent du serveur de production. Les rôles de test sont editor, reviewer et analyst. Les valeurs de cinq minutes pour la fraîcheur de session et d’une heure pour la durée maximale sont des paramètres de simulation. Aucune identité administrative permanente ni exception propriétaire n’est créée. Les politiques sources, leur version et l’éligibilité de la cible sont relues en transaction. La couverture ne remplace pas un test Firebase Auth avec second facteur.

## Contrôle du catalogue et du navigateur

Le lanceur de démonstration fournit POST /api/admin/catalog-draft/supply-sync et GET /api/admin/catalog-draft/supply-offer. Lecture et surveillance obligatoires, syncFixture supplémentaire pour enregistrer une génération. Le délai de 60 secondes est propre au double. Une observation ne constitue aucune garantie de région ou de prix d’achat. Les disponibilités synthétiques sont définies par SKU, le prix de vente par marché et devise. Aucun repli entre marchés.

Après le build Vite, définir ETOPUP_PLAYWRIGHT_MODULE (chemin de index.mjs de Playwright) et ETOPUP_CHROME_PATH puis exécuter node scripts/orders-lot1/admin-browser.mjs. Le test utilise un profil temporaire, intercepte les requêtes et échoue sur une origine étrangère. Les mesures comparent le titre et la largeur des indicateurs aux références HTML sur 1440, 768, 390 et 320 px pour le tableau, 1440 et 390 px pour le portefeuille. Les réponses d’agrégation sont synthétiques. Aucune mesure de charge Firestore.

## Reprise et extensions

Vérifier la branche develop, son SHA distant et le travail local non publié avant toute édition. Comparer le tableau courant à son historique. Ne pas modifier main. Vérifier les différences, les secrets et les déclencheurs avant synchronisation sans forçage. Relire le SHA distant ensuite.

Sous Node 22, lancer les commandes en série avec les dépendances locales disponibles, sans contacter de service externe.

```sh
node node_modules/typescript/bin/tsc --noEmit
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test --test-concurrency=1 'src/utils/*.test.ts' 'scripts/orders-lot1/*.test.ts' scripts/orders-lot1/finance.test.mjs
```

Compléter par le moteur embarqué décrit plus haut. Pour une reprise après interruption, rejouer la suite entière. Un journal incomplet ne permet aucune validation.

Le lanceur isolé prépare demo-sale pendant 24 heures à sa création. GET /api/admin/studio?view=modules expose les dépendances. Le POST sur /api/admin/campaigns/demo-sale accepte uniquement un objet avec target égal à demo-yes ou demo-no dans le jeu initial. GET sur la même route lit les compteurs. Les simulations sont uniques par campagne et cible. Aucune relance du lanceur ne renouvelle le quota, le consentement ou la date. Les permissions campaigns.simulate et notifications.simulate sont conjointes. audit.read est requis pour les statistiques. Les tests remplacent le stockage par un double transactionnel sérialisé.

## Surveillance et rapprochement

Dans le lanceur de démonstration, associer DEMO-BASIC à REMOTE-A chez fixture-hexz. Le coût de la source est une donnée de contrôle privée. Le prix de vente appartient au brouillon. Des valeurs explicites sont exigées avant normalisation, car l’affichage historique peut compléter un stock ou une région absente. Pour un contrôle multi-source, utiliser également DEMO-B de fixture-b. Après supply-sync, GET /api/admin/catalog-draft/supply-monitor?revision=1 avec la révision courante fournit la génération, les incidents actifs et les rétablissements. Quand stale est vrai, aucune santé courante ni reprise ne doit être déduite des incidents conservés.

Le scénario de finance.test.mjs réutilise les fonctions transactionnelles historiques avec stockage et calcul de conversion synthétiques. Il contrôle le passage des écritures au rapport, la confidentialité CSV et la détection d’une permutation. Il ne valide aucun taux commercial, virement ni remboursement réel.

## Exécution reproductible sur develop

Avec Node 22, exécuter depuis la racine du dépôt la commande suivante en indiquant Java 21 et le JAR local vérifié.

```sh
node scripts/orders-lot1/verify-local.mjs java /chemin/cloud-firestore-emulator-v1.22.0.jar
```

Le journal affiche le SHA initial et une empreinte des sources et scripts, puis les résultats TypeScript, lint, tests applicatifs et moteur des règles. Seule la phase complete démontre que ces quatre étapes ont abouti sur les mêmes sources. Un état dirty indique des modifications locales. Comparer séparément le SHA distant et rejouer les contrôles après modification. Le build, Chrome et le transport TCP restent des étapes séparées.

### Récupération expérimentale A1

owner-recovery.test.ts génère en mémoire deux paires de clés Ed25519 temporaires. La simulation lie une demande de cinq minutes à une identité synthétique déjà enregistrée, une version et un compteur de récupération. Une demande remplacée, expirée, annulée ou utilisée devient invalide. Seul un verrou de connexion simulé peut être levé. Aucune route, clé persistante, identité Firebase, attribution de rôle ou session réelle. Le choix de deux signatures et le délai sont des hypothèses techniques à revalider avant toute intégration.

### Dépôts manuels

Dans verify-local.mjs, finance.test.mjs exécute le corps de approveClientDepositAtomic sur un double avec reprise sur conflit. Vérifier une seule écriture de crédit pour deux approbations, les trois devises, la création de portefeuille et le refus des fiches obsolètes ou des montants incohérents. Le double ne vérifie ni les droits administratifs ni la réception des fonds.

Indépendamment, embedded-rules.mjs reproduit la forme historique sans kind sur la base nommée. La demande en attente peut être créée et relue par son auteur. Le moteur refuse notamment le crédit groupé, le rejeu, la modification du statut par le client, la suppression et la lecture par un tiers. Ces scénarios ne fixent aucun tarif.

### Simulation différée E4

Sur une campagne neuve dans le lanceur isolé, POST /api/admin/campaigns/demo-sale/deferred avec uniquement {"target":"demo-yes"}. Garder la requête ouverte. Après une seconde, le serveur vérifie à nouveau le jeton, les droits, la révision des modules, le périmètre, l’offre, le consentement et le quota. L’attente a lieu hors transaction. Huit places par instance, réponse 429 au-delà. Le délai et la tolérance de cinq secondes sont propres à la démonstration.

GET /api/admin/campaigns/demo-sale permet de vérifier les compteurs avec audit.read. La route immédiate et la route différée partagent la même clé par cible. Une cible initialement inéligible est refusée avant attente (409). Un retrait du consentement pendant l’attente produit suppressed sans aperçu ni débit. Les essais de campaign.test.ts combinent une horloge contrôlée et des minuteries réelles sur HTTP en mémoire. Aucune reprise après arrêt du processus, aucun envoi ni traitement des commandes par cette route.

### Coupon et commande portefeuille E3

Sous Node 22, exécuter `node --import tsx scripts/orders-lot1/coupon-local.ts` à la racine. Le lanceur utilise Express en mémoire, la campagne demo-sale et deux doubles de stockage séparés. La définition du coupon de démonstration est copiée dans le second via savePromoCodeAdmin. La simulation ne met jamais à jour un catalogue partagé.

Le corps de createClientOrderAtomic relit le coupon et débite le portefeuille synthétique. Le catalogue et le profil sont déjà normalisés. Le résultat attendu pour DEMO est une remise de 1,25 USD, un total de 11,25 et un solde final de 38,75. La deuxième tentative conserve une utilisation. Les tests de campaign.test.ts rejouent aussi le dernier usage avec deux références différentes.

Les vérifications directes de promoCodes dans embedded-rules.mjs portent sur les lectures anonymes, non vérifiées et vérifiées, le refus de création par un client et l’annulation du lot mixte. Aucune preuve d’achat complet sous règles ni de synchronisation en production.

### Connecteurs de paiement simulés E2

Sous Node 22, depuis la racine, utiliser chaque fois une nouvelle commande synthétique de 12,00 unités.

```sh
node scripts/orders-lot1/payments-local.ts stripe-double USD
node scripts/orders-lot1/payments-local.ts paypal-double USD
node scripts/orders-lot1/payments-local.ts mobile-double HTG
node scripts/orders-lot1/payments-local.ts bank-double DOP
node scripts/orders-lot1/payments-local.ts bank-double DOP 1199
```

Le dernier argument est le plafond en centièmes, fixé à 1200 par défaut. Les quatre premiers cas produisent confirmed puis replay et un seul reçu privé non fiscal. Le dernier renvoie limit-refused. Les profils de paymentDoubles permettent de désactiver une source et de restreindre son périmètre et sa devise. Les clés temporaires sont distinctes et absentes des profils. Aucune adresse réseau configurable.

Stripe et mobile utilisent des centièmes, PayPal et banque une chaîne décimale à deux chiffres après le point. Ces formats, les états et les signatures internes servent uniquement aux doubles. Les devises testées ne constituent pas une déclaration d’éligibilité marchande. Les refus Firestore directs sont distincts de la validation des reçus sur double. Aucun branchement à Starter, transfert, webhook ou appel prestataire.

### Fiche et reçu C2

Rejouer admin-browser.mjs après le build Vite avec les deux variables décrites plus haut. Pour examiner les huit rendus, ETOPUP_CAPTURE_DIR peut désigner un répertoire temporaire existant hors du dépôt. Le test utilise la fiche issue du double transactionnel de proof-fixture.ts. Il attend cinq étapes datées et un reçu non fiscal, puis retire le droit documentaire et enfin le droit de consulter la commande. Les règles directes et Express sont vérifiés séparément.

Dans le lanceur develop-orders.ts sur émulateurs neufs, ajouter --receipt-demo pour préparer DEMO-02 avec une preuve et le droit documentaire du seul lecteur de démonstration. Rechercher DEMO-02, ouvrir la fiche et utiliser Actualiser la fiche. Les droits sont relus sur chaque demande. Aucun abonnement permanent. Le détail lit la politique et la projection, puis le rattachement, au plus deux étapes de suivi et au plus un reçu, soit six documents au maximum. Les anciennes projections sans date de confirmation nécessitent une nouvelle simulation sur données vierges.

Le 12 décembre 2026, recette avec Node 22, Auth Emulator de firebase-tools 15.0.0 et Firestore Emulator 1.22.0 sur la base par défaut de demo-orders-lot1, règles du dépôt inchangées. Démarrer les deux émulateurs neufs sur la boucle locale avant chaque commande, avec les variables Auth et Firestore du lanceur et les chemins Chromium et Playwright pour la seconde.

```sh
node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/develop-orders.ts --validate
# Arrêter puis redémarrer les émulateurs vierges.
node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/smoke-admin.mjs
```

La première commande refuse une livraison sans étape de traitement, vérifie le rejeu concurrent, le retrait du droit documentaire et les refus HTTP 403 sur les deux étapes privées. La seconde prépare le reçu avec --receipt-demo et ouvre DEMO-02 dans Chromium. Attendre les cinq dates de l’historique et la date du reçu. Le suivi reste une observation interne sans route d’écriture. La saisie OCR est testée séparément par scan-browser.mjs.

Les références approuvées couvrent le tableau de bord et e-Wallet. Aucune maquette spécifique de reçu. Les huit captures conservent le cadre et les cartes existantes. La référence longue se répartit sur plusieurs lignes et les cartes passent sur une colonne à 390 et 320 px. L’alignement du titre est comparé au prototype du tableau de bord. Aucune modification des couleurs, des thèmes ou de la navigation principale.

### Saisie OCR de commande

Sous Node 22, verify-local.mjs inclut scan.test.ts. Pour le parcours Chromium, définir ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH comme pour admin-browser.mjs, puis exécuter `node scripts/orders-lot1/scan-browser.mjs`. Le composant SupplierScanModal, le parseur et la fonction qui remplit le formulaire sont ceux de l’application. Les réponses de session et du modèle sont synthétiques. Le transport Express reste en mémoire et les requêtes étrangères sont refusées.

Après annulation, vérifier que la capture suivante attend une action explicite. Les choix de correction manuelle et de confirmation de la capture ne confirment jamais le paiement du client. Le formulaire repasse en attente et efface la référence de paiement. Un code absent ne doit pas être remplacé par le code du brouillon précédent. Aucun enregistrement de commande, aucune création de carte ou livraison pendant ce test.

Le test API contrôle quatre requêtes par minute et 150 par période de 24 heures par UID avec une horloge simulée. Ces compteurs restent locaux à une instance. La signature PNG ou JPEG est contrôlée sans garantir le décodage complet de l’image. Aucun secret Gemini ou compte fournisseur nécessaire.

## C3 — rappel et approbation du 12 décembre 2026

Depuis la racine sous Node 22, exécuter séparément les deux scénarios. Le transport Express et les identités sont en mémoire, sans écoute HTTP ni fournisseur. Chaque invocation repart de données vierges.

```sh
node --import tsx scripts/orders-lot1/incident-local.ts
node --import tsx scripts/orders-lot1/refund-local.ts
```

Le premier scénario crée un conflit, affecte le dossier et attend une minute. L’action remind contrôle l’affectation, la version, le périmètre, les deux permissions, le canal, la langue, le consentement et le quota. Elle conserve l’état de l’incident. La répétition ne consomme rien. Le lanceur doit rester actif. Aucun service permanent.

Le second affiche l’instantané de la ligne synthétique de 12 USD et attend la saisie. Entrée laisse la demande sans décision. REJETER indique des pièces insuffisantes. APPROUVER simule un accord distinct puis une réponse incertaine et sa confirmation par le double. Les trois identités et le second facteur sont fictifs. La fenêtre de cinq minutes et le plafond intégral servent au test uniquement. Le routeur de remboursement est réservé à ce scénario et aux tests. Aucun crédit de portefeuille, aucune écriture dans le registre historique.

Rejouer verify-local.mjs pour les refus et la concurrence. refund.test.ts vérifie aussi la libération après échec confirmé, la révocation, le litige, la limite, les références et l’expiration. Un conflit de preuve bloque les demandes concernées sans modifier les justificatifs initiaux. La résolution d’un incident ne libère pas ce blocage. Les lectures et créations directes des nouvelles collections sont refusées par le moteur Firestore embarqué. Le test du moteur ne prouve pas la concurrence des transactions sur TCP.

## A1 — contrôle intégré du 12 décembre 2026

Utiliser Node 22, Java 21, Auth Emulator de firebase-tools 15.0.0 et Firestore Emulator 1.22.0 avec les règles du dépôt sur la base par défaut de demo-orders-lot1. Démarrer des émulateurs locaux vierges pour chaque scénario, sans import ni export. Les deux lanceurs créent leurs propres comptes synthétiques. Ne jamais conserver les journaux du simulateur de second facteur.

```sh
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export GCLOUD_PROJECT=demo-orders-lot1 GOOGLE_CLOUD_PROJECT=demo-orders-lot1
node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/roles-emulator.ts
# Arrêter les deux émulateurs et les redémarrer vierges.
node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/owner-emulator.ts
```

Le premier parcours utilise le second facteur téléphonique fictif d’Auth Emulator sans SMS externe. Pour editor, analyst et reviewer, attendre 200 et 409 en concurrence, accès limité à un seul module, refus de publication et d’export, perte du droit après changement de marché ou révocation et journal privé inaccessible par REST.

Le second vérifie les signatures éphémères dans le premier processus puis enregistre la décision en attente. Un processus distinct réclame la décision en transaction, révoque les sessions locales et vérifie la date de révocation avant de lever le verrou. Une seconde revendication est refusée. Après une interruption au stade de révocation, le verrou reste fermé. Aucune reprise automatique dans cet état. Le jeton précédent doit échouer avec 401. La nouvelle session doit obtenir 200 sur l’aperçu et les statistiques et 403 sur la publication. La décision survit au changement de processus dans le même émulateur. Aucun redémarrage avec export de données, aucun gestionnaire de clés ni compte réel n’est testé.

## A2 — journal et surveillance du 12 décembre 2026

Rejouer roles-emulator.ts puis develop-orders.ts --validate avec la préparation A1 et des émulateurs vierges pour chaque commande. La suite verify-local.mjs complète cette recette avec les contrôles de concurrence et de suspension pendant l’attente. Les routes ci-dessous font partie du lanceur local uniquement.

- GET /api/admin/audit/events exige audit.read. La politique du lecteur fixe entité, marché, région et devise. Les événements sont triés par date puis identifiant décroissants, avec 26 lectures d’événements au maximum pour 25 résultats et une lecture de politique. Utiliser next comme paramètre cursor. Une nouvelle session serveur invalide les curseurs chiffrés. Les identifiants sont pseudonymisés et aucun texte libre n’est affiché.
- GET /api/admin/audit/monitor exige monitoring.read. Une valeur state nulle signifie que la mesure est indisponible. Sinon, active compte les nouveaux conflits non résolus, updated date la dernière modification et suspended concerne seulement les campagnes différées simulées. Lire à nouveau après résolution pour obtenir review.
- POST /api/admin/audit/resume exige aussi automation.resume, second facteur, authentification et lecture de contrôle datant de moins de cinq minutes dans la simulation. Transmettre version, review, confirm à vrai et reason égal à review-complete. La transaction contrôle à nouveau le compteur et la version. Le lecteur du lanceur ordinaire ne possède pas le droit de reprise. Le scénario roles-emulator.ts exerce ce droit sur compte fictif.
- La fiche crée une trace receipt.read au moment de remettre le reçu autorisé, dans la même transaction que les lectures. Elle ne prouve pas l’affichage effectif sur l’écran. Les contrôles REST directs portent sur la politique, l’état et le journal. Les événements antérieurs à cette projection ne sont pas importés.

## F3 — agrégats et recherche du 12 décembre 2026

Avec Java 21 et Firestore Emulator 1.22.0, démarrer une base par défaut vierge sur 127.0.0.1, port 8080, projet demo-orders-lot1, règles du dépôt inchangées. Sous Node 22, utiliser la commande suivante depuis la racine.

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --require ./scripts/orders-lot1/loopback-only.cjs --import tsx scripts/orders-lot1/metrics-emulator.ts
```

Le lanceur crée exclusivement des données synthétiques. Les requêtes de référence via le SDK Admin local reprennent les filtres du composant. Contrôler 401, 801 et 1 201 commandes DOP, 1 HTG et 0 USD selon la période testée, deux cartes actives et les soldes 0,30 DOP, 200 HTG et 0 USD. Le compte synthétique ordinaire peut compter ses cartes et lire son propre solde filtré. Il ne peut pas compter les commandes administratives ou les cartes d’autrui ni totaliser les soldes de tous les clients. Les [deux candidats d’index](ADMIN_METRICS_INDEXES.json) restent hors configuration de déploiement.

Après le build, rejouer admin-browser.mjs avec Chromium et Playwright locaux. ETOPUP_CAPTURE_DIR permet de vérifier les huit captures dashboard dans les deux thèmes. La recherche accepte plusieurs mots dans un ordre quelconque et ignore les accents. Entrée n’ouvre que le résultat unique. Le test de réponse tardive résout une ancienne demande après un refus et vérifie que le refus reste affiché. Les scénarios de navigation historique utilisent un double de l’espace marchand. Ils ne valident pas F1, F2 ou F4.

## Parcours historiques F1, F2 et F4

Après le build Vite, sous Node 22.24 avec ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH comme pour admin-browser, lancer `node scripts/orders-lot1/legacy-browser.mjs`. ETOPUP_CAPTURE_DIR peut pointer sur un répertoire temporaire existant. Le test charge main.tsx, App et les composants historiques avec les CSS compilées. Les identités, la liste des comptes, les données et les services sont remplacés dans le faisceau de test. Seul le contrôle de session rejoint Express sur la boucle locale avec vérificateur synthétique. Les autres requêtes non prévues sont bloquées.

Contrôler les huit outils en clair et sombre à 320, 390, 768 et 1 440 px, puis les cinq liens directs. Vérifier la conservation du brouillon après renouvellement, son retrait après refus et la déconnexion. À 320, 390, 768, 1 024 et 1 440 px, vérifier le refus marchand, la boutique jusqu’au formulaire invité avec paiement indisponible, puis le passage de l’historique à la saisie. Aucun envoi. La suite verify-local inclut session.test.ts pour les réponses 204, 401, 403 et 503 sans cache.

## Menus, médias et thèmes M2 et M3

Avec le serveur de démonstration develop-orders, une base locale vierge et une session synthétique autorisée ouverte depuis /admin#orders, ouvrir dans un autre onglet le chemin `/?mode=client&studio=preview` sur la même origine 127.0.0.1. Sélectionner Offres, ouvrir la bibliothèque, changer le thème, choisir le logo, la cible et les deux alternatives textuelles. Enregistrer le brouillon. Le chemin `/?mode=client&studio=release` exige le droit de publication et une version locale déjà publiée. Sans version, le message d’indisponibilité est attendu. Aucune publication depuis l’éditeur. Le mode client persiste dans cet onglet.

Pour reproduire sans compte, construire avec Vite puis exécuter `node scripts/orders-lot1/legacy-browser.mjs` avec les variables Chromium décrites plus haut. Le scénario studio-browser utilise le routeur Express de démonstration sur la boucle locale et des doubles pour le jeton et le stockage. Il active le mode de démonstration dans le seul faisceau de test pour la page studio. L’édition 1 reste claire, le brouillon 2 inverse la priorité du menu et des catégories, puis le brouillon 3 ajoute une bannière bilingue et rétablit le thème clair. Contrôler les rendus avec ETOPUP_CAPTURE_DIR hors dépôt. Le test studio.test.ts couvre aussi les conflits de génération, le retrait des droits, la liste privée de médias et le refus des destinations étrangères au catalogue.

## Audit A4 — décisions manuelles, moteur local et chargement du catalogue

Sous Node 22.24 et Java 21, reprendre verify-local.mjs avec le JAR 1.22.0 vérifié. Pour isoler les étapes depuis la racine, utiliser les commandes suivantes avec le chemin local du JAR.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs --test scripts/orders-lot1/finance.test.mjs
node scripts/orders-lot1/embedded-rules.mjs java "$JAR"
node scripts/orders-lot1/embedded-rules.mjs java "$JAR" --synthetic-operator
```

La première commande exécute les fonctions historiques sur un double transactionnel. Vérifier la concurrence, le refus des décisions obsolètes, le rapprochement avec clientLedger/{orderId}, les soldes au centime en USD, HTG et DOP et l’absence de mutation après refus. La comparaison des dates utilise la précision à la milliseconde de la fiche historique.

La deuxième utilise les règles versionnées sans modification. La troisième rejoue la base et ajoute 48 contrôles sur une copie temporaire dont seules les adresses autorisées de isAdmin sont remplacées par une adresse de test. Le programme détruit cette copie après exécution. Chaque lot issu de la fonction d’approbation comprend portefeuille, journal, dépôt et notification. Le moteur doit refuser le propriétaire sans privilège, le compte non vérifié, la notification invalide, le rejeu et la suppression du journal. Vérifier le succès de l’opérateur fictif, les lectures du titulaire et les refus croisés. Le résultat supplémentaire ne compte pas deux fois la base. Ce test de lots V1 ne couvre ni la connexion Firebase réelle ni une transaction SDK complète.

Après le build, legacy-browser.mjs mesure les appels cumulés du chargeur de boutique sur Clients → Commande → Clients → Commande. Résultat attendu 1, 1, 2, 2. Les données proviennent de doubles.

## A4 — transactions du SDK client, dépôts, remboursements et fidélité

Depuis la racine, Node 22.24, Java 21 et JAR Firestore Emulator 1.22.0 contrôlé par empreinte. Exécuter séparément les commandes suivantes, sans proxy sur la boucle locale.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR"
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --loyalty
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --loyalty-trial
node scripts/orders-lot1/embedded-rules.mjs java "$JAR" --loyalty-trial
```

Le lanceur démarre une instance locale vierge sur 127.0.0.1, projet demo-finance-audit, base par défaut. Les identités du SDK sont simulées. Le SDK Admin prépare les données fictives et vérifie le nombre d’écritures du journal. Les décisions utilisent les fonctions de clientFirestore.ts avec le SDK client. Aucun compte réel, fournisseur ou paiement. Le répertoire temporaire est supprimé à la fin.

- Sans option, seule la liste administrative de la copie locale est synthétique. Contrôler les six résultats dépôt et remboursement, dont approbations concurrentes, refus et notifications. Les commandes sont préchargées avec le débit d’origine.
- Avec --loyalty, les règles sont identiques au dépôt. Un code 2 indique les conversions bloquées par la limite d’expressions avec absence de mutation vérifiée. Ne pas compter ces cas comme réussis. Toute autre erreur doit être étudiée séparément.
- Avec --loyalty-trial, le générateur expérimental réordonne la branche fidélité du profil, lie les documents dans trois fonctions et utilise la division décimale pour le plafond. Il conserve le taux et la tolérance. Sur 100 points par unité, attendre 0,50 et 1 unité pour 50 et 100 points. Vérifier les refus croisés et le taux excessif, la concurrence et le lien unique entre profil, portefeuille et journal.
- La dernière commande rejoue les 185 contrôles sur la variante locale. Leur réussite ne garantit pas l’équivalence de toutes les opérations. Vérifier aussi le premier achat et le crédit du parrain avant tout arbitrage. Le fichier firestore.rules ne doit pas être remplacé par cette expérience.

### Cache hors ligne après build

Avec Node 22 et les variables ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH des autres tests navigateur, exécuter depuis la racine sans secrets ni configuration de production injectée.

```sh
node node_modules/vite/bin/vite.js build
node scripts/orders-lot1/pwa-browser.mjs
```

Le test mesure les scripts de l’entrée et les préchargements, vérifie le plafond de 500 000 octets par fichier JS et installe le worker depuis une page vide sur 127.0.0.1. Chromium passe hors ligne et le serveur ferme avant le démarrage de l’application. Les empreintes SHA-256 des ressources servies sont comparées à dist. Le test décode les icônes, ouvre la boutique et la connexion admin et vérifie l’exclusion de la navigation API. Aucun achat, dépôt ou accès authentifié. La première installation nécessite le réseau. Les polices externes, les installations natives et la mise à jour depuis une ancienne version restent hors périmètre.

### Profils, commande nouvelle et reprise du reçu

Sous Node 22, avec le même JAR 1.22.0 et les proxys désactivés, exécuter séparément les commandes suivantes.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --profiles
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --profiles-trial
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --checkout
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --checkout-trial
```

Les profils fictifs couvrent préférences, activation et retrait du PIN, rattachement d’un parrain, demande de suppression et reprise d’un reçu préchargé. Si le rattachement réussit, le remplacement par un autre code est testé. Le crédit du parrain reste distinct. La variante temporaire évalue d’abord les listes de champs autorisés dans cinq branches du profil. Elle ne modifie aucun fichier de règles du dépôt.

Les deux scénarios checkout comparent les règles originales et la variante fidélité. Ils confirment que la lecture directe de la commande absente reste interdite. Le service interroge le serveur sur le propriétaire et deux bornes inclusives identiques sur l’identifiant, avec une limite de un. Deux identifiants voisins sont préchargés. Une commande trouvée est relue dans la transaction avant de restituer le reçu. La requête de recherche est extérieure à l’instantané transactionnel et s’exécute à chaque tentative. Les protections contre un second débit reposent aussi sur le journal immuable, la vérification de l’absence de commande par les règles et la transaction du portefeuille.

Les tests vérifient les refus pour un autre compte, une quantité fractionnaire, un prix périmé et un solde insuffisant. Le panier valide de 2 unités sur un solde de 9 atteint ensuite l’écriture. Le code 2 signale la limite des 1 000 expressions après contrôle du profil et du portefeuille inchangés et de l’absence de commande, de débit et de notification. Ce résultat ne valide pas l’achat. Aucun appel de livraison. La concurrence est couverte sur doubles dans campaign.test.ts. Les index physiques et la concurrence sur un achat abouti restent à vérifier.

### STR-01 — découverte administrative et vérification manuelle

Sous Node 22, depuis la racine, sans clé réelle. Le client Stripe et le stockage sont des doubles en mémoire.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test src/utils/stripeTopup.test.ts
```

Le test de découverte exerce les routes transactions et overview. Il couvre le refus sans autorisation, la lecture au-delà de la quarantième session, le curseur répété, la page vide, une interruption après import partiel et les plafonds de trois pages et de 40 tentatives d’écriture. La liste initiale du stockage porte sur 80 transactions avant filtrage par mode. Les identifiants de paiement vides ne servent pas au dédoublonnage. L’adresse de l’invité ne sert jamais de clé de rapprochement. La protection persistante contre l’écrasement repose sur la précondition de création du document. Aucun historique complet ni unicité globale des paiements entre plusieurs actualisations ne sont démontrés.

La vérification manuelle refuse une référence mal formée, un mode ou une session incompatibles, une intention de paiement différente et une sauvegarde non confirmée. Le test vérifie qu’aucune commande ni écriture de crédit n’est produite par la découverte.

### GUE-01 — retour de paiement dans le navigateur de départ

Rejouer la commande Stripe de STR-01 puis legacy-browser.mjs après le build. Le premier test utilise le transport HTTP en mémoire, le second des réponses de statut simulées. Le navigateur ne contacte aucun prestataire. Le contrôle de réception du cookie sur le domaine HTTPS cible reste à faire.

Le cookie HttpOnly, Secure et SameSite=Lax est limité à /api/stripe/return-status et valable une heure. La signature est liée à la session, à la référence, au parcours, au mode et à l’échéance. Une clé dérivée en mémoire par HKDF sépare cet usage de la clé Stripe existante. Sa rotation invalide les preuves en cours. Aucune nouvelle variable de configuration. Les anciennes sessions, les cookies supprimés ou bloqués et les liens ouverts ailleurs peuvent afficher un statut indisponible.

Les essais couvrent les preuves absentes, modifiées, dupliquées, expirées et associées à une autre session ou un autre mode. Vérifier aussi le statut non payé, expiré et payé en attente de contrôle, les réponses non mises en cache et l’absence d’écriture, de crédit ou de livraison. Le test du bandeau vérifie que le texte de la référence présent dans l’URL ne suffit pas pour l’afficher, puis exerce l’actualisation et la fermeture. Le retour ne fournit aucun historique de commandes.

### GUE-01 et STR-02 — test HTTPS local

Avec Node 22, OpenSSL et les variables ETOPUP_PLAYWRIGHT_MODULE et ETOPUP_CHROME_PATH des autres tests navigateur, exécuter depuis la racine sans identifiants réels.

```sh
node scripts/orders-lot1/checkout-https.mjs
```

Le serveur écoute sur 127.0.0.1 avec un certificat éphémère créé en mémoire. Seuls les contextes de test acceptent ce certificat et le navigateur bloque les requêtes hors de cette origine. Le routeur Express utilise un catalogue synthétique et un double de session. Deux commandes du même invité doivent produire deux cookies Secure, HttpOnly, SameSite=Lax limités à la lecture du statut. Contrôler que le lien copié dans un autre contexte, la référence mélangée et le cookie supprimé n’entraînent aucune lecture supplémentaire. Aucun paiement externe ni retour depuis un prestataire réel.

Rejouer aussi les tests de STR-01. APP_URL attend une origine HTTPS sans chemin, paramètres ni identifiants. En son absence ou avec MY_APP_URL, le navigateur doit présenter une origine correspondant à l’hôte et au protocole de la requête. HTTP est réservé à la boucle locale. Un proxy doit préserver l’hôte attendu et le protocole HTTPS. Le comportement du domaine cible reste à vérifier.

### A4 — audit local avec opérations financières

Sous Node 22 et Java 21, depuis la racine de develop, reprendre le JAR vérifié 1.22.0 et les dépendances locales. Utiliser la boucle locale sans proxy. Exécuter une seule vérification à la fois.

```sh
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit
```

Le mode standard conserve son périmètre. Après les contrôles de base, le mode audit enchaîne les dépôts et remboursements avec opérateur fictif, puis la fidélité, les profils et la première commande avec les règles originales. Aucune variante expérimentale ne compte. Chaque phase financière produit une ligne JSON. Les scénarios suivants continuent après un refus si les sources restent stables. Comparer base, source et dirty au début et à la fin. L’empreinte trie les chemins pour rester comparable avant et après ajout à Git.

- Code 0 si tous ces contrôles passent. Les parcours navigateur et la validation finale AI Studio restent distincts.
- Code 2 si seuls des refus connus à la limite des expressions subsistent avec absence de mutation vérifiée.
- Code 1 en cas d’erreur inattendue, de preuve manquante, dupliquée ou incohérente, ou de modification détectée des sources. Rejouer la phase isolément.

Pour le parrainage, distinguer le contrôle SDK du droit de lecture (code lisible, profil tiers refusé) et les tests sur double transactionnel dans campaign.test.ts (seuil après réduction, rejeu concurrent, parrain absent). Aucun de ces tests ne prouve le crédit complet du parrain avec les règles originales.

### STR-03 — concurrence des validations manuelles Starter

Rejouer `node scripts/orders-lot1/finance-emulator.mjs java "$JAR"` sans option, ou la recette complète avec --audit. Le test charge l’adaptateur REST en mémoire, remplace son transport par une requête limitée à l’émulateur local sans redirection et utilise un opérateur fictif. Les libellés de mode sont des champs de fixtures. Aucun client Stripe ni HEXZ n’est instancié par ce scénario.

Pour chaque devise, intercaler une mise à jour du solde de 9 à 13 entre la lecture et le commit du crédit de 2. Attendre un conflit sans écriture de journal, de notification ni de statut. Après nouvelle lecture et décision manuelle, le solde doit être 15 et le journal doit partir de 13. Vérifier ensuite qu’un rejet obsolète laisse la transaction approuvée et qu’une approbation obsolète après rejet ne produit aucun crédit. Une ligne PASS manual conflict par devise est obligatoire.

Les tests stripe-version.test.ts contrôlent sur double la précision de la version serveur, l’absence de version, la discordance de référence et le refus de création d’une commande produit sur conflit. stripeTopup.test.ts vérifie HTTP 409 pour vérification, approbation et rejet. La protection s’arrête au commit Firestore. Ne jamais relancer automatiquement un traitement externe en cas de conflit.

### STR-04 et STR-05 — mode actif et création produit

Avec les doubles HTTP de stripeTopup.test.ts, contrôler les refus d’approbation et de rejet pour identifiant non conforme (400), document ou mode divergent (409) et configuration incohérente (503). Une session déjà finalisée conserve son état lors d’une nouvelle vérification. Vérifier ensuite que la décision légitime reste possible sur un paiement vérifié du mode actif.

La commande finance-emulator.mjs sans option comprend aussi deux parcours produit par devise avec opérateur fictif. L’adaptateur REST utilise exclusivement la boucle locale et une transaction synthétique vérifiée, sans client de paiement ni fournisseur. Attendre une commande payée en attente de livraison, une notification uniquement pour le client connecté, aucun mouvement du portefeuille et un refus du rejeu. En cas de refus Firestore 403 pour dépassement des expressions à la création, vérifier que la transaction est identique, que la commande et la notification sont absentes et que le solde est inchangé. Seul ce refus vérifié produit BLOCKED et le code 2. Les autres erreurs font échouer la recette. Ne pas déduire une livraison de la réussite du retour navigateur.

### STR-05 et STR-06 — diagnostic des limites de validation

Comparer séparément la recette standard et la variante avec opérateur fictif sur Firestore Emulator 1.22.0.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR"
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --stripe-trial
```

La seconde commande lie une fois les documents avant et après dans la seule condition de mise à jour de stripeTransactions, sur une copie temporaire. Le test de structure vérifie que toutes les comparaisons restent présentes. La variante ne modifie ni la création des commandes ni la règle du dépôt. Elle n’est pas admissible dans --audit. Une réussite locale ne prouve ni l’équivalence générale ni la livraison.

Par devise, vérifier deux refus d’accès sans dépassement (propriétaire et opérateur non vérifié). Puis tester six modifications invalides par opérateur fictif (propriétaire, flux, mode, indicateur de mode réel, statut et champ inconnu). Relire le document complet après chaque refus. Un dépassement de limite rend le groupe Stripe fields non concluant et entraîne le code 2. Pour une écriture refusée avec le diagnostic précis des 1 000 expressions, le routeur manuel répond HTTP 422 avec FIRESTORE_RULE_LIMIT sans exposer le message interne. Contrôler le paiement et la livraison avant toute autre décision. Un conflit de version conserve HTTP 409.

### STR-07 — reprise d’un paiement connecté

Avec Node 22, lancer depuis la racine la recette sur doubles HTTP locaux.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test src/utils/stripeTopup.test.ts scripts/orders-lot1/stripe-version.test.ts
```

Réutiliser la même clé valide pour le portefeuille et, séparément, pour une commande produit. Une session ouverte et impayée, conforme au devis et au propriétaire, rend la même référence avec une nouvelle preuve de retour. Vérifier le refus 409 si le montant, le destinataire ou les métadonnées divergent, ainsi que pour une session terminée. Une lecture impossible doit donner 503 sans nouvelle session. En cas de conflit de création, la réponse ne doit jamais présenter comme enregistrée une session dont l’écriture a échoué.

Avec --audit, la recette Stripe vérifie aussi dans chaque devise la recherche REST limitée à un résultat avec propriétaire et bornes identiques sur le nom du document. Tester document présent, absent et accès refusé. Utiliser --audit-named pour la base nommée locale. Ne pas extrapoler au parcours invité. Les formulaires connectés conservent en mémoire une clé par demande en attente. Tester la réutilisation après erreur et le renouvellement après redirection, changement de compte ou de contenu. Le rechargement de page efface cette mémoire. Deux demandes simultanées avant enregistrement dépendent aussi de l’idempotence du prestataire, non exercée ici.

### STR-08 — concordance du paiement et destinataire

Depuis la racine, sous Node 22, exécuter les doubles locaux et les tests de sérialisation.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test src/utils/stripeTopup.test.ts scripts/orders-lot1/checkout-evidence.test.ts
```

Comparer la session et la transaction avant le passage à VERIFIE_STRIPE. Huit écarts portefeuille et huit écarts produit doivent donner HTTP 409 sans modification du document préchargé. Une session ancienne dont les métadonnées requises manquent doit rester en revue manuelle. Ne pas compléter une preuve absente par une valeur par défaut.

Pour les produits, contrôler le schéma du catalogue, les choix autorisés, les champs obligatoires et la longueur après encodage JSON. Vérifier les limites 400 et 401 caractères avec échappement. Le serveur refuse les données trop longues avant toute création de session, sur les deux parcours. Avant une livraison automatique simulée, tester une destination incomplète, absente, invalide ou incompatible avec le catalogue. Le double fournisseur doit rester à zéro appel dans les quatre cas. Conserver les tests positifs, dont la validation manuelle en simulation.

### O-09 — Destinataire du portefeuille

Dans `campaign.test.ts`, présenter un catalogue actualisé après le devis. Refuser les champs manquants, inattendus, trop courts ou trop longs et les choix hors liste. Comparer tous les documents avant et après refus, coupon et solde compris. Accepter 400 caractères après encodage JSON et refuser 401. Après retrait du produit, reprendre avec les mêmes valeurs dans un ordre différent puis refuser une valeur dont les 160 premiers caractères coïncident.

Sur émulateur, `finance-emulator.mjs --checkout` (arguments Java et JAR avant le drapeau) vérifie aussi le refus INVALID_TARGET avant écriture dans les trois devises. Une expérience locale sans les champs facultatifs vides de livraison, destination, message et remboursement n’a pas levé O-07. Variante écartée. Aucune règle modifiée.

### O-10 — Livraison manuelle et remboursement

Exécuter `node scripts/orders-lot1/finance-emulator.mjs java "$JAR"` sur la base locale par défaut. Le rapport doit inclure une ligne `PASS manual delivery` par devise. La commande payée préchargée doit refuser la livraison pendant une demande de remboursement puis après approbation, y compris depuis le formulaire ouvert avant la demande. Vérifier la commande et le nombre de notifications.

Sur une seconde commande avec demande rejetée, refuser un autre utilisateur, une liste de codes divergente et un code de 401 caractères. Deux enregistrements simultanés de la même version doivent donner un succès, un refus pour commande modifiée et une seule notification. Conserver les deux codes lors du changement de statut. Une correction explicite de 400 caractères doit rester entière dans les deux champs. Vérifier le solde final. Ces contrôles portent sur le service historique et un opérateur fictif. Ils ne valident ni la livraison fournisseur ni une nouvelle autorisation Firestore.

### O-11 — Reprise et synchronisation de livraison

Sous Node 22, exécuter `node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test scripts/orders-lot1/order-delivery.test.ts`. Les routes utilisent des doubles REST et fournisseur. Vérifier les deux formes de référence, les réponses étrangères, la quantité et la destination, le produit du catalogue, la version relue avant création et la précondition de version au commit. Vérifier aussi la livraison manuelle, la clé stable sans troncature et le refus des requêtes simultanées dans une même instance.

Une réponse incertaine ne prouve ni un échec ni une livraison. Vérifier la référence avant toute reprise. Le contrôle en mémoire ne coordonne pas des instances distinctes. Ne pas déduire du test une garantie fournisseur ou une protection contre un remboursement entre la dernière lecture et la demande externe.

### STR-06 — Évaluation conditionnelle dans la copie temporaire

Depuis la racine, sous Node 22 avec le JAR vérifié de Firestore Emulator 1.22.0 et Java 21, comparer ces trois commandes à la recette de référence.

```sh
node scripts/orders-lot1/embedded-rules.mjs java "$JAR" --stripe-guard-trial
node scripts/orders-lot1/embedded-rules.mjs java "$JAR" --stripe-guard-operator-trial
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --stripe-guard-trial
```

Le premier contrôle reprend les 185 cas embarqués. Le second ajoute les 48 cas avec opérateur fictif. Le troisième doit afficher `PASS trial only`, puis les 24 groupes avec opérateur fictif, dont six créations produit et trois groupes de six refus de champs. Après chaque refus, vérifier le document intégral. Un dépassement de limite ne vaut jamais refus confirmé.

La variante part de `--stripe-trial`. Lors d’une mise à jour, les contrôles du rôle, de l’identité et des horodatages précèdent la validation du document. Dans le validateur commun à la création et à la mise à jour, les clés et le statut conditionnent la suite. Deux expressions conditionnelles renvoient faux si ces contrôles échouent. Le test de structure annule les deux déplacements et compare le texte obtenu au premier essai. Cette réversibilité et les cas exécutés ne démontrent pas une équivalence générale. Aucun fichier de règles à publier. Ces résultats sont exclus de `--audit`.

### QA-02 — Base nommée locale et contrôle de la base par défaut

Rejouer successivement les deux audits sous Node 22 et Java 21 avec le JAR vérifié de Firestore Emulator 1.22.0. Comparer les résultats par groupe et par devise à empreinte de sources identique.

```sh
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

Le second mode lance un émulateur vierge par suite financière et charge explicitement les règles locales sur `etopup-fixtures`. Seule la suite avec opérateur fictif remplace la liste administrative dans sa copie temporaire. Les clients du SDK, les données de test et les requêtes REST ciblent la même base. Les identités simulées ne prouvent pas une connexion Auth réelle.

Deux portefeuilles fictifs de même chemin portent des soldes différents. Le propriétaire doit lire 23 dans la base nommée. Un autre utilisateur et une identité non vérifiée doivent être refusés. La base par défaut doit ensuite contenir uniquement le portefeuille témoin inchangé à 11. Le rapport exige une seule ligne `PASS named database isolation` par suite, sans ajouter de groupe financier. Une preuve absente, dupliquée ou issue d’une variante invalide le résultat. Le code 2 reste réservé aux blocages identifiés.

Pour rejouer seulement l’expérience STR-06 sur base nommée, utiliser `node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --stripe-guard-trial`. Ne pas inclure ses résultats dans les audits de référence.

### QA-02 et O-11 — Sessions Auth Emulator et livraison sur base nommée

Utiliser Node 22, Java 21 et le JAR vérifié de Firestore Emulator 1.22.0. Le module firebase-tools 15.0.0 doit être disponible dans un répertoire de dépendances de test séparé. Pointer AUTH_MODULES vers son dossier node_modules. Aucune dépendance supplémentaire dans le serveur.

```sh
NODE_PATH="$AUTH_MODULES" node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --auth-delivery
```

Le lanceur démarre Auth Emulator et Firestore Emulator sur la boucle locale avec les règles originales. Trois comptes fictifs utilisent des secrets éphémères. Le serveur de test monte le même contrôle d’identité et les mêmes routes que server.ts. Le transport REST est limité à la base nommée locale. La consultation fournisseur est doublée et le test exige zéro appel de création.

Attendre cinq lignes PASS et un code 0. Vérifier les lectures REST du propriétaire, d’un autre compte et du compte non vérifié. Les deux routes refusent les sessions absentes ou invalides (401) et les comptes non vérifiés ou étrangers (403). Le mode manuel laisse la commande en attente. La synchronisation enregistre un code fictif. Une demande de remboursement intercalée avant le commit entraîne FAILED_PRECONDITION et HTTP 409, sans restitution ni écriture du code. Le portefeuille témoin de la base par défaut reste intact.

Ce contrôle distinct ne modifie pas le décompte financier. Il ne prouve ni une connexion Google réelle, ni un appel fournisseur, ni la coordination de plusieurs instances.

### STR-09 et INF-02 — Erreurs et quotas locaux

Sous Node 22, lancer les tests HTTP en mémoire sans clé réelle et sans accès réseau externe.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test src/utils/stripeTopup.test.ts src/utils/rateLimit.test.ts
```

Injecter un marqueur fictif dans les erreurs de création de session des quatre parcours et dans les erreurs de liste, configuration, vérification, rejet et approbation. Le marqueur doit rester absent des réponses et du dépôt historique en échec. Les refus métier, les conflits de version et le dépassement de limite Firestore restent distincts. Aucun webhook externe à activer.

Avec deux clés actives, refuser mille nouvelles clés sans évincer les premières. Pour une nouvelle clé, calculer le délai avant libération de la première place à partir de la dernière requête acceptée de chaque clé. Pour une clé à son quota, attendre la sortie de sa plus ancienne requête. Vérifier aussi l’expiration exacte, la capacité encore disponible pour une clé connue et le recul de l’horloge. Ces contrôles restent locaux à une instance.

### O-12 — Données du nouvel achat par portefeuille

Dans `--audit-named`, le groupe de vérification du prix et du solde teste aussi, pour USD, DOP et HTG, un profil absent, un UID différent, un statut inconnu et un compte suspendu malgré un profil actif en mémoire. Exiger le code de refus, vérifier le profil puis restaurer la fixture et contrôler le solde et l’absence de commande, écriture comptable et notification. Ces refus précèdent le blocage O-07.

Dans `campaign.test.ts`, vérifier sur double que le coupon reste intact lors des refus. Retirer les paramètres publics, proposer 10 % et la livraison automatique depuis l’appelant, puis vérifier les 11 points sur 11,25 USD, la livraison en attente et l’identité du profil sur le reçu. Ce contrôle du client ne remplace pas les règles Firestore.

### O-13 — Livraison après achat ou reprise

Exécuter les suites `campaign.test.ts` et `checkoutSecurity.test.ts` avec les transports isolés. Sur double, vérifier le statut initial, le produit enregistré et le refus d’une substitution de produit. Sur reprise, modifier le paramètre public puis le supprimer. Contrôler le reçu et l’absence de nouvelle écriture. Une valeur texte « true » ne vaut pas le booléen vrai.

Dans `--audit-named`, le scénario de reprise de commande existante sous USD, DOP et HTG vérifie le paramètre absent, vrai, faux et mal typé, puis le refus d’un reçu nul. Contrôler la commande et l’absence de mouvement comptable. Aucun appel de livraison. La première création réussie reste à vérifier sous règles avec O-07.

### O-07 — Expérience combinée sur émulateur uniquement

Sous Node 22 et Java 21, avec le JAR 1.22.0 vérifié, exécuter successivement ces commandes depuis la racine.

```sh
node scripts/orders-lot1/verify-combined.mjs java "$JAR"
node scripts/orders-lot1/verify-combined.mjs java "$JAR" --named
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

Les deux premières commandes exigent le SHA-256 source `1809d230a714a0e579f9e48a9795b252dea6ee85383dd8609692e4a4c1225e34`. La variante avant substitution de l’opérateur fictif donne `d3b116fc07156e762364c9aee112c8bb4eaf1dac00e6d80b9d2226e87f870519`. Aucune écriture dans les règles du dépôt. La dernière commande est la référence pour A4.

La variante réunit les essais fidélité et Stripe. Elle conserve le contrôle explicite des clés du profil. Sur quatre autres schémas, chaque champ obligatoire est lu directement dans une condition nécessaire. La liste des champs autorisés reste contrôlée. Les chaînes facultatives absentes utilisent la chaîne vide pour le contrôle de type et de taille. Les lectures répétées sont regroupées dans leur branche. La branche achat précède les autres modifications du profil. Celles-ci ne permettent pas de changer lastOrderId. Le contrôle du coupon distingue explicitement l’absence de code. Les opérations profil, portefeuille, coupon, journal et notification testent les conditions utilisateur avant l’alternative administrateur. La borne de longueur des identifiants ASCII est intégrée à leur expression régulière. Les textes internationaux non vides gardent leur contrôle de taille. Les champs numériques non négatifs utilisent le type number.

Exiger sur chaque base les 185 contrôles, les 48 supplémentaires avec opérateur fictif et les 51 groupes financiers. Pour le premier achat en USD, DOP et HTG, contrôler le passage de 9 à 7, les 102 points, la notification, la livraison en attente, le reçu identique au rejeu et une seule écriture comptable. Les 68 mutations négatives en USD retirent tour à tour 59 clés obligatoires, ajoutent un champ imprévu aux cinq documents, altèrent trois fois le message cadeau et appliquent une remise sans code. Chaque refus exige une erreur de permission sans dépassement du plafond et un état inchangé.

Ces preuves sur données synthétiques ne démontrent pas l’équivalence de toutes les autorisations. Avant toute décision sur les règles, compléter les contrôles du parrainage qualifié et des documents historiques. Aucun résultat expérimental ne valide A4.

### SEC-02 — Confidentialité des erreurs Firestore

Exécuter `node --import tsx --test src/utils/firestoreErrors.test.ts`. Vérifier que le gestionnaire partagé ne journalise pas le contexte du compte, ne relaie ni chemin ni message brut et conserve les signaux de quota. Les essais financiers utilisent un gestionnaire transparent pour lire les diagnostics locaux et ne couvrent pas ce comportement d’interface.

### MKT-03 — Dernier coupon et concurrence

Les deux commandes verify-combined exécutent aussi six scénarios hors des 51 groupes, trois par type de remise. Pour isoler ces contrôles sur base nommée, comparer les commandes suivantes.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --combined-trial --coupons
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --coupons
```

Dans chaque devise, refuser huit documents invalides, expirés ou épuisés avant écriture. Sur un coupon à usage unique et remise fixe, lancer deux commandes distinctes. Exiger une seule commande payée, un solde de 8 après un débit de 1, une notification, 101 points et un compteur de 1 rattaché à la commande gagnante. Une écriture concurrente peut être refusée par les règles ou par le contrôle du quota du coupon. Tout dépassement de la limite d’expressions invalide cette preuve. Le rejeu gagnant conserve le reçu et la nouvelle tentative perdante doit être refusée avec PROMO_INVALID. Vérifier l’absence de commande, mouvement et notification pour le perdant.

Le scénario de référence signale le code 2 si les deux achats atteignent le plafond sans mutation. Conserver le résultat séparé du score A4. Les tests de campagne couvrent aussi les identifiants incorrects avant toute lecture et les types invalides avant conversion.

### MKT-04 — Remises en pourcentage et confirmation du montant

Comparer les deux commandes MKT-03 en remplaçant `--coupons` par `--percent-coupons`. Dans chaque devise, passer de 12,5 % à 10 % après confirmation et vérifier PRICE_CHANGED sans débit. Restaurer 12,5 % sur 2 unités. Exiger une remise de 0,25, un débit de 1,75, un solde de 7,25 et un seul coupon consommé malgré deux commandes concurrentes. Vérifier la reprise du reçu et le refus de la commande perdante. La variante expérimentale reste distincte des règles du dépôt.

Sur doubles HTTP et REST, exécuter `stripeTopup.test.ts` et `stripe-version.test.ts` avec les transports isolés. Un code mal formé, introuvable ou incohérent ne doit pas créer de session. Le client connecté transmet dans promoQuote la remise et le montant net en centièmes. Seul le serveur calcule le prix. Toute divergence avec cette confirmation entraîne un refus 409 avant création de session. Un produit à 10 USD avec coupon de 10 % doit donner 9 USD nets avant frais dans la réponse simulée. Les clients historiques qui omettent promoQuote restent compatibles, sans comparaison du montant affiché. Les contrôles ne prouvent ni le paiement réel ni la consommation du coupon à la clôture Stripe.

### MKT-05 — commande avec parrain qualifié, hors grille A4

Avec le JAR épinglé et les transports locaux uniquement, exécuter séparément sur la base jetable nommée.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --referral-checkout
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --combined-trial --referral-checkout
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --combined-trial --profiles
```

Le 16 décembre, refus de lecture du profil privé, du code divergent et de la saisie avec barre oblique vérifiés. Rattachement préchargé pour isoler la commande. Taux fictifs de 1, commande de 2, seuil de 1 et bonus de 10 points USD. Les deux premiers essais rendent 2 en USD, DOP et HTG à la limite des 1 000 expressions. Les deux profils, le portefeuille, les deux notifications, la commande et le journal restent inchangés. Crédit de 7 à 17 points et rejeu encore à prouver sur émulateur. Le troisième essai rend 0 avec 15 contrôles expérimentaux. Le rattachement seul ne prouve pas le versement. Conserver le contrôle des documents historiques avant toute décision sur les règles.

### LOY-02 — relecture du taux de conversion

Sous Node 22 et Java 21, avec le JAR vérifié, exécuter les commandes séparément.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs --import tsx --test scripts/orders-lot1/finance.test.mjs
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --loyalty
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --combined-trial --loyalty
```

Le 16 décembre, 12 tests financiers sur doubles réussis avec le calcul réel du crédit. Sur émulateur, pour 50 et 100 points en USD, DOP et HTG, contrôler les taux 50 et 200 face à une confirmation de 100, une chaîne numérique, un profil suspendu et une confirmation exagérée. Vérifier séparément le refus Firestore en simulant une lecture obsolète dans le seul client de test. Vérifier le solde, les points et l’absence d’écriture au journal.

Règles originales en sortie 2 pour les six conversions positives (LOY-01). Variante combinée en sortie 0. Dans cette variante uniquement, modifier le taux après lecture et avant validation. Exiger deux tentatives puis le refus du montant périmé. Après rétablissement du taux par défaut, une seule des deux conversions concurrentes aboutit. Ces essais ne changent pas la grille A4.

### MKT-05 — essai de parrainage du 16 décembre 2026

Depuis la racine, sous Node 22 et Java 21, utiliser le JAR épinglé et les seules bases jetables. Exécuter successivement.

```sh
for mode in --referral-checkout --profiles --checkout --loyalty
do
  node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --referral-trial "$mode" || break
done
```

La variante temporaire dérive de combinedTrial. SHA-256 du texte généré en mémoire `3dc4bdd9e2849283e7b0b963ce8059bfbe311c3e4646b09263ae121bbc780e82`. Les six alternatives du propriétaire et celle du parrain sont sélectionnées selon l’identité avant leur évaluation. Les comparaisons du profil acheteur et de la commande réutilisent leurs lectures après les contrôles d’existence. La seule séparation des alternatives laissait encore un dépassement au refus d’un point excédentaire.

Les quatre commandes rendent 0 sur la base nommée. En USD, DOP et HTG, vérifier le passage de 7 à 17 points USD, la notification privée, le rejeu sans mutation puis un nouvel achat sans second bonus. Le parrain HTG n’a pas les champs facultatifs lastReferralOrderId, photoUrl, loyaltyPointsDop et securityPinHash. Dans chaque devise, six altérations isolées doivent être refusées sans dépasser le budget et sans modifier les sept documents suivis. Elles concernent le montant du bonus, la référence de commande, le nom, les points HTG, le marqueur de récompense et le code de rattachement.

Les refus expérimentaux ne prouvent pas une équivalence générale des autorisations. Ni installation distante ni modification du fichier de règles. Conserver les commandes MKT-05 d’origine et la grille A4 séparées.

### MKT-06 — date d’inscription et régression intégrée du parrainage

Sous Node 22 et Java 21, avec le JAR épinglé et uniquement les transports locaux, lancer séparément les commandes suivantes.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test scripts/orders-lot1/campaign.test.ts
node scripts/orders-lot1/verify-combined.mjs java "$JAR" --named --referral-trial
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

Sur double, neuf profils avec des données manquantes, incohérentes ou hors délai conservent la commande sans recherche du parrain ni attribution. Une date de présentation récente ne remplace jamais l’horodatage Firestore du profil. Le double reconstruit ce type après clonage. Le succès d’un achat avec profil incomplet sur double ne préjuge pas de l’autorisation Firestore.

La deuxième commande vérifie l’empreinte de la variante MKT-05 puis les résultats attendus de chaque sous-suite. Le 16 décembre, sortie 0 pour 185 contrôles et 48 avec opérateur fictif, 51 scénarios financiers, 68 refus sur commande, six concurrences sur coupons, trois parcours de parrainage avec rejeu et deuxième achat, et 18 refus sur parrainage. Sans l’option finale, la commande conserve l’ancienne variante combinée. Seule la troisième commande contribue à la grille officielle.

### O-14 — devises actives à la confirmation

Sous Node 22 et Java 21 avec le JAR épinglé, utiliser les doubles de transport et la base nommée jetable.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs -r ./scripts/orders-lot1/http-memory.cjs --import tsx --test scripts/orders-lot1/{campaign,stripe-version}.test.ts src/utils/{checkoutSecurity,stripeTopup}.test.ts
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --referral-trial --checkout
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

La première commande sous Bash couvre le panier avec coupon, le reçu payé, les devis de recharge et de produit et les lectures REST simulées. Distinguer une absence historique (404) des refus 403 et erreurs 503. En USD, DOP et HTG, simuler un panier encore autorisé localement puis exclure sa devise côté boutique. Tester aussi une liste vide, une entrée inconnue mélangée à une entrée valide et une chaîne. Exiger CURRENCY_DISABLED avant écriture et contrôler portefeuille, profil, commande, journal et notification. Sur variante expérimentale, désactiver ensuite la devise après paiement et récupérer le même reçu sans deuxième débit. Les essais de devis n’ouvrent aucune session externe. Le contrôle du service ne remplace pas les règles.

### FIN-06 — devis de dépôt manuel

Sous Node 22 et Java 21, avec le JAR épinglé, sur doubles et base nommée jetable uniquement.

```sh
node -r ./scripts/orders-lot1/loopback-only.cjs --import tsx --test scripts/orders-lot1/finance.test.mjs
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named --referral-trial
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

Pour USD, DOP et HTG, tester les méthodes désactivées, non configurées, masquées ou de type passerelle, les frais invalides ou modifiés, le changement de compte, les bornes, la devise incohérente, le net falsifié et la devise désactivée. Modifier les frais fixes après lecture. Exiger deux tentatives, le refus du devis périmé et aucune demande supplémentaire. Rétablir les conditions, créer une demande en attente et vérifier une seule approbation concurrente ainsi que le rejet séparé.

En USD, vérifier aussi la méthode historique par défaut quand la liste visible est vide. La requête de présence limitée à un document est relancée à chaque tentative mais reste extérieure au suivi transactionnel du SDK. Une première publication simultanée dans un catalogue vide pourrait donc être manquée. Les documents de méthode publiée et de paramètres lus par la transaction sont suivis. Le contrôle du service ne remplace ni les règles ni la vérification manuelle du justificatif.

### FIN-07 — reprise d’une demande de dépôt manuel

Sous Node 22 et Java 21, avec le JAR épinglé, utiliser les données synthétiques de la base nommée jetable.

```sh
node scripts/orders-lot1/finance-emulator.mjs java "$JAR" --named
node scripts/orders-lot1/verify-local.mjs java "$JAR" --audit-named
```

Dans chaque devise, simuler la perte de la réponse après validation, puis la perte simultanée de la réponse et de la relecture serveur. Dans ce dernier cas, exiger une erreur avant de récupérer la même demande au retour de la connexion. Vérifier une seule création pour deux envois simultanés. Refuser un autre utilisateur, une clé invalide, les champs trop longs et les modifications de référence, d’expéditeur, de note ou de montants. Une nouvelle tentative après approbation conserve le crédit unique. Une demande rejetée reste clôturée.

Le formulaire garde en mémoire une seule tentative par saisie et compte. Le verrou empêche deux envois simultanés du formulaire. Le service utilise la même clé après une erreur et confirme uniquement une demande identique en attente ou approuvée, relue directement sur le serveur. La clé est effacée après succès et ne survit pas à un rechargement. Les essais SDK couvrent le service, sans test graphique du formulaire. La référence de paiement ne constitue pas un identifiant unique entre plusieurs sessions.
