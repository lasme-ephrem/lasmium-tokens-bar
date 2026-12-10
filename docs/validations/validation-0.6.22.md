# Validation 0.6.22

Date : 5 décembre 2026
Commit : `c42e5a0` — tag `v0.6.22`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.22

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
- Workflow Release du tag `v0.6.22` : **succès** (build Windows et brouillon) ;
  CI du commit `c42e5a0` : **succès**.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.22-win32-x64.zip` | `2d802bcc4d33e17dac066eb7fd79f6febc84ed9c30e32ef69a54c38e69fe36eb` |
| `LasmiumTokensHub-Setup-0.6.22.exe` | `63f67241f76bbfd1d7fe245fe8a3f2ecfa50c6b00913ebc93d6af6fc4db161da` |

- Le secret `LASMIUM_UPDATER_PRIVATE_KEY` n'étant pas défini sur le dépôt, la
  CI a produit le brouillon sans `latest.json` ; le manifeste a été signé
  localement avec la clé Ed25519 (`npm run updater:sign`) sur le ZIP réel de la
  release, puis joint, et la release a été publiée.
- `latest.json` public : HTTP 200 sur
  `releases/latest/download/latest.json`, version 0.6.22, taille
  159 387 306 octets, SHA-256 `2d802bcc…`, signature vérifiée avec
  `lib/updater-public.pem` pour un client 0.6.21.
- ZIP accessible (HTTP 200) ; `SHA256SUMS-0.6.22.txt` concorde avec
  l'empreinte calculée localement.

## Limites connues

- Les DOM réels des trois portails n'ont pas été observés connectés : les
  lecteurs sont volontairement stricts (libellé de fenêtre + pourcentage) et
  renvoient « quota indisponible » plutôt qu'une estimation. Une capture réelle
  de chaque page reste à faire avant de considérer les sélecteurs comme figés.
- OpenCode Go n'expose ses pourcentages officiels que par l'endpoint `usage`
  (clé API). La lecture navigateur retient ce que la console affiche ; si elle
  ne publie pas de pourcentage, aucun quota n'est inventé.
