/* Passcode gate: the data files in the repo are AES-GCM ciphertext. The page asks for the passcode once,
   remembers it on this phone, decrypts in the browser, then starts the page. */
(function () {
    var KEY = 'fleetpass';
    var me = document.currentScript;
    var MAIN = me.getAttribute('data-main');
    var NEED_HIST = me.getAttribute('data-history') === '1';
    function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
    function dec(blob, pass) {
        var enc = new TextEncoder();
        return crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (km) {
            return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(blob.s), iterations: blob.it, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        }).then(function (key) {
            return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(blob.i) }, key, b64(blob.c));
        }).then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
    }
    function get(url) {
        return fetch(url + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); });
    }
    function load(pass) {
        return get('data/fleet.enc.json').then(function (f) { return dec(f, pass); }).then(function (F) {
            if (!NEED_HIST) return { F: F, H: null };
            return get('data/history.enc.json').then(function (h) { return dec(h, pass); }).catch(function () { return { started: '', cars: {} }; }).then(function (H) { return { F: F, H: H }; });
        });
    }
    function start(r) {
        window.FLEET = r.F; if (r.H) window.HISTORY = r.H;
        var l = document.getElementById('lock'); if (l) l.parentNode.removeChild(l);
        var s = document.createElement('script'); s.src = MAIN; document.body.appendChild(s);
    }
    window.FleetGate = {
        reload: function (cb) {
            var pass = ''; try { pass = localStorage.getItem(KEY) || ''; } catch (e) { }
            if (!pass) return;
            load(pass).then(function (r) { cb(r.F, r.H); }).catch(function () { });
        }
    };
    function showLock(msg) {
        var l = document.getElementById('lock');
        if (!l) {
            l = document.createElement('div'); l.id = 'lock';
            l.style.cssText = 'position:fixed;inset:0;background:#f4f2ee;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;direction:rtl;font-family:-apple-system,"Segoe UI","Noto Naskh Arabic","Noto Sans Arabic",Tahoma,Arial,sans-serif';
            l.innerHTML = '<div style="background:#fff;border-radius:18px;padding:26px 20px;width:100%;max-width:420px;text-align:center;box-shadow:0 2px 14px rgba(0,0,0,.12)">' +
                '<div style="font-size:40px">🔒</div><h1 style="font-size:30px;margin:8px 0 6px">الصفحة مقفولة</h1>' +
                '<p style="font-size:19px;color:#555;margin:0 0 16px">افتح الرابط الكامل اللي اتبعتلك، والصفحة هتفتح لوحدها والتليفون هيفتكرها. لو الرابط مش شغال، اكتب الكود هنا.</p>' +
                '<input id="lockpass" type="text" dir="ltr" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" style="width:100%;font-size:26px;padding:12px;border:2px solid #cfcac0;border-radius:14px;text-align:center;letter-spacing:2px">' +
                '<p id="lockmsg" style="font-size:18px;color:#b3261e;min-height:28px;margin:10px 0"></p>' +
                '<button id="lockgo" type="button" style="width:100%;font-size:22px;padding:13px;border:0;border-radius:14px;background:#0f6b5c;color:#fff">افتح</button></div>';
            document.body.appendChild(l);
            var go = function () {
                var p = (document.getElementById('lockpass').value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                if (!p) return;
                var m = document.getElementById('lockmsg'); m.style.color = '#555'; m.textContent = 'ثانية واحدة…';
                load(p).then(function (r) { try { localStorage.setItem(KEY, p); } catch (e) { } start(r); })
                    .catch(function () { m.style.color = '#b3261e'; m.textContent = 'الكود غلط، جرّب تاني.'; });
            };
            document.getElementById('lockgo').addEventListener('click', go);
            document.getElementById('lockpass').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
            setTimeout(function () { var i = document.getElementById('lockpass'); if (i) i.focus(); }, 50);
        }
        if (msg) document.getElementById('lockmsg').textContent = msg;
    }
    var saved = ''; try { saved = localStorage.getItem(KEY) || ''; } catch (e) { }
    var hashKey = '';
    try { var m = (location.hash || '').match(/[#&]k=([A-Za-z0-9]+)/); if (m) hashKey = m[1].toUpperCase(); } catch (e) { }
    function scrub() { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } }
    if (!window.crypto || !crypto.subtle) { showLock('المتصفح ده مش بيدعم القفل. افتح الرابط في كروم.'); return; }
    if (hashKey) {
        load(hashKey).then(function (r) { try { localStorage.setItem(KEY, hashKey); } catch (e) { } scrub(); start(r); })
            .catch(function () { scrub(); showLock('الرابط غلط. اطلب الرابط الصح من المكتب.'); });
    }
    else if (saved) load(saved).then(start).catch(function () { try { localStorage.removeItem(KEY); } catch (e) { } showLock(''); });
    else showLock('');
    window.addEventListener('hashchange', function () {
        if ((location.hash || '').indexOf('k=') !== -1) location.reload();
    });
})();
