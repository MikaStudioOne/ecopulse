#!/usr/bin/env python3
"""Monte rendu/demo.mp4 (1920x1080, 30 i/s, anglais, sans son) à partir de l'app filmée sur l'émulateur Android.

Usage : make_demo_video.py DOSSIER SORTIE.mp4 [t1,t2,…]   (avec des instants : PNG de contrôle au lieu de la vidéo)
DOSSIER contient rec/ (écrans de la démo) et and/ (départ et arrivée, position simulée).
Les écrans sont des captures réelles ; seuls les textes, le cadre et le point d'appui sont ajoutés.
"""
import io, subprocess, sys
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

SRC, OUT = Path(sys.argv[1]), sys.argv[2]
ROOT = Path(__file__).resolve().parents[2]
W, H, FPS = 1920, 1080, 30
BG, INK, MUTED, GREEN, TRACK = (242, 240, 233), (27, 31, 25), (87, 95, 84), (36, 88, 58), (213, 209, 196)
PW, PH, PX, TOP, BORDER = 580, 1289, 1190, 70, 12
MAXPAN = PH + TOP + 60 - H

@lru_cache(None)
def font(size, w='Bold'): return ImageFont.truetype(f'/usr/share/fonts/noto/NotoSans-{w}.ttf', size)
@lru_cache(None)
def leaf(size): return Image.open(io.BytesIO(subprocess.check_output(['rsvg-convert', '-w', str(size), ROOT / 'app/public/favicon.svg']))).convert('RGBA')
@lru_cache(160)
def screen(p): return Image.open(SRC / p).convert('RGB').resize((PW, PH), Image.LANCZOS)
def mask(size, r):
    m = Image.new('L', (size[0] * 2, size[1] * 2)); ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] * 2 - 1, size[1] * 2 - 1), r * 2, fill=255); return m.resize(size, Image.LANCZOS)
SM, FM = mask((PW, PH), 46), mask((PW + 2 * BORDER, PH + 2 * BORDER), 58)
ease = lambda t: 0 if t <= 0 else 1 if t >= 1 else t * t * (3 - 2 * t)

def lines(text, f, maxw):
    out = []
    for part in text.split('\n'):
        cur = ''
        for w in part.split():
            if cur and f.getlength(cur + ' ' + w) > maxw: out.append(cur); cur = w
            else: cur = (cur + ' ' + w).strip()
        out.append(cur)
    return out

def balanced(text, f, maxw):
    # Même nombre de lignes, mais sans mot seul à la fin.
    best = lines(text, f, maxw)
    while len(new := lines(text, f, maxw := maxw - 20)) == len(best): best = new
    return best

@lru_cache(None)
def caption(title, sub, note):
    im = Image.new('RGBA', (W, H)); d = ImageDraw.Draw(im); f, g = font(84), font(40, 'Regular')
    tl, sl = balanced(title, f, 920), balanced(sub, g, 880)
    y = (H - len(tl) * 98 - 34 - len(sl) * 58) // 2
    for l in tl: d.text((130, y), l, font=f, fill=INK); y += 98
    y += 34
    for l in sl: d.text((130, y), l, font=g, fill=MUTED); y += 58
    if note: d.text((130, H - 96), note, font=font(26, 'Regular'), fill=MUTED)
    return im

def fade(im, a):
    if a >= 1: return im
    im = im.copy(); im.putalpha(im.getchannel('A').point(lambda v: int(v * a))); return im

