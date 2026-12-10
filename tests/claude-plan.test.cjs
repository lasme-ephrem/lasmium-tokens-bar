const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  PROFILE_URL, PLAN_REFRESH_MS, PLAN_RETRY_MS, describePlan, planLabel, planSignature, samePlan, planFromSession,
  snapshotMatchesPlan, fetchClaudePlan, readLocalPlan, createLocalPlanReader, createPlanReader,
} = require('../lib/claude-plan.cjs');
const { createClaudeLiveReader } = require('../lib/claude-live-usage.cjs');

const response = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const profile = (type, tier) => response({ organization: { organization_type: type, rate_limit_tier: tier } });

test('le forfait est déduit du type d’organisation et du palier, sinon inconnu', () => {
  assert.deepEqual(describePlan({ organizationType: 'claude_pro', rateLimitTier: 'default_claude_ai' }), { key: 'pro', name: 'Pro', tier: null });
  assert.deepEqual(describePlan({ organizationType: 'claude_max', rateLimitTier: 'default_claude_max_5x' }), { key: 'max', name: 'Max', tier: '5x' });
  assert.deepEqual(describePlan({ organizationType: 'claude_max', rateLimitTier: 'default_claude_max_20x' }), { key: 'max', name: 'Max', tier: '20x' });
  assert.deepEqual(describePlan({ subscriptionType: 'max' }), { key: 'max', name: 'Max', tier: null });
  assert.deepEqual(describePlan({ subscriptionType: 'Team' }), { key: 'team', name: 'Team', tier: null });
  assert.equal(describePlan({ organizationType: 'claude_enterprise' }).name, 'Enterprise');
  // Le palier ne s'applique qu'à Max ; un type inconnu ou absent n'est jamais deviné.
  assert.equal(describePlan({ organizationType: 'claude_pro', rateLimitTier: 'default_claude_max_5x' }).tier, null);
  for (const input of [undefined, {}, { organizationType: 'claude_free' }, { organizationType: 'api' }, { organizationType: 42 }]) assert.equal(describePlan(input), null);
  assert.equal(planLabel(describePlan({ organizationType: 'claude_max', rateLimitTier: 'default_claude_max_20x' })), 'Max 20x');
  assert.equal(planLabel(null), '');
  assert.equal(planSignature(describePlan({ subscriptionType: 'pro' })), 'pro');
});

test('deux forfaits sont identiques si le type l’est et si les paliers connus concordent', () => {
  const max5 = describePlan({ subscriptionType: 'max', rateLimitTier: 'max_5x' }), max20 = describePlan({ subscriptionType: 'max', rateLimitTier: 'max_20x' });
  const max = describePlan({ subscriptionType: 'max' }), pro = describePlan({ subscriptionType: 'pro' });
  assert.equal(samePlan(max5, max5), true);
  assert.equal(samePlan(max5, max20), false, 'Max 5x → 20x est un changement');
  assert.equal(samePlan(max5, max), true, 'palier inconnu : pas de différence');
  assert.equal(samePlan(max, pro), false);
  assert.equal(samePlan(null, pro), false);
  assert.deepEqual(planFromSession({ plan: 'Max', planKey: 'max:20x' }), { key: 'max', name: 'Max', tier: '20x' });
  assert.deepEqual(planFromSession({ plan: 'Pro' }), { key: 'pro', name: 'Pro', tier: null });
  assert.equal(planFromSession({ plan: 'Autre' }), null);
  assert.equal(planFromSession(null), null);
});

test('un relevé enregistré appartient-il au forfait du compte ?', () => {
  const pro = describePlan({ subscriptionType: 'pro' }), max = describePlan({ subscriptionType: 'max' });
  const shared = [{ label: '5 heures', remaining: 80 }, { label: 'Semaine', remaining: 70 }];
  const withFable = [...shared, { label: 'Fable · Semaine', remaining: 60 }];
  assert.equal(snapshotMatchesPlan({ plan: max, quotaWindows: withFable }, pro), false);
  assert.equal(snapshotMatchesPlan({ plan: pro, quotaWindows: shared }, pro), true);
  // Relevé ancien sans forfait mémorisé : une fenêtre propre à un modèle exclut Pro, rien d'autre.
  assert.equal(snapshotMatchesPlan({ quotaWindows: withFable }, pro), false);
  assert.equal(snapshotMatchesPlan({ quotaWindows: withFable }, max), true);
  assert.equal(snapshotMatchesPlan({ quotaWindows: shared }, pro), true);
  assert.equal(snapshotMatchesPlan(null, pro), true);
  assert.equal(snapshotMatchesPlan({ quotaWindows: withFable }, null), true);
});

