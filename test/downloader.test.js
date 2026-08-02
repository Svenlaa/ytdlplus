import assert from 'node:assert/strict';
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  OUTPUT_TEMPLATE,
  buildYtDlpArgs,
  downloadUrl,
  extractError,
  filterArchiveEntries,
  parseMetadataLine,
} from '../src/downloader.js';

test('the output template separates albums from ordinary videos', () => {
  assert.match(OUTPUT_TEMPLATE, /%\(album\|YouTube Videos\)s/);
  assert.match(OUTPUT_TEMPLATE, /%\(artist,uploader,channel\|Unknown Artist\)s/);
  assert.match(OUTPUT_TEMPLATE, /%\(track_number,playlist_index\|0\)02d/);
});

test('yt-dlp arguments preserve source audio and embed tags and artwork', () => {
  const args = buildYtDlpArgs({
    outputDirectory: '/tmp/output',
    archivePath: '/tmp/output/archive',
    url: 'https://example.test/item',
  });

  assert.ok(args.includes('bestaudio/best'));
  assert.ok(args.includes('best'));
  assert.ok(args.includes('node'));
  assert.ok(args.includes('ejs:github'));
  assert.ok(args.includes('--embed-metadata'));
  assert.ok(args.includes('--embed-thumbnail'));
  assert.ok(args.some((argument) => argument.includes('crop=(iw+ih-abs(iw-ih))/2')));
  assert.ok(args.includes('%(artist,uploader,channel)s:%(album_artist)s'));
  assert.ok(args.includes('%(release_date>%Y,release_year,upload_date>%Y)s:%(meta_date)s'));
  assert.ok(args.includes('Metadata+ffmpeg_o:-metadata genre='));
  assert.ok(args.includes('--no-write-thumbnail'));
  assert.ok(args.includes('--no-overwrites'));
  assert.ok(args.includes('--download-archive'));
  assert.equal(args.at(-2), '--');
  assert.equal(args.at(-1), 'https://example.test/item');
});

test('metadata markers classify album tracks and ordinary videos', () => {
  const album = parseMetadataLine(
    '__YTDLPLUS_META__"id"\t"Song"\t"Album"\t"Artist"',
  );
  const video = parseMetadataLine(
    '__YTDLPLUS_META__"id2"\t"Video"\tNA\t"Uploader"',
  );
  const videoWithEmptyFields = parseMetadataLine(
    '__YTDLPLUS_META__"id3"\t"Video"\t\t"Uploader"',
  );

  assert.equal(album.isMusic, true);
  assert.equal(video.isMusic, false);
  assert.equal(videoWithEmptyFields.album, null);
  assert.equal(parseMetadataLine('normal output'), null);
});

test('extractError only captures yt-dlp error lines', () => {
  assert.equal(extractError('ERROR: unavailable'), 'unavailable');
  assert.equal(extractError('[download] 50%'), null);
});

test('archive reconciliation retains only IDs found in existing file metadata', () => {
  const archive = 'youtube existing-id\nyoutube deleted-id\n';
  const retained = filterArchiveEntries(archive, [
    '{"purl":"https://youtube.test/watch?v=existing-id"}',
  ]);

  assert.deepEqual(retained, ['youtube existing-id']);
});

test('downloadUrl retries a failed URL exactly once', async () => {
  const output = await mkdtemp(join(tmpdir(), 'ytdlplus-test-'));
  const messages = [];
  let attempts = 0;

  try {
    const result = await downloadUrl('https://example.test/playlist', {
      output,
      stdout: { write: (message) => messages.push(message) },
      stderr: { write: (message) => messages.push(message) },
      runYtDlp: async () => {
        attempts += 1;
        return attempts === 1
          ? { code: 1, errors: ['temporary failure'] }
          : { code: 0, errors: [] };
      },
    });

    assert.equal(attempts, 2);
    assert.equal(result.ok, true);
    assert.match(messages.join(''), /retrying once/);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('downloadUrl migrates the legacy archive filename', async () => {
  const output = await mkdtemp(join(tmpdir(), 'ytdlplus-test-'));
  const legacyArchive = join(output, '.yt-dlp-plus-archive.txt');
  const archive = join(output, '.ytdlplus-archive.txt');
  let selectedArchive;

  try {
    await writeFile(legacyArchive, 'youtube existing-id\n');
    await downloadUrl('https://example.test/item', {
      output,
      stdout: { write: () => {} },
      stderr: { write: () => {} },
      runYtDlp: async (args) => {
        selectedArchive = args[args.indexOf('--download-archive') + 1];
        return { code: 0, errors: [] };
      },
    });

    assert.equal(selectedArchive, archive);
    await access(archive);
    await assert.rejects(access(legacyArchive), { code: 'ENOENT' });
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});
