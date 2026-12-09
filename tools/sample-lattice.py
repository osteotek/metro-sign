#!/usr/bin/env python3
"""Sample a photo of an LED sign in which every lit LED shows as a dot of its own.

Unlike sample-grid.py this needs no grid to be given: it finds the lit dots, works out the
grid they lie on (as seen in perspective, so the photo need not be square to the sign), and
prints which LEDs are lit as text art.

  tools/sample-lattice.py PHOTO --crop W:H:X:Y --pitch 13 [--thr 0.6] [--flat] [--out FILE]

--crop   the part of the photo with the lit text, in photo pixels
--pitch  roughly how many photo pixels apart the LEDs are
--thr    how bright a dot must be to count as lit, as a fraction of the brightest (default 0.6)
--flat   take away the brightness of each dot's surroundings first: for a photo with a lamp's
         reflection or a bright patch across part of the sign
The first column and row printed are the leftmost and topmost lit LEDs.

No third-party packages: ffmpeg decodes the photo, the rest is plain Python.
"""
import argparse, math, subprocess, sys


def load(path, crop):
    w, h, x, y = (int(v) for v in crop.split(':'))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'crop={w}:{h}:{x}:{y}', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
                         check=True, capture_output=True).stdout
    assert len(raw) == w * h, 'unexpected frame size'
    return raw, w, h


def blurred(img, w, h):
    """A 3 x 3 box blur, so that one dot has one brightest pixel."""
    out = bytearray(w * h)
    for y in range(1, h - 1):
        base = y * w
        for x in range(1, w - 1):
            i = base + x
            out[i] = (img[i - w - 1] + img[i - w] + img[i - w + 1] + img[i - 1] + img[i] + img[i + 1] + img[i + w - 1] + img[i + w] + img[i + w + 1]) // 9
    return out


def flattened(img, w, h, pitch):
    """Each pixel less the average of a box three pitches across around it, so that a broad glow goes and dots stay."""
    r = int(pitch * 1.5)
    total = [0] * ((w + 1) * (h + 1))
    for y in range(h):
        run = 0
        for x in range(w):
            run += img[y * w + x]
            total[(y + 1) * (w + 1) + x + 1] = total[y * (w + 1) + x + 1] + run
    out = bytearray(w * h)
    for y in range(h):
        y0, y1 = max(0, y - r), min(h, y + r + 1)
        for x in range(w):
            x0, x1 = max(0, x - r), min(w, x + r + 1)
            mean = (total[y1 * (w + 1) + x1] - total[y0 * (w + 1) + x1] - total[y1 * (w + 1) + x0] + total[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0))
            out[y * w + x] = max(0, min(255, int(img[y * w + x] - mean)))
    return out


def dots(img, w, h, pitch, thr):
    """Centres of the lit dots: local maxima above the threshold, refined to their centre of mass."""
    reach = max(2, int(pitch * 0.35))
    top = max(img)
    cut = top * thr
    found = []
    for y in range(reach, h - reach):
        base = y * w
        for x in range(reach, w - reach):
            v = img[base + x]
            if v < cut:
                continue
            best = True
            for dy in range(-reach, reach + 1):
                row = (y + dy) * w + x
                for dx in range(-reach, reach + 1):
                    o = img[row + dx]
                    if o > v or (o == v and (dy, dx) < (0, 0)):
                        best = False
                        break
                if not best:
                    break
            if not best:
                continue
            sx = sy = total = 0
            for dy in range(-reach, reach + 1):
                for dx in range(-reach, reach + 1):
                    o = img[(y + dy) * w + x + dx]
                    if o >= cut:
                        sx += o * dx; sy += o * dy; total += o
            found.append((x + sx / total, y + sy / total))
    return found


def solve(rows, values):
    """Least squares by the normal equations and Gaussian elimination."""
    n = len(rows[0])
    a = [[sum(r[i] * r[j] for r in rows) for j in range(n)] + [sum(r[i] * v for r, v in zip(rows, values))] for i in range(n)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(a[k][i]))
        a[i], a[p] = a[p], a[i]
        if abs(a[i][i]) < 1e-12:
            return None
        for k in range(n):
            if k != i:
                f = a[k][i] / a[i][i]
                a[k] = [x - f * y for x, y in zip(a[k], a[i])]
    return [a[i][n] / a[i][i] for i in range(n)]


