"""Make the Apple Watch app's copies of the exercise drawings.

watchOS can't open WebP, on a Watch or in its simulator, so every drawing was the dumbbell there until 2.5.
This writes each frontend/public/exercise-images-512/<key>.webp as a 220px PNG (what the details screen draws,
110pt at 2x) in frontend/ios/App/HuddleWatch/exercise-images/, which only the Watch app carries.

Run it after adding or redrawing a drawing. Each PNG names the file it was made from ("Source", the start of its
SHA-256), so frontend/src/utils/watchDrawings.test.js fails when one is missing or out of date.

Usage (from the repo root):  python scripts/watch-exercise-images.py
Needs Pillow (pip install pillow).
"""

import hashlib
import io
import os

from PIL import Image
from PIL.PngImagePlugin import PngInfo

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(REPO, 'frontend', 'public', 'exercise-images-512')
OUT = os.path.join(REPO, 'frontend', 'ios', 'App', 'HuddleWatch', 'exercise-images')
SIZE = 220


def main():
    os.makedirs(OUT, exist_ok=True)
    keys = sorted(os.path.splitext(f)[0] for f in os.listdir(SRC) if f.endswith('.webp'))
    for name in os.listdir(OUT):
        if os.path.splitext(name)[0] not in keys:
            os.remove(os.path.join(OUT, name))

    total = 0
    for key in keys:
        with open(os.path.join(SRC, f'{key}.webp'), 'rb') as f:
            source = f.read()
        info = PngInfo()
        info.add_text('Source', hashlib.sha256(source).hexdigest()[:16])
        drawing = Image.open(io.BytesIO(source)).convert('RGBA').resize((SIZE, SIZE), Image.Resampling.LANCZOS)
        # 256 colours with their transparency: a fifth of the size, and these flat drawings look the same.
        out = os.path.join(OUT, f'{key}.png')
        drawing.quantize(256, Image.Quantize.FASTOCTREE).save(out, 'PNG', optimize=True, pnginfo=info)
        total += os.path.getsize(out)
    print(f'{len(keys)} drawings, {total / 1e6:.1f} MB, in {os.path.relpath(OUT, REPO)}')


if __name__ == '__main__':
    main()
