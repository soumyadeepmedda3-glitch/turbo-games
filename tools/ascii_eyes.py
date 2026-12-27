#!/usr/bin/env python3
"""
ascii_eyes.py  -  Turbo Games animated ASCII-eyes background generator.

Python eyes ke draw kore, tarpor sob frame ke colored ASCII te convert kore
public/eyes-data.js file e save kore. Website (public/eyes-bg.js) oi data
canvas e play kore: eyes blink kore + left/right dekhe + mouse follow kore.

Run:
    pip install pillow numpy
    python tools/ascii_eyes.py                 # public/eyes-data.js banabe
    python tools/ascii_eyes.py --preview       # + tools/preview.png (ASCII dekhar jonno)
    python tools/ascii_eyes.py --cols 200 --rows 53   # aro detail (file boro hobe)
"""
import argparse, base64, json, math, os
import numpy as np
from PIL import Image, ImageFilter, ImageDraw, ImageFont

W, H = 1500, 800                      # internal drawing size
RAMP = " .,:;+=itfLCG08@"             # 16 levels: dark -> bright
GAZE_STEPS = 9                        # -1 .. +1 (left .. right)
BLINK_LEVELS = (0.35, 0.72, 1.0)      # how closed the lids are

YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)


def aa(d, w=1.6):
    """soft edge from a signed distance (positive = inside)"""
    return np.clip(0.5 + d / w, 0, 1)


def mix(base, col, alpha):
    return base * (1 - alpha[..., None]) + np.array(col, np.float32) * alpha[..., None]


def blend(img, col, alpha):
    img[:] = mix(img, col, alpha)


def make_skin(rng):
    skin = np.empty((H, W, 3), np.float32)
    skin[:] = (216, 170, 128)
    g = 1.0 - 0.16 * ((YY / H - 0.5) * 2) ** 2
    g *= 1.0 - 0.28 * ((XX / W - 0.5) * 2) ** 4
    g *= 1.0 + 0.12 * np.exp(-((XX - W / 2) / 80) ** 2)          # nose bridge light
    noise = rng.normal(0, 1, (H, W)).astype(np.float32)
    noise = np.asarray(Image.fromarray(((noise * 40) + 128).clip(0, 255).astype(np.uint8))
                       .filter(ImageFilter.GaussianBlur(2.2)), np.float32)
    g *= 1.0 + (noise - 128) / 128 * 0.07                          # smooth skin
    return skin * g[..., None]


def lid_top(tv, side, cx, cy, a, hu, hl, blink):
    """scalar version of the upper-lid curve (used for lashes / wing)"""
    tc = max(-1.0, min(1.0, tv)); s = (1 - tc * tc) ** 0.75; off = side * tv * 22
    bot = cy + hl * s + off; top_open = cy - hu * s + off
    return top_open + blink * ((bot - 3) - top_open)


