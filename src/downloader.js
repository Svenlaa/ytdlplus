import { spawn } from 'node:child_process';
import { access, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

const META_PREFIX = '__YTDLPLUS_META__';

// An album field is the useful dividing line: YouTube Music album entries expose
// it, while ordinary YouTube videos normally only expose a title and uploader.
export const OUTPUT_TEMPLATE = [
  '%(artist,uploader,channel|Unknown Artist)s',
  '%(album|YouTube Videos)s',
  '%(track_number,playlist_index|0)02d - %(track,title)s.%(ext)s',
].join('/');

const AUDIO_EXTENSIONS = new Set([
  '.aac', '.alac', '.flac', '.m4a', '.mka', '.mp3', '.ogg', '.opus', '.vorbis', '.wav',
]);

export function buildYtDlpArgs({ outputDirectory, archivePath, url }) {
  return [
    '--extract-audio',
    '--audio-format', 'best',
    '--format', 'bestaudio/best',
    '--js-runtimes', 'node',
    '--remote-components', 'ejs:github',
    '--embed-metadata',
    '--embed-thumbnail',
    '--convert-thumbnails', 'jpg',
    '--postprocessor-args',
    'ThumbnailsConvertor+ffmpeg_o:-vf crop=(iw+ih-abs(iw-ih))/2:(iw+ih-abs(iw-ih))/2',
    '--postprocessor-args', 'Metadata+ffmpeg_o:-metadata genre=',
    '--no-write-thumbnail',
    '--no-write-info-json',
    '--no-embed-info-json',
    '--parse-metadata', '%(track_number,playlist_index)s:%(track_number)s',
    '--parse-metadata', '%(artist,uploader,channel)s:%(artist)s',
    '--parse-metadata', '%(artist,uploader,channel)s:%(album_artist)s',
    '--parse-metadata', '%(release_date>%Y,release_year,upload_date>%Y)s:%(meta_date)s',
    '--download-archive', archivePath,
    '--continue',
    '--no-overwrites',
    '--ignore-errors',
    '--retries', '0',
    '--fragment-retries', '0',
    '--extractor-retries', '0',
    '--file-access-retries', '0',
    '--newline',
    '--color', 'never',
    '--output-na-placeholder', '',
    '--paths', outputDirectory,
    '--output', OUTPUT_TEMPLATE,
    '--print', `before_dl:${META_PREFIX}%(id)j\t%(title)j\t%(album)j\t%(artist)j`,
    '--',
    url,
  ];
}

function runAndCapture(command, args) {
  return new Promise((resolveRun) => {
    let output = '';
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.once('error', () => resolveRun(''));
    child.once('close', (code) => resolveRun(code === 0 ? output : ''));
  });
}

async function findAudioFiles(directory) {
  const files = [];
  const entries = await readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await findAudioFiles(path)));
    } else {
      const extension = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase();
      if (AUDIO_EXTENSIONS.has(extension)) {
        files.push(path);
      }
    }
  }

  return files;
}

export function filterArchiveEntries(archiveText, metadataTexts) {
  const lines = archiveText.split(/\r?\n/).filter(Boolean);
  return lines.filter((line) => {
    const id = line.trim().split(/\s+/).at(-1);
    return id && metadataTexts.some((metadata) => metadata.includes(id));
  });
}

