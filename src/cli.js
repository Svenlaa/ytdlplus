import { HELP, VERSION, parseArgs } from './args.js';
import { dependencyHelp, findMissingDependencies } from './dependencies.js';
import { downloadUrl } from './downloader.js';
import { readUrlFiles } from './input.js';
import { organizeLibrary } from './organizer.js';

export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;

  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    stderr.write(`ytdlplus: ${error.message}\n\n${HELP}`);
    return 2;
  }

  if (options.help) {
    stdout.write(HELP);
    return 0;
  }

  if (options.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }

  if (options.urls.length === 0 && options.inputFiles.length === 0) {
    stderr.write(`ytdlplus: provide at least one URL or input file\n\n${HELP}`);
    return 2;
  }

  let fileUrls;
  try {
    fileUrls = await readUrlFiles(options.inputFiles, stderr);
  } catch (error) {
    stderr.write(`ytdlplus: could not read input file: ${error.message}\n`);
    return 1;
  }

  options.urls = [...new Set([...options.urls, ...fileUrls])];
  if (options.urls.length === 0) {
    stderr.write('ytdlplus: no usable URLs were found.\n');
    return 2;
  }

  const missing = await findMissingDependencies();
  if (missing.length > 0) {
    stderr.write(`${dependencyHelp(missing)}\n`);
    return 1;
  }

  const failures = [];
  const seenRegularVideos = new Set();

  for (const url of options.urls) {
    const result = await downloadUrl(url, {
      output: options.output,
      stdout,
      stderr,
      seenRegularVideos,
    });

    if (!result.ok) {
      failures.push({ url, errors: result.errors });
    }
  }

  try {
    await organizeLibrary(options.output, { stdout, stderr });
  } catch (error) {
    stderr.write(`[ytdlplus] Could not organize album folders: ${error.message}\n`);
    failures.push({ url: 'album organization', errors: [error.message] });
  }

  if (failures.length === 0) {
    stdout.write('[ytdlplus] Finished successfully.\n');
    return 0;
  }

  stderr.write(`\n[ytdlplus] ${failures.length} URL(s) still failed after retry:\n`);
  for (const failure of failures) {
    stderr.write(`- ${failure.url}\n`);
    if (failure.errors.length === 0) {
      stderr.write('  yt-dlp exited unsuccessfully without a detailed error.\n');
    } else {
      for (const error of failure.errors) {
        stderr.write(`  ${error}\n`);
      }
    }
  }

  return 1;
}
