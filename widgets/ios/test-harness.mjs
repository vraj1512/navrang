// Runs the Scriptable widget script in Node by stubbing Scriptable's API.
// Verifies the widget's real data path against the live public feed.
import fs from 'node:fs';

const SCRIPT = '/Users/vrajanandpara/Downloads/navrang/widgets/ios/navrang-gold.js';

// ---- Scriptable stubs -------------------------------------------------
globalThis.Color = class Color {
  constructor(hex) { this.hex = hex; }
  static white() { return new Color('#ffffff'); }
};
globalThis.Font = {
  systemFont: (size) => ({ kind: 'system', size }),
  boldSystemFont: (size) => ({ kind: 'bold', size }),
};
globalThis.config = { runsInWidget: false, widgetFamily: process.env.FAMILY || 'medium' };
globalThis.Script = {
  setWidget: (w) => { globalThis.__widget = w; },
  complete: () => {},
};

function makeText(text) {
  return { kind: 'text', text, props: {} };
}
class NodeLike {
  constructor(kind) { this.kind = kind; this.children = []; this.props = {}; }
  addText(text) { const t = makeText(text); this.children.push(t); return t; }
  addStack() { const s = new NodeLike('stack'); this.children.push(s); return s; }
  addSpacer() { this.children.push({ kind: 'spacer' }); }
  setPadding() {}
  layoutHorizontally() {}
  layoutVertically() {}
  centerAlignContent() {}
}
globalThis.ListWidget = class ListWidget extends NodeLike {
  constructor() { super('widget'); }
  async presentMedium() { globalThis.__widget = this; }
};

// Wrap property assignment so we can see what the script set.
function proxyProps(node) {
  return new Proxy(node, {
    set(target, key, value) {
      if (key === 'children' || key === 'kind') { target[key] = value; return true; }
      target.props[key] = value;
      return true;
    },
  });
}
const OrigStack = NodeLike;
globalThis.ListWidget = class ListWidget extends NodeLike {
  constructor() { super('widget'); }
  addText(t) { const n = makeText(t); this.children.push(n); return proxyProps(n); }
  addStack() { const s = new OrigStack('stack'); this.children.push(s); return proxyProps(s); }
  async presentMedium() { globalThis.__widget = this; }
};

globalThis.Request = class Request {
  constructor(url) { this.url = process.env.FORCE_FAIL ? 'https://invalid.invalid/x' : url; }
  async loadJSON() {
    const res = await fetch(this.url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  }
};

// ---- run the widget ---------------------------------------------------
globalThis.__widget = null;
await import(SCRIPT + '?v=' + Date.now());
const widget = globalThis.__widget;

// ---- print what the widget would show --------------------------------
function render(node, depth = 0) {
  const pad = '  '.repeat(depth);
  if (!node) return;
  if (Array.isArray(node)) { node.forEach((c) => render(c, depth)); return; }
  if (node.kind === 'text') {
    const p = node.props || {};
    const color = p.textColor && p.textColor.hex ? p.textColor.hex : '';
    console.log(`${pad}${JSON.stringify(node.text)}  ${color}`);
    return;
  }
  if (node.kind === 'spacer') { console.log(`${pad}-- spacer --`); return; }
  (node.children || []).forEach((c) => render(c, depth));
}

if (!widget) {
  console.log('FAIL: widget was not produced');
  process.exit(1);
}
console.log('widget.url =', widget.props.url);
console.log('---- rendered rows ----');
render(widget);
