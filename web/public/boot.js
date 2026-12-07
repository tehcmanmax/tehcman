// Runs before Angular so the first paint already has the right theme and language (no flash).
(function () {
  try {
    var t = localStorage.getItem('theme');
    var dark = t ? t === 'dark' : !window.matchMedia('(prefers-color-scheme: light)').matches;
    document.documentElement.classList.toggle('dark', dark);
    var l = localStorage.getItem('lang') || ((navigator.language || '').toLowerCase().indexOf('de') === 0 ? 'de' : 'en');
    document.documentElement.lang = l;
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
