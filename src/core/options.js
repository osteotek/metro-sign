// A sign's settings are described as data, so that the page's panel and both screen savers'
// dialogs can be built from the same list:
//
//   { key, kind: 'choice', label, labelRu?, default, choices: [[value, label, labelRu?], …], parse? }
//   { key, kind: 'check',  label, labelRu?, default, on?, off? }      on/off default to '1'/'0'
//   { key, kind: 'text',   label, labelRu?, default, max? }           a line of text, at most `max` characters
//
// `param` is the option's name in the page's address where it differs from `key`. `parse`
// turns a value that is not among the choices into one the sign accepts, or null.
// Values are text throughout: that is how addresses, the registry and the dialogs carry them.

/** What was given for an option: under its address name, or under its key. */
function given(option, raw) {
  const value = (option.param ? raw[option.param] : undefined) ?? raw[option.key];
  return value === undefined || value === null || value === '' ? null : value;
}

/** The value of one option out of whatever a host stored or an address carried. */
export function optionValue(option, raw) {
  const value = given(option, raw);
  if (value === null) return option.default;
  if (option.kind === 'check') {
    const on = option.on ?? '1';
    const off = option.off ?? '0';
    if (value === true || value === 1 || value === '1' || value === 'true' || value === on) return on;
    if (value === false || value === 0 || value === '0' || value === 'false' || value === off) return off;
    return option.default;
  }
  const text = String(value);
  if (option.kind === 'text') return text.replace(/\s+/g, ' ').trim().slice(0, option.max ?? 200);
  if (option.choices.some(([choice]) => choice === text)) return text;
  return option.parse?.(text) ?? option.default;
}

/** Every option's value, by key. */
export function optionValues(options, raw) {
  return Object.fromEntries(options.map((option) => [option.key, optionValue(option, raw)]));
}

export const isOn = (option, value) => value === (option.on ?? '1');

/** The options as plain data for a host's dialog: no functions, labels in English. */
export function optionsForDialog(options, values) {
  return options.map((option) => ({
    key: option.key,
    kind: option.kind,
    label: option.label,
    value: values[option.key],
    on: option.on ?? '1',
    off: option.off ?? '0',
    max: option.max ?? 200,
    choices: (option.choices ?? []).map(([value, label]) => ({ value, label })),
  }));
}
