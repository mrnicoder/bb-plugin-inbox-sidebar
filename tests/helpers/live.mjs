// Keeps a component mounted in React's real client renderer over a tiny fake DOM: store updates, effects and handlers run as in bb.
// No layout, focus or event dispatch: `click` and `drop` call the handlers React attached to the element.
import { createRequire } from 'node:module';
import { createElement } from './render.mjs';

const require = createRequire(import.meta.url);
const { act } = require('react');
const { createRoot } = require('react-dom/client');

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class FakeNode {
  constructor(nodeType, nodeName, ownerDocument) {
    Object.assign(this, { nodeType, nodeName, tagName: nodeName, ownerDocument, namespaceURI: 'http://www.w3.org/1999/xhtml', parentNode: null, childNodes: [], attributes: new Map(), style: { setProperty() {} } });
  }
  get options() { return this.childNodes; } // React reads them on a <select>
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  set textContent(text) { this.childNodes = text === '' ? [] : [Object.assign(new FakeNode(3, '#text', this.ownerDocument), { nodeValue: text, parentNode: this })]; }
  insertBefore(child, before) {
    child.parentNode?.removeChild(child);
    this.childNodes.splice(before === null ? this.childNodes.length : this.childNodes.indexOf(before), 0, child);
    child.parentNode = this;
    return child;
  }
  appendChild(child) { return this.insertBefore(child, null); }
  removeChild(child) {
    this.childNodes = this.childNodes.filter((other) => other !== child);
    child.parentNode = null;
    return child;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener() {}
  removeEventListener() {}
  getBoundingClientRect() { return { top: 0, height: 20 }; }
  get html() {
    if (this.nodeType === 3) return escape(this.nodeValue);
    const attributes = [...this.attributes].map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
    return `<${this.nodeName}${attributes}>${this.childNodes.map((child) => child.html).join('')}</${this.nodeName}>`;
  }
  all() { return [this, ...this.childNodes.flatMap((child) => child.all())]; }
}

function fakeDocument() {
  const document = new FakeNode(9, '#document', null);
  return Object.assign(document, {
    defaultView: { HTMLIFrameElement: class {} },
    createElement: (name) => new FakeNode(1, name, document),
    createElementNS: (_ns, name) => new FakeNode(1, name, document),
    createTextNode: (text) => Object.assign(new FakeNode(3, '#text', document), { nodeValue: text }),
  });
}

const handlers = (node) => node[Object.keys(node).find((key) => key.startsWith('__reactProps$'))] ?? {};
const event = (over) => ({ preventDefault() {}, stopPropagation() {}, dataTransfer: {}, ...over });

export function live(component, props) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.window ??= new EventTarget(); // React reads `window.event`
  const container = fakeDocument().createElement('div');
  const root = createRoot(container);
  const show = (next) => act(() => root.render(createElement(component, next)));
  show(props);
  return {
    html: () => container.childNodes.map((child) => child.html).join(''),
    /** New props, or the same ones once the data behind the hooks has changed. */
    show,
    click(name) {
      const button = container.all().find((node) => node.nodeName === 'button' && (node.attributes.get('aria-label') ?? node.html.replace(/<[^>]*>/g, '')) === name);
      act(() => handlers(button).onClick(event()));
    },
    /** Sets the checkbox with this accessible name. */
    check(name, checked) {
      const box = container.all().find((node) => node.nodeName === 'input' && node.attributes.get('aria-label') === name);
      act(() => handlers(box).onChange(event({ target: { checked } })));
    },
    /** Drags one thread's row onto the upper (`before`) or lower (`after`) half of another's. */
    drop(id, target, half) {
      const row = (threadId) => {
        const has = (node) => node.all().some((inner) => inner.attributes?.get('data-thread-id') === threadId);
        return container.all().filter((node) => node.attributes.has('draggable') && has(node)).at(-1);
      };
      const over = event({ currentTarget: row(target), clientY: half === 'before' ? 5 : 15 });
      act(() => handlers(row(id)).onDragStart(event()));
      act(() => handlers(row(target)).onDragOver(over));
      act(() => handlers(row(target)).onDrop(over));
      act(() => handlers(row(id)).onDragEnd(event()));
    },
    /** Starts a drag on the row's link, as a browser does: the event bubbles until stopped. True when some handler lets it begin. */
    startDrag(id) {
      let node = container.all().find((item) => item.attributes?.get('data-thread-id') === id).all().find((item) => item.nodeName === 'a');
      let prevented = false, stopped = false;
      const start = event({ preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
      act(() => { for (; node !== null && !stopped; node = node.parentNode) handlers(node).onDragStart?.(start); });
      return !prevented;
    },
    unmount: () => act(() => root.unmount()),
  };
}

/** Runs what changes a store outside React, then lets every mounted component answer. */
export const change = (work) => act(work);
