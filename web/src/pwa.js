// The installable app: registers the service worker (sw.js), brings new
// versions in when nobody is playing, and offers to install.

/**
 * \p canUpdate() tells if the page may be reloaded with a new version now:
 * false during a game, or with a saved one that only this version can resume.
 */
export async function startPwa({ canUpdate, installButtons }) {
  const show = (yes) => { for (const b of installButtons) b.hidden = !yes; };
  // Chrome's own "install" offer, kept for our own buttons (home screen and ⚙ menu)
  let offer = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e;
    show(true);
  });
  addEventListener('appinstalled', () => show(false));
  for (const b of installButtons) {
    b.onclick = async () => {
      show(false); // an offer works once; Chrome makes another if it is declined
      await offer?.prompt();
      offer = null;
    };
  }

  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  let updating = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) location.reload();
  });
  const update = async (worker) => {
    if (!navigator.serviceWorker.controller) return;
    // more than once: right after a load the page left behind still counts as
    // another tab, and the worker says no
    for (let i = 0; i < 5 && worker.state === 'installed'; i++) {
      if (!await canUpdate()) return;
      updating = true;
      worker.postMessage('update');
      await new Promise((r) => { setTimeout(r, 700); });
    }
  };
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    if (reg.waiting) update(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') update(worker);
      });
    });
  } catch (e) {
    console.warn('no service worker', e);
  }
}
