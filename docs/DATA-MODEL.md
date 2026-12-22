# Amar Union – data model (v2: programmes × years)

All data lives in one object `D` (local mode: `localStorage.au_db`; cloud mode: one `docs(coll,id,data)` row per item, see `supabase/schema.sql`). `js/api.js` is the only code that reads/writes storage. `API.migrate(d)` upgrades v1 data (single `sch` doc) automatically.

## Single documents
| Key | Contents |
|---|---|
| `set` | Organisation: `name, tag, phone, email, addr, fb` |
| `home` | Home page: `notices[] {id,text,link,end(YYYY-MM-DD, optional),show}`, `hero {tag,title,title2,text,img,b1t,b1l,b2t,b2l,showReg}`, `quick[] {id,icon(emoji),label,link,show}`, `about {title,text,mission,vision,img,stats[] {n,l}}`, `union {title,text,facts[] {l,v},map(embed URL),img}`, `sec {current,quick,projects,trustees,about,union,news}` (booleans: show section) |

## Collections (arrays of objects with `id`)
| Key | Fields |
|---|---|
| `prog` | Programme. `id` (slug, used in URL), `name, en, type ('exam'|'support'), prefix (2 letters for application numbers), order, show, icon, img, short, desc`; exam: `cls[]` (classes offered); support: `elig, types[]` (support types) |
| `ed` | Edition = programme × year. `id` = `<prog>-<year>`, `prog, year, show, open, start, end` (YYYY-MM-DD), `seq` (last application number used), optional `nop` (fixed number prefix, e.g. `US26` for the migrated 2026 exam). Exam editions also: `exam` (date text), `center, elig, need, cls` (default class), `subjects[] {n,m}`, `total, pub` (results published), `slist` (success list published), `pz {gold,g1,g2,g3}` (prize money), `ct {gold,g1,g2,g3}` (number of students per grade, by rank), `med, inst` (admit-card instructions), `goldCrit` (show golden-scholarship criteria), `signs[]` (signature titles on the certificate). Support editions also: `note` |
| `apps` | Exam registration. `id, ed, prog, year, no` (e.g. `PS27-0001`; migrated: `US26-0001`), `name, father, mother, dob, cls, school, village, mobile, hm, hmp, photo` (110×130 JPEG data URL), `bc` (birth certificate; cloud: separate `bc` row), `hasbc, pubok` (guardian allowed photo on public success list), `hide` (admin: leave out of public success list), `st` ('pending'|'approved'|'rejected'), `at` (ms), `roll` (unique within an edition), `vt` (random QR key), `marks` |
| `edu` | **শিক্ষাবন্ধু** (ShikkhaBondhu) support application. `id, ed, prog, year, no` (e.g. `SB27-0001`), `name, cls, school, dob, father, mother, guardian, gjob` (guardian occupation), `income` (monthly family income, taka), `members, village, mobile, type` (support asked), `reason, lastres` (last exam result), `photo, bc` (optional supporting document), `hasbc, st` ('new'|'review'|'approved'|'rejected'), `at, hist[] {t,by,st,n}` (review history), `sup {type,amount,period}` (support approved), `pnote` (note the applicant can see), `pays[] {d,a,n}` (support given: date, amount, note) |
| `vol` | Volunteer application (unchanged): `name, mobile, addr, skill, job, note, st, at` |
| `proj` | Project: `id, cat, title, desc, status` ('চলমান'|'আবেদন চলছে'|'পরিকল্পনাধীন'|'শীঘ্রই আসছে'|'সমাপ্ত'), `area, goals` (one per line), `link, period, img, order, show` |
| `ppl` | People: `id, name, type ('trustee'|'vol'|'donor'), role, bio, phone, email, village, img, show` |
| `cm` | Exam board / advisors: `id, grp ('b'|'a'), name, role, bio, img, show` |
| `news`, `spn`, `roles`, `log`, `users` | Unchanged from v1 |

