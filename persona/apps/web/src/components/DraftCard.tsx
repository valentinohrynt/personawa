import { apiFetch } from '../lib/api';

export interface DraftRow {
  id: string;
  status: string;
  confidence: number;
  generatedMessages: Array<{ type: string; content: string }>;
}

export function DraftCard({
  conversationId,
  draft,
  onDone,
}: {
  conversationId: string;
  draft: DraftRow;
  onDone: () => void;
}) {
  return (
    <div className="border border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20 rounded-xl p-3 text-xs space-y-2">
      <div className="font-medium">AI Draft ({draft.confidence.toFixed(2)})</div>
      <div>{draft.generatedMessages.map((g) => g.content).join('\n')}</div>
      <div className="flex gap-2">
        <button
          onClick={() =>
            apiFetch(`/api/conversations/${conversationId}/drafts/${draft.id}/approve`, {
              method: 'POST',
              body: JSON.stringify({ sendNow: true }),
            }).then(onDone)
          }
          className="px-2.5 py-1 rounded bg-emerald-600 text-white"
        >
          Approve & Send
        </button>
        <button
          onClick={() =>
            apiFetch(`/api/conversations/${conversationId}/drafts/${draft.id}/reject`, {
              method: 'POST',
              body: JSON.stringify({}),
            }).then(onDone)
          }
          className="px-2.5 py-1 rounded bg-red-600 text-white"
        >
          Reject
        </button>
      </div>
    </div>
  );
}