def draw_lashes(cx, cy, side, blink, a, hu, hl):
    SS = 2
    m = Image.new("L", (W * SS, H * SS), 0); dr = ImageDraw.Draw(m)
    r = np.random.default_rng(int(cx) % 97)
    n = 54
    for i in range(n):
        tv = -0.95 + 1.93 * i / (n - 1)
        bx, by = cx + a * tv, lid_top(tv, side, cx, cy, a, hu, hl, blink)
        outer = max(0.0, -side * tv)
        ang = 0.12 + 0.80 * outer ** 1.1
        L = (22 + 34 * (0.30 + 0.70 * outer ** 0.8)) * (0.85 + 0.3 * r.random())
        up = np.array([-side * math.sin(ang), -math.cos(ang)])
        down = np.array([-side * 0.30, 0.95])
        v = up * (1 - blink) + down * blink; v /= np.linalg.norm(v)
        curl = np.array([-side * 0.55, -0.55]) * (1 - blink) + np.array([-side * 0.15, 0.35]) * blink
        pts = [np.array([bx, by]) + v * L * (k / 7) + curl * L * 0.42 * (k / 7) ** 2 for k in range(8)]
        for k in range(7):
            w = max(1, int(round((4.6 * (1 - k / 7) + 0.9) * SS)))
            dr.line([tuple(pts[k] * SS), tuple(pts[k + 1] * SS)], fill=255, width=w)
    # lower lashes (short, sparse)
    for i in range(26):
        tv = -0.75 + 1.5 * i / 25
        tc = max(-1, min(1, tv)); s = (1 - tc * tc) ** 0.75
        bx, by = cx + a * tv, cy + hl * s + side * tv * 22
        L = 9 + 9 * r.random()
        dr.line([(bx * SS, by * SS), ((bx + (-side) * 4 * (tv > 0) * 0 + (-side) * 3) * SS, (by + L) * SS)], fill=150, width=2 * SS)
    # winged liner
    t1 = -side * 0.55
    p1 = (cx + a * t1, lid_top(t1, side, cx, cy, a, hu, hl, blink) - 7)
    tip = (cx - side * (a + 52), cy - 22 - 30 + blink * 22)
    corner = (cx - side * a, cy - 22 + 7)
    p4 = (cx + a * t1, lid_top(t1, side, cx, cy, a, hu, hl, blink) + 3)
    dr.polygon([(x * SS, y * SS) for x, y in (p1, tip, corner, p4)], fill=255)
    m = m.resize((W, H), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(0.8))
    return np.asarray(m, np.float32) / 255.0


