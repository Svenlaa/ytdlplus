import { spawn } from 'node:child_process';
import {
  access,
  copyFile,
  mkdir,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
} from 'node:fs/promises';
import {
  basename,
  dirname,
  extname,
  join,
  relative,
  resolve,
} from 'node:path';
import { fileURLToPath } from 'node:url';

const RETAG_OPUS_SCRIPT = fileURLToPath(new URL('./retag-opus.py', import.meta.url));

const AUDIO_EXTENSIONS = new Set([
  '.aac', '.alac', '.flac', '.m4a', '.mka', '.mp3', '.ogg', '.opus', '.vorbis', '.wav',
]);

function runAndCapture(command, args) {
  return new Promise((resolveRun) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', (error) => {
      resolveRun({ code: 1, stdout, stderr: error.message });
    });
    child.once('close', (code) => {
      resolveRun({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function findAudioFiles(directory) {
  const files = [];
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findAudioFiles(path)));
    } else if (AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      files.push(path);
    }
  }

  return files;
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function artistParts(artist) {
  return artist
    .split(/\s*,\s*/u)
    .map((part) => part.trim())
    .filter(Boolean);
}

function normalizedArtistParts(artist) {
  return new Set(artistParts(artist).map((part) => part.toLocaleLowerCase()));
}

function sharesArtist(left, right) {
  const rightParts = normalizedArtistParts(right.artist);
  return [...normalizedArtistParts(left.artist)].some((part) => rightParts.has(part));
}

function connectedAlbumGroups(entries) {
  const remaining = new Set(entries);
  const groups = [];

  while (remaining.size > 0) {
    const first = remaining.values().next().value;
    const group = [];
    const queue = [first];
    remaining.delete(first);

    while (queue.length > 0) {
      const current = queue.shift();
      group.push(current);

      for (const candidate of [...remaining]) {
        if (sharesArtist(current, candidate)) {
          remaining.delete(candidate);
          queue.push(candidate);
        }
      }
    }

    groups.push(group);
  }

  return groups;
}

function primaryArtist(group) {
  const counts = new Map();
  const spellings = new Map();

  for (const entry of group) {
    const seen = new Set();
    for (const artist of artistParts(entry.artist)) {
      const normalized = artist.toLocaleLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);

      const variants = spellings.get(normalized) ?? new Map();
      variants.set(artist, (variants.get(artist) ?? 0) + 1);
      spellings.set(normalized, variants);
    }
  }

  const ranked = [...counts.entries()].sort((left, right) => right[1] - left[1]);
  if (ranked.length === 0) return null;

  // A lone collaborative track does not provide enough album context to know
  // which performer is primary, so retain its existing album-artist credit.
  if (group.length === 1 && ranked.length > 1 && ranked[0][1] === ranked[1][1]) {
    return group[0].albumArtist;
  }

  const existingSpellings = new Map();
  for (const entry of group) {
    if (entry.albumArtist.toLocaleLowerCase() !== ranked[0][0]) continue;
    existingSpellings.set(
      entry.albumArtist,
      (existingSpellings.get(entry.albumArtist) ?? 0) + 1,
    );
  }
  if (existingSpellings.size > 0) {
    return [...existingSpellings.entries()]
      .sort((left, right) => right[1] - left[1])[0][0];
  }

  const variants = [...spellings.get(ranked[0][0]).entries()]
    .sort((left, right) => right[1] - left[1]);
  return variants[0][0];
}

export function inferAlbumArtists(entries) {
  const albums = new Map();

  for (const entry of entries) {
    const key = `${entry.album}\0${entry.albumDirectory}`;
    const albumEntries = albums.get(key) ?? [];
    albumEntries.push(entry);
    albums.set(key, albumEntries);
  }

  const inferred = new Map();
  for (const albumEntries of albums.values()) {
    for (const group of connectedAlbumGroups(albumEntries)) {
      const artist = primaryArtist(group);
      if (!artist) continue;
      for (const entry of group) {
        inferred.set(entry.path, artist);
      }
    }
  }

  return inferred;
}

