/* Velora UI layer (shop + admin): dark mode, English / বাংলা switch, scroll animations.
   Needs assets/js/theme-init.js in <head> (prevents a flash) and, for Bengali, a dictionary in window.VUI_DICT. */
(function () {
  'use strict';
  var root = document.documentElement;
  var isAdmin = /\/admin\//.test(location.pathname);
  var LS = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  var dict = window.VUI_DICT || {};
  var lang = LS('v-lang') === 'bn' ? 'bn' : 'en';
  var theme = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

  /* ---------- theme ---------- */
  function setTheme(t) { theme = t; root.setAttribute('data-theme', t); LS('v-theme', t); paintButtons(); }

  /* ---------- language ---------- */
  var BN = '০১২৩৪৫৬৭৮৯';
  var digits = function (s) { return s.replace(/(?<![A-Za-z0-9_#-])\d+(?![A-Za-z])/g, function (m) { return m.replace(/\d/g, function (d) { return BN[d]; }); }); };
  var patterns = [
    [/^(\d+) styles?$/, function (m) { return m[1] + 'টি স্টাইল'; }],
    [/^(\d+) shirts?$/, function (m) { return m[1] + 'টি শার্ট'; }],
    [/^Save (\d+)%$/, function (m) { return m[1] + '% সাশ্রয়'; }],
    [/^Save (৳[\d,]+)$/, function (m) { return m[1] + ' সাশ্রয়'; }],
    [/^Up to (\d+)% off$/, function (m) { return 'সর্বোচ্চ ' + m[1] + '% ছাড়'; }],
    [/^Free over (৳[\d,]+)$/, function (m) { return m[1] + '-এর বেশি হলে ফ্রি'; }],
    [/^Only (\d+) left$/, function (m) { return 'মাত্র ' + m[1] + 'টি বাকি'; }],
    [/^(\d+) items?$/, function (m) { return m[1] + 'টি পণ্য'; }],
    [/^(\d+) order\(s\) waiting to be confirmed$/, function (m) { return m[1] + 'টি অর্ডার নিশ্চিত করার অপেক্ষায়'; }],
    [/^(\d+) bKash\/Nagad payment\(s\) to verify$/, function (m) { return m[1] + 'টি বিকাশ/নগদ পেমেন্ট যাচাই বাকি'; }],
    [/^(\d+) yesterday$/, function (m) { return 'গতকাল ' + m[1]; }],
    [/^Low stock: (.+) \((\d+) left\)$/, function (m) { return 'কম স্টক: ' + m[1] + ' (বাকি ' + m[2] + ')'; }],
    [/^Order (VL\w+)$/, function (m) { return 'অর্ডার ' + m[1]; }],
    [/^Showing (\d+) shirts$/, function (m) { return m[1] + 'টি শার্ট দেখানো হচ্ছে'; }],
    [/^Free delivery on orders over (৳[\d,]+) ·?$/, function (m) { return m[1] + '-এর বেশি অর্ডারে ফ্রি ডেলিভারি ·'; }]
  ];
  function tr(raw) {
    var t = raw.replace(/\s+/g, ' ').trim();
    if (!t) return null;
    var out = dict[t];
    if (out == null) for (var i = 0; i < patterns.length; i++) { var m = patterns[i][0].exec(t); if (m) { out = patterns[i][1](m); break; } }
    if (out == null) out = t;
    out = digits(out);
    return out === t ? null : out;
  }
  var origText = new WeakMap(), ATTRS = ['placeholder', 'aria-label', 'title'];
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, NOSCRIPT: 1 };
  function skip(el) { return !el || SKIP[el.tagName] || (el.closest && el.closest('[data-no-i18n]')); }

  function applyNode(n) {
    if (n.nodeType === 3) {
      var p = n.parentNode; if (skip(p)) return;
      var cur = n.nodeValue;
      if (lang === 'bn') {
        var o = origText.has(n) && origText.get(n).out === cur ? origText.get(n).src : cur;
        var r = tr(o);
        if (r != null) { var lead = /^\s*/.exec(o)[0], trail = /\s*$/.exec(o)[0]; origText.set(n, { src: o, out: lead + r + trail }); n.nodeValue = lead + r + trail; }
      } else if (origText.has(n) && origText.get(n).out === cur) { n.nodeValue = origText.get(n).src; origText.delete(n); }
      return;
    }
    if (n.nodeType !== 1 || skip(n)) return;
    ATTRS.forEach(function (a) {
      if (!n.hasAttribute(a)) return;
      var k = 'data-i18n-' + a, cur = n.getAttribute(a);
      if (lang === 'bn') { var src = n.hasAttribute(k) ? n.getAttribute(k) : cur; var r = tr(src); if (r != null) { n.setAttribute(k, src); n.setAttribute(a, r); } }
      else if (n.hasAttribute(k)) { n.setAttribute(a, n.getAttribute(k)); n.removeAttribute(k); }
    });
    for (var c = n.firstChild; c; c = c.nextSibling) applyNode(c);
  }
  var titleSrc = document.title;
  function applyAll() {
    obs.disconnect();
    applyNode(document.body);
    if (lang === 'bn') { var r = tr(titleSrc); if (r) document.title = r; } else document.title = titleSrc;
    root.setAttribute('lang', lang === 'bn' ? 'bn' : 'en');
    observe();
  }
  var pending = false, queue = [];
  var obs = new MutationObserver(function (list) {
    if (lang !== 'bn') return;
    list.forEach(function (m) { if (m.type === 'characterData') queue.push(m.target); else m.addedNodes.forEach(function (n) { queue.push(n); }); });
    if (!pending) { pending = true; requestAnimationFrame(function () { pending = false; obs.disconnect(); queue.splice(0).forEach(function (n) { if (document.contains(n)) applyNode(n); }); observe(); }); }
  });
  function observe() { obs.observe(document.body, { childList: true, subtree: true, characterData: true }); }
  function setLang(l) {
    lang = l; LS('v-lang', l);
    if (l === 'bn' && !document.getElementById('bn-font')) {
      var k = document.createElement('link'); k.id = 'bn-font'; k.rel = 'stylesheet'; k.href = 'https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600&display=swap'; document.head.appendChild(k);
    }
    applyAll(); paintButtons();
  }

  /* ---------- toggle buttons ---------- */
  var SUN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  var MOON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  function paintButtons() {
    var tb = document.getElementById('vThemeBtn'), lb = document.getElementById('vLangBtn');
    if (tb) { tb.innerHTML = theme === 'dark' ? SUN : MOON; var l1 = lang === 'bn' ? (theme === 'dark' ? 'লাইট মোড' : 'ডার্ক মোড') : (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); tb.setAttribute('aria-label', l1); tb.title = l1; tb.setAttribute('aria-pressed', theme === 'dark'); }
    if (lb) { lb.textContent = lang === 'bn' ? 'EN' : 'বাং'; var l2 = lang === 'bn' ? 'Switch to English' : 'বাংলায় দেখুন'; lb.setAttribute('aria-label', l2); lb.title = l2; }
  }
  function addButtons() {
    var host = document.querySelector(isAdmin ? '.top-right' : '.tools');
    if (!host || document.getElementById('vThemeBtn')) return;
    var cls = isAdmin ? 'ibtn' : 'icon-btn';
    var t = document.createElement('button'); t.type = 'button'; t.id = 'vThemeBtn'; t.className = cls + ' v-toggle'; t.setAttribute('data-no-i18n', '');
    var l = document.createElement('button'); l.type = 'button'; l.id = 'vLangBtn'; l.className = cls + ' v-toggle v-lang'; l.setAttribute('data-no-i18n', '');
    host.insertBefore(l, host.firstChild); host.insertBefore(t, host.firstChild);
    t.addEventListener('click', function () { setTheme(theme === 'dark' ? 'light' : 'dark'); });
    l.addEventListener('click', function () { setLang(lang === 'bn' ? 'en' : 'bn'); });
    paintButtons();
  }

  /* ---------- scroll animations ---------- */
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var REVEAL = isAdmin ? '.page-head, .stat, .card, .toolbar, .table-wrap tbody tr' : '.sec-head, .grid > .card, .col-grid > *, .feat, .quote, .trust-row > div, .promo, .newsletter, .box, .summary, .page-head, .pdp-info, .gallery, .cart-row';
  var io = !reduce && 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }) : null;
  function scan(scope) {
    if (!io) return;
    var i = 0;
    (scope || document).querySelectorAll(REVEAL).forEach(function (el) {
      if (el.classList.contains('reveal')) return;
      el.classList.add('reveal'); el.style.setProperty('--d', Math.min(i++ % 8, 7) * 60 + 'ms'); io.observe(el);
    });
  }
  function countUps() {
    if (reduce) return;
    document.querySelectorAll('[data-count]').forEach(function (el) {
      if (el.dataset.done) return; el.dataset.done = 1;
      var end = Number(el.dataset.count) || 0, pre = el.dataset.prefix || '', t0 = performance.now(), dur = 900;
      (function tick(t) { var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = pre + Math.round(end * e).toLocaleString('en-US'); if (p < 1) requestAnimationFrame(tick); })(t0);
    });
  }

  function boot() {
    root.classList.add('js-anim');
    addButtons(); scan(); countUps();
    if (lang === 'bn') setLang('bn'); else { applyAll(); }
    // content rendered later by the page scripts (cart, admin tables, product lists)
    var rescan = new MutationObserver(function () { clearTimeout(rescan.t); rescan.t = setTimeout(function () { scan(); countUps(); addButtons(); }, 120); });
    rescan.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.VUI = { setLang: setLang, setTheme: setTheme, lang: function () { return lang; } };
})();
