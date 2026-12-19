# Validation 0.6.29

Date : 19 décembre 2026
Commit : `2891891` — tag `v0.6.29`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.29

Version corrective : Antigravity se lit de nouveau.

## Origine

Signalement de l'utilisateur : la lecture Antigravity ne fonctionne plus. État de
l'application installée (0.6.28) : dernier succès le 18/12 à 19:17 UTC, puis
« Lecture Antigravity impossible » (70 échecs). Ce message signifie que le
service est détecté mais que chaque requête de quota échoue.

Diagnostic (jetons masqués) : Antigravity 2.42.0, service lancé avec
`--https_server_port 0` ; son fichier `~/.gemini/antigravity/daemon/hub_56573.json`
porte `httpsPort: 0`, `httpPort: 56573`. Le lecteur excluait le port HTTP et
interrogeait en HTTPS 15 autres ports du processus : `EPROTO`, HTTP 401 ou
connexion refusée. En HTTP sur 56573 avec le jeton du fichier : HTTP 200.

## Correctif

- `discoverServers` : chaque cible porte son protocole ; sans port HTTPS valide
  dans le fichier hub du processus vérifié, son `httpPort` (s'il est écouté par
  ce processus) est interrogé en premier, en HTTP. Avec un port HTTPS valide,
  comportement 2.34 inchangé.
- `readQuotaSummary` : `node:http` pour une cible HTTP, toujours sur
  `127.0.0.1` ; exception de certificat limitée aux cibles HTTPS.

## Contrôles

- `npm run lint` (0 erreur), `npm test` (**358/358**, dont un test du cas 2.42 :
  ordre et protocole des ports, port non écouté ignoré, jeton d'ancienne
  session jamais utilisé, lecteur qui suit le protocole), smokes `test:desktop`
  et `test:resources:desktop` **PASS**.
- Lecteur du dépôt sur l'Antigravity réel : Gemini · Semaine 19, Gemini ·
  5 heures 86, Claude et GPT · Semaine 100, Claude et GPT · 5 heures 100.
- Application packagée hors du dépôt, sur une copie de l'état (autres sessions
  retirées, lectures automatiques coupées) : lecture en 3 s, aucune erreur,
  carte « Synchronisé ».
- Non vérifié : la mise à jour de l'application installée de l'utilisateur.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.29-win32-x64.zip` | `bb17f4f4345eda54d03963116495b771b363501aa77498d476728172b4e5c694` |
| `LasmiumTokensHub-Setup-0.6.29.exe` | `7db04ea7e0ece60badf687a7ad96d044e205387879345cb52e243d50c8f89816` |

- Empreintes identiques à `SHA256SUMS-0.6.29.txt` après téléchargement du brouillon.
- `latest.json` signé localement ; signature valide avec `lib/updater-public.pem`
  et plus récent pour des clients 0.6.28 et 0.6.27 ; ZIP et installeur
  accessibles (HTTP 200).
- Workflow Release vert ; CI du commit de la version verte.
