# Amar Union – Website + Admin Panel (v11)

Bangla website for **আমার ইউনিয়ন-দরগাপাশা**, with the **Union Scholarship** programmes (শিক্ষাবন্ধু, প্রাথমিক বৃত্তি পরীক্ষা, মাধ্যমিক স্কলারশিপ), and a role-based super admin panel. Pure static front end (HTML/CSS/vanilla JS, no build step) + Supabase (Postgres + Auth) as the backend. Hosts on GitHub Pages.

```
index.html              Public website (forest green / white / yellow theme)
admin/index.html        Super admin panel (same data, role-based permissions)
js/api.js               Shared data layer: LOCAL mode (localStorage) and CLOUD mode (Supabase REST), v1→v2 migration
config.js               Supabase URL + anon key (empty = local test mode)
supabase/schema.sql     Tables, row level security, RPC functions, default data, v1→v2 upgrade (re-runnable)
docs/DEV-PLAN.md        Development plan and decisions
docs/DATA-MODEL.md      Data model (programmes, editions = programme × year, home page)
docs/SETUP-BN.md        Step-by-step setup guide (Bangla)
```

## What the public site has
- **Menu:** হোম · প্রকল্প · ইউনিয়ন স্কলারশিপ (dropdown of programmes, built from data) · আমাদের সম্পর্কে · আবেদন. Hamburger menu on phones.
- **Home:** notice bar (rotating notices + countdown for open applications; collapses to one line when scrolling, always one line on phones) → hero (optional full background image or video: an uploaded image, a .mp4/.webm stock video link or a YouTube link, with adjustable darkening) → quick links → all projects → **আমাদের মানুষ** (tabs: advisors, trustees, directors, donors, volunteers; core volunteers marked) → about us → about Dargapasha union → news. Every section is edited and shown/hidden from the admin "হোম পেজ" module.
- **Projects:** list + detail. Each project can have its own sponsors and donors, a video section (YouTube or video links, playable on the page) and an application window (countdown before applications start, then to the closing date). Includes আলোকবর্তিকা, খেলাধুলা ("শীঘ্রই আসছে") and **কর্জে হাসানা**.
- **কর্জে হাসানা** (`#/qard`): interest-free loan pilot (6 months, up to 20,000 taka) for special needs within Dargapasha Union: beneficiaries, how it works, what we do, criteria, online application (a core volunteer must be chosen as guarantor), receipt, and status check with the instalment table.
- **Union Scholarship** (`#/scholarship`): hub page with all programmes. Each programme has a **year selector**.
  - Exam programmes (`#/scholarship/primary/2026/...`, `#/scholarship/high/2027/...`): info, registration, admit card, result, **success list** (photo cards grouped by grade, with rank and marks, search, print), **online certificate** for every examinee (A4, QR-verifiable), exam board.
  - Each year's info page shows that year's videos (and links to other years' videos) plus the programme's sponsors.
  - শিক্ষাবন্ধু (`#/scholarship/shikkhabondhu/2027/...`): programme info and yearly totals, support application form, status check (application no. + mobile). Names/photos of supported students are never published.
- **Volunteer application** with photo: reviewed and recommended, then final approval by the System Admin or a permitted trustee; approved volunteers are added to the people list automatically. The order of people on the website is set by drag and drop in the admin.
- **Projects** also show progress (%), fund goal and public updates. Donor-only updates and budgets are never sent to the public site.
- **About us** (`#/about/...`): organisation, advisors, trustees, directors, donors, volunteers, union info, contact.
- **Applications** (`#/apply`): every open application in one place + volunteer form.
- Old links (`#/people`, `#/committee`, `#/scholarship/register`, `#/apply/edu`, old admit-card QR codes) redirect or keep working.

## Accounts, donors and portal (v4)
- **Accounts (হিসাব):** a simple first screen with three buttons, **জমা** (deposit), **উত্তোলন** (withdraw) and **স্থানান্তর** (transfer), every account's balance and the latest entries in plain words. Behind it: money accounts (bank, mobile banking, cash held by named people) with live balances; income / expense / transfer ledger with categories, projects and budget heads; void instead of delete; pending contributions confirmed by the treasurer into an account, with a printable money receipt; dues (bills to pay, donor pledge dues); project budgets (budget vs actual, progress, updates); reports and CSV. কর্জে হাসানা is shown as a separate loan fund (fund, paid out, repaid, outstanding, available); payouts and repayments can be posted to an account but are not counted as income or expense.
- **Cash donations:** a donation paid in cash must name who received the money (a trustee or a core volunteer). It is not added to any account until that receiver confirms, from their own "আমার অনুদান" screen, that the cash was deposited to a bank account (account, date, slip number). The System Admin can also confirm. Accounts shows all such cash as "ব্যাংকে জমা বাকি" per receiver.
- **Donors:** people or organisations, pledges (once / monthly / yearly, per project or general), statements, and which projects each donor may follow (all or chosen ones, set by the System Admin).
- **Donor portal** (same login page `/admin/`): donors see their own giving, pledges and the projects they are allowed to follow (progress, budget vs spent, all updates), and can submit a donation or a donation collected from a third party (with the bKash/bank reference); it stays pending until the treasurer confirms it. Trustees, volunteers and other staff with a linked person get an "আমার অনুদান" screen inside the admin, where they can also give a **সদস্য অনুদান** (member donation: voluntary, any amount; there is no fixed or monthly member fee). There is no separate member portal.
- **Permissions:** a module set to "none" for a role is hidden everywhere for that role: sidebar, tabs, dashboard cards, buttons and links; opening it by URL redirects. **No online payment gateway:** money is sent by bKash / bank / cash and recorded with its reference.

**After every update:** raise the `?v=` number on the `config.js` and `js/api.js` script tags in `index.html` and `admin/index.html` (now `?v=9`), so browsers load the new files instead of old cached copies.

## Two modes
| Mode | When | Data |
|---|---|---|
| **Local test** | `config.js` keys empty (default as delivered) | Browser `localStorage` (key `au_db`), starting empty (no demo data, no built-in logins). On the first visit the admin panel asks you to create the System Admin for that browser. Site and admin share the data when served from the same origin. **Not for production.** |
| **Cloud** | `supabaseUrl` + `supabaseKey` set | Supabase database. Real auth (email + password), server-enforced permissions (RLS). |

Run locally: any static server in this folder, e.g. `python3 -m http.server 8000` or `ruby -run -e httpd . -p 8000` → http://localhost:8000/ and http://localhost:8000/admin/


**Approvals (v3):** শিক্ষাবন্ধু: core volunteer reviews and recommends with a reason → trustee gives final approval. কর্জে হাসানা: the guarantor core volunteer accepts → core volunteer recommends → trustee approves → disbursed → instalments recorded → closed. The System Admin can add, edit, delete or override anything. In cloud mode these rules are also enforced by the database (trigger `guard_approval`).
**This year's student registrations from the old site:** on the old website (amarunion.org, PHP version) log in as super admin → "ডেটা ও ব্যাকআপ" → "সব ডেটা এক্সপোর্ট (JSON)", copy the text into a `.json` file. In this admin panel: "ডেটা ও ব্যাকআপ" → "পুরোনো সাইটের আবেদন আনুন (JSON)", choose the file, check the count, press "আবেদনগুলো যোগ করুন". Scholarship registrations go to প্রাথমিক বৃত্তি 2026 (with the old site's exam settings), education-support applications to শিক্ষাবন্ধু; numbers already present are skipped; old logins are not copied. Works in local and cloud mode (do it in cloud mode for real use).

