# Lasmium TOKENS-HUB

Application desktop Windows pour suivre les abonnements, quotas et crédits de **onze fournisseurs d’IA**. Un tableau de bord et un widget dans la zone de notification regroupent les abonnements et les API avec leurs ressources restantes et leurs dates de réinitialisation.

**Version 0.6.25 — 10 décembre 2026 :** **Claude intelligent** : le forfait Claude suit le compte (Pro ↔ Max, quotas et Hebdo Fable inclus) sans reconnexion, et le projet est nettoyé de son code mort et mieux rangé. Détails dans [CHANGELOG.md](CHANGELOG.md).

L’historique complet des versions est dans [CHANGELOG.md](CHANGELOG.md) ; chaque publication est consignée dans [docs/validations/](docs/validations/).

## Utiliser l’application

**Installer** : télécharger `LasmiumTokensHub-Setup-<version>.exe` depuis la [dernière release](https://github.com/lasme-ephrem/lasmium-tokens-bar/releases/latest) et le lancer. L’installation se fait dans ton profil (`%LOCALAPPDATA%\Programs\LasmiumTokensHub`), sans droits administrateur, avec raccourcis menu Démarrer (et Bureau en option) et la case **« Lancer au démarrage de Windows »** : l’application s’ouvre alors discrètement dans la zone de notification. Le lancement au démarrage se change aussi dans **Réglages**. L’installeur n’étant pas signé, Windows SmartScreen peut demander « Informations complémentaires → Exécuter quand même ». La désinstallation (Paramètres Windows → Applications) demande si tes données doivent être conservées. Les mises à jour automatiques signées continuent de fonctionner sur l’application installée.

Version portable : lancer **`Lancer Lasmium TOKENS-HUB.cmd`** (portable personnel) ou `dist/ProvidersBar-win32-x64/LasmiumTokensHub.exe` (dossier historique conservé pour les données). Conserver tout le dossier du portable : Node.js n’est pas nécessaire sur le PC qui l’utilise. Le dossier `dist/` est généré et exclu de Git ; pour produire une distribution propre, voir la section « Fabriquer et mettre à jour » ci-dessous.

1. **Connexions** : connecter les comptes et renseigner les clés API.
2. **Vue d’ensemble** : cartes par fournisseur, ressources restantes, prochaine réinitialisation.
3. **Abonnements** : prix, échéances, périodicité et budget mensuel.
4. **Réglages** : actualisation automatique, notifications, thème (Clair / Sombre / Système), version, effacement des données.

Fermer la fenêtre conserve l’application dans la zone de notification. Un clic sur l’icône ouvre le widget ; clic droit → **Quitter** arrête l’application. L’historique et l’export JSON restent accessibles depuis le tableau de bord.

Les pourcentages indiquent les **quotas restants**. Une valeur absente reste inconnue. Chaque fenêtre garde son propre état ; épuiser une réserve ne signifie pas que toutes les réserves du fournisseur le sont. Chaque abonnement affiche ses fenêtres réellement fournies, sous les libellés **Hebdo**, **Horaire**, **Hebdo Fable** (limite Fable de Claude) et **Hebdo Argon** (réserve Argon d’Antigravity) ; une fenêtre non fournie n’est pas affichée. Les couleurs passent du rouge à zéro à l’orange (≤ 10 % ou 2 USD), au jaune (≤ 25 % ou 5 USD), puis au vert ; les seuils monétaires concernent uniquement les crédits USD. Un relevé de plus de dix minutes, en erreur ou déconnecté est signalé « Relevé ancien » sans perdre son contraste.

## Connexions et données disponibles

| Fournisseur | Connexion requise | Ressources suivies |
| --- | --- | --- |
| OpenAI GPT | Codex installé et connecté à ChatGPT | Limites et dates de remise à zéro lues via Codex |
| Anthropic Claude | Abonnement Claude via Claude Code (bouton « Connecter Claude ») | Session de 5 h, semaine, limites par modèle (Hebdo Fable) et dates |
| xAI Grok | Compte dans Chrome ou Edge dédié | Quota hebdomadaire du dashboard ; ancien panneau Usage compatible |
| Antigravity | Antigravity App ouvert et connecté à Google | Gemini et Claude/GPT : semaine + 5 h ; **Gemini 4 Argon : semaine** |
| Z.ai | Compte Token Plan dans Chrome ou Edge dédié | Semaine et 5 h |
| OpenCode Go | Clé API Go (console OpenCode) | Limites 5 h, semaine et mois, en pourcentage officiel |
| GitHub Copilot | Compte GitHub dans Chrome ou Edge dédié | Requêtes premium (ou crédits IA) du mois ; remise à zéro le 1er à 00:00 UTC |
| Mistral Vibe | Compte dans Chrome ou Edge dédié (admin Mistral) | Usage Vibe inclus du mois et usage estimé |
| OpenRouter | Clé de gestion (Management key) | Crédits achetés, consommés et restants |
| DeepSeek Platform | Clé API | Solde dans sa devise USD/CNY |
| RightNow (ex-RunInfra) | Clé d’espace de travail non restreinte (une clé RunInfra reste valable) | Solde, réservations et dépenses de période |

Les connecteurs lisent les ressources ; ils ne lancent aucun modèle et n’achètent rien. Lire le solde d’une clé ne prouve pas ses droits d’inférence sur tous les modèles.

### Comportement des connexions

- **Sessions conservées** : une session de compte web validée reste enregistrée tant que tu ne la déconnectes pas. Une lecture momentanément impossible ou un format de page inconnu conserve la connexion et le dernier relevé, affiche l’erreur et laisse le cycle de 5 minutes réessayer ; seule une déconnexion explicite efface la session.
- **Cooldowns 429** : lorsqu’une clé API (OpenRouter, DeepSeek, RightNow) reçoit un 429, l’échéance est mémorisée dans l’état public (`state.apiCooldowns`, 100 entrées maximum) et respectée après redémarrage. L’erreur reste `API_RATE_LIMIT` avec l’heure de reprise.
- **Proxy Windows** : les appels API et la lecture directe Claude passent par `session.defaultSession.fetch`, donc par la configuration réseau et proxy de Windows (comme les fenêtres de l’application).
- **Lectures bornées** : GET uniquement, redirections refusées, délai de 20 s, une seule reprise sur erreur réseau ou 502/503/504, `Retry-After` respecté et plafonné. Aucune estimation n’est inventée quand un format change : le dernier relevé est conservé avec un message.
- **Diagnostic** : `npm run doctor` liste 17 contrôles. Deux seulement sont bloquants (dossier de données et chiffrement DPAPI) ; les autres sont des avertissements actionnables.

### Grok et Grok Bot

Avec **The X Subscription**, Grok, Grok Bot et les usages Cursor éligibles consomment un même pool hebdomadaire, consultable dans [grok.com/dashboard → Usage](https://grok.com/dashboard). Lasmium TOKENS-HUB suit ce pool sans fabriquer un deuxième quota Bot. L’authentification xAI commune ne fusionne pas les comptes et ne change aucun forfait.

Les anciens forfaits SuperGrok restent distincts : le panneau Settings → Usage est conservé comme parcours compatible. Lorsqu’il affiche une **Weekly Grok Bot Limit**, Lasmium TOKENS-HUB la lit séparément de la limite SuperGrok, avec sa propre date de reset ; l’épuisement de l’une ne bloque pas artificiellement l’autre. Certains comptes historiques utilisent encore le dashboard Cursor. Un compteur absent n’est jamais déduit de l’autre quota. [Parcours et limites officiels](https://docs.x.ai/x-subscription/grok-bot), [pool hebdomadaire](https://docs.x.ai/x-subscription/usage-limits).

Pour la première connexion web, se connecter dans la fenêtre Chrome ou Edge dédiée, puis **la fermer** : Lasmium TOKENS-HUB vérifie alors la session. **Vérifier maintenant** ouvre une fenêtre visible ; laisser le lecteur terminer et effectuer soi-même un éventuel contrôle humain. Une session valide sans quota lisible conserve le dernier relevé avec un avertissement.

La lecture automatique Grok fonctionne sans fenêtre Chrome ou Edge, y compris au démarrage. Si le dashboard redirige un ancien compte vers une connexion Cursor, le lecteur essaie une seule fois le panneau d’utilisation officiel Grok, sans inspecter la page externe. Seules les actions explicites **Ouvrir mon compte** et **Vérifier maintenant** peuvent ouvrir une fenêtre visible.

### Antigravity et Argon

Garder **Antigravity App** ouvert ; aucune CLI supplémentaire n’est nécessaire. L’IDE seul ne suffit pas. Le connecteur lit le service local du processus installé et distingue **trois réserves indépendantes** : Gemini, Claude/GPT et **Gemini 4 Argon** (hebdomadaire). Il ne prête à Argon aucune limite de cinq heures ni le quota d’un autre groupe.

Argon apparaît dans les cartes, le widget et les dates. Aucun score de qualité n’est inventé. [Modèles et disponibilité](https://www.antigravity.google/docs/models), [limites des forfaits](https://www.antigravity.google/docs/plans).

### Claude

Une seule connexion : ton **abonnement Claude** (Pro ou Max), via le Claude Code officiel installé sur le PC, comme Codex pour OpenAI.

**Connexions → Anthropic Claude → Connecter Claude** : si Claude Code est déjà connecté à ton compte Claude, la lecture est immédiate ; sinon Lasmium TOKENS-HUB lance la connexion officielle (`claude auth login --claudeai`), qui s’ouvre dans ton navigateur. Le forfait (Pro, Max) et le compte sont ensuite affichés. Claude Code est toujours lancé **sans** `ANTHROPIC_API_KEY` ni `CLAUDE_CODE_OAUTH_TOKEN` : une clé API ou un jeton longue durée présents dans l’environnement ne sont jamais utilisés (le jeton longue durée n’a d’ailleurs pas accès aux quotas).

Les quotas (Horaire, Hebdo, Hebdo Fable et autres limites par modèle) sont lus auprès d’Anthropic **toutes les 5 minutes** : une lecture par minute déclenchait des refus prolongés. À l’expiration, la connexion est renouvelée **en arrière-plan par Claude Code lui-même** (une courte commande silencieuse, sans fenêtre, au plus toutes les 15 minutes) : plus besoin d’ouvrir un terminal et de taper `claude`. Si cela échoue, Lasmium TOKENS-HUB renouvelle la connexion dans le fichier officiel de Claude Code, sans jamais copier de jeton vers le renderer ou les données de l’application ; toute nouvelle connexion de Claude Code est détectée en deux secondes.

**Changement de forfait (Pro ↔ Max)** : le forfait du compte est relu avec le même jeton, au plus toutes les 15 minutes et aussitôt que les fenêtres de quota changent de forme (Hebdo Fable qui apparaît ou disparaît). Le nom du forfait de la fiche suit le compte, les quotas affichés sont ceux du forfait actuel, et un avis « Forfait passé de Max à Pro · vérifie le prix dans la fiche » reste visible 14 jours (le prix est saisi à la main : il n’est jamais modifié). Si Claude Code est déconnecté après le changement, le forfait connu localement par Claude Code est comparé au dernier relevé : un relevé d’un autre forfait est retiré plutôt que présenté comme actuel, et « Connecter Claude » relit tout.

La fiche n’a que trois états : **connecté** (« Vérifier maintenant »), **dernières valeurs affichées** avec l’heure du prochain essai automatique (réseau, service indisponible, lecture ou renouvellement limités par Anthropic : rien à faire), et **reconnexion nécessaire** (« Connecter Claude »). Le relevé local de Claude Desktop n’est plus utilisé. [Détails du protocole et de la protection des jetons](docs/architecture.md).

## Abonnements, dates et API

La fiche d’un abonnement ne demande que quatre informations : **forfait**, **prix** (et devise), **fréquence** (mensuel, annuel ou paiement unique) et **échéance** (prochain paiement, ou fin de la période payée pour un paiement unique). Les quotas, dates de remise à zéro et soldes sont lus automatiquement : plus de relevé ni de date de réinitialisation à saisir à la main.

- **Abonnements / mois** : mensuels + annuels ÷ 12, par devise.
- **Paiements uniques en cours** : affichés à part, jamais répartis sur les mois ; tous ceux qui ne sont pas terminés s’additionnent, quelle que soit leur durée, et chacun sort du total à sa date de fin.
- **Échéance dépassée** d’un mensuel ou d’un annuel : l’abonnement reste compté et passe « à vérifier » jusqu’à ce que la prochaine date soit indiquée. « Je n’ai plus cet abonnement » le retire des coûts et du suivi ; « Réactiver » demande une échéance future.

Pour une **API**, la fiche ne garde que la clé (onglet Connexion) et le **suivi des dépenses** (onglet Dépenses) : indique le montant de ta dernière recharge, puis chaque hausse du solde est comptée comme une recharge payée (« C’était un crédit offert » la retire). La vue d’ensemble affiche les **dépenses API du mois**. Le montant détecté est la hausse du solde entre deux lectures : une consommation entre-temps le sous-estime légèrement.

## Interface et accessibilité

- **Barre du haut** (comme VS Code) : marque et page à gauche, **recherche** au centre, puis **Mettre à jour** (seulement si une version est disponible), **Synchroniser**, **widget**, **thème clair/sombre** et **Réglages** ; les boutons Windows (réduire, agrandir, fermer) restent natifs.
- **Thèmes** : Clair, Sombre ou **Système (Windows)**. `system` suit `prefers-color-scheme` en direct ; les anciens inventaires gardent leur choix explicite clair ou sombre.
- **Mise en page** : navigation latérale sur desktop ; sous 900 px CSS (fenêtre réduite ou zoom), la navigation devient une **barre supérieure toujours visible**, jamais `display:none`. Lien d’évitement « Aller au contenu ».
- **Contrastes** : paires texte/fond ≥ 4,5:1 et indicateur de focus ≥ 3:1 (contrastes calculés, voir [renderer/CONTRAT-UI.md](renderer/CONTRAT-UI.md)). Aucune information portée par la couleur seule ; les niveaux sont aussi écrits.
- **Focus** : restauré après chaque rendu (navigation, filtres, fiches, synchronisation) ; sélection de texte préservée.
- **ARIA** : navigation nommée, `aria-current`, onglets de fiche `role="tab"`, jauges `role="meter"` avec valeur textuelle, zone `aria-live` pour les annonces, `role="alert"` sur les erreurs de formulaire.
- **Mouvement** : `prefers-reduced-motion` neutralise les transitions ; `forced-colors` renforce les bordures.
- **Widget** : fenêtre **360 × 660 px**, une ligne verticale par fournisseur avec toutes ses fenêtres (Claude, Antigravity) et **tous les soldes API** ; icônes 18 px, chip de niveau et valeurs colorées ; les onze fournisseurs tiennent sans défilement (barre fine de 5 px seulement si la fenêtre est réduite ou la police agrandie). Une information unique reste sur la ligne d'en-tête.
- **Version** : affichée dynamiquement depuis l’IPC `app:info` (`app.getVersion()`), jamais codée en dur.

## Données et confidentialité

| Mode | Dossier |
| --- | --- |
| Portable personnel | `dist/ProvidersBar-win32-x64/data/` (dossier historique) |
| Développement | `.local/` |
| Tests isolés et captures | `test-results/` |

`LASMIUM_DATA_DIR` permet de choisir un autre dossier ; l'ancienne variable `PROVIDERSBAR_DATA_DIR` reste acceptée pour les installations existantes. Les données incluent l'inventaire, l'historique, les réglages, les profils de connexion et `credentials.json`.

- **Clés API** : chiffrées avec Electron `safeStorage` et Windows DPAPI, liées à l’utilisateur Windows. Aucune clé n’est renvoyée au renderer ni incluse dans l’export.
- **Dossier de données** : à chaque démarrage, son héritage ACL est retiré et seuls l’utilisateur courant et `SYSTEM` y ont accès (`icacls`). Un échec produit un avertissement, jamais un blocage.
- **Sessions web** : chaque fournisseur utilise un profil ou une partition isolés. Les navigateurs de connexion sont pilotés par un **pipe local** (`--remote-debugging-pipe`) ; aucun port TCP de débogage n’est ouvert par les lecteurs de comptes. Un port local n’existe qu’en **mode diagnostic explicite** (`--remote-debugging-port`), utilisé par `npm run verify:connections` et `npm run update:portable`.
- **Purge au démarrage** : fichiers `.tmp` interrompus, port de diagnostic obsolète (sauf en mode diagnostic), sauvegardes de migration au-delà des trois plus récentes, profils de navigateur temporaires orphelins.
- **Historique** : plafonné à **20 000 relevés** (≈ 7 jours à onze fournisseurs avec l’actualisation de 5 minutes) ; les plus anciens sont purgés.
- **Export** : document JSON autonome `{ app, version, exportedAt, inventory, settings, manualResets, history }`, **sans** session, sans identité et sans empreinte de clé. La restauration depuis l’export n’est pas proposée.
- **Effacer mes données** (Réglages, double confirmation) : supprime `state.json`, `credentials.json`, les profils de navigateur, les sauvegardes et les caches, puis réinitialise l’inventaire. Refusé pendant une synchronisation.
- **Télémétrie** : aucune. Lasmium TOKENS-HUB n’envoie aucune donnée d’usage à un serveur Lasmium TOKENS-HUB.

Détails complets et limites : [politique de confidentialité](PRIVACY.md) et [politique de sécurité](SECURITY.md) (modèle de menace, signalement privé, hors périmètre).

**Ne jamais distribuer le dossier `data/`, `.local/` ou les profils de navigateur.** Ils sont exclus de Git. Les erreurs conservent les dernières valeurs connues ; un format inconnu ne devient jamais une estimation de crédit ou de quota. Les devises ne sont pas converties.

## Développement et vérification

Prérequis : **Windows x64**, **Node.js ≥ 24**, npm. Chrome ou Edge est requis pour les comptes web ; Codex, Claude et Antigravity seulement pour les lecteurs concernés.

```powershell
npm ci
npm start
```

| Commande | Rôle |
| --- | --- |
| `npm test` | Suite unitaire déterministe : formats, erreurs, concurrence, migrations, chiffrement, cooldowns, sécurité et télémétrie zéro |
| `npm run test:coverage` | Même suite avec couverture de code Node (`--experimental-test-coverage`) |
| `npm run verify` | Vérification syntaxique de tous les `.cjs`/`.js` du dépôt (`node --check`) |
| `npm run lint` | Syntaxe + ESLint (`eslint.config.cjs`, règles `recommended` uniquement, aucune règle de style) |
| `npm run lint:fix` | Même contrôle, en appliquant les corrections automatiques d'ESLint |
| `npm run doctor` | Diagnostic lecture seule des prérequis (17 contrôles, `--json` disponible) |
| `npm run test:desktop` | Intégration Electron : inventaire, IPC, chiffrement, persistance, widget |
| `npm run test:resources:desktop` | Couleurs et épuisement de chaque limite dans les deux vues et les deux thèmes |
| `npm run test:claude:desktop` | Connexion Claude en un clic (Claude Code simulé), pannes, reprise, renouvellement limité |
| `npm run preview` | Aperçu en lecture seule, sans comptes ni clés, sur `http://127.0.0.1:4317` |
| `npm run package` | Construire ou actualiser le portable personnel, données conservées |
| `npm run package:release` | Construire un dossier versionné neuf, sans données personnelles |
| `npm run release:artifacts` | Créer l'archive ZIP et son empreinte SHA-256 de la release construite |
| `npm run release:verify` | Contrôler l'archive produite : extraction avec le code de l'application, fichiers indispensables, version, absence de `data/`, SHA-256 |
| `npm run update:portable` | Remplacer uniquement les ressources du portable personnel |
| `npm run verify:connections` | Lectures réelles via le portable démarré en mode diagnostic |

Les tests unitaires n’utilisent ni Electron, ni réseau, ni compte réel. Les tests Electron et les smoke tests nécessitent une session Windows interactive (DPAPI, fenêtres Chromium) ; ils utilisent des dossiers de données isolés et des réponses simulées.

**Intégration continue** : trois workflows sur `windows-latest` et Node 24. [`ci.yml`](.github/workflows/ci.yml) exécute un job **tests** obligatoire (`npm ci`, `npm run verify`, `npm run lint`, `npm test`, `npm run connectors:canary` hors ligne, `npm audit --omit=dev`) et un job **smoke-electron** *best-effort* (`continue-on-error`) pour les trois smoke tests, avec artefacts `test-results/`. Un échec du job smoke reste visible mais ne bloque pas la fusion ; la validation de release exécute les smoke tests sur une machine Windows interactive. [`release.yml`](.github/workflows/release.yml) fabrique, contrôle et dépose les fichiers d'une version sur un tag `v*` (ou à blanc, à la main) et prépare un **brouillon** de release GitHub ; [`canary-live.yml`](.github/workflows/canary-live.yml) lance le canary avec de vraies clés, à la demande. Détails dans [docs/maintenance.md](docs/maintenance.md).

### Diagnostic réel des connexions

Quitter le portable, puis le lancer avec `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` et exécuter `npm run verify:connections`. Le script vérifie le chemin exact de l’interface, synchronise les connexions déjà suivies et écrit `test-results/connections-live.json`, sans identité, clé, cookie ni montant de portefeuille. `--include-inactive` vérifie aussi les services expirés ou en pause. Quitter puis relancer normalement pour fermer le port de diagnostic. Voir [docs/maintenance.md](docs/maintenance.md).

## Fabriquer et mettre à jour

Validation locale, puis fabrication et contrôle de l'archive :

```powershell
npm ci
npm run verify
npm test
npm run test:desktop
npm run test:resources:desktop
npm run test:claude:desktop
npm run package:release
npm run release:artifacts
npm run release:verify
npm run package:installer
```

`npm run package:installer` construit `dist/LasmiumTokensHub-Setup-<version>.exe` avec **Inno Setup 6** (`winget install JRSoftware.InnoSetup`) et ajoute son empreinte à `SHA256SUMS-<version>.txt`. L’exécutable porte l’icône et le nom de Lasmium TOKENS-HUB (ressources réécrites par `scripts/exe-resources.cjs`).

La distribution propre est créée dans `dist/LasmiumTokensHub-<version>-win32-x64/` ; la commande refuse un dossier de release déjà existant. `npm run release:artifacts` produit l'archive ZIP et `dist/SHA256SUMS-<version>.txt`, et refuse d'archiver une release contenant un dossier de données personnelles. `npm run release:verify` réextrait l'archive avec le même code que la mise à jour automatique et contrôle les fichiers indispensables, la version, l'absence de `data/` et l'empreinte SHA-256. Le portable personnel reste dans `dist/ProvidersBar-win32-x64/`, à côté de ses données.

**Publier une version** : aligner `package.json`, `CHANGELOG.md` et ce README, puis pousser un tag `vX.Y.Z` identique à la version. Le workflow [`release.yml`](.github/workflows/release.yml) rejoue les vérifications sur un runner Windows, fabrique l'archive, la contrôle, extrait les notes de la section correspondante du CHANGELOG et crée un **brouillon** de release GitHub avec le ZIP et `SHA256SUMS-<version>.txt`. Le manifeste `latest.json` de mise à jour automatique est signé et joint par le workflow si le secret `LASMIUM_UPDATER_PRIVATE_KEY` est défini ; sinon, le signer localement (`npm run updater:sign`) et le joindre à la main avant de publier la release. Un lancement manuel du workflow est un essai à blanc : mêmes fichiers, conservés 7 jours en artefact, sans toucher aux releases. Détails et portée du secret dans [docs/updates.md](docs/updates.md).

Les ressources applicatives sont préparées dans un dossier temporaire puis remplacées ensemble : les fichiers retirés des sources ne subsistent pas dans l’installation. `npm run update:portable` conserve `data/` et les sessions, ferme l’ancien processus s’il est joignable en diagnostic, puis nécessite de relancer l’application ; sinon, la quitter manuellement avant la mise à jour. Le packaging inclut les dépendances de production (`proper-lockfile`, `yauzl` et leurs dépendances) et leurs notices.

L’exécutable et l’installeur **ne sont pas signés** (aucun certificat Authenticode) ; conserver toutes les licences et notices du dossier distribué. La mise à jour automatique du portable repose sur le manifeste `latest.json` signé Ed25519 et sur l'empreinte SHA-256 de l'archive, pas sur un certificat Authenticode : SmartScreen peut demander une confirmation. La génération de la clé, la signature du manifeste et la publication sont décrites dans [docs/updates.md](docs/updates.md).

## Limites connues

- **Lectures réelles** : le service local Antigravity et le solde OpenRouter sont vérifiés sur une machine réelle (voir [docs/validations/validation-0.3.4.md](docs/validations/validation-0.3.4.md)). Les lectures authentifiées des fournisseurs (clés API, sessions web) restent à rejouer après chaque changement de service.
- Les lecteurs web (Grok, Z.ai, OpenCode Go, GitHub Copilot, Mistral Vibe, bases Antigravity) dépendent des pages et services officiels, qui peuvent changer sans préavis. Un format inconnu produit une erreur, jamais une estimation.
- Claude exige Claude Code installé et connecté à un abonnement Claude ; Anthropic peut limiter temporairement la lecture ou le renouvellement (dernières valeurs affichées).
- L’export JSON n’est pas restaurable depuis l’interface ; la connexion des comptes et des clés doit être refaite.
- L’application liste les abonnements et les API ; elle ne classe plus les modèles et n’embarque plus de catalogue de prix.
- L’audit d’accessibilité est statique (structure ARIA et contrastes calculés) ; un essai avec lecteur d’écran (NVDA, Narrator) reste recommandé.
- Windows x64 uniquement ; Node.js n’est requis que pour le développement et le packaging.

## Structure et documentation

```text
main.cjs, preload.cjs   processus principal (cycle de vie, fenêtres, IPC, état) et pont IPC limité
lib/                    logique métier sans Electron : stockage, migrations, connecteurs, lecteurs de comptes,
                        mise à jour signée, sécurité des fenêtres et des données, diagnostic, export nettoyé
renderer/               interface (shell, cartes, pages, widget, thèmes) ; contrat dans renderer/CONTRAT-UI.md
assets/                 logos des fournisseurs, polices, marque, packs de connecteurs signés
installer/              script Inno Setup de l’installeur
scripts/                fabrication, signature, diagnostic, smoke tests Electron
tests/                  tests unitaires (tests/*.test.cjs), aides (tests/support/) et fixtures (tests/fixtures/)
docs/                   architecture, maintenance, mises à jour, matrice des fournisseurs, runbook,
                        validations/ (une par version publiée) et archive/ (audits de la refonte 0.3)
```

- [Architecture, IPC et modèles de données](docs/architecture.md)
- [Maintenance et procédures de validation](docs/maintenance.md)
- [Mises à jour automatiques signées](docs/updates.md)
- [Matrice des fournisseurs](docs/provider-matrix.md) · [runbook des connecteurs](docs/runbook-connectors.md)
- [Contrat de l’interface](renderer/CONTRAT-UI.md)
- [Validations par version](docs/validations/) · [Historique des versions](CHANGELOG.md)
- [Politique de sécurité](SECURITY.md) · [Confidentialité](PRIVACY.md)
- [Provenance des logos](assets/providers/sources.json)

Les logos appartiennent à leurs fournisseurs. La police **Inter Variable** est distribuée sous licence **SIL Open Font License 1.1** (`assets/fonts/LICENSE-Inter.txt`). Le concept de suivi dans la zone de notification est inspiré de [CodexBar](https://codexbar.app/).
