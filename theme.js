/* JiksBank theme: applies Light / Dark / System before the page draws, so there is no white flash.
 * The choice is a display preference only (not financial data), so it is kept unencrypted. */
(function () {
  'use strict';
  var KEY = 'jiksbank_theme';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function pref() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function apply() {
    var p = pref();
    var dark = p === 'dark' || (p === 'system' && mq && mq.matches);
    var before = document.documentElement.getAttribute('data-theme');
    var now = dark ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', now);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0b1120' : '#ffffff');
    if (before && before !== now) {
      try { window.dispatchEvent(new Event('jb-theme-change')); } catch (e) { /* old browser */ }
    }
  }

  apply();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else if (mq.addListener) mq.addListener(apply);
  }

  window.JBTheme = {
    build: '13.8.1',
    get: pref,
    set: function (p) {
      try {
        if (p === 'light' || p === 'dark') localStorage.setItem(KEY, p);
        else localStorage.removeItem(KEY);
      } catch (e) { /* storage unavailable: still apply for this session */ }
      apply();
    }
  };
})();
