// Renders the plugin's components to static markup in plain Node: no DOM, so no clicks or focus; effects run only through `mount`.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = new URL('../../', import.meta.url);
const sdkStub = new URL('./plugin-sdk-app.mjs', import.meta.url).href;
const isFile = (url) => existsSync(url) && statSync(url).isFile();

/** The bundler's rules Node lacks: the `@/` alias, imports without an extension, `.js` that means a TypeScript file. */
function sourceFile(specifier, parentURL) {
  const base = specifier.startsWith('@/') ? new URL(specifier.slice(2), root) : new URL(specifier, parentURL);
  const stem = base.href.replace(/\.js$/, '');
  return [base.href, `${stem}.ts`, `${stem}.tsx`].find((href) => isFile(new URL(href)));
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@get-bb/plugin-sdk/app') return { url: sdkStub, shortCircuit: true };
    const own = specifier.startsWith('@/') || (specifier.startsWith('.') && context.parentURL?.startsWith(root.href) && !context.parentURL.includes('/node_modules/'));
    const url = own ? sourceFile(specifier, context.parentURL) : undefined;
    return url === undefined ? nextResolve(specifier, context) : { url, shortCircuit: true };
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx')) return nextLoad(url, context);
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
      fileName,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

// The plugin renders only in a browser, so its stores have no server snapshot and React's server renderer refuses them.
// Give it the browser snapshot. Must run before anything imports `react` as an ES module: that copies the exports.
const React = createRequire(import.meta.url)('react');
export const { createElement } = React;
const { useEffect, useSyncExternalStore } = React;
React.useSyncExternalStore = (subscribe, get, getServer = get) => useSyncExternalStore(subscribe, get, getServer);
let effects = [];
React.useEffect = (effect, deps) => {
  effects.push(effect);
  useEffect(effect, deps);
};

const { renderToStaticMarkup } = await import('react-dom/server');
export const { answered, failed, loading, resetSdk, sdk } = await import('./plugin-sdk-app.mjs');

/** Path from the project root. A test loads every module that uses React this way: a static import would run before the lines above. */
export const load = (path) => import(new URL(path, root).href);

export const render = (component, props, ...children) => renderToStaticMarkup(createElement(component, props, ...children));

/** Renders once, then runs the effects once, as a first mount does; state set later renders nothing. Returns the unmount. */
export function mount(component, props) {
  effects = [];
  render(component, props);
  const cleanups = effects.map((effect) => effect());
  return () => cleanups.forEach((cleanup) => cleanup?.());
}

const ENTITIES = { '&quot;': '"', '&#x27;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const decode = (text) => text.replace(/&(?:quot|#x27|lt|gt|amp);/g, (entity) => ENTITIES[entity]);
/** Visible and screen-reader text, without tags. */
export const textOf = (html) => decode(html.replace(/<[^>]*>/g, ''));

/** Every button in order: its accessible name and `aria-expanded` (undefined when absent). */
export function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)].map(([, attributes, content]) => {
    const attribute = (name) => new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)?.[1];
    return { name: decode(attribute('aria-label') ?? textOf(content)), expanded: attribute('aria-expanded') };
  });
}
export const buttonNames = (html) => buttons(html).map((button) => button.name);
export const rowIds = (html) => [...html.matchAll(/data-thread-id="([^"]*)"/g)].map((match) => match[1]);
