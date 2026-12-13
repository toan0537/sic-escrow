// SPDX-License-Identifier: MIT
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contract, loadPage, primary, usdc } from './escrow.mjs';

const word = value => BigInt(value).toString(16).padStart(64, '0');
const encode = (...values) => '0x' + values.map(word).join('');
const version = encode(32, 15) + Buffer.from('SICEscrow-0.3.0').toString('hex').padEnd(64, '0');

function reply(request) {
  const { id, method, params } = request;
  if (method === 'eth_chainId') return { id, result: '0x2105' };
  if (method === 'eth_getBlockByNumber') {
    return { id, result: { number: '0x2710', timestamp: '0x3e8' } };
  }
  if (method === 'eth_getLogs') {
    const { topics } = params[0];
    if (Number(topics[1]) === 2) return { id, error: { code: -32011 } };
    return { id, result: [{
      address: contract, topics: [...topics, encode(11)],
      transactionHash: encode(42), data: encode(5000000, 2000, 9, 50),
    }] };
  }
  assert.equal(method, 'eth_call');
  const { to, data } = params[0];
  assert.equal(to, contract);
  if (data === '0xffa1ad74') return { id, result: version };
  assert.equal(params[1], '0x2710');
  if (data === '0xfdc3d8d7') return { id, result: encode(3) };
  assert.equal(data.slice(0, 10), '0x1d65e77e');
  const open = data.endsWith('2');
  return { id, result: encode(11, open ? 0 : 22, open ? 1250000 : 0, 2000,
    900, open ? 0 : 950, 50, open ? 1 : 5, 9, 0, 0) };
}

test('out-of-order RPC replies, original value after settlement, partial log failure', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (_, options) => {
    const requests = JSON.parse(options.body);
    return Response.json(requests.map(reply).reverse());
  });
  const { tasks, version: release } = await loadPage();
  assert.equal(mock.mock.callCount(), 4);
  assert.equal(release, 'SICEscrow-0.3.0');
  assert.deepEqual(tasks.map(task => task.id), [2, 1]);
  assert.equal(tasks[0].state, 'Open');
  assert.equal(tasks[0].worker, null);
  assert.equal(tasks[0].posted, null);
  assert.equal(usdc(tasks[0].remaining), '1.25');
  assert.equal(tasks[1].state, 'Accepted');
  assert.equal(usdc(tasks[1].posted.amount), '5.00');
  assert.equal(usdc(tasks[1].remaining), '0.00');
  assert.equal(usdc(1n), '0.000001');
});

test('HTTP 429 retries once on the alternate endpoint', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith(primary)) return new Response('', { status: 429 });
    return Response.json(JSON.parse(options.body).map(reply));
  });
  const page = await loadPage(primary, 2);
  assert.equal(mock.mock.callCount(), 5);
  assert.equal(page.tasks.length, 1);
  assert.equal(page.tasks[0].id, 1);
  assert.equal(page.endpoint, 'https://mainnet.base.org');
});

test('stops if both endpoints are down and rejects non-HTTPS endpoints locally', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(loadPage('http://example.com'), /HTTPS/);
  await assert.rejects(loadPage(), /Both Base endpoints failed/);
  assert.equal(mock.mock.callCount(), 2);
});
