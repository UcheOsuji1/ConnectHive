// Prompt 99: every section includes this at the end of <body>. SectionFrame.jsx's
// direct DOM access (frame.contentDocument) is the primary path and works almost
// everywhere; this is the fallback for the handful of browser extensions (popup/ad
// blockers with "anti-adblock-detection" style content scripts, confirmed with real
// extensions such as "Smart popup blocker") that end up preventing the parent's
// `load`-driven setup from ever completing, without throwing anything the parent could
// catch. Height, early-access, and link handling here all run independently of direct
// access, keyed only on postMessage. No-op entirely outside an iframe.
(function () {
  if (window.top === window.self) return;

  var origin = window.location.origin;
  var lastHeight = 0;
  var vhRules = [];
  // The real browser window's height, from the parent — not this iframe's own
  // window.innerHeight, which is exactly what we're sizing and so can't be used to
  // pin vh/svh/dvh/lvh units without chasing its own tail. Until this arrives at
  // least once, measuring is skipped entirely: a section whose layout depends on
  // those units (several do) would otherwise report its still-vh-relative, only
  // getting taller size, the parent would grow the iframe to match, growing the
  // vh value right along with it, and so on — an unbounded feedback loop.
  var viewportHeight = null;

  // Included on every message so the parent can still tell which SectionFrame a
  // message belongs to even on the rare extension that makes `contentWindow`
  // itself throw (so the parent can't use the message's `source` for identity).
  var path = location.pathname;

  function post(msg) {
    msg.path = path;
    try { window.parent.postMessage(msg, origin); } catch (e) { /* parent gone */ }
  }

  // Same rule as SectionFrame.jsx's measure(): bottom edge of the visible
  // top-level content, floored at 350, never read from scrollHeight directly.
  function measure() {
    var body = document.body;
    if (!body) return null;
    var win = document.defaultView;
    var children = Array.prototype.filter.call(body.children, function (el) {
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'LINK', 'NOSCRIPT', 'DIALOG'].indexOf(el.tagName) !== -1) return false;
      var cs = win.getComputedStyle(el);
      return cs.display !== 'none' && cs.position !== 'fixed';
    });
    if (!children.length) return Math.max(350, body.scrollHeight);
    var bottom = Math.max.apply(Math, children.map(function (el) {
      return el.getBoundingClientRect().bottom + win.scrollY + parseFloat(win.getComputedStyle(el).marginBottom || 0);
    }));
    var bodyPad = parseFloat(win.getComputedStyle(body).paddingBottom || 0) +
      parseFloat(win.getComputedStyle(body).marginBottom || 0);
    return Math.max(350, Math.ceil(bottom + bodyPad));
  }

  function reportHeight() {
    if (viewportHeight == null) return; // see the comment on viewportHeight above
    pinViewport(viewportHeight); // re-assert on every tick, same as SectionFrame.jsx's resize()
    var h = measure();
    if (h && Math.abs(lastHeight - h) > 2) {
      lastHeight = h;
      post({ type: 'th-height', height: h });
    }
  }

  // Viewport units: same rewrite as SectionFrame.jsx's pinViewportUnits, scoped to
  // this document directly. No fixed-position/dialog placement fallback here — that
  // needs the iframe's on-screen position, which only the parent has; when direct
  // access is unavailable this is a known, reported gap.
  var VH_UNIT_RE = /(-?\d*\.?\d+)(?:s|l|d)?vh\b/g;
  function collectVhRules() {
    var out = [];
    function walk(rules) {
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (rule.cssRules) walk(rule.cssRules);
        if (rule.style) {
          var style = rule.style;
          for (var j = 0; j < style.length; j++) {
            var prop = style[j];
            var value = style.getPropertyValue(prop);
            VH_UNIT_RE.lastIndex = 0;
            if (VH_UNIT_RE.test(value)) out.push({ style: style, prop: prop, value: value, priority: style.getPropertyPriority(prop) });
          }
        }
      }
    }
    var sheets = document.styleSheets;
    for (var s = 0; s < sheets.length; s++) {
      try { walk(sheets[s].cssRules); } catch (e) { /* cross-origin sheet */ }
    }
    return out;
  }
  function pinViewport(height) {
    viewportHeight = height;
    if (!vhRules.length) vhRules = collectVhRules();
    var vh = height / 100;
    vhRules.forEach(function (r) {
      VH_UNIT_RE.lastIndex = 0;
      var next = r.value.replace(VH_UNIT_RE, function (_, n) { return Math.round(parseFloat(n) * vh) + 'px'; });
      r.style.setProperty(r.prop, next, r.priority);
    });
  }

  // CSS injection and early access: idempotent, since direct access may have already
  // done either (or both) of these on this same document.
  function injectCss(css) {
    if (!css || document.querySelector('style[data-th-inject]')) return;
    var style = document.createElement('style');
    style.setAttribute('data-th-inject', '');
    style.textContent = css;
    document.head.appendChild(style);
  }
  function applyEarlyAccess(on) {
    try {
      if (on) document.documentElement.dataset.ea = '1';
      else delete document.documentElement.dataset.ea;
    } catch (e) { /* ignore */ }
    try { window.__thApplyEarlyAccess && window.__thApplyEarlyAccess(Boolean(on)); } catch (e) { /* section has no relabel hook */ }
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== origin || e.source !== window.parent) return;
    var data = e.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'th-setup') {
      injectCss(data.css);
      if (typeof data.earlyAccess === 'boolean') applyEarlyAccess(data.earlyAccess);
      if (typeof data.viewportHeight === 'number') pinViewport(data.viewportHeight);
      reportHeight();
    } else if (data.type === 'th-ea') {
      applyEarlyAccess(Boolean(data.on));
    } else if (data.type === 'th-viewport') {
      if (typeof data.height === 'number') pinViewport(data.height);
    }
  });

  // Links: fallback only. `__thDirectWired` is set by SectionFrame.jsx the moment its
  // own direct-access click handler is attached — when it's set, that handler owns
  // every click on this document already, so this one steps back entirely rather than
  // risk firing the same action twice.
  document.addEventListener('click', function (e) {
    if (window.__thDirectWired) return;
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var link = e.target.closest && e.target.closest('a[href]');
    if (!link || link.hasAttribute('download')) return;
    var action = link.getAttribute('data-th-action');
    if (action) {
      e.preventDefault();
      post({ type: 'th-link', action: action });
      return;
    }
    var url, here;
    try { url = new URL(link.href, document.baseURI); here = new URL(document.URL); }
    catch (err) { return; }
    if (url.origin === here.origin && url.pathname === here.pathname && url.search === here.search) return;
    e.preventDefault();
    post({ type: 'th-link', href: url.href, target: link.target || null });
  });

  // When the parent grows this iframe to fit its content, the section sees a
  // window "resize" that never happens on a standalone page — the iframe's own
  // rendering viewport really did just change. A section whose scripts re-measure
  // on resize (a full-bleed canvas keyed off window.innerHeight, say) can then
  // read that as new real space to fill, grow taller, get measured taller, and
  // set off a runaway feedback loop. SectionFrame.jsx's direct-access path has
  // always filtered these out; this is the same filter, so the fallback is safe
  // on its own even when direct access never wires up to add the other one.
  var lastWidth = window.innerWidth;
  window.addEventListener('resize', function (e) {
    var width = window.innerWidth;
    if (width === lastWidth) e.stopImmediatePropagation();
    lastWidth = width;
  }, true);

  if ('ResizeObserver' in window && document.body) {
    var ro = new ResizeObserver(reportHeight);
    ro.observe(document.body);
    Array.prototype.forEach.call(document.querySelectorAll('body > section, body > main'), function (el) { ro.observe(el); });
  }
  window.addEventListener('load', reportHeight);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(reportHeight);
  Array.prototype.forEach.call(document.images, function (img) {
    if (!img.complete) img.addEventListener('load', reportHeight, { once: true });
  });
  var netUntil = Date.now() + 5000;
  var netTimer = setInterval(function () {
    if (Date.now() > netUntil) { clearInterval(netTimer); return; }
    reportHeight();
  }, 250);

  post({ type: 'th-ready' });
  reportHeight();
})();
