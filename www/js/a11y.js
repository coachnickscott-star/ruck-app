/* RugbyCoach.AI — dialog & page focus management (VoiceOver / keyboard).
 *
 * The app opens sheets, dialogs and full-screen pages by toggling a CSS class. Rather than touching every call site,
 * this module watches those classes and gives every layer the same behaviour:
 *   - focus moves INTO the top-most layer (its container, so a screen reader reads the title and nothing can be
 *     activated by accident), and returns to the control that opened it when it closes;
 *   - everything outside the top-most layer is made `inert` (not focusable, hidden from assistive tech) so focus and
 *     VoiceOver swipes cannot wander into the screen underneath;
 *   - Tab / Shift+Tab are trapped inside dialogs; Escape closes sheets and dialogs that declare a safe way out.
 * Live regions (#announcer, #toast) are never made inert.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.RC = root.RC || {}; root.RC.a11y = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var LAYER_SEL = '.ovl.show, .dlg-overlay.show, .page.open';
  var KEEP = { announcer: 1, toast: 1 };
  var KEEP_UNDER_PAGE = { undoBar: 1 };   // the temporary UNDO bar must stay tappable over a full page (the match screen), but is locked out behind a modal dialog
  var FOCUSABLE = 'button:not([disabled]),[href],input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  function init(doc, opts) {
    opts = opts || {};
    var win = doc.defaultView, seq = 0;
    var open = new Map();           // layer element -> { seq, returnTo }
    var inerted = [];               // elements we set inert on
    var lastTrigger = null, scheduled = false, openedAt = 0, GUARD_MS = opts.guardMs != null ? opts.guardMs : (win.__RC_GUARD_MS != null ? win.__RC_GUARD_MS : 220),   // window.__RC_GUARD_MS: test hook so automated taps (which are much faster than a thumb) are not swallowed
      clock = opts.now || function () { return win.performance.now(); };

    function isDialog(el) { return el.classList.contains('ovl') || el.classList.contains('dlg-overlay'); }
    function visible(el) { return !!(el.getClientRects && el.getClientRects().length) && win.getComputedStyle(el).visibility !== 'hidden'; }
    function focusables(el) { return Array.prototype.filter.call(el.querySelectorAll(FOCUSABLE), visible); }
    function box(el) { return el.querySelector('.sheet, .dlg-box, .auth-wrap') || el; }
    function topLayer() { var best = null, bs = -1; open.forEach(function (v, el) { if (v.seq > bs) { bs = v.seq; best = el; } }); return best; }

    function setInertOutside(top) {
      inerted.forEach(function (el) { el.removeAttribute('inert'); }); inerted = [];
      if (!top) return;
      var node = top;
      while (node && node !== doc.body) {
        var parent = node.parentElement; if (!parent) break;
        Array.prototype.forEach.call(parent.children, function (sib) {
          if (sib === node || KEEP[sib.id] || (KEEP_UNDER_PAGE[sib.id] && !isDialog(top)) || /^(SCRIPT|STYLE|LINK|META)$/.test(sib.tagName)) return;
          if (!sib.hasAttribute('inert')) { sib.setAttribute('inert', ''); inerted.push(sib); }
        });
        node = parent;
      }
    }
    function moveFocusInto(el) {
      var b = box(el);
      if (isDialog(el)) { if (!b.hasAttribute('tabindex')) b.setAttribute('tabindex', '-1'); b.focus({ preventScroll: true }); return; }
      var h = el.querySelector('.nav-title, h1, h2'); if (h) { if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
    function refresh() {
      scheduled = false;
      var now = Array.prototype.slice.call(doc.querySelectorAll(LAYER_SEL));
      var prevTop = topLayer(), closedReturn = null;
      open.forEach(function (v, el) { if (now.indexOf(el) < 0) { if (el === prevTop) closedReturn = v.returnTo; open.delete(el); } });
      var active = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : (lastTrigger && lastTrigger.isConnected ? lastTrigger : null), added = [];
      now.forEach(function (el) { if (!open.has(el)) { open.set(el, { seq: ++seq, returnTo: closedReturn && closedReturn.isConnected ? closedReturn : active }); added.push(el); } });
      var top = topLayer();
      if (added.some(isDialog)) openedAt = clock();
      setInertOutside(top);
      if (top && top !== prevTop && added.indexOf(top) >= 0) moveFocusInto(top);
      else if (!top && prevTop && closedReturn && closedReturn.isConnected && visible(closedReturn)) { try { closedReturn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      else if (top && prevTop && top !== prevTop && closedReturn && closedReturn.isConnected && visible(closedReturn) && top.contains(closedReturn)) { try { closedReturn.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
      else if (top && top !== prevTop && !added.length) { moveFocusInto(top); }
    }
    function schedule() { if (scheduled) return; scheduled = true; Promise.resolve().then(refresh); }

    // iOS WKWebView (and desktop Safari) do not give a tapped button DOM focus, so document.activeElement is <body> when a
    // sheet opens. Remember the control that was activated so focus can still return to it when the layer closes.
    doc.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('button,[href],[role="button"],[tabindex],summary,input,select') : null;
      lastTrigger = t && !t.closest('.ovl, .dlg-overlay') ? t : lastTrigger;
    }, true);

    var mo = new win.MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'attributes') { var t = m.target; if (t.classList && (t.classList.contains('ovl') || t.classList.contains('dlg-overlay') || t.classList.contains('page'))) { schedule(); return; } }
        else { schedule(); return; }
      }
    });
    mo.observe(doc.body, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });
    schedule();

    // Ghost-tap guard: the second tap of a quick double-tap on a button that opens a sheet would otherwise land on the
    // sheet's own buttons (e.g. choosing a conversion result by accident). Real taps only; synthetic clicks are untouched.
    doc.addEventListener('click', function (e) {
      if (!e.isTrusted || !openedAt || clock() - openedAt >= GUARD_MS) return;
      var top = topLayer(); if (top && isDialog(top) && top.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    doc.addEventListener('keydown', function (e) {
      var top = topLayer(); if (!top) return;
      if (e.key === 'Escape') {
        var esc = top.getAttribute('data-esc');
        if (top.classList.contains('ovl')) { e.preventDefault(); top.classList.remove('show'); }
        else if (esc) { var b = doc.getElementById(esc); if (b) { e.preventDefault(); b.click(); } }
        return;
      }
      if (e.key !== 'Tab' || !isDialog(top)) return;
      var f = focusables(top); if (!f.length) { e.preventDefault(); return; }
      // Cycle explicitly (never rely on native Tab order: WebKit skips buttons unless a system setting is on).
      var a = doc.activeElement, i = f.indexOf(a), n;
      if (i < 0) n = e.shiftKey ? f.length - 1 : 0; else n = (i + (e.shiftKey ? -1 : 1) + f.length) % f.length;
      e.preventDefault(); f[n].focus();
    }, true);

    return { refresh: refresh, top: topLayer, disconnect: function () { mo.disconnect(); setInertOutside(null); } };
  }
  return { init: init };
});
