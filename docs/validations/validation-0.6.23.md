# Validation 0.6.23

Date : 5 décembre 2026
Commit : `9bb1527` — tag `v0.6.23`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.23

Version **corrective** : lecture réelle des abonnements ajoutés en 0.6.22.

## Origine

Après la publication de la 0.6.22, l'utilisateur a connecté les trois
nouveaux abonnements en état réel : OpenCode Go et GitHub Copilot affichaient
« quota indisponible », et Mistral Vibe une erreur « fenêtre du navigateur
fermée » juste après la connexion.

## Diagnostic sur les pages réelles

Les pages ont été lues dans les profils Chrome dédiés de l'application, en
n'imprimant que les en-têtes et les lignes liées au quota (aucun cookie, aucune
identité) :

- **GitHub Copilot** (`github.com/settings/copilot`) : la page ne publie pas de
  pourcentage mais un compteur — « Included usage · 1 392 / 20 000 AI
  credits ».
- **Mistral Vibe** (`admin.mistral.ai/subscription`) : « Usage de Vibe inclus ·
  0,09 € / 255 € » ; le crédit API du même écran (0 € / 25,5 €) est distinct.
- **OpenCode Go** (`opencode.ai/console/go`) : page d'offre et d'estimations
  par modèle ; aucune consommation réelle. La session du profil n'était pas
  authentifiée (liens `signup?next=…subscribe`). Le seul chiffre officiel est
  l'endpoint `GET /inference/go/v1/usage` avec une clé Go (`usage.rolling`,
  `weekly`, `monthly` : `percent` consommé, `resetsAt`).
- **Fenêtre fermée** : Chrome conserve le verrou `lockfile` du profil quelques
  instants après sa fermeture ; le lecteur lancé aussitôt quittait (« fenêtre
  fermée »).

## Corrections

- **Copilot / Mistral Vibe** : conversion des deux montants du bloc explicite
  en pourcentage restant (`1 392 / 20 000` → 93,04 ; `0,09 € / 255 €` →
  99,96) ; montants isolés et blocs d'un autre fournisseur ignorés ; aucune
  date inventée.
- **OpenCode Go** : connecteur à clé API (`provider-catalog` et
  `connectors.cjs`), fenêtres 5 heures / semaine / mois ; migration
  `convertOpenCodeAccount` qui retire l'ancienne session navigateur et son
  erreur.
- **Navigateur** : `waitProfileReleased` attend (au plus 8 s) la libération du
  profil avant la lecture.

## Vérifications

- Lecteurs de production rejoués sur les pages réelles : Copilot **93,04 %**
  restant, Mistral Vibe **99,96 %** restant, libellés `GitHub Copilot ·
  requêtes premium · Mois` et `Mistral Vibe · usage inclus · Mois`.
- `npm run verify`, `npm run lint` (0 erreur), `npm test` : **345/345**.
- Parseur OpenCode Go testé sur la réponse officielle documentée (fenêtres,
  pourcentages, dates ISO, refus des réponses incomplètes ou hors 0–100).

## Publication

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.23-win32-x64.zip` | `6038c76d68a0e1986971787d3ca7e70e4f184371fed3740031673f38577ba9fc` |
| `LasmiumTokensHub-Setup-0.6.23.exe` | `306eabdd65fe3f9d60e562b1f02515db45470b267e87ffcbda8f34b5e26ccd57` |

- Workflow Release du tag `v0.6.23` : **succès** (build Windows et brouillon) ;
  CI du commit `9bb1527` : **succès**.
- Secret `LASMIUM_UPDATER_PRIVATE_KEY` toujours absent : `latest.json` signé
  localement sur le ZIP réel de la release, joint, puis release publiée et
  marquée latest.
- `latest.json` public : HTTP 200, version 0.6.23, 159 391 617 octets,
  SHA-256 `6038c76d…`, signature vérifiée pour un client 0.6.22 ; ZIP
  accessible (HTTP 200) et `SHA256SUMS-0.6.23.txt` concordant.

## Limites connues

- OpenCode Go exige une **clé Go** créée dans la console OpenCode ; la
  connexion navigateur ne peut pas fournir la consommation réelle.
- Copilot et Mistral n'affichent pas de date de remise à zéro exploitable
  (le 1er du mois, sans heure ISO) : la carte n'en invente pas.
