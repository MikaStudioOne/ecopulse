import { EcoPulseNative, isNative } from './native';
import type { Lang } from './i18n';
import countriesRaw from './data/countries.json';
import { PRESETS } from './state';

const COUNTRY_NAMES = (countriesRaw as unknown as { countries: Array<{ name: string }> }).countries.map((c) => c.name);
const PROTECTED = Array.from(new Set([
  ...COUNTRY_NAMES,
  ...PRESETS.map((p) => p.name),
  ...PRESETS.map((p) => p.label),
  'EcoPulse', 'OpenFreeMap', 'OpenStreetMap', 'Wikimedia Commons', 'Google Actualités',
  'GBIF', 'OSRM', 'ADEME', 'OWID', 'UICN', 'IUCN', 'ML Kit', 'CO₂', 'SP95-E10',
])).filter((s) => s.length >= 3).sort((a, b) => b.length - a.length);

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'OPTION', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);

interface Tokenized { text: string; tokens: string[]; }

function protect(text: string): Tokenized {
  const tokens: string[] = [];
  let out = text;
  const addToken = (value: string) => {
    const idx = tokens.length;
    tokens.push(value);
    return `\uE000${idx}\uE001`;
  };
  // 1) Nombres d'abord (les jetons suivants ne seront plus passés dans cette regex)
  out = out.replace(/-?\d+(?:[.,]\d+)*/g, (m) => addToken(m));
  // 2) Noms propres connus (pays, lieux de démo, marques), par remplacement littéral
  for (const name of PROTECTED) {
    if (name.length < 3 || !out.includes(name)) continue;
    out = out.split(name).join(addToken(name));
  }
  return { text: out, tokens };
}

function restore(text: string, tokens: string[]): string {
  return text.replace(/\uE000(\d+)\uE001/g, (m, i) => tokens[Number(i)] ?? m);
}

export interface AutoTranslator {
  stop: () => void;
}

/**
 * Traduit l'interface vers la langue du téléphone (hors FR/EN) via ML Kit, sur Android.
 * Les nombres et les noms connus sont remplacés par des jetons avant l'envoi puis restaurés.
 */
