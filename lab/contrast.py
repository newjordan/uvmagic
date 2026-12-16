"""Compute an image contrast diagnostic, NOT an estimate of source fidelity."""
from pathlib import Path
from PIL import Image, ImageChops, ImageStat
import json


def mad(a, b):
    return ImageStat.Stat(ImageChops.difference(a, b)).mean[0]


def contrast(image):
    w, h = image.size
    horizontal = mad(image.crop((0, 0, w-1, h)), image.crop((1, 0, w, h)))
    vertical = mad(image.crop((0, 0, w, h-1)), image.crop((0, 1, w, h)))
    return (horizontal + vertical)/2


for height in [720, 1080]:
    root = Path('artifacts/wg/measurements') / str(height)
    data = json.loads((root/'timings.json').read_text())
    for i, scene in enumerate(data['scenes'][:-1], 1):
        # Same centre crop in normalized screen space at both resolutions.
        def crop(name):
            with Image.open(root / f'{i}-{name}.png') as image:
                assert image.size == (height*16//9, height)
                return image.convert('L').crop(tuple(n*height//720 for n in (440, 180, 840, 540)))
        a, b, c = map(crop, ('native', 'adaptive', 'control'))
        scene['contrast'] = dict(native=contrast(a), adaptive=contrast(b), control=contrast(c),
                                 change=mad(a, b), drift=mad(a, c))
        print(height, scene['name'], *(round(v, 3) for v in scene['contrast'].values()))
        if i == 1:
            assert mad(a, b) <= mad(a, c) + 1, 'Unexpected change to distant arch'
        elif i in (3, 4, 5):
            assert mad(a, b) > 2 * mad(a, c), 'Missing material response'
    (root/'results.json').write_text(json.dumps(data, indent=2)+'\n')
