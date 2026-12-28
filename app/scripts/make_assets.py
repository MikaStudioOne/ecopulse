#!/usr/bin/env python3
"""Génère l'icône et les écrans de démarrage Android d'EcoPulse (Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import math

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / 'android' / 'app' / 'src' / 'main' / 'res'
GREEN = (36, 88, 58, 255)
CREAM = (244, 242, 236, 255)
INK = (27, 31, 25, 255)

def bezier(p0, p1, p2, p3, n=28):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1-t)**3*p0[0] + 3*(1-t)**2*t*p1[0] + 3*(1-t)*t*t*p2[0] + t**3*p3[0]
        y = (1-t)**3*p0[1] + 3*(1-t)**2*t*p1[1] + 3*(1-t)*t*t*p2[1] + t**3*p3[1]
        pts.append((x, y))
    return pts

def draw_mark(draw, cx, cy, s, fg, bg_for_vein=None):
    # feuille stylisée : deux courbes de Bézier
    p0 = (cx - 0.50*s, cy + 0.44*s)
    tip = (cx + 0.48*s, cy - 0.46*s)
    a = bezier(p0, (cx - 0.48*s, cy - 0.34*s), (cx + 0.06*s, cy - 0.46*s), tip)
    b = bezier(tip, (cx + 0.47*s, cy + 0.36*s), (cx + 0.06*s, cy + 0.46*s), p0)
    draw.polygon(a + b, fill=fg)
    if bg_for_vein is not None:
        # nervure en creux
        vein = bezier((cx - 0.50*s, cy + 0.44*s), (cx - 0.28*s, cy + 0.16*s), (cx - 0.02*s, cy - 0.06*s), (cx + 0.18*s, cy - 0.20*s))
        draw.line(vein, fill=bg_for_vein, width=max(2, int(s * 0.085)), joint='curve')

def rounded_icon(size, round_full=False):
    ss = 4
    S = size * ss
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    radius = S // 2 if round_full else int(S * 0.22)
    d.rounded_rectangle((0, 0, S - 1, S - 1), radius=radius, fill=GREEN)
    draw_mark(d, S * 0.5, S * 0.5, S * 0.56, CREAM, GREEN)
    return img.resize((size, size), Image.LANCZOS)

def foreground(size):
    ss = 4
    S = size * ss
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    draw_mark(d, S * 0.5, S * 0.5, S * 0.40, CREAM, None)
    return img.resize((size, size), Image.LANCZOS)

def splash(w, h):
    ss = 2
    W, H = w * ss, h * ss
    img = Image.new('RGB', (W, H), (36, 88, 58))
    d = ImageDraw.Draw(img)
    mark = int(min(W, H) * 0.22)
    cx, cy = W // 2, H // 2 - int(mark * 0.35)
    draw_mark(d, cx, cy, mark, CREAM, None)
    try:
        font = ImageFont.truetype('/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', int(mark * 0.38))
    except Exception:
        font = ImageFont.load_default()
    text = 'EcoPulse'
    bbox = d.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    d.text((cx - tw / 2, cy + mark * 0.72), text, fill=CREAM, font=font)
    return img.resize((w, h), Image.LANCZOS)

DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in DENS.items():
    icon = int(48 * k)
    rounded_icon(icon, False).save(RES / f'mipmap-{name}' / 'ic_launcher.png')
    rounded_icon(icon, True).save(RES / f'mipmap-{name}' / 'ic_launcher_round.png')
    foreground(int(108 * k)).save(RES / f'mipmap-{name}' / 'ic_launcher_foreground.png')

# Splash Capacitor (portrait et paysage)
for name, k in DENS.items():
    pw, ph = int(320 * k), int(480 * k)
    splash(pw, ph).save(RES / f'drawable-port-{name}' / 'splash.png')
    splash(ph, pw).save(RES / f'drawable-land-{name}' / 'splash.png')
splash(480, 320).save(RES / 'drawable' / 'splash.png')

# Icône 1024 pour le README / journal
rounded_icon(1024, False).save(ROOT.parent / 'rendu' / 'icone_ecopulse.png')
print('assets générés')
