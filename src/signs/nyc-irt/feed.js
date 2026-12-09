// Reads the MTA's real-time subway feed (GTFS-realtime, protocol buffers) without any library.
//
// Only what a countdown clock needs is read: for each train, its route and the time it is due
// at each of its coming stops. The message layout is the public GTFS-realtime one:
//   FeedMessage { 1: header { 3: timestamp }, 2: entity* { 3: trip_update {
//     1: trip { 1: trip_id, 5: route_id }, 2: stop_time_update* { 4: stop_id, 2: arrival { 2: time }, 3: departure { 2: time } } } } }

/** Walks one message: calls each(field, wireType, value), value a number or a byte range. */
function walk(bytes, start, end, each) {
  let at = start;
  const varint = () => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (at >= end) throw new Error('the feed is cut short'); // a download that broke off
      const byte = bytes[at++];
      value += (byte & 0x7f) * scale; // by multiplication: timestamps do not fit 32-bit shifts
      if (byte < 0x80) return value;
      scale *= 128;
    }
  };
  while (at < end) {
    const key = varint();
    const wire = key & 7;
    const field = Math.floor(key / 8);
    if (wire === 0) each(field, wire, varint());
    else if (wire === 2) {
      const length = varint();
      if (at + length > end) throw new Error('the feed is cut short');
      each(field, wire, [at, at + length]);
      at += length;
    } else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else throw new Error(`unexpected wire type ${wire} in the feed`);
  }
}

const ascii = (bytes, [from, to]) => {
  let out = '';
  for (let i = from; i < to; i++) out += String.fromCharCode(bytes[i]);
  return out;
};

/**
 * bytes: the feed as a Uint8Array. Returns { timestamp, trips }: when the feed was made (epoch
 * seconds), and each train as { route, stops: [{ stop, time }] } with its coming stops in order
 * (stop: the platform's id, e.g. '635N'; time: epoch seconds).
 */
export function parseFeed(bytes) {
  const feed = { timestamp: 0, trips: [] };
  walk(bytes, 0, bytes.length, (field, wire, value) => {
    if (field === 1 && wire === 2) {
      walk(bytes, value[0], value[1], (f, w, v) => {
        if (f === 3 && w === 0) feed.timestamp = v;
      });
    } else if (field === 2 && wire === 2) {
      walk(bytes, value[0], value[1], (f, w, v) => {
        if (f !== 3 || w !== 2) return; // only trip updates
        const trip = { route: '', stops: [] };
        walk(bytes, v[0], v[1], (tf, tw, tv) => {
          if (tf === 1 && tw === 2) {
            walk(bytes, tv[0], tv[1], (df, dw, dv) => {
              if (df === 5 && dw === 2) trip.route = ascii(bytes, dv);
            });
          } else if (tf === 2 && tw === 2) {
            const stop = { stop: '', time: 0 };
            let departure = 0;
            const timeOf = (range) => {
              let time = 0;
              walk(bytes, range[0], range[1], (ef, ew, ev) => {
                if (ef === 2 && ew === 0) time = ev;
              });
              return time;
            };
            walk(bytes, tv[0], tv[1], (sf, sw, sv) => {
              if (sf === 4 && sw === 2) stop.stop = ascii(bytes, sv);
              else if (sf === 2 && sw === 2) stop.time = timeOf(sv);
              else if (sf === 3 && sw === 2) departure = timeOf(sv);
            });
            if (!stop.time) stop.time = departure; // a train's first stop has only a departure
            if (stop.stop && stop.time) trip.stops.push(stop);
          }
        });
        if (trip.route && trip.stops.length) feed.trips.push(trip);
      });
    }
  });
  return feed;
}

/**
 * The trains due at any of the platforms (stop ids with direction, e.g. ['635N']), soonest
 * first: [{ route, destination, direction, due }]. destination is the stop id, without
 * direction, where the train ends; due is epoch seconds. Trains that end at the platform are
 * left out, as are ones due more than `stale` seconds before `now`.
 */
export function arrivalsAt(feed, platforms, now, stale = 30) {
  const wanted = new Set(platforms);
  const list = [];
  for (const trip of feed.trips) {
    const last = trip.stops[trip.stops.length - 1];
    for (const stop of trip.stops) {
      if (!wanted.has(stop.stop) || stop === last || stop.time < now - stale) continue;
      list.push({ route: trip.route, destination: last.stop.slice(0, -1), direction: stop.stop.slice(-1), due: stop.time });
    }
  }
  return list.sort((a, b) => a.due - b.due);
}

const FEEDS = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2F';

/** The feed a platform's trains are in: the L has one of its own, the numbered lines share one. */
export const feedFor = (platform) => `${FEEDS}${platform.startsWith('L') ? 'gtfs-l' : 'gtfs'}`;

/** The feeds to fetch for some platforms, each once. */
export function feedsFor(platforms) {
  const urls = [];
  for (const platform of platforms) if (!urls.includes(feedFor(platform))) urls.push(feedFor(platform));
  return urls;
}

/**
 * The trains for some platforms out of the feeds fetched for them (each a Uint8Array):
 * { trains, made } — the arrivals, soonest first, and when the oldest of the feeds was made
 * (epoch seconds). Throws if a feed cannot be read.
 */
export function readFeeds(buffers, platforms, now) {
  let made = Infinity;
  let trains = [];
  for (const bytes of buffers) {
    const feed = parseFeed(bytes);
    if (!feed.timestamp) throw new Error("the MTA's feed could not be read");
    made = Math.min(made, feed.timestamp);
    trains = trains.concat(arrivalsAt(feed, platforms, now));
  }
  if (!buffers.length) throw new Error("the MTA's feed could not be read");
  return { trains: trains.sort((a, b) => a.due - b.due), made };
}
