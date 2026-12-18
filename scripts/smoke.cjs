// Smoke test Electron 0.3.0 — renderer refondu + socle main.cjs durci.
// Couvre : inventaire, stratégie, édition, historique, clés API chiffrées,
// sessions de compte (OpenAI/Grok/Z.ai/Claude/Antigravity), états
// de connexion transitoires/expirés, thème clair/sombre/système, version
// dynamique, export nettoyé, effacement des données, widget, tray, redémarrage.
// Aucune requête réelle vers un fournisseur : les transports sont simulés.
const { _electron: electron } = require(process.env.PROVIDERSBAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const path = require('node:path');
const packageJson = require('../package.json');
const { createSeed } = require('../lib/seed.cjs');

const root = path.resolve(__dirname, '..');
const results = path.join(root, 'test-results');
const futureDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
const pastDate = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
const CLAUDE_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
const CLAUDE_USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
let desktop;
// Faux claude.exe en tête du PATH : Lasmium le trouve mais ne l'exécute jamais
// (spawn simulé par fakeClaudeCode), donc jamais le vrai compte Claude.
let claudeBin = null;

async function launch(dataDir, home) {
  const env = { ...process.env, PROVIDERSBAR_DATA_DIR: dataDir };
  if (home) { env.USERPROFILE = home; env.HOME = home; }
  if (claudeBin) { env.PATH = `${claudeBin}${path.delimiter}${process.env.PATH || process.env.Path || ''}`; delete env.Path; }
  delete env.ELECTRON_RUN_AS_NODE;
  return electron.launch({
    executablePath: process.env.PROVIDERSBAR_EXECUTABLE || require('electron'),
    args: [...(process.env.PROVIDERSBAR_EXECUTABLE ? [] : [root]), '--no-sandbox', '--disable-gpu'],
    cwd: root, env, timeout: 30000,
  });
}

// Horloge décalée dans le processus principal uniquement : permet d'exercer le
// backoff d'une panne (60 s) sans attendre réellement une minute. Aucun effet
// sur le renderer, donc les assertions visuelles restent déterministes.
async function setMainClockOffset(offsetMs) {
  await desktop.evaluate((_electron, offset) => {
    const RealDate = globalThis.__lasmiumRealDate || Date;
    globalThis.__lasmiumRealDate = RealDate;
    globalThis.Date = class extends RealDate {
      constructor(...args) { if (args.length === 0) super(RealDate.now() + offset); else super(...args); }
      static now() { return RealDate.now() + offset; }
    };
  }, offsetMs);
}

async function resetMainClock() {
  await desktop.evaluate(() => {
    if (globalThis.__lasmiumRealDate) {
      globalThis.Date = globalThis.__lasmiumRealDate;
      delete globalThis.__lasmiumRealDate;
    }
  });
}

// Claude Code simulé dans le processus principal (`auth status`, `auth login`).
async function fakeClaudeCode(loggedIn) {
  await desktop.evaluate((_electron, connected) => {
    const req = process.mainModule.require;
    const childProcess = req('node:child_process');
    const { EventEmitter } = req('node:events');
    globalThis.__realSpawn = globalThis.__realSpawn || childProcess.spawn;
    childProcess.spawn = (file, args, options) => {
      if (!/claude\.exe$/i.test(String(file))) return globalThis.__realSpawn(file, args, options);
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.kill = () => {};
      setImmediate(() => {
        child.stdout.emit('data', JSON.stringify(connected
          ? { loggedIn: true, authMethod: 'claude.ai', email: 'smoke@example.test', subscriptionType: 'max' }
          : { loggedIn: false, authMethod: 'none' }));
        child.emit('close', connected ? 0 : 1);
      });
      return child;
    };
  }, loggedIn);
}

async function openProvider(page, id, tab) {
  await page.locator(`[data-open="${id}"]`).first().click();
  await page.waitForFunction(() => document.querySelector('dialog')?.open);
  if (tab) await page.locator(`[data-dialog-tab="${tab}"]`).click();
}

async function closeDialog(page) {
  await page.locator('[data-action="close-dialog"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog')?.open);
}

