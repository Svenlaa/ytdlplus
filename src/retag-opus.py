import sys

from mutagen.oggopus import OggOpus


def main():
    if len(sys.argv) != 3:
        raise SystemExit("usage: retag-opus.py FILE ALBUM_ARTIST")

    audio = OggOpus(sys.argv[1])
    audio["albumartist"] = [sys.argv[2]]
    audio.save()


if __name__ == "__main__":
    main()
