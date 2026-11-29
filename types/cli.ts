import { CLAUDE_MODEL_DEFINITIONS } from '@/lib/constants/claudeModels';
import { CODEX_MODEL_DEFINITIONS } from '@/lib/constants/codexModels';
import { CURSOR_MODEL_DEFINITIONS } from '@/lib/constants/cursorModels';
import { QWEN_MODEL_DEFINITIONS } from '@/lib/constants/qwenModels';
import { GLM_MODEL_DEFINITIONS } from '@/lib/constants/glmModels';
import { MINIMAX_MODEL_DEFINITIONS } from '@/lib/constants/minimaxModels';

/**
 * Frontend CLI Type Definitions (claude-only variant)
 */

export type CLIType = 'claude' | 'cursor' | 'codex' | 'gemini' | 'qwen' | 'glm' | 'minimax';

export interface CLIModel {
  id: string;
  name: string;
  description?: string;
  supportsImages?: boolean;
}

export interface CLIOption {
  id: CLIType;
  name: string;
  description: string;
  icon?: string;
  available: boolean;
  configured: boolean;
  enabled?: boolean;
  models?: CLIModel[];
  color?: string;
  brandColor?: string;
  features?: string[];
}

export type CLIStatusEntry = {
  installed: boolean;
  checking: boolean;
  version?: string;
  error?: string;
  available?: boolean;
  configured?: boolean;
  models?: string[];
};

export type CLIStatus = Record<string, CLIStatusEntry>;

export interface CLIPreference {
  preferredCli: CLIType;
  fallbackEnabled: boolean;
  selectedModel?: string;
}

export const CLI_OPTIONS: CLIOption[] = [
  {
    id: 'claude',
    name: 'Claude (Anthropic)',
    description: 'Anthropic Claude via the cloud API',
    icon: '/claude.png',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-zinc-100 to-zinc-400',
    brandColor: '#FFFFFF',
    features: ['Advanced reasoning', 'Code generation', 'Long context window'],
    models: CLAUDE_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
  {
    id: 'codex',
    name: 'Codex (OpenAI)',
    description: 'OpenAI GPT models via the cloud API',
    icon: '/oai.png',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-zinc-200 to-zinc-500',
    brandColor: '#E4E4E7',
    features: ['Tool calling', 'OpenAI model router', 'Server-side execution'],
    models: CODEX_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
  {
    id: 'cursor',
    name: 'Cursor (OpenRouter)',
    description: 'Multi-model routing through OpenRouter',
    icon: '/cursor.png',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-zinc-300 to-zinc-600',
    brandColor: '#D4D4D8',
    features: ['Tool calling', 'Multi-model routing', 'Server-side execution'],
    models: CURSOR_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
  {
    id: 'qwen',
    name: 'Qwen (DashScope)',
    description: 'Qwen models through the DashScope compatible API',
    icon: '/qwen.png',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-zinc-400 to-zinc-700',
    brandColor: '#A1A1AA',
    features: ['Tool calling', 'Cloud sandbox execution', 'Open-source models'],
    models: QWEN_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
  {
    id: 'glm',
    name: 'GLM (Z.AI)',
    description: 'Zhipu GLM through the Z.AI compatible API',
    icon: '/glm.svg',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-zinc-500 to-zinc-800',
    brandColor: '#71717A',
    features: ['OpenAI-compatible API', 'GLM reasoning'],
    models: GLM_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
  {
    id: 'minimax',
    name: 'MiniMax CLI',
    description: 'MiniMax agent running through Claude Code runtime',
    icon: '/minimax.svg',
    available: true,
    configured: true,
    enabled: true,
    color: 'from-purple-500 to-fuchsia-600',
    brandColor: '#FF2E5F',
    features: ['Claude-compatible agent runtime', 'MiniMax M3 reasoning', 'Multimodal input'],
    models: MINIMAX_MODEL_DEFINITIONS.map(({ id, name, description, supportsImages }) => ({
      id,
      name,
      description,
      supportsImages,
    })),
  },
];