export function startAutoTranslate(source: Lang, target: string): AutoTranslator {
  if (!isNative() || !target || target === 'fr' || target === 'en' || target === source) {
    return { stop: () => undefined };
  }
  const cacheKey = `ecopulse_tr_cache_v1_${source}_${target}`;
  let cache: Record<string, string> = {};
  try {
    cache = JSON.parse(localStorage.getItem(cacheKey) || '{}') as Record<string, string>;
  } catch {
    cache = {};
  }
  const lastApplied = new WeakMap<Node, string>();
  const lastAttr = new WeakMap<Element, Record<string, string>>();
  const pendingNodes = new Map<Text, string>();
  const pendingAttrs: Array<{ el: Element; attr: string; value: string }> = [];
  let timer: number | null = null;
  let running = false;
  let stopped = false;
  let observer: MutationObserver | null = null;

  function shouldSkip(el: Element | null): boolean {
    let cur: Element | null = el;
    while (cur) {
      if (SKIP_TAGS.has(cur.tagName)) return true;
      if (cur.hasAttribute('data-no-translate')) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function makeCache() {
    try {
      const keys = Object.keys(cache);
      if (keys.length > 1200) {
        const trimmed: Record<string, string> = {};
        for (const k of keys.slice(-900)) trimmed[k] = cache[k];
        cache = trimmed;
      }
      localStorage.setItem(cacheKey, JSON.stringify(cache));
    } catch {
      // stockage indisponible
    }
  }

  function nodeNeeds(node: Text): boolean {
    const raw = node.nodeValue ?? '';
    if (raw.trim().length < 2) return false;
    if (lastApplied.get(node) === raw) return false;
    if (!/[A-Za-zÀ-ÿ]/.test(raw)) return false;
    if (shouldSkip(node.parentElement)) return false;
    return true;
  }

  function attrNeeds(el: Element, attr: string): boolean {
    const raw = el.getAttribute(attr) ?? '';
    if (raw.trim().length < 2 || !/[A-Za-zÀ-ÿ]/.test(raw)) return false;
    if (shouldSkip(el.parentElement)) return false;
    const applied = lastAttr.get(el) ?? {};
    return applied[attr] !== raw;
  }

  function scan() {
    const root = document.getElementById('root');
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n: Node | null = walker.nextNode();
    while (n) {
      const node = n as Text;
      if (nodeNeeds(node)) pendingNodes.set(node, node.nodeValue ?? '');
      n = walker.nextNode();
    }
    root.querySelectorAll('[placeholder],[aria-label],[title]').forEach((el) => {
      for (const attr of ['placeholder', 'aria-label', 'title']) {
        if (el.hasAttribute(attr) && attrNeeds(el, attr)) {
          pendingAttrs.push({ el, attr, value: el.getAttribute(attr) ?? '' });
        }
      }
    });
    schedule();
  }

  function schedule() {
    if (timer != null) return;
    timer = window.setTimeout(() => {
      timer = null;
      void flush();
    }, 60);
  }

  async function flush() {
    if (running || stopped) return;
    const nodeEntries = [...pendingNodes.entries()];
    pendingNodes.clear();
    const attrEntries = pendingAttrs.splice(0, pendingAttrs.length);
    if (!nodeEntries.length && !attrEntries.length) return;
    const sources = new Map<string, { text: string; tokens: string[] }>();
    for (const [, raw] of nodeEntries) {
      if (!cache[raw] && !sources.has(raw)) sources.set(raw, protect(raw.trim() === raw ? raw : raw));
    }
    for (const a of attrEntries) {
      if (!cache[a.value] && !sources.has(a.value)) sources.set(a.value, protect(a.value));
    }
    // Les chaînes avec espaces de début/fin sont traitées via trim + ré-ajout des espaces
    const unique = [...sources.keys()];
    const toRequest = unique.filter((s) => !cache[s]);
    if (toRequest.length > 0) {
      running = true;
      try {
        for (let i = 0; i < toRequest.length; i += 30) {
          const batch = toRequest.slice(i, i + 30);
          const protectedTexts = batch.map((s) => sources.get(s)!.text);
          let translated: string[] | null = null;
          try {
            const res = await EcoPulseNative.translateTexts({ texts: protectedTexts, source, target });
            if (res?.json) translated = JSON.parse(res.json) as string[];
          } catch {
            translated = null;
          }
          if (!translated) break;
          batch.forEach((original, idx) => {
            const raw = translated![idx] ?? original;
            const restored = restore(raw, sources.get(original)!.tokens);
            if (restored) cache[original] = restored;
          });
        }
        makeCache();
      } finally {
        running = false;
      }
    }
    for (const [node, raw] of nodeEntries) {
      if (stopped) return;
      const tr = cache[raw];
      if (tr && node.nodeValue === raw) {
        lastApplied.set(node, tr);
        node.nodeValue = tr;
      }
    }
    for (const a of attrEntries) {
      if (stopped) continue;
      const tr = cache[a.value];
      if (tr && a.el.getAttribute(a.attr) === a.value) {
        const applied = lastAttr.get(a.el) ?? {};
        applied[a.attr] = tr;
        lastAttr.set(a.el, applied);
        a.el.setAttribute(a.attr, tr);
      }
    }
    if (pendingNodes.size || pendingAttrs.length) schedule();
  }

  function enqueueMutation(m: MutationRecord) {
    if (m.type === 'characterData') {
      const node = m.target as Text;
      if (nodeNeeds(node)) {
        pendingNodes.set(node, node.nodeValue ?? '');
        schedule();
      }
    } else if (m.type === 'attributes' && m.attributeName) {
      const el = m.target as Element;
      const attr = m.attributeName;
      if (['placeholder', 'aria-label', 'title'].includes(attr) && attrNeeds(el, attr)) {
        pendingAttrs.push({ el, attr, value: el.getAttribute(attr) ?? '' });
        schedule();
      }
    } else if (m.type === 'childList') {
      m.addedNodes.forEach((added) => {
        if (added.nodeType === Node.TEXT_NODE) {
          const t = added as Text;
          if (nodeNeeds(t)) pendingNodes.set(t, t.nodeValue ?? '');
        } else if (added.nodeType === Node.ELEMENT_NODE) {
          const walker = document.createTreeWalker(added, NodeFilter.SHOW_TEXT);
          let n = walker.nextNode();
          while (n) {
            const t = n as Text;
            if (nodeNeeds(t)) pendingNodes.set(t, t.nodeValue ?? '');
            n = walker.nextNode();
          }
          const el = added as Element;
          if (el.matches?.('[placeholder],[aria-label],[title]')) {
            for (const attr of ['placeholder', 'aria-label', 'title']) {
              if (el.hasAttribute(attr) && attrNeeds(el, attr)) pendingAttrs.push({ el, attr, value: el.getAttribute(attr) ?? '' });
            }
          }
          el.querySelectorAll?.('[placeholder],[aria-label],[title]').forEach((child) => {
            for (const attr of ['placeholder', 'aria-label', 'title']) {
              if (child.hasAttribute(attr) && attrNeeds(child, attr)) pendingAttrs.push({ el: child, attr, value: child.getAttribute(attr) ?? '' });
            }
          });
        }
      });
      if (m.addedNodes.length) schedule();
    }
  }

  const startObserver = () => {
    const root = document.getElementById('root');
    if (!root) {
      window.setTimeout(startObserver, 100);
      return;
    }
    observer = new MutationObserver((lists) => { for (const m of lists) enqueueMutation(m); });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'aria-label', 'title'],
    });
    scan();
  };
  startObserver();

  return {
    stop: () => {
      stopped = true;
      if (timer != null) window.clearTimeout(timer);
      observer?.disconnect();
    },
  };
}

export function foreignDeviceLanguage(): string | null {
  if (typeof navigator === 'undefined') return null;
  const primary = (navigator.language || 'en').split('-')[0].toLowerCase();
  if (primary === 'fr' || primary === 'en') return null;
  return primary;
}
