'use strict';

// Forfait Claude (Pro, Max 5x/20x, Team, Enterprise) : lu à la source pour que
// Lasmium TOKENS-HUB suive un changement de forfait sans reconnexion manuelle.
//
// Sources, de la plus fiable à la plus ancienne :
//  1. le profil du compte (`GET /api/oauth/profile`), celui que Claude Code
//     interroge lui-même : `organization.organization_type` et
//     `organization.rate_limit_tier` ;
//  2. le cache de ce profil écrit par Claude Code (`~/.claude.json`,
//     `oauthAccount`) et le forfait gardé dans `~/.claude/.credentials.json`.
//     Ces fichiers servent hors connexion : ils restent lisibles quand les
//     jetons ont été retirés (déconnexion après un changement de forfait).
// Aucun jeton n'est lu, copié ni conservé ici.

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile';
// Le profil change rarement : une lecture toutes les 15 minutes suffit, plus
// tôt dès que les fenêtres de quota changent de forme (Fable qui apparaît ou
// disparaît) ou que Claude Code vient de se reconnecter.
const PLAN_REFRESH_MS = 15 * 60000;
const PLAN_RETRY_MS = 5 * 60000;
const NAMES = Object.freeze({ max: 'Max', pro: 'Pro', team: 'Team', enterprise: 'Enterprise' });

// `claude_max`, `claude_pro`, `max`… → forfait normalisé, ou null si inconnu.
// Le palier Max (5x ou 20x) vient de `rate_limit_tier` (`default_claude_max_5x`).
function describePlan({ organizationType, subscriptionType, rateLimitTier } = {}) {
  const raw = String(organizationType ?? subscriptionType ?? '').trim().toLowerCase().replace(/^claude[_-]/, '');
  if (!Object.hasOwn(NAMES, raw)) return null;
  const tier = raw === 'max' ? String(rateLimitTier ?? '').toLowerCase().match(/max[_-]?(5|20)x/)?.[1] : null;
  return { key: raw, name: NAMES[raw], tier: tier ? `${tier}x` : null };
}

const planLabel = plan => (plan ? `${plan.name}${plan.tier ? ` ${plan.tier}` : ''}` : '');
const planSignature = plan => (plan ? `${plan.key}${plan.tier ? `:${plan.tier}` : ''}` : null);

// Deux forfaits sont les mêmes si le type l'est et si les paliers connus
// concordent (un palier inconnu n'est pas une différence).
function samePlan(a, b) {
  if (!a || !b) return false;
  return a.key === b.key && (!a.tier || !b.tier || a.tier === b.tier);
}

// Forfait mémorisé dans la session (`plan`, `planKey`) → forfait comparable.
function planFromSession(session) {
  if (!session) return null;
  const [key, tier] = typeof session.planKey === 'string' ? session.planKey.split(':') : [];
  if (Object.hasOwn(NAMES, key)) return { key, name: NAMES[key], tier: tier || null };
  return describePlan({ subscriptionType: session.plan });
}

// Les fenêtres propres à un modèle (Fable, Sonnet, Opus) n'existent qu'avec
// certains forfaits : un relevé qui en contient ne peut pas venir de Pro.
const SHARED_WINDOWS = new Set(['5 heures', 'Semaine']);
function snapshotMatchesPlan(snapshot, plan) {
  if (!snapshot || !plan) return true;
  if (snapshot.plan) return samePlan(snapshot.plan, plan);
  const modelWindows = (snapshot.quotaWindows || []).some(window => !SHARED_WINDOWS.has(window.label));
  return !(plan.key === 'pro' && modelWindows);
}

async function fetchClaudePlan(token, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  try {
    const response = await fetchImpl(PROFILE_URL, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return null;
    const body = await response.json();
    return describePlan({ organizationType: body?.organization?.organization_type, rateLimitTier: body?.organization?.rate_limit_tier });
  } catch { return null; }
}

async function readJson(file, maxBytes = 2 * 1024 * 1024) {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return { document: JSON.parse(await fs.readFile(file, 'utf8')), modifiedAt: stat.mtimeMs };
  } catch { return null; }
}

// Forfait connu hors connexion. Le cache du profil (`~/.claude.json`) est écrit
// par Claude Code à partir du profil du compte à chaque démarrage et à chaque
// connexion : il prime. Le forfait de `.credentials.json` n'est que celui du
// moment de la connexion (`subscriptionTypeSource: "sign_in"`) et peut être
// périmé après un changement de forfait ; il ne sert qu'à défaut de cache.
async function readLocalPlan({ home = os.homedir() } = {}) {
  const [account, credentials] = await Promise.all([
    readJson(path.join(home, '.claude.json')),
    readJson(path.join(home, '.claude', '.credentials.json'), 65536),
  ]);
  const oauthAccount = account?.document?.oauthAccount;
  const profile = describePlan({
    organizationType: oauthAccount?.organizationType,
    rateLimitTier: oauthAccount?.userRateLimitTier ?? oauthAccount?.organizationRateLimitTier,
  });
  if (profile) return { plan: profile, source: 'profile-cache', observedAt: new Date(Number(oauthAccount.profileFetchedAt) || account.modifiedAt).toISOString() };
  const login = credentials?.document?.claudeAiOauth;
  const stored = describePlan({ subscriptionType: login?.subscriptionType, rateLimitTier: login?.rateLimitTier });
  if (stored) return { plan: stored, source: 'credentials', observedAt: new Date(Number(login.subscriptionTypeVerifiedAt) || credentials.modifiedAt).toISOString() };
  return null;
}

// Lecture locale mise en cache : tant que les deux fichiers ne changent pas
// (date et taille), le dernier résultat est renvoyé sans les relire — le
// minuteur de Claude l'appelle toutes les deux secondes.
function createLocalPlanReader({ home = os.homedir() } = {}) {
  const files = [path.join(home, '.claude.json'), path.join(home, '.claude', '.credentials.json')];
  let stamp = null, cached = null;
  return async () => {
    const next = (await Promise.all(files.map(file => fs.stat(file).then(stat => `${stat.mtimeMs}:${stat.size}`, () => 'absent')))).join('|');
    if (next !== stamp) { cached = await readLocalPlan({ home }); stamp = next; }
    return cached;
  };
}

// Lecteur de forfait en mémoire : une lecture du profil au plus toutes les
// PLAN_REFRESH_MS, sauf demande explicite. Un échec réseau n'efface jamais le
// dernier forfait connu et espace les nouveaux essais.
function createPlanReader({ fetchImpl = globalThis.fetch, now = () => new Date() } = {}) {
  let plan = null, checkedAt = 0, retryAt = 0;
  return {
    async read(token, { force = false } = {}) {
      const time = now().getTime();
      if (!force && plan && time - checkedAt < PLAN_REFRESH_MS) return plan;
      if (!force && time < retryAt) return plan;
      const fresh = await fetchClaudePlan(token, { fetchImpl });
      if (fresh) { plan = fresh; checkedAt = time; retryAt = 0; }
      else retryAt = time + PLAN_RETRY_MS;
      return plan;
    },
    // Claude Code vient de se reconnecter : le forfait peut avoir changé.
    invalidate() { checkedAt = 0; retryAt = 0; },
    clear() { plan = null; checkedAt = 0; retryAt = 0; },
    current: () => plan,
  };
}

module.exports = {
  PROFILE_URL, PLAN_REFRESH_MS, PLAN_RETRY_MS, describePlan, planLabel, planSignature, samePlan, planFromSession,
  snapshotMatchesPlan, fetchClaudePlan, readLocalPlan, createLocalPlanReader, createPlanReader,
};
