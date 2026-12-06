import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

interface ExampleRow {
  id: string;
  incomingText: string;
  ownerResponseText: string;
  qualityScore: number;
  privacyStatus: string;
  split: string;
}

export function DatasetsPage() {
  const { data } = useQuery({
    queryKey: ['datasets'],
    queryFn: () => apiFetch<{ examples: ExampleRow[] }>('/api/datasets'),
  });

  const formats = ['jsonl', 'json', 'csv', 'openai_sft', 'gemini_sft'];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Training Dataset</h1>
          <p className="text-sm text-zinc-500">Verified human-authored conversational pairs and exports</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {formats.map((f) => (
            <a key={f} href={`/api/datasets/export?format=${f}`} download={`persona-${f}.${f === 'csv' ? 'csv' : 'jsonl'}`} className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800">
              Export {f}
            </a>
          ))}
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200 dark:border-zinc-800">
            <tr>
              <th className="p-3">Incoming</th>
              <th className="p-3">Owner Response</th>
              <th className="p-3">Quality</th>
              <th className="p-3">Split</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {(data?.examples ?? []).map((ex) => (
              <tr key={ex.id}>
                <td className="p-3 max-w-xs truncate">{ex.incomingText}</td>
                <td className="p-3 max-w-xs truncate">{ex.ownerResponseText}</td>
                <td className="p-3">{ex.qualityScore.toFixed(2)}</td>
                <td className="p-3">{ex.split}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