def fit(pairs, projective):
    """The map from grid (i, j) to photo (x, y): affine, or a homography once there are points enough."""
    if projective:
        rows, values = [], []
        for (i, j), (x, y) in pairs:
            rows.append([i, j, 1, 0, 0, 0, -x * i, -x * j]); values.append(x)
            rows.append([0, 0, 0, i, j, 1, -y * i, -y * j]); values.append(y)
        m = solve(rows, values)
        if m:
            return m
    ax = solve([[i, j, 1] for (i, j), _ in pairs], [x for _, (x, _) in pairs])
    ay = solve([[i, j, 1] for (i, j), _ in pairs], [y for _, (_, y) in pairs])
    return ax + ay + [0, 0] if ax and ay else None


def to_photo(m, i, j):
    d = m[6] * i + m[7] * j + 1
    return (m[0] * i + m[1] * j + m[2]) / d, (m[3] * i + m[4] * j + m[5]) / d


def to_grid(m, x, y):
    """Solves the map for (i, j) by a few Newton steps from an affine guess."""
    det = m[0] * m[4] - m[1] * m[3]
    i = (m[4] * (x - m[2]) - m[1] * (y - m[5])) / det
    j = (m[0] * (y - m[5]) - m[3] * (x - m[2])) / det
    for _ in range(6):
        px, py = to_photo(m, i, j)
        ex, ey = x - px, y - py
        i += (m[4] * ex - m[1] * ey) / det
        j += (m[0] * ey - m[3] * ex) / det
    return i, j


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('photo')
    ap.add_argument('--crop', required=True)
    ap.add_argument('--pitch', type=float, required=True)
    ap.add_argument('--thr', type=float, default=0.6)
    ap.add_argument('--flat', action='store_true')
    ap.add_argument('--out')
    a = ap.parse_args()

    raw, w, h = load(a.photo, a.crop)
    smooth = blurred(raw, w, h)
    points = dots(flattened(smooth, w, h, a.pitch) if a.flat else smooth, w, h, a.pitch, a.thr)
    if len(points) < 12:
        sys.exit(f'only {len(points)} lit dots found')

    # Start from the dot with most neighbours a pitch away, and grow outwards: each round fits
    # the map to the dots placed so far and places those near them that land on a grid point.
    p = a.pitch
    def near(q, dx, dy):
        return [r for r in points if abs(r[0] - q[0] - dx) < p * 0.3 and abs(r[1] - q[1] - dy) < p * 0.3]
    seed = max(points, key=lambda q: sum(len(near(q, dx, dy)) for dx, dy in ((p, 0), (-p, 0), (0, p), (0, -p))))
    right = near(seed, p, 0)
    down = near(seed, 0, p)
    ux, uy = (right[0][0] - seed[0], right[0][1] - seed[1]) if right else (p, 0)
    vx, vy = (down[0][0] - seed[0], down[0][1] - seed[1]) if down else (0, p)
    m = [ux, vx, seed[0], uy, vy, seed[1], 0, 0]
    placed = {(0, 0): seed}
    reach = 2.5
    while True:
        grew = False
        taken = set(placed.values())
        for q in points:
            if q in taken:
                continue
            i, j = to_grid(m, q[0], q[1])
            ri, rj = round(i), round(j)
            if abs(i - ri) > 0.3 or abs(j - rj) > 0.3 or (ri, rj) in placed:
                continue
            if any(abs(ri - pi) <= reach and abs(rj - pj) <= reach for pi, pj in placed):
                placed[(ri, rj)] = q
                grew = True
        pairs = list(placed.items())
        spread_i = max(i for (i, _), _ in pairs) - min(i for (i, _), _ in pairs)
        spread_j = max(j for (_, j), _ in pairs) - min(j for (_, j), _ in pairs)
        m = fit(pairs, len(pairs) >= 40 and spread_i >= 12 and spread_j >= 5) or m
        if not grew:
            if len(placed) >= len(points) or reach > 400:
                break
            reach *= 1.6

    i0 = min(i for i, _ in placed); j0 = min(j for _, j in placed)
    cols = max(i for i, _ in placed) - i0 + 1
    rows = max(j for _, j in placed) - j0 + 1
    worst = max(math.hypot(q[0] - to_photo(m, i, j)[0], q[1] - to_photo(m, i, j)[1]) for (i, j), q in placed.items())
    print(f'# {len(points)} lit dots, {len(placed)} placed on a grid of {cols} x {rows}; worst miss {worst:.1f} photo pixels', file=sys.stderr)
    grid = [['.'] * cols for _ in range(rows)]
    for (i, j) in placed:
        grid[j - j0][i - i0] = '#'
    text = '\n'.join(''.join(row) for row in grid) + '\n'
    if a.out:
        open(a.out, 'w').write(text)
    else:
        sys.stdout.write(text)


if __name__ == '__main__':
    main()
