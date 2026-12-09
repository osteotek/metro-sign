// An analogue station clock beside a sign: a white dial with black bars for the hours and the
// minutes and two plain hands, no figures and no second hand. A housing that has one describes
// it as shapes for each renderer to fill:
//
//   clock: { box: { x, y, width, height }, cx, cy, radius, dial, ink, marks: [polygon, …] }
//
// and a sign's frame() says where the hands are: clock: { key, hands: [hour, minute] }, each
// hand a polygon, `key` changing when they move. Polygons are lists of [x, y] in LED pitches
// from the housing's corner.
//
// The proportions are measured on a frontal photo of the clock beside the display at
// Bundestag (reference/berlin), with the dial's radius as 1.

const HOUR_MARK = { from: 0.63, to: 0.91, width: 0.07 };
const MINUTE_MARK = { from: 0.83, to: 0.91, width: 0.03 };
const HOUR_HAND = { length: 0.6, tail: 0.24, width: 0.13 };
const MINUTE_HAND = { length: 0.89, tail: 0.24, width: 0.1 };

const round = (value) => Math.round(value * 1000) / 1000;

/** A bar along the direction `turn` (a fraction of a full turn clockwise from 12), from `from` to `to` out from the centre. */
function bar(cx, cy, turn, from, to, width) {
  const angle = turn * 2 * Math.PI;
  const [dx, dy] = [Math.sin(angle), -Math.cos(angle)]; // outwards
  const [px, py] = [-dy * (width / 2), dx * (width / 2)]; // across
  return [
    [cx + dx * from - px, cy + dy * from - py],
    [cx + dx * to - px, cy + dy * to - py],
    [cx + dx * to + px, cy + dy * to + py],
    [cx + dx * from + px, cy + dy * from + py],
  ].map(([x, y]) => [round(x), round(y)]);
}

/** The sixty marks of a dial of that radius: a long bar at each hour, a short one at each minute between. */
export function clockMarks(cx, cy, radius) {
  return Array.from({ length: 60 }, (_, i) => {
    const mark = i % 5 === 0 ? HOUR_MARK : MINUTE_MARK;
    return bar(cx, cy, i / 60, mark.from * radius, mark.to * radius, mark.width * radius);
  });
}

/**
 * The two hands at an hour and minute, hour hand first. The minute hand steps on the minute and
 * the hour hand moves with it, as on a clock driven from a master clock.
 */
export function clockHands(cx, cy, radius, hour, minute) {
  const hand = (shape, turn) => bar(cx, cy, turn, -shape.tail * radius, shape.length * radius, shape.width * radius);
  return [hand(HOUR_HAND, ((hour % 12) + minute / 60) / 12), hand(MINUTE_HAND, minute / 60)];
}
