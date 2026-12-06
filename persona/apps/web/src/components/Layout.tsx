import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity, Bot, Brain, Camera, Database, FlaskConical, Gauge,
  Layers, LogOut, MessageSquare, Moon, OctagonAlert,
  Settings, Sliders, Sun, Users, Smartphone, Wrench, Menu, X,
} from 'lucide-react';
import { useAppStore } from '../lib/store';
import { useT } from '../lib/i18n';
import { apiFetch } from '../lib/api';
import { useState } from 'react';

export function Layout() {
  const { theme, toggleTheme, lang, setLang, setUser } = useAppStore();
  const t = useT(lang);
  const [stopped, setStopped] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const isChats = location.pathname === '/conversations';
  const hasOpenChat = isChats && new URLSearchParams(location.search).has('chat');

  const nav = [
    { to: '/', label: t.overview, icon: Activity },
    { to: '/whatsapp', label: t.whatsapp, icon: Smartphone },
    { to: '/status', label: t.status, icon: Camera },
    { to: '/wa-tools', label: t.tools, icon: Wrench },
    { to: '/contacts', label: t.contacts, icon: Users },
    { to: '/conversations', label: t.conversations, icon: MessageSquare },
    { to: '/personality', label: t.personality, icon: Bot },
    { to: '/relationships', label: t.relationships, icon: Users },
    { to: '/memories', label: t.memories, icon: Brain },
    { to: '/datasets', label: t.datasets, icon: Database },
    { to: '/playground', label: t.playground, icon: FlaskConical },
    { to: '/evaluation', label: t.evaluation, icon: Gauge },
    { to: '/providers', label: t.providers, icon: Sliders },
    { to: '/queues', label: t.queues, icon: Layers },
    { to: '/settings', label: t.settings, icon: Settings },
  ];

  async function toggleEmergency() {
    const next = !stopped;
    await apiFetch('/api/emergency-stop', { method: 'POST', body: JSON.stringify({ active: next }) });
    setStopped(next);
  }

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null, '');
  }

  return (
    <div className={`flex bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 ${isChats ? 'h-dvh overflow-hidden' : 'min-h-dvh'}`}>
      {menuOpen && <button className="fixed inset-0 z-30 bg-zinc-950/50 lg:hidden" aria-label="Tutup navigasi" onClick={() => setMenuOpen(false)} />}
      <aside id="app-navigation" className={`${menuOpen ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-40 w-64 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-52`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="text-base font-semibold tracking-tight">Persona</div>
          <button type="button" onClick={() => setMenuOpen(false)} className="rounded-lg p-2 text-zinc-500 lg:hidden" aria-label="Tutup menu"><X className="size-5" /></button>
        </div>
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {nav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMenuOpen(false)}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors ${
                    isActive
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 font-medium'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-lg"
          >
            <LogOut className="w-4 h-4" />
            {t.logout}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className={`${hasOpenChat ? 'hidden md:flex' : 'flex'} h-14 shrink-0 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 lg:px-6 items-center justify-between`}>
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" className="grid size-10 place-items-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:hidden" aria-label="Buka menu" aria-expanded={menuOpen} aria-controls="app-navigation" onClick={() => setMenuOpen(true)}><Menu className="size-5" /></button>
            <span className="truncate text-sm font-semibold lg:hidden">Persona</span>
            <span className="hidden text-xs text-zinc-500 lg:block">Asia/Jakarta</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLang(lang === 'en' ? 'id' : 'en')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {lang.toUpperCase()}
            </button>
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-md border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              onClick={toggleEmergency}
              aria-label={stopped ? t.resumeAi : t.emergencyStop}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                stopped
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              <OctagonAlert className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{stopped ? t.resumeAi : t.emergencyStop}</span>
            </button>
          </div>
        </header>
        <main className={`flex-1 min-w-0 min-h-0 ${isChats ? 'overflow-hidden' : 'overflow-auto p-3 sm:p-6'}`}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
