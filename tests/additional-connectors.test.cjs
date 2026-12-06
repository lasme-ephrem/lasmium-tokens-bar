const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseResponse, fetchUsage } = require('../lib/connectors.cjs');
const { connectionInfo } = require('../lib/provider-catalog.cjs');
const credits = { object: 'credits', currency: 'usd', balance_cents: 5476, held_cents: 34, available_cents: 5476, period: { spent_cents: 1500 }, as_of: '2026-08-27T10:41:12.318Z' };

test('RightNow (ex-RunInfra) converts integer cents without subtracting holds twice or using a spend cap', () => {
  const result = parseResponse('runinfra', { ...credits, spend_cap: { remaining_cents: 99999 } });
  assert.deepEqual(result.balances, [{ currency: 'USD', remaining: 54.76 }]);
  assert.deepEqual(result.details.map(d => d.amount), [54.76, 0.34, 15]);
  assert.equal(result.updatedAt, credits.as_of);
  const zero = parseResponse('runinfra', { ...credits, balance_cents: 0, available_cents: 0, held_cents: 0 });
  assert.equal(zero.balances[0].remaining, 0);
});

test('RightNow (ex-RunInfra) rejects incomplete, negative or inconsistent amounts instead of displaying them', () => {
  for (const patch of [{ balance_cents: null }, { balance_cents: 4.5 }, { balance_cents: -25 }, { held_cents: -1 }, { available_cents: 5442 }, { currency: 'eur' }, { object: 'other' }, { as_of: 'bad' }, { period: { spent_cents: -2 } }]) {
    assert.throws(() => parseResponse('runinfra', { ...credits, ...patch }));
  }
  // A date without timezone is ambiguous and must be refused (not interpreted locally).
  assert.throws(() => parseResponse('runinfra', { ...credits, as_of: '2026-08-27T10:41:12' }), /fuseau/);
});

test('DeepSeek rejects malformed decimal strings, negative balances and duplicate currencies', () => {
  for (const total_balance of ['0x10', ' 12.50 ', '1e3', '']) {
    assert.throws(() => parseResponse('deepseek', { balance_infos: [{ currency: 'USD', total_balance }] }));
  }
  assert.throws(() => parseResponse('deepseek', { balance_infos: [null] }));
  assert.throws(() => parseResponse('deepseek', { balance_infos: [{ currency: 'USD', total_balance: '-12.50' }] }), /négatif/);
  assert.throws(() => parseResponse('deepseek', { balance_infos: [
    { currency: 'USD', total_balance: '12.50' }, { currency: 'USD', total_balance: '2.00' },
  ] }), /ambigus/);
  assert.throws(() => parseResponse('openrouter', { data: { total_credits: '0x10', total_usage: 0 } }));
});

test('OpenRouter keeps a plausible overdraft and rejects impossible balances', () => {
  assert.deepEqual(parseResponse('openrouter', { data: { total_credits: 10, total_usage: 4 } }).balances, [{ currency: 'USD', remaining: 6, total: 10, used: 4 }]);
  assert.deepEqual(parseResponse('openrouter', { data: { total_credits: 10, total_usage: 12 } }).balances, [{ currency: 'USD', remaining: -2, total: 10, used: 12 }]);
  const real = parseResponse('openrouter', { data: { total_credits: 45, total_usage: 45.08283509 } }).balances[0];
  assert.equal(real.currency, 'USD');
  assert.ok(Math.abs(real.remaining + 0.08283509) < 1e-9);
  assert.throws(() => parseResponse('openrouter', { data: { total_credits: 4, total_usage: 10 } }), /incohérent/);
  assert.throws(() => parseResponse('openrouter', { data: { total_credits: 0, total_usage: 2 } }), /incohérent/);
});

test('OrcaRouter (retiré en 0.6.17) n’a plus de connecteur API', () => {
  assert.throws(() => parseResponse('orcarouter', { object: 'billing_subscription', hard_limit_usd: 53.2, total_usage: 0 }), /Connecteur non disponible/);
});

test('Additional connectors send only fixed read-only authenticated requests and sanitize errors', async () => {
  for (const [id, url, body] of [
    ['runinfra', 'https://api.rightnowai.co/v1/credits', credits],
  ]) {
    await fetchUsage(id, ' test-key ', async (actualUrl, options) => {
      assert.equal(actualUrl, url);
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.Authorization, 'Bearer test-key');
      assert.equal(options.redirect, 'error');
      return { ok: true, json: async () => body };
    });
    await assert.rejects(fetchUsage(id, 'key', async () => ({ ok: false, status: 401 })), /Clé refusée/);
    await assert.rejects(fetchUsage(id, 'key', async () => ({ ok: false, status: 404 })), /route.*indisponible/);
  }
  await assert.rejects(fetchUsage('runinfra', 'key', async () => ({ ok: false, status: 403 })), /clé d’espace de travail/);
  assert.equal(connectionInfo('toString'), null);
  assert.equal(connectionInfo('ollama'), null, 'Ollama n’est plus un connecteur (retiré en 0.6.22)');
});

