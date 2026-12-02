"""Contact sheets for a design audit (scripts/design-audit/run.cjs): one image per size and state,
every page side by side, so a missing footer, an uncentred loading or a crowded header shows at a
glance. Needs Pillow. Usage: python3 scripts/design-audit/sheet.py /tmp/audit"""
import glob
import os
import sys

from PIL import Image, ImageDraw

out = sys.argv[1]
for tag, scale, cols in (('m', 0.5, 7), ('t', 0.4, 4), ('d', 0.4, 4)):
    for state in ('loading', 'top'):
        files = sorted(glob.glob(f'{out}/{tag}-*-{state}.png'))
        if not files:
            continue
        first = Image.open(files[0])
        tw, th = int(first.width * scale), int(first.height * scale)
        rows = (len(files) + cols - 1) // cols
        sheet = Image.new('RGB', (cols * (tw + 6), rows * (th + 20)), 'white')
        draw = ImageDraw.Draw(sheet)
        for k, f in enumerate(files):
            x, y = (k % cols) * (tw + 6), (k // cols) * (th + 20)
            sheet.paste(Image.open(f).convert('RGB').resize((tw, th)), (x, y + 16))
            draw.text((x + 2, y + 2), os.path.basename(f)[2:-len(state) - 5], fill='red')
        sheet.save(f'{out}/sheet-{tag}-{state}.png')
        print(f'{out}/sheet-{tag}-{state}.png')
