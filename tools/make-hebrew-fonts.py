"""Makes assets/fonts: open Hebrew fonts, plus the italics they lack.

Hebrew fonts rarely have an italic, and Typst does not slant upright ones, so italic Hebrew would
look like normal text. This writes slanted copies into the same font family; Typst then finds them
by itself.   Usage: python tools/make-hebrew-fonts.py <folder of @expo-google-fonts packages>
Needs: pip install fonttools. Only for changing the fonts; the results are in the repository.
"""
import math
import shutil
import sys
from pathlib import Path

from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont

FONTS = {'david-libre': 'DavidLibre', 'frank-ruhl-libre': 'FrankRuhlLibre', 'miriam-libre': 'MiriamLibre', 'heebo': 'Heebo'}
SLANT = 11  # degrees
OUT = Path(__file__).parent.parent / 'assets' / 'fonts'


def anchors(value, seen):
    """Every GPOS anchor, wherever it is nested (they place niqqud on letters)."""
    if id(value) in seen:
        return
    seen.add(id(value))
    if type(value).__name__ == 'Anchor':
        yield value
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from anchors(item, seen)
    elif hasattr(value, '__dict__'):
        for item in list(vars(value).values()):
            yield from anchors(item, seen)


def slant(source: Path, target: Path, bold: bool):
    font = TTFont(source, lazy=False)
    font.ensureDecompiled()
    tangent = math.tan(math.radians(SLANT))
    glyphs = font.getGlyphSet()
    slanted = {}
    for name in font.getGlyphOrder():
        outline = DecomposingRecordingPen(glyphs)
        glyphs[name].draw(outline)
        pen = TTGlyphPen(None)
        outline.replay(TransformPen(pen, (1, 0, tangent, 1, 0, 0)))
        slanted[name] = pen.glyph()
    for name, glyph in slanted.items():
        font['glyf'][name] = glyph
        glyph.recalcBounds(font['glyf'])
        font['hmtx'][name] = (font['hmtx'][name][0], getattr(glyph, 'xMin', 0))
    if 'GPOS' in font:
        for anchor in anchors(font['GPOS'].table, set()):
            anchor.XCoordinate += round(anchor.YCoordinate * tangent)
    for table in ('fpgm', 'prep', 'cvt ', 'DSIG', 'hdmx', 'VDMX', 'LTSH'):  # hinting for the old outlines
        if table in font:
            del font[table]
    font['post'].italicAngle = -SLANT
    font['OS/2'].fsSelection = font['OS/2'].fsSelection & ~0b1000000 | 1
    font['head'].macStyle |= 2
    names = font['name']
    family = names.getDebugName(1)
    style = 'Bold Italic' if bold else 'Italic'
    for record in list(names.names):
        text = {2: style, 3: f'{family} {style}; slanted for Kern', 4: f'{family} {style}', 6: f'{family} {style}'.replace(' ', '')}.get(record.nameID)
        if text:
            record.string = text
    font.save(target)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for package, name in FONTS.items():
        folder = Path(sys.argv[1]) / package
        for weight, style in (('400Regular', 'Regular'), ('700Bold', 'Bold')):
            source = next((folder / weight).glob('*.ttf'))
            shutil.copyfile(source, OUT / f'{name}-{style}.ttf')
            slant(source, OUT / f'{name}-{"BoldItalic" if style == "Bold" else "Italic"}.ttf', style == 'Bold')
        shutil.copyfile(folder / 'LICENSE_FONT', OUT / f'{name}-LICENSE.txt')
