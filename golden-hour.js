/* golden-hour.js — ثيم «الساعة الذهبية» الحي: ألوان صفحة الحجز تتبع موقع الشمس الفعلي في البحرين.
   يُفعَّل من main.html ← الإعدادات ← «🇧🇭 الهوية البحرينية» (siteTheme.bh.live / bh.badge عبر theme.js).
   الاستعمال: <script src="golden-hour.js" data-gh="live"></script> بعد theme.js في <head> (index.html).
              بدون data-gh = حساب فقط بلا تطبيق ألوان (main.html يستعمله لعرض أوقات اليوم).
   المعاينة: index.html?gh=night|bluem|goldm|day|golde|bluee|17:40|demo — أو من الـconsole:
             GoldenHour.preview('golde') · GoldenHour.preview('17:40') · GoldenHour.demo(24) · GoldenHour.preview(null) · GoldenHour.info()
   اختيار الزائر (حي/فاتح/داكن) في localStorage['ss_pub_theme']. حدث document 'goldenhour' عند كل تحديث (detail: phase, sun, dark). */
(function(){
  'use strict';
  var LAT = 26.07, LNG = 50.55, TZ = 3;          // البحرين: UTC+3 بلا توقيت صيفي
  var MKEY = 'ss_pub_theme', BKEY = 'gh-badge-x';
  var script = document.currentScript, LIVE = !!(script && script.getAttribute('data-gh') === 'live');
  var de = document.documentElement;

  // ── موقع الشمس (خوارزمية SunCalc مكتوبة هنا، بلا مكتبة ولا API) ──
  var PI = Math.PI, rad = PI / 180, sin = Math.sin, cos = Math.cos, asin = Math.asin, atan = Math.atan2, acos = Math.acos;
  var dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, J0 = .0009, E = rad * 23.4397;
  var toDays = function(ms){ return ms / dayMs - .5 + J1970 - J2000; };
  var fromJ = function(j){ return (j + .5 - J1970) * dayMs; };
  var meanAnom = function(d){ return rad * (357.5291 + .98560028 * d); };
  var eclLng = function(M){ return M + rad * (1.9148 * sin(M) + .02 * sin(2 * M) + .0003 * sin(3 * M)) + rad * 102.9372 + PI; };
  var decl = function(L){ return asin(sin(E) * sin(L)); };
  var ra = function(L){ return atan(sin(L) * cos(E), cos(L)); };
  var lw = rad * -LNG, phi = rad * LAT;
  function sun(ms){
    var d = toDays(ms), L = eclLng(meanAnom(d)), dc = decl(L), H = rad * (280.16 + 360.9856235 * d) - lw - ra(L);
    var alt = asin(sin(phi) * sin(dc) + cos(phi) * cos(dc) * cos(H)), az = atan(sin(H), cos(H) * sin(phi) - Math.tan(dc) * cos(phi));
    return {altitude: alt / rad, azimuth: (az / rad + 180 + 360) % 360};   // الاتجاه: 0 = شمال، 90 = شرق، 180 = جنوب، 270 = غرب
  }
  // أوقات اليوم البحريني الذي يقع فيه ms
  function times(ms){
    var noon = Math.floor((ms + TZ * 36e5) / dayMs) * dayMs + (12 - TZ) * 36e5;   // ظهر البحرين لذلك اليوم
    var d = toDays(noon), n = Math.round(d - J0 - lw / (2 * PI)), ds = J0 + lw / (2 * PI) + n;
    var M = meanAnom(ds), L = eclLng(M), dc = decl(L), Jn = J2000 + ds + .0053 * sin(M) - .0069 * sin(2 * L);
    var at = function(h){
      var w = acos((sin(h * rad) - sin(phi) * sin(dc)) / (cos(phi) * cos(dc)));
      var Js = J2000 + J0 + (w + lw) / (2 * PI) + n + .0053 * sin(M) - .0069 * sin(2 * L);
      return [fromJ(Jn - (Js - Jn)), fromJ(Js)];
    };
    var r = at(-.833), b = at(-6), nb = at(-12), g = at(6);
    return {nauticalDawn: nb[0], dawn: b[0], sunrise: r[0], goldenEnd: g[0], noon: fromJ(Jn),
            golden: g[1], sunset: r[1], dusk: b[1], nauticalDusk: nb[1]};
  }

  // ── الألوان ──
  function rgb(h){ var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function hex(a){ return '#' + a.map(function(x){ x = Math.max(0, Math.min(255, Math.round(x))); return (x < 16 ? '0' : '') + x.toString(16); }).join(''); }
  function lerp(a, b, t){ var A = rgb(a), B = rgb(b); return hex(A.map(function(x, i){ return x + (B[i] - x) * t; })); }
  function mix(c, w, t){ return lerp(c, w === 'w' ? '#ffffff' : w === 'b' ? '#000000' : w, t); }
  function lum(c){ return rgb(c).map(function(x){ x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); })
    .reduce(function(s, x, i){ return s + x * [.2126, .7152, .0722][i]; }, 0); }
  function contrast(a, b){ var x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
  // يحرّك اللون نحو الأسود أو الأبيض (أيهما أنسب) حتى يحقق التباين المطلوب مع كل الخلفيات
  function fix(c, bgs, min){
    var worst = function(x){ return Math.min.apply(null, bgs.map(function(b){ return contrast(x, b); })); };
    if(worst(c) >= min) return c;
    var to = worst('#000000') >= worst('#ffffff') ? 'b' : 'w';
    for(var t = .05; t <= 1.001; t += .05){ var x = mix(c, to, t); if(worst(x) >= min) return x; }
    return to === 'b' ? '#000000' : '#ffffff';
  }

  // لوحات المراحل الست: الخلفية، البطاقة، النص، الثانوي، الأزرار، التمييز، لون السماء (--sky-tint)
  var K = ['bg', 'card', 'text', 'muted', 'btn', 'accent', 'sky'];
  var PAL = {
    night: ['#1b1917', '#25221f', '#eee6da', '#ab9f91', '#9a8662', '#c9a86a', '#2b2733'],
    bluem: ['#233044', '#2c3a50', '#e7eef7', '#a9b7c9', '#6f8db0', '#d6b487', '#4f6e9e'],
    goldm: ['#f3e9e1', '#f0e3d9', '#5c4a42', '#7d685d', '#c49a86', '#9a5a48', '#ffd8c4'],
    day:   ['#efebe6', '#ebe6df', '#5a524b', '#7a7067', '#8fa994', '#8a5f56', '#fbf7f1'],
    golde: ['#f1e2cc', '#eedcc2', '#59432e', '#7b6248', '#c79a5b', '#94562a', '#ffc27a'],
    bluee: ['#262741', '#302f4c', '#ece8f6', '#b3aecb', '#7f7cb8', '#e3bd7e', '#6c5aa6'],
    // شفق: لون انتقالي دافئ (بنفسجي-خوخي) بين الفاتح والداكن حتى لا يمر الانتقال بلون رمادي باهت
    twi:   ['#4f3a4f', '#5b445a', '#f6eaf0', '#d6c2cf', '#b9805f', '#f0c28a', '#e0865f']
  };
  var NAMES = {night: 'ليل', bluem: 'ساعة زرقاء صباحية', goldm: 'ساعة ذهبية صباحية', day: 'نهار', golde: 'ساعة ذهبية مسائية', bluee: 'ساعة زرقاء مسائية'};
  var obj = function(a){ var o = {}; K.forEach(function(k, i){ o[k] = a[i]; }); return o; };
  var ease = function(t){ return t * t * (3 - 2 * t); };

  // نقاط الارتكاز خلال اليوم، والانتقال بينها تدريجي حسب الدقيقة
  function anchors(T){
    var h = 36e5;
    var m = T.sunrise - T.dawn, e = T.dusk - T.sunset;   // مدة الساعة الزرقاء صباحًا ومساءً
    return [[T.nauticalDawn, 'night'], [T.dawn, 'bluem'], [T.sunrise - .3 * m, 'twi'], [T.sunrise, 'goldm'], [T.goldenEnd, 'goldm'], [T.goldenEnd + h, 'day'],
            [T.golden - h, 'day'], [T.golden, 'golde'], [T.sunset, 'golde'], [T.sunset + .3 * e, 'twi'], [T.sunset + .75 * e, 'bluee'], [T.nauticalDusk, 'night']];
  }
  function phaseAt(ms, T){
    T = T || times(ms);
    return ms < T.dawn || ms >= T.dusk ? 'night' : ms < T.sunrise ? 'bluem' : ms < T.goldenEnd ? 'goldm' : ms < T.golden ? 'day' : ms < T.sunset ? 'golde' : 'bluee';
  }
  function palette(ms){
    var T = times(ms), A = anchors(T), p;
    if(ms <= A[0][0] || ms >= A[A.length - 1][0]) p = obj(PAL.night);
    else for(var i = 0; i < A.length - 1; i++){
      if(ms >= A[i][0] && ms < A[i + 1][0]){
        var a = PAL[A[i][1]], b = PAL[A[i + 1][1]], t = ease((ms - A[i][0]) / Math.max(1, A[i + 1][0] - A[i][0]));
        p = obj(a.map(function(c, j){ return lerp(c, b[j], t); })); break;
      }
    }
    // WCAG AA: النص والثانوي 4.5 على الخلفية والبطاقات، والتمييز (عناوين وأسعار كبيرة) 3
    p.text = fix(p.text, [p.bg, p.card], 4.5);
    p.muted = fix(p.muted, [p.bg, p.card], 4.5);
    p.accent = fix(p.accent, [p.bg, p.card], 3);
    p.btnDeep = fix(p.btn, ['#ffffff'], 3);          // الأزرار نصها أبيض
    p.accDeep = fix(p.accent, ['#ffffff'], 3);       // الباقة المميزة نصها أبيض
    p.phase = phaseAt(ms, T); p.times = T; p.at = ms;
    return p;
  }

  function css(p){
    var L = lum(p.bg), dk = L < .18, k = Math.max(0, Math.min(1, (L - .1) / .3));   // k: 0 داكن ← 1 فاتح (للظلال بلا قفزات)
    var sd = mix(p.bg, 'b', .35 - .23 * k), sl = mix(p.bg, 'w', .08 + .62 * k), a = function(c, x){ return c + Math.round(x * 255).toString(16).padStart(2, '0'); };
    var v = {
      '--bg': p.bg, '--bg-soft': dk ? mix(p.bg, 'w', .05) : mix(p.bg, 'b', .03), '--card': p.card, '--card-hover': dk ? mix(p.card, 'w', .04) : mix(p.card, 'b', .03),
      '--gold': p.btnDeep, '--gold-light': p.accent, '--gold-dim': lerp(p.accent, p.bg, .6), '--text': p.text, '--text-dim': p.muted,
      '--line': lerp(p.bg, p.text, .13), '--sh-d': sd, '--sh-l': sl, '--rim': 'rgba(255,255,255,' + (.07 + .78 * k).toFixed(2) + ')',
      '--card-g': 'linear-gradient(145deg,' + mix(p.card, 'w', dk ? .04 : .25) + ',' + mix(p.card, 'b', .03) + ')',
      '--lift': '6px 6px 14px ' + sd + ',-6px -6px 14px ' + sl, '--lift-sm': '3px 3px 8px ' + sd + ',-3px -3px 8px ' + sl,
      '--float': '10px 12px 24px ' + sd + ',-8px -8px 18px ' + sl, '--sunk': 'inset 3px 3px 7px ' + sd + ',inset -3px -3px 7px ' + sl,
      '--panel': dk ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.3)', '--bar': a(p.bg, .93), '--pressed': dk ? mix(p.card, 'b', .12) : mix(p.card, 'b', .05),
      '--btn-sage': 'linear-gradient(145deg,' + mix(p.btnDeep, 'w', .12) + ',' + mix(p.btnDeep, 'b', .06) + ')',
      '--rose-g': 'linear-gradient(145deg,' + mix(p.accDeep, 'w', .14) + ',' + p.accDeep + ')', '--sky-tint': p.sky
    };
    var S = 'html.gh-live:root body#nt';   // تخصيص (1,2,2) أعلى من #nt.light-mode ومن ألوان theme.js المخصّصة (html body#nt.light-mode = 1,1,2)
    return S + '{' + Object.keys(v).map(function(x){ return x + ':' + v[x] + ' !important'; }).join(';') +
      ';background:radial-gradient(ellipse at 50% 0%,' + lerp(p.sky, p.bg, .35) + ' 0%,' + p.bg + ' 58%,' + mix(p.bg, 'b', .05) + ' 100%) fixed !important}\n' +
      S + ' ::selection{background:' + lerp(p.sky, p.bg, .3) + ';color:' + p.text + '}\n';
  }

  // ── الحالة ──
  var forced = null, demoT = 0, timer = 0, last = null;
  function cfg(){ var t = window.SiteTheme && SiteTheme.current && SiteTheme.current(); return (t && t.bh) || {}; }
  function allowed(){ return forced != null || !!cfg().live; }
  function stored(){ try{ return localStorage.getItem(MKEY) || ''; }catch(e){ return ''; } }
  function mode(){ if(forced != null) return 'live'; var s = stored(); if(s === 'light' || s === 'dark') return s; return cfg().live ? 'live' : 'light'; }
  function nowMs(){ return forced != null ? forced : Date.now(); }
  function styleEl(){ var s = document.getElementById('gh-css'); if(!s){ s = document.createElement('style'); s.id = 'gh-css'; (document.head || de).appendChild(s); } return s; }

  function apply(){
    if(!LIVE) return;
    var m = mode(), b = document.body, p = null;
    if(m === 'live'){
      p = palette(nowMs()); styleEl().textContent = css(p); de.classList.add('gh-live');
      if(b) b.classList.toggle('light-mode', lum(p.bg) >= .18);
    } else {
      de.classList.remove('gh-live'); var s = document.getElementById('gh-css'); if(s) s.textContent = '';
      if(b) b.classList.toggle('light-mode', m !== 'dark');
    }
    last = p;
    ui(m, p);
    try{ document.dispatchEvent(new CustomEvent('goldenhour', {detail: {mode: m, phase: p && p.phase, sun: sun(nowMs()), dark: b ? !b.classList.contains('light-mode') : m === 'dark'}})); }catch(e){}
  }

  // ── الواجهة: زر «حي» والشارة ──
  function clock(ms){ var d = new Date(ms + TZ * 36e5), h = d.getUTCHours(), m = d.getUTCMinutes();
    return '‎' + (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h >= 12 ? 'PM' : 'AM') + '‎'; }
  function dur(ms){
    var min = Math.max(1, Math.round(ms / 6e4)), h = Math.floor(min / 60), m = min % 60;
    var H = !h ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h <= 10 ? h + ' ساعات' : h + ' ساعة';
    var M = !m ? '' : m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? m + ' دقائق' : m + ' دقيقة';
    return H && M ? H + ' و' + M : H || M;
  }
  function badgeText(ms){
    var T = times(ms), ph = phaseAt(ms, T);
    if(ph === 'golde') return ['🌅', 'الساعة الذهبية الآن', 'الغروب بعد ' + dur(T.sunset - ms)];
    if(ph === 'goldm') return ['🌄', 'الساعة الذهبية الصباحية', 'تنتهي بعد ' + dur(T.goldenEnd - ms)];
    if(ph === 'day')   return ['☀️', 'الساعة الذهبية بعد ' + dur(T.golden - ms), 'تبدأ ' + clock(T.golden)];
    if(ph === 'bluee') return ['🌆', 'الساعة الزرقاء الآن', 'تنتهي بعد ' + dur(T.dusk - ms)];
    if(ph === 'bluem') return ['🌌', 'الساعة الزرقاء', 'الشروق بعد ' + dur(T.sunrise - ms)];
    var sr = ms < T.sunrise ? T.sunrise : times(ms + dayMs).sunrise;
    return ['🌙', 'الشروق بعد ' + dur(sr - ms), 'والساعة الذهبية معه ' + clock(sr)];
  }
  function ui(m, p){
    var b = document.body; if(!b) return;
    var btn = document.getElementById('ghBtn');
    if(btn){ btn.hidden = !allowed(); btn.setAttribute('aria-pressed', String(m === 'live'));
      btn.title = m === 'live' && p ? 'الوضع الحي مفعّل — الآن: ' + NAMES[p.phase] : 'الوضع الحي: ألوان تتبع الشمس في البحرين'; }
    var host = b.querySelector('header'), el = document.getElementById('ghBadge');
    var hidden = false; try{ hidden = !!sessionStorage.getItem(BKEY); }catch(e){}
    var show = host && (forced != null || (cfg().live && cfg().badge !== false && !hidden));
    if(!show){ if(el) el.remove(); return; }
    if(!el){
      el = document.createElement('div'); el.id = 'ghBadge'; el.className = 'gh-badge';
      el.innerHTML = '<span class="gh-ic" aria-hidden="true"></span><span class="gh-tx"><b></b><small></small></span><button type="button" class="gh-x" aria-label="إخفاء">×</button>';
      el.querySelector('.gh-x').onclick = function(){ if(forced != null){ preview(null); return; } try{ sessionStorage.setItem(BKEY, '1'); }catch(e){} el.classList.add('out'); setTimeout(function(){ el.remove(); }, 260); };
      host.appendChild(el);
    }
    var t = badgeText(nowMs()), T = times(nowMs());
    el.querySelector('.gh-ic').textContent = t[0];
    el.querySelector('b').textContent = t[1] + (forced != null ? ' · معاينة ' + clock(forced) : '');
    el.querySelector('small').textContent = t[2];
    el.title = 'أوقات الشمس في البحرين اليوم — الشروق ' + clock(T.sunrise) + ' · الساعة الذهبية ' + clock(T.golden) + ' · الغروب ' + clock(T.sunset);
  }

  // ── المؤقت: كل دقيقة (على رأس الدقيقة)، ويتوقف عند إخفاء التبويب ──
  function schedule(){ clearTimeout(timer); if(document.hidden || demoT) return;
    timer = setTimeout(function(){ apply(); schedule(); }, 60500 - Date.now() % 6e4); }
  document.addEventListener('visibilitychange', function(){ if(!document.hidden && !demoT) apply(); schedule(); });
  document.addEventListener('sitetheme', function(){ apply(); });   // الإعدادات وصلت من السحابة (theme.js)

  // ── المعاينة ──
  function today(hm){ var m = /^(\d{1,2}):(\d{2})$/.exec(hm || ''); if(!m) return null;
    var base = Math.floor((Date.now() + TZ * 36e5) / dayMs) * dayMs; return base + ((+m[1]) * 60 + (+m[2]) - TZ * 60) * 6e4; }
  function phaseMid(name){
    var T = times(Date.now()), r = {night: [T.nauticalDusk + 2 * 36e5, T.nauticalDusk + 2 * 36e5], bluem: [T.dawn, T.sunrise], goldm: [T.sunrise, T.goldenEnd], day: [T.goldenEnd + 36e5, T.golden - 36e5],
      golde: [T.golden, T.sunset], bluee: [T.sunset, T.dusk]}[name];
    return r ? (r[0] + r[1]) / 2 : null;
  }
  var ALIAS = {sunset: 'golde', golden: 'golde', sunrise: 'goldm', dawn: 'bluem', dusk: 'bluee', noon: 'day', midnight: 'night'};
  function preview(x){
    stopDemo();
    if(x == null || x === '' || x === false){ forced = null; apply(); schedule(); return; }
    var ms = x instanceof Date ? +x : typeof x === 'number' ? x : PAL[ALIAS[x] || x] ? phaseMid(ALIAS[x] || x) : today(x);
    if(ms == null || isNaN(ms)){ console.warn('GoldenHour.preview: night|bluem|goldm|day|golde|bluee أو "HH:MM" أو Date'); return; }
    forced = ms; apply();
  }
  function stopDemo(){ if(demoT){ cancelAnimationFrame(demoT); demoT = 0; } }
  // يوم كامل في N ثانية (من منتصف الليل إلى منتصف الليل)، ثم يتوقف على الوقت الحالي
  function demo(sec){
    stopDemo(); sec = sec || 24; var start = today('0:00'), t0 = performance.now(), lastMin = -1;
    var step = function(now){
      var f = (now - t0) / (sec * 1000);
      if(f >= 1){ demoT = 0; forced = null; apply(); schedule(); return; }
      var ms = start + f * dayMs, mm = Math.floor(ms / 6e4);
      if(mm !== lastMin){ lastMin = mm; forced = ms; apply(); }
      demoT = requestAnimationFrame(step);
    };
    demoT = requestAnimationFrame(step);
  }

  window.GoldenHour = {
    times: function(d){ return times(d ? +d : Date.now()); }, sun: function(d){ return sun(d ? +d : nowMs()); },
    phase: function(d){ return phaseAt(d ? +d : nowMs()); }, palette: function(d){ return palette(d ? +d : nowMs()); },
    names: NAMES, clock: clock, dur: dur, mode: mode, allowed: allowed, mid: function(n){ return phaseMid(ALIAS[n] || n); },
    setMode: function(m){ try{ localStorage.setItem(MKEY, m); }catch(e){} if(forced != null && m !== 'live'){ forced = null; stopDemo(); } apply(); },
    preview: preview, demo: demo, stop: function(){ preview(null); },
    info: function(){ var ms = nowMs(), T = times(ms), s = sun(ms), o = {mode: mode(), phase: phaseAt(ms, T) + ' (' + NAMES[phaseAt(ms, T)] + ')',
      altitude: +s.altitude.toFixed(1), azimuth: +s.azimuth.toFixed(1)}; Object.keys(T).forEach(function(k){ o[k] = clock(T[k]); }); return o; },
    body: apply
  };

  if(!LIVE) return;
  try{ var q = new URLSearchParams(location.search).get('gh'); if(q){ if(q === 'demo') document.addEventListener('DOMContentLoaded', function(){ demo(24); }); else preview(q); } }catch(e){}
  apply();   // قبل ظهور <body>: الألوان فورًا بلا وميض (الكلاس light-mode يُضبط عند GoldenHour.body())
  document.addEventListener('DOMContentLoaded', apply);
  schedule();
})();