## Grades and ranking
`API.ranking(D, edId)` ranks an edition's students that have `roll` and `marks` (ties share a rank) and sets `_r` (rank) and `_g` (`gold|g1|g2|g3|null`) from `ed.ct` counts.

## Permission modules (`roles[].perm`)
`set, home, proj, ppl, cm, news, spn, prog, sch, apps, res, vol, edu` with `none|view|edit` (`API.MODS`). `prog` = programmes, `sch` = edition settings, `edu` = শিক্ষাবন্ধু.

## Public API (js/api.js)
`content()` → `{set, home, proj, ppl, cm, news, spn, prog, ed, sbs}` (`sbs` = শিক্ষাবন্ধু totals per year) ·
`apply('scholar'|'edu'|'vol', payload)` (payload has `ed` for scholar/edu) ·
`lookup(no, mobile)` exam application · `sbLookup(no, mobile)` শিক্ষাবন্ধু status ·
`result(ed, roll)` · `cert(ed, roll, mobile)` · `verify(roll, key)` admit card QR · `verifyCert(ed, roll, key)` certificate QR · `success(ed)` public success list.

## v3 additions (December 2026)
**Roles and approval levels.** `roles[].lvl`: `'core'` (কোর স্বেচ্ছাসেবক: first-level approval, can be a কর্জে হাসানা guarantor) or `'trustee'` (ট্রাস্টি: final approval). Role `super` = **সিস্টেম অ্যাডমিন**, full access to every module and every action (add/edit/delete any data or application). Default roles: `super, trustee, core, editor, exam, viewer` (`API.DR()`). `users[].pid` links a login to a person in `ppl` (required for core volunteers: that is how the system knows which applications they are guarantor for). `API.canSet(role, status)` says whether a role may set a status (`rec` needs core/trustee, `gok` needs core, `approved` and `disb` need trustee; super always).

**শিক্ষাবন্ধু (`edu`) statuses** (`API.SBS_ST`): `new → review → rec` (core volunteer recommends, with reason and proposed `sup`) `→ approved` (trustee, final) `| rejected`. Every change adds `{t,by,st,n}` to `hist` (n = reason, required).

**কর্জে হাসানা (`qh`)** – interest-free loan, pilot, max `qmax` (20,000) taka over `qmonths` (6) months. Fields: `id, no` (`QHyy-0001`), `at, name, father, dob, nid, mobile, village, job, income, members, occ` (occasion), `amount, months, purpose, gid` (guarantor = `ppl` id of a core volunteer), `gname, photo, bc` (optional document), `hasbc, st, hist[], pays[] {d,a,n,by}, cmts[] {t,by,n}` (comments / payment-status updates), `pnote` (message the applicant sees), `loan {amount, months, start}` (set at approval; `start` = disbursement date). Statuses (`API.QH_ST`): `new → gok` (the guarantor core volunteer accepts; without this the application is not eligible) `→ rec` (core volunteer recommends) `→ approved` (trustee) `→ disb` (money paid out) `→ closed` (repaid) `| rejected`. `API.qSched(x)` gives the instalment table, `paid, left, overdue, next` due.
Settings live on the project record `proj` id `qard`: `appStart, appEnd` (application window), `qmax, qmonths, pilotEnd, qben` (beneficiaries), `qhow, qwhat, qcrit` (one item per line), `qocc[]` (occasions), `seq`.