function safeDirectoryName(value) {
  return value.replaceAll('/', '⧸').replaceAll('\0', '').trim() || 'Unknown Artist';
}

async function probeFile(outputDirectory, path) {
  const result = await runAndCapture('ffprobe', [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream_tags=artist,album_artist,album',
    '-of', 'json',
    path,
  ]);
  if (result.code !== 0) {
    throw new Error(`ffprobe failed for ${path}: ${result.stderr.trim()}`);
  }

  const data = JSON.parse(result.stdout);
  const tags = data.streams?.[0]?.tags ?? {};
  const pathParts = relative(outputDirectory, path).split('/');
  if (!tags.artist || !tags.album || pathParts.length < 3) return null;

  return {
    path,
    artist: tags.artist,
    albumArtist: tags.album_artist ?? tags.artist,
    album: tags.album,
    albumDirectory: pathParts.at(-2),
  };
}

async function retagAndMove(operation) {
  await mkdir(dirname(operation.target), { recursive: true });
  const extension = extname(operation.target);
  const temporary = join(
    dirname(operation.target),
    `.${basename(operation.target, extension)}.tmp-${process.pid}-${operation.index}${extension}`,
  );

  let result;
  if (extension.toLowerCase() === '.opus') {
    await copyFile(operation.source, temporary);
    result = await runAndCapture('python3', [
      RETAG_OPUS_SCRIPT,
      temporary,
      operation.albumArtist,
    ]);
  } else {
    result = await runAndCapture('ffmpeg', [
      '-v', 'error',
      '-i', operation.source,
      '-map', '0',
      '-c', 'copy',
      '-metadata:s:a:0', `album_artist=${operation.albumArtist}`,
      temporary,
    ]);
  }

  if (result.code !== 0) {
    await rm(temporary, { force: true });
    throw new Error(`ffmpeg failed for ${operation.source}: ${result.stderr.trim()}`);
  }

  await rename(temporary, operation.target);
  if (operation.source !== operation.target) {
    await unlink(operation.source);
  }
}


async function removeEmptyDirectories(directory, keepDirectory = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await removeEmptyDirectories(join(directory, entry.name), keepDirectory);
    }
  }

  if (directory !== keepDirectory && (await readdir(directory)).length === 0) {
    await rmdir(directory);
  }
}

export async function organizeLibrary(output, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const albumArtistOverrides = new Map(
    Object.entries(io.albumArtistOverrides ?? {}).map(([artist, replacement]) => [
      artist.toLocaleLowerCase(),
      replacement,
    ]),
  );
  const outputDirectory = resolve(output);
  const files = await findAudioFiles(outputDirectory);
  const entries = (await mapWithConcurrency(
    files,
    8,
    (file) => probeFile(outputDirectory, file),
  ))
    .filter(Boolean)
    .filter((entry) => entry.albumDirectory !== 'YouTube Videos');
  const inferred = inferAlbumArtists(entries);
  const operations = [];

  for (const entry of entries) {
    const inferredArtist = inferred.get(entry.path);
    const albumArtist = inferredArtist
      ? albumArtistOverrides.get(inferredArtist.toLocaleLowerCase()) ?? inferredArtist
      : null;
    if (!albumArtist) continue;
    const target = join(
      outputDirectory,
      safeDirectoryName(albumArtist),
      entry.albumDirectory,
      basename(entry.path),
    );

    if (entry.path === target && entry.albumArtist === albumArtist) continue;
    operations.push({
      source: entry.path,
      target,
      albumArtist,
      index: operations.length,
    });
  }

  for (const operation of operations) {
    try {
      await access(operation.target);
      if (operation.source !== operation.target) {
        throw new Error(`refusing to overwrite existing file: ${operation.target}`);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  if (operations.length === 0) {
    await removeEmptyDirectories(outputDirectory);
    return { changed: 0 };
  }

  stdout.write(`[ytdlplus] Organizing ${operations.length} album track(s)...\n`);
  for (const operation of operations) {
    await retagAndMove(operation);
  }
  await removeEmptyDirectories(outputDirectory);
  return { changed: operations.length };
}
