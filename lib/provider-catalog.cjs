const { accounts } = require('./subscription-accounts.cjs');
// Claude passe par Claude Code (jamais par le site) : sa fiche n'est donc pas un portail web.
const CLAUDE_ACCOUNT = Object.freeze({ scope: 'Claude · 5 heures et semaine', hint: '' });
const withoutOpenAi = ({ openai: _openai, ...others }) => others;
const DESCRIPTIONS = {
  openai: 'Limites réelles et dates de remise à zéro, lues par l’interface officielle de Codex.',
  claude: 'Quotas de ton abonnement Claude (Horaire, Hebdo, Hebdo Fable), lus via la connexion officielle de Claude Code.',
};
const INSTRUCTIONS = {
  openai: accounts.openai.hint,
  claude: 'Clique sur Connecter Claude : la connexion officielle de Claude Code s’ouvre dans ton navigateur, connecte-toi avec ton compte Claude (abonnement Pro ou Max). Lasmium TOKENS-HUB lit ensuite tes quotas toutes les 5 minutes, toujours sur ton abonnement, et renouvelle la connexion seul. Les valeurs affichées sont les pourcentages restants.',
};
const connectors = {
  antigravity: {
    mode: 'account', localAccount: true,
    description: 'Quotas Antigravity : Gemini et Claude/GPT sur cinq heures et la semaine, et Gemini 4 Argon sur la semaine.',
    instructions: 'Garde Antigravity 2.0 ouvert et connecté à ton compte Google. Clique sur Connecter Antigravity pour lire ses quotas locaux. Aucune CLI à installer.',
    scope: 'Antigravity · Gemini, Claude/GPT et Argon · quotas distincts',
  },
  // OpenAI (Codex), Claude (Claude Code) et les portails web : même forme, ordre d'affichage conservé.
  ...Object.fromEntries(Object.entries({ openai: accounts.openai, claude: CLAUDE_ACCOUNT, ...withoutOpenAi(accounts) }).map(([id, config]) => [id, {
    mode: 'account', browserAccount: id !== 'openai' && id !== 'claude', codexAccount: id === 'openai', localAccount: id === 'claude',
    description: DESCRIPTIONS[id] || 'Connexion au compte et lecture des pourcentages de quota affichés dans les réglages d’utilisation.',
    instructions: INSTRUCTIONS[id] || `Connecte-toi sur le site officiel dans Chrome ou Edge. ${config.hint} La détection est automatique lorsque les quotas sont lisibles.`,
    scope: config.scope,
  }])),
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/credits',
    keyLabel: 'Clé de gestion OpenRouter',
    description: 'Crédits achetés, consommés et restants sur le compte.',
    instructions: 'Utilise une clé de gestion OpenRouter (Management key). Une clé d’inférence ordinaire ne donne pas accès au solde global.',
    scope: 'Solde du compte · USD',
  },
  deepseek: {
    endpoint: 'https://api.deepseek.com/user/balance',
    keyLabel: 'Clé API DeepSeek',
    description: 'Solde disponible du compte, dans sa devise d’origine.',
    instructions: 'Utilise une clé API de DeepSeek Platform pour lire le solde de ton compte.',
    scope: 'Solde du compte · USD / CNY',
  },
  // RightNow (RightNow AI) : ancien nom RunInfra. L'identifiant `runinfra` est
  // conservé pour garder la clé et l'historique enregistrés.
  runinfra: {
    endpoint: 'https://api.rightnowai.co/v1/credits',
    keyLabel: 'Clé API d’espace de travail RightNow',
    description: 'Solde de l’espace de travail, crédits réservés et dépenses de la période.',
    instructions: 'Utilise une clé API d’espace de travail RightNow créée sur la page API keys du tableau de bord (rightnowai.co), sans restriction à un déploiement ou à un endpoint. Une clé RunInfra existante reste valable. Une clé limitée à un déploiement ne peut pas consulter les crédits.',
    scope: 'Solde de l’espace de travail · USD',
  },
  // OpenCode Go (0.6.23) : la console ne publie que des estimations par modèle ;
  // l'endpoint officiel, avec une clé Go, donne les pourcentages réels.
  'opencode-go': {
    endpoint: 'https://opencode.ai/inference/go/v1/usage',
    keyLabel: 'Clé API OpenCode Go',
    description: 'Limites 5 heures, semaine et mois de ton abonnement Go, en pourcentage restant.',
    instructions: 'Crée une clé API Go dans la console OpenCode (opencode.ai/console), puis colle-la ici. L’endpoint officiel donne les pourcentages réels ; la page Go de la console n’affiche que des estimations par modèle.',
    scope: 'Abonnement Go · 5 heures, semaine et mois',
  },
};

function connectionInfo(id) {
  if (!Object.hasOwn(connectors, id)) return null;
  const descriptor = connectors[id];
  if (!descriptor) return null;
  const { endpoint, ...info } = descriptor;
  return info;
}
module.exports = { connectors, connectionInfo };