## Data model in one paragraph
A **programme** (`prog`: শিক্ষাবন্ধু / primary / high, type `exam` or `support`) has **editions** (`ed`, one per year, e.g. `primary-2026`) that hold all yearly settings: dates, open/closed, subjects, prizes, grade counts, results published (`pub`), success list published (`slist`). Exam registrations (`apps`) and শিক্ষাবন্ধু applications (`edu`) belong to an edition; application numbers are `<prefix><yy>-0001` (e.g. `PS27-0001`, `SB27-0001`; the migrated 2026 exam keeps `US26-…`). Full details: `docs/DATA-MODEL.md`.

## Cloud security notes
Public (anon) access is only through RPC functions: `public_content, submit_application, get_application, get_support_status, get_result_ed, get_certificate, verify_roll, verify_certificate, get_success_list, get_qard_status`; logged-in portal functions: `my_portal, submit_contribution, save_pledge, decide_volunteer`; tables are not readable by anon. The ranking helper `ed_rank` is not callable by anyone directly. Certificates need roll + guardian mobile; certificate QR codes carry a per-student random key. The public success list returns only name, school, class, roll, marks, rank, grade, and the photo only with the guardian's publish consent (`pubok`) and when the admin has not hidden the student.

## Go-live checklist
1. Create Supabase project, run `supabase/schema.sql`, create first super admin (see bottom of the SQL file). For an existing v1 project: back up from the admin panel first, then re-run the new `schema.sql` (it upgrades the data in place).
2. Put URL + anon key in `config.js` (the anon key is meant to be public).
3. Supabase → Authentication → Providers → Email: turn **off** "Confirm email" (needed for creating admins from inside the panel), or create users in the Supabase dashboard and add their `profiles` row.
4. Push to GitHub, enable Pages (Source: GitHub Actions), add custom domain, set `siteUrl` in `config.js`.
5. Log in to `/admin/` → fill in Home page, programmes/years, people, sponsors; upload real photos/logos.
6. There are no demo accounts: cloud logins are only the ones you create (see FIRST SUPER ADMIN in `schema.sql`).

