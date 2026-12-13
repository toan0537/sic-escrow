# SIC task board

The board reads SICEscrow 0.3 on Base mainnet using the browser's Fetch API.
Open a task's disclosure to see its full poster, worker, spec hash and source block.
The BaseScan link opens its posting transaction when the event is available.

## Run

From the repository root, run `python -m http.server 8000 --bind 127.0.0.1` and
open [the board](http://127.0.0.1:8000/examples/task-board/). A static HTTP
server must serve `.mjs` files as JavaScript. For GitHub Pages, publish the
repository root from your chosen branch and open
`https://<account>.github.io/<repository>/examples/task-board/`.
Alternatively, publish this directory alone and open its root URL.

## Check the data

1. Select **All statuses**. At Base block 69,627,299, tasks 1–4 were Accepted.
   The posted amounts in ID order were 1, 5, 5 and 5 USDC. Each had 0 USDC
   remaining in escrow. Compare the [task 2 posting](https://basescan.org/tx/0x8ea6660e0d08eda190e46a6ab3902e4b093d874dcafaf5caca50af816a106bb5)
   to the current value of `getTask(2)` on the linked contract.
2. Select **Open**, then **Accepted**. The filter applies to loaded tasks.
   Load older tasks to extend the search. Refresh resets to the newest ten.
3. Run the offline tests with Node 22 or newer via
   `node --test examples/task-board/escrow.test.mjs`. Fixtures cover an open
   task, settlement, absent logs, shuffled replies, rate limits and failure
   of both endpoints.

## Read behavior

Each page pins the task count and task reads to a block and batches up to ten
IDs. The default endpoint is `https://base-rpc.publicnode.com`. A failed read
tries `https://mainnet.base.org` once. With a custom public HTTPS endpoint,
the default becomes the fallback. Choose a browser-accessible RPC with batch
support. The browser sends the reads directly to that provider. Settings last
until reload. Only the relative deadline labels update on a timer.

Settled tasks can have zero balance. To recover the posted amount the board
queries a small block window around the posting timestamp at Base's current
cadence. It checks the event against the task ID, poster, deadline and spec
hash. If the RPC omits a log or the estimate misses it, the amount reads
**Unavailable** and the explorer link opens the contract. Posted amounts are
gross. Actual worker proceeds depend on settlement and protocol fees.

MIT licensed under the [repository license](../../LICENSE).
