const rows = [
  ['openai', 'OpenAI GPT', 'subscription', 'O', '#a5b8aa', true],
  ['claude', 'Anthropic Claude', 'subscription', 'C', '#d8a081', true],
  ['grok', 'xAI Grok', 'subscription', 'X', '#bcbcc9', false],
  ['antigravity', 'Antigravity', 'subscription', 'A', '#9bbff5', true],
  ['zai', 'Z.ai', 'subscription', 'Z', '#9cafeb', true],
  ['opencode-go', 'OpenCode Go', 'subscription', 'OC', '#6fd6b0', true],
  ['copilot', 'GitHub Copilot', 'subscription', 'GH', '#b49cf5', true],
  ['mistral-vibe', 'Mistral Vibe', 'subscription', 'MV', '#f0a868', true],
  ['openrouter', 'OpenRouter', 'api', '↗', '#9caaf7', true],
  ['deepseek', 'DeepSeek Platform', 'api', 'D', '#8aaaff', true],
  ['runinfra', 'RightNow', 'api', 'RN', '#76b900', false],
];

function createSeed() {
  return {
    version: 1,
    providers: rows.map(([id, name, type, monogram, color, favorite]) => ({
      id, name, type, amount: null, renewalDate: null, monogram, color, favorite,
      currency: 'USD', billingCycle: 'unknown', plan: id === 'claude' ? 'Claude Pro' : '', active: true,
      ...(type === 'subscription' ? { subscriptionStatus: 'active' } : {}),
      snapshot: null, error: null, lastAttempt: null,
    })),
    settings: { autoRefresh: true, notifications: false, lowBalance: 5, theme: 'system' },
    apiCooldowns: {},
    connectorHealth: {},
    history: [],
  };
}
module.exports = { createSeed };
