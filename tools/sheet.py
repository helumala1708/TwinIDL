"""Contact sheet: python sheet.py out.png cols img[=label] ..."""
import sys
from PIL import Image, ImageDraw
out, cols = sys.argv[1], int(sys.argv[2])
items = [a.split('=') for a in sys.argv[3:]]
ims = [Image.open(i[0]).convert('RGB') for i in items]; w, h = ims[0].size
S = Image.new('RGB', (cols * w, -(-len(ims) // cols) * (h + 18)), 'white'); dr = ImageDraw.Draw(S)
for k, (im, it) in enumerate(zip(ims, items)):
    x, y = k % cols * w, k // cols * (h + 18); S.paste(im.resize((w, h)), (x, y + 18)); dr.text((x + 4, y + 3), it[1] if len(it) > 1 else '', fill='black')
S.save(out)
