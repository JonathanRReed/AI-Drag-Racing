import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AUTHOR_ID, AUTHOR_SAME_AS } from '../lib/author';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const PUBLIC_PAGES = [
  'pages/index.tsx',
  'pages/about.tsx',
  'pages/contact.tsx',
  'pages/privacy.tsx',
  'pages/subprocessors.tsx',
  'pages/methodology.tsx',
] as const;

describe('structured data and social metadata', () => {
  it.each(PUBLIC_PAGES)('%s emits canonical, required Open Graph tags, and name-based Twitter Cards', (pagePath) => {
    const source = readFileSync(join(repoRoot, pagePath), 'utf8');
    expect(source).toContain('rel="canonical"');
    for (const prop of ['og:type', 'og:title', 'og:url', 'og:image']) {
      expect(source).toContain(`property="${prop}"`);
    }
    for (const name of ['twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) {
      expect(source).toContain(`name="${name}"`);
    }
    expect(source).not.toContain('property="twitter:');
  });

  it('keeps canonical author identity and valid Schema.org types without fabricated ratings', () => {
    expect(AUTHOR_ID).toBe('https://jonathanrreed.com/about/#person');
    expect(AUTHOR_SAME_AS).not.toContain('https://ai-dragrace.jonathanrreed.com/');
    expect(AUTHOR_SAME_AS).not.toContain('https://aistats.jonathanrreed.com/');

    const privacy = readFileSync(join(repoRoot, 'pages/privacy.tsx'), 'utf8');
    expect(privacy).toContain("'@type': 'WebPage'");
    expect(privacy).not.toContain('PrivacyPolicy');

    const home = readFileSync(join(repoRoot, 'pages/index.tsx'), 'utf8');
    expect(home).toContain('"@type": "CreativeWork"');
    expect(home).not.toMatch(/"@type": "(?:Software|Web|Mobile)Application"/);
    expect(home).not.toContain('aggregateRating');
    expect(home).not.toContain('"review"');
  });
});
