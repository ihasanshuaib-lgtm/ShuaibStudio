/* auth-timeout.js — الخروج التلقائي (لوحة التحكم main.html، التطوير develop.html، التعليم learn.html للمالك، صفحة الموظفين staff.html)
   ═══ الإعدادات: هذا هو المكان الوحيد لتغيير المدد (والسيرفر يطبّق نفس المدد لحسابات الموظفين — انظر supabase/security.sql) ═══ */
window.AUTH_TIMEOUT = Object.assign({
  idleMin: 30,      // دقائق بلا أي نشاط ← تسجيل خروج
  warnSec: 60,      // نافذة التحذير قبل الخروج (ثوانٍ)
  absHours: 8,      // أقصى مدة للجلسة حتى مع النشاط ← دخول جديد إجباري
  throttleSec: 30   // يُسجَّل النشاط مرة كل 30 ثانية بالأكثر (حتى لا يثقل الصفحة)
}, window.AUTH_TIMEOUT || {});

/* الاستعمال:
   AuthTimeout.start('owner', {active:()=>bool, onLogout:async(reason, remote)=>{}, onStay:async()=>{}, onActivity:()=>{}})
   AuthTimeout.signedIn('owner')         ← بعد تسجيل الدخول الناجح (يبدأ عدّاد الـ8 ساعات)
   AuthTimeout.signOut('owner','manual') ← زر «خروج» (يُخرج كل التبويبات)
   AuthTimeout.outMsg('owner')           ← رسالة شاشة الدخول بعد خروج تلقائي
   الحالة المشتركة بين التبويبات: localStorage ss_at_<key> = {s: بداية الجلسة, a: آخر نشاط}، والرسائل عبر BroadcastChannel('ss-auth') مع بديل storage. */
