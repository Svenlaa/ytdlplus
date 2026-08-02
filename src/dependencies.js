import { spawn } from 'node:child_process';

function canRun(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

export async function findMissingDependencies() {
  const dependencies = [
    ['yt-dlp', 'yt-dlp', ['--version']],
    ['ffmpeg', 'ffmpeg', ['-version']],
    ['ffprobe', 'ffprobe', ['-version']],
    ['python3', 'python3', ['--version']],
    [
      'python3-mutagen',
      'python3',
      ['-c', 'from mutagen.oggopus import OggOpus'],
    ],
  ];
  const checks = await Promise.all(
    dependencies.map(([, command, args]) => canRun(command, args)),
  );

  return dependencies
    .filter((_, index) => !checks[index])
    .map(([name]) => name);
}

export function dependencyHelp(missing) {
  const lines = [
    `Missing required ${missing.length === 1 ? 'program' : 'programs'}: ${missing.join(', ')}`,
    '',
    'Install the missing system dependencies, then run the command again.',
  ];

  if (missing.includes('ffmpeg') || missing.includes('ffprobe')) {
    lines.push('  Debian/Ubuntu: sudo apt install ffmpeg');
  }
  if (missing.includes('yt-dlp')) {
    lines.push('  yt-dlp: https://github.com/yt-dlp/yt-dlp#installation');
  }
  if (missing.includes('python3') || missing.includes('python3-mutagen')) {
    lines.push('  Debian/Ubuntu: sudo apt install python3 python3-mutagen');
  }

  return lines.join('\n');
}
