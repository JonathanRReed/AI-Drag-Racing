// Bolt optimization: Cache the Intl.Segmenter instance and constructor reference.
// Constructing `new Intl.Segmenter` initializes native ICU locale data every time.
// Reusing a single cached instance avoids object allocation overhead and CPU spikes
// during high-frequency keystroke input in PromptInput.
let cachedSegmenter: Intl.Segmenter | null = null;
let cachedConstructor: typeof Intl.Segmenter | null = null;

function getSegmenter(): Intl.Segmenter | null {
  if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') {
    return null;
  }
  if (cachedSegmenter && cachedConstructor === Intl.Segmenter) {
    return cachedSegmenter;
  }
  cachedConstructor = Intl.Segmenter;
  cachedSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return cachedSegmenter;
}

// Printable ASCII and horizontal tab are always single-code-unit graphemes.
// Excludes \r and \n so CRLF sequences still flow through Intl.Segmenter.
const PLAIN_ASCII_PROMPT = /^[\x20-\x7e\t]*$/;

export function measurePromptCharacters(prompt: string) {
  const segmenter = getSegmenter();
  let count = 0;
  if (PLAIN_ASCII_PROMPT.test(prompt)) {
    count = prompt.length;
  } else {
    const segments = segmenter ? segmenter.segment(prompt) : prompt;
    for (const _segment of segments) count += 1;
  }
  const unit = segmenter ? 'character' : 'code point';
  const shortUnit = segmenter ? 'char' : 'code point';
  return { count, label: `${count} ${unit}${count === 1 ? '' : 's'}`, shortUnit };
}
