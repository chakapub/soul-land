// Register Service Worker & Handle PWA Installation
if ('serviceWorker' in navigator) {
  const hostname = window.location.hostname;
  const isDevOrPreview = hostname.includes('.run.app') || hostname === 'localhost' || hostname === '127.0.0.1';

  if (isDevOrPreview) {
    // Unregister any existing service workers during development/preview to prevent caching issues
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (let registration of registrations) {
        registration.unregister().then((success) => {
          if (success) {
            console.log('[PWA] Unregistered active service worker in preview environment.');
          }
        });
      }
    }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          console.log('[PWA] Service Worker registered successfully:', reg.scope);
          // Auto update check
          reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            if (installingWorker) {
              installingWorker.onstatechange = () => {
                if (installingWorker.state === 'installed') {
                  if (navigator.serviceWorker.controller) {
                    console.log('[PWA] New content available; please refresh.');
                  }
                }
              };
            }
          };
        })
        .catch((err) => {
          console.error('[PWA] Service Worker registration failed:', err);
        });
    });
  }
}

// Global PWA Install Deferred Prompt Listener
window.deferredPWAInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.deferredPWAInstallPrompt = e;
  window.dispatchEvent(new CustomEvent('pwa-installable'));
  console.log('[PWA] App is ready for installation!');
});

window.addEventListener('appinstalled', () => {
  window.deferredPWAInstallPrompt = null;
  console.log('[PWA] Chakrapub app was successfully installed!');
  window.dispatchEvent(new CustomEvent('pwa-installed'));
});

