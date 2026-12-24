/*
 * Storyboards for the tests of a picture carried on from one scene into the next; not a test file of their own.
 */

/**
 * A log and a ring that are each carried on into a scene which adds one entry or key that is wide in the handwriting
 * (the probe the review of the second round found the cut with).
 */
export const CARRIED = {
  schemaVersion: 1,
  topicId: 'carried-pieces',
  title: 'Carried Pieces',
  kicker: 'Probe',
  hook: 'Same picture, next scene',
  youtube: {en: {title: 'Carried pieces', description: 'A carried log and a carried ring.', tags: ['probe'], hashtags: ['#probe']}},
  scenes: [
    {
      id: 'log1',
      visual: {
        type: 'log',
        capacity: 5,
        lanes: [
          {id: 'lead', kind: 'database', label: 'leader'},
          {id: 'f1', kind: 'database', label: 'follower'},
        ],
        steps: [
          {at: '@start', do: 'append', lane: 'lead', text: 'x=1'},
          {at: 'two', do: 'append', lane: 'lead', text: 'y=2'},
          {at: 'copy', do: 'replicate', from: 'lead', to: ['f1']},
        ],
      },
      narration: {en: 'The leader starts with one entry. It writes {two}a second entry to its log, and then it {copy}copies both entries to the follower, which now holds the same two entries in the same order as the leader does.'},
    },
    {
      id: 'log2',
      visual: {
        type: 'log',
        capacity: 5,
        lanes: [
          {id: 'lead', kind: 'database', label: 'leader'},
          {id: 'f1', kind: 'database', label: 'follower'},
        ],
        steps: [
          {at: '@start', do: 'append', lane: 'lead', text: 'x=1'},
          {at: '@start', do: 'append', lane: 'lead', text: 'y=2'},
          {at: '@start', do: 'replicate', from: 'lead', to: ['f1']},
          {at: 'more', do: 'append', lane: 'lead', text: 'WWW'},
        ],
      },
      narration: {en: 'Both logs agree so far. Then a third write {more}arrives at the leader, and for a moment the follower is one entry behind it, until the next copy goes out and the two logs agree again.'},
    },
    {
      id: 'ring1',
      visual: {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'node-A', pos: 10, color: 'cyan'},
          {id: 'b', label: 'node-B', pos: 130, color: 'violet'},
          {id: 'c', label: 'node-C', pos: 250, color: 'amber'},
        ],
        keys: [
          {id: 'k1', label: 'user:7', pos: 60},
          {id: 'k2', label: 'cart:3', pos: 190},
        ],
        steps: [
          {at: '@start', do: 'place', keys: ['k1', 'k2']},
          {at: 'hot', do: 'highlight', ids: ['k1'], color: 'pink'},
        ],
      },
      narration: {en: 'Now a hash ring with three nodes and two keys. Each key belongs to the next node clockwise from it. This {hot}key here belongs to node B, because node B is the first node after it.'},
    },
    {
      id: 'ring2',
      visual: {
        type: 'ring',
        nodes: [
          {id: 'a', label: 'node-A', pos: 10, color: 'cyan'},
          {id: 'b', label: 'node-B', pos: 130, color: 'violet'},
          {id: 'c', label: 'node-C', pos: 250, color: 'amber'},
        ],
        keys: [
          {id: 'k1', label: 'user:7', pos: 60},
          {id: 'k2', label: 'cart:3', pos: 190},
          {id: 'k3', label: 'WWWWWW', pos: 310},
        ],
        steps: [
          {at: '@start', do: 'place', keys: ['k1', 'k2']},
          {at: 'third', do: 'place', keys: ['k3']},
        ],
      },
      narration: {en: 'The same ring, the same two keys. Then a {third}third key drops onto the ring, and it walks clockwise to node A, the first node after it, while the other keys stay where they are.'},
    },
  ],
};

/**
 * A diagram carried on into a scene which stores one more row under a box, wide in the handwriting (the probe the
 * review of the third round found the cut with).
 */
export const CARRIED_ROWS = {
  schemaVersion: 1,
  topicId: 'carried-rows',
  title: 'Carried Rows',
  kicker: 'Probe',
  hook: 'Same picture, next scene',
  youtube: {en: {title: 'Carried rows', description: 'Rows stored under a box, carried into the next scene.', tags: ['probe'], hashtags: ['#probe']}},
  scenes: [
    {
      id: 'diag1',
      visual: {
        type: 'diagram',
        rows: [['api'], ['db']],
        nodes: [
          {id: 'api', kind: 'server', label: 'API'},
          {id: 'db', kind: 'database', label: 'Store'},
        ],
        edges: [{from: 'api', to: 'db'}],
        steps: [
          {at: '@start', do: 'store', id: 'db', text: 'x=1'},
          {at: '@start', do: 'store', id: 'db', text: 'id:7'},
          {at: '@start', do: 'store', id: 'db', text: 'v1'},
          {at: 'write', do: 'send', path: ['api', 'db']},
        ],
      },
      narration: {en: 'The API keeps its data in a store, which already holds three rows. When a request comes in, the API {write}sends a write down to the store, and the store keeps it safe for later.'},
    },
    {
      id: 'diag2',
      visual: {
        type: 'diagram',
        rows: [['api'], ['db']],
        nodes: [
          {id: 'api', kind: 'server', label: 'API'},
          {id: 'db', kind: 'database', label: 'Store'},
        ],
        edges: [{from: 'api', to: 'db'}],
        steps: [
          {at: '@start', do: 'store', id: 'db', text: 'x=1'},
          {at: '@start', do: 'store', id: 'db', text: 'id:7'},
          {at: '@start', do: 'store', id: 'db', text: 'v1'},
          {at: 'more', do: 'store', id: 'db', text: 'WWWWWWWW'},
        ],
      },
      narration: {en: 'The same store a moment later. Another row {more}lands under it, a long one this time, and the store shows its newest rows, one under the other, in the order they came in.'},
    },
  ],
};
