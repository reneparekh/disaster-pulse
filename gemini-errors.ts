export const GEMINI_QUOTA_ERROR_MESSAGE =
  'Gemini AI has reached its current usage limit. Check Google AI Studio rate limits and billing, switch to a model with available quota, or try again after the quota resets.';

export function isGeminiQuotaError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const details = error as {
    status?: unknown;
    code?: unknown;
    message?: unknown;
  };
  const statusOrCode = [details.status, details.code];

  return (
    statusOrCode.some(value => value === 429 || value === '429' || value === 'RESOURCE_EXHAUSTED') ||
    (typeof details.message === 'string' &&
      /RESOURCE_EXHAUSTED|quota exceeded|rate limit/i.test(details.message))
  );
}
