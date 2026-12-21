#!/usr/bin/env python3
"""Derive a label-free theme from TEG's "TEG" theme.

The country names of that theme are drawn into each country image (with a
font that looks like italic Comic Sans and some misspellings), and the board
has a logo with a typo in its bottom-left corner. This script:

- erases the dark lettering from every country image, filling it with the
  surrounding colour, and records where each name was (centre and angle) so
  the page can write the names itself, with its own font and spelling;
- covers the logo with the mirrored bottom-right corner of the board;
- writes a teg_theme.xml with the same geometry plus label_x/label_y/
  label_angle per country.

usage: clean-theme.py SOURCE_THEME_DIR OUTPUT_DIR
Needs Pillow. The output is committed, so this only runs when it changes.
"""
import math
import os
import re
import shutil
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageOps

TEXT_DROP = 38      # how much darker than the fill a pixel must be to be text
HALO_DROP = 6       # antialiased border of the letters
EDGE_KEEP = 2       # pixels near the outline are never treated as text


def luminance(p):
    r, g, b = p[:3]
    return 0.299 * r + 0.587 * g + 0.114 * b


def neighbours(x, y, w, h):
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        nx, ny = x + dx, y + dy
        if 0 <= nx < w and 0 <= ny < h:
            yield nx, ny


