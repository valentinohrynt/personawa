import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface OverviewData {
  gowa: { connected: boolean };
  aiProvider: { slug: string; model: string } | null;
  operationMode: string;
  emergencyStop: boolean;
  counts: {
    conversations: number;
    messages: number;
    ownerMessages: number;
    trainingExamples: number;
    memories: number;
    pendingJobs: number;
    failedJobs: number;
  };
  performance: {
    avgLatencyMs: number;
    totalTokens: number;
    promptTokens: number;
    completionTokens: number;
    reasoningTokens: number;
    estimatedCostUsd: number;
    pricing:
      | { source: string; inputPerMillionUsd: number; outputPerMillionUsd: number }
      | null;
  };
  system: { ramUsedMb: number; ramTotalMb: number; uptimeSec: number };
  recentActivity: Array<{ id: string; action: string; resourceType: string; createdAt: string }>;
}

export function OverviewPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['overview'],
    queryFn: () => apiFetch<OverviewData>('/api/overview'),
    refetchInterval: 10_000,
  });

  if (isLoading || !data) {
    return <div className="animate-pulse space-y-4"><div className="h-24 bg-zinc-200 dark:bg-zinc-800 rounded-xl" /></div>;
  }

  const cards = [
    { label: 'GOWA Status', value: data.gowa.connected ? 'Connected' : 'Disconnected' },
    { label: 'AI Provider', value: data.aiProvider ? `${data.aiProvider.slug} (${data.aiProvider.model})` : 'None' },
    { label: 'Operation Mode', value: data.emergencyStop ? 'EMERGENCY STOP' : data.operationMode },
    { label: 'Conversations', value: data.counts.conversations },
    { label: 'Total Messages', value: data.counts.messages },
    { label: 'Owner Verified Msgs', value: data.counts.ownerMessages },
    { label: 'Training Examples', value: data.counts.trainingExamples },
    { label: 'Active Memories', value: data.counts.memories },
    { label: 'Pending / Failed Jobs', value: `${data.counts.pendingJobs} / ${data.counts.failedJobs}` },
    { label: 'Avg Latency', value: `${data.performance.avgLatencyMs} ms` },
    {
      label: 'Tokens (in / out / think)',
      value: `${data.performance.promptTokens} / ${data.performance.completionTokens} / ${data.performance.reasoningTokens}`,
    },
    {
      label: 'Est. Cost',
      value: `$${data.performance.estimatedCostUsd.toFixed(6)}${
        data.performance.pricing && data.performance.pricing.source === 'fallback'
          ? ' (unverified model)'
          : ''
      }`,
    },
    {
      label: 'Price per 1M (in / out)',
      value: data.performance.pricing
        ? `$${data.performance.pricing.inputPerMillionUsd} / $${data.performance.pricing.outputPerMillionUsd}`
        : 'n/a',
    },
    { label: 'Host RAM', value: `${data.system.ramUsedMb} / ${data.system.ramTotalMb} MB` },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-zinc-500">System health, learning progress, and AI usage</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
            <div className="text-xs text-zinc-500">{c.label}</div>
            <div className="mt-1 text-base font-semibold truncate">{c.value}</div>
          </div>
        ))}
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
        <h2 className="text-sm font-semibold mb-3">Recent Activity</h2>
        {data.recentActivity.length === 0 ? (
          <p className="text-xs text-zinc-500">No recent audit events.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
            {data.recentActivity.map((a) => (
              <li key={a.id} className="py-2 flex justify-between">
                <span className="font-medium">{a.action} ({a.resourceType})</span>
                <span className="text-zinc-500">{new Date(a.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
