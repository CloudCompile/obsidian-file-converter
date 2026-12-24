import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out = process.argv[2] ?? 'preview/shots';
const url = `file://${resolve('preview/index.html')}`;

const version = await (await fetch('http://127.0.0.1:9222/json/version')).json();
const browser = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((ok, fail) => { browser.onopen = ok; browser.onerror = fail; });

let nextId = 1;
const pending = new Map();
browser.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve: done, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else done(message.result);
  }
};
const send = (id, method, params = {}) =>
  new Promise((done, reject) => {
    pending.set(id, { resolve: done, reject });
    browser.send(JSON.stringify({ id, method, params }));
  });

const target = await send(nextId++, 'Target.createTarget', { url, background: true });
const targetId = target.targetId;

let page;
for (let attempt = 0; attempt < 30; attempt += 1) {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const entry = list.find((item) => item.id === targetId);
  if (entry?.webSocketDebuggerUrl) { page = entry; break; }
  await new Promise((r) => setTimeout(r, 200));
}
if (!page) throw new Error('Tab did not appear');

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
let pageId = 1;
const waiters = new Map();
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && waiters.has(message.id)) {
    const { resolve: done, reject } = waiters.get(message.id);
    waiters.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else done(message.result);
  }
};
const call = (method, params = {}) =>
  new Promise((done, reject) => {
    const id = pageId++;
    waiters.set(id, { resolve: done, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'evaluate failed');
  return result.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => {
  const result = await call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}/${name}.png`, Buffer.from(result.data, 'base64'));
};

await call('Page.enable');
await sleep(700);
await shot('1-vault-list');

await evaluate(`[...document.querySelectorAll('.fc-file-row')].find(b => b.textContent.includes('welcome.md')).click()`);
await sleep(200);
await shot('2-conversion-picked');

await evaluate(`document.querySelector('.fc-chip').click()`);
await sleep(150);

await evaluate(`[...document.querySelectorAll('.fc-action')].find(b => b.textContent.includes('vault')).click()`);
await sleep(600);
await shot('3-saved-to-vault');

const savedState = await evaluate(`JSON.stringify({ saved: window.__saved, notices: window.__notices, status: document.querySelector('.fc-status')?.textContent })`);
console.log('VAULT FLOW', savedState);

await evaluate(`document.querySelector('.fc-source-card button').click()`);
await sleep(150);
await evaluate(`[...document.querySelectorAll('.fc-tabs button')].find(b => b.textContent === 'Device').click()`);
await sleep(400);
await shot('4-device-list');

await evaluate(`[...document.querySelectorAll('.fc-file-row')].find(b => b.textContent.includes('Download')).click()`);
await sleep(400);
await evaluate(`[...document.querySelectorAll('.fc-file-row')].find(b => b.textContent.includes('hello.txt')).click()`);
await sleep(200);
await shot('5-device-file');

await evaluate(`[...document.querySelectorAll('.fc-action')].find(b => b.textContent.includes('device')).click()`);
await sleep(600);
await shot('6-sent-to-device');
const deviceState = await evaluate(`JSON.stringify({ exports: window.__exports, status: document.querySelector('.fc-status')?.textContent })`);
console.log('DEVICE FLOW', deviceState);

socket.close();
await fetch(`http://127.0.0.1:9222/json/close/${targetId}`);
browser.close();

process.exit(0);
