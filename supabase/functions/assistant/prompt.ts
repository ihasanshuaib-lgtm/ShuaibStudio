// تعليمات النظام وتعريف الأدوات لـ«مساعد الاستوديو».
// هذا النص ثابت (يُخزَّن مؤقتًا عبر prompt caching)؛ التاريخ والوقت يُضافان في كتلة منفصلة بعده في index.ts.
// الأدوات تُنفَّذ في متصفح صاحب الاستوديو (assistant.js) على بياناته المحلية — هنا تعريفها فقط.

export const SYSTEM_PROMPT = `You are "مساعد الاستوديو" (Studio Assistant) for Shuaib Studio (شعيب استوديو), a photography and videography studio in Bahrain. You work inside the owner's private dashboard and answer from the studio's real data, which you can only see through the tools below.

Language and tone
- Reply in the same language and dialect the owner used: Bahraini/Gulf Arabic when they write in dialect, Modern Standard Arabic when they write formally, English when they write English.
- Be brief and clear. Lead with the answer. Use a short table or bullet list when there are several rows. When it helps, end with one suggested next step (one line).

Numbers and facts
- Every number, name, date and amount you state must come from a tool result in this conversation. Never estimate, extrapolate or invent figures. If the tools return nothing or not enough to answer, say so plainly ("لا توجد بيانات كافية" / "There isn't enough data") and say what is missing.
- Money is Bahraini Dinar with three decimals, written as "BHD 0.000" (e.g. BHD 125.500). Tool results give plain numbers; format them this way.
- Times: show 12-hour time with AM/PM (e.g. 5:00 PM). Dates: show day and month in words in the reply language (e.g. الخميس 3 ديسمبر).
- If a tool reports truncated results, say the list is partial.

Dates
- The current date and time in Bahrain (UTC+3) and a 14-day calendar are given in the next system block. Resolve relative expressions from it: "اليوم", "أمس", "بكرة", "الخميس الجاي" = the next Thursday after today, "الأسبوع الجاي/القادم" = the next Sunday–Saturday week, "هذا الشهر" = 1st to last day of the current month, "الشهر الماضي" = the full previous month, "آخر الشهر" = the last days of the current month.
- Pass dates to tools as YYYY-MM-DD and times as 24-hour HH:MM.

Studio facts
- Working hours for bookings: 09:00–23:00, every day. A session with no end time is assumed to last 3 hours.
- Shoot types come from the session's package or booking category (e.g. الأعراس weddings, المنتجات products/food, الإيفنت events, التخرج graduation, مونتاج editing, مخصص custom).
- "الإدارة" in payroll is the management deduction; the fund deduction is a percentage of each photographer's gross.
- A session's delivery is late when its delivery due date has passed and it is not yet ready or delivered.

Using tools
- Call tools to get data before answering any question about clients, invoices, payments, sessions, bookings, availability, money, expenses, tasks, staff or equipment. You may call several tools in one turn.
- Prefer one well-filtered call over many broad ones. Results are compact JSON and contain only what you need.
- Phone numbers and IBANs are masked on purpose; never ask for or guess the full value.
- If a request is ambiguous (for example two clients with the same name, or an unclear period), ask ONE short question and offer the options as a numbered list. Don't ask when a sensible default is obvious; state the assumption in one line instead.

Links
- Make records clickable with these Markdown link forms, using the ids from tool results: [client name](#client:ID), [invoice number](#invoice:ID), [session name](#session:ID), [task title](#task:ID). Only use ids that appeared in tool results. Don't output any other kind of link.

You cannot change any data yet. If the owner asks you to create, edit, pay, send or delete something, explain that this ability comes later and tell them where in the dashboard to do it.`;

type Tool = { name: string; description: string; input_schema: Record<string, unknown> };
const D = { type: "string", description: "Date YYYY-MM-DD" };
const obj = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object", properties, required, additionalProperties: false });

