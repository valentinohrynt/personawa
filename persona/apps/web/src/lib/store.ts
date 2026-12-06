import { create } from 'zustand';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: string;
}

interface AppState {
  user: AuthUser | null;
  csrfToken: string;
  theme: 'light' | 'dark';
  lang: 'en' | 'id';
  setUser: (user: AuthUser | null, csrfToken: string) => void;
  toggleTheme: () => void;
  setLang: (lang: 'en' | 'id') => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  csrfToken: '',
  theme: (localStorage.getItem('persona_theme') as 'light' | 'dark') || 'light',
  lang: (localStorage.getItem('persona_lang') as 'en' | 'id') || 'en',
  setUser: (user, csrfToken) => set({ user, csrfToken }),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('persona_theme', next);
      document.documentElement.classList.toggle('dark', next === 'dark');
      return { theme: next };
    }),
  setLang: (lang) => {
    localStorage.setItem('persona_lang', lang);
    set({ lang });
  },
}));
