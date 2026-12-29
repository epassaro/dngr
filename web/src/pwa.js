// The installable app: registers the service worker (sw.js), brings new
// versions in when nobody is playing, and offers to install.

/**
 * \p canUpdate() tells if the page may be reloaded with a new version now:
 * false during a game, or with a saved one that only this version can resume.
 */
export async function startPwa({ canUpdate, installButton }) {
  // Chrome's own "install" offer, kept for the button of the home screen
  let offer = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e;
    installButton.hidden = false;
  });
  addEventListener('appinstalled', () => { installButton.hidden = true; });
  installButton.onclick = async () => {
    installButton.hidden = true;
    await offer?.prompt();
    offer = null;
  };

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