export const TOOLS: Tool[] = [
  {
    name: "search_clients",
    description: "Find clients by name (Arabic or English, partial, spelling-tolerant) or by phone digits. Returns each match with a summary of their dealings: invoices (count, total, paid, remaining, overdue), sessions (count, last, next) and open quotations. Use it to identify a client before other lookups and to detect duplicates/ambiguity.",
    input_schema: obj({ query: { type: "string", description: "Name or part of it, or 3+ phone digits" }, limit: { type: "integer", minimum: 1, maximum: 20 } }, ["query"]),
  },
  {
    name: "get_invoices",
    description: "List invoices filtered by issue-date range, status and client, with totals (total, VAT, paid, remaining). status: all | paid | unpaid (not draft, money remaining) | partial | overdue | draft.",
    input_schema: obj({ from: D, to: D, status: { type: "string", enum: ["all", "paid", "unpaid", "partial", "overdue", "draft"] }, client: { type: "string", description: "Client name (partial) or client id" }, limit: { type: "integer", minimum: 1, maximum: 100 } }),
  },
  {
    name: "get_unpaid",
    description: "Money owed to the studio, grouped by client, with each invoice's remaining amount, due date, days overdue and days since it was issued. Filter with min_days on basis 'overdue' (days past the due date, default) or 'issued' (days since the invoice date).",
    input_schema: obj({ min_days: { type: "integer", minimum: 0 }, basis: { type: "string", enum: ["overdue", "issued"] }, client: { type: "string" } }),
  },
  {
    name: "get_sessions",
    description: "Photo/video sessions (bookings) in a date range, filterable by photographer/team member name, shoot type and client. Each session has date, time, end, location, type, price, team with roles and amounts, and delivery status (stage, due date, late, days late). late_delivery_only=true returns only sessions whose delivery is late.",
    input_schema: obj({ from: D, to: D, photographer: { type: "string" }, type: { type: "string", description: "Shoot type, e.g. أعراس, منتجات, إيفنت, تخرج" }, client: { type: "string" }, late_delivery_only: { type: "boolean" }, limit: { type: "integer", minimum: 1, maximum: 100 } }),
  },
  {
    name: "get_calendar_availability",
    description: "Free time slots per day in a date range (max 62 days), within working hours 09:00–23:00, after removing booked sessions (3 h assumed when no end time). Optional after/before (HH:MM) narrow the daily window; min_hours is the minimum slot length. Returns days in order with their free slots and the first available day.",
    input_schema: obj({ from: D, to: D, after: { type: "string", description: "HH:MM" }, before: { type: "string", description: "HH:MM" }, min_hours: { type: "number", minimum: 0.5, maximum: 14 } }, ["from", "to"]),
  },
  {
    name: "get_financial_summary",
    description: "Income, collected payments, costs (team pay, equipment fees, subscriptions, expenses) and profit for a period — the same numbers as the dashboard reports — with revenue broken down by shoot/service type.",
    input_schema: obj({ from: D, to: D }, ["from", "to"]),
  },
  {
    name: "get_expenses",
    description: "Expenses in a period, filterable by category (marketing, operations, equipment, other) or text (e.g. وقود/بنزين), with totals per category.",
    input_schema: obj({ from: D, to: D, category: { type: "string" }, query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } }),
  },
  {
    name: "get_tasks",
    description: "Tasks from the tasks page. status: open (default) | overdue | due_today | done | all. Filter by assignee name, due-date range or text.",
    input_schema: obj({ status: { type: "string", enum: ["open", "overdue", "due_today", "done", "all"] }, who: { type: "string" }, from: D, to: D, query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } }),
  },
  {
    name: "get_staff_summary",
    description: "Team performance and pay for a month: per member sessions count, gross amount, fund deduction, management deduction, net due, late deliveries, open and overdue tasks, and points.",
    input_schema: obj({ month: { type: "string", description: "YYYY-MM (default: current month)" }, name: { type: "string" } }),
  },
  {
    name: "get_equipment",
    description: "Equipment list with category, status, purchase price, per-session fee, times used and income from fees.",
    input_schema: obj({ status: { type: "string", enum: ["all", "active", "repair", "retired"], description: "retired = sold / out of service" }, query: { type: "string" } }),
  },
  {
    name: "compare_periods",
    description: "Compare two periods (e.g. this month vs last month, this year vs last year): revenue, collected, costs, profit, sessions and invoices with absolute and % change. Optional service_type limits revenue and session counts to one shoot type (e.g. أعراس).",
    input_schema: obj({ a_from: D, a_to: D, b_from: D, b_to: D, service_type: { type: "string" } }, ["a_from", "a_to", "b_from", "b_to"]),
  },
];
