// One listbox for the editor. Keep focus on the field so Tab, Escape and text input
// still work inside the custom-model dialog as well as the main window.
const list = document.createElement('div');
list.id = 'choices';
list.setAttribute('role', 'listbox');
list.hidden = true;
let owner, items, active, apply, prefix, typedAt;

function close() {
  if (!owner) return;
  owner.setAttribute('aria-expanded', 'false');
  owner.removeAttribute('aria-activedescendant');
  owner.removeAttribute('aria-controls');
  owner = null;
  list.hidden = true;
  list.remove();
}

function position() {
  if (!owner) return;
  const box = owner.getBoundingClientRect();
  const view = window.visualViewport;
  const top = (view?.offsetTop || 0) + 10;
  const bottom = top + (view?.height || innerHeight) - 20;
  const width = Math.min(innerWidth - 20, Math.max(224, box.width));
  const clip = owner.closest('#scroll, dialog')?.getBoundingClientRect();
  if (!box.width || box.bottom <= (clip?.top ?? top) || box.top >= (clip?.bottom ?? bottom)) return close();
  list.style.width = width + 'px';
  const below = bottom - box.bottom - 6, above = box.top - top - 6;
  const flip = below < Math.min(list.scrollHeight + 2, 328) && above > below;
  list.classList.toggle('above', flip);
  list.style.maxHeight = Math.min(328, Math.max(above, below)) + 'px';
  const left = box.left > innerWidth / 2 ? box.right - width : box.left;
  list.style.left = Math.max(10, Math.min(innerWidth - width - 10, left)) + 'px';
  list.style.top = (flip ? box.top - 6 - list.offsetHeight : box.bottom + 6) + 'px';
}

function highlight(i, scroll = true) {
  list.children[active]?.classList.remove('highlight');
  active = i;
  const el = list.children[i];
  if (!el) return;
  el.classList.add('highlight');
  owner.setAttribute('aria-activedescendant', el.id);
  if (!scroll) return;
  if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 5;
  else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 5;
}

function choose(index) {
  const onPick = apply, value = items[index].value;
  close();
  onPick(value);
}

export function openChoices(control, label, rows, selected, onPick) {
  const toggle = owner === control && control.tagName === 'BUTTON';
  close();
  if (toggle || !rows.length) return;
  owner = control;
  items = rows;
  apply = onPick;
  prefix = '';
  owner.focus({ preventScroll: true });
  owner.setAttribute('aria-expanded', 'true');
  owner.setAttribute('aria-controls', list.id);
  list.setAttribute('aria-label', label);
  list.replaceChildren(...rows.map(({ html, value }, i) => {
    const row = document.createElement('div');
    row.setAttribute('role', 'option');
    row.id = 'choice-' + i;
    row.setAttribute('aria-selected', value === selected);
    row.innerHTML = html;
    row.onpointermove = event => { if (event.pointerType === 'mouse') highlight(i, false); };
    row.onclick = () => choose(i);
    return row;
  }));
  (owner.closest('dialog') || document.body).append(list);
  list.hidden = false;
  position();
  if (owner) highlight(Math.max(0, rows.findIndex(row => row.value === selected)));
}

list.onmousedown = event => event.preventDefault();
document.addEventListener('pointerdown', event => {
  if (owner && !owner.contains(event.target) && !list.contains(event.target)) close();
}, true);
document.addEventListener('focusin', event => { if (owner && event.target !== owner) close(); });
document.addEventListener('input', event => { if (event.target === owner) close(); });
// A dialog's close event can arrive after the next field has opened its own list.
document.addEventListener('close', event => {
  if (owner && event.target.contains(owner) && !event.target.open) close();
}, true);
window.addEventListener('resize', position);
window.visualViewport?.addEventListener('resize', position);
document.addEventListener('scroll', event => {
  if (owner && event.target.contains(owner)) position();
}, true);

document.addEventListener('keydown', event => {
  if (event.isComposing) return;
  const key = event.key;
  if (!owner) {
    if (event.target.getAttribute('role') === 'combobox' && ['ArrowUp', 'ArrowDown'].includes(key)) {
      event.preventDefault();
      event.target.click();
    }
    return;
  }
  const typing = owner.tagName === 'INPUT';
  if (key === 'Tab') return close();
  if (key === 'Escape') close();
  else if (key === 'Enter' || (key === ' ' && !typing)) choose(active);
  else if (key === 'ArrowDown') highlight(Math.min(active + 1, items.length - 1));
  else if (key === 'ArrowUp') highlight(Math.max(active - 1, 0));
  else if (key === 'Home' && !typing) highlight(0);
  else if (key === 'End' && !typing) highlight(items.length - 1);
  else if (typing) return close();
  else if (key.length === 1 && !event.altKey && !event.metaKey && !event.ctrlKey) {
    const now = performance.now();
    prefix = (now - typedAt < 650 ? prefix : '') + key.toLowerCase();
    typedAt = now;
    const match = items.findIndex(item => item.text.toLowerCase().startsWith(prefix));
    if (match >= 0) highlight(match);
  } else return;
  event.preventDefault();
  event.stopPropagation();
}, true);
