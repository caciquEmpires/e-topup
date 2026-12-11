# Lot 1 — Coût de lecture et performances

## Protocole

Deux marchés synthétiques, une partition consultée, volumes progressifs et proportions distinctes de dates inconnues et de preuves manquantes. La préparation exclut aussi des contradictions et des références de preuve falsifiées. Les lignes source conservent des champs fictifs sensibles pour vérifier leur exclusion du DTO. Les deux parcours s’exécutent sur Firestore Emulator Standard, sans listener.

Le parcours A lit par identifiant jusqu’à 100 documents autorisés par bloc et classifie les dates après lecture. La fixture matérialise déjà la portée vérifiée sur ces documents, un cas favorable au scan. Le parcours B utilise un index documentaire avec anticipation d’une ligne et deux lectures de politique par page. Le parcours C réutilise exactement B pour la liste normale. Son inventaire exceptionnel a le profil du parcours A et possède un budget séparé. Le chronomètre de B comprend les trois requêtes locales. Les temps n’incluent ni Internet ni trafic concurrent représentatif.

Dans une instance locale vierge, utiliser la configuration Auth et Firestore du [rapport de préparation](LOT_1_PREPARATION.md#recette-locale). Exécuter la recette étendue sous les émulateurs pour utiliser l’environnement local du projet de démonstration.

```sh
firebase emulators:exec --config .orders-lot1.firebase.json --only auth,firestore --project demo-orders-lot1 "node --require ./scripts/orders-lot1/loopback-only.cjs scripts/orders-lot1/check-emulator.mjs && node --require ./scripts/orders-lot1/loopback-only.cjs scripts/orders-lot1/compare-historical.mjs --extended"
```

Les compteurs sont des documents renvoyés par l’émulateur et des écritures de seed. La réponse d’une requête vide compte zéro document dans ces tableaux. Les minimums de facturation, les entrées d’index lues, la taille réelle sur disque, les retries et la facturation sont hors mesure.

## Mesures locales

| Corpus | Rattachements refusés, deux marchés | Écritures de seed source et index | Résultats sans date, marché testé | A · documents / requêtes | B et C · documents index + politique / pages | Durée A, collecte | B et C, médiane/page |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 250 | 45 | 291 | 19 | 101 / 2 | 19 + 2 / 1 | 422 ms | 63 ms |
| 2 500 | 328 | 2 522 | 11 | 1 086 / 11 | 11 + 2 / 1 | 2 191 ms | 37 ms |
| 10 000 | 3 627 | 10 490 | 246 | 3 186 / 32 | 255 + 20 / 10 | 20 486 ms | 50 ms |
| 50 000 | 11 761 | 50 379 | 189 | 19 119 / 192 | 196 + 16 / 8 | 164 960 ms | 26 ms |

Chaque corpus a une densité différente, ce qui explique les variations du nombre de résultats. Les parts nominales de dates inconnues avant vérification sont 1/5, 1/101, 1/13 et 1/101, avec 1/7, 1/11, 1/3 et 1/5 de rattachements absents, puis les exclusions pour contradictions et falsifications. Les deux méthodes produisent exactement les mêmes clés admissibles. A a traversé un bloc sans résultat sur chacun des deux premiers volumes et 35 sur le volume de 50 000. B borne les documents de chaque page à 28 dans cette vue à une source. Le test remplace ce plafond par 7, puis vérifie qu’un budget de 3 est insuffisant. Les deux émulateurs ont été arrêtés à l’issue du rejeu réussi.

Les mesures A excluent la politique pour isoler le coût du scan. Avec deux lectures d’autorisation par bloc, il faut lui ajouter respectivement 4, 22, 64 et 384 lectures. Une résolution séparée des rattachements ajouterait encore des lectures à A. Le test ne chiffre pas ce cas.

## Budget proposé

| Poste | Documents par page candidate |
| --- | ---: |
| Source marchande, lot de 25 et anticipation | 26 |
| Source cliente, projection incluant, selon le mode, l’état de date et la portée vérifiée | 26 |
| Grant et version de partition dans le modèle à deux lectures | 2 |
| Vérification du rattachement ligne par ligne | 0 avec une projection transactionnellement cohérente |
| Total nominal sur deux sources | **54** |
| Variante avec résolution d’une commande cliente par ligne | Jusqu’à **80** avec 26 lectures de détail supplémentaires |

Les 52 documents du lot 0 portent sur les deux lots de résultats. Proposer **54 comme plafond nominal de documents renvoyés**, sous hypothèse d’une seule partition logique par source et de deux documents de décision. Une autre forme, notamment multi-périmètres ou contrôle plus coûteux, doit partager un plafond global configuré et faire diminuer le lot, suspendre une source ou refuser la combinaison. Un `BatchGet` de commandes réduit les allers-retours, mais compte toujours une lecture par document. Pour une vue « Date inconnue » à partir d’un index unique, la cible mesurée est 26 documents plus 2 de politique. Le détail, les requêtes vides, l’index et le rapprochement restent des postes distincts.

## Scénarios économiques

Hypothèse illustrative, Firestore Standard Iowa `us-central1`, prix à l’usage au-delà du quota, en USD. La grille consultée le 11 décembre 2026 indique 0,03 USD pour 100 000 lectures et 0,09 USD pour 100 000 écritures. Le quota gratuit de 50 000 lectures et 20 000 écritures est quotidien, partagé avec les autres usages de la base éligible. Vérifier région et plan effectifs avant chiffrage. [Tarifs Firestore Standard](https://cloud.google.com/firestore/pricing?hl=en) · [Quotas Firestore](https://docs.cloud.google.com/firestore/quotas)

| Pages par jour pendant 30 jours | Lectures/mois à 54/page | Lecture seule, au tarif brut |
| ---: | ---: | ---: |
| 500 | 810 000 | 0,24 USD |
| 2 000 | 3 240 000 | 0,97 USD |
| 10 000 | 16 200 000 | 4,86 USD |

À 50 000 commandes régularisées et quatre écritures par commande au maximum dans un scénario nominal (rattachement, projection, audit et marqueur), le tarif brut hypothétique de 200 000 écritures serait de 0,18 USD. Les lectures de preuves, mises en quarantaine, retries et changements concernant deux partitions s’ajoutent. Prévoir des quotas d’inventaire et des checkpoints journaliers. Pour 50 000 lignes à 1–2 KiB par ligne avant entrées d’index, l’ordre de grandeur est 49–98 MiB. La taille est une hypothèse, distincte de celle du registre, des preuves et du journal.

Ces scénarios estiment une composante de Firestore. Le budget global de 5–15 USD inclut d’autres parcours, le calcul, les volumes réseau, l’authentification et l’hébergement. La préparation ne dispose ni des métriques du projet réel ni du trafic prévisionnel approuvé. Avant activation, mesurer les combinaisons de filtres et les lectures d’index facturables dans un environnement autorisé. Poser un budget de requête, un budget journalier pour le scan exceptionnel et des seuils d’arrêt en amont.