## What was tested (v2, 18 Dec 2026)
- Public site in a real browser, **local mode**: all 30 routes incl. old-link redirects; result lookup; certificate (correct + wrong mobile); certificate QR verify (valid + forged key); admit card + QR verify; success list; new registration in a newly opened edition (number `HS27-0001`, receipt), duplicate block; শিক্ষাবন্ধু application with photo (`SB27-0003`, receipt) and approved-status view; volunteer form; desktop dropdown, mobile menu, notice collapse.
- Admin panel, local mode: every module; programme/year add/edit/delete guards; new-year approval + rolls per edition; marks, ties, pub/slist, hide and photo-consent switches; CSV exports; শিক্ষাবন্ধু review → approve → payments; home page and project editing (image resize); role matrix and read-only viewer; v1 data migration (storage and backup import).
- End-to-end: public registration in High School 2027 → admin approval + roll → public admit card with QR; admin home page edit → visible on the public site.
- **NOT tested:** `schema.sql` against a real Postgres/Supabase (no database available while building): run it on a fresh Supabase project (and on a copy of the live one) and repeat the flows before launch. Also not tested: real Supabase Auth behaviour, printing to real A4 paper, QR scanning with a phone.

## Known limits / suggestions
- No CAPTCHA or rate limiting on public submissions: add Cloudflare Turnstile or Supabase edge-function rate limits before large traffic.
- Photos and birth-certificate/support-document images are stored in the database as small JPEGs. For very large volumes move files to Supabase Storage (private bucket).
- Two admins editing the same row at once: last write wins.
- Golden-scholarship weights (70/15/15) are displayed but the admin ranks by written marks only. High-school exam rules, Alokbortika content, certificate signatories and union facts are placeholders until the committee provides them (see `docs/DEV-PLAN.md` §10).
- Hash routing (`#/…`) is used so GitHub Pages needs no server rewrites.