**Projects (`proj`)** also: `sponsors[]` (ids from `spn`), `donors[]` (ids from `ppl` type donor), `spnNote`, `videos[] {t,u}` (YouTube link or .mp4/.webm URL), `appStart, appEnd` (application window; the site shows a countdown to the start, then to the end; `API.winState(p)` = `soon|open|closed|''`). **Programmes (`prog`)** also `sponsors[]`, `videos[]`; **editions (`ed`)** also `videos[]` (that year's videos).

**People (`ppl`)** types (`API.PTYPES`): `advisor` উপদেষ্টা, `trustee` ট্রাস্টি, `director` পরিচালক, `donor` দাতা, `vol` স্বেচ্ছাসেবক; `core:true` marks a core volunteer.

**Home (`home`)**: `hero.bg` (`none|image|video`), `hero.bgImg`, `hero.bgVideo` (.mp4/.webm URL or YouTube link), `hero.dim` (0–80 % darkening). `sec` keys: `quick, projects, people, about, union, news` (the "current projects" section was removed; the trustees section became the people section).

**Public API additions:** `apply('qard', payload)`, `qLookup(no, mobile)` → status, loan and schedule.

## v4 additions (December 2026): donors, members' contributions, accounts, volunteer approval
**Modules** `acc` (accounts) and `donor` (donor management) added to `MODS`. **Roles** added: `acct` হিসাবরক্ষক (accounts edit, donors edit), `donor` দাতা and `member` সদস্য (স্বেচ্ছাসেবক): both `portal:true` (portal-only login, every module 'none'). Trustee default: `vol` = edit (may give final volunteer approval), `acc`/`donor` = view.

**People (`ppl`)** also: `order` (display order, drag-and-drop in the admin; the public site sorts by it), `member` (pays member fee) + `msince` (member since, YYYY-MM-DD; fee dues start then), donors: `dkind` ('person' | 'org'), `scope` ('all' | 'list') + `projs[]` (which projects the donor can follow in the portal; set by the System Admin).

**Projects (`proj`)** also: `goal` (fund target), `progress` (0–100 %), `budget[] {h: head, a: amount}`, `updates[] {id, d, t, b, img, aud}` where `aud` = 'public' (website + portal) or 'donor' (portal only). The public site never receives `budget` or donor-only updates (`API.pubProj`).

**Accounts.** `set.acc` = `{inc[], exp[]` (income / expense categories), `fee {amount, freq}` (member fee), `payinfo` (how to send money; shown in the portal)}.
- `acct` money accounts: `{id, name, kind: 'bank'|'cash'|'mobile', bank, branch, number, holder` (ppl id: who holds this cash), `open, openDate, on}`.
- `tx` transactions: `{id, no` (TXyy-0001), `d` (date), `kind` ('in' income | 'out' expense | 'xfer' transfer `acc`→`acc2` | 'lout' কর্জে হাসানা loan paid out | 'lin' loan instalment received), `cat, head` (budget head for project expenses), `amount, acc, acc2, proj, pid, pname` (person), `party` (payee / third-party donor name), `ctype` ('don' | 'fee' | 'third' for contributions), `pledge, qh` (qard application id), `method` (`API.METHODS`), `ref` (TrxID / cheque no.), `note, att` (receipt image), `st` ('pending' | 'ok' | 'void'), `by, at, cby, cat_at}`. Only `st:'ok'` counts in balances.
- `bill` payables: `{id, party, desc, amount, due, proj, st: 'open'|'paid', tx}`.
- `pledge` donor commitments: `{id, pid, pname, proj, amount, freq: 'once'|'monthly'|'yearly', start, end, st: 'active'|'paused'|'ended', note}`. Due = periods started × amount − confirmed `tx` with that `pledge`.
- Helpers: `API.ledger(d)` → balances per account, total / bank / cash / mobile, cash held by each person, income, expense, pending contributions, payables, pledge dues, member-fee dues, per-project finance (`projFin`: budget, income, spent, by head), কর্জে হাসানা finance (`qardFin`: fund, paid out, repaid, outstanding, available, overdue). The loan fund is shown separately: loans out / repayments are not income or expense.

**Portal** (donor / member / any logged-in user linked to a person): `API.portal()` → `{me, tx` (own contributions), `pledges, fee` (member-fee due), `projects` (allowed by scope, with progress, all updates, finance summary), `acc {payinfo, fee}}`. `API.contribute({ctype, amount, proj, method, ref, d, note, party, pledge})` → pending `tx` (treasurer confirms). `API.pledge({amount, freq, proj, start, note})` or `{id, st|amount}` to change one's own pledge. In local mode these write straight to storage; an admin screen must reload its data after calling them.

