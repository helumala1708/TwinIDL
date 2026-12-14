"""Renders the theme pictures used by the theme picker from the real rooms."""
import os, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__)); R = os.path.dirname(H)
subprocess.run([sys.executable, H + '/room_sheet.py', 'rebel,noir,muse,bloom,dream', '{"empty":true,"cam":[0.5,1.55,4.6]}'], check=True)
from PIL import Image
for t in ('rebel', 'noir', 'muse', 'bloom', 'dream'):
    Image.open(f'{R}/phase2-output/rooms/{t}.png').convert('RGB').resize((480, 270), Image.LANCZOS).save(f'{R}/desktop/src/renderer/previews/{t}.jpg', quality=86)