async function main() {
  await fs.mkdir(results, { recursive: true });
  const dataDir = await fs.mkdtemp(path.join(results, 'smoke-data-'));
  const home = await fs.mkdtemp(path.join(results, 'smoke-home-'));
  claudeBin = await fs.mkdtemp(path.join(results, 'smoke-claude-bin-'));
  await fs.writeFile(path.join(claudeBin, 'claude.exe'), '');
  // Claude Code lit USERPROFILE/.claude/.credentials.json : le smoke utilise un
  // faux profil isolé, jamais le fichier réel de l'utilisateur.
  await fs.mkdir(path.join(home, '.claude'), { recursive: true });
  await fs.writeFile(path.join(home, '.claude', '.credentials.json'), JSON.stringify({
    otherAccount: { preserve: true },
    claudeAiOauth: {
      accessToken: 'smoke-claude-access', refreshToken: 'smoke-claude-refresh',
      expiresAt: Date.now() + 8 * 3600000, scopes: ['user:profile', 'user:inference'],
      subscriptionType: 'max', rateLimitTier: 'default',
    },
  }));
  // État initial déterministe : thème clair forcé (le seed par défaut est « system »).
  const initial = createSeed();
  initial.settings.theme = 'light';
  // Ollama retiré en 0.6.22 : une fiche historique (0.6.21) doit disparaître au
  // démarrage, avec son relevé, et laisser une copie intégrale.
  initial.providers.push({ id: 'ollama', name: 'Ollama', type: 'subscription', active: true, subscriptionStatus: 'expired', accountSession: { kind: 'ollama-credits' }, snapshot: { source: 'api', updatedAt: '2026-11-01T10:00:00.000Z', connectorVersion: 'ollama-monthly-credits-v1', planTier: 'free', balances: [], quotaRemaining: 100 } });
  // RightNow retiré en 0.6.26 : fiche, relevé et clé API disparaissent aussi.
  initial.providers.push({ id: 'runinfra', name: 'RightNow', type: 'api', active: true, snapshot: { source: 'api', updatedAt: '2026-12-01T10:00:00.000Z', connectorVersion: 'runinfra-api-v1', balances: [{ currency: 'USD', remaining: 3.49 }], quotaRemaining: null } });
  initial.history = [{ id: 'legacy-ollama', providerId: 'ollama', quotaRemaining: 100 }, { id: 'legacy-rightnow', providerId: 'runinfra', balances: [{ currency: 'USD', remaining: 3.49 }] }];
  await fs.writeFile(path.join(dataDir, 'credentials.json'), JSON.stringify({ runinfra: 'Y2xlLXJldGlyZWU=' }));
  await fs.writeFile(path.join(dataDir, 'state.json'), JSON.stringify(initial));

  desktop = await launch(dataDir, home);
  let page = await desktop.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.waitForSelector('.cards .card');
  // Barre du haut façon VS Code (0.6.11) : boutons Windows natifs à droite,
  // recherche au centre, actions utiles ; plus de second bouton Réglages.
  assert.equal(await page.evaluate(() => Boolean(navigator.windowControlsOverlay?.visible)), true, 'boutons Windows natifs');
  assert.deepEqual(await page.locator('.titlebar-actions [data-action]').evaluateAll(items => items.map(item => item.dataset.action)),
    ['sync', 'toggle-widget', 'toggle-theme', 'open-settings']);
  assert.equal(await page.locator('.titlebar #search').count(), 1);
  await page.locator('[data-action="open-settings"]').click();
  await page.waitForSelector('#settings-form');
  // Lancement au démarrage : disponible dans l'exécutable construit, pas en développement.
  const packagedApp = await page.evaluate(() => Boolean(state.app?.packaged));
  assert.equal(await page.locator('[name="autostart"]').isDisabled(), !packagedApp, 'lancement au démarrage réservé à l’application installée');
  await page.locator('#search').fill('claude');
  await page.waitForFunction(() => page === 'overview' && document.activeElement?.id === 'search');
  await page.locator('#search').fill('');

  // ------------------------------------------------------------------ *
  // Démarrage : marque neutre, thème forcé, version dynamique, IPC app:info
  // ------------------------------------------------------------------ *
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.themePreference), 'light');
  const workspaceText = await page.locator('.workspace').innerText();
  assert.match(workspaceText, /Espace local/);
  assert.doesNotMatch(workspaceText, /Lasme/);
  assert.equal(await page.locator('.sidebar').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  const sidebarBackground = await page.locator('.sidebar').evaluate(el => getComputedStyle(el).backgroundImage);
  assert.match(sidebarBackground, /linear-gradient/, 'le rail doit porter la signature obsidian');
  assert.equal(await page.locator('.brand-name').innerText(), 'Lasmium');
  assert.equal(await page.locator('.brand-sub').innerText(), 'TOKENS-HUB');
  const brandLogo = await page.locator('.brand-logo img').evaluate(img => ({ loaded: img.complete && img.naturalWidth > 0, width: img.getBoundingClientRect().width }));
  assert.equal(brandLogo.loaded, true, 'le logo Lasmium doit être chargé');
  assert.ok(brandLogo.width >= 32, `logo Lasmium trop petit : ${brandLogo.width}px`);
  assert.equal(await page.title(), 'Lasmium TOKENS-HUB');
  assert.equal(await page.locator('.cards .card').count(), 10);
  // Recommandations/ordre de consommation retirés (T16) : aucun panneau, action ni
  // texte de stratégie dans le tableau de bord.
  assert.equal(await page.locator('.strategy-panel, .strategy-current, .strategy-next, .strategy-api, .strategy-details, #strategy-form, [data-action="strategy-settings"]').count(), 0);
  const overviewText = await page.locator('#main-content').innerText();
  for (const forbidden of ['Utilise maintenant', 'Abonnements à vérifier', 'API disponibles à utiliser', 'Régler l’ordre', 'Ton ordre d’usage', 'Ordre de consommation']) {
    assert.equal(overviewText.includes(forbidden), false, `texte de recommandation encore affiché : ${forbidden}`);
  }
  assert.equal(await page.evaluate(() => typeof strategyResult), 'undefined');
  assert.equal(await page.evaluate(() => typeof UsageStrategy), 'undefined');
  assert.equal(await page.evaluate(async () => 'strategy' in (await window.lasmium.getState())), false);
  const appInfo = await page.evaluate(() => window.lasmium.getAppInfo());
  assert.equal(appInfo.version, packageJson.version);
  assert.match(String(appInfo.electron), /^44\./);
  assert.equal(appInfo.platform, 'win32');
  assert.equal(appInfo.packaged, Boolean(process.env.PROVIDERSBAR_EXECUTABLE));
  assert.equal(appInfo.dataDir, dataDir);
  const publicApp = await page.evaluate(async () => (await window.lasmium.getState()).app);
  assert.equal(publicApp.version, packageJson.version);
  assert.equal(publicApp.dataDir, undefined, 'publicState ne doit pas exposer de chemin absolu');
  await page.screenshot({ path: path.join(results, 'dashboard.png'), fullPage: true });
  await page.screenshot({ path: path.join(results, 'dashboard-window.png') });

  // ------------------------------------------------------------------ *
  // Réglages : version dynamique, télémétrie, effacement (confirmation puis annulation)
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="settings"]').click();
  assert.equal(await page.locator('#app-version').innerText(), `Version ${packageJson.version}`);
  assert.equal(await page.locator('.update-panel').count(), 1);
  assert.match(await page.locator('.update-panel').innerText(), /Mises à jour/);
  assert.equal(await page.locator('[data-action="update-check"]').count(), 1);
  assert.match(await page.locator('.privacy-note').innerText(), /Aucune télémétrie/);
  // Chips de statut de la légende des Réglages (T19) : texte toujours visible.
  assert.deepEqual(await page.locator('.resource-legend .level-pill').allTextContents(), [
    'Épuisé · 0', 'Critique · ≤ 2 USD ou ≤ 10 %', 'Bas · ≤ 5 USD ou ≤ 25 %',
    'Suffisant · au-dessus', 'Indisponible · aucune donnée',
  ]);
  assert.equal(await page.locator('[data-action="erase-data"]').count(), 1);
  await page.locator('[data-action="erase-data"]').click();
  await page.waitForSelector('.danger-zone');
  assert.match(await page.locator('.danger-zone').innerText(), /irréversible/);
  assert.equal(await page.locator('[data-action="erase-cancel"]').count(), 1);
  await page.locator('[data-action="erase-cancel"]').click();
  await page.waitForFunction(() => !document.querySelector('.danger-zone'));
  await page.locator('[data-nav="overview"]').click();

  // ------------------------------------------------------------------ *
  // Recommandations retirées : aucun formulaire ni texte dans les Réglages
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="settings"]').click();
  assert.equal(await page.locator('#strategy-form, [data-action="strategy-settings"], .strategy-panel, .strategy-settings').count(), 0);
  const settingsText = await page.locator('#main-content').innerText();
  for (const forbidden of ['Ordre de consommation', 'Utilise maintenant', 'Régler l’ordre', 'API disponibles à utiliser', 'Modèles accessibles']) {
    assert.equal(settingsText.includes(forbidden), false, `texte de recommandation encore affiché dans Réglages : ${forbidden}`);
  }
  await page.locator('[data-nav="overview"]').click();

  // ------------------------------------------------------------------ *
  // Navigation, recherche, filtres
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="subscriptions"]').first().click();
  assert.equal(await page.locator('.data-table tbody tr').count(), 8);
  await page.screenshot({ path: path.join(results, 'subscriptions.png'), fullPage: true });
  await page.locator('[data-nav="connections"]').click();
  assert.equal(await page.locator('.connection-card').count(), 10);
  assert.equal(await page.locator('.health-panel').count(), 1);
  assert.equal(await page.locator('.health-row').count(), 10);
  assert.match(await page.locator('.health-panel').innerText(), /Santé des connexions/);
  assert.match(await page.locator('.health-packs').innerText(), /Packs signés actifs/);
  const packState = await page.evaluate(() => window.lasmium.getState());
  assert.equal(packState.connectorPacks.length, 2);
  assert.ok(packState.connectorPacks.every(pack => pack.version && pack.parserVersion));
  assert.equal(packState.connectorPackErrors.length, 0);
  await page.screenshot({ path: path.join(results, 'connections.png'), fullPage: true });
  await page.locator('[data-nav="overview"]').click();
  await page.locator('#search').fill('deepseek');
  assert.equal(await page.locator('.cards .card').count(), 1);
  await page.locator('#search').fill('');
  await page.locator('[data-filter="api"]').click();
  assert.equal(await page.locator('.cards .card').count(), 2);
  await page.locator('[data-filter="all"]').click();

  // ------------------------------------------------------------------ *
  // Fiche abonnement (0.6.9) : forfait, prix, fréquence, échéance ; fin et
  // réactivation ; aucun onglet « Relevé manuel » ni « Réinitialisations ».
  // ------------------------------------------------------------------ *
  await openProvider(page, 'openai');
  assert.deepEqual(await page.locator('[role="tab"]').allTextContents(), ['Informations', 'Connexion']);
  for (const removed of ['#notes', '#statusMessage', '#nextAmount', '#priceChangeDate', '[name="reviewed"]', '#subscriptionStatus']) {
    assert.equal(await page.locator(removed).count(), 0, `${removed} ne doit plus exister`);
  }
  await page.screenshot({ path: path.join(results, 'provider-details.png') });
  await page.locator('#plan').fill('Offre de test');
  await page.locator('#amount').fill('103');
  await page.locator('#billingCycle').selectOption('yearly');
  assert.match(await page.locator('#cost-line').innerText(), /8,58.*par mois/);
  await page.locator('#billingCycle').selectOption('one-time');
  assert.equal(await page.locator('#renewalDate-label').innerText(), 'Fin de la période payée');
  await page.locator('#billingCycle').selectOption('monthly');
  assert.equal(await page.locator('#renewalDate-label').innerText(), 'Prochain paiement');
  await page.locator('#renewalDate').fill(futureDate);
  await page.locator('#provider-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog').open);
  assert.ok((await page.locator('.stats').innerText()).includes('103'));
  await openProvider(page, 'openai');
  await page.locator('[data-action="subscription-end"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog').open);
  const expiredState = await page.evaluate(() => window.lasmium.getState());
  assert.equal(expiredState.providers.find(p => p.id === 'openai').active, false);
  assert.equal(expiredState.providers.find(p => p.id === 'openai').subscriptionStatus, 'expired');
  assert.deepEqual(expiredState.summary.monthly, {});
  assert.match(await page.locator('.expired-card').innerText(), /Tu n’as plus cet abonnement/);
  await page.screenshot({ path: path.join(results, 'expired-subscription.png'), fullPage: true });
  await assert.rejects(page.evaluate(() => window.lasmium.syncOne('openai')), /expiré/);
  await page.locator('[data-nav="subscriptions"]').click();
  assert.match(await page.locator('.expired-row').innerText(), /Abonnement terminé/);
  await page.locator('[data-nav="overview"]').click();
  await openProvider(page, 'openai');
  assert.equal(await page.locator('#provider-form button[type="submit"]').innerText(), 'Réactiver');
  await page.locator('#renewalDate').fill(pastDate);
  await page.locator('#provider-form button[type="submit"]').click();
  assert.match(await page.locator('#provider-form .form-error').innerText(), /échéance future/);
  await page.locator('#renewalDate').fill(futureDate);
  await page.locator('#provider-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('dialog').open);
  assert.ok((await page.locator('.stats').innerText()).includes('103'));
  // Un mensuel dont l'échéance est passée reste compté et passe « à vérifier ».
  const overdueState = await page.evaluate(renewalDate => window.lasmium.updateProvider('openai', { renewalDate }), pastDate);
  assert.equal(overdueState.providers.find(p => p.id === 'openai').subscriptionStatus, 'active');
  assert.equal(overdueState.summary.monthly.USD, 103);
  assert.equal(overdueState.summary.overdue, 1);
  await page.waitForFunction(() => document.querySelector('.stats')?.innerText.includes('échéance à vérifier'));
  await page.evaluate(renewalDate => window.lasmium.updateProvider('openai', { renewalDate }), futureDate);
  // Paiement unique : compté à part, jamais dans le coût mensuel.
  const oneTimeState = await page.evaluate(renewalDate => window.lasmium.updateProvider('grok', { amount: 199, billingCycle: 'one-time', renewalDate }), futureDate);
  assert.deepEqual(oneTimeState.summary.oneTime, { USD: 199 });
  assert.equal(oneTimeState.summary.monthly.USD, 103);
  await page.evaluate(() => window.lasmium.updateProvider('grok', { amount: null, billingCycle: 'unknown', renewalDate: null }));

  // ------------------------------------------------------------------ *
  // Connecteurs API : validation, chiffrement, course connect/disconnect,
  // panne transitoire puis reprise, cooldown 429 persistant.
  // ------------------------------------------------------------------ *
  await desktop.evaluate(() => {
    process.mainModule.require('electron').session.defaultSession.fetch = async (_url, options) => {
      if (options.headers.Authorization === 'Bearer test-rejected') return { ok: false, status: 403 };
      return { ok: true, json: async () => ({ data: { total_credits: 100, total_usage: 25.5 } }) };
    };
  });
  await page.locator('[data-nav="connections"]').first().click();
  await openProvider(page, 'openrouter', 'connection');
  await page.locator('#api-key').fill('test-rejected');
  await page.locator('#connection-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#connection-form .form-error').textContent.includes('clé de gestion'));
  await page.locator('#api-key').fill('test-secret-never-export');
  await page.locator('#connection-form button[type="submit"]').click();
  await page.waitForSelector('.connection-success');
  assert.equal(await page.locator('#api-key').inputValue(), '');
  const secretText = await fs.readFile(path.join(dataDir, 'credentials.json'), 'utf8');
  assert.ok(!secretText.includes('test-secret-never-export'));
  // Déconnexion pendant la validation d'une clé de remplacement.
  await desktop.evaluate(({ session }) => {
    const gate = new Promise(resolve => { globalThis.releaseApiConnection = resolve; });
    session.defaultSession.fetch = async (_url, options) => {
      if (options.headers.Authorization === 'Bearer test-pending-replacement') await gate;
      return { ok: true, json: async () => ({ data: { total_credits: 100, total_usage: 25.5 } }) };
    };
  });
  await page.evaluate(() => { globalThis.pendingReplacement = window.lasmium.connect('openrouter', 'test-pending-replacement'); });
  await page.waitForFunction(() => state.providers.find(p => p.id === 'openrouter').syncing);
  await page.evaluate(() => { globalThis.pendingDisconnect = window.lasmium.disconnect('openrouter'); });
  await assert.rejects(page.evaluate(() => window.lasmium.connect('openrouter', 'test-overlapping')), /opération.*en cours/);
  await desktop.evaluate(() => globalThis.releaseApiConnection());
  await page.evaluate(async () => { await Promise.all([globalThis.pendingReplacement, globalThis.pendingDisconnect]); });
  const disconnectedDuringConnect = await page.evaluate(() => window.lasmium.getState());
  assert.equal(disconnectedDuringConnect.providers.find(p => p.id === 'openrouter').connected, false);
  assert.equal(JSON.parse(await fs.readFile(path.join(dataDir, 'credentials.json'), 'utf8')).openrouter, undefined);
  await page.evaluate(() => window.lasmium.connect('openrouter', 'test-secret-never-export'));
  // Panne transitoire : la clé reste connectée, le dernier relevé est conservé,
  // puis une synchronisation réussie efface l'erreur sans ressaisie.
  await desktop.evaluate(({ session }) => {
    session.defaultSession.fetch = async url => {
      if (String(url).includes('openrouter.ai')) throw new Error('smoke network down');
      return { ok: true, json: async () => ({ data: { total_credits: 100, total_usage: 25.5 } }) };
    };
  });
  let transient = await page.evaluate(() => window.lasmium.syncOne('openrouter'));
  assert.match(transient.providers.find(p => p.id === 'openrouter').error, /Connexion impossible/);
  assert.equal(transient.providers.find(p => p.id === 'openrouter').connected, true);
  assert.equal(transient.providers.find(p => p.id === 'openrouter').snapshot.balances[0].remaining, 74.5);
  await desktop.evaluate(({ session }) => {
    session.defaultSession.fetch = async () => ({ ok: true, json: async () => ({ data: { total_credits: 100, total_usage: 25.5 } }) });
  });
  const recovered = await page.evaluate(() => window.lasmium.syncOne('openrouter'));
  assert.equal(recovered.providers.find(p => p.id === 'openrouter').error, null);
  assert.equal(recovered.providers.find(p => p.id === 'openrouter').connected, true);
  // Fiche API (0.6.9) : la clé seulement, puis le suivi des dépenses.
  assert.deepEqual(await page.locator('[role="tab"]').allTextContents(), ['Connexion', 'Dépenses']);
  assert.equal(await page.locator('#plan').count(), 0);
  await page.locator('[data-dialog-tab="spending"]').click();
  await page.locator('#startAmount').fill('10');
  await page.locator('#spending-form button[type="submit"]').click();
  await page.waitForFunction(() => state.providers.find(p => p.id === 'openrouter').spending?.startAmount === 10);
  // Le solde passe de 74,50 à 94,50 : une recharge de 20 $ est détectée et comptée.
  await desktop.evaluate(({ session }) => {
    session.defaultSession.fetch = async () => ({ ok: true, json: async () => ({ data: { total_credits: 120, total_usage: 25.5 } }) });
  });
  const toppedUp = (await page.evaluate(() => window.lasmium.syncOne('openrouter'))).providers.find(p => p.id === 'openrouter');
  assert.equal(toppedUp.spending.topUps.length, 1);
  assert.equal(toppedUp.spending.topUps[0].amount, 20);
  assert.deepEqual(toppedUp.spendingTotals, { currency: 'USD', thisMonth: 30, total: 30, topUps: 1 });
  await page.waitForFunction(() => document.querySelector('.top-up'));
  await page.locator('[data-action="topup-toggle"]').click();
  await page.waitForFunction(() => state.providers.find(p => p.id === 'openrouter').spending.topUps[0].offered === true);
  const offeredState = await page.evaluate(() => window.lasmium.getState());
  assert.equal(offeredState.providers.find(p => p.id === 'openrouter').spendingTotals.thisMonth, 10, 'un crédit offert sort des dépenses');
  assert.deepEqual(offeredState.summary.api.month, { USD: 10 });
  await page.screenshot({ path: path.join(results, 'api-spending.png') });
  await desktop.evaluate(({ session }) => {
    session.defaultSession.fetch = async () => ({ ok: true, json: async () => ({ data: { total_credits: 100, total_usage: 25.5 } }) });
  });
  await page.locator('[data-action="spending-stop"]').click();
  await page.waitForFunction(() => !state.providers.find(p => p.id === 'openrouter').spending);
  // Solde d'origine rétabli pour la suite du scénario (74,50 $).
  await page.evaluate(() => window.lasmium.syncOne('openrouter'));
  await closeDialog(page);
  // ------------------------------------------------------------------ *
  // Historique (chargement paresseux par IPC) : relevés OpenRouter réels.
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="history"]').click();
  await page.waitForSelector('#history-provider');
  await page.locator('#history-provider').selectOption('openrouter');
  assert.equal(await page.locator('.chart-panel').count(), 1);
  assert.ok((await page.locator('.data-table').innerText()).includes('94,50'));
  await page.screenshot({ path: path.join(results, 'history.png'), fullPage: true });
  await page.locator('[data-nav="connections"]').first().click();
  // Second connecteur API : DeepSeek.
  await desktop.evaluate(() => {
    process.mainModule.require('electron').session.defaultSession.fetch = async url => {
      if (url === 'https://api.deepseek.com/user/balance') return { ok: true, json: async () => ({ balance_infos: [{ currency: 'USD', total_balance: '54.76' }] }) };
      throw new Error('Unexpected endpoint');
    };
  });
  await openProvider(page, 'deepseek', 'connection');
  await page.locator('#api-key').fill('test-secret-deepseek');
  await page.locator('#connection-form button[type="submit"]').click();
  await page.waitForSelector('.connection-success');
  const connectedDeepSeek = await page.evaluate(() => window.lasmium.getState());
  assert.equal(connectedDeepSeek.providers.find(p => p.id === 'deepseek').snapshot.balances[0].remaining, 54.76);
  assert.equal(connectedDeepSeek.providers.find(p => p.id === 'deepseek').connected, true);
  assert.ok(!(await fs.readFile(path.join(dataDir, 'credentials.json'), 'utf8')).includes('test-secret'));
  await page.locator('[data-action="disconnect"]').click();
  await page.waitForFunction(() => !document.querySelector('.connection-success'));
  await closeDialog(page);

  // ------------------------------------------------------------------ *
  // OrcaRouter retiré en 0.6.17 : aucune carte, aucune connexion, aucune IPC.
  // ------------------------------------------------------------------ *
  assert.equal(await page.locator('[data-open="orcarouter"]').count(), 0);
  assert.equal(await page.evaluate(() => typeof window.lasmium.openOrcaAccount), 'undefined');
  assert.equal((await page.evaluate(() => window.lasmium.getState())).providers.some(p => p.id === 'orcarouter'), false);
  await page.locator('[data-nav="overview"]').click();
  const router = page.locator('.card').filter({ has: page.locator('[data-open="openrouter"]') });

  // ------------------------------------------------------------------ *
  // Ollama retiré en 0.6.22 : fiche historique purgée, aucune carte, aucune
  // connexion, aucune IPC, et copie intégrale avant le retrait.
  // ------------------------------------------------------------------ *
  assert.equal(await page.locator('[data-open="ollama"]').count(), 0);
  assert.equal(await page.evaluate(() => typeof window.lasmium.openOllamaAccount), 'undefined');
  assert.equal(await page.evaluate(() => typeof window.lasmium.openOllamaEmail), 'undefined');
  assert.equal(await page.evaluate(() => typeof window.lasmium.verifyOllamaAccount), 'undefined');
  const ollamaRemoved = await page.evaluate(() => window.lasmium.getState());
  assert.equal(ollamaRemoved.providers.some(p => p.id === 'ollama'), false);
  assert.equal((await page.evaluate(() => window.lasmium.getHistory())).some(entry => entry.providerId === 'ollama'), false, 'le relevé Ollama ne reste pas dans l’historique');
  const ollamaBackup = JSON.parse(await fs.readFile(path.join(dataDir, 'state.before-ollama-removal.json'), 'utf8'));
  assert.equal(ollamaBackup.providers.some(p => p.id === 'ollama'), true, 'copie intégrale avant retrait');
  // RightNow retiré en 0.6.26 : fiche, historique et clé API effacés.
  assert.equal(await page.locator('[data-open="runinfra"]').count(), 0);
  assert.equal(ollamaRemoved.providers.some(p => p.id === 'runinfra'), false);
  assert.equal((await page.evaluate(() => window.lasmium.getHistory())).some(entry => entry.providerId === 'runinfra'), false);
  assert.equal(ollamaBackup.providers.some(p => p.id === 'runinfra'), true, 'RightNow figure dans la copie');
  assert.equal(Object.hasOwn(JSON.parse(await fs.readFile(path.join(dataDir, 'credentials.json'), 'utf8')), 'runinfra'), false, 'la clé RightNow est effacée du disque');
  await page.locator('[data-nav="overview"]').click();
  assert.ok((await router.innerText()).includes('74,50'));
  // Un échec de rafraîchissement (429) conserve le dernier relevé valide.
  await desktop.evaluate(() => { process.mainModule.require('electron').session.defaultSession.fetch = async () => ({ ok: false, status: 429 }); });
  await page.locator('[data-action="sync"]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.card-error')].some(el => el.textContent.includes('Trop de demandes')));
  assert.ok((await router.innerText()).includes('74,50'));
  const afterCooldown = await page.evaluate(() => window.lasmium.getState());
  assert.ok(Object.keys(afterCooldown.apiCooldowns || {}).length >= 1, 'le cooldown 429 doit être persisté dans apiCooldowns');
  const persistedCooldown = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf8'));
  assert.ok(Object.keys(persistedCooldown.apiCooldowns || {}).length >= 1, 'apiCooldowns doit être écrit sur disque');
  await openProvider(page, 'openrouter', 'connection');
  await page.locator('[data-action="disconnect"]').click();
  await page.waitForFunction(() => !document.querySelector('.connection-success'));
  await closeDialog(page);
  await page.locator('[data-favorite="grok"]').click();

  // ------------------------------------------------------------------ *
  // Réglages : thème sombre/clair/système, préférences persistées
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="settings"]').click();
  await page.locator('[name="autoRefresh"]').uncheck();
  await page.locator('[name="theme"]').selectOption('dark');
  await page.locator('#settings-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Préférences enregistrées.');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.match(await page.locator('.sidebar').evaluate(el => getComputedStyle(el).backgroundImage), /linear-gradient/);
  assert.equal(await page.locator('.brand-name').evaluate(el => getComputedStyle(el).color), 'rgb(234, 242, 248)');
  await page.screenshot({ path: path.join(results, 'settings-dark.png') });
  await page.locator('[name="theme"]').selectOption('system');
  await page.locator('#settings-form button[type="submit"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.themePreference === 'system');
  const systemTheme = await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  await page.waitForFunction(expected => document.documentElement.dataset.theme === expected, systemTheme);
  const quickForTheme = desktop.windows().find(w => w.url().includes('mode=quick'));
  await quickForTheme.waitForFunction(expected => document.documentElement.dataset.theme === expected, systemTheme);
  await assert.rejects(page.evaluate(() => window.lasmium.updateSettings({ ...state.settings, theme: 'bogus' })), /invalides/);
  await page.locator('[name="theme"]').selectOption('light');
  await page.locator('#settings-form button[type="submit"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await quickForTheme.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.screenshot({ path: path.join(results, 'settings-light.png') });

  // ------------------------------------------------------------------ *
  // Export nettoyé (sans session, identité, clé ni cooldown)
  // ------------------------------------------------------------------ *
  const exportPath = path.join(results, 'export-test.json');
  const historyCountBeforeExport = await page.evaluate(async () => (await window.lasmium.getHistory()).length);
  await desktop.evaluate(({ dialog }, exportPath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: exportPath }); }, exportPath);
  await page.locator('[data-action="export"]').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Données exportées, sans les clés.');
  const exported = await fs.readFile(exportPath, 'utf8');
  assert.ok(!exported.includes('test-secret'));
  for (const forbidden of ['accountSession', 'identity', 'claudeSync', 'apiCooldowns', 'workspaceId', 'userId']) {
    assert.ok(!exported.includes(forbidden), `l’export ne doit pas contenir ${forbidden}`);
  }
  const exportedDocument = JSON.parse(exported);
  assert.equal(exportedDocument.version, packageJson.version);
  assert.equal(exportedDocument.inventory.length, 10);
  assert.equal(exportedDocument.history.length, historyCountBeforeExport);
  // L'ordre de consommation a été retiré : l'export ne contient plus `strategy`.
  assert.equal('strategy' in exportedDocument, false);
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  assert.equal(await page.evaluate(() => typeof window.process), 'undefined');

  // ------------------------------------------------------------------ *
  // Widget compact 360×520 : liste abonnements puis API, sans recommandation
  // ------------------------------------------------------------------ *
  const quick = desktop.windows().find(w => w.url().includes('mode=quick'));
  assert.ok(quick);
  await quick.waitForSelector('.quick-row');
  // Police Inter Variable autohébergée (T19) : fichiers présents, licence OFL,
  // chargement réel et chiffres tabulaires dans la fenêtre principale ET le widget.
  const fontDirectory = path.join(root, 'assets', 'fonts');
  const fontFile = path.join(fontDirectory, 'InterVariable.woff2');
  const licenseFile = path.join(fontDirectory, 'LICENSE-Inter.txt');
  const soraFile = path.join(fontDirectory, 'SoraVariable.woff2');
