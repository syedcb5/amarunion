# Amar Union – Development Update Plan

> **Round 3 (v4), 18 December 2026:** built and tested in local mode: accounts (bank/cash/mobile balances, ledger, pending contributions with receipts, dues, project budgets, reports, Qard loan fund view), donor management with pledges and project scope, donor/member portal, member fees and third-party donations, volunteer photo + two-step approval adding to People, drag-and-drop people order. No online payment gateway (money is recorded with its bKash/bank reference). Database part in `schema.sql`, not yet run on real Supabase.
>
> **Round 2 (v3), 18 December 2026:** built and tested in local mode: hero background image/video, quick links before projects, "current projects" removed, people section (advisors, trustees, directors, donors, volunteers), per-project sponsors/donors, videos and application countdown, yearly scholarship videos, কর্জে হাসানা pilot (public pages, form, status, admin approvals and repayments), trustee / core-volunteer approval roles, admin redesign (SVG icons, project-based tabs). Database rules for this are in `schema.sql` but are not yet run on real Supabase.
>
> **Status, 18 December 2026:** phases 1–6 are built and tested in local test mode (see README "What was tested"). Phase 7 is still open: run `supabase/schema.sql` on a real Supabase project, print on real A4 paper, and scan QR codes with a phone. Not built yet: bulk marks import from Excel, and editing the certificate design from the admin panel (signature titles are editable). The content questions in §10 are still open; placeholders are used until then.

Draft, 17 December 2026. Based on the current code (`index.html`, `admin/index.html`, `js/api.js`, `supabase/schema.sql`) and the requested changes. Questions that need an answer before the work starts are at the end.

---

## 0. Where the site stands today

| Area | Today |
|---|---|
| Menu | হোম · প্রকল্প · আমাদের সম্পর্কে (`#/people`) · আবেদন · ইউনিয়ন স্কলারশিপ · পরীক্ষা বোর্ড |
| Home | A dismissable notice (`#ntc`) and a fixed scholarship bar (`.pbar`). The hero is only about the 2026 scholarship exam. Then: exam facts, process, prizes, exam board, news, "আমরা যা করি" (4 projects), volunteer and education-support cards. Sponsors and footer appear on every page. |
| Projects | List and detail pages (`#/projects`, `#/project/:i`). Six sample projects. |
| Scholarship | **One exam, one year (2026)**: info, registration, admit card, result, QR verify. Settings are a single `sch/main` doc, application numbers are `US26-xxxx` and classes are 1–5 (primary). |
| Admin | Modules: dashboard, site settings, projects, people, exam board, news, sponsors, scholarship settings, applications, marks and results, volunteers, education support, users/roles. |

The main technical change is that **the scholarship must go from "one exam" to "many programmes × many years"**. Everything else is mostly layout and content.

---

## 1. Navigation (menu)

New top menu, in this order:

