import { keywordKey } from '../../supabase/functions/_shared/content/keywordKey';

describe('keywordKey', () => {
  it('treats placeholder and pronoun variants as the same expression', () => {
    expect(keywordKey("make up one's mind")).toBe(keywordKey('make up your mind'));
    expect(keywordKey('turn something down')).toBe(keywordKey('turn down'));
    expect(keywordKey('narrow down (sth) ~')).toBe(keywordKey('narrow down'));
    expect(keywordKey('get back to someone')).toBe(keywordKey('get back to'));
    expect(keywordKey('cut someone some slack')).toBe('cut some slack');
  });

  it('ignores case, quotes, hyphens, brackets and a leading article or "be"', () => {
    expect(keywordKey('Heads-up')).toBe(keywordKey('heads up'));
    expect(keywordKey('a good deal')).toBe(keywordKey('Good deal'));
    expect(keywordKey('be tied up with')).toBe(keywordKey('tied up with'));
    expect(keywordKey('I’m good')).toBe(keywordKey("I'm good"));
    expect(keywordKey('  Let’s   circle back... ')).toBe("let's circle back");
  });

  it('keeps different expressions apart', () => {
    expect(keywordKey('look into')).not.toBe(keywordKey('look up'));
    expect(keywordKey('make up')).not.toBe(keywordKey("make up one's mind"));
    expect(keywordKey('to go')).toBe('to go');
    expect(keywordKey('be')).toBe('be');
  });

  it('returns an empty key for empty or placeholder-only input', () => {
    expect(keywordKey(null)).toBe('');
    expect(keywordKey('   ')).toBe('');
    expect(keywordKey('(someone)')).toBe('');
  });
});
