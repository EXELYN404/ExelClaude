/**
 * Display names for the models that can show up in the usage ledger. The
 * branded router and its pre-branding id are one product, and upstream ids like
 * `kilo-auto/free` mean nothing to a user, so both are mapped to plain names.
 */

const MODEL_NAMES: Record<string, string> = {
  'exelyn-auto-free': 'EXELYN Auto-Free',
  'openrouter/auto-free': 'EXELYN Auto-Free',
  'kilo-auto/free': 'Kilo Auto-Free',
};

/** Short, human label for a ledger model id. Unknown ids are shown as-is. */
export function modelLabel(model: string | null | undefined): string {
  if (!model) return 'Unknown model';
  const known = MODEL_NAMES[model];
  if (known) return known;
  const short = model.replace(/^[^/]+\//, '').replace(/:free$/, '');
  return short.length > 0 ? short : model;
}
