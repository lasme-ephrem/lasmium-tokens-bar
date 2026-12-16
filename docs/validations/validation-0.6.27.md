# Validation 0.6.27

Date : 17 décembre 2026
Commit : `796a98a` — tag `v0.6.27`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.27

Version corrective : Mistral Vibe se lit de nouveau.

## Origine

Signalement de l'utilisateur : « mistral vibe ne fonctionne plus ». État de
l'application installée (0.6.26) : dernier relevé réussi le 16/12 à 08:33, puis
`SCHEMA_DRIFT` « quota indisponible » toutes les 20 minutes, session conservée.

La page réelle `admin.mistral.ai/subscription` (lue avec une copie du profil
dédié, supprimée ensuite) n'affiche plus l'allocation Vibe en euros mais en
pourcentage : « Usage de Vibe inclus · 0 % utilisé · Réinitialisation dans
15 jours ». Le bloc « Utilisation incluse de l'API », juste avant, a la même
forme.

## Correctif

- `inspectSubscriptionPage` (Mistral) : lecture de « X % utilisé » / « X% used »,
  bloc Vibe borné au bloc suivant (crédit API, pay-as-you-go, prix estimé) pour
  ne jamais lire le pourcentage de l'API ; ancien format en euros conservé.
- Remise à zéro : 1er du mois civil suivant (00:00 UTC), retenue seulement si le
  délai affiché la confirme à ± 1 jour ; sinon `resetAt` reste nul.

## Contrôles

- `npm run lint` (0 erreur), `npm test` (**355/355**, dont un test bâti sur la
  page réelle : Vibe et non l'API, délai incohérent, anglais, valeurs hors
  bornes), smokes `test:desktop`, `test:resources:desktop`,
  `test:claude:desktop` **PASS**.
- Page réelle, lecteur du dépôt : `{ authenticated: true, windows: [{ Mois,
  100, 2027-01-01T00:00:00.000Z }] }`.
- Application packagée hors du dépôt, sur une copie de l'état et du profil
  Mistral (autres sessions retirées, lectures automatiques coupées) : lecture en
  2 s, carte « Synchronisé · 100 % · remise à zéro le 1er janvier », aucune
  erreur, sans reconnexion. Un premier essai avec `USERPROFILE` redirigé avait
  échoué (« navigateur dédié ne répond pas ») : artefact du montage de test,
  absent sans cette redirection.
- Non vérifié : la mise à jour de l'application installée de l'utilisateur.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.27-win32-x64.zip` | `1c209bcb47210469fdd289171bc3fd3ec37a821f87c1274ba0147070b2a3c25e` |
| `LasmiumTokensHub-Setup-0.6.27.exe` | `eaf2c10b4306d8e8732e90bf0c089909bb416e42c00fc3633f0aead1eca85df3` |

- Empreintes identiques à `SHA256SUMS-0.6.27.txt` après téléchargement du brouillon.
- `latest.json` signé localement ; signature valide avec `lib/updater-public.pem`
  et plus récent pour des clients 0.6.26 et 0.6.25 ; ZIP et installeur
  accessibles (HTTP 200).
- Workflow Release vert ; CI du commit de la version verte.