def draw_eye(img, cx, cy, side, gaze, blink, a=300, hu=118, hl=84):
    """side = +1 for the eye on the left of the face (inner corner on right), -1 for right eye"""
    t = (XX - cx) / a
    tc = np.clip(t, -1, 1)
    s = (1 - tc ** 2) ** 0.75
    off = side * t * 22                                   # outer corner lifted (cat-eye)
    bot = cy + hl * s + off
    top_open = cy - hu * s + off
    top = top_open + blink * ((bot - 3) - top_open)
    inx = aa((1 - np.abs(t)) * a * 0.6, 2.0)
    d_top, d_bot = YY - top, bot - YY
    inside = aa(d_top) * aa(d_bot) * inx

    # --- eyeball ---
    shade = 0.45 + 0.55 * np.clip(d_top / 56.0, 0, 1)
    ball = np.empty((H, W, 3), np.float32); ball[:] = (226, 233, 238)
    ball *= (1 - 0.45 * tc ** 2)[..., None]
    inner = np.clip(side * t, 0, 1) ** 5
    ball = mix(ball, (212, 120, 112), inner * 0.6)

    ix, iy, R = cx + gaze * a * 0.40, cy + 4, 106.0
    dx = (XX - ix) * (1 + 0.18 * abs(gaze)); dy = YY - iy
    d = np.sqrt(dx * dx + dy * dy); ang = np.arctan2(dy, dx)
    rr = np.clip(d / R, 0, 1)
    tex = 0.5 + 0.5 * np.sin(ang * 31) * np.cos(ang * 7 + d * 0.06)
    tex2 = 0.5 + 0.5 * np.sin(ang * 13 + d * 0.11)
    c_in, c_out = np.array([214, 160, 72], np.float32), np.array([96, 58, 30], np.float32)   # golden hazel -> brown
    mixk = np.clip(rr[..., None] * 1.15, 0, 1) ** 0.9
    iris = c_in * (1 - mixk) + c_out * mixk
    iris *= (0.62 + 0.62 * tex * (0.7 + 0.3 * tex2))[..., None]
    iris = mix(iris, (80, 120, 70), np.exp(-((rr - 0.5) / 0.12) ** 2) * 0.22 * tex)    # faint green ring
    limbal = 1 - 0.85 * np.clip((rr - 0.74) / 0.26, 0, 1) ** 1.2
    iris *= limbal[..., None]
    iris *= (1 - aa(41 - d, 2.5))[..., None]              # pupil
    iris_mask = aa(R - d, 2.2)
    ball = ball * (1 - iris_mask[..., None]) + iris * iris_mask[..., None]
    ball *= (0.55 + 0.45 * shade)[..., None]
    # window-shaped catchlight + small secondary
    wx, wy = ix - 36, iy - 34
    win = aa(21 - ((np.abs(XX - wx) ** 3 + np.abs(YY - wy) ** 3) ** (1 / 3)), 9) * 0.95
    hl2 = np.exp(-((XX - (ix + 38)) ** 2 + (YY - (iy + 36)) ** 2) / (2 * 6.5 ** 2)) * 0.55
    ball = ball + 255 * (win + hl2)[..., None]
    img[:] = img * (1 - inside[..., None]) + np.clip(ball, 0, 255) * inside[..., None]

    # --- lid skin: soft rose-bronze eyeshadow + brow-bone highlight ---
    s2 = (1 - tc ** 2) ** 0.6
    yc = (cy - (hu + 66) * s2 + off) + blink * (66 * s2 * 0.78)
    lidzone = aa(YY - yc, 14) * aa(top - YY, 6) * inx * (1 - inside)
    img[:] = mix(img, (176, 108, 92), lidzone * 0.50)
    bone = np.exp(-((YY - (yc - 46)) / 26) ** 2) * np.clip((1.2 - np.abs(t)) / 0.4, 0, 1)
    img[:] = img + 20 * bone[..., None]
    ue = np.exp(-((YY - (bot + 36)) / 30) ** 2) * np.clip((1.3 - np.abs(t)) / 0.5, 0, 1) * 0.16
    img[:] = mix(img, (110, 70, 52), ue * (1 - inside))
    crease = np.exp(-((YY - yc) / 5.0) ** 2) * inx * 0.45
    img[:] = mix(img, (110, 66, 48), crease * (1 - inside))

    # --- liner + lashes + wing ---
    liner = aa(YY - (top - 15 * (0.35 + 0.65 * s))) * aa((top + 3) - YY) * aa((1.0 - np.abs(t)) * a * 0.6, 2)
    img[:] = mix(img, (20, 12, 10), liner * 0.97)
    low = aa(YY - (bot - 2)) * aa((bot + 4) - YY) * inx
    img[:] = mix(img, (100, 60, 48), low * 0.55)
    lm = draw_lashes(cx, cy, side, blink, a, hu, hl)
    img[:] = mix(img, (18, 10, 9), lm * 0.95)

    # --- eyebrow: thin, arched, tapered tail ---
    u = -side * t                                              # + = towards outer end
    yb = cy - 268 - 40 * np.exp(-((u - 0.30) / 0.55) ** 2) + 64 * np.clip(u - 0.5, 0, 1.3) ** 2 \
         + 22 * np.clip(-u - 0.6, 0, 1.3) ** 2 + blink * 8
    th = 5 + 27 * np.clip((1.25 - u) / 1.9, 0, 1) ** 0.9 * np.clip((u + 1.0) / 0.45, 0, 1) ** 0.6
    hair = 0.72 + 0.28 * np.sin(XX * 0.85 + YY * 0.35 + side * 3)
    bm = aa(th / 2 - np.abs(YY - yb), 4.5) * ((u > -1.0) & (u < 1.12))
    brow = np.empty((H, W, 3), np.float32); brow[:] = (58, 36, 26); brow *= hair[..., None]
    img[:] = img * (1 - (bm * 0.9)[..., None]) + brow * (bm * 0.9)[..., None]


def render(gaze, blink, rng_seed=7):
    rng = np.random.default_rng(rng_seed)              # same skin every frame
    img = make_skin(rng)
    shift = gaze * 16                                   # tiny head parallax
    draw_eye(img, 385 + shift, 450, +1, gaze, blink)
    draw_eye(img, 1115 + shift, 450, -1, gaze, blink)
    bd = np.exp(-(((XX - (W / 2 + shift)) ** 2 + (YY - 262) ** 2) / (2 * 11.0 ** 2)) ** 1.6)   # bindi
    blend(img, (186, 28, 32), np.clip(bd, 0, 1) * 0.95)
    pil = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9))
    return np.asarray(pil, np.float32)


