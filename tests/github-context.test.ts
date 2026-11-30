import { describe, expect, it } from 'vitest';
import { buildGithubContext, suggestRepoName } from '@/lib/agent/github-context';

const DISCONNECTED = {
  connected: false,
  login: null,
  owner: null,
  repo: null,
  branch: null,
};

describe('buildGithubContext', () => {
  it('tells the agent GitHub is not connected', () => {
    const context = buildGithubContext(DISCONNECTED);
    expect(context).toContain('belum terhubung');
    expect(context).toContain('Jangan mengaku');
  });

  it('states there is no repository and asks the user first', () => {
    const context = buildGithubContext({
      connected: true,
      login: 'EXELYN404',
      owner: null,
      repo: null,
      branch: null,
    });
    expect(context).toContain('BELUM punya repository');
    expect(context).toContain('@EXELYN404');
    expect(context).toContain('create_repo');
    expect(context).toContain('tawarkan pilihan');
    expect(context).toContain('Jangan pernah bilang repository sudah dibuat');
  });

  it('reports the linked repository so the agent pushes instead of creating', () => {
    const context = buildGithubContext({
      connected: true,
      login: 'EXELYN404',
      owner: 'EXELYN404',
      repo: 'landing-page',
      branch: 'main',
    });
    expect(context).toContain('EXELYN404/landing-page');
    expect(context).toContain('branch main');
    expect(context).toContain('github_push');
    expect(context).not.toContain('BELUM punya repository');
  });

  it('keeps the no-repo rule even without a login value', () => {
    const context = buildGithubContext({
      connected: true,
      login: null,
      owner: null,
      repo: null,
      branch: null,
    });
    expect(context).toContain('pengguna');
    expect(context).toContain('create_repo');
  });
});

describe('suggestRepoName', () => {
  it('slugifies a project name', () => {
    expect(suggestRepoName('Landing Page')).toBe('landing-page');
    expect(suggestRepoName('EXELYN AI — v2')).toBe('exelyn-ai-v2');
  });

  it('trims separators and falls back to a default', () => {
    expect(suggestRepoName('  --Hello--  ')).toBe('hello');
    expect(suggestRepoName('***')).toBe('exelyn-project');
  });

  it('caps the slug length', () => {
    expect(suggestRepoName('a'.repeat(200)).length).toBe(90);
  });
});
