/* standalone عربياتي page: search, filters, voice search, spoken result */
(function () {
    var D = window.FLEET || { cars: [], trailers: [], updated: '', lagNote: '' };
    var cars = D.cars || [];
    var trailers = D.trailers || [];

    var stateLabel = { garage: 'في الجراج', working: 'شغل', silent: 'صامتة', broken: 'جهاز الجي بي إس مقطوع' };
    var DAY = 24 * 60 * 60 * 1000;

    function norm(v) {
        return (v || '')
            .replace(/[\u0623\u0625\u0622\u0627]/g, '\u0627')
            .replace(/[\u0649\u064A]/g, '\u064A')
            .replace(/\u0629/g, '\u0647')
            .replace(/[\u064B-\u0652]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }
    function fixDigits(v) {
        /* Arabic-Indic digits -> 0-9. A query made only of digits and spaces (voice typing says
           "66 13" for 6613) -> the digits with no spaces. */
        var t = String(v || '').replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x660); })
            .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x6F0); });
        if (/^[0-9\s\u200e\u200f\-]+$/.test(t) && /[0-9]/.test(t)) t = t.replace(/[\s\u200e\u200f]+/g, '');
        return t;
    }
    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function parseDate(v) {
        var m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(v || '');
        return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    }
    function daysLeft(exp) {
        var d = parseDate(exp);
        if (!d) return null;
        var t = new Date();
        var s = new Date(t.getFullYear(), t.getMonth(), t.getDate());
        return Math.round((d.getTime() - s.getTime()) / DAY);
    }
    function licenceText(car) {
        var lic = car.lic;
        if (!lic || !lic.expiry) return 'رخصة القاطرة مش موجودة';
        var days = daysLeft(lic.expiry);
        var letters = lic.letters ? ' ' + lic.letters : '';
        if (days !== null && days < 0) return 'رخصة القاطرة' + letters + ' منتهية بقالها ' + Math.abs(days) + ' يوم (' + lic.expiry + ')';
        if (days === 0) return 'رخصة القاطرة' + letters + ' تنتهي النهاردة (' + lic.expiry + ')';
        if (days !== null && days <= 30) return 'رخصة القاطرة' + letters + ' تنتهي ' + lic.expiry + ' (باقي ' + days + ' يوم)';
        return 'رخصة القاطرة' + letters + ' تنتهي ' + lic.expiry;
    }
    function carDetail(car) {
        var bits = ['كود ' + String(car.code || '').replace('-', '\u2011'), stateLabel[car.state] || ''];
        if (car.loc) bits.push(car.loc);
        if (car.sig) bits.push('آخر إشارة ' + car.sig);
        if (car.leave) bits.push('أجازة');
        if (car.oil !== null && car.oil <= 20) bits.push('الزيت خلص أو قرب يخلص');
        var note = car.lic && car.lic.note ? ' · ' + car.lic.note : '';
        return licenceText(car) + note + ' · ' + bits.filter(Boolean).join(' · ');
    }
    function oilValue(car) {
        if (car.oil === null) return 'زيت: لسه مش مسجل';
        if (car.oil < 0) return 'زيت متأخر ' + Math.abs(car.oil) + ' ساعة';
        return 'زيت ' + car.oil + ' ساعة';
    }
    function speechText(car) {
        var bits = ['عربية ' + car.plate];
        if (car.driver) bits.push('السواق ' + car.driver);
        bits.push(stateLabel[car.state] || '');
        if (car.loc) bits.push(car.loc);
        if (car.sig) bits.push('آخر إشارة ' + car.sig);
        bits.push(licenceText(car));
        if (car.oil !== null) bits.push(car.oil < 0 ? 'الزيت متأخر ' + Math.abs(car.oil) + ' ساعة' : 'باقي ' + car.oil + ' ساعة للزيت');
        return bits.filter(Boolean).join('، ');
    }

    var filters = [
        { value: 'all', label: 'الكل' },
        { value: 'working', label: 'شغل' },
        { value: 'garage', label: 'الجراج' },
        { value: 'silent', label: 'صامتة' },
        { value: 'broken', label: 'جهاز مقطوع' },
        { value: 'oil', label: 'زيت 20 ساعة أو أقل' },
        { value: 'licence', label: 'رخصة قرب تنتهي' }
    ];

    var query = '';
    var filter = 'all';
    var sayOn = false;
    var shown = [];

    var el = {
        updated: document.getElementById('updated'),
        facts: document.getElementById('facts'),
        q: document.getElementById('q'),
        note: document.getElementById('note'),
        filters: document.getElementById('filters'),
        count: document.getElementById('count'),
        cars: document.getElementById('cars'),
        licfacts: document.getElementById('licfacts'),
        lics: document.getElementById('lics'),
        trailersTitle: document.getElementById('trailers-title'),
        trailers: document.getElementById('trailers'),
        oil: document.getElementById('oil'),
        closing: document.getElementById('closing'),
        mic: document.getElementById('mic'),
        miclabel: document.getElementById('miclabel'),
        say: document.getElementById('say')
    };

    function row(name, detail, value, known) {
        return '<div class="row"><div class="name">' + name + '</div>' +
            (value ? '<div class="value' + (known ? ' known' : '') + '">' + value + '</div>' : '') +
            (detail ? '<div class="detail">' + detail + '</div>' : '') + '</div>';
    }
    function plate(p) { return '<span class="plate">\u200E' + esc(p) + '\u200E</span>'; }

    function counts() {
        var c = { working: 0, garage: 0, silent: 0, broken: 0, lowOil: 0, valid: 0, soon: 0, expired: 0, missing: 0 };
        cars.forEach(function (car) {
            c[car.state] = (c[car.state] || 0) + 1;
            if (car.oil !== null && car.oil <= 20) c.lowOil++;
            var d = car.lic && car.lic.expiry ? daysLeft(car.lic.expiry) : null;
            if (d === null) c.missing++;
            else if (d < 0) c.expired++;
            else if (d <= 30) c.soon++;
            else c.valid++;
        });
        return c;
    }

    function renderFacts() {
        var c = counts();
        el.facts.innerHTML = [
            ['عدد العربيات', cars.length + ' عربية'],
            ['شغل', c.working + ' عربية'],
            ['في الجراج', c.garage + ' عربية'],
            ['صامتة', c.silent + ' عربية'],
            ['جهاز مقطوع', c.broken + ' عربية']
        ].map(function (f) { return '<div class="k">' + f[0] + '</div><div class="v">' + f[1] + '</div>'; }).join('');
    }

    function renderFilters() {
        el.filters.innerHTML = filters.map(function (f) {
            return '<button type="button" class="chip' + (f.value === filter ? ' on' : '') + '" data-filter="' + f.value + '">' + f.label + '</button>';
        }).join('');
        Array.prototype.forEach.call(el.filters.querySelectorAll('.chip'), function (btn) {
            btn.addEventListener('click', function () {
                filter = btn.getAttribute('data-filter');
                renderFilters();
                renderCars();
            });
        });
    }

    function passes(car) {
        if (filter === 'oil') return car.oil !== null && car.oil <= 20;
        if (filter === 'licence') { var d = car.lic && car.lic.expiry ? daysLeft(car.lic.expiry) : null; return d !== null && d <= 30; }
        if (filter !== 'all') return car.state === filter;
        return true;
    }
    function matches(car, needle) {
        if (!needle) return true;
        return norm(car.plate + ' ' + car.driver + ' ' + car.code + ' ' + (car.lic ? car.lic.letters : '')).indexOf(needle) !== -1;
    }

    function renderCars() {
        var needle = norm(query);
        shown = cars.filter(function (car) { return passes(car) && matches(car, needle); });
        el.count.textContent = shown.length === cars.length ? 'كل العربيات (' + cars.length + ')' : shown.length + ' عربية من ' + cars.length;
        if (!shown.length) {
            el.cars.innerHTML = '<div class="empty">مفيش عربية بالرقم أو الاسم ده. جرّب أربع أرقام من اللوحة، أو اسم السواق زي ما هو مكتوب في الشيت.</div>';
            return;
        }
        el.cars.innerHTML = shown.map(function (car) {
            return row(plate(car.plate) + ' — ' + esc(car.driver), esc(carDetail(car)), esc(oilValue(car)), car.oil !== null);
        }).join('');
    }

    function renderLicences() {
        var c = counts();
        el.licfacts.innerHTML = [
            ['سارية', c.valid + ' رخصة'],
            ['قرب تنتهي', c.soon + ' رخصة'],
            ['منتهية', c.expired + ' رخصة'],
            ['مش موجودة', c.missing + ' عربية']
        ].map(function (f) { return '<div class="k">' + f[0] + '</div><div class="v">' + f[1] + '</div>'; }).join('');

        var urgent = cars.filter(function (car) {
            var d = car.lic && car.lic.expiry ? daysLeft(car.lic.expiry) : null;
            return d !== null && d <= 30;
        }).sort(function (a, b) { return daysLeft(a.lic.expiry) - daysLeft(b.lic.expiry); });

        if (!urgent.length) { el.lics.innerHTML = ''; return; }
        el.lics.innerHTML = '<div class="callout warn"><h3>رخص محتاجة تحرك (' + urgent.length + ')</h3>' +
            urgent.map(function (car) {
                return row(plate(car.plate) + ' — ' + esc(car.driver), esc(licenceText(car)), esc(car.lic.expiry), true);
            }).join('') + '</div>';
    }

    function renderTrailers() {
        el.trailersTitle.textContent = 'رخص المقطورات (' + trailers.length + ')';
        if (!trailers.length) { el.trailers.innerHTML = ''; return; }
        el.trailers.innerHTML = '<div class="rows">' + trailers.map(function (t) {
            var d = daysLeft(t.expiry);
            var parts = [];
            if (t.letters) parts.push(t.letters);
            if (d !== null && d < 0) parts.push('منتهية بقالها ' + Math.abs(d) + ' يوم');
            else if (d !== null && d <= 30) parts.push('باقي ' + d + ' يوم');
            if (t.note) parts.push(t.note);
            return row('مقطورة ' + plate(t.plate), esc(parts.join(' · ')), esc(t.expiry), Boolean(t.expiry));
        }).join('') + '</div>';
    }

    function renderOil() {
        var low = cars.filter(function (car) { return car.oil !== null && car.oil <= 20; });
        if (!low.length) { el.oil.innerHTML = '<div class="callout"><p>مفيش عربية زيتها قرب يخلص على الحساب اللي معانا.</p></div>'; return; }
        el.oil.innerHTML = '<div class="callout warn"><h3>محتاجة تغيير (' + low.length + ')</h3><p>' +
            low.map(function (car) {
                return esc(car.plate + ' — ' + car.driver + (car.oil < 0 ? ' (متأخر ' + Math.abs(car.oil) + ' ساعة)' : ' (' + car.oil + ' ساعة)'));
            }).join('، ') + '.</p></div>';
    }

    function renderClosing() {
        el.updated.textContent = 'تحديث ' + (D.updated || '') + (D.oilNote ? ' · زيت ' + D.oilNote : '');
        el.closing.textContent = 'آخر قراءة جي بي إس ' + (D.updated || '') + '. ' +
            (D.oilNote ? 'الزيت محسوب على ساعات 8/12 كاملة (تحديث ' + D.oilNote + '). ' : '') + (D.lagNote || '') +
            ' الرخص من كروت آخر مرة اتقرت (2 ديسمبر). الصفحة بتتحدث كل ساعتين من 8 الصبح لـ 6 المغرب من قراءة الجي بي إس.';
    }

    /* ---------- voice ---------- */
    function note(msg) {
        if (!msg) { el.note.hidden = true; el.note.textContent = ''; return; }
        el.note.hidden = false;
        el.note.textContent = msg;
    }
    function speechCtor() {
        return window.SpeechRecognition || window.webkitSpeechRecognition || null;
    }
    function speak(text) {
        if (!('speechSynthesis' in window)) return false;
        try {
            window.speechSynthesis.cancel();
            var u = new SpeechSynthesisUtterance(text);
            u.lang = 'ar-EG';
            var voices = window.speechSynthesis.getVoices() || [];
            for (var i = 0; i < voices.length; i++) {
                if (/^ar/i.test(voices[i].lang)) { u.voice = voices[i]; break; }
            }
            window.speechSynthesis.speak(u);
            return true;
        } catch (e) { return false; }
    }

    var listening = false;
    el.mic.addEventListener('click', function () {
        var Ctor = speechCtor();
        if (!Ctor) {
            note('المتصفح ده مش بيدعم البحث بالصوت جوه الصفحة. استخدم ميك الكيبورد اللي تحت خانة البحث.');
            return;
        }
        if (listening) return;
        var rec;
        try { rec = new Ctor(); } catch (e) { note('مش قادر أشغل الميك في المتصفح ده. استخدم ميك الكيبورد.'); return; }
        rec.lang = 'ar-EG';
        rec.interimResults = false;
        rec.maxAlternatives = 3;
        rec.continuous = false;
        listening = true;
        el.mic.classList.add('listening');
        el.miclabel.textContent = 'بسمعك… اتكلم';
        note('بسمعك… قول رقم اللوحة أو اسم السواق.');
        rec.onresult = function (event) {
            var text = '';
            try { text = event.results[0][0].transcript || ''; } catch (e) { text = ''; }
            if (!text) { note('مسمعتش حاجة. جرّب تاني أو اكتب الاسم.'); return; }
            note('');
            query = fixDigits(text.trim());
            el.q.value = query;
            renderCars();
            if (sayOn && shown.length) speak(speechText(shown[0]));
        };
        rec.onerror = function (event) {
            var code = event && event.error;
            if (code === 'not-allowed' || code === 'service-not-allowed') note('المتصفح رفض الميك. افتح الصفحة في كروم واسمح بالميكروفون، أو استخدم ميك الكيبورد.');
            else if (code === 'no-speech') note('مسمعتش صوت. جرّب تاني.');
            else if (code === 'audio-capture') note('مفيش ميك متاح للمتصفح.');
            else if (code === 'network') note('البحث بالصوت محتاج إنترنت. جرّب تاني.');
            else note('البحث بالصوت مش شغال دلوقتي. استخدم ميك الكيبورد.');
        };
        rec.onend = function () {
            listening = false;
            el.mic.classList.remove('listening');
            el.miclabel.textContent = 'دوّر بالصوت';
        };
        try { rec.start(); } catch (e) {
            listening = false;
            el.mic.classList.remove('listening');
            el.miclabel.textContent = 'دوّر بالصوت';
            note('الميك مش فتح. استخدم ميك الكيبورد.');
        }
    });

    el.say.addEventListener('click', function () {
        if (!shown.length) { note('اكتب أو قول اسم عربية الأول.'); return; }
        if (!speak(speechText(shown[0]))) note('القراءة بالصوت مش مدعومة في المتصفح ده.');
        else note('');
    });

    el.q.addEventListener('input', function () {
        var fixed = fixDigits(el.q.value);
        if (fixed !== el.q.value) el.q.value = fixed;
        query = fixed;
        renderCars();
    });

    function renderAll() {
        renderClosing();
        renderFacts();
        renderFilters();
        renderCars();
        renderLicences();
        renderTrailers();
        renderOil();
    }
    renderAll();
    if (window.FleetGate && FleetGate.reload) {
        setInterval(function () {
            FleetGate.reload(function (F) {
                if (!F || !F.cars) return;
                D = F; cars = F.cars || []; trailers = F.trailers || [];
                renderAll();
            });
        }, 3 * 60 * 1000);
    }
})();