test('le profil du compte donne le forfait ; refus, panne ou réponse inconnue donnent null sans exception', async () => {
  const seen = [];
  const read = body => fetchClaudePlan('jeton-de-test', { fetchImpl: async (url, options) => { seen.push({ url, options }); return body; } });
  assert.deepEqual(await read(profile('claude_max', 'default_claude_max_5x')), { key: 'max', name: 'Max', tier: '5x' });
  assert.equal(seen[0].url, PROFILE_URL);
  assert.equal(seen[0].options.method, 'GET');
  assert.equal(seen[0].options.redirect, 'error');
  assert.equal(seen[0].options.headers.Authorization, 'Bearer jeton-de-test');
  assert.equal(await read(response({}, 401)), null);
  assert.equal(await read(response({}, 429)), null);
  assert.equal(await read(response({ organization: { organization_type: 'claude_free' } })), null);
  assert.equal(await read({ ok: true, json: async () => { throw new Error('json'); } }), null);
  assert.equal(await fetchClaudePlan('x', { fetchImpl: async () => { throw new Error('réseau avec jeton-secret'); } }), null);
});

async function homeWith({ account, credentials }) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'claude-plan-'));
  if (account) await fs.writeFile(path.join(home, '.claude.json'), JSON.stringify(account));
  if (credentials) {
    await fs.mkdir(path.join(home, '.claude'), { recursive: true });
    await fs.writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify(credentials));
  }
  return home;
}

test('hors connexion, le cache du profil prime sur le forfait gardé à la connexion', async t => {
  // Cas réel : jetons retirés, forfait de connexion périmé (max), profil à jour (pro).
  const home = await homeWith({
    account: { oauthAccount: { organizationType: 'claude_pro', organizationRateLimitTier: 'default_claude_ai', profileFetchedAt: Date.parse('2026-12-10T18:57:12Z') } },
    credentials: { claudeAiOauth: { accessToken: '', refreshToken: '', subscriptionType: 'max', subscriptionTypeSource: 'sign_in', rateLimitTier: 'default_claude_max_5x' } },
  });
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const local = await readLocalPlan({ home });
  assert.deepEqual(local.plan, { key: 'pro', name: 'Pro', tier: null });
  assert.equal(local.source, 'profile-cache');
  assert.equal(local.observedAt, '2026-12-10T18:57:12.000Z');
});