def clean_country(path_in, path_out):
    im = Image.open(path_in).convert('RGBA')
    w, h = im.size
    px = im.load()
    opaque = {(x, y) for y in range(h) for x in range(w) if px[x, y][3] > 200}
    if not opaque:
        shutil.copy(path_in, path_out)
        return None

    # pixels close to the outline keep their colour (shading of the border)
    edge = set()
    for (x, y) in opaque:
        for nx, ny in neighbours(x, y, w, h):
            if (nx, ny) not in opaque:
                edge.add((x, y))
                break
    for _ in range(EDGE_KEEP - 1):
        edge |= {(nx, ny) for (x, y) in edge for nx, ny in neighbours(x, y, w, h) if (nx, ny) in opaque}

    lums = sorted(luminance(px[p]) for p in opaque)
    fill = lums[len(lums) // 2]
    text = {p for p in opaque - edge if luminance(px[p]) < fill - TEXT_DROP}
    # grow into the antialiased halo of the letters
    for _ in range(2):
        text |= {(nx, ny) for (x, y) in text for nx, ny in neighbours(x, y, w, h)
                 if (nx, ny) in opaque and (nx, ny) not in edge and luminance(px[nx, ny]) < fill - HALO_DROP}

    label = None
    if len(text) > 8:
        # centre and orientation of the lettering (principal axis)
        n = len(text)
        cx = sum(x for x, _ in text) / n
        cy = sum(y for _, y in text) / n
        sxx = sum((x - cx) ** 2 for x, _ in text) / n
        syy = sum((y - cy) ** 2 for _, y in text) / n
        sxy = sum((x - cx) * (y - cy) for x, y in text) / n
        angle = math.degrees(0.5 * math.atan2(2 * sxy, sxx - syy))
        label = (round(cx, 1), round(cy, 1), round(angle, 1))

    # fill the letters from their border inwards with the average of known pixels
    known = opaque - text
    todo = set(text)
    while todo:
        ring = []
        for (x, y) in todo:
            around = [px[n] for n in neighbours(x, y, w, h) if n in known]
            if len(around) >= 2:
                ring.append(((x, y), tuple(sum(c[i] for c in around) // len(around) for i in range(4))))
        if not ring:  # isolated pixels: use the fill colour
            ring = [(p, px[next(iter(known))]) for p in todo]
        for p, colour in ring:
            px[p] = colour
            known.add(p)
            todo.discard(p)

    # soften the filled area a little so it blends with the paper texture
    soft = im.filter(ImageFilter.GaussianBlur(0.8))
    mask = Image.new('L', (w, h), 0)
    mp = mask.load()
    for p in text:
        mp[p] = 255
    mask = mask.filter(ImageFilter.MaxFilter(3))
    im = Image.composite(soft, im, mask)
    im.save(path_out, optimize=True)
    return label


# Hand-picked layout for some countries, where the automatic placement of the
# page (counter in the best spot, horizontal name below) does not look right.
# army_at: the counter's position in the country image; label: "vertical"
# (along the country, below the counter) or "tilted" (the original angle);
# label_at / label_angle: the name's centre (in the country image) and angle.
# The table is easiest to make with the map editor: http://localhost:5173/?editar
# Placed by hand with the map editor (?editar); countries not listed would be placed automatically.
TWEAKS = {
    'Argentina': {'army_at': (40, 44), 'label_at': (24, 43), 'label_angle': -63},
    'Brasil': {'army_at': (52, 39), 'label_at': (52, 54), 'label_angle': 0},
    'Chile': {'army_at': (9, 26), 'label_at': (10, 48), 'label_angle': -90},
    'Colombia': {'army_at': (36, 18), 'label_at': (35, 34), 'label_angle': 0},
    'Peru': {'army_at': (31, 20), 'label_at': (31, 36), 'label_angle': 0},
    'Uruguay': {'army_at': (26, 16), 'label_at': (26, 31), 'label_angle': 0},
    'Mexico': {'army_at': (52, 25), 'label_at': (63, 42), 'label_angle': 0},
    'California': {'army_at': (50, 26), 'label_at': (49, 40), 'label_angle': 0},
    'Orgeon': {'army_at': (55, 44), 'label_at': (55, 60), 'label_angle': 0},
    'Nueva_York': {'army_at': (40, 56), 'label_at': (67, 70), 'label_angle': 0},
    'Alaska': {'army_at': (23, 57), 'label_at': (23, 74), 'label_angle': 0},
    'Yukon': {'army_at': (35, 61), 'label_at': (35, 78), 'label_angle': 0},
    'Canada': {'army_at': (43, 60), 'label_at': (43, 76), 'label_angle': 0},
    'Terranova': {'army_at': (29, 36), 'label_at': (42, 54), 'label_angle': 0},
    'Labrador': {'army_at': (26, 20), 'label_at': (27, 36), 'label_angle': 0},
    'Groenlandia': {'army_at': (62, 31), 'label_at': (63, 46), 'label_angle': 0},
    'Sahara': {'army_at': (42, 30), 'label_at': (42, 46), 'label_angle': 0},
    'Zaire': {'army_at': (40, 16), 'label_at': (39, 32), 'label_angle': 0},
    'Etiopia': {'army_at': (55, 20), 'label_at': (55, 37), 'label_angle': 0},
    'Egipto': {'army_at': (74, 20), 'label_at': (74, 36), 'label_angle': 0},
    'Madagascar': {'army_at': (12, 33), 'label_at': (27, 40), 'label_angle': -68},
    'Sudafrica': {'army_at': (31, 27), 'label_at': (31, 43), 'label_angle': 0},
    'Australia': {'army_at': (53, 36), 'label_at': (53, 51), 'label_angle': 0},
    'Borneo': {'army_at': (14, 25), 'label_at': (17, 41), 'label_angle': 0},
    'Java': {'army_at': (16, 19), 'label_at': (13, 36), 'label_angle': 0},
    'Sumatra': {'army_at': (23, 19), 'label_at': (26, 36), 'label_angle': 0},
    'Espania': {'army_at': (30, 27), 'label_at': (30, 45), 'label_angle': 0},
    'Francia': {'army_at': (40, 37), 'label_at': (40, 54), 'label_angle': 0},
    'Alemania': {'army_at': (35, 45), 'label_at': (36, 62), 'label_angle': 0},
    'Italia': {'army_at': (28, 29), 'label_at': (29, 46), 'label_angle': 0},
    'Polonia': {'army_at': (57, 35), 'label_at': (58, 52), 'label_angle': 0},
    'Rusia': {'army_at': (49, 75), 'label_at': (49, 91), 'label_angle': 0},
    'Suecia': {'army_at': (28, 28), 'label_at': (28, 45), 'label_angle': 0},
    'Gran_Bretana': {'army_at': (40, 55), 'label_at': (30, 45), 'label_angle': -45},
    'Islandia': {'army_at': (32, 32), 'label_at': (32, 48), 'label_angle': 0},
    'Arabia': {'army_at': (41, 26), 'label_at': (40, 43), 'label_angle': 0},
    'Israel': {'army_at': (30, 21), 'label_at': (21, 37), 'label_angle': 0},
    'Turquia': {'army_at': (65, 16), 'label_at': (65, 33), 'label_angle': 0},
    'India': {'army_at': (37, 25), 'label_at': (37, 42), 'label_angle': 0},
    'Malasia': {'army_at': (36, 27), 'label_at': (37, 42), 'label_angle': 0},
    'Iran': {'army_at': (38, 64), 'label_at': (47, 81), 'label_angle': 0},
    'Gobi': {'army_at': (30, 33), 'label_at': (29, 50), 'label_angle': 0},
    'China': {'army_at': (62, 87), 'label_at': (62, 103), 'label_angle': 0},
    'Mongolia': {'army_at': (50, 27), 'label_at': (50, 44), 'label_angle': 0},
    'Siberia': {'army_at': (57, 38), 'label_at': (48, 55), 'label_angle': 0},
    'Aral': {'army_at': (25, 32), 'label_at': (26, 49), 'label_angle': 0},
    'Tartaria': {'army_at': (25, 21), 'label_at': (24, 36), 'label_angle': 0},
    'Tamyr': {'army_at': (23, 18), 'label_at': (23, 34), 'label_angle': 0},
    'Kamtchatka': {'army_at': (27, 18), 'label_at': (27, 34), 'label_angle': 0},
    'Japon': {'army_at': (34, 20), 'label_at': (36, 36), 'label_angle': 0},
}

# Labels of the arrows that leave the board ("A KAMCHATKA"…): box to erase in
# board coordinates, where to write the new label, and the destination country
# (id of the game engine, so the page writes its name in the player's language).
EDGE_LABELS = [
    {'box': (9, 88, 50, 96), 'x': 30, 'y': 92, 'country': 48},     # Kamchatka
    {'box': (815, 57, 841, 64), 'x': 828, 'y': 60, 'country': 10},  # Alaska
    {'box': (33, 344, 64, 352), 'x': 48, 'y': 348, 'country': 22},  # Australia
]


def erase_dark(img, box):
    """Erase lettering (dark, with a light halo) inside box, filling from the surroundings."""
    px = img.load()
    x0, y0, x1, y1 = box
    cells = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    lums = sorted(luminance(px[p]) for p in cells)
    fill = lums[len(lums) // 2]
    # dark letters and the light halo drawn around them
    text = {p for p in cells if luminance(px[p]) < fill - 25 or luminance(px[p]) > fill + 8}
    text |= {(nx, ny) for (x, y) in text for nx, ny in neighbours(x, y, *img.size)
             if x0 <= nx <= x1 and y0 <= ny <= y1 and luminance(px[nx, ny]) < fill - 6}
    known = {p for p in cells if p not in text}
    todo = set(text)
    while todo:
        ring = []
        for (x, y) in todo:
            around = [px[n] for n in neighbours(x, y, *img.size) if n in known or not (x0 <= n[0] <= x1 and y0 <= n[1] <= y1)]
            if len(around) >= 2:
                ring.append(((x, y), tuple(sum(c[i] for c in around) // len(around) for i in range(4))))
        if not ring:
            break
        for p, colour in ring:
            px[p] = colour
            known.add(p)
            todo.discard(p)


def clean_board(path_in, path_out):
    """Cover the logo of the bottom-left corner with the mirrored opposite corner,
    and erase the labels of the edge arrows."""
    board = Image.open(path_in).convert('RGBA')
    for label in EDGE_LABELS:
        erase_dark(board, label['box'])
    w, h = board.size
    mirrored = ImageOps.mirror(board)
    # below the dashed oval line, where the logo is (coordinates of the 860x520 board)
    poly = [(10, 463), (60, 466), (80, 478), (100, 489), (120, 496), (140, 502), (152, 505), (152, 512), (10, 512)]
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).polygon(poly, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(1.5))
    Image.composite(mirrored, board, mask).save(path_out, optimize=True)


def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    xml = open(os.path.join(src, 'teg_theme.xml'), encoding='utf-8').read()

    def country(match):
        tag = match.group(0)
        name = re.search(r'file="([^"]+)"', tag).group(1)
        label = clean_country(os.path.join(src, name), os.path.join(out, name))
        if label:
            x, y, a = label
            tag = tag.replace('file=', f'label_x="{x}" label_y="{y}" label_angle="{a}" file=', 1)
        tweak = TWEAKS.get(re.search(r'name="([^"]+)"', tag).group(1), {})
        if 'army_at' in tweak:
            tag = tag.replace('file=', 'army_at="%d,%d" file=' % tweak['army_at'], 1)
        if 'label' in tweak:
            tag = tag.replace('file=', f'label_style="{tweak["label"]}" file=', 1)
        if 'label_at' in tweak:
            x, y = tweak['label_at']
            tag = tag.replace('file=', f'label_at="{x},{y}" label_rot="{tweak.get("label_angle", 0)}" file=', 1)
        return tag

    xml = re.sub(r'<country\b[^>]*>', country, xml)
    edges = ''.join(f'\t<edge_label x="{e["x"]}" y="{e["y"]}" country="{e["country"]}"/>\n' for e in EDGE_LABELS)
    xml = xml.replace('</teg_theme>', edges + '</teg_theme>')
    board = re.search(r'<map\b[^>]*file="([^"]+)"', xml).group(1)
    clean_board(os.path.join(src, board), os.path.join(out, board))

    # everything else (dice, cards, toolbar…) is copied as is
    for f in os.listdir(src):
        dst = os.path.join(out, f)
        if not os.path.exists(dst) and not re.search(r'\.(c|txt|am|in|build|xml)$', f):
            shutil.copy(os.path.join(src, f), dst)
    with open(os.path.join(out, 'teg_theme.xml'), 'w', encoding='utf-8') as f:
        f.write(xml)
    print(f'theme written to {out}')


if __name__ == '__main__':
    main()
