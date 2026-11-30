'use client';

import LlmSettings from './LlmSettings';

interface AIAssistantSettingsProps {
  projectId: string;
}

export function AIAssistantSettings({ projectId: _projectId }: AIAssistantSettingsProps) {
  return (
    <div className="space-y-5 p-6">
      <div>
        <h3 className="text-lg font-medium text-zinc-100">AI Assistant</h3>
        <p className="text-sm text-zinc-400">
          One model, several free providers behind it. Pick the built-in free tier or bring your own OpenRouter key.
        </p>
      </div>
      <LlmSettings />
    </div>
  );
}

export default AIAssistantSettings;
