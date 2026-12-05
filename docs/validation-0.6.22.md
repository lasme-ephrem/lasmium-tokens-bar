# Validation 0.6.22

Date : 5 décembre 2026
Version : 0.6.22 (préparation ; commit et artefacts à consigner à la publication)

Version **abonnements** : retrait d'Ollama, ajout d'OpenCode Go, GitHub Copilot
et Mistral Vibe.

## Origine

Demande de l'utilisateur : supprimer Ollama des abonnements, ajouter OpenCode
Go, GitHub Copilot et Mistral Vibe, chacun lu sur son portail officiel.

## Changements

- **Ollama retiré** : `removedProviderIds` le purgeant au démarrage (fiche,
  historique, santé, cooldowns) après `state.before-ollama-removal.json`
  (drapeau `wx`). `main.cjs` vide `persist:ollama-account` et supprime
  `account-browsers/ollama` à chaque démarrage. Module `lib/ollama-account.cjs`,
  IPC `ollama:*`, fenêtre Electron de connexion, `applyOllamaPlan`,
  `asOllamaFreeSnapshot`, `assumeOllamaFree`, `usageCredits`, stratégie
  `ollama-browser` et rendu « Free / réserve » supprimés.
- **Trois abonnements** : entrées `accounts`, lecteurs dédiés dans
  `inspectSubscriptionPage` (origines exactes `opencode.ai`, `github.com`,
  `admin.mistral.ai`), seed, migration `addSubscriptionProviders`, ordre
  d'affichage, logos et sources.
- **Sauvegardes** : `purgeLeftovers` conserve trois `state.before-*.json`.

## Vérifications

- `npm run verify` : 114 fichiers, syntaxe valide.
- `npm run lint` : 0 erreur, 0 avertissement.
- `npm test` : **343/343**.
- `npm run test:desktop` : **PASS** — inventaire 11 (8 abonnements, 3 API),
  widget 11 lignes sans défilement à 360×660, fiche et historique Ollama
  purgés au démarrage, copie `state.before-ollama-removal.json` présente,
  aucune IPC `ollama:*`, reprise et redémarrage conservés.
- Lecteurs : textes réalistes OpenCode Go (rolling/weekly/monthly), GitHub
  Copilot (« Premium requests 23% used », « AI credits 8 % remaining »),
  Mistral Vibe (« Vibe usage 18 % used ») ; un montant en dollars ou une page
  d'un autre fournisseur ne produit aucun quota ; origine et page vérifiées.

## Limites connues

- Les DOM réels des trois portails n'ont pas été observés connectés : les
  lecteurs sont volontairement stricts (libellé de fenêtre + pourcentage) et
  renvoient « quota indisponible » plutôt qu'une estimation. Une capture réelle
  de chaque page reste à faire avant de considérer les sélecteurs comme figés.
- OpenCode Go n'expose ses pourcentages officiels que par l'endpoint `usage`
  (clé API). La lecture navigateur retient ce que la console affiche ; si elle
  ne publie pas de pourcentage, aucun quota n'est inventé.
