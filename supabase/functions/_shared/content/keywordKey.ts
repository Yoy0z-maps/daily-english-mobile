// Comparison key for "is this the same key expression?" in weekly content generation.
// Pure module (no Deno APIs) so it can be unit-tested from Jest.
//
// Exact matches were already rejected (and contents.normalized_keyword is unique), but variants
// of one expression slipped through: placeholders (someone, sth, one's, your), brackets, "~",
// hyphens, a leading article or "be". All of these map to the same key and are always rejected.
// A false rejection only costs one of the 20 candidates per attempt, so the key leans strict.

const PLACEHOLDER_WORDS = new Set([
  'someone',
  'somebody',
  'sb',
  'something',
  'sth',
  "one's",
  "someone's",
  "somebody's",
  'oneself',
  'yourself',
  'myself',
  'himself',
  'herself',
  'themselves',
  'ourselves',
  'your',
  'my',
  'his',
  'her',
  'their',
  'our'
]);

const LEADING_FILLERS = new Set(['a', 'an', 'the', 'be']);

export const keywordKey = (value: string | null | undefined) => {
  if (!value) {
    return '';
  }

  const words = value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\.\.\.|…|~/g, ' ')
    .replace(/[-–—/]/g, ' ')
    .replace(/[^a-z0-9' ]/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ''))
    .filter((word) => word !== '' && !PLACEHOLDER_WORDS.has(word));

  while (words.length > 1 && LEADING_FILLERS.has(words[0])) {
    words.shift();
  }

  return words.join(' ');
};
