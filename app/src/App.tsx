import { useCallback, useEffect, useRef, useState } from 'react';
import SetupScreen from './screens/SetupScreen';
import TripsScreen from './screens/TripsScreen';
import MapScreen from './screens/MapScreen';
import WorldScreen from './screens/WorldScreen';
import NatureScreen from './screens/NatureScreen';
import NewsScreen from './screens/NewsScreen';
import SettingsScreen from './screens/SettingsScreen';
import { freshProfile, loadState, saveState, type AppState, type TabId } from './state';
import { resolveLang, L, type Lang } from './i18n';
import { IconGlobe, IconLeaf, IconMap, IconNews, IconRoute, IconSettings } from './components/Icons';
import type { Profile, RouteInfo } from './core/types';
import { isNative, nativeReset, nativeStatus, type NativeStatus } from './native';
import { mergeNativeEvents, pollNativeEvents, syncNative } from './nativeSync';
import { demoState, DEMO_ROUTE } from './demo';
import { fetchRoute } from './services/route';
import { todayIso } from './core/periods';
import { foreignDeviceLanguage, startAutoTranslate } from './autoTranslate';

const TABS: Array<{ id: TabId; icon: typeof IconRoute }> = [
  { id: 'trips', icon: IconRoute },
  { id: 'map', icon: IconMap },
  { id: 'world', icon: IconGlobe },
  { id: 'nature', icon: IconLeaf },
  { id: 'news', icon: IconNews },
];

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [tab, setTab] = useState<TabId>('trips');
  const [native, setNative] = useState<NativeStatus | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const nativeMode = isNative();
  const explicitLang = state.profile.language === 'fr' || state.profile.language === 'en';
  const deviceForeign = nativeMode ? foreignDeviceLanguage() : null;
  const autoTarget = !explicitLang ? deviceForeign : null;
  const lang: Lang = explicitLang
    ? (state.profile.language as Lang)
    : (autoTarget ? 'en' : resolveLang('auto', typeof navigator !== 'undefined' ? navigator.language : 'fr'));

  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', state.theme);
  }, [state.theme]);

  useEffect(() => {
    document.documentElement.lang = autoTarget ?? lang;
  }, [lang, autoTarget]);

  useEffect(() => {
    if (!nativeMode || !autoTarget) return;
    const translator = startAutoTranslate(lang, autoTarget);
    return () => translator.stop();
  }, [nativeMode, autoTarget, lang]);

  const refreshNative = useCallback(async () => {
    if (!nativeMode) return null;
    const s = await nativeStatus();
    setNative(s);
    return s;
  }, [nativeMode]);

  const pollOnce = useCallback(async () => {
    if (!nativeMode) return;
    try {
      const { setupDone, demo } = stateRef.current.profile;
      const events = setupDone && !demo ? await pollNativeEvents() : [];
      if (events.length) {
        setState((prev) => mergeNativeEvents(prev, events));
      }
      const s = await nativeStatus();
      if (s) setNative((prev) => (JSON.stringify(prev) === JSON.stringify(s) ? prev : s));
    } catch {
      // le natif n'est pas disponible (web) ou WebView en pause
    }
  }, [nativeMode]);

  useEffect(() => {
    if (!nativeMode) return;
    void pollOnce();
    void refreshNative();
    const timer = window.setInterval(() => { void pollOnce(); }, 3000);
    const onVis = () => { if (document.visibilityState === 'visible') { void pollOnce(); void refreshNative(); } };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', onVis);
    };
  }, [nativeMode, pollOnce, refreshNative]);

  // Configure le service natif dès que le profil ou l'autorisation change.
  const profileKey = JSON.stringify({
    p: state.profile,
    lang,
    loc: native?.location,
    notif: native?.notifications,
  });
  useEffect(() => {
    // La démo reste à l'écran : elle ne surveille pas la vraie position.
    if (!nativeMode || !state.profile.setupDone || state.profile.demo) return;
    void syncNative(stateRef.current, lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileKey, nativeMode]);

  // Sans vrai profil (données effacées, démo), Android ne suit rien et oublie les lieux.
  const watching = state.profile.setupDone && !state.profile.demo;
  useEffect(() => {
    if (nativeMode && !watching) void nativeReset().catch(() => {});
  }, [nativeMode, watching]);

  const handleSetupFinish = (profile: Profile, route: RouteInfo, permissions: NativeStatus | null) => {
    if (nativeMode && permissions) setNative(permissions);
    setState((prev) => ({
      ...prev,
      profile: { ...profile, workRoute: route, setupDone: true },
      provisional: null,
      nativeSeen: [],
      alerts: [],
      recaps: [],
    }));
    setTab('trips');
  };

  const startDemo = async (language: Profile['language']) => {
    const { home, destinations } = freshProfile();
    const route = await fetchRoute(home, destinations[0]);
    setState((prev) => demoState(
      { ...prev, profile: { ...prev.profile, language } }, todayIso(), route.source === 'osrm' ? route : DEMO_ROUTE,
    ));
    setTab('trips');
  };

  const leaveDemo = () => {
    setState((prev) => ({
      ...prev, profile: { ...freshProfile(), language: prev.profile.language }, trips: [], alerts: [], recaps: [], provisional: null,
    }));
  };

  // Lien direct pour le jury : https://…/?demo
  useEffect(() => {
    if (!state.profile.setupDone && new URLSearchParams(window.location.search).has('demo')) {
      window.history.replaceState(null, '', window.location.pathname);
      void startDemo(state.profile.language);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Détection autorisée : un jour sans trajet devient un vrai jour sans voiture.
  const tracking = nativeMode && native?.location === 'granted';
  useEffect(() => {
    if (!nativeMode || !native) return;
    setState((prev) => (prev.profile.demo || Boolean(prev.profile.tracking) === tracking
      ? prev
      : { ...prev, profile: { ...prev.profile, tracking } }));
  }, [nativeMode, native, tracking]);

  if (!state.profile.setupDone) {
    return <SetupScreen initial={state.profile} onFinish={handleSetupFinish} onDemo={(l) => { void startDemo(l); }} />;
  }

  const tabLabel = (id: TabId) => {
    if (id === 'trips') return L(lang, 'Mes trajets', 'My trips');
    if (id === 'map') return L(lang, 'Carte', 'Map');
    if (id === 'world') return L(lang, 'Le monde', 'World');
    if (id === 'nature') return L(lang, 'Le vivant', 'Nature');
    if (id === 'news') return L(lang, 'Actus', 'News');
    return L(lang, 'Réglages', 'Settings');
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src="favicon.svg" alt="EcoPulse" />
          <h1>{tabLabel(tab)}</h1>
        </div>
        {tab === 'settings' ? (
          <button className="btn small" onClick={() => setTab('trips')}>{L(lang, 'Fermer', 'Close')}</button>
        ) : (
          <button className="icon-btn" onClick={() => setTab('settings')} aria-label={L(lang, 'Ouvrir les réglages', 'Open settings')}>
            <IconSettings width={22} height={22} />
          </button>
        )}
      </header>
      {autoTarget && (
        <div className="auto-note" data-no-translate>
          {autoTarget === 'es' ? 'Traducción automática (ML Kit)' : lang === 'fr' ? 'Traduction automatique (ML Kit)' : 'Auto-translated (ML Kit)'} · {autoTarget.toUpperCase()}
        </div>
      )}
      <main className="content">
        {state.profile.demo && (
          <div className="row between demo-note" role="status">
            <span>{L(lang, 'Démo, trajets inventés', 'Demo, made-up trips')}</span>
            <button className="btn small ghost" onClick={leaveDemo}>{L(lang, 'Mettre les miens', 'Use mine')}</button>
          </div>
        )}
        {tab === 'trips' && <TripsScreen state={state} setState={setState} lang={lang} />}
        {tab === 'map' && <MapScreen state={state} setState={setState} lang={lang} />}
        {tab === 'world' && <WorldScreen state={state} setState={setState} lang={lang} />}
        {tab === 'nature' && <NatureScreen state={state} lang={lang} />}
        {tab === 'news' && <NewsScreen state={state} setState={setState} lang={lang} />}
        {tab === 'settings' && (
          <SettingsScreen
            state={state}
            setState={setState}
            lang={lang}
            nativeStatus={native}
            refreshNative={refreshNative}
            onEditSetup={() => setState((prev) => ({ ...prev, profile: { ...prev.profile, setupDone: false } }))}
          />
        )}
      </main>
      <nav className="tabbar" aria-label={L(lang, 'Navigation principale', 'Main navigation')}>
        {TABS.map(({ id, icon: Icon }) => (
          <button key={id} className="tab" aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
            <Icon />
            <span>{tabLabel(id)}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
