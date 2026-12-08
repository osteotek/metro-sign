// Station chooser: a dialog listing every line and station, opened from the sign's hidden button.

import { LINES } from './stations.js';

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

/** Lowercase, ё folded into е, so "семеновская" finds "Семёновская". */
export const searchKey = (text) => text.toLowerCase().replaceAll('ё', 'е');

export function matches(station, query) {
  const q = searchKey(query.trim());
  return !q || searchKey(station[0]).includes(q) || searchKey(station[1]).includes(q);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * dialog: the <dialog> element; onSelect({ name, nameEn, line, color }) is called with the choice.
 * Returns { open(current) } where current = { name, line } marks the station now on the sign.
 */
export function createPicker(dialog, onSelect) {
  const search = dialog.querySelector('.picker__search');
  const list = dialog.querySelector('.picker__list');
  const empty = dialog.querySelector('.picker__empty');
  const sections = [];

  LINES.forEach((line, li) => {
    const section = el('section', 'picker__line');
    const heading = el('h2', 'picker__heading');
    const badge = el('span', 'picker__badge', line.id);
    badge.style.background = line.color;
    heading.append(badge, el('span', '', line.name), el('small', '', line.nameEn));
    const grid = el('div', 'picker__stations');
    const buttons = line.stations.map((station, si) => {
      const button = el('button', 'picker__station');
      button.type = 'button';
      button.dataset.line = li;
      button.dataset.station = si;
      button.append(el('span', '', station[0]), el('small', '', station[1]));
      grid.append(button);
      return button;
    });
    section.append(heading, grid);
    list.append(section);
    sections.push({ line, section, buttons });
  });

  function filter() {
    let shown = 0;
    for (const { line, section, buttons } of sections) {
      let any = false;
      buttons.forEach((button, si) => {
        const hit = matches(line.stations[si], search.value);
        button.hidden = !hit;
        any ||= hit;
        if (hit) shown++;
      });
      section.hidden = !any;
    }
    empty.hidden = shown > 0;
  }

  function choose(button) {
    const line = LINES[button.dataset.line];
    const [name, nameEn] = line.stations[button.dataset.station];
    dialog.close();
    onSelect({ name, nameEn, line: line.id, color: ledColor(line) });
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
      for (const { line, buttons } of sections) {
        buttons.forEach((button, si) => {
          const on = line.id === current.line && line.stations[si][0] === current.name;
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
