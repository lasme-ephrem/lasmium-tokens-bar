# Validation 0.6.24

Date : 6 décembre 2026
Version : 0.6.24 (corrective ; commit et artefacts consignés à la publication)

Version **corrective** : OpenCode Go — une fenêtre épuisée bloque le service.

## Origine

Relevé réel de l'utilisateur (0.6.23) : `5 heures` 100 % restant, `Semaine`
0 %, `Mois` 50 %. Le service était pourtant inutilisable (limite hebdomadaire
atteinte), mais la carte affichait « Suffisant » : pour les abonnements,
`providerResourceLevel()` écartait les fenêtres à 0 pour ne garder que le
meilleur niveau restant. Cette règle est adaptée aux limites de modèle
indépendantes (Claude « Fable », Antigravity « Argon »), pas aux plafonds
imbriqués d'OpenCode Go.

## Règle appliquée

- Les fenêtres 5 heures, semaine et mois d'OpenCode Go sont **imbriquées** :
  une fenêtre épuisée bloque tout le service.
- Priorité : **mois > semaine > 5 heures** (une limite mensuelle atteinte prime
  sur l'hebdomadaire, qui prime sur l'horaire).
- `status: rate-limited` de l'endpoint vaut fenêtre épuisée, même si `percent`
  n'a pas atteint 100.

## Corrections

- `lib/connectors.cjs` : `remaining` forcé à 0 si `rate-limited` ou 100 % ;
  le relevé porte `quotaBlocked` et `quotaBlockingLabel` (fenêtre prioritaire).
- `renderer/views-cards.js` : `quotaBlock()` (drapeau, sinon recalcul pour un
  ancien relevé d'OpenCode Go) ; `providerResourceLevel()` renvoie `empty` ;
  `resourceNotice()` affiche « Bloqué · limite hebdomadaire/mensuelle/horaire
  atteinte · reprise le … ».
- Le widget réutilise les mêmes fonctions : puce « Épuisé » ; la raison du blocage est lue sur la carte.
- Les autres fournisseurs sont inchangés : une limite de modèle à 0 reste
  locale.

## Vérifications

- Parseur : cas réel (5 h 100, semaine 0, mois 50) → bloqué `Semaine` ;
  mois épuisé → `Mois` ; 5 h seul → `5 heures` ; `rate-limited` à 40 % → 0.
- `npm run verify`, `npm run lint` (0 erreur), `npm test` : **346/346**.
- Smoke desktop : carte OpenCode Go « Bloqué · limite hebdomadaire atteinte ·
  reprise le 7 déc. », puce « Épuisé » sur la carte et dans le widget.

## Publication

À compléter après le workflow Release (commit, tag, empreintes, signature).
