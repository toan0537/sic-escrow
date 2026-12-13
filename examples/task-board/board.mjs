// SPDX-License-Identifier: MIT
import { contract, loadPage, primary, statuses, usdc } from './escrow.mjs';

const byId = id => document.getElementById(id);
const explorer = 'https://basescan.org';
const tasks = byId('tasks');
const status = byId('status');
const rpc = byId('rpc');
const older = byId('older');
const message = byId('message');
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
let currentUrl = primary;
let before = Infinity;
let total = 0;

byId('contract').textContent = contract;
byId('contract').href = explorer + '/address/' + contract + '#readContract';
rpc.value = primary;
for (const name of statuses.slice(1)) status.add(new Option(name, name));

function relativeTime(deadline) {
  const seconds = deadline - Date.now() / 1000;
  const units = [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]];
  const [unit, scale] = units.find(([, size]) => Math.abs(seconds) >= size) || units.at(-1);
  return relative.format(Math.trunc(seconds / scale), unit);
}

function account(container, address) {
  if (!address) {
    container.textContent = 'Unassigned';
    return;
  }
  const link = document.createElement('a');
  link.textContent = address;
  link.href = explorer + '/address/' + address;
  container.append(link);
}

function short(address) {
  return address.slice(0, 6) + '…' + address.slice(-4);
}

function row(task, page) {
  const item = byId('task').content.firstElementChild.cloneNode(true);
  const field = selector => item.querySelector(selector);
  item.dataset.state = task.state;
  field('h2').textContent = '#' + task.id;
  field('.state').textContent = task.state;
  field('.locked').textContent = usdc(task.remaining);
  const link = field('.explorer');
  if (task.posted) {
    field('.posted').textContent = usdc(task.posted.amount);
    link.href = explorer + '/tx/' + task.posted.hash;
    link.title = 'TaskPosted transaction for task #' + task.id;
  } else {
    field('.posted').textContent = 'Unavailable';
    link.href = byId('contract').href;
    link.textContent = 'Contract ↗';
    link.title = 'TaskPosted log unavailable. Read getTask(' + task.id + ') on BaseScan.';
  }
  const time = field('time');
  time.dateTime = new Date(task.deadline * 1000).toISOString();
  time.textContent = time.dateTime.slice(0, 19).replace('T', ' ');
  time.nextElementSibling.textContent = relativeTime(task.deadline);
  const assignee = task.worker ? short(task.worker) : 'Unassigned';
  field('summary').textContent = short(task.poster) + ' → ' + assignee + ' · Spec hash';
  account(field('.poster'), task.poster);
  account(field('.worker'), task.worker);
  field('.spec').textContent = task.specHash;
  const detail = field('dl');
  const label = document.createElement('dt');
  label.textContent = 'Read at';
  const origin = document.createElement('dd');
  origin.textContent = 'Block ' + page.block + ' via ' + new URL(page.endpoint).host;
  detail.append(label, origin);
  return item;
}

function filter() {
  let shown = 0;
  for (const item of tasks.children) {
    item.hidden = Boolean(status.value && item.dataset.state !== status.value);
    if (!item.hidden) shown++;
  }
  const page = tasks.childElementCount;
  byId('count').textContent = shown + ' of ' + page + ' loaded' + (page < total ? ' · ' + total + ' total' : '');
}

async function update(append = false, url = currentUrl) {
  const controls = document.querySelectorAll('button, input');
  controls.forEach(control => control.disabled = true);
  message.textContent = append ? 'Reading older tasks…' : 'Reading the latest Base block…';
  message.className = '';
  try {
    const page = await loadPage(url, append ? before : Infinity);
    const rows = page.tasks.map(task => row(task, page));
    if (append) tasks.append(...rows);
    else tasks.replaceChildren(...rows);
    currentUrl = url;
    rpc.value = url;
    total = page.total;
    before = page.tasks.at(-1)?.id ?? 1;
    older.hidden = before <= 1;
    byId('version').textContent = page.version;
    const host = new URL(page.endpoint).host;
    const backup = new URL(url).href !== new URL(page.endpoint).href;
    byId('source').textContent = 'Last read · Block ' + page.block.toLocaleString('en-US') +
      ' via ' + host + (backup ? ' (fallback)' : '');
    byId('settings').open = false;
    message.textContent = total ? '' : 'No tasks have been posted.';
    filter();
  } catch (error) {
    const stale = tasks.childElementCount ? ' Showing previously loaded data.' : '';
    message.className = 'error';
    message.textContent = error.message + '.' + stale + ' Retry or choose another RPC endpoint.';
  } finally {
    controls.forEach(control => control.disabled = false);
  }
}

status.addEventListener('change', filter);
byId('refresh').addEventListener('click', () => update());
older.addEventListener('click', () => update(true));
document.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  update(false, rpc.value.trim());
});
setInterval(() => {
  for (const time of tasks.querySelectorAll('time')) {
    time.nextElementSibling.textContent = relativeTime(Date.parse(time.dateTime) / 1000);
  }
}, 15000);
update();
