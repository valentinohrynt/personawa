import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { useAppStore, type AuthUser } from './lib/store';
import { apiFetch } from './lib/api';

const OverviewPage = lazy(() => import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage })));
const WhatsAppPage = lazy(() => import('./pages/WhatsAppPage').then((m) => ({ default: m.WhatsAppPage })));
const StatusPage = lazy(() => import('./pages/StatusPage').then((m) => ({ default: m.StatusPage })));
const WhatsAppToolsPage = lazy(() => import('./pages/WhatsAppToolsPage').then((m) => ({ default: m.WhatsAppToolsPage })));
const ContactsPage = lazy(() => import('./pages/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const ConversationsPage = lazy(() => import('./pages/ConversationsPage').then((m) => ({ default: m.ConversationsPage })));
const PersonalityPage = lazy(() => import('./pages/PersonalityPage').then((m) => ({ default: m.PersonalityPage })));
const RelationshipsPage = lazy(() => import('./pages/RelationshipsPage').then((m) => ({ default: m.RelationshipsPage })));
const MemoriesPage = lazy(() => import('./pages/MemoriesPage').then((m) => ({ default: m.MemoriesPage })));
const DatasetsPage = lazy(() => import('./pages/DatasetsPage').then((m) => ({ default: m.DatasetsPage })));
const PlaygroundPage = lazy(() => import('./pages/PlaygroundPage').then((m) => ({ default: m.PlaygroundPage })));
const EvaluationPage = lazy(() => import('./pages/EvaluationPage').then((m) => ({ default: m.EvaluationPage })));
const ProvidersPage = lazy(() => import('./pages/ProvidersPage').then((m) => ({ default: m.ProvidersPage })));
const QueuesPage = lazy(() => import('./pages/QueuesPage').then((m) => ({ default: m.QueuesPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const queryClient = new QueryClient();

function AppRoutes() {
  const { user, setUser, theme } = useAppStore();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    apiFetch<{ user: AuthUser; csrfToken: string }>('/api/auth/me')
      .then((res) => setUser(res.user, res.csrfToken))
      .catch(() => setUser(null, ''));
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const updates = new EventSource('/api/events');
    const refreshChats = () => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['messages'] });
    };
    updates.addEventListener('connected', refreshChats);
    updates.addEventListener('message', refreshChats);
    return () => updates.close();
  }, [userId]);

  if (!user) return <LoginPage />;

  return (
    <Suspense fallback={<div className="p-6 text-xs text-zinc-500">Loading...</div>}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/whatsapp" element={<WhatsAppPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/wa-tools" element={<WhatsAppToolsPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/conversations" element={<ConversationsPage />} />
          <Route path="/personality" element={<PersonalityPage />} />
          <Route path="/relationships" element={<RelationshipsPage />} />
          <Route path="/memories" element={<MemoriesPage />} />
          <Route path="/datasets" element={<DatasetsPage />} />
          <Route path="/playground" element={<PlaygroundPage />} />
          <Route path="/evaluation" element={<EvaluationPage />} />
          <Route path="/providers" element={<ProvidersPage />} />
          <Route path="/queues" element={<QueuesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
