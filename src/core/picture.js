// Small pictures of one bit per pixel that a housing may carry (words printed on a sign's box):
//
//   { width, height, runs }
//
// runs: each row's runs of pixels, dark first then lit by turns, as numbers separated by
// spaces; rows separated by commas. Each renderer stretches a picture into its place.

/** The picture's pixels, a row after another: 1 lit, 0 dark. */
export function pictureBits(picture) {
  const bits = new Uint8Array(picture.width * picture.height);
  picture.runs.split(',').forEach((row, y) => {
    let x = 0;
    let lit = 0;
    for (const run of row.split(' ')) {
      const n = Number(run);
      if (lit) bits.fill(1, y * picture.width + x, y * picture.width + x + n);
      x += n;
      lit ^= 1;
    }
  });
  return bits;
}