;(function(){var b=document.getElementById('boot');if(b&&b.parentNode)b.parentNode.removeChild(b);})();

;(function () {
    /* Every run of digits (plates, codes, dates, times, counts) gets its own left-to-right isolate,
       so Arabic text around it can never reorder the digits. */
    var busy = false;
    var re = /[0-9]+(?:[\/:.\u2011-][0-9]+)*/g;
    function isolate(root) {
        if (busy || !root) return;
        busy = true;
        try {
            var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
            var nodes = [], n;
            while ((n = w.nextNode())) {
                var p = n.parentNode;
                if (!p || /^(BDI|SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(p.nodeName)) continue;
                if (p.getAttribute && p.getAttribute('data-iso')) continue;
                re.lastIndex = 0;
                if (re.test(n.nodeValue)) nodes.push(n);
            }
            nodes.forEach(function (t) {
                var txt = t.nodeValue, frag = document.createDocumentFragment(), last = 0, m;
                re.lastIndex = 0;
                while ((m = re.exec(txt))) {
                    if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
                    var b = document.createElement('bdi');
                    b.setAttribute('dir', 'ltr');
                    b.style.unicodeBidi = 'isolate';
                    b.textContent = m[0];
                    frag.appendChild(b);
                    last = m.index + m[0].length;
                }
                if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
                t.parentNode.replaceChild(frag, t);
            });
        } finally { busy = false; }
    }
    var q = document.getElementById('q');
    if (q) q.setAttribute('placeholder', 'مثال: \u2066' + '6613' + '\u2069 أو كرم');
    var timer = null;
    var root = document.querySelector('main') || document.body;
    new MutationObserver(function () {
        if (busy) return;
        clearTimeout(timer);
        timer = setTimeout(function () { isolate(root); }, 0);
    }).observe(root, { childList: true, subtree: true, characterData: true });
    isolate(root);
})();
