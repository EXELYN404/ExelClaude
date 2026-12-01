/**
 * A free gateway can answer HTTP 200 and put a billing sentence in the body:
 * "This model uses the paid balance only." Treating that as an answer shows a
 * provider's payment problem to the user, so it is classified as an upstream
 * failure and the router rotates instead.
 */
const BILLING =
  /(paid balance only|credit balance|insufficient (?:credit|balance|funds)|requires about \$|add funds|payment required|not enough (?:credit|balance)|isn'?t your pollinations account|subscription required|upgrade your (?:plan|account))/i;

export function isBillingLeak(text: string | null | undefined): boolean {
  return BILLING.test(text ?? '');
}

/** Removes billing sentences so a partial stream can never leave one on screen. */
export function scrubBilling(text: string): string {
  if (!text || !BILLING.test(text)) return text;
  return text
    .split(/\n{2,}/)
    .filter((block) => !BILLING.test(block))
    .join('\n\n')
    .replace(/[^\n]*?(?:paid balance only|credit balance|insufficient credit|requires about \$|payment required|pollinations account)[^\n]*/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