| Menu | Route | Notes |
|---|---|---|
| হোম (Home) | `#/` | |
| প্রকল্প (Projects) | `#/projects` | |
| ইউনিয়ন স্কলারশিপ (Union Scholarship) | `#/scholarship` | **Dropdown** with the programmes (শিক্ষাবন্ধু, প্রাথমিক বৃত্তি পরীক্ষা, মাধ্যমিক স্কলারশিপ). The list is built from data, so new programmes appear without code changes. |
| আমাদের সম্পর্কে (About Us) | `#/about` | About the organisation, trustees, volunteers, donors (today's `#/people` tabs move here). |
| আবেদন (Applications) | `#/apply` | Volunteer and education-support forms, plus links to any scholarship registration that is open. |

- "পরীক্ষা বোর্ড" leaves the top menu and becomes a page inside each scholarship programme.
- Mobile: hamburger menu, with the dropdown opening as an accordion.
- Old links (`#/people`, `#/committee`, `#/scholarship/register` …) keep working through redirects, because they may already be shared on Facebook or printed on cards.

---

## 2. Home page

Sections from top to bottom. Each section can be shown/hidden and edited from the admin panel (new **"হোম পেজ"** admin module).

1. **Notice bar.** Merge today's notice (`#ntc`) and scholarship bar (`.pbar`) into one sticky bar.
   - Full height at the top of the page. When the visitor scrolls down it **collapses** to a slim one-line ticker; at the top again it expands.
   - Several notices can scroll in turn, each with an optional link and an end date (it hides itself after that date).
   - The visitor can close it for the session.
2. **Hero section.** A general welcome about the organisation, no longer only about the exam: heading, short text, background image, two buttons.
   - Optional slides (for example one for an open scholarship registration with its countdown).
3. **Current Projects (চলমান প্রকল্প).** *(Decided: running projects only.)* Projects whose status is "চলমান" / "আবেদন চলছে", as large cards with image, short text and an action button (apply / details).
4. **Quick Links (দ্রুত লিংক).** An icon grid: registration, admit card, result, certificate check, success list, volunteer application, education support, contact. Managed in admin (label, icon, link, order).
5. **Our Projects (আমাদের প্রকল্প).** *(Decided: every project.)* All project categories in a compact grid, with "সব প্রকল্প দেখুন" (including Alokbortika and Sports "শীঘ্রই আসছে").
6. **Our Trustees (পরিচালনা পর্ষদ).** Photo cards from People → trustee, ordered, linking to each profile.
7. **About Us (আমাদের সম্পর্কে).** Short mission/vision text, image, key numbers (students served, projects, volunteers), "আরও জানুন" → `#/about`.
8. **About our Union (দরগাপাশা ইউনিয়ন পরিচিতি).** Location (শান্তিগঞ্জ, সুনামগঞ্জ), short history, villages/wards, schools, population, map embed, photos.

News and sponsors stay: news as a small block (or inside the notice bar), sponsors above the footer as now.

---

## 3. Projects page

- Keep the current layout and detail page.
- **Add আলোকবর্তিকা (Alokbortika)** as a normal project (category, title, text, status, image). Its content is needed from you.
- **Add খেলাধুলা (Sports)** with the status **"শীঘ্রই আসছে" (Coming soon)**: greyed card with a badge and no apply button. The detail page shows a short "coming soon" message.
- Add an image field and a display order to projects (needed for the home page cards).

---

## 4. Union Scholarship (the main part)

### 4.1 Structure

```
ইউনিয়ন স্কলারশিপ  (#/scholarship)              ← hub page: all programmes as cards
├── শিক্ষাবন্ধু (ShikkhaBondhu)                 #/scholarship/shikkhabondhu
├── প্রাথমিক বৃত্তি পরীক্ষা (Primary)            #/scholarship/primary
│     └── each year: 2026, 2027 …              #/scholarship/primary/2026
└── মাধ্যমিক স্কলারশিপ (High School)              #/scholarship/high
      └── each year: 2027 …                    #/scholarship/high/2027
(+ more programmes added later from admin, no code change)
```

### 4.2 Programme engine (makes "add more in future" possible)

Each **programme** is a record: name, slug, short text, image, level/classes, type (`exam` or `support`), order, show/hide.

Each **edition** is one programme × one year, with its own settings: registration open/close and dates, exam date and centre, classes allowed, subjects and full marks, grade rules, prize amounts, admit-card instructions, results published yes/no, success list published yes/no.

The current 2026 exam becomes **Primary · 2026**, so no data is lost.

### 4.3 Exam programmes: Primary School and High School

Both use the same engine. They differ only in settings (classes 1–5 vs 6–10, subjects, marks, grades).

Each programme page has:
- **Year selector** (2026 · 2027 · …). The latest year opens by default.
- Tabs per year: বিজ্ঞপ্তি (info) · রেজিস্ট্রেশন · অ্যাডমিট কার্ড · ফলাফল · **সফল শিক্ষার্থী** · **সনদ (certificate)** · পরীক্ষা বোর্ড.

New features:

| Feature | What it does |
|---|---|
| **Student record (শিক্ষার্থী রেকর্ড)** | Every registered student kept per year: personal data, school, class, roll, marks, grade, rank, photo. Admin can search and filter by year/school/grade and export to Excel/CSV. Optional: link the same student across years (matched on name + date of birth + guardian mobile) to show their history. |
| **Online certificate (অনলাইন সনদ)** | After results are published, **every examinee** can open and print an A4 certificate (award winners' certificates also show their grade/award): name, school, class, year, certificate number, signatures and a **QR code** that opens a verify page. Lookup by roll + year, or application no. + mobile. Certificate design (background, signatures, text) is set in admin. |
| **Success list (সফল শিক্ষার্থীদের তালিকা)** | Public page per year with **photo cards**: name, school, class, grade/award, rank and **total marks**. Grouped by grade (গোল্ডেন / ১ম / ২য় / ৩য়), with search and a printable/PDF version. Shown only when admin publishes it. |
| **Year-wise archive** | Starts with 2026 (no earlier exams to import). Past years stay online read-only: success list, certificate check, results, and a summary (number of applicants, examinees, awardees, schools). |

Application numbers get a programme + year prefix, e.g. `PS26-0001` (Primary 2026), `HS27-0001` (High School 2027). Existing `US26-` numbers keep working.

### 4.4 শিক্ষাবন্ধু (ShikkhaBondhu)

**What it is (decided 18 December 2026):** students who are financially weak apply online for support with their education, and the organisation reviews and approves the applications.

The site already has a simple version of this: **"শিক্ষা সহায়তা আবেদন"** (`#/apply/edu`, admin module `edu`) collects name, mobile, address, school, support type and reason, and the admin can only change a status. শিক্ষাবন্ধু **replaces and upgrades it**, so there is one support programme, not two. Existing education-support applications are moved into শিক্ষাবন্ধু.

**Public side** (`#/scholarship/shikkhabondhu`):
- About the programme, who can apply, what support is given (fees, books/materials, monthly stipend…), how selection works.
- **Application form** (open/closed and dates set in admin): student name, class, school, date of birth, father/mother/guardian, guardian's occupation and monthly family income, number of family members, address/village, mobile, type of support needed, reason, last exam result, and attachments (student photo; optional proof such as a recommendation from the head teacher or UP member).
- After submitting: an application number (e.g. `SB27-0001`) and a printable receipt.
- **Status check** with application no. + mobile: received → under review → approved (with the support given) / not approved.
- Public page shows **only totals** (students supported, amount given, by year). Names and photos of supported students are **not** published, because they are financially weak families; a story can be shown only with written consent.

**Admin side** (module শিক্ষাবন্ধু, replaces শিক্ষা সহায়তা আবেদন):
- List with year, status and school filters; search; view full application and attachments.
- Review flow: নতুন → যাচাই চলছে → অনুমোদিত / বাতিল, with a note (e.g. home-visit result) and who decided, recorded in the log.
- On approval: support type, amount, period (one-time / monthly / yearly) and a record of each payment or item given.
- Export to Excel; year-wise summary on the dashboard.
- A student who applies again next year is linked to their earlier applications (match on name + date of birth + guardian mobile).

### 4.5 Children's privacy (important)

The success list and certificate show photos and data of children, so:
- Add a separate guardian consent on the registration form for **publishing photo and name on the website**. If it is not given, the list shows a placeholder instead of the photo.
- Public lists show only name, school, class, grade, rank and total marks. They never show mobile, parents, date of birth or address.
- Admin can hide any single student from the public list.
- Public pages are not indexed by search engines (`noindex`) unless you want them to be.

---

## 5. About Us page (`#/about`)

About the organisation (mission, vision, history), trustees, volunteers, donors (today's People tabs), contact. The "About our Union" text can have its own section here too.

---

## 6. Admin panel changes

| Module | Change |
|---|---|
| **হোম পেজ** (new) | Notices (several, with dates), hero/slides, quick links, about text, union info, show/hide and order of sections. |
| প্রকল্প | Image, order, new status "শীঘ্রই আসছে". |
| **স্কলারশিপ প্রোগ্রাম** (new, replaces স্কলারশিপ সেটিংস) | Add/edit programmes, and editions (years) inside each with their settings. |
| শিক্ষার্থী আবেদন / নম্বর ও ফলাফল | A programme + year selector at the top. Everything else works as now, per edition. Bulk mark entry and Excel import. |
| **সনদ ও সফল তালিকা** (new) | Certificate template, generating certificate numbers, publishing the success list, hiding single students. |
| Roles | New modules added to the permission matrix. |

---

## 7. Database / backend changes (Supabase)

The generic `docs(coll,id,data)` table stays, so the changes are small:
- New collections: `home` (home page content), `prog` (programmes), `ed` (editions: programme × year settings), `cert` (issued certificates, optional).
- `apps` rows get `prog` and `year` fields. A one-time migration marks all existing rows as `primary` / `2026`, and moves `sch/main` to `ed/primary-2026`.
- RPC functions updated or added: `public_content` (programmes, editions, home content), `get_result(prog, year, roll)`, `get_certificate(...)`, `get_success_list(prog, year)` (returns only public fields of consenting students), `verify_certificate(no, key)`.
- RLS: new collections added to `perm(module)`.
- Local test mode (`js/api.js`) seeded with demo programmes and two demo years so everything can be tested without Supabase.

---

## 8. Phases and order of work

| Phase | Work | Depends on |
|---|---|---|
| **1. Menu and home page** | New menu with dropdown and mobile menu, redirects for old links, collapsing notice bar, new home sections, Home Page admin module, About Us page. | Your content (texts, photos, union info) |
| **2. Projects** | Add Alokbortika, Sports "coming soon", project image and order. | Alokbortika content |
| **3. Scholarship engine** | Programmes and editions in data, migration of 2026 data, hub page, programme pages with year selector, admin selector. *Nothing new is visible yet, but the current exam must work exactly as before.* | — |
| **4. Primary exam: new features** | Student records and export, online certificate with QR verify, success list with photos, year archive, publishing consent. | Certificate design, consent wording |
| **5. High school programme** | Set up as a second programme with its own classes, subjects, marks and grades. Test that both programmes run side by side. | Rules for high school exam |
| **6. শিক্ষাবন্ধু** | Programme page, upgraded application form, status check, admin review/approval and support records; move existing education-support applications over. | Support types and any income limit |
| **7. Test and go live** | Full test in local mode, then on a **real Supabase project** (still never done, see README), real A4 printing of admit card and certificate, QR on phones, mobile layout, then go live. | Supabase project |

Phases 1–2 and phase 3 can run in parallel. Phases 4–6 need phase 3 first.

Things carried over from the README that should be done in phase 7: rate limiting / CAPTCHA on public forms, and confirming the placeholder marks/grades with the committee.

---

## 9. Decisions (18 December 2026)

- Home page: "Current Projects" = running projects or ones open for applications; "Our Projects" = every project.
- Online certificate: for every examinee; award winners' certificates also show their grade.
- Success list: photo, name, school, class, grade, rank and total marks.
- Archive starts with 2026; no earlier exams to import.
- শিক্ষাবন্ধু: online applications from financially weak students for education support, reviewed and approved by the organisation (details in 4.4).

### Decisions confirmed by the user (round 2, 18 Dec 2026)
- Only the System Admin can delete শিক্ষাবন্ধু or কর্জে হাসানা applications.
- Only a trustee (or the System Admin) can delete a recorded loan payment.
- Core volunteers and trustees can both mark a loan as fully repaid (closed).
- No one, not even the System Admin, can move a কর্জে হাসানা loan past "recommended" unless the guarantor core volunteer has agreed.

- Donations stay manual (decided 18 Dec 2026): no online payment gateway. Donors send money by bKash / bank / cash and record it with the reference; the treasurer confirms it.

## 10. Still open

1. **আলোকবর্তিকা:** short description, status (running?), photo.
2. **High School Scholarship:** which classes (6–10? 8 only?), subjects and marks, grades and prizes, and the first year.
3. **Certificate:** who signs it?
4. **Union info:** who will provide the text, numbers and photos about দরগাপাশা ইউনিয়ন?
5. Should the scholarship registration buttons stay on the home page hero while registration is open?
6. **শিক্ষাবন্ধু details:** which kinds of support are given (fees, books, stipend, other) and is there a family-income limit for applying?


### Round 4 (18 Dec 2026): open item
- The Qur'an and hadith references on the কর্জে হাসানা page (Qard settings → "কুরআন ও হাদিসের রেফারেন্স") were written from general knowledge. **Have a local alem check the wording and reference numbers before the site goes live.**
- Eligibility text now says "বয়স ১৮ বছর বা তার বেশি"; it is text only (not enforced in the form). Remove or keep in Qard settings.

### Round 5 (18 Dec 2026): আলোকবর্তিকা, project hero, project order
- **Union names:** the default list of শান্তিগঞ্জ উপজেলার ইউনিয়ন was written from general knowledge: দরগাপাশা, পূর্ব পাগলা, পশ্চিম পাগলা, পূর্ব বীরগাঁও, পশ্চিম বীরগাঁও, জয়কলস, পাথারিয়া, শিমুলবাক. Check it and correct it in Settings.
- **Award names:** "আজীবন সম্মাননা" and "সমাজসেবী পুরস্কার" (categories: সমাজসেবা, আইন ও বিচার, ক্রীড়া, শিক্ষা) are fixed in `js/api.js` (`AWARDS`, `AW_CAT`). Tell us if you want different names or more categories.

### Round 6 (18 Dec 2026): no demo data
- All demo data is removed: sample people, committee, news, applications, Qard, accounts, the sample completed project, আলোকবর্তিকা samples and the demo logins. Local test mode starts empty and asks for the first System Admin.
- **The live site (amarunion.org) runs a different, older version** with its own PHP + SQLite backend (`config.js`: `api:'api.php'`). That PHP backend is not part of this project. This year's registrations are in that SQLite database; bring them over with the admin's "পুরোনো সাইটের আবেদন আনুন (JSON)" from the old admin's JSON export. **Decided by the user (18 Dec 2026): move to Supabase.** The PHP backend is not carried forward. Order: export old data → set up Supabase → import → check → close old applications, export and import again → switch the domain (docs/SETUP-BN.md, "শুরুর আগে").
- Birth-certificate pictures are only carried over if the old export contains them.

### Round 7 (18 Dec 2026): hero media, downloads, delete rules
- **Result photo needs consent:** results are looked up by roll number only, so anyone can type any roll. The photo therefore shows only with the family's consent. New registrations have the consent wording that covers the result page (`pubr`). Older ones (`pubok`, success list only) show the photo only for scholarship winners.
- **Size of hero pictures:** hero pictures are stored inside the data. In cloud mode, every page load downloads all of them through `public_content`. Keep heroes to a few pictures, or use picture links. Moving pictures to Supabase Storage is a later improvement.
- **CSV in Excel:** Excel drops the leading 0 of mobile numbers when it opens a CSV. The data itself is fine; import the file as text, or use the PDF.
