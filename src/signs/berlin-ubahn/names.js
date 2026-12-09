// Station and destination names as the displays have them, out of the fuller ones in VBB's data.

/** "S+U Hermannstr. (Berlin)" → "Hermannstraße"; "S+U Berlin Hauptbahnhof" → "Hauptbahnhof". */
export function plainName(name) {
  return String(name)
    .replace(/\s*\(Berlin\)/, '')
    .replace(/^(S\+U|U|S)\s+/, '')
    .replace(/^Berlin\s+(?=Hauptbahnhof)/, '')
    .replace(/\s+Bhf$/, '')
    .replace(/\bStr\.$/, 'Straße')
    .replace(/str\.$/, 'straße')
    .replace(/\bPl\.$/, 'Platz')
    .replace(/pl\.$/, 'platz')
    .trim();
}
