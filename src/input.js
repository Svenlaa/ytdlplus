import { readFile } from 'node:fs/promises';

function asHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

export function urlsFromText(text) {
  const urls = [];
  const ignoredLines = [];

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (
      (line.startsWith('"') && line.endsWith('"')) ||
      (line.startsWith("'") && line.endsWith("'"))
    ) {
      line = line.slice(1, -1).trim();
    }

    let url = asHttpUrl(line);
    if (!url) {
      const match = line.match(/https?:\/\/[^\s<>"']+/i);
      if (match) {
        url = asHttpUrl(match[0].replace(/[),.;\]}]+$/, ''));
      }
    }

    if (url) {
      urls.push(url);
    } else {
      ignoredLines.push(index + 1);
    }
  }

  return { urls, ignoredLines };
}

export async function readUrlFiles(files, stderr = process.stderr) {
  const urls = [];

  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const parsed = urlsFromText(text);
    urls.push(...parsed.urls);

    for (const line of parsed.ignoredLines) {
      stderr.write(`[ytdlplus] Ignoring ${file}:${line}; no HTTP(S) URL found.\n`);
    }
  }

  return urls;
}