def to_cells(frame, cols, rows):
    small = np.asarray(Image.fromarray(frame.astype(np.uint8))
                       .resize((cols, rows), Image.Resampling.BOX), np.float32)
    lum = small @ np.array([0.299, 0.587, 0.114], np.float32)
    ln = np.clip((lum - 60) / (240 - 60), 0, 1) ** 1.35
    level = np.rint(ln * 15).astype(np.uint8)
    chroma = small / np.maximum(small.max(axis=2, keepdims=True), 1) * 255   # colour w/o brightness
    return level, chroma


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cols", type=int, default=200)
    ap.add_argument("--rows", type=int, default=53)
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "public", "eyes-data.js"))
    ap.add_argument("--preview", action="store_true")
    a = ap.parse_args()

    gazes = [-1 + 2 * i / (GAZE_STEPS - 1) for i in range(GAZE_STEPS)]
    jobs = [(g, 0.0) for g in gazes]                                   # 0..8  : looking
    for g in (-1.0, 0.0, 1.0):                                         # 9..17 : blinking (left/centre/right)
        jobs += [(g, b) for b in BLINK_LEVELS]

    print(f"{len(jobs)} frames draw hocche...")
    levels, chromas = [], []
    for i, (g, b) in enumerate(jobs):
        lv, ch = to_cells(render(g, b), a.cols, a.rows)
        levels.append(lv); chromas.append(ch)
        print(f"  frame {i + 1}/{len(jobs)}  gaze={g:+.2f} blink={b:.2f}")

    # 16-colour global palette
    pool = np.concatenate([c[l > 2] for c, l in zip(chromas, levels)]).astype(np.uint8)
    q = Image.fromarray(pool.reshape(-1, 1, 3)).quantize(16, method=Image.Quantize.MEDIANCUT)
    pal = np.array(q.getpalette()[:48], np.float32).reshape(16, 3)

    packed = bytearray()
    for lv, ch in zip(levels, chromas):
        idx = np.argmin(((ch[:, :, None, :] - pal[None, None]) ** 2).sum(-1), axis=2).astype(np.uint8)
        packed += ((lv << 4) | idx).tobytes()

    meta = dict(cols=a.cols, rows=a.rows, ramp=RAMP, gazeSteps=GAZE_STEPS, blinkLevels=len(BLINK_LEVELS),
                palette=["#%02x%02x%02x" % tuple(int(v) for v in c) for c in pal],
                data=base64.b64encode(bytes(packed)).decode())
    out = os.path.abspath(a.out)
    with open(out, "w") as f:
        f.write("window.EYES_DATA=" + json.dumps(meta, separators=(",", ":")) + ";\n")
    print(f"Done -> {out}  ({os.path.getsize(out) / 1024:.0f} KB)")

    if a.preview:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 12) \
            if os.path.exists("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf") else ImageFont.load_default()
        cw, chh = 8, 14
        sheet = Image.new("RGB", (a.cols * cw, a.rows * chh * 3 + 20), (9, 13, 20))
        for n, fi in enumerate((0, 4, 8)):                   # left, centre, right
            dr = ImageDraw.Draw(sheet)
            data = np.frombuffer(packed, np.uint8)[fi * a.cols * a.rows:(fi + 1) * a.cols * a.rows].reshape(a.rows, a.cols)
            for y in range(a.rows):
                for x in range(a.cols):
                    v = int(data[y, x]); lvl, ci = v >> 4, v & 15
                    if lvl:
                        c = pal[ci] * (0.3 + 0.7 * lvl / 15)
                        dr.text((x * cw, n * a.rows * chh + y * chh), RAMP[lvl], fill=tuple(int(k) for k in c), font=font)
        sheet.save(os.path.join(os.path.dirname(out), "..", "tools", "preview.png"))
        Image.fromarray(render(0.5, 0.0).astype(np.uint8)).save("/tmp/raw_eyes.png")
        Image.fromarray(render(0.0, 0.72).astype(np.uint8)).save("/tmp/raw_blink.png")
        print("preview.png ready")


if __name__ == "__main__":
    main()
