'use client';

import { useTranslation } from '@/contexts/I18nContext';

export interface ActiveSkillEntry {
  name: string;
  description?: string | null;
  source?: string | null;
}

function readSkills(metadata: Record<string, unknown> | null): ActiveSkillEntry[] {
  const raw = metadata?.skills;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name : '',
      description: typeof item.description === 'string' ? item.description : null,
      source: typeof item.source === 'string' ? item.source : null,
    }))
    .filter((item) => item.name.length > 0);
}

export function ActiveSkills({ metadata }: { metadata: Record<string, unknown> | null }) {
  const { t } = useTranslation();
  const skills = readSkills(metadata);
  if (skills.length === 0) return null;

  return (
    <div className="my-2 flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-[10px] uppercase tracking-[0.16em] text-zinc-600">
        {skills.length === 1 ? t('chat.skills.active') : t('chat.skills.activePlural')}
      </span>
      {skills.map((skill) => (
        <span
          key={skill.name}
          title={skill.description ?? undefined}
          className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300"
        >
          {skill.name}
        </span>
      ))}
      <span className="text-[11px] text-zinc-600">{t('chat.skills.source')}</span>
    </div>
  );
}
