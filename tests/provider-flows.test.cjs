'use strict';
// Tests unitaires de la fabrique createProviderFlows : parcours Claude et
// Antigravity exercés sans Electron, sans réseau et sans horloge réelle. Chaque
// service injecté par main.cjs est remplacé par un double observable ; les
// timers (setInterval) et la date sont simulés par node:test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { createProviderFlows, CLAUDE_CONNECTED_MESSAGE } = require('../lib/provider-flows.cjs');
const { assertSnapshot, healthSuccess, healthFailure, strategyFor } = require('../lib/connector-contract.cjs');

const T0 = Date.parse('2026-11-04T10:00:00.000Z');
const MINUTE = 60 * 1000;
const DATA_DIR = path.join(os.tmpdir(), 'lasmium-provider-flows-tests');

// --- Outils ------------------------------------------------------------------

// Horloge simulée : setInterval/clearInterval et Date (Date.now, new Date()).
// Les rappels des timers sont asynchrones : `flush` vide les microtâches en
// attente après chaque avancée.
function clock(t, now = T0) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now });
  const flush = async () => { for (let round = 0; round < 10; round++) await new Promise(resolve => setImmediate(resolve)); };
  return {
    flush,
    tick: ms => t.mock.timers.tick(ms),
    async advance(ms) { t.mock.timers.tick(ms); await flush(); },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function coded(code, message = code) { return Object.assign(new Error(message), { code }); }

function claudeSnapshotAt(ms, extra = {}) {
  return {
    updatedAt: new Date(ms).toISOString(), connectorVersion: 'claude-live-v1', quotaRemaining: 80,
    quotaWindows: [{ label: '5 heures', remaining: 80, resetAt: null }, { label: 'Semaine', remaining: 91, resetAt: null }],
    ...extra,
  };
}
function antigravitySnapshotAt(ms, extra = {}) {
  return {
    updatedAt: new Date(ms).toISOString(), connectorVersion: 'antigravity-local-v1', quotaRemaining: 70,
    quotaWindows: [{ label: 'Gemini · Semaine', remaining: 70, resetAt: null }, { label: 'Claude/GPT · Semaine', remaining: 85, resetAt: null }],
    ...extra,
  };
}

// --- Harnais -------------------------------------------------------------------

// Reproduit l'injection faite par main.cjs : record / markHealth* s'appuient
// sur le contrat réel (validation, santé, stratégie), les lecteurs sont des
// doubles reconfigurables via `services`, et `calls` trace l'ordre des effets.
function harness() {
  const providers = ['claude', 'antigravity'].map(id => ({
    id, name: id, active: true, subscriptionStatus: 'active', accountSession: null, snapshot: null, error: null, lastAttempt: null,
  }));
  const state = { providers, connectorHealth: {}, settings: { autoRefresh: true }, history: [] };
  const calls = [];
  const busy = new Map();
  const disconnecting = new Set();
  const flags = { quitting: false, stateless: false };
  const services = {
    claudeRead: async () => claudeSnapshotAt(Date.now()),
    cliSubscription: async () => identity(),
    cliLogin: async () => identity(),
    antigravityRead: async () => antigravitySnapshotAt(Date.now()),
    // Forfait local (profil mis en cache par Claude Code) : inconnu par défaut.
    localClaudePlan: async () => null,
    syncOne: async () => {},
  };
  // Comme lib/claude-live-usage.cjs : un succès programme la prochaine lecture
  // (une minute), un échec retient son code et un cooldown (cinq minutes ici).
  const claudeReader = {
    reads: 0,
    credentialsChanges: 0,
    status: { nextAttemptAt: null, errorCode: null },
    info: () => ({ ...claudeReader.status }),
    async read() {
      claudeReader.reads++;
      try {
        const snapshot = await services.claudeRead();
        claudeReader.status = { nextAttemptAt: new Date(Date.now() + MINUTE).toISOString(), errorCode: null };
        return snapshot;
      } catch (error) {
        claudeReader.status = { nextAttemptAt: new Date(Date.now() + 5 * MINUTE).toISOString(), errorCode: error.code || null };
        throw error;
      }
    },
    // Comme le vrai lecteur : un fichier de jeton réécrit lève un cooldown d'authentification.
    credentialsChanged() {
      claudeReader.credentialsChanges++;
      if (claudeReader.status.errorCode?.startsWith('auth-')) claudeReader.status = { nextAttemptAt: null, errorCode: null };
    },
  };
  function record(p, snapshot) {
    assertSnapshot(p.id, snapshot);
    p.snapshot = snapshot;
    p.error = null;
    state.connectorHealth[p.id] = healthSuccess(state.connectorHealth[p.id], { providerId: p.id, strategy: strategyFor(p), snapshot });
    state.history.unshift({ providerId: p.id, ...snapshot });
    calls.push(['record', p.id, snapshot.updatedAt]);
  }
  function markHealthSuccess(p, snapshot) {
    state.connectorHealth[p.id] = healthSuccess(state.connectorHealth[p.id], { providerId: p.id, strategy: strategyFor(p), snapshot });
    calls.push(['markHealthSuccess', p.id]);
  }
  function markHealthFailure(p, error) {
    state.connectorHealth[p.id] = healthFailure(state.connectorHealth[p.id], { providerId: p.id, strategy: strategyFor(p), error });
    calls.push(['markHealthFailure', p.id, error.code || null]);
  }
  const flows = createProviderFlows({
    dataDir: DATA_DIR,
    getState: () => (flags.stateless ? undefined : state),
    provider: id => { const p = providers.find(item => item.id === id); if (!p) throw new Error('Service inconnu.'); return p; },
    isTracked: p => Boolean(p.active && p.subscriptionStatus === 'active'),
    disconnecting,
    busy,
    isQuitting: () => flags.quitting,
    broadcast: () => { calls.push('broadcast'); },
    persist: async () => { calls.push('persist'); },
    publicState: () => ({ providers: providers.map(p => ({ ...p })), connections: flows.info() }),
    record,
    markHealthSuccess,
    markHealthFailure,
    syncOne: (id, options) => { calls.push(['syncOne', id, options]); return services.syncOne(id, options); },
    claudeReader,
    readLocalClaudePlan: () => { calls.push(['local-plan']); return services.localClaudePlan(); },
    claudeCli: {
      subscription: () => { calls.push(['cli-status']); return services.cliSubscription(); },
      login: () => { calls.push(['cli-login']); return services.cliLogin(); },
    },
    antigravityTransport: { fetchAntigravityQuota: () => { calls.push(['antigravity']); return services.antigravityRead(); } },
  });
  const p = Object.fromEntries(providers.map(item => [item.id, item]));
  const labels = () => calls.map(call => (Array.isArray(call) ? call[0] : call));
  const first = label => labels().indexOf(label);
  const count = label => labels().filter(item => item === label).length;
  const find = label => calls.find(call => Array.isArray(call) && call[0] === label);
  const all = label => calls.filter(call => Array.isArray(call) && call[0] === label);
  return { flows, state, p, calls, labels, first, count, find, all, busy, disconnecting, flags, services, claudeReader };
}

const idle = { status: 'idle', message: '' };
// Identité renvoyée par `claude auth status` pour un abonnement Max.
function identity() { return { loggedIn: true, method: 'claude.ai', subscription: 'max', plan: 'Max', email: 'moi@example.test' }; }

// --- Fabrique ------------------------------------------------------------------

test('la fabrique démarre à l’état idle et tolère l’absence d’isQuitting', async () => {
  const flows = createProviderFlows({ getState: () => undefined });
  assert.deepEqual(flows.info(), { claude: idle, antigravity: idle });
  assert.deepEqual(flows.pending(), []);
  assert.doesNotThrow(() => flows.syncClaudeWhenDue());
  await flows.closeAll({ reset: true });
  assert.equal('openOrcaAccount' in flows, false, 'OrcaRouter retiré en 0.6.17');
});

// --- Claude ------------------------------------------------------------------
// Une seule connexion : l'abonnement Claude via Claude Code (comme Codex).

const fableSnapshotAt = ms => claudeSnapshotAt(ms, {
  connectorVersion: 'claude-live-usage-v1',
  quotaWindows: [
    { label: '5 heures', remaining: 89, resetAt: null },
    { label: 'Semaine', remaining: 77, resetAt: null },
    { label: 'Fable · Semaine', remaining: 64, resetAt: null },
  ],
});

test('verifyClaude lit les quotas de l’abonnement et enregistre la session claude-live-local', async t => {
  clock(t);
  const h = harness();
  const live = fableSnapshotAt(T0);
  h.services.claudeRead = async () => live;
  const result = await h.flows.verifyClaude();
  assert.equal(h.claudeReader.reads, 1);
  assert.equal(h.claudeReader.credentialsChanges, 0, 'une lecture automatique ne lève aucun cooldown');
  assert.deepEqual(h.p.claude.accountSession, { kind: 'claude-live-local' });
  assert.equal(h.p.claude.snapshot, live);
  assert.ok(h.p.claude.snapshot.quotaWindows.some(window => window.label === 'Fable · Semaine'));
  assert.equal(h.p.claude.lastAttempt, new Date(T0).toISOString());
  assert.equal(h.p.claude.error, null);
  const nextRefresh = new Date(T0 + MINUTE).toISOString();
  assert.deepEqual(h.p.claude.claudeSync, { nextAttemptAt: nextRefresh, errorCode: null }, 'le cooldown du lecteur est persisté');
  assert.equal(h.state.connectorHealth.claude.strategy, 'claude-direct');
  assert.deepEqual(result.connections.claude, { status: 'connected', message: CLAUDE_CONNECTED_MESSAGE, nextAttemptAt: nextRefresh, errorCode: null });
  assert.deepEqual(h.labels().slice(-2), ['persist', 'broadcast']);
  assert.equal(h.count('cli-status') + h.count('cli-login'), 0, 'une lecture n’interroge pas Claude Code');
  // Même relevé : pas de doublon d'historique ; « Vérifier » lève le cooldown.
  await h.flows.verifyClaude({ manual: true });
  assert.equal(h.claudeReader.credentialsChanges, 1);
  assert.equal(h.count('record'), 1);
  assert.equal(h.count('markHealthSuccess'), 1);
  assert.equal(h.state.history.length, 1);
});

test('verifyClaude conserve l’identité de l’abonnement et convertit une ancienne session Claude Desktop', async t => {
  clock(t);
  const h = harness();
  h.p.claude.accountSession = { kind: 'claude-live-local', plan: 'Max', email: 'moi@example.test' };
  await h.flows.verifyClaude();
  assert.deepEqual(h.p.claude.accountSession, { kind: 'claude-live-local', plan: 'Max', email: 'moi@example.test' });
  const old = harness();
  old.p.claude.accountSession = { kind: 'claude-desktop-local', resumeLiveAfter: new Date(T0).toISOString() };
  await old.flows.verifyClaude();
  assert.deepEqual(old.p.claude.accountSession, { kind: 'claude-live-local' }, 'plus de mode Claude Desktop');
  assert.equal(old.claudeReader.reads, 1);
});

test('un échec de lecture conserve les dernières valeurs, sans repli, avec un message clair', async t => {
  clock(t);
  for (const code of ['rate-limit', 'auth-rate-limit', 'network', 'auth-required']) {
    const h = harness();
    const previous = claudeSnapshotAt(T0 - 30 * MINUTE);
    h.p.claude.accountSession = { kind: 'claude-live-local', plan: 'Max' };
    h.p.claude.snapshot = previous;
    h.services.claudeRead = async () => { throw coded(code, `Message ${code}.`); };
    await assert.rejects(h.flows.verifyClaude(), { code, message: `Message ${code}.` }, code);
    assert.equal(h.p.claude.snapshot, previous, `${code} : dernières valeurs conservées`);
    assert.deepEqual(h.p.claude.accountSession, { kind: 'claude-live-local', plan: 'Max' }, code);
    assert.equal(h.p.claude.error, `Message ${code}.`, code);
    assert.equal(h.count('record'), 0, code);
    assert.equal(h.count('markHealthFailure'), 1, code);
    assert.equal(h.state.connectorHealth.claude.strategy, 'claude-direct', code);
    const info = h.flows.info().claude;
    assert.equal(info.status, 'error', code);
    assert.equal(info.errorCode, code, code);
    assert.equal(info.nextAttemptAt, new Date(T0 + 5 * MINUTE).toISOString(), `${code} : prochain essai exposé`);
    assert.deepEqual(h.flows.pending(), [], code);
  }
});

test('connectClaude : Claude Code déjà connecté à l’abonnement, lecture immédiate sans navigateur', async t => {
  clock(t);
  const h = harness();
  h.services.claudeRead = async () => fableSnapshotAt(T0);
  const result = await h.flows.connectClaude();
  assert.equal(h.count('cli-status'), 1);
  assert.equal(h.count('cli-login'), 0, 'aucune connexion navigateur quand Claude Code est déjà connecté');
  assert.deepEqual(h.p.claude.accountSession, { kind: 'claude-live-local', plan: 'Max', email: 'moi@example.test' });
  assert.equal(h.p.claude.plan, 'Max', 'le forfait est renseigné automatiquement');
  assert.equal(h.claudeReader.credentialsChanges, 1);
  assert.equal(result.connections.claude.status, 'connected');
});

test('connectClaude ouvre la connexion officielle si Claude Code n’est pas connecté ou pas sur l’abonnement', async t => {
  clock(t);
  for (const code of ['auth-unavailable', 'not-subscription']) {
    const h = harness();
    h.services.cliSubscription = async () => { throw coded(code); };
    const states = [];
    h.services.cliLogin = async () => { states.push(h.flows.info().claude.status); return identity(); };
    await h.flows.connectClaude();
    assert.equal(h.count('cli-login'), 1, code);
    assert.deepEqual(states, ['waiting'], `${code} : « termine la connexion dans ton navigateur » pendant la connexion`);
    assert.deepEqual(h.p.claude.accountSession, { kind: 'claude-live-local', plan: 'Max', email: 'moi@example.test' }, code);
    assert.equal(h.flows.info().claude.status, 'connected', code);
  }
  // Connexion présente mais refusée par Anthropic : nouvelle connexion, puis lecture.
  const h = harness();
  let reads = 0;
  h.services.claudeRead = async () => { if (reads++ === 0) throw coded('auth-required', 'Connexion Claude expirée.'); return fableSnapshotAt(T0); };
  await h.flows.connectClaude();
  assert.equal(h.count('cli-login'), 1);
  assert.equal(h.claudeReader.reads, 2);
  assert.equal(h.p.claude.error, null);
});

test('connectClaude rapporte un échec de connexion ou un Claude Code absent sans toucher aux valeurs', async t => {
  clock(t);
  const h = harness();
  const previous = claudeSnapshotAt(T0 - MINUTE);
  h.p.claude.snapshot = previous;
  h.services.cliSubscription = async () => { throw coded('auth-unavailable'); };
  h.services.cliLogin = async () => { throw coded('login-failed', 'La connexion à Claude n’a pas abouti.'); };
  await assert.rejects(h.flows.connectClaude(), { code: 'login-failed' });
  assert.equal(h.p.claude.snapshot, previous);
  assert.equal(h.claudeReader.reads, 0);
  assert.deepEqual(h.flows.info().claude, { status: 'error', message: 'La connexion à Claude n’a pas abouti.', errorCode: 'login-failed' });
  const missing = harness();
  missing.services.cliSubscription = async () => { throw coded('cli-missing', 'Claude Code n’est pas installé sur ce PC.'); };
  await assert.rejects(missing.flows.connectClaude(), { code: 'cli-missing' });
  assert.equal(missing.count('cli-login'), 0, 'sans Claude Code, aucune connexion n’est tentée');
  // Une erreur de lecture non liée à la connexion n'ouvre pas le navigateur.
  const busy = harness();
  busy.services.claudeRead = async () => { throw coded('rate-limit', 'Trop de demandes.'); };
  await assert.rejects(busy.flows.connectClaude(), { code: 'rate-limit' });
  assert.equal(busy.count('cli-login'), 0);
});

test('verifyClaude et connectClaude refusent pendant une déconnexion ou la fermeture et partagent le travail en cours', async t => {
  const { flush } = clock(t);
  const h = harness();
  h.disconnecting.add('claude');
  await assert.rejects(h.flows.verifyClaude(), /Déconnexion en cours/);
  await assert.rejects(h.flows.connectClaude(), /Déconnexion en cours/);
  h.disconnecting.delete('claude');
  h.flags.quitting = true;
  await assert.rejects(h.flows.verifyClaude(), /Déconnexion en cours/);
  await assert.rejects(h.flows.connectClaude(), /Déconnexion en cours/);
  h.flags.quitting = false;
  assert.equal(h.claudeReader.reads, 0);
  // Deux lectures concurrentes partagent le même travail ; Connecter attend sa fin.
  const gate = deferred();
  h.services.claudeRead = () => gate.promise;
  const first = h.flows.verifyClaude();
  const second = h.flows.verifyClaude();
  await flush();
  assert.equal(h.claudeReader.reads, 1);
  assert.equal(h.flows.pending().length, 1);
  assert.equal(h.flows.info().claude.status, 'verifying');
  const third = h.flows.connectClaude();
  await flush();
  assert.equal(h.count('cli-status'), 0, 'Connecter attend la lecture en cours');
  h.services.claudeRead = async () => fableSnapshotAt(Date.now());
  gate.resolve(fableSnapshotAt(T0));
  const results = await Promise.all([first, second, third]);
  assert.equal(results[1].connections, results[0].connections);
  assert.equal(h.count('cli-status'), 1);
  assert.deepEqual(h.flows.pending(), []);
});

test('syncClaudeWhenDue respecte nextAttemptAt, le suivi, l’actualisation automatique et la fermeture', async t => {
  const { tick } = clock(t);
  const h = harness();
  const due = () => h.count('syncOne');
  h.p.claude.accountSession = { kind: 'claude-live-local' };
  h.flows.syncClaudeWhenDue();
  assert.equal(due(), 1);
  assert.deepEqual(h.find('syncOne'), ['syncOne', 'claude', { force: false }]);
  h.claudeReader.status = { nextAttemptAt: new Date(T0 + MINUTE).toISOString(), errorCode: 'rate-limit' };
  h.flows.syncClaudeWhenDue();
  assert.equal(due(), 1, 'un cooldown futur suspend la synchronisation');
  tick(MINUTE);
  h.flows.syncClaudeWhenDue();
  assert.equal(due(), 2, 'le cooldown échu relance la synchronisation');
  // Fichier de connexion réécrit (connexion ou renouvellement par Claude Code) :
  // un cooldown d'authentification est levé, la lecture repart aussitôt.
  h.claudeReader.status = { nextAttemptAt: new Date(T0 + 30 * MINUTE).toISOString(), errorCode: 'auth-required' };
  h.flows.syncClaudeWhenDue({ credentialsChanged: true });
  assert.equal(h.claudeReader.credentialsChanges, 1);
  assert.equal(due(), 3);
  h.state.settings.autoRefresh = false;
  h.flows.syncClaudeWhenDue();
  h.state.settings.autoRefresh = true;
  h.p.claude.accountSession = null;
  h.flows.syncClaudeWhenDue();
  h.p.claude.accountSession = { kind: 'claude-live-local' };
  h.p.claude.active = false;
  h.flows.syncClaudeWhenDue();
  h.p.claude.active = true;
  h.flags.quitting = true;
  h.flows.syncClaudeWhenDue();
  h.flags.quitting = false;
  h.flags.stateless = true;
  h.flows.syncClaudeWhenDue();
  h.flags.stateless = false;
  assert.equal(due(), 3, 'actualisation désactivée, non connecté, suivi inactif, fermeture ou état absent : rien');
  // Un échec de synchronisation est absorbé : aucune promesse non gérée.
  h.services.syncOne = async () => { throw new Error('échec'); };
  h.flows.syncClaudeWhenDue();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(due(), 4);
});

// --- Antigravity -------------------------------------------------------------

test('verifyAntigravity enregistre la session locale et le relevé quand le service est trouvé', async t => {
  const { flush } = clock(t);
  const h = harness();
  const gate = deferred();
  h.services.antigravityRead = () => gate.promise;
  const first = h.flows.verifyAntigravity();
  const second = h.flows.verifyAntigravity();
  await flush();
  assert.equal(h.count('antigravity'), 1, 'une seule lecture pour deux appels concurrents');
  assert.equal(h.flows.pending().length, 1);
  assert.equal(h.flows.info().antigravity.status, 'verifying');
  assert.equal(h.p.antigravity.lastAttempt, new Date(T0).toISOString());
  const snapshot = antigravitySnapshotAt(T0);
  gate.resolve(snapshot);
  const [result] = await Promise.all([first, second]);
  assert.deepEqual(h.p.antigravity.accountSession, { kind: 'antigravity-local' });
  assert.equal(h.p.antigravity.snapshot, snapshot);
  assert.equal(h.p.antigravity.error, null);
  assert.equal(h.state.connectorHealth.antigravity.state, 'ok');
  assert.equal(h.state.connectorHealth.antigravity.strategy, 'antigravity-local');
  assert.equal(result.connections.antigravity.status, 'connected');
  assert.match(result.connections.antigravity.message, /Antigravity connecté/);
  assert.deepEqual(h.labels().slice(-2), ['persist', 'broadcast']);
  assert.deepEqual(h.flows.pending(), []);
});

test('verifyAntigravity marque la santé en échec quand l’application est fermée ou ses ports illisibles', async t => {
  clock(t);
  const h = harness();
  const previous = antigravitySnapshotAt(T0 - 5 * MINUTE);
  h.p.antigravity.accountSession = { kind: 'antigravity-local' };
  h.p.antigravity.snapshot = previous;
  const notRunning = coded('ANTIGRAVITY_NOT_RUNNING', 'Antigravity 2.0 est introuvable sur ce PC. Ouvre Antigravity 2.0 et connecte ton compte Google, puis clique sur Vérifier maintenant.');
  h.services.antigravityRead = async () => { throw notRunning; };
  await assert.rejects(h.flows.verifyAntigravity(), { code: 'ANTIGRAVITY_NOT_RUNNING' });
  assert.equal(h.p.antigravity.error, notRunning.message);
  assert.equal(h.p.antigravity.snapshot, previous, 'le dernier relevé est conservé');
  assert.deepEqual(h.p.antigravity.accountSession, { kind: 'antigravity-local' }, 'la session locale n’est pas effacée');
  let health = h.state.connectorHealth.antigravity;
  assert.equal(health.failures, 1);
  assert.equal(health.error.sourceCode, 'ANTIGRAVITY_NOT_RUNNING');
  assert.equal(health.strategy, 'antigravity-local');
  assert.notEqual(health.state, 'ok');
  assert.equal(health.lastAttemptAt, new Date(T0).toISOString());
  assert.deepEqual(h.flows.info().antigravity, { status: 'error', message: notRunning.message });
  assert.deepEqual(h.labels().slice(-2), ['persist', 'broadcast']);
  const noPorts = coded('ANTIGRAVITY_NO_PORTS', 'Antigravity 2.0 est bien détecté, mais ses ports locaux ou son jeton CSRF ne sont pas lisibles. Ferme puis rouvre Antigravity 2.0, puis clique sur Vérifier maintenant.');
  h.services.antigravityRead = async () => { throw noPorts; };
  await assert.rejects(h.flows.verifyAntigravity(), { code: 'ANTIGRAVITY_NO_PORTS' });
  health = h.state.connectorHealth.antigravity;
  assert.equal(health.failures, 2);
  assert.equal(health.error.sourceCode, 'ANTIGRAVITY_NO_PORTS');
  assert.match(h.flows.info().antigravity.message, /ports locaux/);
  assert.deepEqual(h.flows.pending(), []);
  // Déconnexion en cours ou fermeture : aucune lecture tentée.
  h.disconnecting.add('antigravity');
  await assert.rejects(h.flows.verifyAntigravity(), /Déconnexion en cours/);
  h.disconnecting.delete('antigravity');
  h.flags.quitting = true;
  await assert.rejects(h.flows.verifyAntigravity(), /Déconnexion en cours/);
  assert.equal(h.count('antigravity'), 2);
});

// --- Forfait Claude : suivi d'un changement Pro ↔ Max -------------------------------

const planOf = (key, tier = null) => ({ key, name: { max: 'Max', pro: 'Pro' }[key], tier });
const maxWindows = [{ label: '5 heures', remaining: 80, resetAt: null }, { label: 'Semaine', remaining: 70, resetAt: null }, { label: 'Fable · Semaine', remaining: 60, resetAt: null }];
const proWindows = maxWindows.slice(0, 2);

test('forfait Claude : un changement Max → Pro lu à la source met à jour la fiche et laisse un avis', async t => {
  const { advance } = clock(t);
  const h = harness();
  h.services.claudeRead = async () => claudeSnapshotAt(Date.now(), { quotaWindows: maxWindows, plan: planOf('max', '5x') });
  await h.flows.verifyClaude();
  assert.equal(h.p.claude.plan, 'Max');
  assert.deepEqual([h.p.claude.accountSession.plan, h.p.claude.accountSession.planKey], ['Max', 'max:5x']);
  assert.equal(h.p.claude.planChange, undefined, 'premier forfait connu : aucun changement');
  await advance(6 * MINUTE);
  h.services.claudeRead = async () => claudeSnapshotAt(Date.now(), { quotaWindows: proWindows, plan: planOf('pro') });
  await h.flows.verifyClaude();
  assert.equal(h.p.claude.plan, 'Pro');
  assert.deepEqual([h.p.claude.accountSession.plan, h.p.claude.accountSession.planKey], ['Pro', 'pro']);
  assert.equal(h.p.claude.planChange.from, 'Max 5x');
  assert.equal(h.p.claude.planChange.to, 'Pro');
  assert.ok(h.p.claude.snapshot.quotaWindows.every(window => !window.label.includes('Fable')), 'plus de fenêtre Fable avec Pro');
  // …et retour à Max : la fenêtre Fable revient avec le relevé, l'avis suit.
  await advance(6 * MINUTE);
  h.services.claudeRead = async () => claudeSnapshotAt(Date.now(), { quotaWindows: maxWindows, plan: planOf('max', '20x') });
  await h.flows.verifyClaude();
  assert.equal(h.p.claude.plan, 'Max');
  assert.deepEqual([h.p.claude.planChange.from, h.p.claude.planChange.to], ['Pro', 'Max 20x']);
  assert.ok(h.p.claude.snapshot.quotaWindows.some(window => window.label === 'Fable · Semaine'));
});

test('forfait Claude : un nom de forfait saisi à la main est gardé tant qu’il désigne le même forfait', async t => {
  clock(t);
  const h = harness();
  h.p.claude.plan = 'Max (5x) perso';
  h.services.claudeRead = async () => claudeSnapshotAt(Date.now(), { plan: planOf('max', '5x') });
  await h.flows.verifyClaude();
  assert.equal(h.p.claude.plan, 'Max (5x) perso');
  assert.equal(h.p.claude.planChange, undefined);
  h.p.claude.plan = 'Plus';
  await h.flows.verifyClaude({ manual: true });
  assert.equal(h.p.claude.plan, 'Max', 'un forfait différent de celui du compte est corrigé');
});

test('forfait Claude : lecture impossible et forfait local différent → les anciens quotas sont retirés', async t => {
  clock(t);
  const h = harness();
  h.services.claudeRead = async () => claudeSnapshotAt(Date.now(), { quotaWindows: maxWindows, plan: planOf('max', '5x') });
  await h.flows.verifyClaude();
  h.services.claudeRead = async () => { throw coded('auth-refused', 'Connexion Claude refusée par Anthropic.'); };
  h.services.localClaudePlan = async () => ({ plan: planOf('pro'), source: 'profile-cache', observedAt: new Date(T0).toISOString() });
  await assert.rejects(h.flows.verifyClaude({ manual: true }), { code: 'auth-refused' });
  assert.equal(h.p.claude.snapshot, null, 'le relevé Max ne reste pas affiché pour un compte Pro');
  assert.equal(h.p.claude.plan, 'Pro');
  assert.deepEqual([h.p.claude.planChange.from, h.p.claude.planChange.to], ['Max 5x', 'Pro']);
  assert.match(h.p.claude.error, /refusée par Anthropic\. Ton forfait Claude est passé de Max 5x à Pro : les anciens quotas ne sont plus affichés\.$/);
  assert.equal(h.flows.info().claude.errorCode, 'auth-refused');
  assert.match(h.flows.info().claude.message, /passé de Max 5x à Pro/);
});

test('forfait Claude : lecture impossible mais même forfait local → le dernier relevé est conservé', async t => {
  clock(t);
  const h = harness();
  const live = claudeSnapshotAt(Date.now(), { quotaWindows: maxWindows, plan: planOf('max', '5x') });
  h.services.claudeRead = async () => live;
  await h.flows.verifyClaude();
  h.services.claudeRead = async () => { throw coded('network', 'Service injoignable.'); };
  h.services.localClaudePlan = async () => ({ plan: planOf('max'), source: 'credentials', observedAt: new Date(T0).toISOString() });
  await assert.rejects(h.flows.verifyClaude({ manual: true }), { code: 'network' });
  assert.equal(h.p.claude.snapshot, live);
  assert.equal(h.p.claude.error, 'Service injoignable.');
  assert.equal(h.p.claude.planChange, undefined);
  // Forfait local illisible : même conduite, sans exception.
  h.services.localClaudePlan = async () => { throw new Error('illisible'); };
  await assert.rejects(h.flows.verifyClaude({ manual: true }), { code: 'network' });
  assert.equal(h.p.claude.snapshot, live);
});

test('forfait Claude : un relevé ancien sans forfait mémorisé, avec Fable, est retiré pour un compte Pro', async t => {
  clock(t);
  const h = harness();
  h.p.claude.plan = 'Pro';
  h.p.claude.snapshot = claudeSnapshotAt(T0 - 3 * 86400000, { quotaWindows: maxWindows });
  h.services.localClaudePlan = async () => ({ plan: planOf('pro'), source: 'profile-cache', observedAt: new Date(T0).toISOString() });
  h.flows.syncClaudeWhenDue();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.p.claude.snapshot, null, 'Claude déconnecté : le relevé Max ne reste pas affiché');
  assert.deepEqual([h.p.claude.planChange.from, h.p.claude.planChange.to], [null, 'Pro']);
  assert.equal(h.count('persist'), 1);
  // Aucun nouvel avis tant que rien ne change.
  h.flows.syncClaudeWhenDue();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.count('persist'), 1);
});
