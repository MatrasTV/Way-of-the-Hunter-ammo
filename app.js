'use strict';

const byId = id => document.getElementById(id);
const { weapons, ammo, animals, names, baseAmmo } = globalThis.gameData;
const mapSelect = byId('map');
const weaponSelect = byId('weapon');
const ammoSelect = byId('ammo');
const search = byId('search');
const tier = byId('tier');
const picker = byId('picker');
const weaponCategories = byId('weapon-categories');
const categoryButtons = [...weaponCategories.querySelectorAll('button')];
const pickerSearch = byId('picker-search');
const pickerList = byId('picker-list');
const preview = byId('preview-image');
const previewHint = byId('preview-hint');
const choices = new Map();
let activePicker;
let weaponCategory = '';
const lastDistance = 500;
const distances = Array.from({ length: 11 }, (_, index) => 50 * index);
const format = new Intl.NumberFormat('ru-RU');
const sortName = (a, b) => a.name.localeCompare(b.name, 'ru');
const ammoById = new Map(ammo.map(item => [item.id, item]));
const standardAmmo = weapon => ammoById.get(baseAmmo[weapon.caliber]);
const energyAt100m = weapon => standardAmmo(weapon).energy[100];

function energyLabel(round) {
  const unit = round.pellets ? 'Дж/дробину' : 'Дж';
  return `${format.format(round.energy[100])} ${unit}`;
}

function weaponLabel(weapon) {
  return `${energyLabel(standardAmmo(weapon))} · ${weapon.name} · ${names[weapon.caliber]}`;
}

function el(tag, value = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = value;
  node.className = className;
  return node;
}

function setChoice(button, item) {
  button.value = item.id;
  const display = byId(`${button.id}-value`);
  display.textContent = item.label;
  button.title = item.label;
}

function options(button, items, label, preferred) {
  const entries = items.map(item => ({ id: item.id, label: label(item), category: item.category }));
  choices.set(button, entries);
  setChoice(button, entries.find(item => item.id === preferred) ?? entries[0]);
}

function showPreview(entry) {
  preview.hidden = !entry;
  previewHint.hidden = Boolean(entry);
  previewHint.textContent = 'Наведите на строку для просмотра';
  if (entry) preview.src = `assets/previews/${entry.id}.webp`;
  else preview.removeAttribute('src');
}

function drawPicker() {
  const query = pickerSearch.value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const category = activePicker === weaponSelect ? weaponCategory : '';
  const entries = choices.get(activePicker).filter(entry =>
    (!category || entry.category === category) &&
    entry.label.toLocaleLowerCase('ru').replaceAll('ё', 'е').includes(query));
  const rows = entries.map(entry => {
    const row = el('li');
    const choice = el('button', entry.label, 'picker-option');
    choice.type = 'button';
    const selected = entry.id === activePicker.value;
    choice.classList.toggle('is-selected', selected);
    if (selected) choice.setAttribute('aria-current', 'true');
    choice.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') showPreview(entry);
    });
    choice.addEventListener('focus', () => showPreview(entry));
    choice.addEventListener('click', () => {
      const button = activePicker;
      setChoice(button, entry);
      picker.close();
      button.dispatchEvent(new Event('change'));
    });
    row.append(choice);
    return row;
  });
  showPreview();
  pickerList.replaceChildren(...(rows.length ? rows : [el('li', 'Ничего не найдено', 'picker-no-results')]));
  pickerList.scrollTop = 0;
}

function openPicker(button) {
  activePicker = button;
  const isWeaponPicker = button === weaponSelect;
  weaponCategories.hidden = !isWeaponPicker;
  byId('picker-title').textContent = isWeaponPicker ? 'Выбор оружия' : 'Выбор боеприпаса';
  pickerSearch.value = '';
  drawPicker();
  picker.showModal();
  pickerList.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
}

function chooseWeapon(preferred) {
  const orderedWeapons = [...weapons].sort((a, b) => energyAt100m(a) - energyAt100m(b) || sortName(a, b));
  options(weaponSelect, orderedWeapons, weaponLabel, preferred);
  chooseAmmo();
}

function chooseAmmo(preferred) {
  const weapon = weapons.find(item => item.id === weaponSelect.value);
  const standard = standardAmmo(weapon);
  const alternatives = ammo.filter(item => item.caliber === weapon.caliber && item.id !== standard.id);
  alternatives.sort((a, b) => a.energy[100] - b.energy[100] || sortName(a, b));
  options(ammoSelect, [standard, ...alternatives],
    item => `${energyLabel(item)} · ${item.name}${item === standard ? ' (базовый)' : ''}`, preferred ?? standard.id);
  render();
}

function distanceBands(energy, animal) {
  const { min, max } = animal;
  const margin = Math.round((animal.max - animal.min) * .1);
  const thresholds = [min - margin, min, max, max + margin];
  const bands = [];
  for (let i = 1; i < distances.length; i++) {
    const from = distances[i - 1];
    const to = distances[i];
    const start = energy[from];
    const end = energy[to];
    if (start == null || end == null) continue;

    const change = end - start;
    const cuts = thresholds.map(limit => (limit - start) / change)
      .filter(cut => cut > 0 && cut < 1).sort((a, b) => a - b);
    const stops = [0, ...new Set(cuts), 1];
    for (let j = 1; j < stops.length; j++) {
      const left = stops[j - 1];
      const right = stops[j];
      const middleEnergy = start + change * (left + right) / 2;
      if (middleEnergy < thresholds[0] || middleEnergy > thresholds[3]) continue;
      const kind = middleEnergy >= min && middleEnergy <= max ? 'optimal' : 'near';
      const bandStart = from + (to - from) * left;
      const bandEnd = from + (to - from) * right;
      const previous = bands.at(-1);
      if (previous?.kind === kind && Math.abs(previous.end - bandStart) < 1e-8) {
        previous.end = bandEnd;
      } else {
        bands.push({ kind, start: bandStart, end: bandEnd });
      }
    }
  }
  return bands;
}

