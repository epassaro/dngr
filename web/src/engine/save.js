// The host's saved game, in this browser (IndexedDB).
//
// One game is kept: the last one this browser hosted. It holds the server's
// memory (gzip, mostly zeros) and what the host needs to resume it; see
// TegHost.restore(). Saving is asynchronous and the newest save wins.

const DB = 'teg-saves';
const STORE = 'games';
const KEY = 'last';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, action) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

let writing = null; // the save being written
let next = null; // the newest save waiting for it

/** Keep \p save (with its memory as a Uint8Array) for room \p room. */
export function saveGame(room, save) {
  next = { room, save };
  if (!writing) {
    writing = (async () => {
      while (next) {
        const { room: r, save: s } = next;
        next = null;
        try {
          const memory = await pipe(s.memory, new CompressionStream('gzip'));
          await run('readwrite', (store) => store.put({ ...s, room: r, memory, savedAt: Date.now() }, KEY));
        } catch (e) {
          console.warn('could not save the game', e);
        }
      }
      writing = null;
    })();
  }
}

/** The saved game of room \p room, or null. */
export async function loadGame(room) {
  try {
    const saved = await run('readonly', (store) => store.get(KEY));
    if (!saved || saved.room !== room) return null;
    return { ...saved, memory: await pipe(saved.memory, new DecompressionStream('gzip')) };
  } catch (e) {
    console.warn('could not load the saved game', e);
    return null;
  }
}

/** The saved game of any room, without its memory (to offer it), or null. */
export async function lastGame() {
  try {
    const saved = await run('readonly', (store) => store.get(KEY));
    return saved ? { ...saved, memory: null } : null;
  } catch (e) {
    console.warn('could not read the saved game', e);
    return null;
  }
}

/** Forget the saved game (it ended). */
export async function deleteGame() {
  next = null;
  await writing;
  try {
    await run('readwrite', (store) => store.delete(KEY));
  } catch (e) {
    console.warn('could not delete the saved game', e);
  }
}