**Volunteer applications (`vol`)**: `photo`, `st` (`API.VOL_ST`: new → review → rec → approved | rejected), `hist[] {t,by,st,n}`, `pid` (person created on approval). `API.volDecide(d, user, id, st, note)`: reason required; approval only by System Admin or a trustee whose role has `vol` = edit (`API.canVol`); on approval adds a `ppl` record (type vol, photo, at the end of the volunteer order). In cloud mode this runs on the server (`decide_volunteer`).

## v5 changes (December 2026)
- **No fixed member fee.** `set.acc.fee`, `ppl.member`, `ppl.msince`, `API.feeDue` and the fee dues in `API.ledger` are removed. Contribution type `ctype:'fee'` is now **"সদস্য অনুদান"** (member donation): voluntary, any amount, allowed for people of type trustee / vol / advisor / director (`API.MEMBER_T`). Income category renamed "সদস্য ফি" → "সদস্য অনুদান" (migration renames old records).
- **No member portal.** Role `member` removed; users who had it are switched off (role viewer, `on:false`). The portal is for donors only (role `donor`); staff with a linked person use "আমার অনুদান" inside the admin.
- **Deposit / withdraw** in the admin are plain `tx` records: deposit = `kind:'in'` into an account (or `xfer` from a cash account into bank), withdraw = `kind:'out'` from an account (or `xfer` from bank into a cash account when it is only a cash withdrawal).

## v6 changes (December 2026)
- **No emoji anywhere.** Icons are stored as **names** (`home.quick[].icon`, `prog[].icon`), e.g. `pen`, `idcard`, `chart`, `cert`, `trophy`, `hands`, `handheart`, `volunteer`, `phone`, `cap`, `medal`. `API.svg(name)` draws the SVG line icon; `API.SIC_LIST()` lists the choices for the admin picker. Old emoji values are converted on load (`migrate`) and by the v5→v6 block in `schema.sql`; anything not yet converted is still drawn through the emoji→name map.

## v7 changes (December 2026)
- **Core volunteers:** role `core` now has `acc` and `donor` = `none` by default (old `view` is changed once by the migration and by the v6→v7 block in `schema.sql`; the role gets `_v7:1`). The System Admin can give access in the roles screen.
- **Cash donations need a receiver.** A donation (`ctype` don / fee / third, `kind:'in'`) paid with `method:'cash'` carries `rcv` (person id) and `rname`. The receiver must be a trustee or a core volunteer (`API.isRcv`, `API.receivers(d)`, SQL `is_receiver`). It is saved with `st:'held'` and `acc:''`, so it is **not counted in any account**.
- **Bank deposit confirmation:** the receiver (or the System Admin) confirms, for one or several held records at once, the bank account, deposit date and slip reference: `API.cashDeposit(d,user,ids,acc,date,ref)` → `st:'ok'`, `acc` = that bank account, `dep:{d,ref,by,at}`. Cloud: RPC `confirm_cash_deposit(p_ids text[], p_acc, p_d, p_ref)`; the `guard_approval` trigger refuses any other way of turning a cash donation into `ok` (except the System Admin).
- `API.ledger()` adds `held`, `heldTotal`, `heldBy` (per receiver). `API.portal()` / RPC `my_portal` add `receivers`, and for a receiver: `held` (their held cash) and `banks`.

## v8 changes (December 2026)
- **Qard repayment plan in days (max 60).** `proj.qard.qdays` (max term, never above 60) replaces `qmonths`. Applicant's request: `qh.ask = {type:'inst'|'once', days}`. Volunteer's proposal (needed before 'rec'): `qh.plan = {type, days, n, terms, by, at}`. Trustee's final terms (on approval; may edit): `qh.loan = {amount, type, days, n, terms, start}` (`start` at disbursement). `API.qPlan(p,max)` validates; `API.qSched(x)` spreads `n` equal instalments over `days` (one due date for 'once'). Older loans with `loan.months` keep their monthly schedule. The `guard_approval` trigger refuses plan or loan terms over 60 days (also for the System Admin).
- **Qard page texts** (all editable in Qard settings, empty = default from `API.QARD()`): `qnoint` (no-interest message), `qwhy`, `qislam`, `qrefs` (one per line: `quote|source`), `qguar` (how to choose a guarantor), plus `qben`, `qhow`, `qwhat`, `qcrit` (updated: no home visit, 60 days).
- **Completed projects:** `proj.status = 'সম্পন্ন'` (`API.PSTAT`, `API.isDone`) hides a project from the home page; it is listed under "সম্পন্ন প্রকল্প" on the projects page.

