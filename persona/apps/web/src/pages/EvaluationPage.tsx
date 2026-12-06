import { useState } from 'react';
import { apiFetch } from '../lib/api';

export function EvaluationPage() {
  const [expected, setExpected] = useState('blm tau sih, ntar gw kabarin ya');
  const [generated, setGenerated] = useState('blm tau nih, nanti aku kabarin ya');
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);

  async function runEval() {
    const res = await apiFetch<{ metrics: Record<string, number> }>('/api/evaluation/run', {
      method: 'POST',
      body: JSON.stringify({ samples: [{ expected, generated }] }),
    });
    setMetrics(res.metrics);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Personalization Evaluation</h1>
        <p className="text-sm text-zinc-500">Style similarity, vocabulary overlap, casing match, and privacy checks</p>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className="text-xs font-medium">Expected Owner Response</label>
            <textarea value={expected} onChange={(e) => setExpected(e.target.value)} rows={3} className="w-full p-2.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Generated AI Response</label>
            <textarea value={generated} onChange={(e) => setGenerated(e.target.value)} rows={3} className="w-full p-2.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent" />
          </div>
        </div>
        <button onClick={runEval} className="px-4 py-2 text-xs rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">Evaluate Sample</button>
        {metrics && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
            {Object.entries(metrics).map(([k, v]) => (
              <div key={k} className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] text-zinc-500">{k}</div>
                <div className="text-sm font-semibold">{v}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
