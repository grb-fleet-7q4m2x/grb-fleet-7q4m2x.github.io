/* خريطة عربياتي: every car on a map + voice search + movement history, from the same data as عربياتي */
(function () {
    var D = window.FLEET || { cars: [], updated: '', lagNote: '' };
    var HIST = window.HISTORY || { started: '', cars: {} };
    var cars = D.cars || [];
    var stateLabel = { garage: 'في الجراج', working: 'شغل', silent: 'صامتة', broken: 'جهاز مقطوع' };
    var filter = 'all', query = '', selected = '';
    var filters = [['all', 'الكل'], ['working', 'شغل'], ['garage', 'الجراج'], ['silent', 'صامتة'], ['broken', 'جهاز مقطوع']];

    function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function num(html) { return html.replace(/[0-9]+(?:[\/:.\u2011-][0-9]+)*/g, function (m) { return '<bdi dir="ltr">' + m + '</bdi>'; }); }
    function E(v) { return num(esc(v)); }
    function norm(v) {
        return String(v || '').replace(/[\u0623\u0625\u0622\u0627]/g, '\u0627').replace(/[\u0649\u064A]/g, '\u064A').replace(/\u0629/g, '\u0647')
            .replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    }
    function fixDigits(v) {
        var t = String(v || '').replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x660); })
            .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x6F0); });
        if (/^[0-9\s\u200e\u200f\-]+$/.test(t) && /[0-9]/.test(t)) t = t.replace(/[\s\u200e\u200f]+/g, '');
        return t;
    }
    function ll(car) { var m = /^(-?[\d.]+),\s*(-?[\d.]+)$/.exec(car.coords || ''); return m ? [parseFloat(m[1]), parseFloat(m[2])] : null; }
    function key(car) { return car.code; }

    /* ---- time: refresh time and each car's signal age ---- */
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function refreshDate() {
        var m = /^(\d+)\/(\d+)\s+(\d+):(\d+)\s*([صم])/.exec(D.updated || '');
        if (!m) return null;
        var h = parseInt(m[3], 10) % 12 + (m[5] === 'م' ? 12 : 0);
        var now = new Date();
        return new Date(now.getFullYear(), parseInt(m[2], 10) - 1, parseInt(m[1], 10), h, parseInt(m[4], 10));
    }
    function sigDate(car) {
        var rd = refreshDate();
        if (!rd || !car.sig) return null;
        var m = /^(?:(\d+)\/(\d+)\s+)?(\d+):(\d+)$/.exec(car.sig);
        if (!m) return null;
        var d = m[1] ? new Date(rd.getFullYear(), parseInt(m[2], 10) - 1, parseInt(m[1], 10), parseInt(m[3], 10), parseInt(m[4], 10))
                     : new Date(rd.getFullYear(), rd.getMonth(), rd.getDate(), parseInt(m[3], 10), parseInt(m[4], 10));
        if (d > rd && !m[1]) d = new Date(d.getTime() - 86400000);
        if (d > rd) d = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
        return d;
    }
    function mw(n) { return n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتين' : (n <= 10 ? n + ' دقائق' : n + ' دقيقة'); }
    function ago(ms) {
        var min = Math.max(0, Math.round(ms / 60000));
        if (min < 1) return 'دلوقتي';
        if (min < 60) return 'من ' + mw(min);
        var h = Math.floor(min / 60), r = min % 60;
        var hw = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : (h <= 10 ? h + ' ساعات' : h + ' ساعة');
        if (h < 24) return 'من ' + hw + (r ? ' و' + mw(r) : '');
        var d = Math.floor(h / 24);
        return d < 60 ? 'من ' + d + ' يوم' : 'من أكتر من شهرين';
    }
    function ageText(car) {
        var sd = sigDate(car), rd = refreshDate();
        if (!sd || !rd) return { t: car.sig ? 'آخر إشارة ' + car.sig : 'آخر إشارة مش معروفة', old: true };
        var ms = rd - sd;
        return { t: 'آخر إشارة ' + car.sig + ' (' + ago(ms) + ' وقت السحبة)', old: ms > 2 * 3600000 };
    }
    function where(car) { return car.state === 'broken' ? 'آخر موقع معروف (قديم): ' + (car.loc || 'مش مسجل') : (car.loc || 'مكانه مش مسجل'); }
    function gmaps(car) { var p = ll(car); return p ? 'https://www.google.com/maps?q=' + p[0] + ',' + p[1] : ''; }
    function matches(car) {
        if (filter !== 'all' && car.state !== filter) return false;
        var n = norm(query);
        return !n || norm(car.plate + ' ' + car.driver + ' ' + car.code).indexOf(n) !== -1;
    }
    function detailHtml(car) {
        var a = ageText(car);
        return '<div class="pl">' + E(car.plate) + ' — ' + E(car.driver || 'بدون سائق') + '</div>' +
            '<div>كود ' + E(String(car.code || '').replace('-', '\u2011')) + ' · ' + esc(stateLabel[car.state] || '') + '</div>' +
            '<div>' + E(where(car)) + '</div><div class="age' + (a.old ? ' old' : '') + '">' + E(a.t) + '</div>' +
            (gmaps(car) ? '<div><a href="' + gmaps(car) + '" target="_blank" rel="noopener">افتح في خرائط جوجل</a></div>' : '');
    }

    /* ---- header / live age ---- */
    function tick() {
        var rd = refreshDate();
        document.getElementById('updated').innerHTML = E('آخر سحبة جي بي إس: ' + (D.updated || '') + (rd ? ' (' + ago(Date.now() - rd.getTime()).replace('من ', 'من ') + ')' : ''));
    }
    document.getElementById('lag').innerHTML = E((D.lagNote || '') + ' المواقع مش لحظية: كل عربية مكتوب جنبها عمر آخر إشارة.');
    function closing() {
        document.getElementById('closing').innerHTML = E('المواقع بتتحدث مع كل سحبة جي بي إس، مش لحظية. الصفحة بتشيك لوحدها كل 3 دقايق لو في سحبة جديدة. آخر سحبة ' + (D.updated || '') + '.');
    }

    /* ---- map ---- */
    var map = L.map('map', { zoomControl: true, attributionControl: true }).setView([30.8, 30.0], 7);
    var tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
    var errs = 0, oks = 0, note = document.getElementById('mapnote');
    tiles.on('tileerror', function () { errs++; if (errs > 6 && oks === 0) { note.hidden = false; note.textContent = 'خلفية الخريطة مش بتحمّل على الشبكة دي. العربيات متسجلة في القايمة تحت وكل واحدة ليها زرار يفتح خرائط جوجل.'; } });
    tiles.on('tileload', function () { oks++; note.hidden = true; });
    function zoomClass() { var el = document.getElementById('map'); if (map.getZoom() < 10) el.classList.add('far'); else el.classList.remove('far'); }
    map.on('zoomend', zoomClass); zoomClass();
    var layer = L.layerGroup().addTo(map), trail = L.layerGroup().addTo(map), markers = {};

    function groups(list) {
        var g = {}, order = [];
        list.forEach(function (car) {
            var p = ll(car); if (!p) return;
            var k = car.state === 'broken' ? 'b' + car.code : Math.round(p[0] / 0.002) + ':' + Math.round(p[1] / 0.002);
            if (!g[k]) { g[k] = { p: p, cars: [] }; order.push(k); }
            g[k].cars.push(car);
        });
        return order.map(function (k) { return g[k]; });
    }
    function pinHtml(grp) {
        var c = grp.cars;
        if (c.length === 1) {
            var a = ageText(c[0]);
            return '<div class="pin s-' + c[0].state + '"><b>' + E(c[0].plate) + '</b><span>' + E(c[0].driver || 'بدون سائق') + '</span></div>';
        }
        var locs = {}; c.forEach(function (x) { locs[x.loc] = 1; });
        var title = c.every(function (x) { return x.state === 'garage'; }) ? 'الجراج' : (Object.keys(locs).length === 1 ? c[0].loc : 'مكان واحد');
        return '<div class="pin s-' + c[0].state + '"><b>' + E(title) + '</b><span>' + E(c.length + ' عربية') + '</span></div>';
    }
    function groupPopup(grp) {
        if (grp.cars.length === 1) return detailHtml(grp.cars[0]);
        return grp.cars.map(function (car) { return '<div>' + E(car.plate) + ' — ' + E(car.driver || 'بدون سائق') + '</div>'; }).join('');
    }

    function render() {
        var list = cars.filter(matches);
        layer.clearLayers(); markers = {};
        var pts = [];
        groups(list).forEach(function (grp) {
            var icon = L.divIcon({ html: pinHtml(grp), className: '', iconSize: [0, 0] });
            var m = L.marker(grp.p, { icon: icon }).bindPopup(groupPopup(grp)).addTo(layer);
            grp.cars.forEach(function (car) { markers[key(car)] = m; });
            if (grp.cars[0].state !== 'broken') pts.push(grp.p);
        });
        if (!pts.length) groups(list).forEach(function (g) { pts.push(g.p); });
        if (pts.length && !selected) map.fitBounds(L.latLngBounds(pts).pad(0.15), { maxZoom: 14 });
        document.getElementById('count').innerHTML = E(list.length === cars.length ? 'كل العربيات (' + cars.length + ')' : list.length + ' عربية من ' + cars.length);
        document.getElementById('list').innerHTML = list.map(function (car) {
            var a = ageText(car);
            return '<div class="row s-' + esc(car.state) + '"><div class="top"><div class="name">' + E(car.plate) + ' — ' + E(car.driver || 'بدون سائق') + '</div><div class="st">' + esc(stateLabel[car.state] || '') + '</div></div>' +
                '<div class="detail">كود ' + E(String(car.code || '').replace('-', '\u2011')) + ' · ' + E(where(car)) + '</div>' +
                '<div class="detail age' + (a.old ? ' old' : '') + '">' + E(a.t) + '</div>' +
                '<div class="acts"><button class="btn" type="button" data-k="' + esc(key(car)) + '">وريني على الخريطة وحركتها</button>' +
                (gmaps(car) ? '<a class="btn" href="' + gmaps(car) + '" target="_blank" rel="noopener">خرائط جوجل</a>' : '') + '</div></div>';
        }).join('');
        Array.prototype.forEach.call(document.querySelectorAll('#list [data-k]'), function (b) {
            b.addEventListener('click', function () { choose(b.getAttribute('data-k'), true); });
        });
    }

    /* ---- history ---- */
    var hcar = document.getElementById('hcar'), hfrom = document.getElementById('hfrom'), hto = document.getElementById('hto'), hout = document.getElementById('hout');
    function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function dayLabel(s) { var p = s.split('-'); return parseInt(p[2], 10) + '/' + parseInt(p[1], 10); }
    function hm(t) { return t.slice(11); }
    function km(a, b) {
        var r = 6371, p1 = a[0] * Math.PI / 180, p2 = b[0] * Math.PI / 180, dp = p2 - p1, dl = (b[1] - a[1]) * Math.PI / 180;
        var x = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
        return 2 * r * Math.asin(Math.sqrt(x));
    }
    function fillPicker() {
        hcar.innerHTML = cars.map(function (c) { return '<option value="' + esc(key(c)) + '">' + esc(c.plate + ' — ' + (c.driver || 'بدون سائق')) + '</option>'; }).join('');
        if (selected) hcar.value = selected;
    }
    function showHistory() {
        trail.clearLayers();
        var k = hcar.value, car = cars.filter(function (c) { return key(c) === k; })[0];
        var pts = (HIST.cars && HIST.cars[k]) || [];
        var from = hfrom.value, to = hto.value || from;
        var started = HIST.started || '';
        var html = '';
        if (!car) { hout.innerHTML = ''; return; }
        if (!from) { hout.innerHTML = '<p class="note">اختار يوم "من" الأول.</p>'; return; }
        if (to < from) { var t = from; from = to; to = t; }
        if (started && from < started.slice(0, 10)) {
            html += '<p class="note">' + E('السجل عندنا بدأ يوم ' + dayLabel(started.slice(0, 10)) + ' الساعة ' + hm(started) + '. قبل كده مفيش حاجة متسجلة. لو عايز تاريخ أقدم قولنا وإحنا نجيبه من ETIT.') + '</p>';
        }
        var sel = pts.filter(function (p) { return p[5].slice(0, 10) >= from && p[0].slice(0, 10) <= to; });
        if (!sel.length) { hout.innerHTML = html + '<p>' + E('مفيش مواقع متسجلة للعربية دي من ' + dayLabel(from) + ' لـ ' + dayLabel(to) + '.') + '</p>'; return; }
        var total = 0, latlngs = [];
        var items = sel.map(function (p, i) {
            var pos = [p[1], p[2]]; latlngs.push(pos);
            if (i > 0) total += km([sel[i - 1][1], sel[i - 1][2]], pos);
            var same = p[0] === p[5];
            var when = same ? (dayLabel(p[0].slice(0, 10)) + ' ' + hm(p[0])) : (dayLabel(p[0].slice(0, 10)) + ' ' + hm(p[0]) + ' لحد ' + dayLabel(p[5].slice(0, 10)) + ' ' + hm(p[5]));
            var m = L.marker(pos, { icon: L.divIcon({ html: '<div class="stop"></div>', className: '', iconSize: [14, 14], iconAnchor: [7, 7] }) })
                .bindPopup('<div class="pl">' + E(p[3] || 'مكان مش مسجل') + '</div><div>' + E(when) + '</div>').addTo(trail);
            return '<div class="h-item">' + E(when) + '<br>' + (same ? 'اتسجل في ' : 'كان واقف في ') + E(p[3] || 'مكان مش مسجل') + ' · ' + esc(stateLabel[p[4]] || '') + '</div>';
        });
        if (latlngs.length > 1) L.polyline(latlngs, { color: '#0f6b5c', weight: 4, opacity: 0.8, dashArray: '8 6' }).addTo(trail);
        map.fitBounds(L.latLngBounds(latlngs).pad(0.2), { maxZoom: 14 });
        var stops = sel.filter(function (p) { return p[0] !== p[5]; }).length;
        html += '<div class="h-sum">' + E(car.plate + ' — ' + (car.driver || 'بدون سائق') + ': ' + sel.length + ' نقطة متسجلة، ' + stops + ' وقفة، حوالي ' + total.toFixed(1) + ' كم بخط مستقيم بين النقط (المشوار الحقيقي أطول). النقط بتتسجل مع كل سحبة.') + '</div>' + items.join('');
        hout.innerHTML = html;
    }
    document.getElementById('hgo').addEventListener('click', showHistory);
    hcar.addEventListener('change', function () { selected = hcar.value; showHistory(); });

    function choose(k, scroll) {
        selected = k; hcar.value = k;
        var today = ymd(new Date());
        if (!hfrom.value) { hfrom.value = (HIST.started || today).slice(0, 10); hto.value = today; }
        var m = markers[k];
        if (scroll) window.scrollTo(0, document.getElementById('map').getBoundingClientRect().top + window.pageYOffset - 10);
        showHistory();
        if (m) { m.openPopup(); }
    }

    /* ---- search + voice ---- */
    var q = document.getElementById('q'), micnote = document.getElementById('micnote');
    function say(msg) { if (!msg) { micnote.hidden = true; micnote.textContent = ''; } else { micnote.hidden = false; micnote.textContent = msg; } }
    function search(text, pick) {
        query = fixDigits(text); q.value = query; selected = ''; trail.clearLayers(); hout.innerHTML = '';
        render();
        var list = cars.filter(matches);
        if (pick && query && list.length) choose(key(list[0]), false);
        if (pick && query && !list.length) say('مفيش عربية بالاسم أو الرقم ده. جرّب أربع أرقام من اللوحة أو اسم السواق.');
    }
    q.addEventListener('input', function () { var f = fixDigits(q.value); if (f !== q.value) q.value = f; query = f; selected = ''; render(); });
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { search(q.value, true); q.blur(); } });
    q.addEventListener('change', function () { search(q.value, true); });
    document.getElementById('clear').addEventListener('click', function () { say(''); search('', false); trail.clearLayers(); hout.innerHTML = ''; });
    var listening = false, mic = document.getElementById('mic'), miclabel = document.getElementById('miclabel');
    mic.addEventListener('click', function () {
        var Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Ctor) { say('المتصفح ده مش بيدعم البحث بالصوت جوه الصفحة. استخدم ميك الكيبورد تحت خانة البحث.'); return; }
        if (listening) return;
        var rec; try { rec = new Ctor(); } catch (e) { say('مش قادر أشغل الميك. استخدم ميك الكيبورد.'); return; }
        rec.lang = 'ar-EG'; rec.interimResults = false; rec.maxAlternatives = 3; rec.continuous = false;
        listening = true; miclabel.textContent = '🎤 بسمعك… اتكلم'; say('بسمعك… قول رقم اللوحة أو اسم السواق.');
        rec.onresult = function (ev) {
            var text = ''; try { text = ev.results[0][0].transcript || ''; } catch (e) { text = ''; }
            if (!text) { say('مسمعتش حاجة. جرّب تاني.'); return; }
            say(''); search(text.trim(), true);
        };
        rec.onerror = function (ev) {
            var c = ev && ev.error;
            if (c === 'not-allowed' || c === 'service-not-allowed') say('المتصفح رفض الميك. افتح الصفحة في كروم واسمح بالميكروفون، أو استخدم ميك الكيبورد.');
            else if (c === 'no-speech') say('مسمعتش صوت. جرّب تاني.');
            else if (c === 'network') say('البحث بالصوت محتاج إنترنت. جرّب تاني.');
            else say('البحث بالصوت مش شغال دلوقتي. استخدم ميك الكيبورد.');
        };
        rec.onend = function () { listening = false; miclabel.textContent = '🎤 دوّر بالصوت'; };
        try { rec.start(); } catch (e) { listening = false; miclabel.textContent = '🎤 دوّر بالصوت'; say('الميك مش فتح. استخدم ميك الكيبورد.'); }
    });

    function renderFilters() {
        var el = document.getElementById('filters');
        el.innerHTML = filters.map(function (f) { return '<button class="chip' + (f[0] === filter ? ' on' : '') + '" type="button" data-f="' + f[0] + '">' + f[1] + '</button>'; }).join('');
        Array.prototype.forEach.call(el.querySelectorAll('.chip'), function (b) { b.addEventListener('click', function () { filter = b.getAttribute('data-f'); selected = ''; renderFilters(); render(); }); });
    }

    /* ---- pick up new refreshes by itself every 3 minutes ---- */
    function reload(src, done) {
        var s = document.createElement('script');
        s.src = src + '?t=' + Date.now();
        s.onload = function () { done(); if (s.parentNode) s.parentNode.removeChild(s); };
        s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); };
        document.head.appendChild(s);
    }
    setInterval(function () {
        if (!window.FleetGate) return;
        window.FleetGate.reload(function (F, H) {
            if (F && F.updated !== D.updated) {
                D = F; cars = D.cars || []; HIST = H || HIST;
                fillPicker(); render(); closing(); tick(); if (selected) showHistory();
            }
        });
    }, 180000);
    setInterval(tick, 30000);

    var today = ymd(new Date());
    hfrom.value = today; hto.value = today;
    fillPicker(); renderFilters(); render(); closing(); tick();
})();