## v9 changes (December 2026)
- **Project cards (home page carousel):** `proj.icon` (icon name), `proj.badge`, `proj.card` (up to 3 `{l, v}`; empty = বিভাগ / অবস্থা / এলাকা), `proj.cardNote`, all editable in the admin project form. Defaults in `API.PCARD`.
- **Child projects:** `proj.parent` = id of a parent project. A child is not listed on its own; `sb` (শিক্ষাবন্ধু) has `parent:'scholar'` and lives under ইউনিয়ন স্কলারশিপ.
- **Qard:** `proj.qard.qdef` = default term (15 days), `qnmax` = most instalments (4, `API.QNMAX`; also enforced by `qPlan` and the trigger). Application: applicant `photo` optional; `idtype` (`nid` | `brn`), `nid` (10–17 digits) and a picture of that document (`bc`) required; family members optional.
- **Own profile:** every admin-panel user can fill their public profile (`name, role, bio, phone, email, village, img`): `API.myProfile()`, `API.saveProfile(d,user,fields)`; cloud RPCs `get_my_profile`, `save_my_profile`. A user without a linked person gets a new hidden person (`show:false`, `self:true`) linked to their login; the System Admin decides whether it shows.

## v10 changes (December 2026)
- **Project hero:** every project has `proj.hero = {on, tag, title, text, slides:[{img, cap}], b1t, b1l, dim, sec}` (`API.PHERO()`), editable in the admin project form. Empty `title` / `text` = project title / description; no slides = project picture or a green background. `sec` = seconds per slide.
- **Project order:** `proj.order` is set by dragging in the admin Projects tab. Once (when `set.mv` < 10) ইউনিয়ন স্কলারশিপ becomes 1st and কর্জে হাসানা 2nd; the others keep their order.
- **People on the home page:** `home.pplOpen` (default `false`): the cards stay closed until a visitor presses the button.
- **আলোকবর্তিকা** (coll `alok`, module `alok`): stories of people who inspire the community, with one feature page each (`#/alok/<id>`) and a year-wise list of award winners (`#/alok`).
  - Record fields: `{id, name, title, union, village, life, headline, summary, story, awards:[{type, cat, year, note}], img, gallery:[img], feat, order, show}`.
  - `type` is `life` (আজীবন সম্মাননা) or `social` (সমাজসেবী পুরস্কার). A social award has a `cat`: `social` (সমাজসেবা), `law` (আইন ও বিচার), `sports` (ক্রীড়া) or `edu` (শিক্ষা). See `API.AWARDS`, `API.AW_CAT` and `API.awName`.
  - `set.unions` lists the unions of শান্তিগঞ্জ উপজেলা and can be edited in Settings.
  - Public in `public_content().alok`.

## v11 changes (December 2026)
- **Hero media everywhere:** the hero shape (`API.PHERO()`) adds `video` (an .mp4/.webm link or a YouTube link; when set, it is shown instead of pictures) and `anim` (`zoom`, `zoomout`, `pan`, `fade` or `none`; see `API.ANIMS`).
  - Rule: 2 or more pictures play as a slideshow; a single picture gets the chosen animation.
  - The home hero (`home.hero`) adds `slides`, `anim` and `sec`, used when `bg` is `image`.
  - **Page heroes:** `home.ph[key]` holds a hero for each main page listed in `API.PAGES`: projects, scholarship, about, people, committee, news, find and apply. Default `on:false` keeps the page's normal header. Read it with `API.pageHero(home,key)`.
