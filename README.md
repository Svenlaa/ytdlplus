# ytdlplus

Built by [Codex](https://openai.com/codex/).

A small Linux CLI that downloads the best audio available through `yt-dlp` and
embeds the available title, artist, album, track number, and artwork. It does not
save a separate cover image and does not transcode to a fixed lossy format.
Video thumbnails are center-cropped to a square before being embedded, which is
better suited to album-art displays on phones and music players.

After downloading a batch, tracks from each album are organized using the artist
shared across that album's track credits. This keeps featured performers in the
track artist tag while setting a consistent album artist and consolidating the
release into one folder. Dates are embedded as a four-digit year, preferring the
release date over YouTube's upload date. Genre and composer tags are omitted:
YouTube commonly supplies only the generic genre `Music` and leaves composer
credits in the description rather than a dedicated field.

YouTube Music album tracks are stored as:

```text
downloads/Album Artist/Album/01 - Track Title.ext
```

Ordinary YouTube videos generally do not expose real album metadata. They are
kept distinct and stored as:

```text
downloads/Uploader/YouTube Videos/00 - Video Title.ext
```

## Requirements

- Linux
- Node.js 20 or newer
- pnpm
- `yt-dlp` available on `PATH`
- `ffmpeg` and `ffprobe` available on `PATH`
- Python 3 with Mutagen (`python3-mutagen` on Debian/Ubuntu), used to update
  Opus tags without disturbing embedded artwork

On Debian or Ubuntu, FFmpeg can be installed with:

```sh
sudo apt install ffmpeg
sudo apt install python3 python3-mutagen
```

Follow the [official yt-dlp installation instructions](https://github.com/yt-dlp/yt-dlp#installation)
for an up-to-date `yt-dlp` release.

## Install

From this directory:

```sh
pnpm install
pnpm link --global
```

## Usage

```sh
ytdlplus 'https://music.youtube.com/playlist?list=...'
ytdlplus --output ~/Music 'https://www.youtube.com/watch?v=...'
ytdlplus --input input.txt
```

Any URL supported by `yt-dlp` is accepted. Multiple URLs may be supplied in one
command.

Input files may contain one URL per line. Blank lines and lines beginning with
`#` are ignored. A URL may also appear within other text on a line. The input
option is repeatable and can be combined with positional URLs:

```sh
ytdlplus -i albums.txt -i singles.txt 'https://example.com/another-track'
```

The installed Node runtime is also passed to `yt-dlp` as its YouTube JavaScript
runtime. yt-dlp's official EJS challenge solver is enabled from its GitHub
component distribution so that format discovery is not unnecessarily limited.

Completed IDs and their corresponding audio-file metadata are reconciled before
each run. Existing audio files are skipped efficiently. If an audio file is
deleted, its stale archive entry is removed and running the same command
downloads it again. If anything fails, the whole URL is attempted once more;
successfully completed files are skipped on that retry. Remaining failures are
summarized at the end.

## Development

```sh
pnpm test
pnpm run check
```

## License

Licensed under the [European Union Public Licence 1.2](LICENSE) (`EUPL-1.2`).