# --- scènes avec téléphone : (texte, [(images, durée, cadrage 0 haut … 1 bas, appui)])
one = lambda p: [p]
seq = lambda name, n: [f'rec/{name}_{i:03d}.jpg' for i in range(n)]
DEMO = 'Filmed in the Android app. The trips are made up.'
SIM = 'Filmed on an Android emulator. Position is simulated, past trips are made up.'
PHONE = [
    (('One tap opens the demo.', 'No account needed.', DEMO), [(one('rec/setup_000.jpg'), 3.4, 0, (.769, .194))]),
    (('It guesses your next 7 days.', 'The AI runs on your phone. It starts from your usual week, then learns from your trips.', DEMO), [(one('rec/trips_000.jpg'), 6.2, 0, None)]),
    (('Then it picks one day to act.', 'Leave the car on Tuesday and save 4.6 kg of CO₂ and €3.80.', DEMO), [(one('rec/trips_000.jpg'), 5.6, 0, (.501, .558))]),
    (('It tells you it can be wrong.', 'On 53 drivers it did not know, it was off by 1.2 days a week on average.', DEMO), [(one('rec/know_000.jpg'), 6.5, .35, None)]),
    (('It shows what helps most.', 'Each change comes with the CO₂ it avoids in a year.', DEMO), [(seq('trips_s1', 36), 1.2, .35, None), (['rec/trips_s1_035.jpg'], 4.6, .35, None)]),
    (('Leave home, and it asks.', 'Android sees that you left. One tap is enough.', SIM), [(one('and/a0.png'), 1.4, 0, None), (one('and/b3.png'), 3.6, 0, (.21, .165)), (one('and/d5.png'), 3.4, 0, None)]),
    (('Arrive, and the trip is counted.', 'If you do not usually drive on that day, it tells you.', SIM), [(one('and/c12.png'), 3.4, 0, None), (one('and/counted.png'), 3.4, 1, None)]),
    (('Cheaper fuel, detour included.', 'This station saves €2.91. The 4 km detour adds 0.5 kg of CO₂, and the app says so.', DEMO), [(one('rec/map_000.jpg'), 3, 0, None), (seq('map_s', 30), 1, .6, None), (['rec/map_s_029.jpg'], 3.4, .6, None)]),
    (('You, next to everyone else.', 'CO₂ per person in 218 countries.', DEMO), [(one('rec/world_000.jpg'), 4.4, 0, None)]),
    (('A 2030 forecast, with its margin.', 'France is at 3.8 t per person today. The AI expects 3.7 t, probably between 2.9 and 4.6 t.', DEMO), [(seq('world_s', 36), 1.2, 0, None), (['rec/world_s_035.jpg'], 4.8, 0, None)]),
    (('Threatened animals near you.', 'From public sightings recorded around your home.', DEMO), [(one('rec/nature_000.jpg'), 4.4, 0, None)]),
]

def intro(t):
    im = Image.new('RGB', (W, H), BG); f = font(92)
    for i, (txt, col, at) in enumerate([('When you see your CO₂,\nthe driving is already done.', INK, 0), ('EcoPulse tells you before.', GREEN, 2.2)]):
        lay = Image.new('RGBA', (W, H)); ImageDraw.Draw(lay).multiline_text((130, 330 + i * 290), txt, font=f, fill=col, spacing=14)
        lay = fade(lay, ease((t - at) / .4) if at else 1); im.paste(lay, (0, 0), lay)
    return im

def results(t):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    d.text((130, 110), 'Tested on 53 drivers the AI had never seen.', font=font(76), fill=INK)
    d.text((130, 222), 'Average error on the number of car days in a week. Shorter is better.', font=font(38, 'Regular'), fill=MUTED)
    for i, (n, v, c) in enumerate([('Same as last week', 1.48, (150, 158, 143)), ('Your usual weekday', 1.28, (150, 158, 143)), ('EcoPulse', 1.25, GREEN)]):
        y = 350 + i * 130; w = int(1000 * v / 1.48 * ease((t - .3 - i * .25) / .7))
        d.text((130, y + 8), n, font=font(42, 'Bold' if i == 2 else 'Regular'), fill=INK)
        if w > 24: d.rounded_rectangle((590, y, 590 + w, y + 74), 10, fill=c)
        if t > 1 + i * .25: d.text((590 + w + 24, y + 6), f'{v:.2f} days', font=font(42), fill=INK)
    for i, l in enumerate(['The gain over your usual weekday is small: 3%.', 'It learned from cars in one US city, so it may fit other places less well.']):
        d.text((130, 800 + i * 62), l, font=font(40, 'Regular'), fill=MUTED)
    return im

