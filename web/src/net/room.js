// Peer-to-peer rooms over WebRTC (Trystero; signaling through public Nostr
// relays, so there is no server of our own).
//
// One peer is the host: it runs the TEG server in its page. Every other peer
// talks only to the host, sending and receiving raw TEG protocol text.

import { joinRoom } from 'trystero';

const APP_ID = 'teg-wasm/tenes-empanadas-graciela';

/** A random, URL friendly room id. */
export function newRoomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
}

function open(roomId) {
  // identity 'none': two tabs of one browser are two players, which makes
  // trying it out on a single machine possible.
  const room = joinRoom({ appId: APP_ID, identity: 'none' }, roomId);
  const teg = room.makeAction('teg');
  const hello = room.makeAction('host');
  return { room, teg, hello };
}

/**
 * Host side. \p onPeer(peerId) must return { receive(text), hangup() } for a
 * new remote player; the returned function sends text to that player.
 */
export function hostRoom(roomId, { onPeer }) {
  const { room, teg, hello } = open(roomId);
  const peers = new Map();
  // room settings outside the TEG protocol (odds shown or not), sent with the
  // greeting and again to everyone when they change
  let settings = {};

  const attach = (peerId) => {
    if (peers.has(peerId)) return peers.get(peerId);
    const link = onPeer(peerId, (text) => teg.send(text, { target: peerId }));
    peers.set(peerId, link);
    return link;
  };

  room.onPeerJoin(({ peerId }) => {
    hello.send(settings, { target: peerId });
  });
  room.onPeerLeave(({ peerId }) => {
    const link = peers.get(peerId);
    peers.delete(peerId);
    link?.hangup();
  });
  teg.onMessage((text, { peerId }) => attach(peerId).receive(text));

  return {
    room,
    /** Room settings for every guest, now and for those who come later. */
    setSettings(value) {
      settings = { ...value };
      hello.send(settings);
    },
    /** Forget a peer the TEG server dropped. */
    drop(peerId) {
      peers.delete(peerId);
    },
    leave: () => room.leave(),
  };
}

/**
 * Guest side. Resolves once the host is found with
 * { send(text), onReceive(fn), onHostLost(fn), onSettings(fn), leave() };
 * onSettings gets the host's room settings now and whenever they change.
 */
export function joinGame(roomId, { timeoutMs = 30000 } = {}) {
  const { room, teg, hello } = open(roomId);
  let hostId = null;
  let receive = () => {};
  let lost = () => {};
  let settings = {};
  let onSettings = () => {};
  const pending = [];

  teg.onMessage((text, { peerId }) => {
    if (peerId !== hostId) return;
    receive(text);
  });
  room.onPeerLeave(({ peerId }) => {
    if (peerId === hostId) lost();
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      room.leave();
      reject(new Error('No se encontró al anfitrión de la sala.'));
    }, timeoutMs);

    hello.onMessage((data, { peerId }) => {
      if (hostId) {
        if (peerId === hostId) {
          settings = typeof data === 'object' && data ? data : {};
          onSettings(settings);
        }
        return;
      }
      hostId = peerId;
      settings = typeof data === 'object' && data ? data : {};
      clearTimeout(timer);
      for (const text of pending.splice(0)) teg.send(text, { target: hostId });
      resolve({
        send: (text) => teg.send(text, { target: hostId }),
        onReceive: (fn) => { receive = fn; },
        onHostLost: (fn) => { lost = fn; },
        onSettings: (fn) => { onSettings = fn; fn(settings); },
        leave: () => room.leave(),
      });
    });
  });
}
