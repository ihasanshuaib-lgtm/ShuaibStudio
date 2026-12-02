/* assistant.js — «مساعد الاستوديو» ✨ في لوحة التحكم (main.html فقط)
   • الواجهة: زر عائم ✨ + Ctrl/⌘+J، لوحة جانبية (ملء الشاشة على الجوال)، ردود تُبث كلمة بكلمة، Markdown وجداول وروابط للسجلات.
   • الحلقة: المتصفح يرسل المحادثة إلى Supabase Edge Function «assistant» (supabase/functions/assistant) ← Claude يطلب أداة
     ← تُنفَّذ هنا على بيانات المتصفح ← النتيجة فقط ترجع لـClaude ← حتى 8 جولات ثم إجابة نهائية.
   • الخصوصية: لا تُرسل قاعدة البيانات؛ فقط نتائج الأدوات، والهاتف و IBAN مخفيان (آخر 4 أرقام)، ولا توكنات أو كلمات سر.
   • يعتمد على متغيرات main.html العامة: invoices, clients, staffList, PR, BZ, TK, sbAuth, sbSave, sbToken, A_, lang, todayISO, invPaid, invRem, invOverdue, sessClient.
   • المرحلة 1: أدوات القراءة فقط. */
(function(){
'use strict';
if(window.AI) return;
const MAX_ROUNDS = 8, WORK = ['09:00', '23:00'], DEF_HOURS = 3, CUR_KEY = 'ss_ai_cur';

// ═════════════ أدوات مساعدة ═════════════
const r3 = x => Math.round((+x || 0) * 1000) / 1000;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const N = s => String(s == null ? '' : s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim();
const digits = s => N(s).replace(/\D/g, '');
const maskPhone = p => { const d = digits(p); return d.length >= 4 ? '••••' + d.slice(-4) : ''; };
const isD = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const isT = t => /^\d{1,2}:\d{2}$/.test(t || '');
const today = () => todayISO();
const addD = (d, n) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + n); return todayISO(x); };
const dDiff = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);   // b − a بالأيام
const inR = (d, f, t) => !!d && (!f || d >= f) && (!t || d <= t);
const min = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const sum = (a, f) => a.reduce((q, x) => q + (+f(x) || 0), 0);
const AR_DAYS = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const wday = d => AR_DAYS[new Date(d + 'T00:00').getDay()];
const monthOf = d => { const x = new Date(d + 'T00:00'); return {from: todayISO(new Date(x.getFullYear(), x.getMonth(), 1)), to: todayISO(new Date(x.getFullYear(), x.getMonth() + 1, 0))}; };
function range(a, defMonth){
  let f = isD(a.from) ? a.from : '', t = isD(a.to) ? a.to : '';
  if(!f && !t && defMonth){ const m = monthOf(today()); f = m.from; t = m.to; }
  if(f && t && f > t){ const x = f; f = t; t = x; }
  return {from: f, to: t};
}
function cut(list, limit, def){ const n = Math.min(Math.max(1, +limit || def), 100); return {items: list.slice(0, n), truncated: list.length > n, total_matches: list.length}; }
// مطابقة الاسم: كل كلمات البحث موجودة (بعد التطبيع العربي)
const nameHit = (q, ...vals) => { const w = N(q).split(' ').filter(Boolean), h = N(vals.join(' ')); return w.length && w.every(x => h.includes(x)); };
// أنواع التصوير ومرادفاتها (أعراس = عرس = زواج = زفاف = wedding …)
const TYPE_SYN = [['عرس','اعراس','زواج','زفاف','ملكه','wedding'],['منتج','منتجات','اطعمه','طعام','product','food'],['ايفنت','فعاليه','حفله','event'],['تخرج','graduation'],['مونتاج','تعديل','montage','edit'],['مخصص','custom'],['عائلي','عائليه','عائله','family']];
function typeHit(q, label){
  const n = N(q), h = N(label); if(!n) return true; if(h.includes(n)) return true;
  const g = TYPE_SYN.find(G => G.some(w => n.includes(w))); return !!g && g.some(w => h.includes(w));
}
const S_ = () => PR.data(), B_ = () => BZ.bdata(), T_ = () => (TK.data().tasks || []);
const staffName = id => (staffList.find(x => String(x.id) === String(id)) || {}).name || '';
const clientOf = inv => inv._clientId != null ? clients.find(c => String(c.id) === String(inv._clientId)) : clients.find(c => N(c.name) === N(inv.client));
function sessType(s){
  const pk = PR.pkgName(s); if(pk) return pk;
  const parts = String(s.n || '').split(' — '); return parts.length > 1 ? parts[1].trim() : '';
}
const sessOfInv = inv => S_().sessions.find(s => (inv.sessId && s.id === inv.sessId) || (s.inv != null && String(s.inv) === String(inv.id)));
function invType(inv){ const s = sessOfInv(inv); const t = s && sessType(s); if(t) return t; const it = (inv.items || [])[0]; return it ? String(it.desc || '').split(' — ')[0].slice(0, 40) : ''; }
const invNet = i => (i.grand || 0) - (+i.vat || 0);
const lateInfo = s => { const st = BZ.dvStage(s), late = !!(s.dvd && s.dvd < today() && !['ready','delivered'].includes(st)); return {stage: st, due: s.dvd || null, late, days_late: late ? dDiff(s.dvd, today()) : 0}; };
const clientInvs = c => invoices.filter(i => (i._clientId != null && String(i._clientId) === String(c.id)) || (i._clientId == null && N(i.client) === N(c.name)));

