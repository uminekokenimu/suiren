/**
 * The priority queue of the search of a route (routesearch.ts).
 */

/**
 * Priority queue of the A* search: a min-heap of entry numbers over typed
 * arrays, ordered by estimated total cost (f), ties broken by insertion
 * order (the entry number), so searches are deterministic. Since no two
 * entries tie in both, the order in which entries leave the queue does not
 * depend on how the heap is laid out; the heap keeps each entry's f next to
 * its number, so that sifting reads no other array (DD-091). One queue is
 * allocated per routing pass and reused by every search.
 */
export interface Queue {
  /** Cost so far per entry */
  g: Float64Array;
  /** Grid state (point * 4 + direction), or -1 for a finished route */
  state: Int32Array;
  /** Target index for a finished route, otherwise -1 */
  goal: Int32Array;
  /** Last grid state of a finished route, otherwise -1 */
  from: Int32Array;
  /** Heap of entry numbers */
  heap: Int32Array;
  /** Estimated total cost (g + heuristic) of the entry at each place of the heap */
  heapF: Float64Array;
  /** Entries created in the current search */
  count: number;
  /** Entries in the heap */
  size: number;
}

export function newQueue(capacity = 1024): Queue {
  return {
    g: new Float64Array(capacity),
    state: new Int32Array(capacity),
    goal: new Int32Array(capacity),
    from: new Int32Array(capacity),
    heap: new Int32Array(capacity),
    heapF: new Float64Array(capacity),
    count: 0,
    size: 0,
  };
}

/**
 * Adds an entry to the queue.
 */
export function queuePush(q: Queue, f: number, g: number, state: number, goal: number, from: number): void {
  if (q.count === q.g.length) {
    const grow = <T extends Float64Array | Int32Array>(old: T): T => {
      const bigger = new (old.constructor as { new (n: number): T })(old.length * 2);
      bigger.set(old);
      return bigger;
    };
    q.g = grow(q.g);
    q.state = grow(q.state);
    q.goal = grow(q.goal);
    q.from = grow(q.from);
    q.heap = grow(q.heap);
    q.heapF = grow(q.heapF);
  }
  const id = q.count++;
  q.g[id] = g;
  q.state[id] = state;
  q.goal[id] = goal;
  q.from[id] = from;
  const heap = q.heap;
  const heapF = q.heapF;
  let k = q.size++;
  // The new entry is the latest, so it goes above a parent only on a lower f
  while (k > 0) {
    const parent = (k - 1) >> 1;
    if (!(f < heapF[parent])) break;
    heap[k] = heap[parent];
    heapF[k] = heapF[parent];
    k = parent;
  }
  heap[k] = id;
  heapF[k] = f;
}

/**
 * Removes the smallest entry (lower f first, then the earlier entry) and
 * returns its number, or -1 when empty.
 */
export function queuePop(q: Queue): number {
  if (q.size === 0) return -1;
  const heap = q.heap;
  const heapF = q.heapF;
  const top = heap[0];
  const size = --q.size;
  const last = heap[size];
  const lastF = heapF[size];
  let k = 0;
  for (;;) {
    const l = 2 * k + 1;
    if (l >= size) break;
    const r = l + 1;
    let m = l;
    if (r < size && (heapF[r] < heapF[l] || (heapF[r] === heapF[l] && heap[r] < heap[l]))) m = r;
    if (!(heapF[m] < lastF || (heapF[m] === lastF && heap[m] < last))) break;
    heap[k] = heap[m];
    heapF[k] = heapF[m];
    k = m;
  }
  heap[k] = last;
  heapF[k] = lastF;
  return top;
}
