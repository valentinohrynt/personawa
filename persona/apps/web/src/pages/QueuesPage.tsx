import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

export function QueuesPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['queues'],
    queryFn: () => apiFetch<{
      queues: Record<string, Record<string, number>>;
      recentJobs: Array<{ id: string; queueName: string; status: string; attempts: number; durationMs: number | null; sanitizedError: string | null }>;
    }>('/api/queues'),
    refetchInterval: 5000,
  });

  async function action(name: string, act: 'pause' | 'resume') {
    await apiFetch(`/api/queues/${name}/${act}`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['queues'] });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Queue Management</h1>
        <p className="text-sm text-zinc-500">BullMQ background workers, retries, and sanitized error inspection</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {Object.entries(data?.queues ?? {}).map(([name, counts]) => (
          <div key={name} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2">
            <div className="text-sm font-semibold">{name}</div>
            <div className="text-xs text-zinc-500">Wait: {counts.waiting ?? 0} | Active: {counts.active ?? 0} | Fail: {counts.failed ?? 0}</div>
            <div className="flex gap-2">
              <button onClick={() => action(name, 'pause')} className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700">Pause</button>
              <button onClick={() => action(name, 'resume')} className="px-2 py-1 text-xs rounded border border-zinc-200 dark:border-zinc-700">Resume</button>
            </div>
          </div>
        ))}
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-2 text-xs">
        <div className="text-sm font-semibold">Recent Job Records</div>
        {(data?.recentJobs ?? []).map((j) => (
          <div key={j.id} className="flex justify-between border-b border-zinc-100 dark:border-zinc-800 pb-1.5">
            <span>{j.queueName} — <strong>{j.status}</strong> (attempts: {j.attempts})</span>
            <span className="text-zinc-500">{j.sanitizedError ?? `${j.durationMs ?? 0}ms`}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
