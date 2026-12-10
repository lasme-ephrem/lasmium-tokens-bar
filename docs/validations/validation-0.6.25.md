# Validation 0.6.25

Date : 10 décembre 2026
Commit : `9e9623e` — tag `v0.6.25`
Release : https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/tag/v0.6.25

Version « Claude intelligent et nettoyage ».

## Audit des versions 0.6.22 à 0.6.24 (travail de zcode)

Retrait d'Ollama (fiche, historique, santé, cooldowns, partition Electron, profil
Chrome), ajout d'OpenCode Go (clé API), GitHub Copilot et Mistral Vibe
(portails web), règle « une fenêtre épuisée bloque OpenCode Go » : cohérents
entre code, tests et documentation. Sur l'application installée, les trois
nouveaux abonnements et les trois API étaient en santé « ok » avec un relevé du
jour. Restes relevés et corrigés : versions publiées non mises à jour dans
SECURITY, PRIVACY, maintenance et updates (0.6.21), pas de `.zcode/` dans
`.gitignore`.

## Claude : le forfait suit le compte

Origine : après le passage de Max à Pro, la fiche gardait un relevé Max (avec
« Hebdo Fable ») : le forfait n'était lu qu'au clic sur « Connecter Claude »,
et la connexion, révoquée, n'était plus relue (état réel : dernier relevé du
27 novembre, santé `auth`, Claude Code déconnecté).

- `lib/claude-plan.cjs` : forfait du compte lu avec le jeton de Claude Code
  (`GET /api/oauth/profile`, `organization.organization_type` et
  `rate_limit_tier`, endpoint et champs confirmés dans le code de Claude Code
  lui-même), au plus toutes les 15 min, aussitôt que les libellés de fenêtres
  changent et après chaque reconnexion ; hors connexion, forfait local (cache du
  profil de `~/.claude.json`, prioritaire sur `subscriptionType` des
  identifiants, périmé après un changement de forfait).
- `provider-flows.cjs` : mise à jour du forfait de la fiche, avis
  `planChange` (14 jours), retrait d'un relevé d'un autre forfait quand la
  lecture directe est impossible ; minuteur sans réseau.
- Toujours sans le site claude.ai.

Vérifications :

- État réel copié, application packagée hors du dépôt, Claude déconnecté : le
  relevé Max périmé disparaît, forfait « Pro », avis affiché.
- **Connexion réelle** (compte de l'utilisateur, passé à Pro) : forfait lu
  « Pro » depuis le profil, 5 heures 52 %, semaine 93 %, aucune fenêtre Fable,
  notice « Forfait détecté : Pro · vérifie le prix dans la fiche ».
- Smoke Claude (Electron, réseau simulé) : scénario Max 5x → Pro → Max 20x
  (forfait, fenêtres, avis, aucune requête vers claude.ai) ; 5 passages
  consécutifs.
- Non vérifié sur le compte réel : le passage effectif Pro → Max (la première
  fois, une reconnexion par « Connecter Claude » sera probablement nécessaire,
  la connexion étant révoquée lors d'un changement de forfait).

## Nettoyage

Code retiré : lecteur web claude.ai, garde des fenêtres de connexion
intégrées (`secureAccountWindow`…), chaînes de stratégies de repli, instance de
lecture Claude inutilisée, `RECONNECT_CODES`, 15 règles CSS de l'ancienne barre
du haut, `providerById`, `quotaSlotLabel`, étape de smoke sur le lecteur web
Claude. Rangement : `tests/fixtures/connectors/`, `tests/support/`,
`scripts/canary-env.cjs`, `docs/validations/`, README ramené de 420 à environ
220 lignes (l'historique reste dans CHANGELOG), liens relatifs vérifiés
(0 cassé). Artefacts générés supprimés en local (anciens builds, archives et
résultats de tests, environ 10 Go) ; les clés de signature de `.local/` et le
dossier de données du portable sont conservés.

## Contrôles

`npm run lint` (0 erreur), `npm test` (**354/354**), smokes `test:desktop`,
`test:claude:desktop`, `test:resources:desktop` **PASS**. Un test unitaire
(`packaging`, aperçu) a échoué deux fois sous forte charge machine, sans
reproduction sur 6 exécutions seules.

## Artefacts publiés

| Fichier | SHA-256 |
| --- | --- |
| `LasmiumTokensHub-0.6.25-win32-x64.zip` | `a75bc7f1c562cec4d1730c338856d5086fc5e1f2d40c58235eace269d3b7baec` |
| `LasmiumTokensHub-Setup-0.6.25.exe` | `794f5041f4f9d8a2129e09c25981e5bd263f7845505f9cb22474447d9e3cf3c0` |

- Empreintes identiques à `SHA256SUMS-0.6.25.txt` après téléchargement du brouillon.
- `latest.json` signé localement ; signature valide avec `lib/updater-public.pem`
  et plus récent pour des clients 0.6.24 et 0.6.23 ; ZIP et installeur
  accessibles (HTTP 200).
- Workflow Release vert ; CI du commit de la version verte.