(function(){
  'use strict';
  var C = window.AUTH_TIMEOUT, inst = {}, bc = null;
  var EN = function(){ return (document.documentElement.lang || '').slice(0,2) === 'en'; };
  var T = function(ar, en){ return EN() ? en : ar; };
  var now = function(){ return Date.now(); };
  function rd(k){ try{ return JSON.parse(localStorage.getItem('ss_at_' + k) || 'null'); }catch(e){ return null; } }
  function wr(k, v){ try{ if(v) localStorage.setItem('ss_at_' + k, JSON.stringify(v)); else localStorage.removeItem('ss_at_' + k); }catch(e){} }
  function outMark(k, r){ try{ if(r) localStorage.setItem('ss_at_out_' + k, JSON.stringify({r: r, t: now()})); else localStorage.removeItem('ss_at_out_' + k); }catch(e){} }
  try{ bc = new BroadcastChannel('ss-auth'); }catch(e){}
  function send(m){ try{ if(bc) bc.postMessage(m); }catch(e){} }

  // ── نافذة التحذير ──
  var cssDone = false;
  function css(){
    if(cssDone) return; cssDone = true;
    var s = document.createElement('style'); s.id = 'at-css';
    s.textContent =
      '.at-ov{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(50,40,32,.45);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}' +
      '.at-box{width:100%;max-width:400px;border-radius:22px;padding:22px 20px 18px;text-align:center;background:var(--card-g,linear-gradient(145deg,#f4f0eb,#e7e1d9));color:var(--text,#5a524b);border:1px solid rgba(255,255,255,.85);box-shadow:0 20px 50px rgba(0,0,0,.25);font-family:inherit}' +
      'html[data-theme="dark"] .at-box{background:linear-gradient(145deg,#24201c,#1b1815);color:#e9e0d3;border-color:#2f2924}' +
      '.at-ic{font-size:2.2rem;line-height:1}.at-box h2{margin:.4rem 0 .3rem;font-size:1.15rem;color:var(--white,#4a423b)}html[data-theme="dark"] .at-box h2{color:#f6efe4}' +
      '.at-box p{margin:0 0 12px;font-size:.92rem;line-height:1.7}.at-n{font-size:1.15rem;font-variant-numeric:tabular-nums}' +
      '.at-bar{height:8px;border-radius:99px;background:rgba(0,0,0,.08);overflow:hidden;margin:0 0 16px}.at-bar i{display:block;height:100%;background:#b86a63;border-radius:inherit;transition:width .9s linear}' +
      '.at-btns{display:flex;gap:8px;flex-wrap:wrap}.at-btns button{flex:1 1 140px;font:inherit;font-weight:700;font-size:.92rem;padding:.7rem 1rem;border-radius:12px;cursor:pointer;border:1px solid rgba(255,255,255,.4)}' +
      '.at-stay{background:var(--btn-sage,linear-gradient(145deg,#9fb8a4,#86a08b));color:#fff}.at-out{background:transparent;color:inherit;border-color:rgba(0,0,0,.15)!important}' +
      '.at-btns button:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(90,167,232,.55)}' +
      '@media(max-width:560px){.at-ov{align-items:flex-end;padding:0}.at-box{max-width:none;border-radius:22px 22px 0 0;padding-bottom:max(18px,env(safe-area-inset-bottom))}}';
    (document.head || document.documentElement).appendChild(s);
  }
  function show(I, sec){
    if(!document.body) return;
    if(!I.modal){
      css();
      var d = document.createElement('div'); d.className = 'at-ov';
      d.innerHTML = '<div class="at-box" role="alertdialog" aria-modal="true" aria-labelledby="at-t" aria-describedby="at-d">' +
        '<div class="at-ic" aria-hidden="true">⏳</div><h2 id="at-t">' + T('هل ما زلت هنا؟', 'Are you still there?') + '</h2>' +
        '<p id="at-d">' + T('سيتم تسجيل خروجك خلال ', 'You’ll be signed out in ') + '<b class="at-n"></b>' + T(' ثانية بسبب عدم النشاط.', ' seconds due to inactivity.') + '</p>' +
        '<div class="at-bar" aria-hidden="true"><i></i></div>' +
        '<div class="at-btns"><button type="button" class="at-stay">' + T('ابقَ مسجّلًا', 'Stay signed in') + '</button><button type="button" class="at-out">' + T('تسجيل الخروج الآن', 'Sign out now') + '</button></div></div>';
      d.querySelector('.at-stay').onclick = function(){ stay(I); };
      d.querySelector('.at-out').onclick = function(){ out(I, 'manual'); };
      d.addEventListener('keydown', function(e){
        if(e.key === 'Escape'){ e.preventDefault(); stay(I); }
        else if(e.key === 'Tab'){ var b = d.querySelectorAll('button'), f = b[0], l = b[b.length - 1];
          if(e.shiftKey && document.activeElement === f){ e.preventDefault(); l.focus(); } else if(!e.shiftKey && document.activeElement === l){ e.preventDefault(); f.focus(); } }
      });
      I.prevFocus = document.activeElement;
      document.body.appendChild(d); I.modal = d;
      setTimeout(function(){ var b = d.querySelector('.at-stay'); if(b) b.focus(); }, 30);
    }
    I.modal.querySelector('.at-n').textContent = sec;
    I.modal.querySelector('.at-bar i').style.width = Math.max(0, Math.min(100, 100 * sec / C.warnSec)) + '%';
  }
  function hide(I){
    if(!I.modal) return; I.modal.remove(); I.modal = null;
    try{ if(I.prevFocus && I.prevFocus.focus) I.prevFocus.focus({preventScroll: true}); }catch(e){}
  }

  // ── المنطق ──
  function check(I){
    if(I.busy) return;
    if(!I.o.active()){
      hide(I);
      // الجلسة اختفت من تبويب آخر (بدون رسالة) ← نُخرج هذا التبويب أيضًا
      if(I.was){ I.was = false; var m = null; try{ m = JSON.parse(localStorage.getItem('ss_at_out_' + I.key) || 'null'); }catch(e){} out(I, (m && m.r) || 'manual', true); }
      return;
    }
    I.was = true;
    var t = now(), s = rd(I.key);
    if(!s || !s.s){ s = {s: t, a: t}; wr(I.key, s); }          // جلسة قائمة قبل تفعيل الميزة ← نبدأ العدّ من الآن
    if(t - s.s >= C.absHours * 36e5) return out(I, 'absolute');
    var lim = C.idleMin * 6e4, idle = t - (s.a || s.s);
    if(idle >= lim) return out(I, 'idle');
    if(idle >= lim - C.warnSec * 1000) show(I, Math.ceil((lim - idle) / 1000)); else hide(I);
  }
  function touch(I, force){
    var t = now(); if(!force && t - I.lastW < C.throttleSec * 1000) return;
    I.lastW = t; var s = rd(I.key) || {s: t}; s.a = t; wr(I.key, s);
    send({k: I.key, t: 'act'});
    try{ if(I.o.onActivity) I.o.onActivity(); }catch(e){}
  }
  async function stay(I){
    touch(I, true); hide(I);
    try{ if(I.o.onStay) await I.o.onStay(); }catch(e){}
  }
  async function out(I, reason, remote){
    if(I.busy || (remote && I.doneAt && now() - I.doneAt < 5000)) return;   // نفس الخروج قد يصل بالرسالة وبـstorage معًا
    I.busy = true; I.was = false; hide(I);
    if(!remote){ wr(I.key, null); outMark(I.key, reason); send({k: I.key, t: 'out', r: reason}); }
    try{ await I.o.onLogout(reason, !!remote); }catch(e){}
    I.doneAt = now(); I.busy = false;
  }

  function start(key, o){
    if(inst[key]) return inst[key];
    var I = inst[key] = {key: key, o: o, lastW: 0, modal: null, busy: false};
    var onAct = function(){ if(!I.o.active() || I.modal || I.busy) return; touch(I); };
    ['mousemove','mousedown','pointerdown','keydown','scroll','wheel','touchstart'].forEach(function(e){ addEventListener(e, onAct, {passive: true, capture: true}); });
    setInterval(function(){ check(I); }, 1000);
    document.addEventListener('visibilitychange', function(){ if(!document.hidden) check(I); });
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ check(I); }); else check(I);
    return I;
  }
  function onMsg(m){
    if(!m || !inst[m.k]) return; var I = inst[m.k];
    if(m.t === 'out') out(I, m.r, true);
    else if(m.t === 'act') check(I);
  }
  if(bc) bc.onmessage = function(e){ onMsg(e.data); };
  // بديل للمتصفحات بلا BroadcastChannel: علامة الخروج في localStorage
  addEventListener('storage', function(e){
    if(!e.key || e.key.indexOf('ss_at_out_') !== 0 || !e.newValue) return;
    try{ var v = JSON.parse(e.newValue); onMsg({k: e.key.slice(10), t: 'out', r: v.r}); }catch(x){}
  });

  window.AuthTimeout = {
    config: C, start: start,
    signedIn: function(key){ var t = now(); wr(key, {s: t, a: t}); outMark(key, null); if(inst[key]) inst[key].lastW = t; },
    signOut: function(key, reason){ var I = inst[key]; if(I) return out(I, reason || 'manual'); },
    outMsg: function(key){
      var v = null; try{ v = JSON.parse(localStorage.getItem('ss_at_out_' + key) || 'null'); }catch(e){}
      if(!v || !v.r || v.r === 'manual' || now() - v.t > 864e5) return '';
      return v.r === 'absolute'
        ? T('تم تسجيل خروجك لحمايتك: انتهت المدة القصوى للجلسة (' + C.absHours + ' ساعات). سجّل الدخول من جديد.', 'You were signed out for your security: the maximum session length (' + C.absHours + ' hours) was reached.')
        : T('تم تسجيل خروجك لحمايتك بعد ' + C.idleMin + ' دقيقة بدون نشاط. سجّل الدخول من جديد.', 'You were signed out for your security after ' + C.idleMin + ' minutes of inactivity.');
    },
    // ملاحظة: المدد للاختبار فقط ← window.AUTH_TIMEOUT = {idleMin: 1, warnSec: 20} قبل تحميل هذا الملف
  };
})();
