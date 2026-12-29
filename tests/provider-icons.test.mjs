import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, load, render } from './helpers/render.mjs';

const { API_BADGE_COLORS, PROVIDER_ICON_ENTRIES, PROVIDER_ICON_KEYS, buildProviderIconsCss, isApiProvider, namespaceSvgIds, providerIconDataUrl, resolveProviderIconKey } = await load('lib/provider-icons.ts');
const { ColoredProviderIcon } = await load('components/provider-icon.tsx');

test('every installed bb provider maps to its official icon', () => {
  assert.equal(resolveProviderIconKey({ id: 'claude-code', displayName: 'Claude Code' }), 'claude');
  assert.equal(resolveProviderIconKey({ id: 'acp-claude-acp', displayName: 'Claude API' }), 'claude-api');
  assert.equal(resolveProviderIconKey({ id: 'codex', displayName: 'Codex' }), 'openai');
  assert.equal(resolveProviderIconKey({ id: 'acp-antigravity', displayName: 'Antigravity' }), 'antigravity');
  assert.equal(resolveProviderIconKey({ id: 'acp-gemini-google', displayName: 'Google (подписка)' }), 'gemini');
  assert.equal(resolveProviderIconKey({ id: 'acp-opencode', displayName: 'opencode' }), 'opencode');
  assert.equal(resolveProviderIconKey({ id: 'acp-grok', displayName: 'Grok Build' }), 'grok');
});

test('fuzzy keyword rules cover ACP and custom providers without short-token false positives', () => {
  assert.equal(resolveProviderIconKey({ id: 'acp-deepseek-r1', displayName: 'DeepSeek' }), 'deepseek');
  assert.equal(resolveProviderIconKey({ id: 'my-router', displayName: 'OpenRouter' }), 'openrouter');
  assert.equal(resolveProviderIconKey({ id: 'local-1', displayName: 'Ollama Local' }), 'ollama');
  assert.equal(resolveProviderIconKey({ id: 'acp-kimi', displayName: 'Kimi Code' }), 'kimi');
  assert.equal(resolveProviderIconKey({ id: 'acp-pi', displayName: 'Pi' }), 'pi');
  assert.equal(resolveProviderIconKey({ id: 'acp-omp', displayName: 'Oh My Pi' }), 'pi');
  assert.equal(resolveProviderIconKey({ id: 'acp-cursor', displayName: 'Cursor' }), 'cursor');
  assert.equal(resolveProviderIconKey({ id: 'custom-gh', displayName: 'GitHub Copilot' }), 'githubcopilot');
  assert.equal(resolveProviderIconKey({ id: 'custom-api', displayName: 'Fast API Runner' }), null);
  assert.equal(resolveProviderIconKey({ id: 'custom-sample', displayName: 'Sample Model' }), null);
  assert.equal(resolveProviderIconKey({ id: 'unknown-vendor', displayName: 'Mystery Bot' }), null);
});

