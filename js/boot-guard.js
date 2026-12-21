/* Garde-fou de démarrage : affiche les vraies erreurs (sans les écraser) + un diagnostic. */
(function () {
  var errors = [];
  function paint() {
    var b = document.getElementById('rv-banner');
    if (!b) {
      b = document.createElement('div');
      b.id = 'rv-banner';
      b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:999;padding:10px 16px;background:#7f1d1d;color:#fff;font:14px system-ui;max-height:50vh;overflow:auto';
      document.body.appendChild(b);
    }
    b.textContent = errors.join('  |  ');
  }
  window.rvBanner = function (msg) {
    if (errors.indexOf(msg) === -1) errors.push(msg);
    paint();
  };
  window.addEventListener('error', function (e) {
    window.rvBanner('Erreur : ' + e.message + (e.filename ? ' (' + e.filename.split('/').pop().split('?')[0] + ':' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    window.rvBanner('Erreur : ' + ((e.reason && e.reason.message) || e.reason));
  });
  setTimeout(function () {
    if (window.__rvBooted) return;
    window.rvBanner("RetroVault n'a pas démarré. Diagnostic : protocole=" + location.protocol +
      ', contexte sécurisé=' + window.isSecureContext + ', IndexedDB=' + (typeof indexedDB !== 'undefined') +
      '. Essaie Ctrl+Maj+R, autorise les cookies/données de sites pour ce site, ou la navigation normale (pas privée).');
  }, 10000);
})();
