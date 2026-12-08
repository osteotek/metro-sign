// The colour a line's badge is drawn in.

// Colours as the sign's LEDs show them where that is known from photos; other lines use the
// metro's map colour, brightened if it would be too dim to read as a lit badge.
const DISPLAY_COLORS = { '11': '#2FB5D2' };
const MIN_BRIGHTNESS = 0xb0;

export function ledColor(line) {
  if (DISPLAY_COLORS[line.id]) return DISPLAY_COLORS[line.id];
  const rgb = [1, 3, 5].map((i) => parseInt(line.color.slice(i, i + 2), 16));
  const peak = Math.max(...rgb, 1);
  if (peak >= MIN_BRIGHTNESS) return line.color;
  const lifted = rgb.map((v) => Math.min(255, Math.round((v * MIN_BRIGHTNESS) / peak)));
  return `#${lifted.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