test('monochrome marks stay theme-adaptive and Claude API renders an API badge', () => {
  assert.equal(PROVIDER_ICON_ENTRIES.openai.fill, 'currentColor');
  assert.equal(PROVIDER_ICON_ENTRIES.grok.fill, 'currentColor');
  assert.equal(PROVIDER_ICON_ENTRIES.xai.fill, 'currentColor');
  assert.equal(PROVIDER_ICON_ENTRIES['claude-api'].badgeText, 'API');

  const claudeApiHtml = render(ColoredProviderIcon, { provider: { id: 'acp-claude-acp', displayName: 'Claude API' }, className: 'size-4' });
  assert.match(claudeApiHtml, />API<\/span>/);
  assert.match(claudeApiHtml, /#D97757/);

  const codexHtml = render(ColoredProviderIcon, { provider: { id: 'codex', displayName: 'Codex' }, className: 'size-4' });
  assert.match(codexHtml, /fill="currentColor"/);

  const grokHtml = render(ColoredProviderIcon, { provider: { id: 'acp-grok', displayName: 'Grok Build' }, className: 'size-4' });
  assert.match(grokHtml, /fill="currentColor"/);

  const unknownHtml = render(ColoredProviderIcon, { provider: { id: 'mystery', displayName: 'Mystery' }, className: 'size-4' });
  assert.equal(unknownHtml, '');
});

test('dual-mode providers get harmonized API badges only when configured as API/BYOK', () => {
  // Installed subscription providers stay badge-free
  assert.equal(isApiProvider({ id: 'claude-code', displayName: 'Claude Code' }, 'claude'), false);
  assert.equal(isApiProvider({ id: 'codex', displayName: 'Codex' }, 'openai'), false);
  assert.equal(isApiProvider({ id: 'acp-gemini-google', displayName: 'Google (подписка)' }, 'gemini'), false);
  assert.equal(isApiProvider({ id: 'acp-grok', displayName: 'Grok Build' }, 'grok'), false);
  assert.equal(isApiProvider({ id: 'acp-opencode', displayName: 'opencode' }, 'opencode'), false);

  // API/BYOK variants of dual-mode providers get the badge
  assert.equal(isApiProvider({ id: 'acp-claude-acp', displayName: 'Claude API' }, 'claude-api'), true);
  assert.equal(isApiProvider({ id: 'acp-openai-api', displayName: 'OpenAI API' }, 'openai'), true);
  assert.equal(isApiProvider({ id: 'acp-gemini-api', displayName: 'Gemini API' }, 'gemini'), true);
  assert.equal(isApiProvider({ id: 'acp-grok-api', displayName: 'Grok API' }, 'grok'), true);
  assert.equal(isApiProvider({ id: 'acp-deepseek-api', displayName: 'DeepSeek' }, 'deepseek'), true);
  assert.equal(isApiProvider({ id: 'acp-kimi', displayName: 'Kimi (API)' }, 'kimi'), true);
  assert.equal(isApiProvider({ id: 'acp-qwen', displayName: 'Qwen BYOK' }, 'qwen'), true);
  assert.equal(isApiProvider({ id: 'acp-cursor', displayName: 'Cursor BYOK' }, 'cursor'), true);

  // Pure API routers & local runtimes do not spam an API badge
  assert.equal(isApiProvider({ id: 'openrouter-api', displayName: 'OpenRouter API' }, 'openrouter'), false);
  assert.equal(isApiProvider({ id: 'ollama-api', displayName: 'Ollama API' }, 'ollama'), false);
  assert.equal(isApiProvider({ id: 'mystery-api', displayName: 'Mystery API' }, null), false);

  // Every dual-mode key maps to an existing icon entry
  for (const key of Object.keys(API_BADGE_COLORS)) {
    assert.ok(PROVIDER_ICON_ENTRIES[key], `API_BADGE_COLORS key ${key} must exist in PROVIDER_ICON_ENTRIES`);
  }

  const openaiApiHtml = render(ColoredProviderIcon, { provider: { id: 'acp-openai-api', displayName: 'OpenAI API' }, className: 'size-4' });
  assert.match(openaiApiHtml, />API<\/span>/);
  assert.match(openaiApiHtml, /color-mix/);

  const geminiApiHtml = render(ColoredProviderIcon, { provider: { id: 'acp-gemini-api', displayName: 'Gemini API' }, className: 'size-4' });
  assert.match(geminiApiHtml, />API<\/span>/);
  assert.match(geminiApiHtml, /#3B82F6/i);
});

test('every catalog key resolves to itself and CSS generation covers provider-usage safely', () => {
  for (const key of PROVIDER_ICON_KEYS) {
    assert.equal(resolveProviderIconKey({ id: key, displayName: key }), key, `catalog key ${key} must resolve to itself`);
  }

  const antigravityUrl = providerIconDataUrl('antigravity', 'light', false);
  assert.match(antigravityUrl, /^data:image\/svg\+xml;charset=utf-8,/);

  const claudeApiUrl = providerIconDataUrl('claude-api', 'light', true);
  assert.match(decodeURIComponent(claudeApiUrl), />API<\/text>/);

  const css = buildProviderIconsCss([
    { id: 'claude-code', displayName: 'Claude Code', logoUrl: '/api/v1/system/providers/claude-code/logo?h=abc' },
    { id: 'acp-claude-acp', displayName: 'Claude API', logoUrl: '/api/v1/system/providers/acp-claude-acp/logo?h=def' },
    { id: 'codex', displayName: 'Codex', logoUrl: '/api/v1/system/providers/codex/logo?h=123' },
    { id: 'acp-antigravity', displayName: 'Antigravity', logoUrl: '/api/v1/system/providers/acp-antigravity/logo?h=456' },
    { id: 'acp-grok', displayName: 'Grok Build', logoUrl: '/api/v1/system/providers/acp-grok/logo?h=789' },
    { id: 'mystery', displayName: 'Mystery', logoUrl: '/api/v1/system/providers/mystery/logo?h=000' },
  ]);

  assert.match(css, /\/api\/v1\/system\/providers\/acp-antigravity\/logo/);
  assert.match(css, /:not\(\[data-bbs-raw-provider-icon\] \*\)/);
  assert.match(css, /:is\(\.dark,\[data-theme="dark"\]\)/);
  assert.doesNotMatch(css, /\/api\/v1\/system\/providers\/mystery\/logo/);
});

test('Provider Usage: an icon drawn as inline SVG (no logo URL in the page) is found by the provider name', () => {
  const css = buildProviderIconsCss([
    { id: 'acp-gemini-google', displayName: 'Google (подписка)', logoUrl: null },
    { id: 'acp-opencode', displayName: 'open"code', logoUrl: '/api/v1/system/providers/acp-opencode/logo?h=1' },
    { id: 'acp-grok', displayName: 'Grok Build', logoUrl: null },
    { id: 'grok', displayName: 'Grok', logoUrl: null },
    { id: 'mystery', displayName: 'Mystery', logoUrl: null },
  ]);
  const rule = (selector) => css.split('\n').find((line) => line.includes(selector) && line.includes('{background:url('));
  for (const [name, key] of [['Google (подписка)', 'gemini'], ['open\\"code', 'opencode']]) {
    const url = providerIconDataUrl(key, 'light', false);
    // The tab of the provider, and the account row in «All», whose label is «<provider> <account>».
    assert.ok(rule(`[role="tab"][aria-label="${name}"]`)?.includes(url), name);
    assert.ok(rule(`section[aria-label^="${name} "]`)?.includes(url), name);
    // The original drawing is hidden, or both would show; its masks stay: a second copy of the icon on the page refers to the same id.
    assert.ok(css.split('\n').some((line) => line.includes(`[role="tab"][aria-label="${name}"]`) && line.includes('svg>:not(mask,defs)') && line.includes('display:none')), name);
  }
  // Every rule by name stays inside the Provider Usage panel.
  for (const selector of css.match(/[^,{}\n]*aria-label[^,{}\n]*/g)) assert.match(selector, /\[data-provider-usage-header\]/);
  // «Grok » also starts the label of «Grok Build ...»: the longer name comes later and wins.
  assert.ok(css.indexOf('section[aria-label^="Grok Build "]') > css.indexOf('section[aria-label^="Grok "]'));
  assert.ok(css.includes(`:where(.dark,[data-theme="dark"]) [data-provider-usage-header] [role="tab"][aria-label="Grok Build"]`));
  assert.doesNotMatch(css, /Mystery/);
});

test('all SVG entries are clean and internal IDs are namespaced per instance', () => {
  for (const [key, entry] of Object.entries(PROVIDER_ICON_ENTRIES)) {
    assert.ok(entry.body.length > 20, `${key} body should be non-empty`);
    assert.doesNotMatch(entry.body, /<script|on[a-z]+=/i, `${key} must not contain scripts or handlers`);
    const ids = [...new Set([...entry.body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))];
    assert.deepEqual(entry.ids ?? [], ids, `${key} ids metadata should match body`);
  }

  const ag = PROVIDER_ICON_ENTRIES.antigravity;
  assert.ok(ag.ids.length > 0);
  const first = namespaceSvgIds(ag, ':r1:');
  const second = namespaceSvgIds(ag, ':r2:');
  assert.notEqual(first, second);
  for (const id of ag.ids) {
    assert.doesNotMatch(first, new RegExp(`id="${id}"`));
    assert.match(first, new RegExp(`id="_r1__${id}"`));
    assert.match(second, new RegExp(`id="_r2__${id}"`));
  }

  // Two Antigravity icons rendered side-by-side (e.g. split view) must not share IDs.
  const Dual = () => [
    createElement(ColoredProviderIcon, { key: 'a', provider: { id: 'acp-antigravity', displayName: 'Antigravity' }, className: 'size-4' }),
    createElement(ColoredProviderIcon, { key: 'b', provider: { id: 'acp-antigravity', displayName: 'Antigravity' }, className: 'size-4' }),
  ];
  const html = render(Dual);
  const renderedIds = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(renderedIds.length, new Set(renderedIds).size);
});
