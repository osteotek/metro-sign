#!/usr/bin/env python3
"""Compare two LED text-art dumps region by region.

  tools/compare-grid.py RENDERED.txt SAMPLED.txt

RENDERED is the page's framebuffer (see tools/dump-screen.mjs), SAMPLED the output of
sample-grid.py for a photo of the same screen. A photo is never perfectly square to the LED
grid, so every region is aligned on its own (best shift within a few LEDs) before scoring.
The score is intersection over union of lit LEDs: 1.0 is identical.
"""
import sys

# Regions of the 256 x 96 panel: name -> (x0, y0, x1, y1), end-exclusive.
REGIONS = {
    'label':          (7, 5, 80, 14),
    'date and time':  (160, 5, 250, 14),
    'badge':          (7, 14, 28, 35),
    'station name':   (30, 14, 250, 40),
    'arrives label':  (7, 38, 140, 47),
    'minutes tens':   (7, 48, 38, 90),
    'minutes ones':   (41, 48, 72, 90),
    'minutes unit':   (76, 76, 108, 90),
    'seconds tens':   (113, 48, 144, 90),
    'seconds ones':   (147, 48, 178, 90),
    'seconds unit':   (180, 76, 212, 90),
}


def load(path):
    return [line.rstrip('\n') for line in open(path) if not line.startswith('#')]


def lit(grid, x, y):
    return 0 <= y < len(grid) and 0 <= x < len(grid[y]) and grid[y][x] == '#'


def iou(a, b, box, dx, dy):
    x0, y0, x1, y1 = box
    inter = union = 0
    for y in range(y0, y1):
        for x in range(x0, x1):
            p, q = lit(a, x, y), lit(b, x - dx, y - dy)
            inter += p and q
            union += p or q
    return inter / union if union else 1.0


def main():
    rendered, sampled = load(sys.argv[1]), load(sys.argv[2])
    whole = (0, 0, len(rendered[0]), len(rendered))
    _, gx, gy = max((iou(rendered, sampled, whole, dx, dy), dx, dy) for dx in range(-10, 11) for dy in range(-10, 11))
    print(f'global shift of the sample: {gx:+d} columns, {gy:+d} rows')
    for name, box in REGIONS.items():
        score, dx, dy = max((iou(rendered, sampled, box, gx + i, gy + j), i, j)
                            for i in range(-3, 4) for j in range(-3, 4))
        print(f'  {name:15s} IoU {score:.2f}  (local shift {dx:+d},{dy:+d})')


if __name__ == '__main__':
    main()
