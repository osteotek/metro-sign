// Station names as the indicators have them, out of the fuller ones in TfL's data.

/** "Mile End Underground Station" → "Mile End"; "Paddington (H&C Line)-Underground" → "Paddington". */
export function stationName(name) {
  return String(name)
    .replace(/\s*-?\s*Underground( Station)?$/i, '')
    .replace(/ Rail Station$/i, '')
    .replace(/\s*\((H&C Line|Dist&Picc Line|Circle Line|Bakerloo|Central|District|Circle|Piccadilly|Met|Metropolitan)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
