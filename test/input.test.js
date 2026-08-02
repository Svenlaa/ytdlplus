import assert from 'node:assert/strict';
import test from 'node:test';

import { urlsFromText } from '../src/input.js';

test('urlsFromText reads plain, quoted, and embedded URLs', () => {
  const result = urlsFromText(`
# album queue
https://music.youtube.com/playlist?list=album
'https://www.youtube.com/watch?v=video'
favorite: https://example.test/audio
not a URL
`);

  assert.deepEqual(result.urls, [
    'https://music.youtube.com/playlist?list=album',
    'https://www.youtube.com/watch?v=video',
    'https://example.test/audio',
  ]);
  assert.deepEqual(result.ignoredLines, [6]);
});

test('urlsFromText ignores empty lines and comments', () => {
  assert.deepEqual(urlsFromText('\n  # comment\n'), { urls: [], ignoredLines: [] });
});
