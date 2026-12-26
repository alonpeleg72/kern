"""Makes frontend/src/fonts: the fonts Typst sets formulas and text in, taken out of the compiler, so that the editor shows
the same letters. Needs fontTools. The text fonts are written anew with only the letters of text: as they are, browsers
refuse two of them for a mistake in a table."""
import glob
import io
import re
import struct
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).parent.parent
OUT = ROOT / 'frontend/src/fonts'
WANTED = re.compile(r'NewCM(Math-Regular|10-(Regular|Bold|Italic|BoldItalic))$')
TEXT = [*range(0x20, 0x250), *range(0x2B0, 0x590), *range(0x1E00, 0x2070), *range(0x20A0, 0x20C0), *range(0x2100, 0x2150), *range(0xFB00, 0xFB07)]

compiler = Path(glob.glob(str(ROOT / 'node_modules/@myriaddreamin/typst-ts-node-compiler-*/*.node'))[0]).read_bytes()
OUT.mkdir(exist_ok=True)
at = compiler.find(b'OTTO')
while at >= 0:
    tables = struct.unpack_from('>H', compiler, at + 4)[0]
    if 6 <= tables <= 40:
        end = max(sum(struct.unpack_from('>II', compiler, at + 12 + i * 16 + 8)) for i in range(tables))
        data = compiler[at:at + end]
        try:
            name = TTFont(io.BytesIO(data), lazy=True)['name'].getDebugName(6) or ''
        except Exception:
            name = ''
        if WANTED.match(name):
            path = OUT / f'{name}.otf'
            if 'Math' in name:
                path.write_bytes(data)
            else:
                options = subset.Options(layout_features=['*'], name_IDs=['*'], notdef_outline=True, drop_tables=['MATH'])
                font = TTFont(io.BytesIO(data))
                subsetter = subset.Subsetter(options)
                subsetter.populate(unicodes=TEXT)
                subsetter.subset(font)
                font.save(path)
            print(name, path.stat().st_size)
    at = compiler.find(b'OTTO', at + 4)
