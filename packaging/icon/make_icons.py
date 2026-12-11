# Draws the app icon (green = read, red = write, "TF") and saves PNG, Windows .ico and macOS .icns.
# Run: python3 packaging/icon/make_icons.py   (needs Pillow)
import os
from PIL import Image, ImageDraw, ImageFont
here = os.path.dirname(os.path.abspath(__file__))
S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
mask = Image.new('L', (S, S), 0); ImageDraw.Draw(mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=210, fill=255)
art = Image.new('RGBA', (S, S)); d = ImageDraw.Draw(art)
d.polygon([(0, 0), (S, 0), (0, S)], fill=(22, 163, 74, 255))      # read
d.polygon([(S, 0), (S, S), (0, S)], fill=(220, 38, 38, 255))      # write
d.line([(S, 0), (0, S)], fill=(17, 24, 39, 255), width=34)
font = None
for f in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/Library/Fonts/Arial Bold.ttf', 'C:/Windows/Fonts/arialbd.ttf']:
    if os.path.exists(f): font = ImageFont.truetype(f, 430); break
font = font or ImageFont.load_default()
box = d.textbbox((0, 0), 'TF', font=font); w, h = box[2] - box[0], box[3] - box[1]
d.rounded_rectangle([S/2 - w/2 - 70, S/2 - h/2 - 80, S/2 + w/2 + 70, S/2 + h/2 + 70], radius=90, fill=(17, 24, 39, 235))
d.text((S/2 - w/2 - box[0], S/2 - h/2 - box[1] - 6), 'TF', font=font, fill=(255, 255, 255, 255))
img.paste(art, (0, 0), mask)
img.save(os.path.join(here, 'icon.png'))
img.save(os.path.join(here, 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
img.save(os.path.join(here, 'AppIcon.icns'))
print('icons written')
