import { describe, it, expect } from 'vitest';
import { getProviderColor } from '../providerColors';

describe('providerColors', () => {
  describe('getProviderColor', () => {
    it('generates consistent colors for unknown providers', () => {
      const unknownColor1 = getProviderColor('unknown-provider-1');
      const unknownColor2 = getProviderColor('unknown-provider-1');

      expect(unknownColor1.solid).toBe(unknownColor2.solid);
      expect(unknownColor1.soft).toBe(unknownColor2.soft);

      const unknownColor3 = getProviderColor('unknown-provider-2');
      expect(unknownColor1.solid).not.toBe(unknownColor3.solid);
    });

    it('handles empty provider ids by defaulting to unknown', () => {
      const emptyColor = getProviderColor('');
      const undefinedColor = getProviderColor(undefined as unknown as string);
      const unknownColor = getProviderColor('unknown');

      expect(emptyColor.solid).toBe(unknownColor.solid);
      expect(undefinedColor.solid).toBe(unknownColor.solid);
    });
  });
});
