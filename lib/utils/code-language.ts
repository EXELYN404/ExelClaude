const EXTENSION_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  css: 'css',
  scss: 'css',
  html: 'markup',
  htm: 'markup',
  svg: 'markup',
  md: 'markdown',
  mdx: 'markdown',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  env: 'bash',
  yml: 'yaml',
  yaml: 'yaml',
  prisma: 'graphql',
  sql: 'sql',
  py: 'python',
  rs: 'rust',
  go: 'go',
  java: 'java',
  toml: 'toml',
};

export function languageFromPath(path: string | null | undefined): string {
  if (!path) return 'plain';
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_LANGUAGE[ext] ?? 'plain';
}

export function languageFromCommand(command: string | null | undefined): string {
  return command ? 'bash' : 'plain';
}
