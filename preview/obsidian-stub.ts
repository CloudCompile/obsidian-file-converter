export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

export class TFile {
  name: string;
  path: string;
  parent: { path: string } | null;
  stat: { size: number };
  bytes: Uint8Array;

  constructor(path: string, bytes?: Uint8Array) {
    this.path = normalizePath(path);
    const index = this.path.lastIndexOf('/');
    this.name = index >= 0 ? this.path.slice(index + 1) : this.path;
    this.parent = index >= 0 ? { path: this.path.slice(0, index) } : { path: '/' };
    this.bytes = bytes ?? new Uint8Array();
    this.stat = { size: this.bytes.length };
  }
}

export class Notice {
  constructor(message: string) {
    const notices = ((window as unknown as { __notices?: string[] }).__notices ??= []);
    notices.push(message);
    console.log(`[notice] ${message}`);
  }
}

export class ItemView {
  app: unknown;
  leaf: unknown;
  contentEl: HTMLElement;

  constructor(leaf: { app?: unknown }) {
    this.leaf = leaf;
    this.app = leaf.app;
    this.contentEl = document.createElement('div');
    this.contentEl.id = 'view';
  }
}

interface DomOptions {
  cls?: string | string[];
  text?: string;
  attr?: Record<string, string | null>;
  type?: string;
  placeholder?: string;
  value?: string;
  title?: string;
}

const proto = HTMLElement.prototype as unknown as Record<string, unknown>;

if (!proto.empty) {
  proto.empty = function (this: HTMLElement) {
    this.replaceChildren();
    return this;
  };
  proto.addClass = function (this: HTMLElement, ...classes: string[]) {
    this.classList.add(...classes.flatMap((entry) => entry.split(' ').filter(Boolean)));
    return this;
  };
  proto.removeClass = function (this: HTMLElement, ...classes: string[]) {
    this.classList.remove(...classes.flatMap((entry) => entry.split(' ').filter(Boolean)));
    return this;
  };
  proto.createEl = function (this: HTMLElement, tag: string, options: DomOptions = {}) {
    const el = document.createElement(tag);
    if (options.cls) this.appendChild(el).classList.add(...(Array.isArray(options.cls) ? options.cls : options.cls.split(' ')));
    else this.appendChild(el);
    if (options.text !== undefined) el.textContent = options.text;
    if (options.title) el.setAttribute('title', options.title);
    if (options.type) el.setAttribute('type', options.type);
    if (options.placeholder) el.setAttribute('placeholder', options.placeholder);
    if (options.value !== undefined && 'value' in el) (el as HTMLInputElement).value = options.value;
    for (const [key, value] of Object.entries(options.attr ?? {})) {
      if (value !== null) el.setAttribute(key, value);
    }
    return el;
  };
  proto.createDiv = function (this: HTMLElement, options: DomOptions = {}) {
    return (proto.createEl as (tag: string, o?: DomOptions) => HTMLElement).call(this, 'div', options);
  };
  proto.createSpan = function (this: HTMLElement, options: DomOptions = {}) {
    return (proto.createEl as (tag: string, o?: DomOptions) => HTMLElement).call(this, 'span', options);
  };
}

export class Plugin {}
export class PluginSettingTab {}
export class Setting {}
