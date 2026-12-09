// Use the Person ID published on Jonathan's author profile.
export const AUTHOR_ID = 'https://jonathanrreed.com/about/#person';

export const AUTHOR_SAME_AS = [
  'https://jonathanrreed.com/',
  'https://github.com/JonathanRReed',
  'https://x.com/jonathanrayreed',
];

export const AUTHOR_PERSON = {
  '@type': 'Person',
  '@id': AUTHOR_ID,
  name: 'Jonathan R. Reed',
  alternateName: 'Jonathan Reed',
  url: 'https://jonathanrreed.com/',
  sameAs: AUTHOR_SAME_AS,
} as const;

/** Reference form for use inside other nodes of the same graph. */
export const AUTHOR_REF = { '@id': AUTHOR_ID } as const;
