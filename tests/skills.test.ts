import { describe, expect, it } from 'vitest';
import { listSkills, renderSkillInstructions, selectSkills, summarizeSkills, BUNDLED_SKILLS } from '@/lib/agent/skills';

describe('bundled skills registry', () => {
  it('bundles every installed SKILL.md with a name and description', () => {
    expect(BUNDLED_SKILLS.length).toBeGreaterThan(10);
    for (const skill of BUNDLED_SKILLS) {
      expect(skill.name.length).toBeGreaterThan(0);
      expect(skill.path).toMatch(/^\.agents\/skills\/.+\/SKILL\.md$/);
      expect(skill.body.length).toBeGreaterThan(0);
      expect(skill.description.length).toBeGreaterThan(0);
    }
    expect(new Set(BUNDLED_SKILLS.map((skill) => skill.name)).size).toBe(BUNDLED_SKILLS.length);
  });

  it('exposes a compact summary list', () => {
    const summary = listSkills();
    expect(summary.length).toBe(BUNDLED_SKILLS.length);
    expect(summary[0]).toHaveProperty('source');
    expect(Object.keys(summary[0]).sort()).toEqual(['description', 'name', 'source']);
  });
});

describe('selectSkills', () => {
  it('matches a database task to the Supabase skill', () => {
    const matches = selectSkills({ message: 'tambahkan migrasi supabase dan row level security untuk tabel projects' });
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.map((match) => match.name)).toContain('supabase');
  });

  it('matches a deployment task to a Vercel skill', () => {
    const matches = selectSkills({ message: 'deploy this app to vercel production and check the domain' });
    expect(matches.some((match) => match.name.includes('vercel') || match.name.includes('deploy'))).toBe(true);
  });

  it('injects nothing for a request with no skill vocabulary', () => {
    expect(selectSkills({ message: 'halo' })).toEqual([]);
  });

  it('caps how many skills a single turn carries', () => {
    const matches = selectSkills({ message: 'supabase postgres migration vercel deploy react nextjs' });
    expect(matches.length).toBeLessThanOrEqual(2);
  });
});

describe('renderSkillInstructions', () => {
  it('renders a bounded block with the matched bodies', () => {
    const matches = selectSkills({ message: 'supabase migration policy' });
    const block = renderSkillInstructions(matches);
    expect(block).toBeTruthy();
    expect(block).toContain('## Active skills');
    expect(block).toContain(`### ${matches[0].name}`);
    expect(block!.length).toBeLessThanOrEqual(16_000);
  });

  it('returns null when nothing matched', () => {
    expect(renderSkillInstructions([])).toBeNull();
  });

  it('summarises without leaking the full body', () => {
    const matches = selectSkills({ message: 'supabase migration policy' });
    const summary = summarizeSkills(matches);
    expect(summary[0].description.length).toBeLessThanOrEqual(180);
    expect(summary[0]).not.toHaveProperty('skill');
  });
});
