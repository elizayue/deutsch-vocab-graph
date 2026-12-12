(function(){
'use strict';
var D = window.VOCAB_DATA;
var SVGNS = 'http://www.w3.org/2000/svg';
var topics = D.topics, topicName = {};
topics.forEach(function(t){ topicName[t.id] = t.name; });
var nodes = D.nodes, byId = {};
nodes.forEach(function(n){ byId[n.id] = n; });
var edges = D.edges;
var adj = {};
edges.forEach(function(e){
  (adj[e.s] = adj[e.s] || []).push({o:e.t, type:e.type, label:e.label});
  (adj[e.t] = adj[e.t] || []).push({o:e.s, type:e.type, label:e.label});
});

var state = { lang:'both', q:'', topic:'', lesson:'', labels:true, cross:true, view:'graph', sel:null, focus:false };

var $ = function(id){ return document.getElementById(id); };
var svg = $('graph');

function el(name, attrs, text){
  var e = document.createElementNS(SVGNS, name);
  if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  return e;
}
function esc(s){ return String(s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function lessonStr(n){ return n.lessons.map(function(l){ return '第' + l + '课'; }).join('、'); }
function isNoun(n){ return n.lang === 'de' && n.pos === '名词'; }

// ---------- filters ----------
function matchesQuery(n, q){
  if (!q) return true;
  q = q.toLowerCase();
  return (n.term + ' ' + n.zh + ' ' + n.plural + ' ' + (n.ex || []).join(' ')).toLowerCase().indexOf(q) >= 0;
}
function inScope(n){ // language + topic + lesson (query handled separately for dimming)
  if (state.lang !== 'both' && n.lang !== state.lang) return false;
  if (state.topic && n.topic !== state.topic) return false;
  if (state.lesson && n.lessons.indexOf(+state.lesson) < 0) return false;
  return true;
}

// ---------- layout ----------
var CHAR_W = 7.4, ZH_W = 11.5, PADX = 9, NODE_H_1 = 24, NODE_H_2 = 38;
function textW(s, per){ var w = 0; for (var i=0;i<s.length;i++){ w += s.charCodeAt(i) > 0x2e80 ? per*1.0 : per*0.56; } return w; }
function nodeSize(n){
  var main = n.term + (isNoun(n) && n.plural ? '  ' : '');
  var w = textW(n.term, 13.2) + PADX*2;
  if (state.labels){
    var zh = n.zh.length > 14 ? n.zh.slice(0,13) + '…' : n.zh;
    w = Math.max(w, textW(zh, 12) + PADX*2);
  }
  w = Math.max(58, Math.min(w, 250));
  return { w:w, h: state.labels ? NODE_H_2 : NODE_H_1 };
}

var layout = { pos:{}, clusters:[], width:0, height:0, halves:[] };

function layoutCluster(list){
  // list sorted; returns {w,h,items:[{n,x,y,w,h}]}
  var sizes = list.map(nodeSize);
  var area = 0; sizes.forEach(function(s){ area += (s.w + 8) * (s.h + 8); });
  var target = Math.max(230, Math.min(Math.sqrt(area) * 1.6, 640));
  var rows = [], cur = [], curW = 0, rowH = 0;
  list.forEach(function(n, i){
    var s = sizes[i];
    if (cur.length && curW + s.w + 8 > target){ rows.push({items:cur, w:curW, h:rowH}); cur = []; curW = 0; rowH = 0; }
    cur.push({n:n, w:s.w, h:s.h}); curW += s.w + 8; rowH = Math.max(rowH, s.h);
  });
  if (cur.length) rows.push({items:cur, w:curW, h:rowH});
  var maxW = 0; rows.forEach(function(r){ maxW = Math.max(maxW, r.w); });
  var y = 0, items = [];
  rows.forEach(function(r){
    var x = (maxW - r.w) / 2;
    r.items.forEach(function(it){ items.push({n:it.n, x:x, y:y + (r.h - it.h)/2, w:it.w, h:it.h}); x += it.w + 8; });
    y += r.h + 8;
  });
  return { w:maxW, h:y, items:items };
}

var HEAD = 30, CPAD = 12, CGAP = 18;

function computeLayout(){
  layout = { pos:{}, clusters:[], width:0, height:0, halves:[] };
  var halves = state.lang === 'both' ? ['de','en'] : [state.lang];
  var clusterData = [];
  halves.forEach(function(lang){
    topics.forEach(function(t){
      var list = nodes.filter(function(n){ return n.lang === lang && n.topic === t.id && inScope(n); });
      if (!list.length) return;
      list.sort(function(a,b){ return (a.lessons[0]-b.lessons[0]); });
      var lay = layoutCluster(list);
      clusterData.push({ lang:lang, topic:t.id, name:t.name, lay:lay, count:list.length,
        w: Math.max(lay.w, textW(t.name, 16) + 60) + CPAD*2, h: lay.h + HEAD + CPAD });
    });
  });
  var wrapW = svg.clientWidth || 1000;
  var mobile = wrapW < 720;
  var cols = mobile ? 1 : (state.topic ? 2 : 3);
  if (!mobile && wrapW < 1000) cols = Math.min(cols, 2);
  var y = 10;
  halves.forEach(function(lang){
    var cs = clusterData.filter(function(c){ return c.lang === lang; });
    if (!cs.length) return;
    var titleY = y + 26;
    layout.halves.push({ lang:lang, y:titleY, count: cs.reduce(function(a,c){ return a + c.count; }, 0) });
    y += 44;
    // masonry columns
    var ncol = Math.min(cols, cs.length);
    var colW = [];
    for (var i=0;i<ncol;i++) colW.push(0);
    // assign greedily by order to keep topic order roughly; use shortest column
    var colH = []; for (i=0;i<ncol;i++) colH.push(y);
    cs.forEach(function(c){
      var k = 0; for (var j=1;j<ncol;j++) if (colH[j] < colH[k]) k = j;
      c.col = k; c.y = colH[k]; colH[k] += c.h + CGAP;
    });
    var totalW = 0; var colWidth = [];
    for (i=0;i<ncol;i++){ var mw = 0; cs.forEach(function(c){ if (c.col===i) mw = Math.max(mw, c.w); }); colWidth.push(mw); totalW += mw + CGAP; }
    totalW -= CGAP;
    var avail = Math.max(wrapW - 20, totalW);
    var x0 = Math.max(10, (wrapW - totalW) / 2);
    var colX = []; var xx = x0; for (i=0;i<ncol;i++){ colX.push(xx); xx += colWidth[i] + CGAP; }
    cs.forEach(function(c){
      c.x = colX[c.col] + (colWidth[c.col] - c.w)/2;
      var innerX = c.x + (c.w - c.lay.w)/2, innerY = c.y + HEAD;
      c.lay.items.forEach(function(it){
        layout.pos[it.n.id] = { x: innerX + it.x, y: innerY + it.y, w: it.w, h: it.h, cx: innerX + it.x + it.w/2, cy: innerY + it.y + it.h/2 };
      });
      layout.clusters.push(c);
    });
    y = Math.max.apply(null, colH) + 14;
    layout.width = Math.max(layout.width, totalW + 20);
  });
  layout.height = y + 10;
  layout.svgW = Math.max(wrapW, layout.width);
}

// ---------- rendering ----------
var view = { k:1, x:0, y:0 };
var gRoot = null;

function edgePath(a, b){
  var dx = b.cx - a.cx, dy = b.cy - a.cy;
  var mx = (a.cx + b.cx)/2, my = (a.cy + b.cy)/2;
  // slight curve
  var nx = -dy, ny = dx, len = Math.sqrt(nx*nx + ny*ny) || 1;
  var bend = Math.min(40, len * 0.08);
  return 'M' + a.cx + ',' + a.cy + ' Q' + (mx + nx/len*bend) + ',' + (my + ny/len*bend) + ' ' + b.cx + ',' + b.cy;
}

function render(){
  computeLayout();
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  gRoot = el('g', {id:'root'});
  svg.appendChild(gRoot);
  var visible = {};
  Object.keys(layout.pos).forEach(function(id){ visible[id] = true; });

  // half titles
  layout.halves.forEach(function(h){
    var t = el('text', {x:16, y:h.y, class:'halftitle', fill: h.lang==='de' ? 'var(--de)' : 'var(--en)'},
      (h.lang==='de' ? '德语' : '英语（IELTS）') + '　' + h.count + ' 个');
    gRoot.appendChild(t);
  });
  // clusters
  layout.clusters.forEach(function(c){
    var g = el('g', {class: 'cluster half-' + c.lang});
    g.appendChild(el('rect', {x:c.x, y:c.y, width:c.w, height:c.h, rx:14, class:'hull'}));
    var lab = el('text', {x:c.x + 12, y:c.y + 21, class:'tlabel'}, c.name);
    lab.addEventListener('click', function(ev){ ev.stopPropagation(); state.topic = c.topic; $('topic').value = c.topic; state.sel = null; update(); fitSoon(); });
    g.appendChild(lab);
    g.appendChild(el('text', {x:c.x + c.w - 12, y:c.y + 20, class:'tcount', 'text-anchor':'end'}, c.count + ' 个'));
    gRoot.appendChild(g);
  });
  // edges
  var gE = el('g', {class:'edges'}); gRoot.appendChild(gE);
  var selId = state.sel;
  var nb = {};
  if (selId){ nb[selId] = true; (adj[selId]||[]).forEach(function(a){ nb[a.o] = true; }); }
  edges.forEach(function(e){
    if (!visible[e.s] || !visible[e.t]) return;
    if (e.type === '德英对应' && !state.cross) return;
    var a = layout.pos[e.s], b = layout.pos[e.t];
    var hot = selId && (e.s === selId || e.t === selId);
    var cls = 'edge' + (e.type === '德英对应' ? ' cross' : '') + ((e.type === '反义' || e.type === '对比') ? ' opp' : '') + (hot ? ' hot' : '');
    var p = el('path', {d: edgePath(a,b), class: cls});
    if (selId && !hot) p.setAttribute('opacity', '0.12');
    else if (!selId && e.type === '德英对应') p.setAttribute('opacity', '0.55');
    else if (!selId) p.setAttribute('opacity', '0.6');
    gE.appendChild(p);
    if (hot && e.label){
      gE.appendChild(el('text', {x:(a.cx+b.cx)/2, y:(a.cy+b.cy)/2 - 3, class:'elabel', 'text-anchor':'middle'}, e.type + '：' + e.label));
    } else if (hot){
      gE.appendChild(el('text', {x:(a.cx+b.cx)/2, y:(a.cy+b.cy)/2 - 3, class:'elabel', 'text-anchor':'middle'}, e.type));
    }
  });
  // nodes
  var gN = el('g', {class:'nodes'}); gRoot.appendChild(gN);
  var q = state.q.trim();
  var shown = 0;
  Object.keys(layout.pos).forEach(function(id){
    var n = byId[id], p = layout.pos[id];
    shown++;
    var g = el('g', {class: 'node ' + n.lang, 'data-id': id, tabindex:'0'});
    g.appendChild(el('rect', {x:p.x, y:p.y, width:p.w, height:p.h, rx:7}));
    var main = n.term;
    if (state.labels){
      var t1 = el('text', {x:p.cx, y:p.y + 16, 'text-anchor':'middle'}, main);
      g.appendChild(t1);
      var zh = n.zh.length > 14 ? n.zh.slice(0,13) + '…' : n.zh;
      g.appendChild(el('text', {x:p.cx, y:p.y + 31, 'text-anchor':'middle', class:'zh'}, zh));
    } else {
      g.appendChild(el('text', {x:p.cx, y:p.y + 16.5, 'text-anchor':'middle'}, main));
    }
    var dim = false;
    if (q && !matchesQuery(n, q)) dim = true;
    if (selId && !nb[id]) dim = true;
    if (dim) g.classList.add('dim');
    if (selId === id) g.classList.add('sel');
    if (q && matchesQuery(n, q)) g.classList.add('match');
    var ttl = el('title', null, n.term + ' — ' + n.zh + '（' + lessonStr(n) + '）');
    g.appendChild(ttl);
    g.addEventListener('click', function(ev){ ev.stopPropagation(); if (suppressClick) return; selectNode(id); });
    g.addEventListener('keydown', function(ev){ if (ev.key === 'Enter') selectNode(id); });
    gN.appendChild(g);
  });
  $('empty').hidden = shown > 0;
  applyView();
}

// ---------- pan / zoom ----------
function applyView(){ if (gRoot) gRoot.setAttribute('transform', 'translate(' + view.x + ',' + view.y + ') scale(' + view.k + ')'); }
function fit(){
  var w = svg.clientWidth, h = svg.clientHeight;
  if (!gRoot) return;
  var xs = [], ys = [], xe = [], ye = [];
  layout.clusters.forEach(function(c){ xs.push(c.x); ys.push(c.y); xe.push(c.x + c.w); ye.push(c.y + c.h); });
  layout.halves.forEach(function(h){ xs.push(12); ys.push(h.y - 24); xe.push(260); ye.push(h.y + 6); });
  if (!xs.length) return;
  var bx = Math.min.apply(null, xs), by = Math.min.apply(null, ys);
  var bw = Math.max.apply(null, xe) - bx, bh = Math.max.apply(null, ye) - by;
  var k = Math.min((w - 16) / bw, (h - 16) / bh, 1.3);
  var fitAll = (state.topic || state.lesson || state.lang !== 'both');
  if (!fitAll) k = Math.min((w - 16) / bw, 1.0); // overview: fit width, scroll down to read
  if (w < 720) k = Math.min((w - 12) / bw, 1); // phone: fit width, pan vertically
  view.k = Math.max(k, 0.08);
  view.x = (w - bw * view.k) / 2 - bx * view.k;
  view.y = (fitAll && w >= 720) ? (h - bh * view.k) / 2 - by * view.k : 6 - by * view.k;
  applyView();
}
function fitSoon(){ setTimeout(fit, 0); }
function zoomAt(f, cx, cy){
  var nk = Math.max(0.1, Math.min(4, view.k * f));
  view.x = cx - (cx - view.x) * nk / view.k;
  view.y = cy - (cy - view.y) * nk / view.k;
  view.k = nk; applyView();
}
$('zin').onclick = function(){ zoomAt(1.25, svg.clientWidth/2, svg.clientHeight/2); };
$('zout').onclick = function(){ zoomAt(0.8, svg.clientWidth/2, svg.clientHeight/2); };
$('zfit').onclick = fit;

var pointers = {}, moved = false, lastDist = 0, downAt = null;
svg.addEventListener('pointerdown', function(e){
  pointers[e.pointerId] = {x:e.clientX, y:e.clientY};
  downAt = {x:e.clientX, y:e.clientY}; moved = false;
  svg.classList.add('drag');
});
svg.addEventListener('pointermove', function(e){
  if (!pointers[e.pointerId]) return;
  var ids = Object.keys(pointers);
  if (ids.length === 2){
    var p0 = pointers[ids[0]], p1 = pointers[ids[1]];
    pointers[e.pointerId] = {x:e.clientX, y:e.clientY};
    var q0 = pointers[ids[0]], q1 = pointers[ids[1]];
    var d0 = Math.hypot(p1.x-p0.x, p1.y-p0.y), d1 = Math.hypot(q1.x-q0.x, q1.y-q0.y);
    var r = svg.getBoundingClientRect();
    if (d0 > 0) zoomAt(d1/d0, (q0.x+q1.x)/2 - r.left, (q0.y+q1.y)/2 - r.top);
    moved = true;
    return;
  }
  var dx = e.clientX - pointers[e.pointerId].x, dy = e.clientY - pointers[e.pointerId].y;
  if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) moved = true;
  if (moved){ view.x += dx; view.y += dy; applyView(); }
  pointers[e.pointerId] = {x:e.clientX, y:e.clientY};
});
function endPointer(e){ delete pointers[e.pointerId]; svg.classList.remove('drag'); setTimeout(function(){ moved = false; }, 0); }
svg.addEventListener('pointerup', endPointer);
svg.addEventListener('pointercancel', endPointer);
svg.addEventListener('wheel', function(e){
  e.preventDefault();
  var r = svg.getBoundingClientRect();
  zoomAt(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top);
}, {passive:false});
// pointer capture is deliberately not used: it would retarget click events away from the word nodes
var suppressClick = false;
svg.addEventListener('pointerup', function(){ if (moved){ suppressClick = true; setTimeout(function(){ suppressClick = false; }, 50); } });
function nodeAt(t){ while (t && t !== svg){ if (t.classList && t.classList.contains('node')) return t; t = t.parentNode; } return null; }

function centerOn(id){
  var p = layout.pos[id]; if (!p) return;
  if (view.k < 0.75) view.k = 0.9;
  view.x = svg.clientWidth/2 - p.cx * view.k;
  view.y = svg.clientHeight/2 - p.cy * view.k;
  applyView();
}

// ---------- detail panel ----------
function selectNode(id, center){
  state.sel = id;
  render();
  if (center) centerOn(id);
  showDetail(id);
}
function showDetail(id){
  var n = byId[id];
  var h = '';
  h += '<h2>' + esc(n.term) + '<span class="tag ' + n.lang + '">' + (n.lang==='de' ? '德语' : '英语') + '</span></h2>';
  h += '<div class="zh">' + esc(n.zh) + '</div><dl>';
  if (isNoun(n) && n.plural) h += '<dt>复数</dt><dd>' + esc(n.plural) + '</dd>';
  if (n.pos) h += '<dt>词性</dt><dd>' + esc(n.pos) + '</dd>';
  if (n.kind && n.kind !== '词') h += '<dt>类型</dt><dd>' + esc(n.kind === '短语' ? '固定表达' : n.kind) + '</dd>';
  h += '<dt>课次</dt><dd>' + esc(lessonStr(n)) + '</dd>';
  h += '<dt>主题</dt><dd>' + esc(topicName[n.topic]) + '</dd>';
  h += '<dt>课内话题</dt><dd>' + esc(n.lt) + '</dd>';
  if (n.note) h += '<dt>说明</dt><dd>' + esc(n.note) + '</dd>';
  h += '</dl>';
  if (n.ex && n.ex.length){ h += '<h3>例句</h3>'; n.ex.forEach(function(x){ h += '<div class="ex">' + esc(x) + '</div>'; }); }
  var rel = adj[id] || [];
  h += '<h3>关联词（' + rel.length + '）</h3>';
  if (!rel.length) h += '<div class="muted">暂未标注关联词，可按主题一起复习。</div>';
  else {
    h += '<ul class="rellist">';
    rel.forEach(function(a){
      var o = byId[a.o];
      h += '<li data-id="' + o.id + '"><span class="r">' + esc(a.type) + (a.label ? '：' + esc(a.label) : '') + '</span>' + esc(o.term) + ' <span class="muted">' + esc(o.zh) + '</span><span class="tag ' + o.lang + '">' + (o.lang==='de'?'德':'英') + '</span></li>';
    });
    h += '</ul>';
  }
  // same topic in the other language
  var other = nodes.filter(function(m){ return m.topic === n.topic && m.lang !== n.lang; });
  if (other.length){
    h += '<h3>同主题的' + (n.lang==='de' ? '英语' : '德语') + '词（' + other.length + '）</h3><div class="relchips">';
    other.slice(0, 40).forEach(function(o){ h += '<button class="relchip" data-id="' + o.id + '">' + esc(o.term) + '</button>'; });
    h += '</div>';
  }
  $('detailBody').innerHTML = h;
  $('detail').hidden = false;
  Array.prototype.forEach.call($('detailBody').querySelectorAll('[data-id]'), function(elm){
    elm.addEventListener('click', function(){
      var tid = elm.getAttribute('data-id');
      // make sure the target is visible
      var t = byId[tid];
      if (state.lang !== 'both' && state.lang !== t.lang){ state.lang = 'both'; syncLangBtns(); }
      if (state.topic && state.topic !== t.topic){ state.topic = ''; $('topic').value = ''; }
      if (state.lesson && t.lessons.indexOf(+state.lesson) < 0){ state.lesson = ''; $('lesson').value = ''; }
      selectNode(tid, true);
    });
  });
}
$('detailClose').onclick = function(){ $('detail').hidden = true; state.sel = null; if (state.view==='graph') render(); };

// ---------- list view ----------
function renderList(){
  var q = state.q.trim();
  var html = '', total = 0;
  var langs = state.lang === 'both' ? ['de','en'] : [state.lang];
  topics.forEach(function(t){
    if (state.topic && state.topic !== t.id) return;
    var groups = {};
    langs.forEach(function(lang){
      groups[lang] = nodes.filter(function(n){ return n.lang===lang && n.topic===t.id && inScope(n) && matchesQuery(n,q); });
    });
    var cnt = langs.reduce(function(a,l){ return a + groups[l].length; }, 0);
    if (!cnt) return;
    total += cnt;
    html += '<div class="topicblock"><h2>' + esc(t.name) + ' <span class="muted">' + cnt + ' 个</span></h2><div class="cols"' + (langs.length===1?' style="grid-template-columns:1fr"':'') + '>';
    langs.forEach(function(lang){
      var list = groups[lang];
      html += '<div><h3>' + (lang==='de' ? '德语' : '英语') + '（' + list.length + '）</h3>';
      if (!list.length){ html += '<div class="muted">—</div></div>'; return; }
      html += '<table><thead><tr><th>' + (lang==='de'?'德语':'英语') + '</th>' + (lang==='de'?'<th>复数</th>':'') + '<th>中文</th><th>课次</th><th class="ex">例句</th></tr></thead><tbody>';
      list.forEach(function(n){
        html += '<tr data-id="' + n.id + '"><td class="term">' + esc(n.term) + (n.kind && n.kind!=='词' ? '<span class="tag">' + esc(n.kind==='短语'?'固定表达':n.kind) + '</span>' : '') + '</td>' +
          (lang==='de' ? '<td>' + esc(isNoun(n) ? (n.plural || '') : '') + '</td>' : '') +
          '<td>' + esc(n.zh) + '</td><td class="les">' + n.lessons.join('、') + '</td><td class="ex">' + esc((n.ex||[])[0] || '') + '</td></tr>';
      });
      html += '</tbody></table></div>';
    });
    html += '</div></div>';
  });
  $('listBody').innerHTML = html || '<p class="muted">没有符合条件的词。</p>';
  $('listCount').textContent = '共 ' + total + ' 个词条';
  Array.prototype.forEach.call($('listBody').querySelectorAll('tr[data-id]'), function(tr){
    tr.addEventListener('click', function(){ showDetail(tr.getAttribute('data-id')); state.sel = tr.getAttribute('data-id'); });
  });
}

// ---------- relations view ----------
var REL_ORDER = ['动静配对','反义','对比','配对','近义','同义','词族','动词-名词','顺序','相关','比较级','德英对应'];
var REL_DESC = {
  '动静配对':'legen/liegen、stellen/stehen：放下去（Wohin? 第四格）↔ 已经在那儿（Wo? 第三格）',
  '反义':'意思相反的词，成对记忆',
  '对比':'容易混淆、需要分开记的词',
  '配对':'成对出现的词（如父亲/母亲、房东/租客）',
  '近义':'意思相近的词',
  '同义':'意思相同的说法',
  '词族':'同一个词根派生出来的词',
  '动词-名词':'动词和对应的名词',
  '顺序':'按顺序记忆的词（先后、季节、一天的时段）',
  '相关':'同一场景里经常一起出现的词',
  '比较级':'原级与比较级',
  '德英对应':'德语和英语中同一话题或意思对应的词'
};
function renderRel(){
  var q = state.q.trim();
  var html = '', total = 0;
  REL_ORDER.forEach(function(type){
    var list = edges.filter(function(e){
      if (e.type !== type) return false;
      var a = byId[e.s], b = byId[e.t];
      if (!(inScope(a) || inScope(b))) return false;
      if (state.lang !== 'both' && type === '德英对应') return false;
      if (q && !(matchesQuery(a,q) || matchesQuery(b,q))) return false;
      if (state.topic && a.topic !== state.topic && b.topic !== state.topic) return false;
      return true;
    });
    if (!list.length) return;
    total += list.length;
    html += '<div class="relgroup"><h2>' + esc(type) + ' <span class="muted">' + list.length + ' 组 · ' + esc(REL_DESC[type] || '') + '</span></h2><div class="relchips">';
    list.forEach(function(e){
      var a = byId[e.s], b = byId[e.t];
      html += '<button class="relchip" data-a="' + a.id + '" data-b="' + b.id + '">' + esc(a.term) + '<span class="r">↔</span>' + esc(b.term) + (e.label ? '<span class="r">' + esc(e.label) + '</span>' : '') + '</button>';
    });
    html += '</div></div>';
  });
  $('relBody').innerHTML = html || '<p class="muted">没有符合条件的关系。</p>';
  $('relIntro').textContent = '共 ' + total + ' 组关系。点一组关系，会跳到图谱并高亮这两个词。';
  Array.prototype.forEach.call($('relBody').querySelectorAll('.relchip'), function(btn){
    btn.addEventListener('click', function(){
      setView('graph');
      var a = btn.getAttribute('data-a');
      selectNode(a, true);
    });
  });
}

// ---------- controls ----------
function syncLangBtns(){
  Array.prototype.forEach.call(document.querySelectorAll('.sbtn[data-lang]'), function(b){ b.classList.toggle('active', b.getAttribute('data-lang') === state.lang); });
}
function setView(v){
  state.view = v;
  $('detail').hidden = true; state.sel = null;
  $('graphView').hidden = v !== 'graph';
  $('listView').hidden = v !== 'list';
  $('relView').hidden = v !== 'rel';
  Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function(b){ b.classList.toggle('active', b.getAttribute('data-view') === v); });
  update(true);
}
function update(refit){
  if (state.view === 'graph'){ render(); if (refit) fit(); }
  else if (state.view === 'list') renderList();
  else renderRel();
}

// fill selects
topics.forEach(function(t){
  var c = nodes.filter(function(n){ return n.topic === t.id; }).length;
  if (!c) return;
  var o = document.createElement('option'); o.value = t.id; o.textContent = t.name + '（' + c + '）'; $('topic').appendChild(o);
});
for (var l = 1; l <= 28; l++){
  var c = nodes.filter(function(n){ return n.lessons.indexOf(l) >= 0; }).length;
  var o = document.createElement('option'); o.value = l; o.textContent = '第 ' + l + ' 课（' + c + '）'; $('lesson').appendChild(o);
}
Array.prototype.forEach.call(document.querySelectorAll('.sbtn[data-lang]'), function(b){
  b.addEventListener('click', function(){ state.lang = b.getAttribute('data-lang'); syncLangBtns(); update(true); });
});
Array.prototype.forEach.call(document.querySelectorAll('.vbtn'), function(b){
  b.addEventListener('click', function(){ setView(b.getAttribute('data-view')); });
});
$('q').addEventListener('input', function(e){ state.q = e.target.value; update(); });
$('topic').addEventListener('change', function(e){ state.topic = e.target.value; update(true); });
$('lesson').addEventListener('change', function(e){ state.lesson = e.target.value; update(true); });
$('showLabels').addEventListener('change', function(e){ state.labels = e.target.checked; update(true); });
$('showCross').addEventListener('change', function(e){ state.cross = e.target.checked; update(); });
$('reset').addEventListener('click', function(){
  state.lang='both'; state.q=''; state.topic=''; state.lesson=''; state.labels=true; state.cross=true; state.sel=null;
  $('q').value=''; $('topic').value=''; $('lesson').value=''; $('showLabels').checked=true; $('showCross').checked=true;
  $('detail').hidden = true; syncLangBtns(); update(true);
});

// legend
(function(){
  var items = [
    ['<span class="sw" style="background:var(--de-bg);border-color:var(--de)"></span>德语词'],
    ['<span class="sw" style="background:var(--en-bg);border-color:var(--en)"></span>英语词'],
    ['<svg><line x1="0" y1="5" x2="34" y2="5" stroke="var(--line2)" stroke-width="1.5"/></svg>德语/英语内部关联（词族、近义、相关等）'],
    ['<svg><line x1="0" y1="5" x2="34" y2="5" stroke="var(--line2)" stroke-width="1.5" stroke-dasharray="2 3"/></svg>反义 / 对比'],
    ['<svg><line x1="0" y1="5" x2="34" y2="5" stroke="var(--cross)" stroke-width="1.5" stroke-dasharray="5 4"/></svg>德英对应（同一话题）']
  ];
  $('legend').innerHTML = items.map(function(i){ return '<span class="it">' + i[0] + '</span>'; }).join('') +
    '<span class="it">框 = 主题分组；上半部分是德语，下半部分是英语；节点下方小字是中文意思。</span>';
})();

var deN = nodes.filter(function(n){ return n.lang==='de'; }).length, enN = nodes.length - deN;
$('footStats').textContent = '德语 ' + deN + ' 个 · 英语 ' + enN + ' 个 · 关系 ' + edges.length + ' 条';
$('subline').textContent = '第 1–28 课 · 德语 ' + deN + ' 个 · 英语 ' + enN + ' 个 · 按主题分组，连线表示词与词的关系';

var rt;
window.addEventListener('resize', function(){ clearTimeout(rt); rt = setTimeout(function(){ if (state.view==='graph'){ render(); fit(); } }, 150); });

render(); fit();
window.__vocabReady = true;
})();