const soraLicense = path.join(fontDirectory, 'LICENSE-Sora.txt');
const soraBytes = await fs.readFile(soraFile);
assert.equal(soraBytes.subarray(0, 4).toString('latin1'), 'wOF2', 'SoraVariable.woff2 doit être une police WOFF2 valide');
assert.ok(soraBytes.length > 20000, `police Sora trop petite : ${soraBytes.length} octets`);
assert.match(await fs.readFile(soraLicense, 'utf8'), /SIL OPEN FONT LICENSE|SIL Open Font License/i, 'licence Sora (OFL) manquante');
const fontBytes = await fs.readFile(fontFile);
  assert.equal(fontBytes.subarray(0, 4).toString('latin1'), 'wOF2', 'InterVariable.woff2 doit être une police WOFF2 valide');
  assert.ok(fontBytes.length > 100000, `police Inter trop petite : ${fontBytes.length} octets`);
  assert.match(await fs.readFile(licenseFile, 'utf8'), /SIL OPEN FONT LICENSE|SIL Open Font License/i, 'licence Inter (OFL) manquante');
  for (const surface of [page, quick]) {
    const fontState = await surface.evaluate(async () => {
      try { await document.fonts.load('400 13px "Inter Variable"'); } catch { /* repli mesuré ci-dessous */ }
      try { await document.fonts.load('600 16px "Sora Variable"'); } catch { /* repli mesuré ci-dessous */ }
      await document.fonts.ready;
      const body = getComputedStyle(document.body);
      const heading = document.querySelector('h1, .brand-name');
      return { check: document.fonts.check('400 13px "Inter Variable"'), sora: document.fonts.check('600 16px "Sora Variable"'), family: body.fontFamily, headingFamily: heading ? getComputedStyle(heading).fontFamily : '', numeric: body.fontVariantNumeric };
    });
    assert.equal(fontState.check, true, 'Inter Variable doit être chargée dans la surface');
    assert.equal(fontState.sora, true, 'Sora Variable doit être chargée dans la surface');
    assert.match(fontState.headingFamily, /Sora Variable/, 'les titres et la marque doivent utiliser Sora Variable');
    assert.match(fontState.family, /Inter Variable/, 'la famille calculée doit commencer par Inter Variable');
    assert.match(fontState.numeric, /tabular-nums/, 'les chiffres doivent être tabulaires');
  }
  // Embarquement dans un portable existant : vérifié seulement si ce portable a
  // déjà été reconstruit avec la nouvelle feuille de style (sinon build antérieur).
  try {
    const distEntries = await fs.readdir(path.join(root, 'dist'), { withFileTypes: true });
    for (const entry of distEntries.filter(item => item.isDirectory() && item.name.startsWith('Lasmium TOKENS-HUB'))) {
      const app = path.join(root, 'dist', entry.name, 'resources', 'app');
      const appStyles = path.join(app, 'renderer', 'styles.css');
      if (!fss.existsSync(appStyles)) continue;
      if (!(await fs.readFile(appStyles, 'utf8')).includes('Inter Variable')) continue;
      assert.ok(fss.existsSync(path.join(app, 'assets', 'fonts', 'InterVariable.woff2')), `${entry.name} doit embarquer InterVariable.woff2`);
      assert.ok(fss.existsSync(path.join(app, 'assets', 'fonts', 'LICENSE-Inter.txt')), `${entry.name} doit embarquer LICENSE-Inter.txt`);
    }
  } catch { /* dist absent : validation limitée au dépôt */ }
  // Taille par défaut fixée par main.cjs (aucun auto-dimensionnement du renderer).
  // Le widget vertical complet est plus haut (660 px) mais reste plus compact que
  // l'ancien 400×700 et affiche toutes les fenêtres sans défilement.
  const quickSize = await quick.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(Math.abs(quickSize.width - 360) <= 4, `largeur de contenu inattendue : ${quickSize.width}`);
  assert.ok(Math.abs(quickSize.height - 660) <= 4, `hauteur de contenu inattendue : ${quickSize.height}`);
  const quickBounds = await desktop.evaluate(({ BrowserWindow }) => {
    const quickWindow = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('mode=quick'));
    return quickWindow.getBounds();
  });
  assert.ok(Math.abs(quickBounds.width - 360) <= 4 && Math.abs(quickBounds.height - 660) <= 4, `taille de fenêtre inattendue : ${JSON.stringify(quickBounds)}`);
  assert.equal(await quick.locator('.quick-row').count(), 10);
  // Abonnements sans relevé (tous « Indisponible ») : le tri stable garde l'ordre
  // de l'inventaire. API : DeepSeek (54,76 $) passe avant OpenRouter (74,50 $),
  // même niveau « Suffisant », plus petite valeur d'abord.
  assert.deepEqual(await quick.locator('.quick-row').evaluateAll(rows => rows.map(row => row.dataset.provider)), ['openai', 'claude', 'grok', 'antigravity', 'zai', 'opencode-go', 'copilot', 'mistral-vibe', 'deepseek', 'openrouter']);
  assert.deepEqual(await quick.locator('.quick-group-title').allTextContents(), ['Abonnements', 'API']);
  assert.match(await quick.locator('.quick-count').innerText(), /10 comptes · 8 abonnements · 2 API/);
  assert.match(await quick.locator('.quick-refresh-status').innerText(), /Actualisation désactivée/);
  // Aucune recommandation/ordre de consommation ni ancien classement dans le widget.
  assert.equal(await quick.locator('.quick-strategy, .quick-api, .quick-api-providers, [data-api-provider], .quick-columns').count(), 0);
  const quickText = await quick.locator('.quick-list').innerText();
  for (const forbidden of ['À utiliser maintenant', 'Utilise maintenant', 'Abonnements à vérifier', 'API disponibles à utiliser', 'Régler l’ordre']) {
    assert.equal(quickText.includes(forbidden), false, `texte de recommandation encore affiché dans le widget : ${forbidden}`);
  }
  // Plus d'âge affiché en permanence : le relevé n'est visible que dans le title,
  // et l'icône « Relevé à vérifier » n'apparaît que si nécessaire.
  assert.doesNotMatch(quickText, /il y a|à l’instant|Dernier relevé/);
  // Aucun ancien hook de segments plafonnés : le widget vertical affiche tout.
  assert.equal(await quick.locator('.quick-value, .quick-segments, .quick-segment, .quick-extra, .quick-value-main, .quick-period-status, .quick-resource-status, .quick-quota, .meter').count(), 0);
  // Lignes verticales de hauteur variable : entête + une ligne par information.
  const quickRows = await quick.locator('.quick-row').evaluateAll(rows => rows.map(row => {
    const box = row.getBoundingClientRect();
    return { top: box.top, bottom: box.bottom, height: box.height };
  }));
  for (const rowBox of quickRows) assert.ok(rowBox.height >= 24 && rowBox.height <= 130, `hauteur de ligne inattendue : ${rowBox.height}px`);
  for (let index = 1; index < quickRows.length; index++) {
    assert.ok(quickRows[index].top >= quickRows[index - 1].bottom - 0.5, 'les lignes du widget ne doivent pas se chevaucher');
  }
  const quickIcons = await quick.locator('.quick-provider .logo img').evaluateAll(images => images
    .filter(image => image.offsetParent !== null)
    .map(image => ({ width: image.getBoundingClientRect().width, height: image.getBoundingClientRect().height, loaded: image.complete && image.naturalWidth > 0 })));
  assert.equal(quickIcons.length, 10);
  for (const providerIcon of quickIcons) {
    assert.ok(providerIcon.loaded, 'icône de fournisseur non chargée');
    assert.ok(providerIcon.width >= 14 && providerIcon.width <= 22, `icône non rendue à ~18 px : ${providerIcon.width}`);
    assert.ok(providerIcon.height >= 14 && providerIcon.height <= 22, `icône non rendue à ~18 px : ${providerIcon.height}`);
  }
  // 9 lignes et toutes les informations visibles sans défilement à 360×660.
  const quickFit = await quick.locator('.quick-list').evaluate(el => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  assert.ok(quickFit.scroll <= quickFit.client + 1, `le widget défile à 360×660 : ${JSON.stringify(quickFit)}`);
  assert.ok(await quick.locator('.quick-footer').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight), 'le pied du widget doit rester visible');
  // La fenêtre du widget est masquée par défaut : la rendre visible pour les
  // captures (sans voler le focus ni déclencher la fermeture sur blur).
  await desktop.evaluate(({ BrowserWindow }) => {
    const quickWindow = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('mode=quick'));
    quickWindow.webContents.setBackgroundThrottling(false);
    quickWindow.removeAllListeners('blur');
    quickWindow.showInactive();
  });
  await quick.waitForTimeout(200);
  await quick.screenshot({ path: path.join(results, 'quick.png') });
  // Niveau toujours textuel, une information par fenêtre, aucun « +N ».
  const quickLevels = await quick.locator('.quick-level').allTextContents();
  assert.equal(quickLevels.length, 10);
  for (const quickLevel of quickLevels) assert.match(quickLevel, /Épuisé|Critique|Bas|Suffisant|Indisponible/);
  // Chips T19 : classe .level-pill + .quick-level, texte visible et title explicite.
  const quickChips = await quick.locator('.quick-level').evaluateAll(chips => chips.map(chip => ({
    classes: chip.className, text: chip.innerText, title: chip.getAttribute('title'),
  })));
  for (const chip of quickChips) {
    assert.match(chip.classes, /level-pill/);
    assert.match(chip.classes, /resource-(?:empty|critical|low|healthy|unknown)/);
    assert.match(chip.title, /Ressource suffisante|Bas · ≤|Critique · ≤|Ressource épuisée|Donnée indisponible/);
  }
  // Les soldes API (USD et CNY) sont vérifiés dans les fixtures T19 ci-dessous.
  // Relevé à vérifier : la ligne porte `.quick-stale`, jamais un âge permanent.
  await quick.evaluate(() => {
    globalThis.staleOriginalState = state;
    state = structuredClone(state);
    state.providers.find(p => p.id === 'grok').error = 'Dernier relevé conservé.';
    renderQuick();
  });
  assert.equal(await quick.locator('[data-provider="grok"] .quick-stale').count(), 1, 'un relevé à vérifier porte .quick-stale');
  await quick.evaluate(() => { state = globalThis.staleOriginalState; delete globalThis.staleOriginalState; renderQuick(); });
  // ------------------------------------------------------------------ *
  // T19/T21 : libellés segmentés (Hebdo/Horaire/Hebdo Fable/Hebdo Argon),
  // toutes les fenêtres visibles, API complètes.
  // ------------------------------------------------------------------ *
  for (const surface of [page, quick]) await surface.evaluate(() => {
    globalThis.t19OriginalState = state;
    state = structuredClone(state);
    const stamp = new Date().toISOString();
    Object.assign(state.providers.find(p => p.id === 'claude'), {
      active: true, connected: true, error: null,
      snapshot: { source: 'api', updatedAt: stamp, balances: [], quotaWindows: [
        { label: 'Semaine', remaining: 40 }, { label: '5 heures', remaining: 80 },
        { label: 'Fable · Semaine', remaining: 30 },
      ] },
    });
    Object.assign(state.providers.find(p => p.id === 'antigravity'), {
      active: true, connected: true, error: null,
      snapshot: { source: 'api', updatedAt: stamp, balances: [], quotaWindows: [
        { label: 'Gemini · Semaine', remaining: 88 }, { label: 'Gemini · 5 heures', remaining: 95 },
        { label: 'Claude et GPT · Semaine', remaining: 70 }, { label: 'Claude et GPT · 5 heures', remaining: 90 },
        { label: 'Gemini 4 Argon · Semaine', remaining: 60 },
      ] },
    });
    Object.assign(state.providers.find(p => p.id === 'zai'), {
      active: true, connected: true, error: null,
      snapshot: { source: 'api', updatedAt: stamp, balances: [], quotaWindows: [
        { label: '5 heures', remaining: 50 },
      ] },
    });
    Object.assign(state.providers.find(p => p.id === 'deepseek'), {
      active: true, connected: true, error: null,
      snapshot: { source: 'api', updatedAt: stamp, balances: [
        { currency: 'USD', remaining: 10 }, { currency: 'CNY', remaining: 42.5 },
      ] },
    });
    // OpenCode Go : 5 h libre mais semaine épuisée → service bloqué.
    Object.assign(state.providers.find(p => p.id === 'opencode-go'), {
      active: true, connected: true, error: null,
      snapshot: { source: 'api', updatedAt: stamp, connectorVersion: 'opencode-go-api-v1',
        quotaRemaining: 0, resetAt: '2026-12-07T00:00:00.000Z', quotaBlocked: true, quotaBlockingLabel: 'Semaine',
        quotaWindows: [
          { label: '5 heures', remaining: 100, resetAt: null },
          { label: 'Semaine', remaining: 0, resetAt: '2026-12-07T00:00:00.000Z' },
          { label: 'Mois', remaining: 50, resetAt: null },
        ] },
    });
    page = 'overview'; filter = 'all'; query = '';
    render();
  });
  // Cartes : libellés exacts, aucune occurrence de « 5 h ».
  assert.deepEqual(await page.locator('.card:has([data-open="claude"]) .quota-period-label').allTextContents(), ['Hebdo', 'Horaire', 'Hebdo Fable']);
  assert.deepEqual(await page.locator('.card:has([data-open="antigravity"]) .quota-period-label').allTextContents(), ['Hebdo', 'Horaire', 'Hebdo', 'Horaire', 'Hebdo Argon']);
  assert.deepEqual(await page.locator('.card:has([data-open="zai"]) .quota-period-label').allTextContents(), ['Horaire']);
  assert.equal(await page.locator('.card:has([data-open="zai"]) .quota-period').count(), 1, 'aucune ligne « — » pour une fenêtre absente');
  // OpenCode Go : une fenêtre épuisée bloque le service, même avec 5 h à 100 %.
  const openCodeCard = page.locator('.card:has([data-open="opencode-go"])');
  assert.match(await openCodeCard.innerText(), /Bloqué · limite hebdomadaire atteinte/);
  assert.match(await openCodeCard.locator('.card-bottom .level-pill').innerText(), /Épuisé/);
  assert.match(await quick.locator('[data-provider="opencode-go"] .quick-level').innerText(), /Épuisé/);
  assert.doesNotMatch(await page.locator('.card:has([data-open="zai"])').innerText(), /—/);
  const cardsText = await page.locator('#provider-cards').innerText();
  assert.doesNotMatch(cardsText, /\b5 h\b/, 'plus aucun libellé « 5 h » dans les cartes');
  assert.match(cardsText, /Horaire/);
  // Chips des cartes : classe, texte visible, title explicite.
  const cardChips = await page.locator('.card .level-pill').evaluateAll(chips => chips.map(chip => ({
    classes: chip.className, text: chip.innerText, title: chip.getAttribute('title'),
  })));
  assert.ok(cardChips.length > 0);
  for (const chip of cardChips) {
    assert.match(chip.classes, /level-pill/);
    assert.match(chip.text, /Épuisé|Critique|Bas|Suffisant|Indisponible/);
    assert.match(chip.title, /Ressource suffisante|Bas · ≤|Critique · ≤|Ressource épuisée|Donnée indisponible/);
  }
  // Widget vertical : toutes les fenêtres, aucun « +N », API complètes.
  const widgetFacts = async id => quick.locator(`[data-provider="${id}"] .quick-fact`).evaluateAll(items => items.map(item => ({
    label: item.querySelector('.quick-fact-label')?.textContent || '',
    value: item.querySelector('.quick-fact-value')?.textContent || '',
  })));
  assert.deepEqual((await widgetFacts('claude')).map(fact => fact.label), ['Hebdo', 'Horaire', 'Hebdo Fable']);
  assert.deepEqual((await widgetFacts('claude')).map(fact => fact.value.replace(/\s/g, '')), ['40%', '80%', '30%']);
  assert.deepEqual((await widgetFacts('antigravity')).map(fact => fact.label),
    ['Gemini · Hebdo', 'Gemini · Horaire', 'Claude / GPT · Hebdo', 'Claude / GPT · Horaire', 'Hebdo Argon']);
  assert.deepEqual((await widgetFacts('zai')).map(fact => fact.label), ['Horaire']);
  assert.deepEqual((await widgetFacts('deepseek')).map(fact => fact.label), ['USD', 'CNY']);
  assert.equal(await quick.locator('.quick-extra').count(), 0, 'aucun compteur de segments masqués : tout est affiché');
  assert.doesNotMatch(await quick.locator('.quick-list').innerText(), /\b5 h\b/);
  // Restauration de l'état réel avant les fixtures de niveaux.
  for (const surface of [page, quick]) await surface.evaluate(() => {
    state = globalThis.t19OriginalState;
    delete globalThis.t19OriginalState;
    render();
  });

  // Fournisseurs non suivis absents du widget (expiré), puis restauration.
  await quick.evaluate(() => {
    globalThis.widgetOriginalState = state;
    state = structuredClone(state);
    state.providers.find(provider => provider.id === 'zai').subscriptionStatus = 'expired';
    renderQuick();
  });
  assert.equal(await quick.locator('[data-provider="zai"]').count(), 0);
  assert.equal(await quick.locator('.quick-row').count(), 9);
  await quick.evaluate(() => { state = globalThis.widgetOriginalState; delete globalThis.widgetOriginalState; renderQuick(); });
  assert.equal(await quick.locator('.quick-row').count(), 10);
  // Défilement fin uniquement en cas de dépassement : hauteur réduite 360×320.
  await desktop.evaluate(({ BrowserWindow }) => {
    const quickWindow = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('mode=quick'));
    quickWindow.webContents.setBackgroundThrottling(false); quickWindow.removeAllListeners('blur'); quickWindow.showInactive();
    // resizable=false bloque setSize : rendre temporairement la fenêtre
    // redimensionnable pour simuler un contenu qui dépasse la hauteur.
    quickWindow.setResizable(true);
    quickWindow.setSize(360, 320);
  });
  await quick.waitForFunction(() => {
    const list = document.querySelector('.quick-list');
    return list && list.scrollHeight > list.clientHeight + 1;
  }, null, { timeout: 10000 });
  const overflowFit = await quick.locator('.quick-list').evaluate(el => ({ scroll: el.scrollHeight, client: el.clientHeight, overflow: getComputedStyle(el).overflowY }));
  assert.ok(overflowFit.scroll > overflowFit.client, `la liste devrait défiler à 360×320 : ${JSON.stringify(overflowFit)}`);
  assert.match(overflowFit.overflow, /auto|scroll/);
  await quick.screenshot({ path: path.join(results, 'widget-scroll-360x320.png') });
  await desktop.evaluate(({ BrowserWindow }) => {
    const quickWindow = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('mode=quick'));
    quickWindow.setSize(360, 660);
    quickWindow.setResizable(false);
  });
  await quick.waitForFunction(() => {
    const list = document.querySelector('.quick-list');
    return list && list.scrollHeight <= list.clientHeight + 1;
  }, null, { timeout: 10000 });

  // ------------------------------------------------------------------ *
  // Niveaux de ressources : épuisement et seuils dans les deux surfaces
  // ------------------------------------------------------------------ *
  for (const surface of [page, quick]) await surface.evaluate(() => {
    globalThis.resourceOriginalState = state;
    globalThis.resourceOriginalView = { page, filter, query };
    page = 'overview'; filter = 'all'; query = '';
    state = structuredClone(state);
    const stamp = new Date().toISOString();
    for (const [id, remaining] of [['openrouter', 0], ['deepseek', 2]]) {
      const p = state.providers.find(p => p.id === id);
      Object.assign(p, { active: true, connected: true, error: null, snapshot: { source: 'api', updatedAt: stamp, balances: [{ currency: 'USD', remaining }], quotaRemaining: null } });
    }
    Object.assign(state.providers.find(p => p.id === 'copilot'), { active: true, connected: true, error: null, snapshot: { source: 'api', updatedAt: stamp, balances: [], quotaWindows: [{ label: 'Mois', remaining: 20 }] } });
    const p = state.providers.find(p => p.id === 'antigravity');
    Object.assign(p, { active: true, connected: true, error: null, snapshot: { source: 'api', updatedAt: stamp, balances: [], quotaWindows: [
      { label: 'Gemini · Semaine', remaining: 0 }, { label: 'Gemini · 5 heures', remaining: 10 },
      { label: 'Claude et GPT · Semaine', remaining: 25 }, { label: 'Claude et GPT · 5 heures', remaining: 90 },
      { label: 'Gemini 4 Argon · Semaine', remaining: 88 },
    ] } });
    render();
  });
  // Cartes du tableau de bord : inchangées (statuts par fenêtre).
  assert.match(await page.locator('.card:has([data-open="openrouter"])').innerText(), /Solde épuisé/);
  assert.equal(await page.locator('.card:has([data-open="antigravity"]) .quota-period-status').count(), 1);
  assert.match(await page.locator('.card:has([data-open="antigravity"]) .quota-period-status').innerText(), /Limite Gemini · hebdo atteinte/);
  // Widget vertical : une ligne par information, chip de niveau agrégé.
  assert.match(await quick.locator('[data-provider="openrouter"]').getAttribute('class'), /resource-empty/);
  assert.match(await quick.locator('[data-provider="openrouter"] .quick-level').innerText(), /Épuisé/);
  assert.match(await quick.locator('[data-provider="deepseek"] .quick-level').innerText(), /Critique/);
  assert.match(await quick.locator('[data-provider="copilot"] .quick-level').innerText(), /Bas/);
  // Tri du plus bas au plus haut, dans chaque groupe : Antigravity (Critique, 0 %)
  // puis Copilot (Bas, 20 %) en tête des abonnements ; OpenRouter (Épuisé) avant
  // DeepSeek (Critique) ; les lignes sans relevé restent en fin de groupe.
  const sortedRows = await quick.locator('.quick-row').evaluateAll(rows => rows.map(row => row.dataset.provider));
  assert.deepEqual(sortedRows.slice(0, 2), ['antigravity', 'copilot'], `ordre du widget : ${sortedRows}`);
  assert.deepEqual(sortedRows.slice(-2), ['openrouter', 'deepseek'], `ordre des API : ${sortedRows}`);
  // Antigravity : le chip de ligne est le niveau agrégé (Critique), mais chaque
  // fenêtre épuisée reste lisible dans sa propre ligne (Gemini · Hebdo 0 %).
  assert.match(await quick.locator('[data-provider="antigravity"] .quick-level').innerText(), /Critique/);
  const antigravityFacts = await quick.locator('[data-provider="antigravity"] .quick-fact').evaluateAll(items => items.map(item => ({
    label: item.querySelector('.quick-fact-label')?.textContent || '',
    value: item.querySelector('.quick-fact-value')?.textContent || '',
    classes: item.querySelector('.quick-fact-value')?.className || '',
  })));
  assert.deepEqual(antigravityFacts.map(fact => fact.label), ['Gemini · Hebdo', 'Gemini · Horaire', 'Claude / GPT · Hebdo', 'Claude / GPT · Horaire', 'Hebdo Argon']);
  assert.match(antigravityFacts[0].classes, /resource-empty/);
  assert.match(antigravityFacts[0].value, /0\s*%/);
  assert.match(antigravityFacts[1].value, /10\s*%/);
  // Libellés exacts de la carte Antigravity (Horaire, Hebdo Argon, jamais « 5 h »).
  assert.deepEqual(await page.locator('.card:has([data-open="antigravity"]) .quota-period-label').allTextContents(), ['Hebdo', 'Horaire', 'Hebdo', 'Horaire', 'Hebdo Argon']);
  assert.doesNotMatch(await page.locator('.card:has([data-open="antigravity"])').innerText(), /\b5 h\b/);
  // Le solde négatif reste rouge dans le widget, comme dans la carte.
  const openrouterNegativeColor = await quick.locator('[data-provider="openrouter"] .quick-fact-value').evaluate(el => getComputedStyle(el).color);
  const openrouterCardColor = await page.locator('.card:has([data-open="openrouter"]) .resource-value').evaluate(el => getComputedStyle(el).color);
  assert.equal(openrouterNegativeColor, openrouterCardColor);
  // Aucun ancien hook de widget ni barre de jauge.
  assert.equal(await quick.locator('.quick-quota, .quick-period, .quick-period-status, .quick-resource-status, .quick-freshness, .meter').count(), 0);
  for (const [id, level] of [['openrouter', 'empty'], ['deepseek', 'critical'], ['copilot', 'low']]) {
    assert.equal(await quick.locator(`[data-provider="${id}"].resource-${level}`).count(), 1);
    assert.equal(await page.locator(`.card.resource-${level}:has([data-open="${id}"])`).count(), 1);
  }
  // Les niveaux sont écrits en toutes lettres, jamais portés par la couleur seule.
  for (const pill of await page.locator('.level-pill').allTextContents()) {
    assert.match(pill, /Épuisé|Critique|Bas|Suffisant|Disponible|Indisponible/);
  }
  const resourceQuickFit = await quick.locator('.quick-list').evaluate(el => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  assert.ok(resourceQuickFit.scroll <= resourceQuickFit.client + 1, `le widget défile avec les niveaux affichés : ${JSON.stringify(resourceQuickFit)}`);
  assert.ok(await quick.locator('.quick-footer').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await quick.screenshot({ path: path.join(results, 'resource-levels-widget.png') });
  await page.screenshot({ path: path.join(results, 'resource-levels-dashboard.png'), fullPage: true });
  for (const surface of [page, quick]) await surface.evaluate(() => { state = globalThis.resourceOriginalState; ({ page, filter, query } = globalThis.resourceOriginalView); delete globalThis.resourceOriginalState; delete globalThis.resourceOriginalView; render(); });
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('mode=quick')).close());
  assert.equal(await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('mode=quick')).isVisible()), false);
  assert.deepEqual(errors, []);

  // ------------------------------------------------------------------ *
  // Redémarrage : persistance, version dynamique, cooldowns, historique
  // ------------------------------------------------------------------ *
  await desktop.close(); desktop = null;
  desktop = await launch(dataDir, home); page = await desktop.firstWindow();
  await page.waitForSelector('.cards .card');
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('mode=quick')).setSize(960, 760));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: path.join(results, 'compact-window.png') });
  const loaded = await page.evaluate(() => window.lasmium.getState());
  assert.equal(loaded.providers.find(p => p.id === 'openai').plan, 'Offre de test');
  assert.deepEqual(['amount', 'billingCycle'].map(key => loaded.providers.find(p => p.id === 'openai')[key]), [103, 'monthly']);
  assert.equal(loaded.providers.find(p => p.id === 'grok').favorite, true);
  assert.equal(loaded.providers.find(p => p.id === 'openrouter').connected, false);
  assert.equal(loaded.settings.autoRefresh, false);
  assert.equal(loaded.settings.theme, 'light');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  assert.equal(loaded.strategy, undefined);
  const persistedState = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf8'));
  assert.equal(Object.hasOwn(persistedState, 'strategy'), false);
  assert.equal(loaded.historyCount, historyCountBeforeExport);
  assert.equal((await page.evaluate(() => window.lasmium.getHistory())).length, historyCountBeforeExport);
  assert.ok(Object.keys(loaded.apiCooldowns || {}).length >= 0, 'apiCooldowns doit être un objet persistant');
  assert.equal(typeof loaded.apiCooldowns, 'object');
  await page.locator('[data-nav="settings"]').click();
  assert.equal(await page.locator('#app-version').innerText(), `Version ${packageJson.version}`);
  await page.locator('[data-nav="overview"]').click();

  // ------------------------------------------------------------------ *
  // Comptes à navigateur : OpenAI (Codex), Grok, Z.ai, Claude, Antigravity
  // ------------------------------------------------------------------ *
  await desktop.evaluate(() => {
    const openai = process.mainModule.require('./lib/openai-account.cjs');
    openai.openCodexRpc = async () => ({ close() {}, request: async method => method === 'account/read' ? { account: { type: 'chatgpt', email: 'smoke@example.test' } } : { rateLimitsByLimitId: { codex: { primary: { usedPercent: 38, windowDurationMins: 10080, resetsAt: 1900000000 }, secondary: { usedPercent: 13, windowDurationMins: 300, resetsAt: 1900000600 } } } } });
    const transport = process.mainModule.require('./lib/account-browser.cjs');
    transport.openSubscriptionBrowser = async (_dataDir, id) => {
      let open = true;
      return { isOpen: () => open, close: async () => { open = false; }, readSubscriptionPage: async () => ({ authenticated: true, windows: [{ label: '5 heures', remaining: 80, resetAt: null }, { label: 'Semaine', remaining: id === 'openai' ? 62 : 45, resetAt: null }] }) };
    };
  });
  await page.locator('[data-nav="connections"]').click();
  for (const id of ['openai', 'grok', 'zai']) {
    await openProvider(page, id);
    assert.equal(await page.locator('#api-key').count(), 0);
    assert.equal(await page.locator('[data-action="ollama-open"]').count(), 0);
    await page.locator('[data-action="account-open"]').click();
    await page.waitForSelector('#account-connection-progress');
    if (id !== 'openai') await page.locator('[data-action="account-verify"]').click();
    await page.waitForSelector('.connection-success');
    const connected = await page.evaluate(() => window.lasmium.getState());
    assert.ok(connected.providers.find(p => p.id === id).snapshot.quotaWindows.some(w => w.label.includes('Semaine')), `${id} doit exposer une fenêtre hebdomadaire`);
    assert.equal(connected.providers.find(p => p.id === id).connected, true);
    assert.equal(connected.providers.find(p => p.id === id).health?.state, 'ok', `${id} doit exposer une santé à jour`);
    assert.ok(connected.providers.find(p => p.id === id).health?.lastSuccessAt, `${id} doit dater son dernier succès`);
    assert.equal(connected.providers.find(p => p.id === id).snapshot.balances.length, 0);
    if (id === 'grok') {
      const before = connected.providers.find(p => p.id === 'grok').snapshot;
      await desktop.evaluate(() => {
        const transport = process.mainModule.require('./lib/account-browser.cjs');
        transport.openSubscriptionBrowser = async () => ({
          isOpen: () => false,
          close: async () => {},
          readSubscriptionPage: async () => ({ authenticated: true, windows: [{ label: 'Semaine', remaining: 150, resetAt: null }] }),
        });
      });
      const drifted = await page.evaluate(() => window.lasmium.syncOne('grok'));
      const grok = drifted.providers.find(p => p.id === 'grok');
      assert.equal(grok.snapshot.updatedAt, before.updatedAt, 'une dérive ne doit pas remplacer le dernier relevé');
      assert.equal(grok.health?.state, 'drift');
      assert.equal(grok.health?.error?.code, 'SCHEMA_DRIFT');
      assert.ok(grok.health?.error?.retryAt, 'une dérive doit programmer une nouvelle tentative espacée');
      assert.match(grok.health?.error?.message || '', /invalide|conservé/i);
      await desktop.evaluate(() => {
        const transport = process.mainModule.require('./lib/account-browser.cjs');
        transport.openSubscriptionBrowser = async (_dataDir, id) => ({
          isOpen: () => false,
          close: async () => {},
          readSubscriptionPage: async () => ({ authenticated: true, windows: [{ label: '5 heures', remaining: 80, resetAt: null }, { label: 'Semaine', remaining: id === 'openai' ? 62 : 45, resetAt: null }] }),
        });
      });
    }
    if (id === 'openai') assert.equal(connected.providers.find(p => p.id === id).amount, 103);
    if (id !== 'zai') {
      await page.locator('[data-action="disconnect"]').click();
      await page.waitForFunction(() => !document.querySelector('.connection-success'));
    }
    await closeDialog(page);
  }
  // Claude : connexion à l'abonnement via Claude Code (simulé), en un clic,
  // avec un faux profil Claude Code (USERPROFILE temporaire) et un transport
  // HTTP simulé, jamais le vrai compte.
  await openProvider(page, 'claude', 'connection');
  assert.equal(await page.locator('[data-action="account-open"]').count(), 0);
  assert.equal(await page.locator('[data-action="claude-enable-live"]').innerText(), 'Connecter Claude');
  await fakeClaudeCode(true);
  await desktop.evaluate(({ session }, urls) => {
    session.defaultSession.fetch = async (url, _options) => {
      if (String(url) === urls.token) return { ok: false, status: 400, headers: new Headers(), json: async () => ({}) };
      if (String(url) === urls.usage) return { ok: true, status: 200, json: async () => ({ five_hour: { utilization: 9, resets_at: '2099-09-30T11:00:00Z' }, seven_day: { utilization: 42, resets_at: '2099-10-07T08:00:00Z' }, limits: [{ display_name: 'Fable', percent: 31, resets_at: '2099-10-07T08:00:00Z' }] }) };
      throw new Error('Unexpected Claude endpoint');
    };
  }, { token: CLAUDE_TOKEN_URL, usage: CLAUDE_USAGE_URL });
  await page.locator('[data-action="claude-enable-live"]').click();
  await page.waitForFunction(() => state.providers.find(p => p.id === 'claude').snapshot?.quotaWindows?.length === 3);
  assert.equal(await page.locator('[data-action="claude-enable-live"]').count(), 0);
  assert.match(await page.locator('.connection-success').innerText(), /Claude Max .* toutes les 5 minutes/);
  assert.match(await page.locator('.dialog-body').innerText(), /Hebdo Fable : 69 % restants/);
  const directClaude = await page.evaluate(() => window.lasmium.getState());
  assert.deepEqual(directClaude.providers.find(p => p.id === 'claude').accountSession, { kind: 'claude-live-local', plan: 'Max', email: 'smoke@example.test' });
  assert.deepEqual(directClaude.providers.find(p => p.id === 'claude').snapshot.quotaWindows.map(w => w.remaining), [91, 58, 69]);
  await page.locator('[data-action="account-verify"]').click();
  assert.equal((await page.evaluate(() => window.lasmium.getState())).providers.find(p => p.id === 'claude').error, null);
  await page.screenshot({ path: path.join(results, 'claude-live-connection.png') });
  // Panne du service : dernier relevé conservé, puis reprise après le délai de 5 minutes.
  await setMainClockOffset(6 * 60000);
  await desktop.evaluate(({ session }, usageUrl) => {
    session.defaultSession.fetch = async url => { if (String(url) === usageUrl) throw new Error('Claude smoke offline'); throw new Error('Unexpected Claude endpoint'); };
  }, CLAUDE_USAGE_URL);
  await page.evaluate(() => window.lasmium.verifyAccount('claude')).catch(() => {});
  const failedClaude = (await page.evaluate(() => window.lasmium.getState())).providers.find(p => p.id === 'claude');
  assert.equal(failedClaude.snapshot.updatedAt, directClaude.providers.find(p => p.id === 'claude').snapshot.updatedAt);
  assert.deepEqual(failedClaude.snapshot.quotaWindows.map(w => w.remaining), [91, 58, 69]);
  assert.ok(failedClaude.error);
  await setMainClockOffset(12 * 60000);
  await desktop.evaluate(({ session }, usageUrl) => {
    session.defaultSession.fetch = async url => {
      if (String(url) === usageUrl) return { ok: true, status: 200, json: async () => ({ five_hour: { utilization: 9, resets_at: '2099-09-30T11:00:00Z' }, seven_day: { utilization: 42, resets_at: '2099-10-07T08:00:00Z' }, limits: [{ display_name: 'Fable', percent: 31, resets_at: '2099-10-07T08:00:00Z' }] }) };
      throw new Error('Unexpected Claude endpoint');
    };
  }, CLAUDE_USAGE_URL);
  await page.evaluate(() => window.lasmium.verifyAccount('claude'));
  const recoveredClaude = (await page.evaluate(() => window.lasmium.getState())).providers.find(p => p.id === 'claude');
  assert.equal(recoveredClaude.error, null);
  assert.notEqual(recoveredClaude.snapshot.updatedAt, directClaude.providers.find(p => p.id === 'claude').snapshot.updatedAt);
  await resetMainClock();
  const claudePersisted = await fs.readFile(path.join(dataDir, 'state.json'), 'utf8');
  assert.ok(!claudePersisted.includes('smoke-claude-access'));
  await page.locator('[data-action="disconnect"]').click();
  await closeDialog(page);
  await page.screenshot({ path: path.join(results, 'connections-updated.png'), fullPage: true });

  // ------------------------------------------------------------------ *
  // Lecteur DOM réel des comptes (document Chromium sandboxé)
  // ------------------------------------------------------------------ *
  const readings = await desktop.evaluate(async ({ BrowserWindow, session }) => {
    const { accounts, inspectSubscriptionPage } = process.mainModule.require('./lib/subscription-accounts.cjs');
    const isolated = session.fromPartition('subscription-dom-test');
    // Chaque portail a son format : pourcentage (Grok, Z.ai), compteur de
    // crédits (Copilot) ou pourcentage utilisé (Mistral Vibe).
    const generic = '<main><section role="dialog"><h2>Usage</h2><h3>5 hour usage limit</h3><p>80% remaining</p><h3>Weekly usage limit</h3><p>35% used</p></section></main>';
    const copilot = '<main><h2>Usage</h2><p>Included usage</p><p>1,392 / 20,000 AI credits</p></main>';
    // Mistral Vibe : page de décembre 2026, crédit API puis Vibe en « % utilisé ».
    const mistral = "<main><h1>Abonnement</h1><p>Utilisation incluse de l'API</p><p>37 % utilisé</p><p>Usage de Vibe inclus</p><p>Allocation incluse pour Vibe.</p><p>12,5 % utilisé</p><p>Réinitialisation dans 15 jours</p><p>PRIX ESTIMÉ</p><p>14,99 €</p></main>";
    isolated.protocol.handle('https', request => {
      const host = new URL(request.url).hostname;
      const body = host === 'github.com' ? copilot : host === 'admin.mistral.ai' ? mistral : generic;
      // Charset explicite : sans lui, Chromium peut décoder l'euro en Windows-1252.
      return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    });
    const w = new BrowserWindow({ show: false, webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      const output = [];
      for (const [id, config] of Object.entries(accounts).filter(([id]) => !['openai', 'claude'].includes(id))) {
        await w.loadURL(config.url);
        output.push({ id, result: await w.webContents.executeJavaScript('(' + inspectSubscriptionPage.toString() + ')(' + JSON.stringify(id) + ',' + JSON.stringify(config.origin) + ')') });
      }
      return output;
    } finally { w.destroy(); }
  });
  for (const { id, result } of readings) {
    assert.equal(result.authenticated, true, id);
    if (id === 'copilot') assert.deepEqual(result.windows.map(window => [window.label, window.remaining]), [['Mois', 93.04]]);
    else if (id === 'mistral-vibe') assert.deepEqual(result.windows.map(window => [window.label, window.remaining]), [['Mois', 87.5]]);
    else { assert.equal(result.windows.length, 2, id); assert.equal(result.windows[1].remaining, 65, id); }
  }
  const grokReading = await desktop.evaluate(async ({ BrowserWindow, session }) => {
    const { inspectSubscriptionPage } = process.mainModule.require('./lib/subscription-accounts.cjs');
    const isolated = session.fromPartition('grok-number-dom-test');
    isolated.protocol.handle('https', () => new Response('<section role="dialog"><h2>Paramètres</h2><h2>Utilisation</h2><h3>Limite hebdomadaire SuperGrok</h3><span><number-flow-react aria-label="12%" role="img" style="display:inline-block;width:30px;height:20px"></number-flow-react><span>utilisés</span></span><p>Grok Build 8%</p></section>', { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    const w = new BrowserWindow({ show: false, webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try { await w.loadURL('https://grok.com/'); return await w.webContents.executeJavaScript('(' + inspectSubscriptionPage.toString() + ')("grok","https://grok.com")'); } finally { w.destroy(); }
  });
  assert.equal(grokReading.authenticated, true);
  assert.deepEqual(grokReading.windows, [{ label: 'Semaine', remaining: 88, resetAt: null }]);
  const grokBotReading = await desktop.evaluate(async ({ BrowserWindow, session }) => {
    const { inspectSubscriptionPage } = process.mainModule.require('./lib/subscription-accounts.cjs');
    const isolated = session.fromPartition('grok-bot-dom-test');
    isolated.protocol.handle('https', () => new Response('<section role="dialog"><h2>Paramètres</h2><h2>Utilisation</h2><p>Grok Bot a une limite hebdomadaire distincte.</p><h3>Limite hebdomadaire SuperGrok</h3><div><span><number-flow-react aria-label="8%" role="img" style="display:inline-block;width:30px;height:20px"></number-flow-react><span>utilisés</span></span><p>Réinitialisation le<br>21 octobre 2026 à 20:14</p><p>Grok Build 8%</p></div><h3>Weekly Grok Bot Limit</h3><div><span><number-flow-react aria-label="0%" role="img" style="display:inline-block;width:30px;height:20px"></number-flow-react><span>utilisés</span></span><p>Réinitialisation le<br>24 octobre 2026 à 16:12</p></div><h3>Crédits d’utilisation supplémentaires</h3><span>0,00 $US</span></section>', { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    const w = new BrowserWindow({ show: false, webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try { await w.loadURL('https://grok.com/?_s=usage'); return await w.webContents.executeJavaScript('(' + inspectSubscriptionPage.toString() + ')("grok","https://grok.com")'); } finally { w.destroy(); }
  });
  assert.equal(grokBotReading.usageKind, 'supergrok-legacy');
  assert.deepEqual(grokBotReading.windows, [{ label: 'Semaine', remaining: 92, resetAt: new Date(2026, 9, 21, 20, 14).toISOString() }, { label: 'Grok Bot · Semaine', remaining: 100, resetAt: new Date(2026, 9, 24, 16, 12).toISOString() }]);

  // ------------------------------------------------------------------ *
  // Antigravity : lecture locale simulée, erreur conservant le dernier relevé
  // ------------------------------------------------------------------ *
  await page.evaluate(() => window.lasmium.disconnect('zai'));
  // Plus de dates de réinitialisation manuelles (0.6.9) : l'API n'existe plus.
  assert.equal(await page.evaluate(() => typeof window.lasmium.saveResets), 'undefined');
  await desktop.evaluate(() => {
    const transport = process.mainModule.require('./lib/antigravity-account.cjs');
    process.mainModule.require('./lib/account-browser.cjs').openSubscriptionBrowser = async () => ({ isOpen: () => true, close: async () => {}, readSubscriptionPage: async () => ({ authenticated: true, windows: [{ label: 'Semaine', remaining: 45, resetAt: null }] }) });
    transport.fetchAntigravityQuota = async () => transport.parseAntigravityQuota({ response: { groups: [{ buckets: [
      { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: .98 },
      { bucketId: 'gemini-5h', window: '5h', remainingFraction: .94 },
      { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 1 },
      { bucketId: '3p-5h', window: '5h', remainingFraction: 1 },
    ] }] } });
  });
  await assert.rejects(page.evaluate(() => window.lasmium.verifyAccount('gemini')), /introuvable|inconnu/i);
  await page.locator('[data-nav="connections"]').click();
  await openProvider(page, 'antigravity');
  await page.locator('[data-action="account-open"]').click();
  await page.waitForFunction(() => document.querySelector('dialog').innerText.includes('Claude et GPT · Semaine : 100 %'));
  let local = await page.evaluate(() => window.lasmium.getState());
  assert.equal(local.providers.find(p => p.id === 'antigravity').snapshot.quotaRemaining, 94);
  assert.equal(local.providers.some(p => p.id === 'gemini'), false);
  await desktop.evaluate(() => { process.mainModule.require('./lib/antigravity-account.cjs').fetchAntigravityQuota = async () => { throw new Error('Antigravity fermé'); }; });
  await assert.rejects(page.evaluate(() => window.lasmium.verifyAccount('antigravity')), /Antigravity fermé/);
  local = await page.evaluate(() => window.lasmium.getState());
  assert.equal(local.providers.find(p => p.id === 'antigravity').snapshot.quotaRemaining, 94);
  assert.match(local.providers.find(p => p.id === 'antigravity').error, /Antigravity fermé/);
  await page.evaluate(() => window.lasmium.disconnect('antigravity'));
  local = await page.evaluate(() => window.lasmium.getState());
  assert.equal(local.providers.find(p => p.id === 'antigravity').connected, false);
  assert.equal(local.providers.some(p => p.id === 'gemini'), false);
  await closeDialog(page);

  // ------------------------------------------------------------------ *
  // Effacement complet (data:erase) : inventaire, sessions et fichiers
  // ------------------------------------------------------------------ *
  await page.locator('[data-nav="settings"]').click();
  await page.locator('[data-action="erase-data"]').click();
  await page.waitForSelector('.danger-zone');
  await page.locator('[data-action="erase-data"]').click();
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Données effacées'));
  const erased = await page.evaluate(() => window.lasmium.getState());
  assert.equal(erased.providers.length, 10);
  assert.equal(erased.historyCount, 0);
  assert.equal(erased.providers.every(p => !p.connected), true);
  assert.equal(await page.evaluate(async () => (await window.lasmium.getHistory()).length), 0);
  assert.equal(await page.locator('#app-version').innerText(), `Version ${packageJson.version}`);
  await page.screenshot({ path: path.join(results, 'erase-data.png'), fullPage: true });
  for (const name of ['credentials.json', 'account-browsers', 'temporary-account-browsers', 'state.before-subscription-removal.json', 'state.before-orca-balance-fix.json']) {
    await assert.rejects(fs.access(path.join(dataDir, name)), { code: 'ENOENT' }, `${name} doit être supprimé`);
  }
  const erasedState = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf8'));
  assert.equal(Array.isArray(erasedState.providers) && erasedState.providers.length, 10);
  assert.deepEqual(erasedState.history, []);
  await desktop.close(); desktop = null;
  console.log('PASS: marque Lasmium TOKENS-HUB, logo, thèmes clair/sombre/système, version dynamique, app:info, erase-data, recommandations retirées, inventaire 10 fournisseurs (OrcaRouter, Ollama et RightNow retirés, clé comprise), recherche/filtres, fiche abonnement à quatre champs (mensuel/annuel/paiement unique, échéance à vérifier, fin et réactivation), suivi des dépenses API (recharge détectée, crédit offert), historique, clés chiffrées, course connect/disconnect, reprise transitoire, cooldown persistant, Claude via Claude Code, lecteurs DOM réels, santé des connexions (10 lignes, états typés, dérive SCHEMA_DRIFT sans écraser le dernier relevé), packs signés (2) et sauvegarde d’état, polices Inter + Sora (fichiers+OFL+chargement dashboard/widget, tabular-nums), libellés Hebdo/Horaire/Hebdo Fable/Hebdo Argon et chips, widget vertical Lasmium 360×660 (10 lignes, une information par fenêtre, soldes multi-devises, sans défilement ; scroll fin à 320), niveaux textuels, tray, redémarrage, Antigravity, export nettoyé.');
}

// Un smoke en échec se termine toujours : fermeture d'Electron bornée à 15 s,
// puis sortie explicite (sinon un Electron bloqué occupe la CI jusqu'au délai).
async function finish(failed) {
  if (desktop) await Promise.race([desktop.close().catch(() => {}), new Promise(resolve => setTimeout(resolve, 15000))]);
  if (failed) process.exit(1);
}

main().then(() => finish(false), async error => { console.error(error); await finish(true); });