// 0.6.23 : OpenCode Go n'expose sa consommation réelle que par l'endpoint
// officiel, avec une clé Go (`usage.rolling|weekly|monthly` en pourcentage
// consommé). La page Go de la console ne publie que des estimations.
test('OpenCode Go converts the rolling, weekly and monthly usage percentages', () => {
  const body = { usage: {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-11-23T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 50, resetsAt: '2026-12-01T00:00:00.000Z' },
  } };
  const result = parseResponse('opencode-go', body);
  assert.deepEqual(result.quotaWindows.map(w => [w.label, w.remaining]), [['5 heures', 70], ['Semaine', 0], ['Mois', 50]]);
  assert.equal(result.quotaRemaining, 0, 'la fenêtre la plus contrainte commande la carte');
  assert.equal(result.resetAt, '2026-11-23T00:00:00.000Z');
  assert.match(result.quotaLabel, /OpenCode Go · Semaine/);
  assert.deepEqual(result.balances, []);
});

test('OpenCode Go rejects missing, malformed or out-of-range counters', () => {
  for (const body of [
    {}, { usage: null }, { usage: [] }, { usage: { rolling: '30' } },
    { usage: { rolling: { percent: 101 } } }, { usage: { rolling: { percent: -1 } } },
    { usage: { rolling: { percent: 12, resetsAt: '2026-11-21T15:00:00' } } },
  ]) {
    assert.throws(() => parseResponse('opencode-go', body), /OpenCode Go/);
  }
  // Une fenêtre absente n'est jamais inventée ; les autres restent lisibles.
  const partial = parseResponse('opencode-go', { usage: { weekly: { percent: 25, resetsAt: '2026-11-23T00:00:00.000Z' } } });
  assert.deepEqual(partial.quotaWindows.map(w => w.label), ['Semaine']);
  assert.equal(partial.quotaRemaining, 75);
});

test('OpenCode Go uses the fixed usage endpoint with the Go API key', async () => {
  const result = await fetchUsage('opencode-go', ' go-test-key ', async (url, options) => {
    assert.equal(url, 'https://opencode.ai/inference/go/v1/usage');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer go-test-key');
    assert.equal(options.redirect, 'error');
    return { ok: true, json: async () => ({ usage: { monthly: { percent: 10, resetsAt: '2026-12-01T00:00:00.000Z' } } }) };
  });
  assert.equal(result.quotaRemaining, 90);
  const info = connectionInfo('opencode-go');
  assert.equal(info.mode, undefined, 'comme les autres accès API, pas de mode compte');
  assert.equal(info.keyLabel, 'Clé API OpenCode Go');
  assert.equal(info.endpoint, undefined, 'l’endpoint n’est jamais exposé au renderer');
});

test('OpenCode Go treats any exhausted window as a service-wide block (month > week > 5h)', () => {
  const body = (rolling, weekly, monthly) => ({ usage: {
    rolling: { status: rolling ? 'rate-limited' : 'ok', percent: rolling ? 100 : 0, resetsAt: '2026-12-06T06:00:00.000Z' },
    weekly: { status: weekly ? 'rate-limited' : 'ok', percent: weekly ? 100 : 0, resetsAt: '2026-12-07T00:00:00.000Z' },
    monthly: { status: monthly ? 'rate-limited' : 'ok', percent: monthly ? 100 : 0, resetsAt: '2027-01-03T17:00:00.000Z' },
  } });
  // Cas réel : 5 h libre, semaine épuisée, mois libre → bloqué par la semaine.
  const week = parseResponse('opencode-go', body(false, true, false));
  assert.equal(week.quotaBlocked, true);
  assert.equal(week.quotaBlockingLabel, 'Semaine');
  assert.equal(week.quotaRemaining, 0);
  // Le mois épuisé prime sur la semaine.
  assert.equal(parseResponse('opencode-go', body(false, true, true)).quotaBlockingLabel, 'Mois');
  // 5 h seul : bloqué aussi, avec le bon libellé.
  assert.equal(parseResponse('opencode-go', body(true, false, false)).quotaBlockingLabel, '5 heures');
  // Rien d'épuisé : aucun blocage.
  assert.equal(parseResponse('opencode-go', body(false, false, false)).quotaBlocked, undefined);
  // `status: rate-limited` bloque même si percent n'est pas encore à 100.
  const limited = parseResponse('opencode-go', { usage: { weekly: { status: 'rate-limited', percent: 40, resetsAt: '2026-12-07T00:00:00.000Z' } } });
  assert.equal(limited.quotaWindows[0].remaining, 0);
  assert.equal(limited.quotaBlockingLabel, 'Semaine');
});