// ═════════════ أدوات القراءة ═════════════
const TOOLS = {
  search_clients(a){
    const q = String(a.query || '').trim(); if(!q) return {error: 'query is required'};
    const qd = digits(q), byPhone = qd.length >= 3 && qd.length === N(q).replace(/[\s+\-()]/g, '').length;
    const hits = clients.filter(c => byPhone ? digits(c.phone).includes(qd) : nameHit(q, c.name, c.company));
    const td = today();
    const rows = hits.map(c => {
      const inv = clientInvs(c).filter(i => i.status !== 'draft'), ses = S_().sessions.filter(s => { const x = sessClient(s); return x && String(x.id) === String(c.id); });
      const past = ses.filter(s => s.d && s.d <= td).map(s => s.d).sort(), next = ses.filter(s => s.d && s.d > td).map(s => s.d).sort();
      const quotes = (B_().quotes || []).filter(x => (x.clientId != null && String(x.clientId) === String(c.id)) || (x.clientId == null && N(x.client) === N(c.name)));
      return {id: c.id, name: c.name, company: c.company || undefined, phone: maskPhone(c.phone) || undefined, iban_last4: c.iban ? digits(c.iban).slice(-4) || undefined : undefined,
        archived: c.archived ? true : undefined,
        invoices: {count: inv.length, total: r3(sum(inv, i => i.grand)), paid: r3(sum(inv, invPaid)), remaining: r3(sum(inv, invRem)), overdue: inv.filter(invOverdue).length},
        sessions: {count: ses.length, last: past.pop() || null, next: next[0] || null},
        open_quotes: quotes.filter(x => x.status === 'draft' || x.status === 'sent').length};
    }).sort((x, y) => (y.sessions.count + y.invoices.count) - (x.sessions.count + x.invoices.count));
    const c = cut(rows, a.limit, 8);
    return {query: q, matches: c.total_matches, truncated: c.truncated || undefined, clients: c.items};
  },

  get_invoices(a){
    const P = range(a, false), st = a.status || 'all', td = today();
    let list = invoices.filter(i => inR(i.date, P.from, P.to));
    if(a.client){ const c = clients.find(x => String(x.id) === String(a.client)); list = list.filter(i => c ? clientInvs(c).includes(i) : nameHit(a.client, i.client, i.company)); }
    list = list.filter(i => st === 'all' ? true : st === 'draft' ? i.status === 'draft' : st === 'paid' ? i.status !== 'draft' && invRem(i) <= .0005
      : st === 'unpaid' ? i.status !== 'draft' && invRem(i) > .0005 : st === 'partial' ? i.status !== 'draft' && invPaid(i) > 0 && invRem(i) > .0005 : st === 'overdue' ? invOverdue(i) : true);
    list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    const rows = list.map(i => { const due = i.due || BZ.dueFrom(i.date); return {id: i.id, number: i.number, client: i.client, client_id: (clientOf(i) || {}).id, date: i.date, due,
      status: i.status === 'draft' ? 'draft' : invRem(i) <= .0005 ? 'paid' : invPaid(i) > 0 ? 'partial' : 'unpaid', total: r3(i.grand), vat: r3(i.vat), paid: r3(invPaid(i)), remaining: r3(invRem(i)),
      days_overdue: invOverdue(i) ? Math.max(0, dDiff(due, td)) : 0, type: invType(i) || undefined}; });
    const c = cut(rows, a.limit, 40), real = list.filter(i => i.status !== 'draft');
    return {period: P, status: st, totals: {count: list.length, total: r3(sum(real, i => i.grand)), net_excl_vat: r3(sum(real, invNet)), vat: r3(sum(real, i => i.vat)), paid: r3(sum(real, invPaid)), remaining: r3(sum(real, invRem)),
      drafts_excluded_from_totals: list.length - real.length || undefined}, truncated: c.truncated || undefined, invoices: c.items};
  },

  get_unpaid(a){
    const td = today(), minD = Math.max(0, +a.min_days || 0), basis = a.basis === 'issued' ? 'issued' : 'overdue';
    let list = invoices.filter(i => i.status !== 'draft' && invRem(i) > .0005);
    if(a.client) list = list.filter(i => nameHit(a.client, i.client, i.company) || String((clientOf(i) || {}).id) === String(a.client));
    const rows = list.map(i => { const due = i.due || BZ.dueFrom(i.date); return {i, due, over: Math.max(0, dDiff(due, td)), age: Math.max(0, dDiff(i.date, td))}; })
      .filter(x => (basis === 'issued' ? x.age : x.over) >= minD);
    const G = {};
    rows.forEach(x => { const c = clientOf(x.i), k = c ? 'c' + c.id : 'n' + N(x.i.client);
      const g = G[k] || (G[k] = {client: x.i.client, client_id: c ? c.id : undefined, phone: maskPhone((c && c.phone) || x.i.phone) || undefined, remaining: 0, max_days_overdue: 0, invoices: []});
      g.remaining += invRem(x.i); g.max_days_overdue = Math.max(g.max_days_overdue, x.over);
      g.invoices.push({id: x.i.id, number: x.i.number, date: x.i.date, due: x.due, total: r3(x.i.grand), remaining: r3(invRem(x.i)), days_overdue: x.over, days_since_issued: x.age}); });
    const groups = Object.values(G).map(g => ({...g, remaining: r3(g.remaining)})).sort((x, y) => y.remaining - x.remaining);
    return {filter: {min_days: minD, basis}, totals: {clients: groups.length, invoices: rows.length, remaining: r3(sum(rows, x => invRem(x.i)))}, clients: groups};
  },

  get_sessions(a){
    const P = range(a, !a.client && !a.late_delivery_only), td = today();
    let list = S_().sessions.filter(s => inR(s.d, P.from, P.to));
    if(a.photographer) list = list.filter(s => (s.lines || []).some(l => l.p && nameHit(a.photographer, staffName(l.p))));
    if(a.type) list = list.filter(s => typeHit(a.type, sessType(s) + ' ' + s.n));
    if(a.client) list = list.filter(s => { const c = sessClient(s); return nameHit(a.client, c ? c.name : '', s.n); });
    if(a.late_delivery_only) list = list.filter(s => lateInfo(s).late);
    list.sort((x, y) => (x.d + (x.t || '')).localeCompare(y.d + (y.t || '')));
    const rows = list.map(s => { const c = sessClient(s);
      return {id: s.id, date: s.d, weekday: wday(s.d), time: s.t || null, end: s.te || null, name: s.n, client: c ? c.name : undefined, client_id: c ? c.id : undefined,
        type: sessType(s) || undefined, location: s.loc || undefined, price: r3(PR.sessPrice(s)), past: s.d < td || undefined,
        team: (s.lines || []).map(l => ({name: staffName(l.p) || '(unassigned)', role: PR.rName(l.r), amount: r3(l.a)})),
        delivery: lateInfo(s)}; });
    const c = cut(rows, a.limit, 50);
    return {period: P, totals: {count: list.length, revenue: r3(sum(list, PR.sessPrice)), team_cost: r3(sum(list, s => sum(s.lines || [], l => l.a))), late_deliveries: list.filter(s => lateInfo(s).late).length},
      truncated: c.truncated || undefined, sessions: c.items};
  },

  get_calendar_availability(a){
    if(!isD(a.from) || !isD(a.to)) return {error: 'from and to (YYYY-MM-DD) are required'};
    let {from, to} = range(a, false); if(from < today()) from = today();
    if(dDiff(from, to) > 61) to = addD(from, 61);
    const w0 = Math.max(min(WORK[0]), isT(a.after) ? min(a.after) : 0), w1 = Math.min(min(WORK[1]), isT(a.before) ? min(a.before) : 1440);
    const need = Math.round((+a.min_hours || 1) * 60), now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
    const days = [];
    for(let d = from; d <= to; d = addD(d, 1)){
      const ses = S_().sessions.filter(s => s.d === d);
      const busy = ses.map(s => { const t = min(s.t); if(t == null) return [0, 1440]; const e = min(s.te); return [t, e != null && e > t ? e : t + DEF_HOURS * 60]; }).sort((x, y) => x[0] - y[0]);
      let start = w0; if(d === today()) start = Math.max(start, Math.ceil((nowM + 15) / 30) * 30);
      const free = []; let cur = start;
      busy.forEach(([b0, b1]) => { if(b0 > cur) free.push([cur, Math.min(b0, w1)]); cur = Math.max(cur, b1); });
      if(cur < w1) free.push([cur, w1]);
      const slots = free.filter(([x, y]) => y - x >= need).map(([x, y]) => ({from: hm(x), to: hm(y), hours: r3((y - x) / 60)}));
      days.push({date: d, weekday: wday(d), sessions_booked: ses.length, untimed_session: ses.some(s => !s.t) || undefined, free_slots: slots});
    }
    const first = days.find(x => x.free_slots.length);
    return {window: {from: hm(w0), to: hm(w1), working_hours: WORK.join('–'), assumed_session_hours_without_end: DEF_HOURS, min_hours: need / 60},
      first_available: first ? {date: first.date, weekday: first.weekday, slot: first.free_slots[0]} : null, days};
  },

  get_financial_summary(a){
    if(!isD(a.from) || !isD(a.to)) return {error: 'from and to are required'};
    const P = range(a, false), s = BZ.summary(P), src = (B_().cfg || {}).revSrc === 'sessions' ? 'sessions' : 'invoices';
    const byType = {};
    if(src === 'sessions') s.sess.forEach(x => { const k = sessType(x) || 'غير مصنّف'; const g = byType[k] || (byType[k] = {revenue: 0, count: 0}); g.revenue += PR.sessPrice(x); g.count++; });
    else s.inv.forEach(i => { const k = invType(i) || 'غير مصنّف'; const g = byType[k] || (byType[k] = {revenue: 0, count: 0}); g.revenue += invNet(i); g.count++; });
    const EXC = BZ.expCats();
    return {period: P, revenue_basis: src === 'sessions' ? 'session prices' : 'issued invoices excluding VAT and drafts',
      revenue: r3(s.rev), collected_payments: r3(s.collected), invoices_or_sessions_counted: s.count, sessions_in_period: s.sess.length,
      costs: {total: r3(s.c.total), team_pay: r3(s.c.team), equipment_fees: r3(s.c.eqf), subscriptions: r3(s.c.subs), expenses: r3(s.c.exp),
        expenses_by_category: Object.fromEntries(Object.entries(s.c.byCat).map(([k, v]) => [(EXC[k] ? EXC[k][0] : k), r3(v)]))},
      profit: r3(s.profit), margin_pct: Math.round(s.margin * 1000) / 10,
      revenue_by_type: Object.entries(byType).map(([type, g]) => ({type, revenue: r3(g.revenue), count: g.count})).sort((x, y) => y.revenue - x.revenue)};
  },

  get_expenses(a){
    const P = range(a, true), EXC = BZ.expCats();
    let list = (B_().expenses || []).filter(x => inR(x.date, P.from, P.to));
    if(a.category){ const k = Object.keys(EXC).find(k => N(k) === N(a.category) || N(EXC[k][0]) === N(a.category) || N(EXC[k][1]) === N(a.category)); list = list.filter(x => k ? x.cat === k : nameHit(a.category, BZ.catL(x.cat))); }
    if(a.query) list = list.filter(x => nameHit(a.query, x.note, BZ.subL(x.cat, x.sub), x.sub, BZ.catL(x.cat)) || typeHit(a.query, [x.note, x.sub, BZ.subL(x.cat, x.sub)].join(' ')) ||
      (/بنزين|وقود|fuel|petrol/.test(N(a.query)) && x.sub === 'Fuel'));
    list.sort((x, y) => String(y.date).localeCompare(String(x.date)));
    const by = {}; list.forEach(x => { const k = EXC[x.cat] ? EXC[x.cat][0] : x.cat; by[k] = (by[k] || 0) + (+x.amt || 0); });
    const c = cut(list.map(x => ({id: x.id, date: x.date, category: EXC[x.cat] ? EXC[x.cat][0] : x.cat, item: BZ.subL(x.cat, x.sub) || undefined, amount: r3(x.amt), note: x.note ? String(x.note).slice(0, 80) : undefined})), a.limit, 50);
    return {period: P, totals: {count: list.length, amount: r3(sum(list, x => x.amt)), by_category: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, r3(v)]))}, truncated: c.truncated || undefined, expenses: c.items};
  },

  get_tasks(a){
    const st = a.status || 'open', td = today(), nowT = new Date().toTimeString().slice(0, 5);
    const over = t => t.status !== 'done' && t.due && (t.due < td || (t.due === td && t.dueT && t.dueT < nowT));
    let list = T_().filter(t => !t.archived);
    list = list.filter(t => st === 'all' ? true : st === 'done' ? t.status === 'done' : st === 'overdue' ? over(t) : st === 'due_today' ? t.status !== 'done' && t.due === td : t.status !== 'done');
    if(a.who) list = list.filter(t => nameHit(a.who, t.who));
    if(isD(a.from) || isD(a.to)) list = list.filter(t => inR(t.due, a.from, a.to));
    if(a.query) list = list.filter(t => nameHit(a.query, t.title, t.desc, t.type));
    list.sort((x, y) => String(x.due || '9999').localeCompare(String(y.due || '9999')));
    const rows = list.map(t => { const c = t.clientId != null ? clients.find(x => String(x.id) === String(t.clientId)) : null;
      return {id: t.id, title: t.title, status: t.status, priority: t.pr && t.pr !== 'none' ? t.pr : undefined, due: t.due || null, due_time: t.dueT || undefined, who: t.who || undefined,
        type: t.type || undefined, category: t.cat || undefined, client: c ? c.name : undefined, days_overdue: over(t) ? Math.max(0, dDiff(t.due, td)) : undefined, done_at: t.doneAt ? String(t.doneAt).slice(0, 10) : undefined}; });
    const open = T_().filter(t => !t.archived && t.status !== 'done');
    const c = cut(rows, a.limit, 40);
    return {status: st, counts: {open: open.length, overdue: open.filter(over).length, due_today: open.filter(t => t.due === td).length}, matches: list.length, truncated: c.truncated || undefined, tasks: c.items};
  },

  get_staff_summary(a){
    const ym = /^\d{4}-\d{2}$/.test(a.month || '') ? a.month : today().slice(0, 7), g = PR.agg(ym), td = today();
    const P = {from: ym + '-01', to: monthOf(ym + '-01').to}, T = T_().filter(t => !t.archived);
    const mon = S_().sessions.filter(s => inR(s.d, P.from, P.to));
    let rows = staffList.map(m => { const r = g.rows.find(x => String(x.id) === String(m.id)) || {cnt: 0, tot: 0, fee: 0, adv: 0, net: 0};
      const mine = mon.filter(s => (s.lines || []).some(l => String(l.p) === String(m.id)));
      const late = mine.filter(s => lateInfo(s).late), myT = T.filter(t => t.who && nameHit(m.name, t.who) && t.status !== 'done');
      return {id: m.id, name: m.name, role: m.role || undefined, active: m.on !== 0 && m.on !== false, sessions: r.cnt, gross: r3(r.tot), fund_deduction: r3(r.fee), management_deduction: r3(r.adv), net_due: r3(r.net),
        late_deliveries: late.length, late_sessions: late.length ? late.map(s => ({id: s.id, name: s.n, date: s.d, due: s.dvd, days_late: lateInfo(s).days_late})) : undefined,
        open_tasks: myT.length, overdue_tasks: myT.filter(t => t.due && t.due < td).length,
        points_month: (m.points || []).filter(x => String(x.d || '').slice(0, 7) === ym).reduce((q, x) => q + (+x.n || 0), 0) || undefined}; });
    if(a.name) rows = rows.filter(x => nameHit(a.name, x.name));
    else rows = rows.filter(x => x.active || x.sessions);
    return {month: ym, fund_pct: S_().cfg.fee, totals: {sessions: g.L.length, team_gross: r3(g.pay), fund: r3(g.fee), management: r3(g.adv), net: r3(g.net), unassigned_amount: r3(g.un)}, staff: rows};
  },

  get_equipment(a){
    const st = a.status || 'all';
    let list = (B_().equipment || []).filter(x => st === 'all' || x.status === st);
    if(a.query) list = list.filter(x => nameHit(a.query, x.name, x.cat));
    const L = {active: 'نشطة', repair: 'في الصيانة', retired: 'مباعة / خارج الخدمة'};
    return {count: list.length, equipment: list.map(x => { const s = BZ.eqStats(x);
      return {name: x.name, category: x.cat || undefined, status: L[x.status] || x.status, purchase_price: r3(x.price), purchased: x.date || undefined, fee_per_session: r3(s.fee),
        times_used: s.used, used_last_12m: s.u12, fee_income: r3(s.income), last_used: s.last || undefined, remaining_to_payback: r3(s.remain)}; })};
  },

  compare_periods(a){
    for(const k of ['a_from', 'a_to', 'b_from', 'b_to']) if(!isD(a[k])) return {error: k + ' is required (YYYY-MM-DD)'};
    const T = a.service_type;
    const one = (f, t) => { const s = BZ.summary({from: f, to: t}), src = (B_().cfg || {}).revSrc === 'sessions';
      if(!T) return {from: f, to: t, revenue: r3(s.rev), collected: r3(s.collected), costs: r3(s.c.total), profit: r3(s.profit), sessions: s.sess.length, invoices: s.inv.length};
      const ses = s.sess.filter(x => typeHit(T, sessType(x) + ' ' + x.n)), inv = s.inv.filter(i => typeHit(T, invType(i)));
      return {from: f, to: t, service_type: T, revenue: r3(src ? sum(ses, PR.sessPrice) : sum(inv, invNet)), sessions: ses.length, invoices: inv.length,
        collected: r3(sum(inv, invPaid)), session_value: r3(sum(ses, PR.sessPrice))}; };
    const A = one(a.a_from, a.a_to), Bp = one(a.b_from, a.b_to), d = {};
    Object.keys(A).forEach(k => { if(typeof A[k] === 'number' && typeof Bp[k] === 'number') d[k] = {change: r3(A[k] - Bp[k]), pct: Bp[k] ? Math.round((A[k] - Bp[k]) / Math.abs(Bp[k]) * 1000) / 10 : null}; });
    return {revenue_basis: (B_().cfg || {}).revSrc === 'sessions' ? 'session prices' : 'issued invoices excluding VAT', a: A, b: Bp, a_minus_b: d,
      note: T && !A.sessions && !A.invoices && !Bp.sessions && !Bp.invoices ? 'No records matched this service type in either period.' : undefined};
  }
};
// تنفيذ أداة: تحقق بسيط + لا تُرسل أكثر من 60KB
function runTool(name, input){
  const f = TOOLS[name];
  if(!f) return {error: 'Unknown tool: ' + name, is_error: true};
  try{
    const out = JSON.stringify(f(input && typeof input === 'object' ? input : {}));
    return {content: out.length > 60000 ? out.slice(0, 60000) + '…(truncated)' : out, is_error: /^\{"error"/.test(out)};
  }catch(e){ console.error('assistant tool', name, e); return {content: JSON.stringify({error: 'Tool failed: ' + (e && e.message || e)}), is_error: true}; }
}

// ═════════════ الاتصال بالخادم الوسيط ═════════════
const ERR = {
  offline: ['لا يوجد اتصال بالإنترنت. تحقّق من الشبكة ثم أعد المحاولة.', 'You are offline. Check your connection and try again.'],
  network: ['انقطع الاتصال بالخادم أثناء الرد. أعد المحاولة.', 'The connection dropped. Try again.'],
  unreachable: ['تعذّر الوصول إلى المساعد. غالبًا الخادم (Edge Function «assistant») غير منشور في Supabase بعد، أو انقطع الإنترنت.', 'Can’t reach the assistant. Most likely the «assistant» Edge Function isn’t deployed in Supabase yet, or you’re offline.'],
  limit: ['وصلت إلى حد الاستخدام ({n} رسالة في الساعة). جرّب بعد {m} دقيقة.', 'You reached the usage limit ({n} messages an hour). Try again in {m} minutes.'],
  busy: ['خدمة الذكاء الاصطناعي مشغولة الآن. أعد المحاولة بعد لحظات.', 'The AI service is busy right now. Try again in a moment.'],
  overloaded: ['خدمة الذكاء الاصطناعي عليها ضغط كبير الآن. أعد المحاولة بعد دقيقة.', 'The AI service is overloaded. Try again in a minute.'],
  server: ['حدث خطأ في الخادم. أعد المحاولة.', 'Server error. Try again.'],
  config: ['مفتاح Anthropic غير مضبوط في Supabase Secrets (ANTHROPIC_API_KEY).', 'The Anthropic key is not set in Supabase Secrets (ANTHROPIC_API_KEY).'],
  bad_key: ['Anthropic رفضت المفتاح: غير صحيح أو محذوف. أنشئ مفتاحًا جديدًا من console.anthropic.com ثم: supabase secrets set ANTHROPIC_API_KEY=…', 'Anthropic rejected the key (wrong or revoked). Create a new one at console.anthropic.com, then: supabase secrets set ANTHROPIC_API_KEY=…'],
  no_access: ['المفتاح صحيح لكن ما عنده صلاحية على هذا النموذج أو الخاصية. جرّب ASSISTANT_MODEL أو ASSISTANT_FALLBACK=off.', 'The key is valid but lacks access to this model or feature. Try another ASSISTANT_MODEL or ASSISTANT_FALLBACK=off.'],
  credit: ['رصيد حساب Anthropic لا يكفي. أضف رصيدًا من console.anthropic.com ← Billing.', 'Your Anthropic credit balance is too low. Add credit at console.anthropic.com → Billing.'],
  bad_model: ['اسم النموذج في ASSISTANT_MODEL غير موجود.', 'The model in ASSISTANT_MODEL does not exist.'],
  setup: ['الإعداد غير مكتمل: شغّل ملف supabase/assistant.sql في Supabase.', 'Setup incomplete: run supabase/assistant.sql in Supabase.'],
  notdeployed: ['المساعد غير منشور بعد في Supabase (Edge Function «assistant»).', 'The assistant Edge Function is not deployed yet.'],
  auth: ['انتهت جلسة الدخول. سجّل الدخول من جديد.', 'Your session expired. Sign in again.'],
  forbidden: ['هذا الحساب غير مصرّح له باستخدام المساعد.', 'This account is not allowed to use the assistant.'],
  bad_request: ['تعذّر إرسال المحادثة (قد تكون طويلة جدًا). ابدأ محادثة جديدة.', 'The conversation could not be sent (it may be too long). Start a new chat.'],
  too_long: ['المحادثة طويلة جدًا. ابدأ محادثة جديدة.', 'The conversation is too long. Start a new chat.'],
  refusal: ['لم أستطع إكمال هذا الطلب. جرّب صياغة أخرى.', 'I couldn’t complete this request. Try rephrasing it.']
};
const errText = e => { const k = ERR[e.code] ? e.code : 'server'; return A_(ERR[k][0], ERR[k][1]).replace('{n}', e.limit || 60).replace('{m}', e.retry_min || 60) + (e.detail ? ' — ' + A_('رد Anthropic: ', 'Anthropic said: ') + e.detail : ''); };

async function call(messages, round, onEv, signal){
  const c = window.SB || {};
  if(!sbAuth) throw {code: 'auth'};
  if(!navigator.onLine) throw {code: 'offline'};
  const go = () => fetch(c.url + '/functions/v1/assistant', {method: 'POST', signal,
    headers: {apikey: c.key, Authorization: 'Bearer ' + sbAuth.access, 'Content-Type': 'application/json'}, body: JSON.stringify({messages, round})});
  let r;
  try{
    r = await go();
  }catch(e){ if(e && e.name === 'AbortError') throw e; throw {code: navigator.onLine ? 'unreachable' : 'offline'}; }
  if(r.status === 401){   // التوكن انتهى ← تجديده مرة واحدة (نفس طريقة sbReq في main.html)
    if(!sbAuth.refresh) throw {code: 'auth'};
    try{ sbSave(await sbToken({refresh_token: sbAuth.refresh}, 'refresh_token')); }catch(e){ throw {code: 'auth'}; }
    try{ r = await go(); }catch(e){ if(e && e.name === 'AbortError') throw e; throw {code: 'network'}; }
  }
  if(!r.ok){
    let j = {}; try{ j = await r.json(); }catch(e){}
    throw {...j, code: r.status === 404 && !j.error ? 'notdeployed' : (j.error || (r.status >= 500 ? 'server' : 'bad_request')), status: r.status};
  }
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', end = null;
  try{
    for(;;){
      const {done, value} = await rd.read(); if(done) break;
      buf += dec.decode(value, {stream: true});
      let i;
      while((i = buf.indexOf('\n\n')) >= 0){
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if(!line.startsWith('data: ')) continue;
        let o; try{ o = JSON.parse(line.slice(6)); }catch(e){ continue; }
        if(o.t === 'end') end = o; else if(o.t === 'err') throw {code: o.code || 'server', status: o.status, detail: o.detail}; else onEv(o);
      }
    }
  }catch(e){ if(e && (e.name === 'AbortError' || e.code)) throw e; throw {code: 'network'}; }
  if(!end) throw {code: 'network'};
  return end;
}

// ═════════════ المحادثة ═════════════
let conv = load() || fresh(), busy = false, ctl = null, lastErr = null;
function fresh(){ return {id: Date.now().toString(36), created: new Date().toISOString(), msgs: []}; }
function load(){ try{ const c = JSON.parse(localStorage.getItem(CUR_KEY) || 'null'); return c && Array.isArray(c.msgs) ? c : null; }catch(e){ return null; } }
function save(){ try{ localStorage.setItem(CUR_KEY, JSON.stringify(conv)); }catch(e){ /* الذاكرة ممتلئة: المحادثة تبقى في هذه الجلسة */ } }
// كتل الرد بعد آخر تحويل لنموذج بديل (ما قبله لا يُنفَّذ)
const afterFb = content => { const i = content.map(b => b.type).lastIndexOf('fallback'); return i < 0 ? content : content.slice(i + 1); };
const pendingTools = () => { const m = conv.msgs[conv.msgs.length - 1]; return m && m.role === 'assistant' && Array.isArray(m.content) ? afterFb(m.content).filter(b => b.type === 'tool_use') : []; };
const roundNow = () => { let n = 0; for(let i = conv.msgs.length - 1; i >= 0; i--){ const m = conv.msgs[i]; if(m.role === 'user' && typeof m.content === 'string') break; if(m.role === 'assistant') n++; } return n; };

async function ask(text){
  text = String(text || '').trim(); if(!text || busy) return;
  // رد سابق انتهى بأدوات لم تُنفَّذ (انقطاع) ← نغلقها قبل الرسالة الجديدة حتى تبقى المحادثة صالحة
  const p = pendingTools();
  if(p.length) conv.msgs.push({role: 'user', content: p.map(b => ({type: 'tool_result', tool_use_id: b.id, content: 'Cancelled by the user.', is_error: true}))});
  lastErr = null;   // خطأ الرسالة السابقة لا يظهر تحت الرسالة الجديدة
  conv.msgs.push({role: 'user', content: text});
  if(!conv.title) conv.title = text.slice(0, 60);
  save(); render(); await loop();
}
async function loop(){
  busy = true; lastErr = null; ctl = new AbortController(); ui();
  const view = liveTurn();
  try{
    for(let round = roundNow(); round <= MAX_ROUNDS; round++){
      // آخر رسالة رد بأدوات؟ نفّذها أولًا (يحدث عند «إعادة المحاولة» بعد انقطاع)
      const pend = pendingTools();
      if(pend.length){ toolResults(pend, view); continue; }
      view.startRound();
      const res = await call(conv.msgs, round, ev => view.ev(ev), ctl.signal);
      conv.msgs.push({role: 'assistant', content: res.content}); save();
      view.endRound(res);
      if(res.stop === 'refusal'){ view.note(errText({code: 'refusal'})); break; }
      if(res.stop === 'max_tokens') view.note(A_('… (توقف الرد لأنه طويل جدًا)', '… (the reply was cut off because it was too long)'));
      const uses = afterFb(res.content).filter(b => b.type === 'tool_use');
      if(res.stop !== 'tool_use' || !uses.length) break;
      toolResults(uses, view);
    }
  }catch(e){
    if(e && e.name === 'AbortError'){ view.note(A_('⏹ أُوقف الرد.', '⏹ Stopped.')); }
    else { lastErr = e; view.error(errText(e || {}), !['auth', 'forbidden', 'config', 'bad_key', 'no_access', 'credit', 'bad_model', 'setup', 'notdeployed', 'too_long'].includes(e && e.code)); }
  }
  busy = false; ctl = null; save(); ui(); view.done();
}
function toolResults(uses, view){
  const content = uses.map(b => { const r = runTool(b.name, b.input); view.toolDone(b.name, r.is_error);
    return {type: 'tool_result', tool_use_id: b.id, content: r.content, ...(r.is_error ? {is_error: true} : {})}; });
  conv.msgs.push({role: 'user', content}); save();
}

// ═════════════ Markdown آمن (الهروب أولًا ثم التنسيق) ═════════════
const LINK = /^#(client|invoice|session|task|quote):([\w.\-]+)$/;
function inline(s){
  const codes = [];
  s = esc(s).replace(/`([^`]+)`/g, (_, c) => (codes.push(c), '\u0000' + (codes.length - 1) + '\u0000'));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, h) => { const m = LINK.exec(h.replace(/&amp;/g, '&')); return m ? `<a href="#" class="ai-ln" data-ai-k="${m[1]}" data-ai-id="${esc(m[2])}">${t}</a>` : t; });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}
function md(src){
  const L = String(src || '').replace(/\r/g, '').split('\n'), out = []; let i = 0;
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  while(i < L.length){
    const l = L[i];
    if(/^```/.test(l)){ const b = []; i++; while(i < L.length && !/^```/.test(L[i])) b.push(L[i++]); i++; out.push(`<pre><code>${esc(b.join('\n'))}</code></pre>`); continue; }
    if(/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?[\s:\-|]+\|?\s*$/.test(L[i + 1]) && L[i + 1].includes('-')){
      const h = cells(l); i += 2; const rows = [];
      while(i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) rows.push(cells(L[i++]));
      out.push(`<div class="ai-tw"><table><thead><tr>${h.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const hd = /^(#{1,4})\s+(.*)$/.exec(l);
    if(hd){ out.push(`<h${Math.min(4, hd[1].length + 2)}>${inline(hd[2])}</h${Math.min(4, hd[1].length + 2)}>`); i++; continue; }
    if(/^\s*([-*•]|\d+[.)])\s+/.test(l)){
      const ol = /^\s*\d/.test(l), items = [];
      while(i < L.length && /^\s*([-*•]|\d+[.)])\s+/.test(L[i])) items.push(L[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      out.push(`<${ol ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`); continue;
    }
    if(/^\s*(---|\*\*\*)\s*$/.test(l)){ out.push('<hr>'); i++; continue; }
    if(!l.trim()){ i++; continue; }
    const p = []; while(i < L.length && L[i].trim() && !/^(```|#{1,4}\s|\s*([-*•]|\d+[.)])\s+|\s*\|)/.test(L[i])) p.push(L[i++]);
    if(!p.length) p.push(L[i++]);
    out.push(`<p>${p.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

// ═════════════ الواجهة ═════════════
const TOOL_L = {search_clients: ['🔎', 'البحث في العملاء', 'Searching clients'], get_invoices: ['🧾', 'قراءة الفواتير', 'Reading invoices'], get_unpaid: ['💳', 'المبالغ المستحقة', 'Unpaid amounts'],
  get_sessions: ['📸', 'جلسات التصوير', 'Sessions'], get_calendar_availability: ['📅', 'الأوقات المتاحة', 'Availability'], get_financial_summary: ['📊', 'الملخص المالي', 'Financial summary'],
  get_expenses: ['💸', 'المصروفات', 'Expenses'], get_tasks: ['✅', 'المهام', 'Tasks'], get_staff_summary: ['👥', 'فريق العمل', 'Team'], get_equipment: ['🎒', 'المعدات', 'Equipment'], compare_periods: ['⚖️', 'مقارنة الفترات', 'Comparing periods']};
const toolL = n => { const t = TOOL_L[n] || ['🔧', n, n]; return t[0] + ' ' + A_(t[1], t[2]); };
const SUGG = [['📋 ملخص اليوم', 'Today’s summary', 'أعطني ملخص اليوم: جلسات اليوم، المهام المستحقة، والمبالغ المتأخرة.', 'Give me today’s summary: today’s sessions, due tasks and overdue payments.'],
  ['💳 من لم يدفع؟', 'Who hasn’t paid?', 'من العملاء اللي عليهم فلوس؟', 'Which clients owe us money?'],
  ['⚖️ قارن هذا الشهر بالماضي', 'This month vs last', 'قارن دخل هذا الشهر بالشهر الماضي', 'Compare this month’s income with last month'],
  ['📅 أول يوم متاح الأسبوع القادم', 'First free day next week', 'أعطني أول يوم فاضي في الأسبوع القادم', 'What’s the first free day next week?']];

let root, logEl, inp, sendB, open = false, lastFocus = null;
function css(){
  const s = document.createElement('style'); s.id = 'ai-css';
  s.textContent = `
.ai-fab{position:fixed;bottom:calc(18px + env(safe-area-inset-bottom));inset-inline-end:18px;z-index:250;width:54px;height:54px;border-radius:50%;border:1px solid var(--rim,rgba(255,255,255,.6));
  background:var(--btn-sage,linear-gradient(145deg,#9fb8a4,#86a08b));color:#fff;font-size:1.45rem;cursor:pointer;box-shadow:var(--float,0 10px 24px rgba(0,0,0,.2));display:grid;place-items:center;transition:transform .2s}
.ai-fab:hover{transform:translateY(-2px)}.ai-fab:focus-visible,.ai-p button:focus-visible,.ai-p textarea:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(90,167,232,.55)}
html.ai-open .ai-fab{display:none}
.ai-p{position:fixed;top:0;bottom:0;inset-inline-end:0;z-index:260;width:min(440px,100vw);display:flex;flex-direction:column;background:var(--bg,#efebe6);color:var(--text,#5a524b);
  border-inline-start:1px solid var(--border,#ddd5cb);box-shadow:-18px 0 40px rgba(0,0,0,.14);transform:translateX(var(--ai-off,105%));visibility:hidden;transition:transform .28s cubic-bezier(.22,.61,.36,1),visibility 0s .28s}
[dir="rtl"] .ai-p{--ai-off:-105%}
.ai-p.on{transform:none;visibility:visible;transition:transform .28s cubic-bezier(.22,.61,.36,1)}
@media (prefers-reduced-motion:reduce){.ai-p,.ai-p.on{transition:none}}
.ai-hd{display:flex;align-items:center;gap:.5rem;padding:.8rem .9rem;border-bottom:1px solid var(--border,#ddd5cb);background:var(--card-g,var(--card))}
.ai-hd h2{flex:1;margin:0;font-size:1rem;color:var(--white,var(--text))}.ai-hd h2 small{display:block;font-size:.7rem;font-weight:500;color:var(--muted)}
.ai-ib{width:36px;height:36px;border-radius:10px;border:1px solid var(--border,#ddd5cb);background:transparent;color:inherit;font:inherit;font-size:1rem;cursor:pointer}
.ai-ib:hover{background:var(--off,rgba(0,0,0,.04))}
.ai-log{flex:1;overflow-y:auto;padding:1rem .9rem 1.4rem;display:flex;flex-direction:column;gap:.8rem;overscroll-behavior:contain}
.ai-m{max-width:94%;line-height:1.75;font-size:.9rem;overflow-wrap:anywhere}
.ai-u{align-self:flex-start;background:var(--btn-sage,#8fa994);color:#fff;padding:.55rem .85rem;border-radius:16px;border-start-start-radius:5px;white-space:pre-wrap}
[dir="rtl"] .ai-u{align-self:flex-start}
.ai-a{align-self:stretch;max-width:100%;background:var(--card-g,var(--card));border:1px solid var(--rim,var(--border));box-shadow:var(--lift-sm,none);padding:.7rem .9rem;border-radius:16px;border-start-end-radius:5px}
.ai-a p{margin:.25rem 0}.ai-a h3,.ai-a h4{margin:.6rem 0 .3rem;font-size:.95rem;color:var(--white,var(--text))}.ai-a ul,.ai-a ol{margin:.3rem 0;padding-inline-start:1.3rem}.ai-a li{margin:.1rem 0}
.ai-a code{background:var(--off,rgba(0,0,0,.05));padding:.05rem .3rem;border-radius:5px;font-size:.85em}.ai-a pre{background:var(--off,rgba(0,0,0,.05));padding:.6rem;border-radius:10px;overflow:auto;direction:ltr;text-align:left}
.ai-a hr{border:0;border-top:1px solid var(--border);margin:.6rem 0}
.ai-tw{overflow-x:auto;margin:.45rem 0;border:1px solid var(--border,#ddd5cb);border-radius:10px}
.ai-a table{border-collapse:collapse;width:100%;font-size:.82rem}.ai-a th,.ai-a td{padding:.38rem .55rem;text-align:start;border-bottom:1px solid var(--border,#ddd5cb);white-space:nowrap}
.ai-a th{background:var(--off,rgba(0,0,0,.04));font-weight:700}.ai-a tr:last-child td{border-bottom:0}.ai-a td{font-variant-numeric:tabular-nums}
.ai-ln{color:var(--sage-d,#5f7d66);font-weight:700;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.ai-tools{display:flex;flex-wrap:wrap;gap:.3rem;margin:.15rem 0 .35rem}.ai-chip{font-size:.72rem;padding:.15rem .55rem;border-radius:99px;background:var(--off,rgba(0,0,0,.05));color:var(--muted)}
.ai-chip.run::after{content:"…"}.ai-chip.bad{color:#b4544a}
.ai-dots{display:inline-flex;gap:4px;padding:.3rem 0}.ai-dots i{width:7px;height:7px;border-radius:50%;background:var(--muted,#999);opacity:.4;animation:aiB 1s infinite}
.ai-dots i:nth-child(2){animation-delay:.15s}.ai-dots i:nth-child(3){animation-delay:.3s}@keyframes aiB{50%{opacity:1;transform:translateY(-3px)}}
.ai-note{font-size:.78rem;color:var(--muted);margin:.35rem 0 0}
.ai-err{margin-top:.4rem;padding:.55rem .7rem;border-radius:12px;background:rgba(184,106,99,.12);color:#9b4a42;font-size:.84rem;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap}
html[data-theme="dark"] .ai-err{color:#f0a898}
.ai-err button{border:1px solid currentColor;background:transparent;color:inherit;border-radius:99px;padding:.2rem .8rem;font:inherit;font-size:.8rem;cursor:pointer}
.ai-hi{text-align:center;padding:1.4rem .5rem .6rem;color:var(--muted);font-size:.88rem}.ai-hi b{display:block;font-size:1.6rem;margin-bottom:.3rem}
.ai-sg{display:grid;gap:.45rem;margin-top:.3rem}.ai-sg button{text-align:start;padding:.6rem .8rem;border-radius:12px;border:1px solid var(--border,#ddd5cb);background:var(--card-g,var(--card));color:var(--text);font:inherit;font-size:.86rem;cursor:pointer;box-shadow:var(--lift-sm,none)}
.ai-sg button:hover{border-color:var(--sage-d,#7a9)}
.ai-ft{border-top:1px solid var(--border,#ddd5cb);padding:.6rem .7rem calc(.6rem + env(safe-area-inset-bottom));background:var(--card-g,var(--card))}
.ai-row{display:flex;gap:.45rem;align-items:flex-end}
.ai-row textarea{flex:1;resize:none;max-height:140px;min-height:44px;padding:.6rem .75rem;border-radius:14px;border:1px solid var(--border,#ddd5cb);background:var(--bg,#fff);color:var(--text);font:inherit;font-size:.92rem;line-height:1.5;box-shadow:var(--sunk,none)}
.ai-send{width:44px;height:44px;flex:none;border-radius:50%;border:0;background:var(--btn-sage,#8fa994);color:#fff;font-size:1.1rem;cursor:pointer}
.ai-send:disabled{opacity:.45;cursor:default}.ai-send.stop{background:#b86a63}
.ai-hint{font-size:.68rem;color:var(--muted);margin:.35rem .2rem 0;text-align:center}
@media (max-width:700px){.ai-p{width:100vw;border:0}.ai-fab{width:50px;height:50px}}
@media print{.ai-fab,.ai-p{display:none!important}}`;
  document.head.appendChild(s);
}
function build(){
  css();
  const fab = document.createElement('button');
  fab.type = 'button'; fab.className = 'ai-fab'; fab.id = 'ai-fab'; fab.textContent = '✨';
  fab.onclick = () => toggle(true);
  root = document.createElement('aside'); root.className = 'ai-p'; root.id = 'ai-panel'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'false');
  root.innerHTML = `<div class="ai-hd"><h2 id="ai-t"></h2><button type="button" class="ai-ib" data-ai-new></button><button type="button" class="ai-ib" data-ai-x>✕</button></div>
    <div class="ai-log" id="ai-log" aria-live="polite"></div>
    <div class="ai-ft"><div class="ai-row"><textarea id="ai-in" rows="1"></textarea><button type="button" class="ai-send" id="ai-send">➤</button></div><p class="ai-hint" id="ai-hint"></p></div>`;
  document.body.append(fab, root);
  logEl = root.querySelector('#ai-log'); inp = root.querySelector('#ai-in'); sendB = root.querySelector('#ai-send');
  root.querySelector('[data-ai-x]').onclick = () => toggle(false);
  root.querySelector('[data-ai-new]').onclick = () => { if(busy && ctl) ctl.abort(); conv = fresh(); save(); render(); inp.focus(); };
  sendB.onclick = () => { if(busy){ if(ctl) ctl.abort(); return; } const t = inp.value; inp.value = ''; grow(); ask(t); };
  inp.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); sendB.click(); } });
  inp.addEventListener('input', () => { grow(); ui(); });
  root.addEventListener('keydown', e => { if(e.key === 'Escape'){ e.stopPropagation(); toggle(false); } });
  logEl.addEventListener('click', e => {
    const a = e.target.closest('.ai-ln'); if(a){ e.preventDefault(); openRec(a.dataset.aiK, a.dataset.aiId); return; }
    const s = e.target.closest('[data-ai-sg]'); if(s){ ask(s.dataset.aiSg); return; }
    if(e.target.closest('[data-ai-retry]')) retry();
  });
  labels(); render();
}
function labels(){
  if(!root) return;
  root.setAttribute('aria-label', A_('مساعد الاستوديو', 'Studio assistant'));
  root.querySelector('#ai-t').innerHTML = `✨ ${A_('مساعد الاستوديو', 'Studio assistant')}<small>${A_('يجيب من بياناتك — للقراءة فقط حاليًا', 'Answers from your data — read-only for now')}</small>`;
  const nb = root.querySelector('[data-ai-new]'); nb.textContent = '＋'; nb.title = nb.ariaLabel = A_('محادثة جديدة', 'New chat');
  const xb = root.querySelector('[data-ai-x]'); xb.title = xb.ariaLabel = A_('إغلاق (Esc)', 'Close (Esc)');
  inp.placeholder = A_('اسأل عن العملاء، الفواتير، الجلسات، الدخل…', 'Ask about clients, invoices, sessions, income…');
  inp.setAttribute('aria-label', A_('رسالتك للمساعد', 'Your message'));
  root.querySelector('#ai-hint').textContent = A_('Enter للإرسال · Shift+Enter سطر جديد · Ctrl+J فتح/إغلاق', 'Enter to send · Shift+Enter new line · Ctrl+J open/close');
  const f = document.getElementById('ai-fab'); f.title = A_('مساعد الاستوديو (Ctrl+J)', 'Studio assistant (Ctrl+J)'); f.setAttribute('aria-label', f.title);
  ui();
}
const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.min(140, inp.scrollHeight) + 'px'; };
function ui(){
  if(!sendB) return;
  sendB.classList.toggle('stop', busy); sendB.textContent = busy ? '■' : '➤';
  sendB.title = sendB.ariaLabel = busy ? A_('إيقاف', 'Stop') : A_('إرسال', 'Send');
  sendB.disabled = !busy && !inp.value.trim();
  logEl.setAttribute('aria-busy', String(busy));
}
function toggle(on){
  if(!root) build();
  open = on == null ? !open : on;
  document.documentElement.classList.toggle('ai-open', open);
  root.classList.toggle('on', open);
  if(open){ lastFocus = document.activeElement; setTimeout(() => { inp.focus(); logEl.scrollTop = logEl.scrollHeight; }, 60); }
  else { const f = document.getElementById('ai-fab'); (lastFocus && lastFocus.focus && lastFocus !== document.body ? lastFocus : f).focus(); }
}
function openRec(k, id){
  const same = x => String(x) === String(id);
  if(window.matchMedia('(max-width:700px)').matches) toggle(false);
  try{
    if(k === 'client'){ const c = clients.find(x => same(x.id)); if(c) BZ.openClient(c.id); }
    else if(k === 'invoice'){ const i = invoices.find(x => same(x.id)); if(i){ showPage('invoices'); viewInvoice(i.id); } }
    else if(k === 'session'){ const s = PR.data().sessions.find(x => same(x.id)); if(s) PR.openSession(s.id); }
    else if(k === 'task'){ const t = T_().find(x => same(x.id)); if(t){ showPage('tasks'); TK.openEd(t.id); } }
    else if(k === 'quote'){ const q = (B_().quotes || []).find(x => same(x.id)); if(q) BZ.viewQuote(q.id); }
  }catch(e){ console.error('assistant link', e); }
}
async function retry(){
  if(busy) return;
  // آخر رد ناقص بلا نتائج أدوات؟ لا شيء نحذفه: loop() تكمل من حيث توقفت (تنفّذ الأدوات المعلّقة أو تعيد الطلب)
  logEl.querySelectorAll('.ai-err').forEach(x => x.remove());
  await loop();
}

// عرض المحادثة المحفوظة
function render(){
  if(!logEl) return;
  logEl.innerHTML = '';
  if(!conv.msgs.length){
    logEl.innerHTML = `<div class="ai-hi"><b>✨</b>${A_('أهلًا! اسألني عن عملائك وفواتيرك وجلساتك ودخلك — أجيب من بياناتك مباشرة.', 'Hi! Ask me about your clients, invoices, sessions and income — I answer from your data.')}</div>
      <div class="ai-sg">${SUGG.map(s => `<button type="button" data-ai-sg="${esc(A_(s[2], s[3]))}">${esc(A_(s[0], s[1]))}</button>`).join('')}</div>`;
    return;
  }
  let a = null;
  conv.msgs.forEach(m => {
    if(m.role === 'user' && typeof m.content === 'string'){ a = null; const d = document.createElement('div'); d.className = 'ai-m ai-u'; d.textContent = m.content; logEl.appendChild(d); return; }
    if(m.role === 'user') return;   // نتائج الأدوات لا تُعرض
    if(!a){ a = document.createElement('div'); a.className = 'ai-m ai-a'; logEl.appendChild(a); }
    const blocks = afterFb(m.content || []), tools = blocks.filter(b => b.type === 'tool_use'), txt = blocks.filter(b => b.type === 'text').map(b => b.text).join('');
    if(txt.trim()) a.insertAdjacentHTML('beforeend', md(txt));
    if(tools.length) a.insertAdjacentHTML('beforeend', `<div class="ai-tools">${tools.map(b => `<span class="ai-chip">${esc(toolL(b.name))}</span>`).join('')}</div>`);
  });
  if(lastErr) liveTurn().error(errText(lastErr), true);
  logEl.scrollTop = logEl.scrollHeight;
}
// الرد الجاري (يُبث)
function liveTurn(){
  // يكمل آخر فقاعة رد إن كانت هي آخر عنصر (إعادة المحاولة)، وإلا فقاعة جديدة
  const last = logEl.lastElementChild; let a = last && last.classList.contains('ai-a') ? last : null;
  if(!a){ a = document.createElement('div'); a.className = 'ai-m ai-a'; logEl.appendChild(a); }
  let seg = null, text = '', raf = 0, chips = null, dots = null;
  const stick = () => { if(logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 120) logEl.scrollTop = logEl.scrollHeight; };
  const paint = () => { raf = 0; if(seg){ seg.innerHTML = md(text); stick(); } };
  const showDots = on => { if(on && !dots){ dots = document.createElement('div'); dots.className = 'ai-dots'; dots.innerHTML = '<i></i><i></i><i></i>'; a.appendChild(dots); stick(); } else if(!on && dots){ dots.remove(); dots = null; } };
  return {
    startRound(){ seg = document.createElement('div'); a.appendChild(seg); text = ''; chips = null; showDots(true); },
    ev(o){
      if(o.t === 'd'){ showDots(false); text += o.x; if(!raf) raf = requestAnimationFrame(paint); }
      else if(o.t === 'fb'){ text = ''; paint(); }   // تحويل لنموذج بديل: يبدأ الرد من جديد
      else if(o.t === 'tool'){ showDots(false); if(!chips){ chips = document.createElement('div'); chips.className = 'ai-tools'; a.appendChild(chips); }
        const c = document.createElement('span'); c.className = 'ai-chip run'; c.dataset.n = o.n; c.textContent = toolL(o.n); chips.appendChild(c); stick(); }
    },
    endRound(res){ if(raf){ cancelAnimationFrame(raf); raf = 0; } const t = afterFb(res.content || []).filter(b => b.type === 'text').map(b => b.text).join(''); text = t; paint(); if(!t.trim() && seg) seg.remove(); },
    toolDone(n, bad){ const c = a.querySelector(`.ai-chip.run[data-n="${n}"]`); if(c){ c.classList.remove('run'); if(bad) c.classList.add('bad'); } showDots(true); },
    note(t){ showDots(false); a.insertAdjacentHTML('beforeend', `<p class="ai-note">${esc(t)}</p>`); stick(); },
    error(t, canRetry){ showDots(false); a.insertAdjacentHTML('beforeend', `<div class="ai-err" role="alert"><span>⚠ ${esc(t)}</span>${canRetry ? `<button type="button" data-ai-retry>${A_('إعادة المحاولة', 'Retry')}</button>` : ''}</div>`); stick(); },
    done(){ showDots(false); if(!a.childNodes.length) a.remove(); }
  };
}

// ═════════════ التشغيل ═════════════
document.addEventListener('keydown', e => {
  if((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ')){
    if(!sbAuth) return; e.preventDefault(); toggle();
  }
});
// الزر يظهر فقط بعد تسجيل الدخول (بوابة لوحة التحكم)
function gate(){ const f = document.getElementById('ai-fab'); const on = !!sbAuth && !document.documentElement.classList.contains('locked');
  if(on && !f) build(); if(f) f.hidden = !on; if(!on && open) toggle(false); }
setInterval(gate, 1500); gate();
// تغيّر اللغة من الإعدادات
new MutationObserver(() => { labels(); if(!busy) render(); }).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']});

window.AI = {toggle, ask, tools: TOOLS, run: runTool, md, conv: () => conv};
})();
