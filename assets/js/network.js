// The /network/ page: draws data/graph.json (positions are pre-computed by the backend's
// build_graph.py) on a canvas, with pan, zoom, search, a show filter and a details panel.
// No libraries: the page keeps working without anything outside this site.
(function () {
  'use strict';
  var CFG = window.NETWORK;
  if (!CFG) return;

  var stage = document.getElementById('nw-stage');
  var canvas = document.getElementById('nw-canvas');
  var ctx = canvas.getContext('2d');
  var tip = document.getElementById('nw-tip');
  var panel = document.getElementById('nw-panel');
  var search = document.getElementById('nw-search');
  var names = document.getElementById('nw-names');
  var showSel = document.getElementById('nw-show');

  var nodes = [], edges = [], byId = {}, adj = {}, nodeShows = {};
  var view = {x: 0, y: 0, k: 1};
  var W = 0, H = 0, dpr = 1;
  var selected = null, hover = null, showFilter = '';
  var focus = null;            // set of node ids to keep bright (selection + neighbours)
  var colors = {};
  var COL = {book: '#7F77DD', person: '#1D9E75', bridge: '#D85A30'};

  // ── helpers ──────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function link(href, text, cls) {
    var a = el('a', cls, text);
    a.href = href;
    return a;
  }
  function url(path) { return CFG.base.replace(/\/$/, '') + '/' + path.replace(/^\//, ''); }
  function bookUrl(n) { return url('books/' + n.slug + '/'); }
  function guestUrl(n) {
    for (var i = 0; i < (n.names || []).length; i++) {
      if (CFG.guests[n.names[i]]) return CFG.guests[n.names[i]];
    }
    return CFG.guests[n.label] || null;
  }
  function readColors() {
    var cs = getComputedStyle(document.body);
    colors = {
      text: cs.getPropertyValue('--primary').trim() || '#1e1e1e',
      muted: cs.getPropertyValue('--secondary').trim() || '#6c6c6c',
      edge: cs.getPropertyValue('--tertiary').trim() || '#d6d6d6',
      bg: cs.getPropertyValue('--theme').trim() || '#fff'
    };
  }
  function radius(n) {
    var base = n.type === 'book' ? 3 + Math.sqrt(n.people) * 2.2 : 2.5 + Math.sqrt(n.books) * 1.3;
    return base * Math.min(Math.sqrt(view.k), 2.2);
  }
  function scale() { return Math.min(W, H) * 0.46; }
  function sx(n) { return W / 2 + view.x + n.x * scale() * view.k; }
  function sy(n) { return H / 2 + view.y + n.y * scale() * view.k; }

  // ── data ─────────────────────────────────────────────────────────────────
  function load(g) {
    nodes = g.nodes;
    edges = g.edges;
    nodes.forEach(function (n) { byId[n.id] = n; adj[n.id] = []; nodeShows[n.id] = {}; });
    edges.forEach(function (e) {
      e.source = byId[e.s];
      e.target = byId[e.t];
      e.shows = {};
      (e.mentions || []).forEach(function (m) { e.shows[m.podcaster] = true; });
      adj[e.s].push(e);
      adj[e.t].push(e);
      Object.keys(e.shows).forEach(function (s) { nodeShows[e.s][s] = true; nodeShows[e.t][s] = true; });
    });
    // books first, larger first: they are drawn on top and win label space
    nodes.sort(function (a, b) {
      return (a.type === b.type ? 0 : a.type === 'book' ? 1 : -1) || (a.people || a.books) - (b.people || b.books);
    });
    var frag = document.createDocumentFragment();
    nodes.slice().sort(function (a, b) { return a.label.localeCompare(b.label); }).forEach(function (n) {
      var o = el('option');
      o.value = n.label;
      frag.appendChild(o);
    });
    names.appendChild(frag);
  }

  function neighbours(n) {
    var set = {};
    set[n.id] = true;
    adj[n.id].forEach(function (e) { set[e.s] = true; set[e.t] = true; });
    return set;
  }

  // ── drawing ──────────────────────────────────────────────────────────────
  var queued = false;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }

  function dimmed(n) {
    if (focus) return !focus[n.id];
    if (showFilter) return !nodeShows[n.id][showFilter];
    return false;
  }
  function edgeBright(e) {
    if (focus) return e.s === selected.id || e.t === selected.id;
    if (showFilter) return !!e.shows[showFilter] || (e.kind === 'wrote' && nodeShows[e.s][showFilter]);
    return true;
  }

  function render() {
    queued = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // edges
    ctx.lineWidth = 1;
    edges.forEach(function (e) {
      var bright = edgeBright(e);
      ctx.globalAlpha = bright ? (focus ? 0.9 : 0.55) : 0.07;
      ctx.strokeStyle = e.kind === 'wrote' ? COL.bridge : colors.edge;
      ctx.setLineDash(e.kind === 'wrote' ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(sx(e.source), sy(e.source));
      ctx.lineTo(sx(e.target), sy(e.target));
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // nodes
    nodes.forEach(function (n) {
      var x = sx(n), y = sy(n), r = radius(n);
      if (x < -20 || y < -20 || x > W + 20 || y > H + 20) return;
      ctx.globalAlpha = dimmed(n) ? 0.15 : 1;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = n.type === 'book' ? COL.book : COL.person;
      ctx.fill();
      var bridge = n.type === 'person' && n.shares > 0;
      ctx.lineWidth = bridge ? 2 : 1;
      ctx.strokeStyle = bridge ? COL.bridge : colors.bg;
      ctx.stroke();
      if (n === selected || n === hover) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = colors.text;
        ctx.beginPath();
        ctx.arc(x, y, r + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    ctx.globalAlpha = 1;
    drawLabels();
  }

  function drawLabels() {
    var cand = [];
    nodes.forEach(function (n) {
      var pri = -1;
      if (n === selected || n === hover) pri = 100;
      else if (focus && focus[n.id]) pri = 50;
      else if (focus || dimmed(n)) pri = -1;
      else if (n.type === 'book' && (n.people >= 3 || view.k >= 2.2 || (n.people >= 2 && view.k >= 1.4))) pri = 10 + n.people;
      else if (n.type === 'person' && (view.k >= 3.2 || (n.books >= 4 && view.k >= 1.4))) pri = 5 + n.books;
      if (pri >= 0) cand.push([pri, n]);
    });
    cand.sort(function (a, b) { return b[0] - a[0]; });
    var boxes = [];
    cand.forEach(function (c) {
      var n = c[1], book = n.type === 'book', strong = book || n === selected || n === hover;
      ctx.font = (strong ? '500 ' : '') + (strong ? 12 : 11) + 'px system-ui, -apple-system, sans-serif';
      var text = n.label.length > 42 ? n.label.slice(0, 40) + '…' : n.label;
      var w = ctx.measureText(text).width, h = 14;
      var x = sx(n) + radius(n) + 4, y = sy(n) + 4;
      var box = [x - 2, y - h + 2, x + w + 2, y + 4];
      if (c[0] < 100) {
        for (var i = 0; i < boxes.length; i++) {
          var b = boxes[i];
          if (box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]) return;
        }
      }
      boxes.push(box);
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.bg;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = strong ? colors.text : colors.muted;
      ctx.fillText(text, x, y);
    });
  }

  function resize() {
    var r = stage.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = r.width;
    H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    draw();
  }

  // ── view changes ─────────────────────────────────────────────────────────
  function zoomAt(px, py, factor) {
    var k = Math.max(0.6, Math.min(12, view.k * factor));
    factor = k / view.k;
    view.x = (view.x + W / 2 - px) * factor + px - W / 2;
    view.y = (view.y + H / 2 - py) * factor + py - H / 2;
    view.k = k;
    draw();
  }
  var anim = null;
  // Move and zoom so that the node and its neighbours fill most of the view.
  function centerOn(n) {
    var ids = Object.keys(neighbours(n)), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    ids.forEach(function (id) {
      var m = byId[id];
      x0 = Math.min(x0, m.x); x1 = Math.max(x1, m.x); y0 = Math.min(y0, m.y); y1 = Math.max(y1, m.y);
    });
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var extent = Math.max(x1 - x0, y1 - y0, 0.02) * scale();
    var from = {x: view.x, y: view.y, k: view.k};
    var toK = Math.max(1, Math.min(12, Math.min(W, H) * 0.55 / extent));
    var to = {x: -cx * scale() * toK, y: -cy * scale() * toK, k: toK};
    var t0 = performance.now();
    if (anim) cancelAnimationFrame(anim);
    (function step(now) {
      var t = Math.min(1, (now - t0) / 450), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      view.x = from.x + (to.x - from.x) * e;
      view.y = from.y + (to.y - from.y) * e;
      view.k = from.k + (to.k - from.k) * e;
      render();
      if (t < 1) anim = requestAnimationFrame(step);
    })(t0);
  }
  function resetView() {
    view = {x: 0, y: 0, k: 1};
    clearSelection();
  }

  // ── selection and the panel ──────────────────────────────────────────────
  function select(n, center) {
    selected = n;
    focus = neighbours(n);
    renderPanel(n);
    if (history.replaceState) history.replaceState(null, '', '#' + encodeURIComponent(n.id));
    if (center) centerOn(n); else draw();
  }
  function clearSelection() {
    selected = null;
    focus = null;
    renderIntro();
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    draw();
  }

  function mentionLines(e) {
    var box = el('div', 'nw-mentions');
    (e.mentions || []).forEach(function (m) {
      var row = el('div', 'nw-mention');
      if (m.path) row.appendChild(link(url(m.path + '/'), m.episode));
      else row.appendChild(el('span', null, m.episode));
      var meta = el('div', 'nw-meta');
      meta.appendChild(document.createTextNode(m.show + ' · ' + m.date + ' '));
      if (m.path && m.t != null) meta.appendChild(link(url(m.path + '/#t=' + m.t), '▶ ' + (m.t_label || 'play'), 'nw-play'));
      row.appendChild(meta);
      box.appendChild(row);
    });
    return box;
  }
  function nodeButton(n, extra) {
    var b = el('button', 'nw-node-link ' + n.type, n.label);
    b.type = 'button';
    b.addEventListener('click', function () { select(n, true); });
    var wrap = el('div', 'nw-item');
    wrap.appendChild(b);
    if (extra) wrap.appendChild(el('span', 'nw-meta', extra));
    return wrap;
  }

  function renderPanel(n) {
    panel.textContent = '';
    var close = el('button', 'nw-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', clearSelection);
    panel.appendChild(close);

    if (n.type === 'book') {
      var head = el('div', 'nw-book-head');
      if (n.cover) {
        var img = el('img');
        img.src = n.cover;
        img.alt = '';
        img.loading = 'lazy';
        img.onerror = function () { img.remove(); };
        head.appendChild(img);
      }
      var t = el('div');
      t.appendChild(link(bookUrl(n), n.label, 'nw-title'));
      t.appendChild(el('div', 'nw-meta', 'by ' + n.author));
      head.appendChild(t);
      panel.appendChild(head);
      var buy = el('div', 'nw-actions');
      var amazon = link(n.amazon, 'Buy on Amazon', 'nw-buy');
      amazon.target = '_blank';
      amazon.rel = 'noopener sponsored';
      buy.appendChild(amazon);
      buy.appendChild(link(bookUrl(n), 'Book page', 'nw-secondary'));
      panel.appendChild(buy);

      var mentioned = adj[n.id].filter(function (e) { return e.kind === 'mentioned'; });
      var wrote = adj[n.id].filter(function (e) { return e.kind === 'wrote'; });
      panel.appendChild(el('h3', null, 'Came up with ' + mentioned.length + ' guest' + (mentioned.length === 1 ? '' : 's')));
      mentioned.forEach(function (e) {
        var p = e.source;
        var isAuthor = wrote.some(function (w) { return w.s === p.id; });
        panel.appendChild(nodeButton(p, isAuthor ? 'the author' : ''));
        panel.appendChild(mentionLines(e));
      });
    } else {
      var title = guestUrl(n) ? link(guestUrl(n), n.label, 'nw-title') : el('div', 'nw-title', n.label);
      panel.appendChild(title);
      var ms = adj[n.id].filter(function (e) { return e.kind === 'mentioned'; });
      var ws = adj[n.id].filter(function (e) { return e.kind === 'wrote'; });
      panel.appendChild(el('div', 'nw-meta', ms.length + ' book' + (ms.length === 1 ? '' : 's') + ' came up in their conversations'));
      if (ws.length) {
        panel.appendChild(el('h3', null, 'Their books'));
        ws.forEach(function (e) { panel.appendChild(nodeButton(e.target, 'by ' + e.target.author)); });
      }
      panel.appendChild(el('h3', null, 'Books that came up'));
      ms.sort(function (a, b) { return b.target.people - a.target.people; }).forEach(function (e) {
        var others = e.target.people - 1;
        panel.appendChild(nodeButton(e.target, 'by ' + e.target.author + (others > 0 ? ' · also with ' + others + ' other guest' + (others === 1 ? '' : 's') : '')));
        panel.appendChild(mentionLines(e));
      });
    }
    panel.scrollTop = 0;
  }

  function renderIntro() {
    panel.textContent = '';
    panel.appendChild(el('p', 'nw-meta', 'Click a book or a guest, or search above. Drag to move, scroll or pinch to zoom.'));
    function inShow(n) { return !showFilter || nodeShows[n.id][showFilter]; }
    var books = nodes.filter(function (n) { return n.type === 'book' && inShow(n); }).sort(function (a, b) { return b.people - a.people; }).slice(0, 8);
    panel.appendChild(el('h3', null, 'Books that connect the most guests'));
    books.forEach(function (n) { panel.appendChild(nodeButton(n, n.people + (n.people === 1 ? ' guest' : ' guests'))); });
    var people = nodes.filter(function (n) { return n.type === 'person' && inShow(n); }).sort(function (a, b) { return b.books - a.books; }).slice(0, 8);
    panel.appendChild(el('h3', null, 'Guests who brought up the most books'));
    people.forEach(function (n) { panel.appendChild(nodeButton(n, n.books + (n.books === 1 ? ' book' : ' books'))); });
    var newest = null;
    edges.forEach(function (e) {
      (e.mentions || []).forEach(function (m) {
        if ((!showFilter || m.podcaster === showFilter) && (!newest || m.date > newest.m.date)) newest = {e: e, m: m};
      });
    });
    if (newest) {
      panel.appendChild(el('h3', null, 'Newest connection'));
      panel.appendChild(nodeButton(newest.e.target, 'with ' + newest.e.source.label + ' · ' + newest.m.date));
    }
  }

  // ── input ────────────────────────────────────────────────────────────────
  function hit(px, py) {
    var best = null, bestD = Infinity;
    for (var i = nodes.length - 1; i >= 0; i--) {
      var n = nodes[i], dx = sx(n) - px, dy = sy(n) - py, d = dx * dx + dy * dy, r = radius(n) + 5;
      if (d <= r * r && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }
  function pos(ev) {
    var r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }

  var pointers = {}, drag = null, pinch = null;
  canvas.addEventListener('pointerdown', function (ev) {
    canvas.setPointerCapture(ev.pointerId);
    pointers[ev.pointerId] = pos(ev);
    var ids = Object.keys(pointers);
    if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pinch = {d: Math.hypot(a[0] - b[0], a[1] - b[1])};
      drag = null;
    } else {
      drag = {start: pos(ev), last: pos(ev), moved: false};
    }
  });
  canvas.addEventListener('pointermove', function (ev) {
    var p = pos(ev);
    if (pointers[ev.pointerId]) pointers[ev.pointerId] = p;
    var ids = Object.keys(pointers);
    if (pinch && ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch.d);
      pinch.d = d;
      return;
    }
    if (drag) {
      if (Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) > 4) drag.moved = true;
      if (drag.moved) {
        view.x += p[0] - drag.last[0];
        view.y += p[1] - drag.last[1];
        drag.last = p;
        tip.hidden = true;
        draw();
      }
      return;
    }
    var h = hit(p[0], p[1]);
    if (h !== hover) {
      hover = h;
      canvas.style.cursor = h ? 'pointer' : 'grab';
      draw();
    }
    if (h) {
      tip.textContent = h.type === 'book' ? h.label + ' — ' + h.author : h.label;
      tip.style.left = Math.min(p[0] + 12, W - 220) + 'px';
      tip.style.top = (p[1] + 12) + 'px';
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
  });
  function endPointer(ev) {
    delete pointers[ev.pointerId];
    if (Object.keys(pointers).length < 2) pinch = null;
    if (drag && !drag.moved && ev.type === 'pointerup') {
      var p = pos(ev), n = hit(p[0], p[1]);
      if (n) select(n, false); else if (selected) clearSelection();
    }
    drag = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', function () {
    if (hover) { hover = null; draw(); }
    tip.hidden = true;
  });
  canvas.addEventListener('wheel', function (ev) {
    ev.preventDefault();
    var p = pos(ev);
    zoomAt(p[0], p[1], Math.exp(-ev.deltaY * 0.0015));
  }, {passive: false});

  document.getElementById('nw-in').addEventListener('click', function () { zoomAt(W / 2, H / 2, 1.4); });
  document.getElementById('nw-out').addEventListener('click', function () { zoomAt(W / 2, H / 2, 1 / 1.4); });
  document.getElementById('nw-reset').addEventListener('click', function () {
    search.value = '';
    showSel.value = '';
    showFilter = '';
    resetView();
  });
  showSel.addEventListener('change', function () {
    showFilter = showSel.value;
    view = {x: 0, y: 0, k: 1};
    clearSelection();
  });
  function findNode(q) {
    q = q.trim().toLowerCase();
    if (!q) return null;
    var exact = null, part = null;
    nodes.forEach(function (n) {
      var l = n.label.toLowerCase();
      if (l === q) exact = exact || n;
      else if (l.indexOf(q) !== -1 && (!part || (n.people || n.books) > (part.people || part.books))) part = n;
    });
    return exact || part;
  }
  search.addEventListener('change', function () { var n = findNode(search.value); if (n) select(n, true); });
  search.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { var n = findNode(search.value); if (n) select(n, true); }
  });

  // dark/light toggle: re-read the theme colours
  new MutationObserver(function () { readColors(); draw(); })
    .observe(document.body, {attributes: true, attributeFilter: ['class']});
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  else window.addEventListener('resize', resize);

  // ── start ────────────────────────────────────────────────────────────────
  readColors();
  fetch(CFG.graph).then(function (r) { return r.json(); }).then(function (g) {
    load(g);
    resize();
    var id = decodeURIComponent(location.hash.slice(1));
    if (byId[id]) select(byId[id], true); else renderIntro();
  }).catch(function () {
    panel.textContent = 'The network could not be loaded. The list below has the same information.';
  });
})();
