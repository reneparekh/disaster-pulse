import { describe, expect, it } from 'vitest';
import { isGeminiQuotaError } from '../gemini-errors';

describe('isGeminiQuotaError', () => {
  it('recognizes Gemini RESOURCE_EXHAUSTED responses', () => {
    expect(isGeminiQuotaError({
      status: 'RESOURCE_EXHAUSTED',
      message: 'Generate content free-tier quota exceeded',
    })).toBe(true);
  });

  it('recognizes HTTP 429 responses', () => {
    expect(isGeminiQuotaError({ status: 429 })).toBe(true);
  });

  it('does not classify unrelated failures as quota errors', () => {
    expect(isGeminiQuotaError({ status: 500, message: 'Internal server error' })).toBe(false);
  });
});
