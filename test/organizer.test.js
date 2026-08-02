import assert from 'node:assert/strict';
import test from 'node:test';

import { inferAlbumArtists } from '../src/organizer.js';

function entry(path, artist, album = 'Album') {
  return {
    path,
    artist,
    albumArtist: artist,
    album,
    albumDirectory: album,
  };
}

test('album artist is inferred across solo and featured track credits', () => {
  const tracks = [
    entry('one', 'Ariana Grande'),
    entry('two', 'Ariana Grande, Iggy Azalea'),
    entry('three', 'MIKA, Ariana Grande'),
  ];

  const inferred = inferAlbumArtists(tracks);
  assert.deepEqual([...inferred.values()], [
    'Ariana Grande',
    'Ariana Grande',
    'Ariana Grande',
  ]);
});

test('unrelated artists with identical album names remain separate', () => {
  const tracks = [
    entry('one', 'First Artist'),
    entry('two', 'Second Artist'),
  ];

  const inferred = inferAlbumArtists(tracks);
  assert.equal(inferred.get('one'), 'First Artist');
  assert.equal(inferred.get('two'), 'Second Artist');
});

test('a lone collaborative track retains its existing album artist', () => {
  const track = entry('one', 'First Artist, Second Artist');
  track.albumArtist = 'Existing Album Artist';

  const inferred = inferAlbumArtists([track]);
  assert.equal(inferred.get('one'), 'Existing Album Artist');
});

test('an existing normalized album-artist spelling is preserved', () => {
  const tracks = [
    entry('one', 'Aspidistrafly'),
    entry('two', 'Aspidistrafly'),
  ];
  for (const track of tracks) track.albumArtist = 'aspidistrafly';

  const inferred = inferAlbumArtists(tracks);
  assert.deepEqual([...inferred.values()], ['aspidistrafly', 'aspidistrafly']);
});