def outro(t):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im); l = leaf(150); im.paste(l, (130, 230), l)
    d.text((320, 232), 'EcoPulse', font=font(104), fill=INK)
    d.text((130, 450), 'Know your next car days before you drive them.', font=font(62), fill=GREEN)
    d.text((130, 560), 'In your browser and on Android. Your trips stay on your device.', font=font(40, 'Regular'), fill=INK)
    for i, s in enumerate(['AI for Humanity 2026, Sustainability track.', 'A student chose the problem, the features and the rules. AI coding agents wrote the code.',
                           'Data: Vehicle Energy Dataset, Our World in Data, © OpenStreetMap contributors, OpenFreeMap, data.economie.gouv.fr, GBIF, IUCN.',
                           'Car photos: Wikimedia Commons, authors and licences listed in the app.']):
        d.text((130, 770 + i * 48), s, font=font(28, 'Regular'), fill=MUTED)
    return im

def phone(im, scr, pan, press):
    y = int(TOP - pan * MAXPAN)
    im.paste((27, 31, 25), (PX - BORDER, y - BORDER), FM)
    if press:
        (fx, fy), k = press; scr = scr.convert('RGBA'); o = Image.new('RGBA', scr.size); r = 20 + 18 * k
        ImageDraw.Draw(o).ellipse((fx * PW - r, fy * PH - r, fx * PW + r, fy * PH + r), fill=(255, 253, 248, 50), outline=(27, 31, 25, 255), width=4); scr = Image.alpha_composite(scr, o).convert('RGB')
    im.paste(scr, (PX, y), SM)

# --- déroulé
steps, t0 = [], 0.0
def add(d, **k):
    global t0
    steps.append(dict(k, start=t0, end=t0 + d)); t0 += d
add(5, full=intro)
for ci, (cap, segs) in enumerate(PHONE):
    for si, (imgs, d, pan, tap) in enumerate(segs): add(d, cap=cap, first=si == 0, imgs=imgs, pan=pan, tap=tap)
add(8.5, full=results); add(6, full=outro)
TOTAL = t0

def frame(t):
    i = next((k for k, s in enumerate(steps) if t < s['end']), len(steps) - 1); s = steps[i]; prev = steps[i - 1] if i else None; u = t - s['start']
    if 'full' in s:
        im = s['full'](u)
    else:
        im = Image.new('RGB', (W, H), BG); n = len(s['imgs'])
        scr = screen(s['imgs'][min(n - 1, int(u * FPS + .01))]); before = prev and prev.get('imgs')
        if before and u < .2 and n == 1 and before[-1] != s['imgs'][0]: scr = Image.blend(screen(before[-1]), scr, ease((u + 1 / FPS) / .2))
        p0 = prev['pan'] if before else s['pan']; pan = p0 + (s['pan'] - p0) * ease(u / .7)
        left = s['end'] - t; press = (s['tap'], 1 - left / .45) if s['tap'] and left < .45 else None
        phone(im, scr, pan, press)
        c0 = next(x['start'] for x in steps if x.get('cap') == s['cap']); c = fade(caption(*s['cap']), ease((t - c0) / .3) if before else 1); im.paste(c, (0, 0), c)
    if prev and u < .35 and ('full' in s or 'full' in prev): im = Image.blend(frame(s['start'] - 1 / FPS), im, ease(u / .35))
    return im

if len(sys.argv) > 3:
    for x in sys.argv[3].split(','): frame(float(x)).save(f'{OUT}_{float(x):05.1f}.png')
    print('durée', round(TOTAL, 1), [(round(s['start'], 1), (s.get('cap') or [s.get('full').__name__])[0]) for s in steps]); sys.exit()
ff = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
                       '-vf', 'scale=out_color_matrix=bt709', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT], stdin=subprocess.PIPE)
last, key = None, None
for k in range(round(TOTAL * FPS)):
    t = k / FPS; s = next(x for x in steps if t < x['end']); u = t - s['start']
    still = u > .8 and len(s.get('imgs', '..')) == 1 and s['end'] - t > .5   # rien ne bouge : même image
    if not (still and key == s['start']): last = frame(t).tobytes()
    key = s['start'] if still else None; ff.stdin.write(last)
ff.stdin.close(); sys.exit(ff.wait())