test('sans cache de profil, le forfait de la connexion sert ; sans rien, aucun forfait', async t => {
  const onlyLogin = await homeWith({ credentials: { claudeAiOauth: { subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x' } } });
  const nothing = await homeWith({});
  const broken = await homeWith({ account: { oauthAccount: { organizationType: 'inconnu' } } });
  t.after(() => Promise.all([onlyLogin, nothing, broken].map(dir => fs.rm(dir, { recursive: true, force: true }))));
  const login = await readLocalPlan({ home: onlyLogin });
  assert.deepEqual([login.plan.key, login.plan.tier, login.source], ['max', '20x', 'credentials']);
  assert.equal(await readLocalPlan({ home: nothing }), null);
  assert.equal(await readLocalPlan({ home: broken }), null);
  await fs.writeFile(path.join(broken, '.claude.json'), '{ pas du json');
  assert.equal(await readLocalPlan({ home: broken }), null);
});

test('la lecture locale n’est refaite que si les fichiers changent', async t => {
  const home = await homeWith({ account: { oauthAccount: { organizationType: 'claude_pro' } } });
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const read = createLocalPlanReader({ home });
  const first = await read();
  assert.equal(first.plan.key, 'pro');
  assert.equal(await read(), first, 'même objet : aucune relecture');
  await fs.writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { organizationType: 'claude_max', userRateLimitTier: 'default_claude_max_5x' } }));
  const next = await read();
  assert.deepEqual([next.plan.key, next.plan.tier], ['max', '5x']);
});

test('le lecteur de forfait relit le profil à intervalle, sur demande ou après invalidation, sans perdre le dernier forfait', async () => {
  let time = Date.parse('2026-12-10T12:00:00Z'), calls = 0, answer = profile('claude_pro', 'default_claude_ai');
  const reader = createPlanReader({ now: () => new Date(time), fetchImpl: async () => { calls++; return answer; } });
  assert.equal((await reader.read('t')).key, 'pro');
  await reader.read('t');
  assert.equal(calls, 1, 'dans l’intervalle : aucune requête');
  time += PLAN_REFRESH_MS;
  answer = profile('claude_max', 'default_claude_max_20x');
  assert.deepEqual([(await reader.read('t')).key, calls], ['max', 2]);
  // Forcé : relu tout de suite.
  answer = profile('claude_pro', 'default_claude_ai');
  assert.equal((await reader.read('t', { force: true })).key, 'pro');
  // Invalidé (Claude Code reconnecté) : relu à la lecture suivante.
  answer = profile('claude_max', 'default_claude_max_5x');
  reader.invalidate();
  assert.deepEqual([(await reader.read('t')).tier, calls], ['5x', 4]);
  // Panne : le dernier forfait reste, le prochain essai est espacé.
  time += PLAN_REFRESH_MS;
  answer = response({}, 500);
  assert.equal((await reader.read('t')).key, 'max');
  const before = calls;
  await reader.read('t');
  assert.equal(calls, before, 'essai espacé après une panne');
  time += PLAN_RETRY_MS;
  answer = profile('claude_pro', 'default_claude_ai');
  assert.equal((await reader.read('t')).key, 'pro');
  reader.clear();
  assert.equal(reader.current(), null);
});

function usageBody(withFable) {
  const limit = (kind, percent, extra = {}) => ({ kind, percent, resets_at: '2026-12-12T08:00:00Z', ...extra });
  return {
    five_hour: { utilization: 20, resets_at: '2026-12-10T17:00:00Z' }, seven_day: { utilization: 30, resets_at: '2026-12-12T08:00:00Z' },
    limits: withFable ? [limit('weekly_scoped', 40, { group: 'weekly', display_name: 'Fable' })] : [],
  };
}

test('la lecture directe joint le forfait au relevé et relit le profil quand les fenêtres changent de forme', async () => {
  let time = Date.parse('2026-12-10T12:00:00Z'), fable = true, profiles = 0, plan = profile('claude_max', 'default_claude_max_5x');
  const fetchImpl = async url => {
    if (url === PROFILE_URL) { profiles++; return plan; }
    return response(usageBody(fable));
  };
  const planReader = createPlanReader({ fetchImpl, now: () => new Date(time) });
  const reader = createClaudeLiveReader({ fetchImpl, now: () => new Date(time), readToken: async () => 'jeton-de-test', planReader });
  const first = await reader.read();
  assert.deepEqual(first.plan, { key: 'max', name: 'Max', tier: '5x' });
  assert.ok(first.quotaWindows.some(window => window.label === 'Fable · Semaine'));
  assert.equal(profiles, 1);
  // Même forme de fenêtres, dans l'intervalle : le profil n'est pas redemandé.
  time += 5 * 60000;
  assert.equal((await reader.read()).plan.key, 'max');
  assert.equal(profiles, 1);
  // Compte passé à Pro : Fable disparaît, le profil est relu aussitôt.
  fable = false; plan = profile('claude_pro', 'default_claude_ai'); time += 5 * 60000;
  const second = await reader.read();
  assert.equal(profiles, 2);
  assert.deepEqual(second.plan, { key: 'pro', name: 'Pro', tier: null });
  assert.ok(second.quotaWindows.every(window => !window.label.includes('Fable')));
  // Profil indisponible : le relevé est servi sans forfait inventé… ou avec le dernier connu.
  plan = response({}, 503); time += 5 * 60000;
  assert.equal((await reader.read()).plan.key, 'pro');
  // Reconnexion de Claude Code : le profil est relu à la lecture suivante.
  plan = profile('claude_max', 'default_claude_max_20x'); time += 5 * 60000;
  reader.credentialsChanged();
  assert.deepEqual([(await reader.read()).plan.tier], ['20x']);
  reader.clear();
});

test('sans lecteur de forfait, le relevé reste celui d’avant', async () => {
  const fetchImpl = async () => response(usageBody(true));
  const reader = createClaudeLiveReader({ fetchImpl, readToken: async () => 'jeton-de-test' });
  assert.equal('plan' in await reader.read(), false);
});
