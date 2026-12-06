import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { WhitelistCard } from '../components/WhitelistCard';

export function SettingsPage() {
  const qc = useQueryClient();
  const [prefixDraft, setPrefixDraft] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['system-settings'],
    queryFn: () => apiFetch<{ settings: Record<string, unknown> }>('/api/system'),
  });

  async function updateKey(key: string, value: unknown) {
    await apiFetch('/api/system', {
      method: 'PUT',
      body: JSON.stringify({ [key]: value }),
    });
    qc.invalidateQueries({ queryKey: ['system-settings'] });
  }

  const s = data?.settings ?? {};
  const whitelistEnabled = Boolean(s.reply_whitelist_enabled);
  const whitelistJids = Array.isArray(s.reply_whitelist_jids) ? (s.reply_whitelist_jids as string[]) : [];
  const currentPrefix = prefixDraft ?? String(s.ai_disclosure_prefix ?? '[Persona AI] ');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">System Settings</h1>
        <p className="text-sm text-zinc-500">Global AI operation mode, safety boundaries, and reply whitelist</p>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-semibold">Global Operation Mode</div>
            <div className="text-zinc-500">Observe or Draft is recommended until evaluated</div>
          </div>
          <select
            value={String(s.operation_mode ?? 'observe')}
            onChange={(e) => updateKey('operation_mode', e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
          >
            {['disabled', 'observe', 'draft', 'assisted', 'automatic'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">AI Disclosure Prefix</div>
            <div className="text-zinc-500">Prefix added to automatic replies (clear & save to disable)</div>
          </div>
          <div className="flex gap-2">
            <input
              value={currentPrefix}
              onChange={(e) => setPrefixDraft(e.target.value)}
              className="w-48 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
            <button
              onClick={() => { updateKey('ai_disclosure_prefix', currentPrefix); setPrefixDraft(null); }}
              className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
            >
              Save
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Allow Group Auto-Reply</div>
            <div className="text-zinc-500">Blocked by default for safety</div>
          </div>
          <input type="checkbox" checked={Boolean(s.allow_group_auto_reply)} onChange={(e) => updateKey('allow_group_auto_reply', e.target.checked)} />
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Reply to Media Messages</div>
            <div className="text-zinc-500">
              Balas juga pesan gambar/video/stiker/dokumen. Jika mati, hanya pesan teks atau media
              dengan caption yang dibalas.
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(s.respond_to_media ?? true)}
            onChange={(e) => updateKey('respond_to_media', e.target.checked)}
          />
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Auto Learning Enabled</div>
            <div className="text-zinc-500">Learn from verified owner-authored replies</div>
          </div>
          <input type="checkbox" checked={Boolean(s.auto_learning_enabled ?? true)} onChange={(e) => updateKey('auto_learning_enabled', e.target.checked)} />
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Gemini Thinking Level</div>
            <div className="text-zinc-500">Lower = cheaper &amp; faster replies (thinking tokens are billed as output)</div>
          </div>
          <select
            value={String(s.gemini_thinking_level ?? 'low')}
            onChange={(e) => updateKey('gemini_thinking_level', e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
          >
            {['low', 'medium', 'high'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Gemini Thinking Budget</div>
            <div className="text-zinc-500">Token budget untuk thinking (0 = mati, kosong = ikut level). Menghemat biaya.</div>
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              max={32768}
              value={String(s.gemini_thinking_budget ?? '')}
              onChange={(e) =>
                updateKey('gemini_thinking_budget', e.target.value === '' ? null : Number(e.target.value))
              }
              className="w-24 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">Embedding Provider / Model</div>
            <div className="text-zinc-500">Dipakai untuk retrieval vektor memori &amp; contoh gaya</div>
          </div>
          <div className="flex gap-2">
            <select
              value={String(s.embedding_provider ?? 'gemini')}
              onChange={(e) => updateKey('embedding_provider', e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
            >
              <option value="gemini">gemini</option>
              <option value="openai_compatible">openai_compatible</option>
            </select>
            <input
              value={String(s.embedding_model ?? '')}
              onChange={(e) => updateKey('embedding_model', e.target.value)}
              className="w-44 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <div>
            <div className="font-semibold">OpenRouter Reasoning Effort</div>
            <div className="text-zinc-500">Only sent when not &quot;default&quot;</div>
          </div>
          <select
            value={String(s.openrouter_reasoning_effort ?? '')}
            onChange={(e) => updateKey('openrouter_reasoning_effort', e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent"
          >
            <option value="">default</option>
            {['low', 'medium', 'high'].map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
      </div>

      <WhitelistCard enabled={whitelistEnabled} jids={whitelistJids} onUpdate={updateKey} />
    </div>
  );
}