function rangeCell(selected, animal) {
  const cell = el('td', '', 'distance-track');
  cell.colSpan = distances.length;
  const track = el('div', '', 'track');
  const scale = el('div', '', 'track-scale');
  const canRate = !selected.pellets && animal.min != null && animal.max != null;
  const bands = canRate ? distanceBands(selected.energy, animal) : [];
  const summary = bands.map((band, index) => {
    const segment = el('span', '', `band ${band.kind}`);
    if (band.kind === 'near') {
      const previous = bands[index - 1];
      const next = bands[index + 1];
      if (previous?.kind === 'optimal' && previous.end === band.start) {
        segment.classList.add('from-optimal');
      } else if (next?.kind === 'optimal' && band.end === next.start) {
        segment.classList.add('to-optimal');
      }
    }
    segment.style.left = `${band.start / lastDistance * 100}%`;
    segment.style.width = `${(band.end - band.start) / lastDistance * 100}%`;
    scale.append(segment);
    const label = band.kind === 'optimal' ? 'Подходит' : 'Близко к диапазону';
    return `${label}: ≈${Math.round(band.start)}–${Math.round(band.end)} м`;
  }).join(' · ');
  track.setAttribute('aria-hidden', 'true');
  track.append(scale);
  cell.append(track);
  const label = summary || (canRate ? 'Нет подходящего участка' : 'Нет оценки');
  cell.setAttribute('aria-label', label);
  cell.title = label;
  return cell;
}

function render() {
  const selected = ammo.find(item => item.id === ammoSelect.value);
  const caliber = names[selected.caliber];
  byId('selection').textContent = selected.pellets
    ? `${caliber} · В заголовках указана энергия одной дробины. Оценка для осыпи недоступна.`
    : `${caliber} · Под дистанцией указана энергия попадания в игре`;

  const head = el('tr');
  head.append(el('th', 'Животное', 'animal'), el('th', 'Диапазон, Дж'));
  for (const distance of distances) {
    const header = el('th', `${distance} м`, distance === 100 ? 'focus-distance' : '');
    const energy = selected.energy[distance];
    header.append(el('small', energy == null ? '—' : `${format.format(energy)} Дж`));
    head.append(header);
  }
  for (const cell of head.children) cell.scope = 'col';
  byId('head').replaceChildren(head);

  const query = search.value.trim().toLocaleLowerCase('ru').replaceAll('ё', 'е');
  const mapAnimals = mapSelect.value === ''
    ? animals : animals.filter(animal => animal.maps.includes(Number(mapSelect.value)));
  const visible = mapAnimals.filter(animal => {
    const match = `${animal.name} ${animal.latin}`.toLocaleLowerCase('ru').replaceAll('ё', 'е');
    return (!tier.value || String(animal.tier) === tier.value) && match.includes(query);
  }).sort((a, b) => a.tier - b.tier || sortName(a, b));

  const rows = visible.map(animal => {
    const row = el('tr');
    const name = el('th', animal.name, 'animal');
    name.scope = 'row';
    name.append(el('small', `Ранг ${animal.tier}`));
    if (animal.latin) name.title = animal.latin;
    const range = animal.min == null || animal.max == null
      ? '—' : `${format.format(animal.min)}–${format.format(animal.max)}`;
    row.append(name, el('td', range, 'range'), rangeCell(selected, animal));
    return row;
  });
  if (!rows.length) {
    const row = el('tr');
    const cell = el('td', 'Животные не найдены', 'empty');
    cell.colSpan = distances.length + 2;
    row.append(cell);
    rows.push(row);
  }
  byId('body').replaceChildren(...rows);
  byId('count').textContent = `Показано ${visible.length} из ${mapAnimals.length}`;
}

mapSelect.addEventListener('change', render);
weaponSelect.addEventListener('click', () => openPicker(weaponSelect));
ammoSelect.addEventListener('click', () => openPicker(ammoSelect));
pickerSearch.addEventListener('input', drawPicker);
pickerSearch.addEventListener('focus', () => showPreview());
pickerList.addEventListener('pointerleave', () => showPreview());
preview.addEventListener('error', () => {
  preview.hidden = true;
  previewHint.hidden = false;
  previewHint.textContent = 'Изображение недоступно';
});
picker.addEventListener('click', event => {
  if (event.target === picker) picker.close();
});
picker.addEventListener('keydown', event => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...pickerList.querySelectorAll('button')];
  if (!rows.length) return;
  const current = rows.indexOf(document.activeElement);
  if (current < 0 && document.activeElement !== pickerSearch) return;
  event.preventDefault();
  const next = event.key === 'ArrowDown' ? current + 1 : current < 0 ? rows.length - 1 : current - 1;
  (next < 0 ? pickerSearch : rows[Math.min(next, rows.length - 1)]).focus();
});
for (const button of categoryButtons) {
  button.addEventListener('click', () => {
    weaponCategory = button.value;
    for (const option of categoryButtons) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    drawPicker();
  });
}
weaponSelect.addEventListener('change', () => chooseAmmo());
ammoSelect.addEventListener('change', render);
search.addEventListener('input', render);
tier.addEventListener('change', render);
chooseWeapon('remington-7600');
