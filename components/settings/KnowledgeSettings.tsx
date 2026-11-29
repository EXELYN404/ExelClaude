/**
 * Project Knowledge & Custom Instructions Settings Tab
 * Persists per-project guidelines automatically injected into every AI prompt.
 */
"use client";
import React, { useEffect, useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

interface KnowledgeSettingsProps {
  projectId: string;
}

export function KnowledgeSettings({ projectId }: KnowledgeSettingsProps) {
  const [instructions, setInstructions] = useState('');
  const [savedInstructions, setSavedInstructions] = useState('');
  const [knowledgeFile, setKnowledgeFile] = useState<string | null>(null);
  const [knowledgeFileContent, setKnowledgeFileContent] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetch(`${API_BASE}/api/projects/${projectId}/instructions`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const text = typeof data.customInstructions === 'string' ? data.customInstructions : '';
        setInstructions(text);
        setSavedInstructions(text);
        setKnowledgeFile(typeof data.knowledgeFile === 'string' ? data.knowledgeFile : null);
        setKnowledgeFileContent(typeof data.knowledgeFileContent === 'string' ? data.knowledgeFileContent : '');
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  const isDirty = instructions.trim() !== savedInstructions.trim();

  const handleSave = async () => {
    if (isSaving || !isDirty) return;
    setIsSaving(true);
    setStatus(null);
    try {
      const response = await fetch(`${API_BASE}/api/projects/${projectId}/instructions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customInstructions: instructions }),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.error || 'Failed to save instructions');
      }
      const data = await response.json();
      const persisted = typeof data.customInstructions === 'string' ? data.customInstructions : instructions.trim();
      setInstructions(persisted);
      setSavedInstructions(persisted);
      setStatus({ type: 'success', text: 'Project knowledge saved. Applied automatically to future prompts.' });
      setTimeout(() => setStatus(null), 3000);
    } catch (error) {
      setStatus({
        type: 'error',
        text: error instanceof Error ? error.message : 'Failed to save instructions',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h3 className="text-lg font-medium text-zinc-100 mb-1">Project Knowledge</h3>
        <p className="text-sm text-zinc-400">
          Custom instructions, brand rules, architecture constraints, or API docs included automatically with every AI prompt in this project.
        </p>
      </div>

      {isLoading ? (
        <div className="text-sm text-zinc-400 py-4">Loading project knowledge…</div>
      ) : (
        <>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-zinc-300" htmlFor="project-knowledge-textarea">
              Custom Instructions
            </label>
            <textarea
              id="project-knowledge-textarea"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={8}
              placeholder="Example: Always use strict TypeScript, Korean UI copy, Tailwind gray/black palette, and keep components under 200 lines."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
            />
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{instructions.length} / 16,000 characters</span>
              <button
                type="button"
                onClick={handleSave}
                disabled={!isDirty || isSaving}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-black text-white hover:bg-zinc-700 disabled:bg-zinc-700 disabled:text-zinc-400 disabled:cursor-not-allowed transition-colors"
              >
                {isSaving ? 'Saving…' : 'Save Knowledge'}
              </button>
            </div>
          </div>

          {status && (
            <div
              className={`rounded-lg px-4 py-3 text-sm border ${
                status.type === 'success'
                  ? 'bg-green-950/40 border-green-900/60 text-green-300'
                  : 'bg-red-950/40 border-red-900/60 text-red-300'
              }`}
            >
              {status.text}
            </div>
          )}

          {knowledgeFile && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-300">
                  Repository Knowledge File Detected: <code className="font-mono">{knowledgeFile}</code>
                </span>
                <span className="text-[11px] text-zinc-400">Auto-included</span>
              </div>
              <pre className="max-h-40 overflow-y-auto text-xs font-mono text-zinc-400 whitespace-pre-wrap">
                {knowledgeFileContent}
              </pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default KnowledgeSettings;