- **Hidden people teams:** `home.pplHide` is a list of people types (e.g. `trustee`, `director`) that are not shown on the website.
- **Project beneficiaries:** `proj.benef = [{id,name,village,mobile,what,amount,date,note}]` (field labels in `API.BNF_F`). Admin only: removed in `pubProj` and in `public_content`. The admin can download it, and the other lists, as CSV or PDF (print → Save as PDF).
- **Deleting:** only the System Admin can delete projects (`proj`), programmes (`prog`) and programme years (`ed`). The database enforces this with policy `docs_delete`; the admin asks for confirmation twice.
- **Result photo:** `API.result` / RPC `get_result_ed` return `photo` only with consent.
  - New applications store `pubr` (consent covering the result page and the success list) alongside `pubok`.
  - For older applications, `pubok` (success list only) shows the photo only for scholarship winners.

## v12 changes (December 2026): project expenses from project leaders
- **Leader:** `proj.leader` = a core volunteer (`ppl` id), set in the project form or in "প্রকল্পের বাজেট". The public site never receives it. Budget, target, progress and leader are saved with the RPC `save_project_finance`, because the accountant has no edit right on `proj`.
- **Submissions (`pexp`):** `{id, no (PEyy-0001), at, by, pid, pname, proj, type:'one'|'rep', d, title, rows[], tin, tout, st:'pending'|'ok'|'rejected', hist[] {t,by,st,n}, acc, selfm, tx[]}`.
  - In rows: `{k:'in', src:'prev'|'self'|'don', n, a}` (`API.EXP_SRC`): money already held from the organisation, own money, or a collected donation (`n` = donor).
  - Out rows: `{k:'out', d, n, h (budget head), a, v (voucher id)}`. `tin` must be at least `tout`; the rest is what the leader still holds.
- **Vouchers (`vch`):** `{id, x (pexp id), img}`. Not loaded with the panel's data; read one with `API.voucher(id)` (RPC `get_voucher`).
- **Leader screen** `#pex` ("প্রকল্পের হিসাব"): `API.myExp()` / `API.expSubmit(p)` (RPCs `my_expenses`, `submit_expense`). Leaders have no read access to `acct`, `tx`, `bill`, `pledge`, `pexp` or `vch`. They can correct a waiting or rejected submission.
- A new form sends its own id (`nid`), so sending it again after a lost answer corrects the stored submission instead of filing a second one.
- **Decision** (`#acc/pex`): `API.expDecide(d,user,id,st,note,acc,self,rev)` (RPC `decide_expense`). `rev` = the length of `hist` the approver was looking at; the decision is refused when the leader has corrected the submission since.
  - `ok`: trustee, accountant (`acc` = edit) or System Admin. Out rows and `don` rows become `tx` with `rep` = submission id and `method:'rep'`. Own money becomes a donation (`self='don'`, `method:'self'`) or is paid back from the account (`self='back'`, no income entry). `prev` is never income.
  - `rejected` (reason required): undoing an approved one also voids its `tx`; accountant and System Admin only.
  - `delete`: removes the submission, its vouchers and its `tx`; accountant and System Admin only.
- Voiding or deleting one `tx` that has `rep` applies to the whole submission, so own-money pairs stay balanced; such a `tx` cannot be edited alone.
- **Saving (cloud):** if a new `tx.no` is already used in the database, `push()` gives the new entries the next free numbers and tries again (`renum`). A changed project first takes over the fields someone else saved meanwhile (`mergeProj`), so an open project form does not undo a newer budget or leader.
- **Loan fund:** `out` entries of the project `qard` lower the amount available for loans (`qardFin().spent`).
- **Accountant** may now delete transactions (policy `docs_delete`); before, only the System Admin could.
- **Dashboard:** the "আমার অনুমোদনের অপেক্ষায়" list opens uncollapsed and can be collapsed; the choice lasts until the browser tab is closed.
