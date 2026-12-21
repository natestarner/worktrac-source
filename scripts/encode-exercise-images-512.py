"""Re-encode the big exercise drawings for the player (Duet loop 4).

Reads the 512px exports in ../huddle-exercise-thumbnails/final/512/ (READ ONLY: nothing there is
written, moved or deleted) and writes each one as WebP q80, alpha q80 to
frontend/public/exercise-images-512/<key>.webp. As exported the set is ~15 MB; re-encoded, ~9 MB.

The small set (frontend/public/exercise-images/, 168px) is untouched: it is byte-identical to
final/168 and every list keeps drawing it. Only the player's big picture reads this set, and it
falls back to the small one, then the dumbbell, through the <img>'s onError (ExerciseThumb).

Rerunnable: it rewrites every file. Keys must match the small set's, so a key in one and not the
other is reported and the script exits non-zero.

Usage (from the repo root):  python scripts/encode-exercise-images-512.py [path-to-final-512]
Needs Pillow (pip install pillow).
"""

import io
import os
import sys

from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_SRC = os.path.join(REPO, '..', 'huddle-exercise-thumbnails', 'final', '512')
SMALL = os.path.join(REPO, 'frontend', 'public', 'exercise-images')
OUT = os.path.join(REPO, 'frontend', 'public', 'exercise-images-512')


def keys(folder):
    return {os.path.splitext(f)[0] for f in os.listdir(folder) if f.endswith(('.webp', '.png'))}


def main():
    src = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SRC)
    if not os.path.isdir(src):
        sys.exit(f'No folder at {src}')

    big, small = keys(src), keys(SMALL)
    if big != small:
        print('Keys differ from frontend/public/exercise-images:')
        for k in sorted(big - small):
            print('  only in 512:', k)
        for k in sorted(small - big):
            print('  only in 168:', k)
        sys.exit(1)

    os.makedirs(OUT, exist_ok=True)
    total = 0
    names = sorted(f for f in os.listdir(src) if f.endswith(('.webp', '.png')))
    for name in names:
        with Image.open(os.path.join(src, name)) as im:
            buf = io.BytesIO()
            im.save(buf, 'WEBP', quality=80, alpha_quality=80, method=6)
        out = os.path.join(OUT, os.path.splitext(name)[0] + '.webp')
        with open(out, 'wb') as f:
            f.write(buf.getvalue())
        total += buf.tell()
    print(f'{len(names)} drawings, {total / 1e6:.1f} MB, in {os.path.relpath(OUT, REPO)}')


if __name__ == '__main__':
    main()
