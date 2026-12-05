/* Runs first, in <head>: applies the saved theme/language before the page paints (no flash). */
(function () {
  try {
    var t = localStorage.getItem('v-theme');
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    if (localStorage.getItem('v-lang') === 'bn') document.documentElement.setAttribute('lang', 'bn');
  } catch (e) { /* storage blocked: stay on defaults */ }
})();
