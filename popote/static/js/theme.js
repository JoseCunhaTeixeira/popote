// Thème clair, sombre ou automatique (selon le téléphone ou l'ordinateur).
// Chargé avant la page pour éviter un flash de couleur au démarrage.
(function () {
  var CLE = 'popote.theme';
  var systeme = window.matchMedia('(prefers-color-scheme: dark)');
  var choix = 'auto';
  try {
    choix = JSON.parse(localStorage.getItem(CLE)) || 'auto';
  } catch (e) {
    choix = 'auto';
  }

  function effectif() {
    return choix === 'auto' ? (systeme.matches ? 'sombre' : 'clair') : choix;
  }

  function appliquer() {
    var theme = effectif();
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'sombre' ? '#171a1f' : '#ffffff');
    document.dispatchEvent(new CustomEvent('popote:theme', { detail: { choix: choix, theme: theme } }));
  }

  systeme.addEventListener('change', function () {
    if (choix === 'auto') appliquer();
  });

  window.popoteTheme = {
    choix: function () { return choix; },
    effectif: effectif,
    choisir: function (valeur) {
      choix = valeur === 'clair' || valeur === 'sombre' ? valeur : 'auto';
      try {
        localStorage.setItem(CLE, JSON.stringify(choix));
      } catch (e) { /* stockage indisponible */ }
      appliquer();
    },
  };

  appliquer();
})();
