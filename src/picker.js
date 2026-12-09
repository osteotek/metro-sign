// Station chooser: a dialog listing a sign's lines and stations, opened from the sign's hidden button.

/** Lowercase, ё folded into е, so "семеновская" finds "Семёновская". */
export const searchKey = (text) => text.toLowerCase().replaceAll('ё', 'е');

/** Whether a station ({ name, alt? }) matches what was typed, in either of its names. */
export function matches(station, query) {
  const q = searchKey(query.trim());
  return !q || searchKey(station.name).includes(q) || searchKey(station.alt ?? '').includes(q);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * dialog: the <dialog> element; groups: the sign's places() — lines with their stations;
 * onSelect({ group, station }) is called with the line's id and the station's name.
 * Returns { open(current) } where current = { group, station } marks the station now on the sign.
 */
export function createPicker(dialog, groups, onSelect) {
  const search = dialog.querySelector('.picker__search');
  const list = dialog.querySelector('.picker__list');
  const empty = dialog.querySelector('.picker__empty');
  const sections = [];

  groups.forEach((group, gi) => {
    const section = el('section', 'picker__line');
    const heading = el('h2', 'picker__heading');
    const badge = el('span', 'picker__badge', group.badge ?? group.id);
    if (group.badge === '') badge.classList.add('picker__badge--plain');
    badge.style.background = group.color;
    heading.append(badge, el('span', '', group.name));
    if (group.alt) heading.append(el('small', '', group.alt));
    const grid = el('div', 'picker__stations');
    const buttons = group.stations.map((station, si) => {
      const button = el('button', 'picker__station');
      button.type = 'button';
      button.dataset.group = gi;
      button.dataset.station = si;
      button.append(el('span', '', station.name));
      if (station.alt) button.append(el('small', '', station.alt));
      grid.append(button);
      return button;
    });
    section.append(heading, grid);
    list.append(section);
    sections.push({ group, section, buttons });
  });

  function filter() {
    let shown = 0;
    for (const { group, section, buttons } of sections) {
      let any = false;
      buttons.forEach((button, si) => {
        const hit = matches(group.stations[si], search.value);
        button.hidden = !hit;
        any ||= hit;
        if (hit) shown++;
      });
      section.hidden = !any;
    }
    empty.hidden = shown > 0;
  }

  function choose(button) {
    const group = groups[button.dataset.group];
    dialog.close();
    onSelect({ group: group.id, station: group.stations[button.dataset.station].name });
  }

  search.addEventListener('input', filter);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const first = list.querySelector('.picker__station:not([hidden])');
    if (first) choose(first);
  });
  list.addEventListener('click', (event) => {
    const button = event.target.closest('.picker__station');
    if (button) choose(button);
  });
  dialog.querySelector('.picker__close').addEventListener('click', () => dialog.close());
  // A click on the dimmed backdrop (the dialog element itself, outside its panel) closes it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  return {
    open(current) {
      search.value = '';
      filter();
      let selected = null;
      for (const { group, buttons } of sections) {
        buttons.forEach((button, si) => {
          const on = group.id === current.group && group.stations[si].name === current.station;
          button.classList.toggle('is-current', on);
          if (on) selected = button;
        });
      }
      dialog.showModal();
      search.focus();
      selected?.scrollIntoView({ block: 'center' });
    },
  };
}
