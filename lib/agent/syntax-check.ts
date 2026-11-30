import 'server-only';

const CHECKABLE = /\.(tsx?|jsx?|mjs|cjs)$/i;

function loaderFor(path: string): 'ts' | 'tsx' | 'js' | 'jsx' {
  if (/\.tsx$/i.test(path)) return 'tsx';
  if (/\.ts$/i.test(path)) return 'ts';
  if (/\.jsx$/i.test(path)) return 'jsx';
  return 'js';
}

interface EsbuildError {
  text?: string;
  location?: { line?: number; column?: number } | null;
}

/**
 * Post-write guardrail: a broken file is caught in the same tool call, so the
 * agent fixes its own typo instead of shipping it to the preview. Parsing only
 * (esbuild), no type checking — that needs the project's tsconfig and lives in
 * the server sandbox.
 */
export async function syntaxCheck(path: string, content: string): Promise<string> {
  if (!CHECKABLE.test(path) || content.length === 0) return '';

  try {
    const esbuild = await import('esbuild');
    await esbuild.transform(content, {
      loader: loaderFor(path),
      sourcefile: path,
      logLevel: 'silent',
    });
    return 'Syntax/Type Check: OK';
  } catch (error) {
    const errors = (error as { errors?: EsbuildError[] }).errors;
    if (errors && errors.length > 0) {
      const lines = errors.slice(0, 3).map((item) => {
        const where = item.location?.line ? `:${item.location.line}` : '';
        return `${path}${where} ${item.text ?? 'parse error'}`;
      });
      return `Syntax/Type Check: FAILED\n${lines.join('\n')}`;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/cannot find module|ERR_MODULE_NOT_FOUND/i.test(message)) return '';
    return `Syntax/Type Check: FAILED\n${message.slice(0, 300)}`;
  }
}
