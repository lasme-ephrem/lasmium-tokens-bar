# Validation 0.6.28

Date : 18 décembre 2026
Commit : `9ae2acc` — tag `v0.6.28`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.28

Version « widget trié », demandée par l'utilisateur (vidéo du 18 décembre :
l'ordre de l'inventaire plaçait Grok épuisé en 3e position).

## Changements

- `ResourceLevels.sortByRemaining` (`lib/resource-levels.js`) : tri stable par
  niveau de pastille (Épuisé, Critique, Bas, Suffisant, Indisponible), puis par
  plus petite valeur ; niveau ou valeur absents en fin de groupe.
- Widget (`renderer/views-quick.js`, `renderQuick`) : `quickSortKey` (niveau de
  `providerResourceLevel`, plus petite fenêtre affichée pour un abonnement, plus
  petit solde USD de préférence pour une API) ; abonnements et API triés
  séparément. Le tableau de bord n'est pas modifié.
- Contrat UI (§ widget) et README mis à jour.

## Contrôles

- `npm run lint` (0 erreur), `npm test` (**357/357**, dont deux tests du tri :
  cas de la vidéo, priorité du niveau, valeurs absentes, tri stable, clé
  invalide), smokes `test:desktop` (ordre trié vérifié dans l'étape des niveaux)
  et `test:resources:desktop` **PASS**.
- Application packagée hors du dépôt, sur une copie de l'état réel (sessions
  retirées, lectures coupées) : Grok (Épuisé 0 %), Copilot (Critique 6 %),
  OpenCode Go (Bas 17 %), Antigravity (35 %), OpenAI (44 %), Claude (93 %),
  Mistral Vibe (96 %) ; API : DeepSeek (Bas 3,63 $), OpenRouter (24,91 $).
- Non vérifié : la mise à jour de l'application installée de l'utilisateur.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.28-win32-x64.zip` | `7a4fac1a94483f7eabde87e58ac4e0d574075bf32903a53bffcdda5c0261d123` |
| `LasmiumTokensHub-Setup-0.6.28.exe` | `4524c03c92c749f12ed5c04a05ed41b287721d91e7504b30d7e787a6b76d6e80` |

- Empreintes identiques à `SHA256SUMS-0.6.28.txt` après téléchargement du brouillon.
- `latest.json` signé localement ; signature valide avec `lib/updater-public.pem`
  et plus récent pour des clients 0.6.27 et 0.6.26 ; ZIP et installeur
  accessibles (HTTP 200).
- Workflow Release vert ; CI du commit de la version verte.
