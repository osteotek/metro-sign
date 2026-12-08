#!/usr/bin/env python3
"""Sample a photo of the LED sign on its LED grid and print the result as text art.

No third-party packages: ffmpeg decodes and crops the photo, the rest is plain Python.

  tools/sample-grid.py PHOTO --crop W:H:X:Y --pitch 3.65 [--fit] [--origin OX,OY]
                       [--tilt T] [--cols N --rows N] [--thr 0.5] [--out FILE]

--fit   refine pitch and grid phase from the periodic LED pattern before sampling.
--tilt  vertical drift of the LED rows in photo pixels per pixel of x, for a sign that is
        slightly rotated in the photo; 'auto' picks the value that makes text rows sharpest.
Lit LEDs print as '#', dark ones as '.'.
"""
import argparse, cmath, math, subprocess, sys


def load_gray(path, crop):
    w, h, x, y = (int(v) for v in crop.split(':'))
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', path, '-vf', f'crop={w}:{h}:{x}:{y}',
         '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
        check=True, capture_output=True).stdout
    assert len(raw) == w * h, 'unexpected frame size'
    return raw, w, h


def profile(img, w, h, axis, lo, hi, band):
    """Mean brightness along `axis` (0 = x, 1 = y), restricted to a band on the other axis."""
    b0, b1 = band
    if axis == 0:
        return [sum(img[y * w + x] for y in range(b0, b1)) / (b1 - b0) for x in range(lo, hi)]
    return [sum(img[y * w + x] for x in range(b0, b1)) / (b1 - b0) for y in range(lo, hi)]


def phase_at(v, pitch):
    m = sum(v) / len(v)
    s = sum((val - m) * cmath.exp(-2j * math.pi * i / pitch) for i, val in enumerate(v))
    return abs(s) / len(v), cmath.phase(s)


def best_pitch(v, guess, span=0.25, steps=200):
    best = max(((phase_at(v, guess + span * (k / steps * 2 - 1))[0], guess + span * (k / steps * 2 - 1))
                for k in range(steps + 1)))
    return best[1]


def row_sharpness(img, w, h, tilt, thr):
    """Energy of the row profile after undoing a tilt: highest when text lines are level."""
    sums = [0] * (h + 64)
    for y in range(0, h):
        base = y * w
        for x in range(0, w, 3):
            if img[base + x] > thr:
                sums[int(round(y - tilt * x)) + 32] += 1
    return sum(v * v for v in sums)


def lit_bbox(img, w, h, thr):
    xs = [x for x in range(w) if sum(1 for y in range(0, h, 2) if img[y * w + x] > thr) >= 2]
    ys = [y for y in range(h) if sum(1 for x in range(0, w, 2) if img[y * w + x] > thr) >= 2]
    return xs[0], xs[-1], ys[0], ys[-1]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('photo')
    ap.add_argument('--crop', required=True, help='W:H:X:Y region of the photo containing the screen')
    ap.add_argument('--pitch', type=float, required=True, help='approximate photo pixels per LED')
    ap.add_argument('--fit', action='store_true')
    ap.add_argument('--origin', help='OX,OY centre of the top-left LED, in crop pixels')
    ap.add_argument('--tilt', default='0', help="row drift per pixel of x, or 'auto'")
    ap.add_argument('--cols', type=int)
    ap.add_argument('--rows', type=int)
    ap.add_argument('--thr', type=float, default=0.5, help='lit threshold, fraction of the brightness range')
    ap.add_argument('--win', type=int, default=1, help='half-size of the averaging window at each LED')
    ap.add_argument('--out')
    a = ap.parse_args()

    img, w, h = load_gray(a.photo, a.crop)
    lo, hi = min(img), max(img)
    x0, x1, y0, y1 = lit_bbox(img, w, h, lo + (hi - lo) * 0.55)
    px = py = a.pitch
    ox, oy = float(x0), float(y0)
    if a.tilt == 'auto':
        cut = lo + (hi - lo) * 0.55
        tilt = max((row_sharpness(img, w, h, k / 2000, cut), k / 2000) for k in range(-40, 41))[1]
    else:
        tilt = float(a.tilt)
    if a.fit:
        hx = profile(img, w, h, 0, x0, x1 + 1, (y0, y1 + 1))
        hy = profile(img, w, h, 1, y0, y1 + 1, (x0, x1 + 1))
        px, py = best_pitch(hx, a.pitch), best_pitch(hy, a.pitch)
        # LED centres sit at the maxima of the fundamental: x = x0 + (phase / 2pi + k) * pitch
        fx = (phase_at(hx, px)[1] / (2 * math.pi)) % 1.0
        fy = (phase_at(hy, py)[1] / (2 * math.pi)) % 1.0
        ox = x0 + fx * px
        oy = y0 + fy * py
        # step back to the first LED centre at or just before the lit edge
        while ox - px >= x0 - px * 0.5: ox -= px
        while oy - py >= y0 - py * 0.5: oy -= py
    if a.origin:
        ox, oy = (float(v) for v in a.origin.split(','))
    cols = a.cols or int(round((x1 - ox) / px)) + 1
    rows = a.rows or int(round((y1 - oy) / py)) + 1
    print(f'# bbox x {x0}..{x1} y {y0}..{y1}  pitch {px:.3f} x {py:.3f}  origin {ox:.2f},{oy:.2f}  '
          f'tilt {tilt:.4f}  grid {cols} x {rows}',
          file=sys.stderr)

    thr = lo + (hi - lo) * a.thr
    k = a.win
    lines = []
    for r in range(rows):
        line = []
        for c in range(cols):
            cx = int(round(ox + c * px))
            cy = int(round(oy + r * py + tilt * (cx - ox)))
            vals = [img[yy * w + xx] for yy in range(max(cy - k, 0), min(cy + k + 1, h))
                    for xx in range(max(cx - k, 0), min(cx + k + 1, w))]
            line.append('#' if vals and sum(vals) / len(vals) > thr else '.')
        lines.append(''.join(line))
    text = '\n'.join(lines) + '\n'
    if a.out:
        open(a.out, 'w').write(text)
    else:
        sys.stdout.write(text)


if __name__ == '__main__':
    main()