async function migrateLegacyArchive(outputDirectory, archivePath) {
  try {
    await access(archivePath);
    return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const legacyArchivePath = resolve(outputDirectory, '.yt-dlp-plus-archive.txt');
  try {
    await rename(legacyArchivePath, archivePath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export async function reconcileArchive(outputDirectory, archivePath) {
  let archiveText;
  try {
    archiveText = await readFile(archivePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }

  const audioFiles = await findAudioFiles(outputDirectory);
  const metadataTexts = [];
  for (const file of audioFiles) {
    metadataTexts.push(
      await runAndCapture('ffprobe', [
        '-v', 'error',
        '-show_entries', 'format_tags:stream_tags',
        '-of', 'json',
        file,
      ]),
    );
  }

  const retained = filterArchiveEntries(archiveText, metadataTexts);
  const nextArchiveText = retained.length > 0 ? `${retained.join('\n')}\n` : '';
  if (nextArchiveText === archiveText) return;

  const temporaryPath = `${archivePath}.tmp-${process.pid}`;
  await writeFile(temporaryPath, nextArchiveText);
  await rename(temporaryPath, archivePath);
}

export function parseMetadataLine(line) {
  if (!line.startsWith(META_PREFIX)) {
    return null;
  }

  const fields = line.slice(META_PREFIX.length).split('\t');
  if (fields.length !== 4) {
    return null;
  }

  try {
    const [id, title, album, artist] = fields.map((field) =>
      field === '' || field === 'NA' ? null : JSON.parse(field),
    );
    return { id, title, album, artist, isMusic: Boolean(album && artist) };
  } catch {
    return null;
  }
}

export function extractError(line) {
  const match = line.match(/^\s*ERROR:\s*(.+)$/);
  return match ? match[1].trim() : null;
}

function runYtDlp(args, { onMetadata, stdout, stderr }) {
  return new Promise((resolveRun) => {
    const errors = [];
    const child = spawn('yt-dlp', args, {
      stdio: ['inherit', 'pipe', 'pipe'],
    });

    const stdoutLines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const stderrLines = createInterface({ input: child.stderr, crlfDelay: Infinity });

    stdoutLines.on('line', (line) => {
      const metadata = parseMetadataLine(line);
      if (metadata) {
        onMetadata(metadata);
      } else {
        stdout.write(`${line}\n`);
      }
    });

    stderrLines.on('line', (line) => {
      const error = extractError(line);
      if (error) {
        errors.push(error);
      }
      stderr.write(`${line}\n`);
    });

    child.once('error', (error) => {
      errors.push(`Could not start yt-dlp: ${error.message}`);
    });

    child.once('close', (code) => {
      resolveRun({ code: code ?? 1, errors });
    });
  });
}

function unique(items) {
  return [...new Set(items)];
}

export async function downloadUrl(url, options = {}) {
  const outputDirectory = resolve(options.output ?? 'downloads');
  const archivePath = resolve(outputDirectory, '.ytdlplus-archive.txt');
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const seenRegularVideos = options.seenRegularVideos ?? new Set();
  const execute = options.runYtDlp ?? runYtDlp;

  await mkdir(outputDirectory, { recursive: true });
  await migrateLegacyArchive(outputDirectory, archivePath);
  await reconcileArchive(outputDirectory, archivePath);

  const args = buildYtDlpArgs({ outputDirectory, archivePath, url });
  const onMetadata = (metadata) => {
    if (!metadata.isMusic && !seenRegularVideos.has(metadata.id)) {
      seenRegularVideos.add(metadata.id);
      stderr.write(
        `[ytdlplus] Regular video: ${metadata.title ?? metadata.id} ` +
          `(saved under the "YouTube Videos" folder with generic metadata)\n`,
      );
    }
  };

  stdout.write(`[ytdlplus] Downloading: ${url}\n`);
  const firstAttempt = await execute(args, { onMetadata, stdout, stderr });
  const firstFailed = firstAttempt.code !== 0 || firstAttempt.errors.length > 0;

  if (!firstFailed) {
    return { ok: true, errors: [] };
  }

  stderr.write('[ytdlplus] Some items failed; retrying once...\n');
  const secondAttempt = await execute(args, { onMetadata, stdout, stderr });
  const secondFailed = secondAttempt.code !== 0 || secondAttempt.errors.length > 0;

  return {
    ok: !secondFailed,
    errors: secondFailed ? unique(secondAttempt.errors) : [],
  };
}
