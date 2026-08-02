export const VERSION = '0.2.0';

export const HELP = `ytdlplus ${VERSION}

Download the best available audio and embed its metadata and artwork.

Usage:
  ytdlplus [options] [URL...]

Options:
  -o, --output <directory>  Output directory (default: downloads)
  -i, --input <file>        Read URLs from a file (repeatable)
  -h, --help                Show this help
  -V, --version             Show the version

Examples:
  ytdlplus 'https://music.youtube.com/playlist?list=...'
  ytdlplus -i input.txt
  ytdlplus -o ~/Music 'https://www.youtube.com/watch?v=...'
`;

export function parseArgs(argv) {
  const result = {
    output: 'downloads',
    inputFiles: [],
    urls: [],
    help: false,
    version: false,
  };

  let positionalOnly = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (positionalOnly) {
      result.urls.push(argument);
      continue;
    }

    if (argument === '--') {
      positionalOnly = true;
    } else if (argument === '-h' || argument === '--help') {
      result.help = true;
    } else if (argument === '-V' || argument === '--version') {
      result.version = true;
    } else if (argument === '-o' || argument === '--output') {
      const directory = argv[index + 1];
      if (!directory || directory.startsWith('-')) {
        throw new Error(`${argument} requires a directory`);
      }
      result.output = directory;
      index += 1;
    } else if (argument === '-i' || argument === '--input') {
      const file = argv[index + 1];
      if (!file || file.startsWith('-')) {
        throw new Error(`${argument} requires a file`);
      }
      result.inputFiles.push(file);
      index += 1;
    } else if (argument.startsWith('--output=')) {
      const directory = argument.slice('--output='.length);
      if (!directory) {
        throw new Error('--output requires a directory');
      }
      result.output = directory;
    } else if (argument.startsWith('--input=')) {
      const file = argument.slice('--input='.length);
      if (!file) {
        throw new Error('--input requires a file');
      }
      result.inputFiles.push(file);
    } else if (argument.startsWith('-')) {
      throw new Error(`unknown option: ${argument}`);
    } else {
      result.urls.push(argument);
    }
  }

  return result;
}
