// Client CDP minimal pour la WebView Android (socket devtools_remote via adb forward).
export async function connect(port = 9222) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((p) => p.type === 'page') ?? list[0];
  if (!page) throw new Error('no page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
    }
    return res.result?.value;
  };
  return { send, evaluate, close: () => ws.close(), page };
}

export const clickButtonExpr = (text) => `(() => {
  const norm = (s) => s.replace(/\\s+/g, ' ').trim();
  const t = ${JSON.stringify(text)};
  const btns = [...document.querySelectorAll('button')];
  const b = btns.find(x => norm(x.innerText) === t || norm(x.getAttribute('aria-label') || '') === t) || btns.find(x => norm(x.innerText).includes(t));
  if (!b) throw new Error('bouton introuvable: ' + t + ' | dispo: ' + btns.map(x => norm(x.innerText)).join(' / ').slice(0, 400));
  b.click();
  return norm(b.innerText);
})()`;

export const setInputExpr = (selector, value, index = 0) => `(() => {
  const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
  const el = els[${index}];
  if (!el) throw new Error('input introuvable ' + ${JSON.stringify(selector)});
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, ${JSON.stringify(String(value))});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
})()`;
