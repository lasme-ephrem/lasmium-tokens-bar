# Validation 0.6.26

Date : 13 décembre 2026
Commit : `83c5731` — tag `v0.6.26`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.26

Version « retrait de RightNow » (ex-RunInfra, identifiant `runinfra`), demandée
par l'utilisateur : le service ne propose plus de modèles hébergés.

## Changements

- Connecteur, fiche du catalogue, pack signé, logo, fixture et variable de
  canary retirés ; `api.rightnowai.co` n'est plus contacté.
- Migration : fiche, historique, santé et cooldowns retirés après une copie
  complète dans `state.before-rightnow-removal.json`. Copie dédiée, car
  `state.before-subscription-removal.json` peut déjà exister (cas réel) et n'est
  jamais écrasée.
- Clé API chiffrée effacée de `credentials.json` au démarrage
  (`credentials.prune(removedProviderIds)`), avec nouvel essai au démarrage
  suivant en cas d'échec d'écriture.
- Champ `snapshot.details`, rempli par RightNow seulement, retiré du contrat et
  de l'interface.

## Contrôles

- `npm run lint` (0 erreur), `npm test` (**354/354**), smokes `test:desktop`,
  `test:resources:desktop` et `test:claude:desktop` **PASS**, canary hors ligne
  sans erreur (2 packs).
- Application packagée lancée deux fois hors du dépôt, sur une copie de l'état
  réel (sessions retirées, clés factices, lectures automatiques coupées) :
  11 fiches → 10, 2 150 relevés RightNow retirés sur 20 000, autres fiches et
  relevés inchangés, clé RightNow effacée et trois autres clés conservées, aucune
  mention de RightNow dans la vue d'ensemble ni dans les connexions.
- Non vérifié : la mise à jour de l'application installée de l'utilisateur.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.26-win32-x64.zip` | `43b72753253d11a1f2e0003df4f552ec5c9200cf4d3ff0884cf39728b5f6edb8` |
| `LasmiumTokensHub-Setup-0.6.26.exe` | `8ddffaed8cbb752a571c78973a35b4d210716182f2b70b5f8ed113ede99131c2` |

- Empreintes identiques à `SHA256SUMS-0.6.26.txt` après téléchargement du brouillon.
- `latest.json` signé localement ; signature valide avec `lib/updater-public.pem`
  et plus récent pour des clients 0.6.25 et 0.6.24 ; ZIP et installeur
  accessibles (HTTP 200).
- Workflow Release vert ; CI du commit de la version verte.
