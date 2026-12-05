'use strict';

// Parcours d'authentification et de lecture propres aux fournisseurs à compte.
// main.cjs ne connaît plus leurs fenêtres, timers ni états internes : il injecte
// les services Electron et reçoit des méthodes stables.
//
// Claude : une seule connexion, celle de l'abonnement Claude via Claude Code
// (comme Codex pour OpenAI). « Connecter Claude » délègue la connexion à
// `claude auth login`, puis les quotas sont lus auprès d'Anthropic.
const CLAUDE_CONNECTED_MESSAGE = 'Connecté à ton abonnement Claude. Quotas à jour ; nouvelle lecture toutes les 5 minutes.';
const CLAUDE_LOGIN_MESSAGE = 'Connexion en cours : termine la connexion à ton compte Claude dans ton navigateur.';

function createProviderFlows({
  getState,
  provider,
  isTracked,
  disconnecting,
  isQuitting = () => false,
  broadcast,
  persist,
  publicState,
  record,
  markHealthSuccess,
  markHealthFailure,
  syncOne,
  claudeReader,
  claudeCli,
  antigravityTransport,
} = {}) {
  let antigravityWork;
  let antigravityConnection = { status: 'idle', message: '' };
  let claudeConnection = { status: 'idle', message: '' };
  let claudeWork;

  // credentialsChanged : Claude Code (connexion ou renouvellement) vient de
  // réécrire son fichier de connexion : un cooldown d'authentification est levé.
  function syncClaudeWhenDue({ credentialsChanged = false } = {}) {
    const state = getState();
    const p = state?.providers.find(item => item.id === 'claude');
    if (credentialsChanged) claudeReader.credentialsChanged();
    if (isQuitting() || !state?.settings.autoRefresh || !p || !isTracked(p) || p.accountSession?.kind !== 'claude-live-local') return;
    if (Date.parse(claudeReader.info().nextAttemptAt) > Date.now()) return;
    syncOne('claude', { force: false }).catch(() => {});
  }

  function claudeSession(p, identity) {
    const session = { kind: 'claude-live-local' };
    const previous = p.accountSession?.kind === 'claude-live-local' ? p.accountSession : {};
    const plan = identity?.plan ?? previous.plan;
    const email = identity?.email ?? previous.email;
    if (plan) session.plan = plan;
    if (email) session.email = email;
    return session;
  }

  // Lecture des quotas de l'abonnement. `manual` (bouton Vérifier) lève un
  // cooldown d'authentification pour retenter tout de suite.
  async function verifyClaude({ manual = false } = {}) {
    if (disconnecting.has('claude') || isQuitting()) throw new Error('Déconnexion en cours.');
    if (claudeWork) return claudeWork;
    claudeWork = (async () => {
      const p = provider('claude');
      if (manual) claudeReader.credentialsChanged();
      claudeConnection = { status: 'verifying', message: 'Lecture de tes quotas Claude…' };
      p.accountSession = claudeSession(p);
      p.lastAttempt = new Date().toISOString(); broadcast();
      try {
        const snapshot = await claudeReader.read();
        if (p.snapshot?.updatedAt !== snapshot.updatedAt || p.snapshot?.connectorVersion !== snapshot.connectorVersion) record(p, snapshot);
        else { p.snapshot = snapshot; p.error = null; markHealthSuccess(p, snapshot); }
        claudeConnection = { status: 'connected', message: CLAUDE_CONNECTED_MESSAGE };
      } catch (error) {
        p.error = error.message;
        markHealthFailure(p, error);
        claudeConnection = { status: 'error', message: error.message, errorCode: error.code || null };
        throw error;
      } finally {
        p.claudeSync = claudeReader.info();
        Object.assign(claudeConnection, p.claudeSync);
        await persist(); broadcast();
      }
      return publicState();
    })();
    const work = claudeWork;
    try { return await work; } finally { if (claudeWork === work) claudeWork = null; }
  }

  // « Connecter Claude » : si Claude Code est déjà connecté à l'abonnement, la
  // lecture suffit ; sinon (ou si la connexion est refusée) la connexion
  // officielle s'ouvre dans le navigateur, puis les quotas sont relus.
  async function connectClaude() {
    if (disconnecting.has('claude') || isQuitting()) throw new Error('Déconnexion en cours.');
    await claudeWork?.catch(() => {});
    const p = provider('claude');
    const fail = error => {
      claudeConnection = { status: 'error', message: error.message, errorCode: error.code || null };
      broadcast();
      throw error;
    };
    let identity = null;
    try { identity = await claudeCli.subscription(); }
    catch (error) { if (error.code === 'cli-missing' || error.code === 'cli-failed') fail(error); }
    if (identity) {
      p.accountSession = claudeSession(p, identity);
      if (identity.plan) p.plan = identity.plan;
      try { return await verifyClaude({ manual: true }); }
      catch (error) { if (!['auth-required', 'auth-unavailable', 'auth-refused'].includes(error.code)) throw error; }
    }
    claudeConnection = { status: 'waiting', message: CLAUDE_LOGIN_MESSAGE }; broadcast();
    try { identity = await claudeCli.login(); }
    catch (error) { fail(error); }
    p.accountSession = claudeSession(p, identity);
    if (identity.plan) p.plan = identity.plan;
    return verifyClaude({ manual: true });
  }

  async function verifyAntigravity() {
    if (disconnecting.has('antigravity') || isQuitting()) throw new Error('Déconnexion en cours.');
    if (antigravityWork) return antigravityWork;
    antigravityWork = (async () => {
      const p = provider('antigravity');
      antigravityConnection = { status: 'verifying', message: 'Lecture des quotas dans Antigravity…' };
      p.lastAttempt = new Date().toISOString(); broadcast();
      try {
        const snapshot = await antigravityTransport.fetchAntigravityQuota();
        p.accountSession = { kind: 'antigravity-local' };
        record(p, snapshot);
        antigravityConnection = { status: 'connected', message: 'Antigravity connecté. Quotas disponibles Gemini, Claude/GPT et Argon lus.' };
      } catch (error) {
        p.error = error.message;
        markHealthFailure(p, error);
        antigravityConnection = { status: 'error', message: error.message };
        throw error;
      } finally { await persist(); broadcast(); }
      return publicState();
    })();
    try { return await antigravityWork; } finally { antigravityWork = null; }
  }

  async function cancelClaude() {
    await claudeWork?.catch(() => {});
    claudeWork = null;
    claudeConnection = { status: 'idle', message: '' };
  }
  async function cancelAntigravity() {
    await antigravityWork?.catch(() => {});
    antigravityWork = null;
    antigravityConnection = { status: 'idle', message: '' };
  }
  function pending() {
    return [claudeWork, antigravityWork].filter(Boolean);
  }
  async function closeAll({ reset = false } = {}) {
    await Promise.allSettled(pending().map(item => Promise.resolve(item).catch(() => {})));
    if (reset) {
      antigravityConnection = { status: 'idle', message: '' };
      claudeConnection = { status: 'idle', message: '' };
    }
  }

  return {
    info: () => ({
      claude: claudeConnection,
      antigravity: antigravityConnection,
    }),
    syncClaudeWhenDue,
    verifyClaude,
    connectClaude,
    verifyAntigravity,
    cancelClaude,
    cancelAntigravity,
    closeAll,
    pending,
  };
}

module.exports = { createProviderFlows, CLAUDE_CONNECTED_MESSAGE, CLAUDE_LOGIN_MESSAGE };
