// SPDX-License-Identifier: MIT
// Selectors and event layout follow SICEscrow 0.3 (src/SICEscrow.sol).
export const contract = '0x6a156bb17046cb941b79ac7691b242163f98a472';
export const primary = 'https://base-rpc.publicnode.com';
const fallback = 'https://mainnet.base.org';
const postedTopic = '0x07de8ee6900cae3cc430b65d983b76e725019e9352ace666ad09cfbafe5c0c96';
export const statuses = ['None', 'Open', 'Assigned', 'Submitted', 'Disputed',
  'Accepted', 'Refunded', 'Resolved', 'Cancelled'];
const pageSize = 10;

export function usdc(value) {
  const digits = value.toString().padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return digits.slice(0, -6) + '.' + fraction;
}

function words(hex, count) {
  if (typeof hex !== 'string' || !/^0x[0-9a-f]+$/i.test(hex) || hex.length !== 2 + 64 * count) {
    throw new Error('Invalid contract response');
  }
  return hex.slice(2).toLowerCase().match(/.{64}/g).map(word => '0x' + word);
}

export function decodeTask(id, data) {
  const [poster, worker, amount, deadline, postedAt, , , status, specHash] = words(data, 11);
  const state = statuses[Number(status)];
  if (!state || state === 'None' || Number(deadline) > 8640000000000 || Number(postedAt) > Number(deadline)) {
    throw new Error('Unexpected fields for task ' + id);
  }
  return {
    id, state, specHash, remaining: BigInt(amount),
    deadline: Number(deadline), postedAt: Number(postedAt),
    poster: '0x' + poster.slice(-40),
    worker: BigInt(worker) === 0n ? null : '0x' + worker.slice(-40),
  };
}

function read(data, block = 'latest') {
  return { method: 'eth_call', params: [{ to: contract, data }, block] };
}

async function batch(endpoint, requests, optional = false) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    signal: AbortSignal.timeout(8500),
    body: JSON.stringify(requests.map((request, id) => ({ jsonrpc: '2.0', id, ...request }))),
  });
  if (!response.ok) throw new Error('RPC HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Batch requests unavailable');
  const byId = new Map(rows.map(row => [row.id, row]));
  if (byId.size !== rows.length) throw new Error('Duplicate RPC response');
  return requests.map((request, id) => {
    const row = byId.get(id);
    if (row && !row.error && row.result != null) return row.result;
    if (optional) return [];
    throw new Error('RPC failed for ' + request.method);
  });
}

function eventQuery(task, head) {
  // Narrow lookup for the current Base cadence. A miss leaves the original
  // amount unknown instead of misreporting a settled task as a zero-value job.
  const height = Number(head.number);
  const estimate = height - 5 * (Number(head.timestamp) - task.postedAt);
  const from = Math.max(0, estimate - 32);
  const to = Math.min(height, Math.max(0, estimate + 32));
  const id = '0x' + task.id.toString(16).padStart(64, '0');
  return { method: 'eth_getLogs', params: [{
    address: contract, topics: [postedTopic, id],
    fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16),
  }] };
}

function receipt(task, logs) {
  if (!Array.isArray(logs)) return null;
  for (const log of logs) {
    if (log.removed || log.address?.toLowerCase() !== contract ||
        log.topics?.[0] !== postedTopic || Number(log.topics[1]) !== task.id ||
        log.topics[2]?.slice(-40).toLowerCase() !== task.poster.slice(2) ||
        !/^0x[0-9a-f]{64}$/i.test(log.transactionHash)) continue;
    const [gross, deadline, spec] = words(log.data, 4);
    if (task.specHash === spec && Number(deadline) === task.deadline) {
      return { amount: BigInt(gross), hash: log.transactionHash };
    }
  }
  return null;
}

async function snapshot(endpoint, before) {
  const [chain, head, encoded] = await batch(endpoint, [
    { method: 'eth_chainId', params: [] },
    { method: 'eth_getBlockByNumber', params: ['latest', false] },
    read('0xffa1ad74'), // VERSION()
  ]);
  if (Number(chain) !== 8453) throw new Error('Expected Base mainnet');
  const [offset, length, bytes] = words(encoded, 3);
  const version = String.fromCharCode(...bytes.slice(2, 2 + 2 * Number(length))
    .match(/../g).map(byte => parseInt(byte, 16)));
  if (Number(offset) !== 32 || version !== 'SICEscrow-0.3.0') throw new Error('Unexpected contract version');
  // Use one block tag for the count and every task in this page.
  const [next] = await batch(endpoint, [read('0xfdc3d8d7', head.number)]);
  const total = Number(words(next, 1)[0]) - 1;
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid task count');
  const top = Math.min(total, before - 1);
  const ids = Array.from({ length: Math.min(top, pageSize) }, (_, i) => top - i);
  const result = { version, total, block: Number(head.number), endpoint, tasks: [] };
  if (!ids.length) return result;
  const rows = await batch(endpoint, ids.map(id =>
    read('0x1d65e77e' + id.toString(16).padStart(64, '0'), head.number)));
  const tasks = rows.map((row, i) => decodeTask(ids[i], row));
  const events = await batch(endpoint, tasks.map(task => eventQuery(task, head)), true)
    .catch(() => []);
  for (const [i, task] of tasks.entries()) {
    try {
      task.posted = receipt(task, events[i]);
    } catch {
      task.posted = null;
    }
  }
  return { ...result, tasks };
}

export async function loadPage(url = primary, before = Infinity) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
    throw new Error('Enter a public HTTPS RPC URL without credentials');
  }
  const second = endpoint.origin === primary ? fallback : primary;
  try {
    return await snapshot(endpoint.href, before);
  } catch (first) {
    try {
      return await snapshot(second, before);
    } catch (last) {
      throw new Error('Both Base endpoints failed. ' + first.message + ' / ' + last.message);
    }
  }
}
