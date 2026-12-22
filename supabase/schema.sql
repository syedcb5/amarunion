-- =====================================================================
-- Amar Union - Supabase schema v12 (run in Supabase > SQL Editor)
-- Safe to run on a NEW project and to re-run on an EXISTING v1 to v10 project:
-- v1 -> v2 upgrades the old single-exam data (coll 'sch') to programmes x years;
-- v2 -> v3 adds trustee / core-volunteer approval, কর্জে হাসানা (coll 'qh'), people types, hero background, project sponsors/videos;
-- v3 -> v4 adds accounts (acct, tx, bill, pledge), donor portal, volunteer approval with photo;
-- v4 -> v5 removes the fixed member fee and the member portal ('সদস্য অনুদান' = voluntary member donation);
-- v11 -> v12 adds project expenses submitted by project leaders (pexp, vch) and lets the accountant delete transactions.
-- Generic document store + row level security + public RPC functions.
-- Collections (docs.coll): set, home, prog, ed, proj, ppl, cm, news, spn, alok, apps, bc, vol, edu, qh, acct, tx, bill, pledge, pexp, vch, roles, log
-- Data model: docs/DATA-MODEL.md
-- =====================================================================
create extension if not exists pgcrypto;

create table if not exists public.docs(
  coll text not null, id text not null, data jsonb not null,
  updated_at timestamptz not null default now(), primary key(coll,id));
create index if not exists docs_app_no   on public.docs((data->>'no'))   where coll='apps';
create index if not exists docs_app_roll on public.docs((data->>'roll')) where coll='apps';
create index if not exists docs_ed       on public.docs((data->>'ed'))   where coll in ('apps','edu');
create index if not exists docs_tx_pid   on public.docs((data->>'pid'))  where coll in ('tx','pledge');
create index if not exists docs_tx_proj  on public.docs((data->>'proj')) where coll='tx';
drop index if exists public.docs_no_unique;
create unique index docs_no_unique on public.docs(coll,(data->>'no')) where coll in ('apps','edu','qh','tx','pexp') and data ? 'no';
create index if not exists docs_tx_rep   on public.docs((data->>'rep')) where coll='tx' and data ? 'rep';
create index if not exists docs_vch_x    on public.docs((data->>'x')) where coll='vch';

create table if not exists public.profiles(
  user_id uuid primary key references auth.users(id) on delete cascade,
  uid text not null, name text not null, role text not null default 'viewer', active boolean not null default true);
-- v3: the person (docs coll 'ppl') a login belongs to; required for core volunteers (guarantor check)
alter table public.profiles add column if not exists pid text;

alter table public.docs enable row level security;
alter table public.profiles enable row level security;
revoke all on public.docs, public.profiles from anon;
grant select,insert,update,delete on public.docs, public.profiles to authenticated;

-- ---------- permission helpers ----------
create or replace function public.my_role() returns text language sql stable security definer set search_path=public as $$
  select role from public.profiles where user_id=auth.uid() and active $$;

create or replace function public.perm(m text) returns text language plpgsql stable security definer set search_path=public as $$
declare r jsonb; rl text:=public.my_role();
begin
  if rl is null then return 'none'; end if;
  if rl='super' then return 'edit'; end if;
  select data into r from public.docs where coll='roles' and id=rl;
  if r is null then return 'none'; end if;
  return coalesce(r->'perm'->>m,'none');
end $$;

create or replace function public.can_view(c text) returns boolean language sql stable security definer set search_path=public as $$
  select case c
    when 'apps'  then public.perm('apps')<>'none' or public.perm('res')<>'none'
    when 'bc'    then public.perm('apps')<>'none' or public.perm('edu')<>'none' or public.perm('qard')<>'none'
    when 'qh'    then public.perm('qard')<>'none'
    when 'acct'  then public.perm('acc')<>'none'
    when 'tx'    then public.perm('acc')<>'none' or public.perm('donor')<>'none'
    when 'bill'  then public.perm('acc')<>'none'
    when 'pexp'  then public.perm('acc')<>'none'
    when 'vch'   then false
    when 'pledge' then public.perm('acc')<>'none' or public.perm('donor')<>'none'
    when 'roles' then public.my_role() is not null
    when 'log'   then public.my_role()='super'
    when 'ed'    then public.my_role() is not null
    when 'prog'  then public.my_role() is not null
    when 'home'  then public.my_role() is not null
    when 'set'   then public.my_role() is not null
    when 'sch'   then public.my_role() is not null
    else public.perm(c)<>'none' end $$;

create or replace function public.can_edit(c text) returns boolean language sql stable security definer set search_path=public as $$
  select case c
    when 'apps'  then public.perm('apps')='edit' or public.perm('res')='edit'
    when 'ed'    then public.perm('sch')='edit'  or public.perm('res')='edit'
    when 'sch'   then public.perm('sch')='edit'
    when 'bc'    then false
    when 'qh'    then public.perm('qard')='edit'
    when 'acct'  then public.perm('acc')='edit'
    when 'tx'    then public.perm('acc')='edit'
    when 'bill'  then public.perm('acc')='edit'
    when 'pexp'  then false
    when 'vch'   then false
    when 'pledge' then public.perm('acc')='edit' or public.perm('donor')='edit'
    when 'roles' then public.my_role()='super'
    when 'log'   then public.my_role() is not null
    else public.perm(c)='edit' end $$;

drop policy if exists docs_select on public.docs;
create policy docs_select on public.docs for select to authenticated using (public.can_view(coll));
drop policy if exists docs_insert on public.docs;
-- donor managers (module 'donor') may edit people records of type donor
create policy docs_insert on public.docs for insert to authenticated with check (public.can_edit(coll) or (coll='ppl' and data->>'type'='donor' and public.perm('donor')='edit'));
drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated using (public.can_edit(coll) or (coll='ppl' and data->>'type'='donor' and public.perm('donor')='edit'))
  with check (public.can_edit(coll) or (coll='ppl' and data->>'type'='donor' and public.perm('donor')='edit'));
drop policy if exists docs_delete on public.docs;
-- শিক্ষাবন্ধু and কর্জে হাসানা records (approvals, money), projects, programmes and programme years can only be deleted by the System Admin;
-- v12: transactions also by the accountant (module 'acc' = edit)
create policy docs_delete on public.docs for delete to authenticated using (public.can_edit(coll) and coll<>'log' and (coll not in ('edu','qh','proj','prog','ed') or public.my_role()='super'));

drop policy if exists prof_select on public.profiles;
create policy prof_select on public.profiles for select to authenticated using (user_id=auth.uid() or public.my_role()='super');
drop policy if exists prof_write on public.profiles;
create policy prof_write on public.profiles for all    to authenticated using (public.my_role()='super') with check (public.my_role()='super');

-- ---------- approval rules for শিক্ষাবন্ধু (edu) and কর্জে হাসানা (qh) ----------
-- approval level of the logged-in user: 'super', 'trustee', 'core' or null (roles.data.lvl)
create or replace function public.my_lvl() returns text language sql stable security definer set search_path=public as $$
  select case when p.role='super' then 'super' else (select r.data->>'lvl' from public.docs r where r.coll='roles' and r.id=p.role) end
  from public.profiles p where p.user_id=auth.uid() and p.active $$;
create or replace function public.my_pid() returns text language sql stable security definer set search_path=public as $$
  select nullif(pid,'') from public.profiles where user_id=auth.uid() and active $$;
-- v7: who may receive a cash donation: a trustee or a core volunteer
create or replace function public.is_receiver(p_pid text) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.docs where coll='ppl' and id=p_pid and (data->>'type'='trustee' or (data->>'type'='vol' and coalesce((data->>'core')::boolean,false)))) $$;
-- status changes: rec = core volunteer or trustee; gok (guarantor accepts) = the guarantor core volunteer themself;
-- approved / disb = trustee; closed = core or trustee; a qh loan needs the guarantor's gok first. System Admin may do anything.
create or replace function public.guard_approval() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb; n text:=new.data->>'st'; l text;
begin
  if auth.uid() is null or new.coll not in ('edu','qh','vol','tx') then return new; end if;   -- SQL editor / public RPC inserts
  if tg_op='UPDATE' then o:=old.data; else select data into o from public.docs where coll=new.coll and id=new.id; end if; -- saves are upserts
  l:=coalesce(public.my_lvl(),'');
  if new.coll='qh' and (coalesce(nullif(new.data#>>'{plan,days}',''),'0')::numeric>60 or coalesce(nullif(new.data#>>'{loan,days}',''),'0')::numeric>60) then raise exception 'invalid: repayment term is at most 60 days'; end if;
  -- v9: at most 4 instalments
  if new.coll='qh' and (coalesce(nullif(new.data#>>'{plan,n}',''),'0')::numeric>4 or coalesce(nullif(new.data#>>'{loan,n}',''),'0')::numeric>4) then raise exception 'invalid: at most 4 instalments'; end if;
  if l='super' then return new; end if;
  -- v7 cash donations: held by a trustee / core volunteer receiver; they become 'ok' (counted) only through confirm_cash_deposit
  if new.coll='tx' then
    if new.data->>'kind'='in' and new.data->>'ctype' in ('don','fee','third') and new.data->>'method'='cash' then
      if n='held' and not public.is_receiver(new.data->>'rcv') then raise exception 'invalid: a cash donation needs a trustee or core volunteer as receiver'; end if;
      if n='ok' and coalesce(current_setting('au.cashdep',true),'')<>'1'
         and not (o is not null and o->>'st'='ok' and o->>'kind'='in' and o->>'ctype' in ('don','fee','third') and o->>'method'='cash') then
        raise exception 'not allowed: cash is counted only after its receiver confirms the bank deposit'; end if;
    end if;
    return new;
  end if;
  -- volunteer: final approval only by a trustee whose role has 'vol' = edit (or the System Admin above)
  if new.coll='vol' then
    if n is distinct from (o->>'st') and n='approved' and not (l='trustee' and public.perm('vol')='edit') then raise exception 'not allowed: final volunteer approval needs the System Admin or a permitted trustee'; end if;
    return new;
  end if;
  if new.coll='qh' and o is not null and (new.data->'loan') is distinct from (o->'loan') and l<>'trustee' then raise exception 'not allowed: only a trustee can set the loan terms'; end if;
  -- v8: after disbursement only the System Admin (returned above) may change the loan terms
  if new.coll='qh' and o is not null and (new.data->'loan') is distinct from (o->'loan') and o->>'st' in ('disb','closed') then raise exception 'not allowed: after disbursement only the System Admin can change the loan terms'; end if;
  -- v8: a repayment plan (requested by the volunteer) and the loan terms (trustee) are at most 60 days
  if new.coll='qh' and (coalesce(nullif(new.data#>>'{plan,days}',''),'0')::numeric>60 or coalesce(nullif(new.data#>>'{loan,days}',''),'0')::numeric>60) then raise exception 'invalid: repayment term is at most 60 days'; end if;
  if n is not distinct from (o->>'st') then return new; end if;
  if n='rec' and l not in ('core','trustee') then raise exception 'not allowed: recommendation needs a core volunteer or trustee'; end if;
  if n in ('approved','disb') and l<>'trustee' then raise exception 'not allowed: final approval needs a trustee'; end if;
  if n='closed' and l not in ('core','trustee') then raise exception 'not allowed'; end if;
  if new.coll='qh' and n='gok' and not (l='core' and public.my_pid() is not null and public.my_pid()=new.data->>'gid') then raise exception 'not allowed: only the guarantor core volunteer can accept'; end if;
  if new.coll='qh' and n in ('rec','approved','disb','closed') and not (coalesce(new.data->'hist','[]'::jsonb) @> '[{"st":"gok"}]'::jsonb) then raise exception 'not eligible: the guarantor core volunteer has not accepted'; end if;
  return new;
end $$;
revoke execute on function public.is_receiver(text) from public, anon;
grant execute on function public.is_receiver(text) to authenticated;
drop trigger if exists docs_guard_approval on public.docs;
create trigger docs_guard_approval before insert or update on public.docs for each row execute function public.guard_approval();

-- deleting an application also deletes its birth certificate / ID picture (coll 'bc', same id), which nobody can delete by hand
create or replace function public.drop_certificate() returns trigger language plpgsql security definer set search_path=public as $$
begin delete from public.docs where coll='bc' and id=old.id; return null; end $$;
revoke execute on function public.drop_certificate() from public, anon, authenticated;
drop trigger if exists docs_drop_certificate on public.docs;
create trigger docs_drop_certificate after delete on public.docs for each row when (old.coll in ('apps','edu','qh')) execute function public.drop_certificate();

-- ---------- internal helpers (NOT callable by the public) ----------
create or replace function public.ed_prefix(p_ed text) returns text language sql stable security definer set search_path=public as $$
  select coalesce(nullif(e.data->>'nop',''), coalesce(p.data->>'prefix','AU')||right(e.data->>'year',2))
  from docs e left join docs p on p.coll='prog' and p.id=e.data->>'prog' where e.coll='ed' and e.id=p_ed $$;

create or replace function public.ed_closed(e jsonb) returns boolean language sql stable as $$
  select e is null or not coalesce((e->>'open')::boolean,false)
    or (nullif(e->>'end','')   is not null and now() > ((e->>'end')||'T23:59:59+06')::timestamptz)
    or (nullif(e->>'start','') is not null and now() < ((e->>'start')||'T00:00:00+06')::timestamptz) $$;

-- ranking of one edition (approved applications only): rank by marks (ties share a rank) and grade from ed.ct counts
create or replace function public.ed_rank(p_ed text) returns table(d jsonb, m numeric, rk bigint, g text) language sql stable security definer set search_path=public as $$
  with c as (select coalesce((data#>>'{ct,gold}')::int,0) ga, coalesce((data#>>'{ct,g1}')::int,0) gb,
                    coalesce((data#>>'{ct,g2}')::int,0) gc, coalesce((data#>>'{ct,g3}')::int,0) gd from docs where coll='ed' and id=p_ed),
       r as (select x.data d, (x.data->>'marks')::numeric m, rank() over(order by (x.data->>'marks')::numeric desc) rk
             from docs x where x.coll='apps' and coalesce(x.data->>'ed','primary-2026')=p_ed
               and x.data->>'st'='approved' and coalesce(x.data->>'roll','')<>'' and coalesce(x.data->>'marks','')<>'')
  select r.d, r.m, r.rk, case when r.rk<=c.ga then 'gold' when r.rk<=c.ga+c.gb then 'g1'
         when r.rk<=c.ga+c.gb+c.gc then 'g2' when r.rk<=c.ga+c.gb+c.gc+c.gd then 'g3' end
  from r cross join c $$;

-- ed_rank returns whole application rows: only the SECURITY DEFINER RPCs below may use it
revoke execute on function public.ed_prefix(text), public.ed_closed(jsonb), public.ed_rank(text) from public, anon, authenticated;
revoke execute on function public.guard_approval() from public, anon, authenticated;

-- ---------- public RPC functions (anon may call; they expose only what is safe) ----------
create or replace function public.public_content() returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'set',  coalesce((select data - 'acc' from docs where coll='set'  and id='main'),'{}'::jsonb),
    'home', coalesce((select data from docs where coll='home' and id='main'),'{}'::jsonb),
    'prog', coalesce((select jsonb_agg(data order by coalesce(nullif(data->>'order','')::numeric,0)) from docs where coll='prog' and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'ed',   coalesce((select jsonb_agg(e.data - 'seq' order by e.id) from docs e join docs p on p.coll='prog' and p.id=e.data->>'prog'
                      where e.coll='ed' and coalesce((e.data->>'show')::boolean,true) and coalesce((p.data->>'show')::boolean,true)),'[]'::jsonb),
    -- projects without budgets, leader and donor-only updates
    'proj', coalesce((select jsonb_agg((data - 'budget' - 'seq' - 'benef' - 'leader') || jsonb_build_object('updates',coalesce((select jsonb_agg(u) from jsonb_array_elements(coalesce(data->'updates','[]'::jsonb)) u where coalesce(u->>'aud','public')<>'donor'),'[]'::jsonb))
              order by coalesce(nullif(data->>'order','')::numeric,0), id) from docs where coll='proj' and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'ppl',  coalesce((select jsonb_agg(data - 'msince' order by coalesce(nullif(data->>'order','')::numeric,0), id) from docs where coll='ppl'  and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'cm',   coalesce((select jsonb_agg(data order by id) from docs where coll='cm'   and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'news', coalesce((select jsonb_agg(data order by id) from docs where coll='news' and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'spn',  coalesce((select jsonb_agg(data order by id) from docs where coll='spn'  and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    -- v10 আলোকবর্তিকা: stories and award winners (public)
    'alok', coalesce((select jsonb_agg(data order by coalesce(nullif(data->>'order','')::numeric,0), id) from docs where coll='alok' and coalesce((data->>'show')::boolean,true)),'[]'::jsonb),
    'sbs',  coalesce((select jsonb_agg(jsonb_build_object('year',y,'n',n,'amt',amt) order by y desc) from (
               select d.data->>'year' y, count(*) n, sum(x.paid) amt
               from docs d cross join lateral (select coalesce(sum(coalesce((p->>'a')::numeric,0)),0) paid from jsonb_array_elements(coalesce(d.data->'pays','[]'::jsonb)) p) x
               where d.coll='edu' and d.data->>'st'='approved' group by 1) s),'[]'::jsonb)) $$;

create or replace function public.submit_application(kind text, payload jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare e jsonb; pr jsonb; n text; pre text; seqn int; did text; d jsonb; bc text; ed text:=coalesce(payload->>'ed','');
begin
  if length(payload::text)>900000 then raise exception 'invalid'; end if;
  -- photo and document must be real picture data: they are shown as images in the admin panel
  if coalesce(payload->>'photo','')<>'' and payload->>'photo' !~ '^data:image/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$' then raise exception 'invalid'; end if;
  if coalesce(payload->>'bc','') not in ('','PDF') and payload->>'bc' !~ '^data:image/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$' then raise exception 'invalid'; end if;
  if kind in ('scholar','edu') then
    select data into e from docs where coll='ed' and id=ed;
    select data into pr from docs where coll='prog' and id=e->>'prog';
    if e is null or pr is null or public.ed_closed(e) or (pr->>'type') <> (case kind when 'scholar' then 'exam' else 'support' end) then raise exception 'closed'; end if;
    if coalesce(payload->>'name','')='' or (payload->>'mobile') !~ '^01[0-9]{9}$' or coalesce(payload->>'photo','')='' then raise exception 'invalid'; end if;
    if kind='scholar' and coalesce(payload->>'father','')='' then raise exception 'invalid'; end if;
    if kind='edu' and coalesce(payload->>'reason','')='' then raise exception 'invalid'; end if;
    if exists(select 1 from docs where coll=(case kind when 'scholar' then 'apps' else 'edu' end) and data->>'ed'=ed
              and data->>'name'=payload->>'name' and data->>'dob'=payload->>'dob' and data->>'mobile'=payload->>'mobile') then raise exception 'duplicate'; end if;
    -- application number: prefix + next free number in this edition (serialised per edition)
    perform pg_advisory_xact_lock(hashtext('no:'||ed));
    pre:=public.ed_prefix(ed);
    select coalesce(max((split_part(data->>'no','-',2))::int),0)+1 into seqn from docs
      where coll in ('apps','edu') and data->>'no' like pre||'-%' and split_part(data->>'no','-',2) ~ '^[0-9]+$';
    n:=pre||'-'||lpad(seqn::text,4,'0'); did:=gen_random_uuid()::text; bc:=coalesce(payload->>'bc','');
    if kind='scholar' then
      d:=jsonb_strip_nulls(jsonb_build_object('id',did,'no',n,'ed',ed,'prog',e->>'prog','year',(e->>'year')::int,'st','pending','at',(extract(epoch from now())*1000)::bigint,'hasbc',bc<>'',
        'pubok',coalesce((payload->>'pubok')::boolean,false),'pubr',coalesce((payload->>'pubok')::boolean,false),
        'name',left(payload->>'name',120),'father',left(payload->>'father',120),'mother',left(payload->>'mother',120),'dob',left(payload->>'dob',20),'cls',left(payload->>'cls',30),
        'school',left(payload->>'school',200),'village',left(payload->>'village',120),'mobile',payload->>'mobile','hm',left(payload->>'hm',120),'hmp',left(payload->>'hmp',20),'photo',payload->>'photo'));
      insert into docs(coll,id,data) values('apps',did,d);
    else
      d:=jsonb_strip_nulls(jsonb_build_object('id',did,'no',n,'ed',ed,'prog',e->>'prog','year',(e->>'year')::int,'st','new','at',(extract(epoch from now())*1000)::bigint,'hasbc',bc<>'',
        'hist','[]'::jsonb,'pays','[]'::jsonb,
        'name',left(payload->>'name',120),'cls',left(payload->>'cls',30),'school',left(payload->>'school',200),'dob',left(payload->>'dob',20),
        'father',left(payload->>'father',120),'mother',left(payload->>'mother',120),'guardian',left(payload->>'guardian',120),'gjob',left(payload->>'gjob',120),
        'income',left(payload->>'income',20),'members',left(payload->>'members',10),'village',left(payload->>'village',200),'mobile',payload->>'mobile',
        'type',left(payload->>'type',120),'reason',left(payload->>'reason',2000),'lastres',left(payload->>'lastres',200),'photo',payload->>'photo'));
      insert into docs(coll,id,data) values('edu',did,d);
    end if;
    if bc<>'' then insert into docs(coll,id,data) values('bc',did,jsonb_build_object('img',bc)); end if;
    return jsonb_build_object('no',n,'at',d->'at');
  elsif kind='qard' then
    -- কর্জে হাসানা: only inside the project's application window; a core volunteer must be named as guarantor
    select data into pr from docs where coll='proj' and id='qard';
    if pr is null or not coalesce((pr->>'show')::boolean,true) or coalesce(pr->>'appStart','')='' or (now() at time zone 'Asia/Dhaka')::date < (pr->>'appStart')::date
       or (coalesce(pr->>'appEnd','')<>'' and (now() at time zone 'Asia/Dhaka')::date > (pr->>'appEnd')::date) then raise exception 'closed'; end if;
    -- v9: applicant photo optional; NID or birth-registration number AND a picture of that document (bc) required; family members optional
    if coalesce(payload->>'name','')='' or (payload->>'mobile') !~ '^01[0-9]{9}$' or coalesce(payload->>'nid','') !~ '^[0-9]{10,17}$'
       or coalesce(payload->>'idtype','nid') not in ('nid','brn') or coalesce(payload->>'bc','') !~ '^data:image/'
       or coalesce(payload->>'amount','') !~ '^[0-9]{1,7}$' or coalesce(payload->>'ptype','') not in ('inst','once') or coalesce(payload->>'days','') !~ '^[0-9]{1,2}$'
       or coalesce(payload->>'purpose','')='' then raise exception 'invalid'; end if;
    if (payload->>'amount')::int<=0 or (payload->>'amount')::int>coalesce((pr->>'qmax')::int,20000) then raise exception 'invalid'; end if;
    -- v8 repayment request: instalments or one-off, term in days, never more than 60 days
    if (payload->>'days')::int<1 or (payload->>'days')::int>least(60,coalesce(nullif(pr->>'qdays','')::int,60)) then raise exception 'invalid'; end if;
    select data into e from docs where coll='ppl' and id=payload->>'gid' and data->>'type'='vol' and coalesce((data->>'core')::boolean,false);
    if e is null then raise exception 'invalid'; end if;
    if exists(select 1 from docs where coll='qh' and data->>'nid'=payload->>'nid' and coalesce(data->>'st','') not in ('closed','rejected')) then raise exception 'duplicate'; end if;
    perform pg_advisory_xact_lock(hashtext('no:qh'));
    pre:='QH'||to_char(now() at time zone 'Asia/Dhaka','YY');
    select coalesce(max((split_part(data->>'no','-',2))::int),0)+1 into seqn from docs where coll='qh' and data->>'no' like pre||'-%' and split_part(data->>'no','-',2) ~ '^[0-9]+$';
    n:=pre||'-'||lpad(seqn::text,4,'0'); did:=gen_random_uuid()::text; bc:=coalesce(payload->>'bc','');
    d:=jsonb_strip_nulls(jsonb_build_object('id',did,'no',n,'st','new','at',(extract(epoch from now())*1000)::bigint,'hasbc',bc<>'','hist','[]'::jsonb,'pays','[]'::jsonb,'cmts','[]'::jsonb,
      'name',left(payload->>'name',120),'father',left(payload->>'father',120),'dob',left(payload->>'dob',20),'nid',payload->>'nid','mobile',payload->>'mobile',
      'village',left(payload->>'village',200),'job',left(payload->>'job',120),'income',left(payload->>'income',20),'members',left(payload->>'members',10),'occ',left(payload->>'occ',120),
      'amount',(payload->>'amount')::int,'ask',jsonb_build_object('type',payload->>'ptype','days',(payload->>'days')::int,'n',case when payload->>'ptype'='once' then 1 when coalesce(payload->>'n','') ~ '^[0-9]{1,2}$' then least(greatest((payload->>'n')::int,2),4) else 2 end),'idtype',coalesce(payload->>'idtype','nid'),
      'purpose',left(payload->>'purpose',2000),'gid',payload->>'gid','gname',e->>'name','photo',coalesce(payload->>'photo','')));
    insert into docs(coll,id,data) values('qh',did,d);
    if bc<>'' then insert into docs(coll,id,data) values('bc',did,jsonb_build_object('img',bc)); end if;
    return jsonb_build_object('no',n,'at',d->'at');
  elsif kind='vol' then
    if coalesce(payload->>'name','')='' or (payload->>'mobile') !~ '^01[0-9]{9}$' then raise exception 'invalid'; end if;
    did:=gen_random_uuid()::text;
    if length(coalesce(payload->>'photo',''))>300000 then raise exception 'invalid'; end if;
    d:=jsonb_strip_nulls(jsonb_build_object('id',did,'st','new','hist','[]'::jsonb,'at',(extract(epoch from now())*1000)::bigint,
      'name',left(payload->>'name',120),'mobile',payload->>'mobile','addr',left(payload->>'addr',200),'skill',left(payload->>'skill',200),'job',left(payload->>'job',60),
      'note',left(payload->>'note',2000),'photo',nullif(payload->>'photo','')));
    insert into docs(coll,id,data) values('vol',did,d);
    return jsonb_build_object('no',did);
  end if;
  raise exception 'invalid';
end $$;

create or replace function public.get_application(p_no text, p_mobile text) returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_strip_nulls(jsonb_build_object('no',data->>'no','ed',coalesce(data->>'ed','primary-2026'),'prog',coalesce(data->>'prog','primary'),'year',coalesce(data->'year','2026'::jsonb),
    'name',data->>'name','father',data->>'father','mother',data->>'mother','dob',data->>'dob','cls',data->>'cls',
    'school',data->>'school','village',data->>'village','mobile',data->>'mobile','hm',data->>'hm','hmp',data->>'hmp','photo',data->>'photo','hasbc',data->'hasbc','st',data->>'st','at',data->'at',
    'roll',case when data->>'st'='approved' then data->>'roll' end,'vt',case when data->>'st'='approved' and data ? 'roll' then data->>'vt' end))
  from docs where coll='apps' and upper(data->>'no')=upper(trim(p_no)) and data->>'mobile'=trim(p_mobile) limit 1 $$;

create or replace function public.get_support_status(p_no text, p_mobile text) returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_strip_nulls(jsonb_build_object('no',data->>'no','ed',data->>'ed','year',data->'year','name',data->>'name','cls',data->>'cls','school',data->>'school',
    'type',data->>'type','st',data->>'st','at',data->'at','pnote',data->>'pnote','sup',case when data->>'st'='approved' then data->'sup' end))
  from docs where coll='edu' and upper(data->>'no')=upper(trim(p_no)) and data->>'mobile'=trim(p_mobile) limit 1 $$;

create or replace function public.get_result_ed(p_ed text, p_roll text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e jsonb; res jsonb;
begin
  select data into e from docs where coll='ed' and id=p_ed;
  if e is null then return null; end if;
  if not coalesce((e->>'pub')::boolean,false) then return jsonb_build_object('hidden',true); end if;
  -- v11: the student's photo only with consent (pubok: the consent tick, staff can withdraw it; pubr: the consent also covers the result page, without it only winners)
  select jsonb_build_object('photo',case when coalesce((d->>'pubok')::boolean,false) and (coalesce((d->>'pubr')::boolean,false) or g is not null) and length(coalesce(d->>'photo',''))>200 then d->>'photo' else '' end,
         'name',d->>'name','roll',d->>'roll','school',d->>'school','cls',d->>'cls','marks',m,'rank',rk,'grade',g,
         'total',coalesce(e->'total','100'::jsonb),'ed',p_ed,'year',e->'year','prog',e->>'prog')
    into res from public.ed_rank(p_ed) where d->>'roll'=trim(p_roll) limit 1;
  return res;
end $$;

create or replace function public.get_certificate(p_ed text, p_roll text, p_mobile text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e jsonb; res jsonb;
begin
  select data into e from docs where coll='ed' and id=p_ed;
  if e is null then return null; end if;
  if not coalesce((e->>'pub')::boolean,false) then return jsonb_build_object('hidden',true); end if;
  select jsonb_strip_nulls(jsonb_build_object('name',d->>'name','father',d->>'father','roll',d->>'roll','school',d->>'school','cls',d->>'cls','photo',d->>'photo',
         'marks',m,'rank',rk,'grade',g,'total',coalesce(e->'total','100'::jsonb),'ed',p_ed,'year',e->'year','prog',e->>'prog',
         'certNo',public.ed_prefix(p_ed)||'-C'||(d->>'roll'),'vt',d->>'vt'))
    into res from public.ed_rank(p_ed) where d->>'roll'=trim(p_roll) and d->>'mobile'=trim(p_mobile) limit 1;
  return res;
end $$;

create or replace function public.verify_roll(p_roll text, p_key text) returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('name',a.data->>'name','roll',a.data->>'roll','cls',a.data->>'cls','school',a.data->>'school','photo',a.data->>'photo',
    'center',e.data->>'center','exam',e.data->>'exam','ed',e.id,'year',e.data->'year','prog',e.data->>'prog')
  from docs a left join docs e on e.coll='ed' and e.id=coalesce(a.data->>'ed','primary-2026')
  where a.coll='apps' and a.data->>'roll'=trim(p_roll) and a.data->>'st'='approved' and coalesce(a.data->>'vt','')<>'' and a.data->>'vt'=trim(p_key) limit 1 $$;

create or replace function public.verify_certificate(p_ed text, p_roll text, p_key text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e jsonb; res jsonb;
begin
  select data into e from docs where coll='ed' and id=p_ed;
  if e is null or not coalesce((e->>'pub')::boolean,false) or coalesce(trim(p_key),'')='' then return null; end if;
  select jsonb_build_object('name',d->>'name','roll',d->>'roll','school',d->>'school','cls',d->>'cls','marks',m,'rank',rk,'grade',g,
         'total',coalesce(e->'total','100'::jsonb),'ed',p_ed,'year',e->'year','prog',e->>'prog','certNo',public.ed_prefix(p_ed)||'-C'||(d->>'roll'))
    into res from public.ed_rank(p_ed) where d->>'roll'=trim(p_roll) and d->>'vt'=trim(p_key) limit 1;
  return res;
end $$;

create or replace function public.get_success_list(p_ed text) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e jsonb;
begin
  select data into e from docs where coll='ed' and id=p_ed;
  if e is null then return null; end if;
  if not coalesce((e->>'pub')::boolean,false) or not coalesce((e->>'slist')::boolean,false) then return jsonb_build_object('hidden',true); end if;
  return jsonb_build_object('total',coalesce(e->'total','100'::jsonb),'list',coalesce((
    select jsonb_agg(jsonb_build_object('name',d->>'name','school',d->>'school','cls',d->>'cls','roll',d->>'roll','marks',m,'rank',rk,'grade',g,
           'photo',case when coalesce((d->>'pubok')::boolean,false) and length(coalesce(d->>'photo',''))>200 then d->>'photo' else '' end) order by rk, d->>'name')
    from public.ed_rank(p_ed) where g is not null and not coalesce((d->>'hide')::boolean,false)),'[]'::jsonb));
end $$;

drop function if exists public.get_result(text);
-- কর্জে হাসানা status for the applicant: status, guarantor, loan terms and payments (dates/amounts only)
create or replace function public.get_qard_status(p_no text, p_mobile text) returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_strip_nulls(jsonb_build_object('no',data->>'no','name',data->>'name','at',data->'at','occ',data->>'occ','amount',data->'amount','st',data->>'st',
    'gname',data->>'gname','pnote',data->>'pnote','ask',data->'ask',
    'loan',case when data->>'st' in ('approved','disb','closed') then data->'loan' end,
    'pays',case when data->>'st' in ('disb','closed') then (select coalesce(jsonb_agg(jsonb_build_object('d',p->>'d','a',p->'a')),'[]'::jsonb) from jsonb_array_elements(coalesce(data->'pays','[]'::jsonb)) p) end))
  from docs where coll='qh' and upper(data->>'no')=upper(trim(p_no)) and data->>'mobile'=trim(p_mobile) limit 1 $$;

grant execute on function public.public_content(), public.submit_application(text,jsonb), public.get_application(text,text), public.get_support_status(text,text),
  public.get_result_ed(text,text), public.get_certificate(text,text,text), public.verify_roll(text,text), public.verify_certificate(text,text,text),
  public.get_success_list(text), public.get_qard_status(text,text) to anon, authenticated;

-- =====================================================================
-- portal for donors and staff with a linked person (authenticated users only)
-- =====================================================================
create or replace function public.my_uid() returns text language sql stable security definer set search_path=public as $$
  select uid from public.profiles where user_id=auth.uid() and active $$;

create or replace function public.my_portal() returns jsonb language plpgsql stable security definer set search_path=public as $$
declare me jsonb; mypid text:=public.my_pid(); u text:=public.my_uid(); acc jsonb;
begin
  if u is null then raise exception 'login'; end if;
  if mypid is not null then select data into me from docs where coll='ppl' and id=mypid; end if;
  select coalesce(data->'acc','{}'::jsonb) into acc from docs where coll='set' and id='main';
  return jsonb_build_object(
    'me', case when me is null then null else jsonb_build_object('id',me->>'id','name',me->>'name','type',me->>'type','dkind',coalesce(me->>'dkind',''),'role',coalesce(me->>'role',''),
          'img',coalesce(me->>'img',''),'core',coalesce((me->>'core')::boolean,false)) end,
    'tx', coalesce((select jsonb_agg(jsonb_build_object('id',t.data->>'id','no',t.data->>'no','d',t.data->>'d','kind',t.data->>'kind','pledge',coalesce(t.data->>'pledge',''),'ctype',t.data->>'ctype',
          'cat',t.data->>'cat','amount',t.data->'amount','proj',t.data->>'proj','party',coalesce(t.data->>'party',''),'method',t.data->>'method','ref',coalesce(t.data->>'ref',''),'st',t.data->>'st',
          'note',coalesce(t.data->>'note',''),'at',t.data->'at','rcv',coalesce(t.data->>'rcv',''),'rname',coalesce(t.data->>'rname',''),'pname',coalesce(t.data->>'pname',''),'dep',t.data->'dep') order by t.data->>'d' desc)
          from docs t where t.coll='tx' and ((mypid is not null and t.data->>'pid'=mypid) or t.data->>'by'=u)),'[]'::jsonb),
    'pledges', coalesce((select jsonb_agg(p.data) from docs p where p.coll='pledge' and mypid is not null and p.data->>'pid'=mypid),'[]'::jsonb),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.data->>'title','cat',p.data->>'cat','status',p.data->>'status','desc',p.data->>'desc','img',coalesce(p.data->>'img',''),
          'progress',coalesce(p.data->'progress','0'::jsonb),'updates',coalesce(p.data->'updates','[]'::jsonb),'videos',coalesce(p.data->'videos','[]'::jsonb),'budget',coalesce(p.data->'budget','[]'::jsonb),'goal',coalesce(p.data->'goal','0'::jsonb),
          'inc',(select coalesce(sum((t.data->>'amount')::numeric),0) from docs t where t.coll='tx' and t.data->>'st'='ok' and t.data->>'kind'='in'  and t.data->>'proj'=p.id),
          'exp',(select coalesce(sum((t.data->>'amount')::numeric),0) from docs t where t.coll='tx' and t.data->>'st'='ok' and t.data->>'kind'='out' and t.data->>'proj'=p.id),
          'heads',(select coalesce(jsonb_object_agg(h,s),'{}'::jsonb) from (select coalesce(nullif(t.data->>'head',''),'অন্যান্য') h, sum((t.data->>'amount')::numeric) s from docs t
                   where t.coll='tx' and t.data->>'st'='ok' and t.data->>'kind'='out' and t.data->>'proj'=p.id group by 1) x))
          order by coalesce(nullif(p.data->>'order','')::numeric,0))
          from docs p where p.coll='proj' and coalesce((p.data->>'show')::boolean,true)
           and (me is null or me->>'type'<>'donor' or coalesce(me->>'scope','all')<>'list' or coalesce(me->'projs','[]'::jsonb) ? p.id)),'[]'::jsonb),
    'acc', jsonb_build_object('payinfo',acc->'payinfo'),
    'receivers', coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.data->>'name','role',coalesce(r.data->>'role',''),'type',r.data->>'type') order by coalesce(nullif(r.data->>'order','')::numeric,0))
          from docs r where r.coll='ppl' and (r.data->>'type'='trustee' or (r.data->>'type'='vol' and coalesce((r.data->>'core')::boolean,false)))),'[]'::jsonb),
    -- cash this user received (as a trustee / core volunteer) and still has to deposit, and the bank accounts to deposit into
    'held', case when mypid is not null and public.is_receiver(mypid) then coalesce((select jsonb_agg(jsonb_build_object('id',t.data->>'id','no',t.data->>'no','d',t.data->>'d','kind','in','ctype',t.data->>'ctype',
          'cat',t.data->>'cat','amount',t.data->'amount','proj',t.data->>'proj','party',coalesce(t.data->>'party',''),'method','cash','st','held','pid',coalesce(t.data->>'pid',''),'pname',coalesce(t.data->>'pname',''),
          'rcv',t.data->>'rcv','rname',coalesce(t.data->>'rname',''),'note',coalesce(t.data->>'note',''),'at',t.data->'at') order by t.data->>'d')
          from docs t where t.coll='tx' and t.data->>'st'='held' and t.data->>'rcv'=mypid),'[]'::jsonb) else '[]'::jsonb end,
    'banks', case when mypid is not null and public.is_receiver(mypid) then coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.data->>'name'))
          from docs a where a.coll='acct' and a.data->>'kind'='bank' and coalesce((a.data->>'on')::boolean,true)),'[]'::jsonb) else '[]'::jsonb end);
end $$;

-- a donation / member donation (voluntary, trustees / volunteers / advisers / directors) / third-party donation: 'pending' until the treasurer confirms it;
-- paid in CASH: names its receiver (trustee / core volunteer) and is 'held' until that receiver confirms the bank deposit (confirm_cash_deposit)
create or replace function public.submit_contribution(p jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare u text:=public.my_uid(); mypid text:=public.my_pid(); me jsonb; ct text:=coalesce(p->>'ctype',''); a int; pre text; seqn int; n text; did text; d jsonb;
  mth text:=case when p->>'method' in ('cash','bank','bkash','nagad','rocket','cheque') then p->>'method' else 'cash' end; rc jsonb;
begin
  if u is null then raise exception 'login'; end if;
  if mypid is not null then select data into me from docs where coll='ppl' and id=mypid; end if;
  if ct not in ('don','fee','third') or coalesce(p->>'amount','') !~ '^[0-9]{1,8}(\.[0-9]+)?$' then raise exception 'invalid'; end if;
  a:=round((p->>'amount')::numeric);
  if a<=0 or (ct='third' and coalesce(trim(p->>'party'),'')='') or (ct='fee' and coalesce(me->>'type','') not in ('trustee','vol','advisor','director')) then raise exception 'invalid'; end if;
  if coalesce(p->>'proj','')<>'' and not exists(select 1 from docs where coll='proj' and id=p->>'proj') then raise exception 'invalid'; end if;
  if coalesce(p->>'pledge','')<>'' and not exists(select 1 from docs where coll='pledge' and id=p->>'pledge' and data->>'pid'=mypid) then raise exception 'invalid'; end if;
  if mth='cash' then
    if not public.is_receiver(coalesce(p->>'rcv','')) then raise exception 'receiver'; end if;
    select data into rc from docs where coll='ppl' and id=p->>'rcv';
  end if;
  perform pg_advisory_xact_lock(hashtext('no:tx'));
  pre:='TX'||to_char(now() at time zone 'Asia/Dhaka','YY');
  select coalesce(max((split_part(data->>'no','-',2))::int),0)+1 into seqn from docs where coll='tx' and data->>'no' like pre||'-%' and split_part(data->>'no','-',2) ~ '^[0-9]+$';
  n:=pre||'-'||lpad(seqn::text,4,'0'); did:=gen_random_uuid()::text;
  d:=jsonb_build_object('id',did,'no',n,'d',case when coalesce(p->>'d','') ~ '^\d{4}-\d\d-\d\d$' then p->>'d' else to_char(now() at time zone 'Asia/Dhaka','YYYY-MM-DD') end,
    'kind','in','ctype',ct,'cat',case ct when 'don' then 'অনুদান' when 'fee' then 'সদস্য অনুদান' else 'তৃতীয় পক্ষের অনুদান' end,'amount',a,
    'proj',case when ct='fee' then '' else coalesce(p->>'proj','') end,'pid',coalesce(mypid,''),'pname',coalesce(me->>'name',(select name from profiles where user_id=auth.uid())),
    'party',case when ct='third' then left(trim(p->>'party'),200) else '' end,
    'method',mth,
    'ref',left(coalesce(trim(p->>'ref'),''),80),'note',left(coalesce(trim(p->>'note'),''),500),'pledge',coalesce(p->>'pledge',''),'acc','','st',case when mth='cash' then 'held' else 'pending' end,'by',u,
    'at',(extract(epoch from now())*1000)::bigint);
  if mth='cash' then d:=d||jsonb_build_object('rcv',rc->>'id','rname',rc->>'name'); end if;
  insert into docs(coll,id,data) values('tx',did,d);
  return d;
end $$;

-- a donor creates or changes their own pledge
create or replace function public.save_pledge(p jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare mypid text:=public.my_pid(); me jsonb; x jsonb; a int; did text;
begin
  if public.my_uid() is null or mypid is null then raise exception 'invalid'; end if;
  select data into me from docs where coll='ppl' and id=mypid; if me is null then raise exception 'invalid'; end if;
  if coalesce(p->>'amount','')<>'' and p->>'amount' !~ '^[0-9]{1,8}$' then raise exception 'invalid'; end if;
  if coalesce(p->>'id','')<>'' then
    select data into x from docs where coll='pledge' and id=p->>'id' and data->>'pid'=mypid; if x is null then raise exception 'invalid'; end if;
    if p->>'st' in ('active','paused','ended') then x:=jsonb_set(x,'{st}',to_jsonb(p->>'st')); end if;
    if coalesce((p->>'amount')::int,0)>0 then x:=jsonb_set(x,'{amount}',to_jsonb((p->>'amount')::int)); end if;
    x:=x||jsonb_build_object('upd',(extract(epoch from now())*1000)::bigint);
    update docs set data=x where coll='pledge' and id=p->>'id'; return x;
  end if;
  a:=coalesce((p->>'amount')::int,0);
  if a<=0 or coalesce(p->>'freq','') not in ('once','monthly','yearly') then raise exception 'invalid'; end if;
  if coalesce(p->>'proj','')<>'' and not exists(select 1 from docs where coll='proj' and id=p->>'proj') then raise exception 'invalid'; end if;
  did:=gen_random_uuid()::text;
  x:=jsonb_build_object('id',did,'pid',mypid,'pname',me->>'name','proj',coalesce(p->>'proj',''),'amount',a,'freq',p->>'freq',
    'start',case when coalesce(p->>'start','') ~ '^\d{4}-\d\d-\d\d$' then p->>'start' else to_char(now() at time zone 'Asia/Dhaka','YYYY-MM-DD') end,
    'st','active','note',left(coalesce(p->>'note',''),500),'at',(extract(epoch from now())*1000)::bigint,'by',public.my_uid());
  insert into docs(coll,id,data) values('pledge',did,x); return x;
end $$;

-- volunteer application decision; on final approval the volunteer is added to People (works even if the trustee cannot edit People)
create or replace function public.decide_volunteer(p_id text, p_st text, p_note text) returns jsonb language plpgsql security definer set search_path=public as $$
declare v jsonb; l text:=coalesce(public.my_lvl(),''); np jsonb:=null; ord numeric; nid text;
begin
  if public.my_uid() is null or p_st not in ('review','rec','approved','rejected') or coalesce(trim(p_note),'')='' then raise exception 'invalid'; end if;
  if not (l='super' or public.perm('vol')='edit') then raise exception 'not allowed'; end if;
  if p_st='approved' and not (l='super' or (l='trustee' and public.perm('vol')='edit')) then raise exception 'not allowed'; end if;
  select data into v from docs where coll='vol' and id=p_id for update; if v is null then raise exception 'invalid'; end if;
  v:=jsonb_set(v,'{st}',to_jsonb(p_st));
  v:=jsonb_set(v,'{hist}',coalesce(v->'hist','[]'::jsonb)||jsonb_build_array(jsonb_build_object('t',(extract(epoch from now())*1000)::bigint,'by',public.my_uid(),'st',p_st,'n',left(trim(p_note),1000))));
  if p_st='approved' and coalesce(v->>'pid','')='' then
    select coalesce(max(nullif(data->>'order','')::numeric),0)+1 into ord from docs where coll='ppl' and data->>'type'='vol';
    nid:='p'||replace(gen_random_uuid()::text,'-','');
    np:=jsonb_build_object('id',nid,'name',v->>'name','type','vol','role',case when coalesce(v->>'skill','')<>'' then 'স্বেচ্ছাসেবক · '||(v->>'skill') else 'স্বেচ্ছাসেবক' end,
      'bio',coalesce(v->>'note',''),'phone',coalesce(v->>'mobile',''),'email','','village',coalesce(v->>'addr',''),'img',coalesce(v->>'photo',''),'core',false,'order',ord,'show',true,'from',p_id);
    insert into docs(coll,id,data) values('ppl',nid,np);
    v:=jsonb_set(v,'{pid}',to_jsonb(nid));
  end if;
  update docs set data=v where coll='vol' and id=p_id;
  return jsonb_build_object('v',v,'p',np);
end $$;

-- v9: every admin-panel user can read and fill their own public profile (People), even without People permission.
-- Only these fields: name, role (title), bio, phone, email, village, img. Without a linked person a hidden one is created
-- (type from the role level) and linked; the System Admin decides whether it shows on the website.
create or replace function public.get_my_profile() returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',d.id,'type',d.data->>'type','core',coalesce((d.data->>'core')::boolean,false),'show',coalesce((d.data->>'show')::boolean,true),
    'name',coalesce(d.data->>'name',''),'role',coalesce(d.data->>'role',''),'bio',coalesce(d.data->>'bio',''),'phone',coalesce(d.data->>'phone',''),
    'email',coalesce(d.data->>'email',''),'village',coalesce(d.data->>'village',''),'img',coalesce(d.data->>'img',''))
  from public.docs d where d.coll='ppl' and d.id=public.my_pid() $$;
create or replace function public.save_my_profile(p jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare u text:=public.my_uid(); mypid text:=public.my_pid(); l text:=coalesce(public.my_lvl(),''); me jsonb; o jsonb:='{}'::jsonb; k text; nid text; ord numeric;
begin
  if u is null then raise exception 'login'; end if;
  foreach k in array array['name','role','bio','phone','email','village'] loop
    if p ? k then o:=o||jsonb_build_object(k,left(trim(coalesce(p->>k,'')),case when k='bio' then 2000 else 200 end)); end if;
  end loop;
  if p ? 'img' then
    if coalesce(p->>'img','')<>'' and (p->>'img' !~ '^(data:image/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+|https?://[^[:space:]"''<>]+|img/[^[:space:]"''<>]+)$' or length(p->>'img')>600000) then raise exception 'invalid'; end if;
    o:=o||jsonb_build_object('img',coalesce(p->>'img',''));
  end if;
  if o ? 'name' and o->>'name'='' then raise exception 'invalid'; end if;
  if mypid is not null then select data into me from docs where coll='ppl' and id=mypid; end if;
  if me is null then
    if coalesce(o->>'name','')='' then raise exception 'invalid'; end if;
    select coalesce(max(nullif(data->>'order','')::numeric),0)+1 into ord from docs where coll='ppl';
    nid:='p'||replace(gen_random_uuid()::text,'-','');
    me:=jsonb_build_object('id',nid,'name',o->>'name','type',case l when 'trustee' then 'trustee' when 'donor' then 'donor' else 'vol' end,'role','','core',l='core',
      'order',ord,'bio','','phone','','email','','village','','img','','show',false,'self',true);
    insert into docs(coll,id,data) values('ppl',nid,me);
    update profiles set pid=nid where user_id=auth.uid();
    mypid:=nid;
  end if;
  me:=me||o||jsonb_build_object('upd',(extract(epoch from now())*1000)::bigint);
  update docs set data=me where coll='ppl' and id=mypid;
  -- activity log (donors and other users without log rights cannot write it themselves)
  nid:=gen_random_uuid()::text;
  insert into docs(coll,id,data) values('log',nid,jsonb_build_object('id',nid,'t',(extract(epoch from now())*1000)::bigint,'u',u,'a','নিজের প্রোফাইল হালনাগাদ: '||coalesce(me->>'name','')));
  return me;
end $$;
-- the System Admin sets a new password for a panel or portal user; that user's open logins cannot be renewed (an open page can
-- still work for up to an hour: switch the account off to stop it at once); one's own login stays open
create or replace function public.set_user_password(p_user uuid, p_pass text) returns void language plpgsql security definer set search_path=public,extensions as $$
begin
  if coalesce(public.my_role(),'')<>'super' then raise exception 'not allowed'; end if;
  if length(coalesce(p_pass,''))<8 or octet_length(p_pass)>72 then raise exception 'invalid: password length'; end if;
  update auth.users set encrypted_password=crypt(p_pass,gen_salt('bf',10)), updated_at=now() where id=p_user and exists(select 1 from public.profiles where user_id=p_user);
  if not found then raise exception 'invalid: unknown user'; end if;
  if p_user<>auth.uid() then delete from auth.sessions where user_id=p_user; end if;
end $$;
revoke execute on function public.set_user_password(uuid,text) from public, anon;
grant execute on function public.set_user_password(uuid,text) to authenticated;

revoke execute on function public.get_my_profile(), public.save_my_profile(jsonb) from public, anon;
grant execute on function public.get_my_profile(), public.save_my_profile(jsonb) to authenticated;

-- v7: the receiver (or the System Admin) confirms that held cash donations were deposited to a bank account; only then are they counted
create or replace function public.confirm_cash_deposit(p_ids text[], p_acc text, p_d text, p_ref text) returns jsonb language plpgsql security definer set search_path=public as $$
declare l text:=coalesce(public.my_lvl(),''); mypid text:=public.my_pid(); t jsonb; i text; res jsonb:='[]'::jsonb; dep jsonb;
begin
  if public.my_uid() is null or p_ids is null or cardinality(p_ids)=0 or cardinality(p_ids)>500 then raise exception 'invalid'; end if;
  if not exists(select 1 from docs where coll='acct' and id=p_acc and data->>'kind'='bank' and coalesce((data->>'on')::boolean,true)) then raise exception 'invalid'; end if;
  dep:=jsonb_build_object('d',case when coalesce(p_d,'') ~ '^\d{4}-\d\d-\d\d$' then p_d else to_char(now() at time zone 'Asia/Dhaka','YYYY-MM-DD') end,
    'ref',left(coalesce(trim(p_ref),''),80),'by',public.my_uid(),'at',(extract(epoch from now())*1000)::bigint);
  perform set_config('au.cashdep','1',true);
  foreach i in array p_ids loop
    select data into t from docs where coll='tx' and id=i for update;
    if t is null or t->>'st'<>'held' or not (l='super' or (mypid is not null and t->>'rcv'=mypid)) then raise exception 'not allowed'; end if;
    t:=t||jsonb_build_object('st','ok','acc',p_acc,'dep',dep);
    update docs set data=t where coll='tx' and id=i;
    res:=res||jsonb_build_array(t);
  end loop;
  perform set_config('au.cashdep','',true);
  return res;
end $$;
revoke execute on function public.confirm_cash_deposit(text[],text,text,text) from public, anon;
grant execute on function public.confirm_cash_deposit(text[],text,text,text) to authenticated;

revoke execute on function public.my_portal(), public.submit_contribution(jsonb), public.save_pledge(jsonb), public.decide_volunteer(text,text,text) from public, anon;
grant execute on function public.my_portal(), public.submit_contribution(jsonb), public.save_pledge(jsonb), public.decide_volunteer(text,text,text) to authenticated;

-- =====================================================================
-- v12: project expenses. A project's leader (proj.leader = a core volunteer in People) submits one expense or a full in/out report (coll 'pexp');
-- a trustee, the accountant or the System Admin approves it, and only then its rows become ledger transactions (tx.rep = the submission's id).
-- Leaders have no access to the accounts: they work only through my_expenses / submit_expense / get_voucher.
-- Voucher pictures are separate rows (coll 'vch', data {id, x: submission id, img}) so the panel does not load them with every refresh.
-- =====================================================================
create or replace function public.can_approve_exp() returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(public.my_lvl() in ('super','trustee'),false) or public.perm('acc')='edit' $$;
create or replace function public.exp_log(p_text text) returns void language plpgsql security definer set search_path=public as $$
declare i text:=gen_random_uuid()::text;
begin
  insert into docs(coll,id,data) values('log',i,jsonb_build_object('id',i,'t',(extract(epoch from clock_timestamp())*1000)::bigint,'u',public.my_uid(),'a',p_text));
end $$;

-- what a project leader sees: only the projects they lead (budget, approved spending, waiting amount) and the submissions of those projects
create or replace function public.my_expenses() returns jsonb language plpgsql stable security definer set search_path=public as $$
declare mypid text:=public.my_pid();
begin
  if public.my_uid() is null then raise exception 'login'; end if;
  if mypid is null then return jsonb_build_object('me',null,'projects','[]'::jsonb,'list','[]'::jsonb); end if;
  return jsonb_build_object('me',mypid,
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.data->>'title','status',coalesce(p.data->>'status',''),'budget',coalesce(p.data->'budget','[]'::jsonb),
          'exp',(select coalesce(sum((t.data->>'amount')::numeric),0) from docs t where t.coll='tx' and t.data->>'st'='ok' and t.data->>'kind'='out' and t.data->>'proj'=p.id),
          'heads',(select coalesce(jsonb_object_agg(h,s),'{}'::jsonb) from (select coalesce(nullif(t.data->>'head',''),'অন্যান্য') h, sum((t.data->>'amount')::numeric) s from docs t
                   where t.coll='tx' and t.data->>'st'='ok' and t.data->>'kind'='out' and t.data->>'proj'=p.id group by 1) x),
          'pend',(select coalesce(sum((x.data->>'tout')::numeric),0) from docs x where x.coll='pexp' and x.data->>'st'='pending' and x.data->>'proj'=p.id))
          order by coalesce(nullif(p.data->>'order','')::numeric,0), p.id) from docs p where p.coll='proj' and p.data->>'leader'=mypid),'[]'::jsonb),
    'list', coalesce((select jsonb_agg((x.data - 'acc' - 'tx') || jsonb_build_object('ptitle',coalesce(p.data->>'title',x.data->>'proj')) order by (x.data->>'at')::numeric desc)
          from docs x left join docs p on p.coll='proj' and p.id=x.data->>'proj' where x.coll='pexp' and (x.data->>'pid'=mypid or p.data->>'leader'=mypid)),'[]'::jsonb));
end $$;

-- p = {id (to correct one's own waiting / rejected submission) | nid (a new one: the form's own id), proj, type: 'one'|'rep', d, title, rows: [
--   {k:'in', src:'prev'|'self'|'don', n, a} | {k:'out', d, n, h (budget head), a, v (voucher already stored) | img (new voucher picture)}]}
create or replace function public.submit_expense(p jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare u text:=public.my_uid(); mypid text:=public.my_pid(); me jsonb; pr jsonb; o jsonb; x jsonb; r jsonb; rs jsonb:='[]'::jsonb; a numeric; ti numeric:=0; tt numeric:=0; tp text:=coalesce(p->>'type','');
  did text; vid text; dd text; pre text; seqn int; n text; ms bigint:=(extract(epoch from clock_timestamp())*1000)::bigint; pic int:=0;
begin
  if u is null then raise exception 'login'; end if;
  if mypid is null then raise exception 'not allowed: no linked person'; end if;
  select data into me from docs where coll='ppl' and id=mypid;
  select data into pr from docs where coll='proj' and id=coalesce(p->>'proj','');
  if me is null or pr is null or pr->>'leader' is distinct from mypid then raise exception 'not allowed: only the project leader can submit'; end if;
  if tp not in ('one','rep') or jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 2 and 120 or (tp='one' and jsonb_array_length(p->'rows')<>2)
     or (tp='rep' and coalesce(trim(p->>'title'),'')='') then raise exception 'invalid'; end if;
  if coalesce(p->>'id','')<>'' then
    select data into o from docs where coll='pexp' and id=p->>'id' for update;
    if o is null or o->>'pid' is distinct from mypid or o->>'st' not in ('pending','rejected') then raise exception 'not allowed: already decided'; end if;
    did:=o->>'id';
  elsif coalesce(p->>'nid','') ~ '^[A-Za-z0-9_-]{8,60}$' then
    -- when the answer was lost on a weak connection the same form is sent again: that corrects the stored submission instead of filing a second one
    did:=p->>'nid'; perform pg_advisory_xact_lock(hashtext('pexp:'||did));
    select data into o from docs where coll='pexp' and id=did for update;
    if o is not null and (o->>'pid' is distinct from mypid or o->>'st' not in ('pending','rejected')) then raise exception 'not allowed: already decided'; end if;
  else did:=gen_random_uuid()::text; end if;
  dd:=case when coalesce(p->>'d','') ~ '^\d{4}-\d\d-\d\d$' then p->>'d' else to_char(now() at time zone 'Asia/Dhaka','YYYY-MM-DD') end;
  for r in select value from jsonb_array_elements(p->'rows') loop
    if coalesce(r->>'a','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' or (r->>'a')::numeric<=0 then raise exception 'invalid: amount'; end if;
    a:=(r->>'a')::numeric;
    if r->>'k'='in' and r->>'src' in ('prev','self','don') then
      if r->>'src'='don' and coalesce(trim(r->>'n'),'')='' then raise exception 'invalid: donor name'; end if;
      ti:=ti+a; rs:=rs||jsonb_build_array(jsonb_build_object('k','in','src',r->>'src','n',left(trim(coalesce(r->>'n','')),200),'a',a));
    elsif r->>'k'='out' then
      if coalesce(trim(r->>'n'),'')='' then raise exception 'invalid: description'; end if;
      vid:='';
      if coalesce(r->>'img','')<>'' then
        if length(r->>'img')>900000 or r->>'img' !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'invalid: picture'; end if;
        pic:=pic+1; if pic>60 then raise exception 'invalid: too many pictures'; end if;
        vid:=gen_random_uuid()::text;
        insert into docs(coll,id,data) values('vch',vid,jsonb_build_object('id',vid,'x',did,'img',r->>'img'));
      elsif coalesce(r->>'v','')<>'' and exists(select 1 from docs where coll='vch' and id=r->>'v' and data->>'x'=did) then vid:=r->>'v'; end if;
      tt:=tt+a; rs:=rs||jsonb_build_array(jsonb_build_object('k','out','d',case when coalesce(r->>'d','') ~ '^\d{4}-\d\d-\d\d$' then r->>'d' else dd end,'n',left(trim(r->>'n'),300),
        'h',case when exists(select 1 from jsonb_array_elements(case when jsonb_typeof(pr->'budget')='array' then pr->'budget' else '[]'::jsonb end) b where b->>'h'=r->>'h') then r->>'h' else '' end,'a',a,'v',vid));
    else raise exception 'invalid'; end if;
  end loop;
  if tt<=0 or ti<tt or (tp='one' and (ti<>tt or exists(select 1 from jsonb_array_elements(rs) z where z->>'src'='don'))) then raise exception 'invalid: money received must cover the spending'; end if;
  if o is null then
    perform pg_advisory_xact_lock(hashtext('no:pexp'));
    pre:='PE'||to_char(now() at time zone 'Asia/Dhaka','YY');
    select coalesce(max((split_part(data->>'no','-',2))::int),0)+1 into seqn from docs where coll='pexp' and data->>'no' like pre||'-%' and split_part(data->>'no','-',2) ~ '^[0-9]+$';
    n:=pre||'-'||lpad(seqn::text,4,'0');
  else n:=o->>'no'; end if;
  x:=jsonb_build_object('id',did,'no',n,'at',coalesce(o->'at',to_jsonb(ms)),'by',u,'pid',mypid,'pname',me->>'name','proj',p->>'proj','type',tp,'d',dd,'title',left(trim(coalesce(p->>'title','')),200),
    'rows',rs,'tin',ti,'tout',tt,'st','pending','hist',coalesce(o->'hist','[]'::jsonb)||jsonb_build_array(jsonb_build_object('t',ms,'by',u,'st','pending','n',case when o is null then 'জমা' else 'সংশোধন করে আবার জমা' end)));
  insert into docs(coll,id,data) values('pexp',did,x) on conflict(coll,id) do update set data=excluded.data, updated_at=now();
  delete from docs v where v.coll='vch' and v.data->>'x'=did and not exists(select 1 from jsonb_array_elements(rs) z where z->>'v'=v.id);
  perform public.exp_log('প্রকল্পের খরচ জমা: '||n||' · '||coalesce(pr->>'title','')||' · ৳'||tt);
  return (x - 'acc' - 'tx')||jsonb_build_object('ptitle',pr->>'title');
end $$;

-- p_st: 'ok' (approve: writes the ledger; p_acc = the money account, p_self = 'back' (the account pays the leader's own money back) | 'don' (it was their donation)),
-- p_rev = the length of the submission's history the approver was looking at: refused when the leader has changed it since.
--       'rejected' (with a reason; an approved one: also voids its transactions, accountant / System Admin only), 'delete' (accountant / System Admin: removes it and its transactions)
create or replace function public.decide_expense(p_id text, p_st text, p_note text, p_acc text, p_self text, p_rev int) returns jsonb language plpgsql security definer set search_path=public as $$
declare u text:=public.my_uid(); full_ boolean:=coalesce(public.my_lvl(),'')='super' or public.perm('acc')='edit'; x jsonb; r jsonb; t jsonb; res jsonb:='[]'::jsonb; ids jsonb:='[]'::jsonb;
  pre text; seqn int; did text; ms bigint:=(extract(epoch from clock_timestamp())*1000)::bigint; note text:=left(trim(coalesce(p_note,'')),500); slf numeric; k int:=0;
begin
  if u is null or not public.can_approve_exp() then raise exception 'not allowed'; end if;
  select data into x from docs where coll='pexp' and id=p_id for update; if x is null then raise exception 'invalid: not found'; end if;
  if p_st='ok' then
    if x->>'st'<>'pending' then raise exception 'not allowed: already decided'; end if;
    if p_rev is distinct from jsonb_array_length(x->'hist') then raise exception 'changed: the submission was corrected meanwhile'; end if;
    if not exists(select 1 from docs where coll='acct' and id=coalesce(p_acc,'') and coalesce((data->>'on')::boolean,true)) then raise exception 'invalid: account'; end if;
    select coalesce(sum((z->>'a')::numeric),0) into slf from jsonb_array_elements(x->'rows') z where z->>'src'='self';
    if slf>0 and coalesce(p_self,'') not in ('back','don') then raise exception 'invalid: own money'; end if;
    perform pg_advisory_xact_lock(hashtext('no:tx'));
    pre:='TX'||to_char(now() at time zone 'Asia/Dhaka','YY');
    select coalesce(max((split_part(data->>'no','-',2))::int),0) into seqn from docs where coll='tx' and data->>'no' like pre||'-%' and split_part(data->>'no','-',2) ~ '^[0-9]+$';
    for r in select value from jsonb_array_elements(x->'rows') loop
      -- money the leader already had from the organisation is not new income; own money is income only when it was a donation
      continue when r->>'k'='in' and (r->>'src'='prev' or (r->>'src'='self' and p_self<>'don'));
      did:=gen_random_uuid()::text; seqn:=seqn+1; k:=k+1;
      t:=jsonb_build_object('id',did,'no',pre||'-'||lpad(seqn::text,4,'0'),'d',coalesce(nullif(r->>'d',''),x->>'d'),'amount',r->'a','acc',p_acc,'proj',x->>'proj','pid',x->>'pid','pname',x->>'pname',
        'ref',x->>'no','rep',p_id,'st','ok','by',x->>'by','at',ms+k,'cby',u,'cat_at',ms);
      if r->>'k'='out' then t:=t||jsonb_build_object('kind','out','cat','প্রকল্প ব্যয়','head',r->>'h','party','','method','rep','note',r->>'n','vch',r->>'v');
      elsif r->>'src'='self' then t:=t||jsonb_build_object('kind','in','cat','অনুদান','ctype','don','party','','method','self','pledge','','note',coalesce(nullif(r->>'n',''),'প্রকল্পে নিজ তহবিল থেকে খরচ'));
      else t:=t||jsonb_build_object('kind','in','cat','তৃতীয় পক্ষের অনুদান','ctype','third','party',r->>'n','method','rep','pledge','','note','প্রকল্পের রিপোর্ট থেকে'); end if;
      insert into docs(coll,id,data) values('tx',did,t);
      res:=res||jsonb_build_array(t); ids:=ids||to_jsonb(did);
    end loop;
    x:=x||jsonb_build_object('st','ok','acc',p_acc,'selfm',case when slf>0 then p_self else '' end,'tx',ids);
  elsif p_st='rejected' then
    if note='' then raise exception 'invalid: reason'; end if;
    if x->>'st'='ok' and not full_ then raise exception 'not allowed: only the accountant or the System Admin can undo an approval'; end if;
    if x->>'st' not in ('pending','ok') then raise exception 'not allowed: already decided'; end if;
    if p_rev is distinct from jsonb_array_length(x->'hist') then raise exception 'changed: the submission was corrected meanwhile'; end if;
    if x->>'st'='ok' then
      for r in select data from docs where coll='tx' and data->>'rep'=p_id and data->>'st'<>'void' for update loop
        t:=r||jsonb_build_object('st','void','vnote',note,'vby',u,'vat',ms);
        update docs set data=t, updated_at=now() where coll='tx' and id=t->>'id'; res:=res||jsonb_build_array(t);
      end loop;
    end if;
    x:=x||jsonb_build_object('st','rejected');
  elsif p_st='delete' then
    if not full_ then raise exception 'not allowed'; end if;
    select coalesce(jsonb_agg(id),'[]'::jsonb) into ids from docs where coll='tx' and data->>'rep'=p_id;
    delete from docs where coll='tx' and data->>'rep'=p_id;
    delete from docs where coll='vch' and data->>'x'=p_id;
    delete from docs where coll='pexp' and id=p_id;
    perform public.exp_log('প্রকল্পের খরচ মোছা: '||(x->>'no')||' · '||coalesce(x->>'pname','')||' · ৳'||(x->>'tout')||' · লেনদেন '||jsonb_array_length(ids)||' টি');
    return jsonb_build_object('x',null,'tx','[]'::jsonb,'del',ids);
  else raise exception 'invalid'; end if;
  x:=x||jsonb_build_object('hist',coalesce(x->'hist','[]'::jsonb)||jsonb_build_array(jsonb_build_object('t',ms,'by',u,'st',p_st,'n',note)));
  update docs set data=x, updated_at=now() where coll='pexp' and id=p_id;
  perform public.exp_log('প্রকল্পের খরচ '||case p_st when 'ok' then 'অনুমোদন: ' else 'বাতিল: ' end||(x->>'no')||' · '||coalesce(x->>'pname','')||' · ৳'||(x->>'tout')||case when note<>'' then ' – '||note else '' end);
  return jsonb_build_object('x',x,'tx',res,'del','[]'::jsonb);
end $$;

-- one voucher picture: for those who may see the accounts, the submitter and the project's present leader
create or replace function public.get_voucher(p_id text) returns text language sql stable security definer set search_path=public as $$
  select v.data->>'img' from docs v join docs x on x.coll='pexp' and x.id=v.data->>'x' left join docs p on p.coll='proj' and p.id=x.data->>'proj'
  where v.coll='vch' and v.id=p_id and public.my_uid() is not null
    and (public.perm('acc')<>'none' or (public.my_pid() is not null and (x.data->>'pid'=public.my_pid() or p.data->>'leader'=public.my_pid()))) $$;

-- budget, fund target, progress and leader of a project: also for the accountant, who cannot edit the project itself
create or replace function public.save_project_finance(p_id text, p jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare x jsonb; b jsonb; B2 jsonb:='[]'::jsonb; l text:=coalesce(p->>'leader',''); g numeric; o jsonb;
begin
  if public.my_uid() is null or not (public.perm('acc')='edit' or public.perm('proj')='edit') then raise exception 'not allowed'; end if;
  select data into x from docs where coll='proj' and id=p_id for update; if x is null then raise exception 'invalid'; end if;
  if l<>'' and l is distinct from (x->>'leader') and not exists(select 1 from docs where coll='ppl' and id=l and data->>'type'='vol' and coalesce((data->>'core')::boolean,false)) then
    raise exception 'invalid: the leader must be a core volunteer'; end if;
  if coalesce(p->>'goal','0') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' or coalesce(p->>'progress','0') !~ '^[0-9]{1,3}$' or jsonb_typeof(p->'budget') is distinct from 'array' or jsonb_array_length(p->'budget')>100 then raise exception 'invalid'; end if;
  for b in select value from jsonb_array_elements(p->'budget') loop
    if coalesce(trim(b->>'h'),'')='' or coalesce(b->>'a','0') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then raise exception 'invalid: budget'; end if;
    B2:=B2||jsonb_build_array(jsonb_build_object('h',left(trim(b->>'h'),120),'a',coalesce(b->>'a','0')::numeric));
  end loop;
  o:=jsonb_build_object('goal',coalesce(p->>'goal','0')::numeric,'progress',least(100,coalesce(p->>'progress','0')::int),'budget',B2,'leader',l);
  update docs set data=x||o, updated_at=now() where coll='proj' and id=p_id;
  return o;
end $$;
revoke execute on function public.can_approve_exp(), public.exp_log(text), public.my_expenses(), public.submit_expense(jsonb), public.decide_expense(text,text,text,text,text,int), public.get_voucher(text), public.save_project_finance(text,jsonb) from public, anon, authenticated;
grant execute on function public.my_expenses(), public.submit_expense(jsonb), public.decide_expense(text,text,text,text,text,int), public.get_voucher(text), public.save_project_finance(text,jsonb) to authenticated;

-- =====================================================================
-- DEFAULT DATA (new project) and UPGRADE of v1 data. Every statement is idempotent.
-- =====================================================================
insert into public.docs(coll,id,data) values('roles','super','{"id":"super","name":"সুপার অ্যাডমিন","perm":"all"}'::jsonb) on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) values('roles','editor','{"id":"editor","name":"কনটেন্ট এডিটর","perm":{"set":"edit","home":"edit","proj":"edit","ppl":"edit","cm":"edit","news":"edit","spn":"edit","prog":"none","sch":"none","apps":"none","res":"none","vol":"edit","edu":"edit"}}'::jsonb) on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) values('roles','exam','{"id":"exam","name":"পরীক্ষা কর্মকর্তা","perm":{"set":"none","home":"none","proj":"none","ppl":"none","cm":"edit","news":"none","spn":"none","prog":"edit","sch":"edit","apps":"edit","res":"edit","vol":"none","edu":"none"}}'::jsonb) on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) values('roles','viewer','{"id":"viewer","name":"দর্শক (শুধু দেখা)","perm":{"set":"view","home":"view","proj":"view","ppl":"view","cm":"view","news":"view","spn":"view","prog":"view","sch":"view","apps":"view","res":"view","vol":"view","edu":"view"}}'::jsonb) on conflict(coll,id) do nothing;
-- v1 roles: add the new modules (home follows set, prog follows sch)
update public.docs set data=jsonb_set(data,'{perm,home}',to_jsonb(coalesce(data#>>'{perm,set}','none'))) where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'home');
update public.docs set data=jsonb_set(data,'{perm,prog}',to_jsonb(coalesce(data#>>'{perm,sch}','none'))) where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'prog');

insert into public.docs(coll,id,data) values('set','main','{"name":"আমার ইউনিয়ন-দরগাপাশা","tag":"সুশিক্ষায় গড়ুন জাতি, সততায় গড়ুন দেশ, সাম্য-মৈত্রী-ঐক্যে গড়ুন ইউনিয়নের পরিবেশ","phone":"+447984983421","email":"amarunion.org@gmail.com","addr":"দরগাপাশা-৩০০১, শান্তিগঞ্জ, সুনামগঞ্জ","fb":"https://www.facebook.com/amaruniondargapasha"}'::jsonb) on conflict(coll,id) do nothing;

insert into public.docs(coll,id,data) values('home','main','{
 "notices":[],
 "hero":{"tag":"শান্তিগঞ্জ উপজেলা, সুনামগঞ্জ","title":"শিক্ষায় এগিয়ে","title2":"দরগাপাশা ইউনিয়ন","text":"শিক্ষা, স্বাস্থ্য, পরিবেশ ও সমাজকল্যাণে সবাই মিলে আমরা গড়ছি একটি সমৃদ্ধ ইউনিয়ন।","img":"img/hero.jpg","b1t":"ইউনিয়ন স্কলারশিপ","b1l":"#/scholarship","b2t":"আমাদের প্রকল্প","b2l":"#/projects","showReg":true},
 "quick":[{"id":"q0","icon":"pen","label":"স্কলারশিপ রেজিস্ট্রেশন","link":"#/scholarship","show":true},{"id":"q1","icon":"idcard","label":"অ্যাডমিট কার্ড","link":"#/scholarship/primary","show":true},{"id":"q2","icon":"chart","label":"ফলাফল ও সনদ","link":"#/scholarship/primary","show":true},{"id":"q3","icon":"hands","label":"শিক্ষাবন্ধু আবেদন","link":"#/scholarship/shikkhabondhu","show":true},{"id":"q4","icon":"volunteer","label":"স্বেচ্ছাসেবক হোন","link":"#/apply","show":true},{"id":"q5","icon":"phone","label":"যোগাযোগ","link":"#/about/contact","show":true}],
 "about":{"title":"আমাদের সম্পর্কে","text":"আমার ইউনিয়ন-দরগাপাশা একটি অরাজনৈতিক, অলাভজনক সামাজিক সংগঠন। দরগাপাশা ইউনিয়নের শিক্ষা, স্বাস্থ্য, পরিবেশ ও সমাজকল্যাণে স্থানীয় ও প্রবাসী সবাইকে নিয়ে আমরা কাজ করি।","mission":"মেধাবী ও অসচ্ছল শিক্ষার্থীদের পাশে দাঁড়ানো এবং ইউনিয়নের মানুষের জীবনমান উন্নয়ন।","vision":"সুশিক্ষিত, সুস্থ ও সমৃদ্ধ দরগাপাশা ইউনিয়ন।","img":"","stats":[]},
 "union":{"title":"দরগাপাশা ইউনিয়ন পরিচিতি","text":"দরগাপাশা সুনামগঞ্জ জেলার শান্তিগঞ্জ উপজেলার একটি ইউনিয়ন।","facts":[{"l":"উপজেলা","v":"শান্তিগঞ্জ"},{"l":"জেলা","v":"সুনামগঞ্জ"},{"l":"বিভাগ","v":"সিলেট"}],"map":"","img":""},
 "sec":{"quick":true,"projects":true,"people":true,"about":true,"union":true,"news":true}}'::jsonb) on conflict(coll,id) do nothing;
-- v1 notice -> first home notice
update public.docs h set data=jsonb_set(h.data,'{notices}',jsonb_build_array(jsonb_build_object('id','nt0','text',s.data->>'notice','link','','end','','show',coalesce((s.data->>'noticeShow')::boolean,true))))
  from public.docs s where h.coll='home' and h.id='main' and s.coll='set' and s.id='main' and coalesce(s.data->>'notice','')<>'' and jsonb_array_length(coalesce(h.data->'notices','[]'::jsonb))=0;

-- programmes
insert into public.docs(coll,id,data) select v.id,v.k,v.d::jsonb from (values
 ('prog','shikkhabondhu','{"id":"shikkhabondhu","name":"শিক্ষাবন্ধু","en":"ShikkhaBondhu","type":"support","prefix":"SB","order":1,"show":true,"icon":"hands","img":"","short":"আর্থিকভাবে অসচ্ছল শিক্ষার্থীরা পড়ালেখার সহায়তার জন্য আবেদন করতে পারে। যাচাই করে আমরা আবেদন অনুমোদন করি।","desc":"শিক্ষাবন্ধু আমার ইউনিয়ন-দরগাপাশার একটি শিক্ষা সহায়তা প্রকল্প। আর্থিক অসচ্ছলতার কারণে যেন কোনো শিক্ষার্থীর পড়ালেখা বন্ধ না হয়, সেই লক্ষ্যে অসচ্ছল পরিবারের শিক্ষার্থীরা অনলাইনে সহায়তার আবেদন করতে পারে। আবেদন যাচাই শেষে অনুমোদিত শিক্ষার্থীদের সহায়তা দেওয়া হয়।","elig":"দরগাপাশা ইউনিয়নের আর্থিকভাবে অসচ্ছল পরিবারের যেকোনো শ্রেণির শিক্ষার্থী।","types":["পরীক্ষার ফি / বেতন","বই-খাতা ও শিক্ষা উপকরণ","মাসিক শিক্ষাবৃত্তি","অন্যান্য"]}'),
 ('prog','primary','{"id":"primary","name":"প্রাথমিক বৃত্তি পরীক্ষা","en":"Scholarship Exam (Primary School)","type":"exam","prefix":"PS","order":2,"show":true,"icon":"cap","img":"","short":"প্রাথমিক স্তরের মেধাবী শিক্ষার্থীদের জন্য প্রতি বছর মেধা বৃত্তি পরীক্ষা। সনদ, উপহার ও নগদ পুরস্কার।","desc":"শান্তিগঞ্জ উপজেলার প্রাথমিক বিদ্যালয়ের শিক্ষার্থীদের জন্য প্রতি বছর অনুষ্ঠিত মেধা বৃত্তি পরীক্ষা।","cls":["পঞ্চম","চতুর্থ","তৃতীয়","দ্বিতীয়","প্রথম"]}'),
 ('prog','high','{"id":"high","name":"মাধ্যমিক স্কলারশিপ","en":"Scholarship (High School)","type":"exam","prefix":"HS","order":3,"show":true,"icon":"medal","img":"","short":"মাধ্যমিক স্তরের মেধাবী শিক্ষার্থীদের জন্য প্রতি বছর স্কলারশিপ পরীক্ষা।","desc":"মাধ্যমিক বিদ্যালয়ের মেধাবী শিক্ষার্থীদের জন্য বার্ষিক স্কলারশিপ পরীক্ষা। বিস্তারিত শীঘ্রই ঘোষণা করা হবে।","cls":["দশম","নবম","অষ্টম","সপ্তম","ষষ্ঠ"]}')
) v(id,k,d) where not exists (select 1 from public.docs where coll='prog');

-- editions: primary-2026 from the v1 'sch' doc (or defaults), plus high-2027 and shikkhabondhu-2027
insert into public.docs(coll,id,data)
select 'ed','primary-2026', jsonb_build_object('id','primary-2026','prog','primary','year',2026,'show',true,'nop','US26',
  'open',coalesce((s.data->>'open')::boolean,false),'start',coalesce(s.data->>'start','2026-10-11'),'end',coalesce(s.data->>'end','2026-10-25'),
  'exam',coalesce(s.data->>'exam','ঘোষণা হবে'),'center',coalesce(s.data->>'center','ঘোষণা হবে'),'elig',coalesce(s.data->>'elig',''),
  'need','শিক্ষার্থীর ছবি, জন্মনিবন্ধন সনদ, প্রধান শিক্ষকের নাম ও মোবাইল নম্বর।','cls',coalesce(s.data->>'cls','পঞ্চম'),
  'subjects','[{"n":"বাংলা","m":20},{"n":"ইংরেজি","m":20},{"n":"গণিত","m":20},{"n":"বিজ্ঞান","m":20},{"n":"সাধারণ জ্ঞান","m":20}]'::jsonb,
  'total',coalesce((s.data->>'total')::int,100),'pub',coalesce((s.data->>'pub')::boolean,false),'slist',false,
  'pz',coalesce(s.data->'pz','{"gold":10000,"g1":5000,"g2":3000,"g3":1500}'::jsonb),'ct',coalesce(s.data->'ct','{"gold":1,"g1":5,"g2":10,"g3":14}'::jsonb),
  'med',coalesce(s.data->>'med',''),'inst','১) কার্ডটি পরীক্ষার দিন সঙ্গে আনুন ও কেন্দ্রে দেখান। ২) কার্ডের তথ্যে ভুল থাকলে আগেই যোগাযোগ করুন। ৩) পরীক্ষকের নির্দেশনা মেনে চলুন।',
  'goldCrit',true,'signs','["পরীক্ষা নিয়ন্ত্রক","সভাপতি"]'::jsonb,'seq',0)
from (select 1) one left join public.docs s on s.coll='sch' and s.id='main'
where not exists (select 1 from public.docs where coll='ed');
insert into public.docs(coll,id,data) values
 ('ed','high-2027','{"id":"high-2027","prog":"high","year":2027,"show":true,"open":false,"start":"","end":"","exam":"ঘোষণা হবে","center":"ঘোষণা হবে","elig":"মাধ্যমিক বিদ্যালয়ের মেধাবী শিক্ষার্থী (শ্রেণি ঘোষণা হবে)","need":"শিক্ষার্থীর ছবি, জন্মনিবন্ধন সনদ, প্রধান শিক্ষকের নাম ও মোবাইল নম্বর।","cls":"অষ্টম","subjects":[{"n":"বাংলা","m":20},{"n":"ইংরেজি","m":20},{"n":"গণিত","m":20},{"n":"বিজ্ঞান","m":20},{"n":"সাধারণ জ্ঞান","m":20}],"total":100,"pub":false,"slist":false,"pz":{"gold":0,"g1":0,"g2":0,"g3":0},"ct":{"gold":0,"g1":0,"g2":0,"g3":0},"med":"","inst":"১) কার্ডটি পরীক্ষার দিন সঙ্গে আনুন ও কেন্দ্রে দেখান। ২) কার্ডের তথ্যে ভুল থাকলে আগেই যোগাযোগ করুন। ৩) পরীক্ষকের নির্দেশনা মেনে চলুন।","goldCrit":false,"signs":["পরীক্ষা নিয়ন্ত্রক","সভাপতি"],"seq":0}'::jsonb),
 ('ed','shikkhabondhu-2027','{"id":"shikkhabondhu-2027","prog":"shikkhabondhu","year":2027,"show":true,"open":false,"start":"2026-12-01","end":"2027-01-31","note":"আবেদন যাচাই শেষে মোবাইলে জানানো হবে।","seq":0}'::jsonb)
on conflict(coll,id) do nothing;
delete from public.docs where coll='sch' and id='main' and exists (select 1 from public.docs where coll='ed');

-- v1 exam applications -> primary-2026
update public.docs set data=data||jsonb_build_object('ed','primary-2026','prog','primary','year',2026,'pubok',coalesce((data->>'pubok')::boolean,false))
  where coll='apps' and not (data ? 'ed');
-- v1 education-support applications -> শিক্ষাবন্ধু (first support edition), numbered SByy-xxxx in date order
with sbe as (select id, (data->>'year') y from public.docs where coll='ed' and data->>'prog'='shikkhabondhu' order by data->>'year' limit 1),
     mx as (select coalesce(max((split_part(d.data->>'no','-',2))::int),0) m from public.docs d, sbe where d.coll='edu' and d.data->>'no' like 'SB'||right(sbe.y,2)||'-%' and split_part(d.data->>'no','-',2) ~ '^[0-9]+$'),
     todo as (select d.id, row_number() over(order by coalesce((d.data->>'at')::bigint,0)) rn from public.docs d where d.coll='edu' and not (d.data ? 'ed'))
update public.docs d set data=d.data||jsonb_build_object('ed',sbe.id,'prog','shikkhabondhu','year',sbe.y::int,
    'no',coalesce(d.data->>'no','SB'||right(sbe.y,2)||'-'||lpad((mx.m+todo.rn)::text,4,'0')),
    'st',case d.data->>'st' when 'নতুন' then 'new' when 'যাচাই চলছে' then 'review' when 'অনুমোদিত' then 'approved' when 'বাতিল' then 'rejected'
                            when 'new' then 'new' when 'review' then 'review' when 'approved' then 'approved' when 'rejected' then 'rejected' else 'new' end,
    'reason',coalesce(d.data->>'reason',d.data->>'note',''),'village',coalesce(d.data->>'village',d.data->>'addr',''),
    'hist',coalesce(d.data->'hist','[]'::jsonb),'pays',coalesce(d.data->'pays','[]'::jsonb))
  from sbe, mx, todo where d.coll='edu' and d.id=todo.id;

-- projects: order/img fields, old education-support link, আলোকবর্তিকা and খেলাধুলা (coming soon);
-- built-in projects are only added to data older than v10 (set.mv < 10), so a project the System Admin deleted does not come back
update public.docs set data=data||jsonb_build_object('order',coalesce(nullif(data->>'order','')::numeric,0),'img',coalesce(data->>'img',''))
  where coll='proj' and (not (data ? 'order') or not (data ? 'img'));
update public.docs set data=jsonb_set(data,'{link}','"#/scholarship/shikkhabondhu"') where coll='proj' and data->>'link'='#/apply/edu';
insert into public.docs(coll,id,data) select 'proj','alok','{"id":"alok","cat":"শিক্ষা ও সংস্কৃতি","title":"আলোকবর্তিকা","desc":"আলোকবর্তিকা প্রকল্পের বিস্তারিত তথ্য শীঘ্রই যোগ করা হবে।","status":"চলমান","area":"দরগাপাশা ইউনিয়ন","goals":"প্রকল্পের লক্ষ্য ও কার্যক্রম অ্যাডমিন প্যানেল থেকে যোগ করুন","link":"","period":"","img":"","order":90,"show":true}'::jsonb
  where not exists (select 1 from public.docs where coll='proj' and (id='alok' or data->>'title'='আলোকবর্তিকা'))
    and coalesce((select (data->>'mv')::int from public.docs where coll='set' and id='main'),0)<10 on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) select 'proj','sports','{"id":"sports","cat":"খেলাধুলা","title":"খেলাধুলা","desc":"ইউনিয়নের তরুণদের জন্য খেলাধুলা ও টুর্নামেন্ট আয়োজন। শীঘ্রই আসছে।","status":"শীঘ্রই আসছে","area":"দরগাপাশা ইউনিয়ন","goals":"খেলাধুলার সামগ্রী বিতরণ\nআন্তঃগ্রাম টুর্নামেন্ট","link":"","period":"","img":"","order":99,"show":true}'::jsonb
  where not exists (select 1 from public.docs where coll='proj' and (id='sports' or data->>'title'='খেলাধুলা'))
    and coalesce((select (data->>'mv')::int from public.docs where coll='set' and id='main'),0)<10 on conflict(coll,id) do nothing;

-- ---------- v2 -> v3 ----------
-- roles: System Admin name, trustee + core volunteer (approval levels), module 'qard' follows 'edu'
update public.docs set data=jsonb_set(data,'{name}','"সিস্টেম অ্যাডমিন"') where coll='roles' and id='super' and data->>'name'='সুপার অ্যাডমিন';
update public.docs set data=jsonb_set(data,'{perm,qard}',to_jsonb(coalesce(data#>>'{perm,edu}','none'))) where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'qard');
insert into public.docs(coll,id,data) values('roles','trustee','{"id":"trustee","name":"ট্রাস্টি","lvl":"trustee","perm":{"set":"view","home":"view","proj":"view","ppl":"view","cm":"view","news":"view","spn":"view","prog":"view","sch":"view","apps":"view","res":"view","vol":"view","edu":"edit","qard":"edit"}}'::jsonb) on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) values('roles','core','{"id":"core","name":"কোর স্বেচ্ছাসেবক","lvl":"core","perm":{"set":"none","home":"none","proj":"view","ppl":"view","cm":"view","news":"none","spn":"none","prog":"view","sch":"view","apps":"view","res":"view","vol":"edit","edu":"edit","qard":"edit"}}'::jsonb) on conflict(coll,id) do nothing;
-- home: "current projects" section removed, trustees section -> people section; hero background fields
update public.docs set data=jsonb_set(data,'{sec}',((coalesce(data->'sec','{}'::jsonb)-'current')-'trustees')||jsonb_build_object('people',coalesce((data#>>'{sec,trustees}')::boolean,true)))
  where coll='home' and id='main' and not (coalesce(data->'sec','{}'::jsonb) ? 'people');
update public.docs set data=jsonb_set(data,'{hero}',coalesce(data->'hero','{}'::jsonb)||'{"bg":"none","bgImg":"","bgVideo":"","dim":45}'::jsonb)
  where coll='home' and id='main' and not (coalesce(data->'hero','{}'::jsonb) ? 'bg');
-- কর্জে হাসানা project (pilot, 6 months, up to 20,000 taka; each loan repaid within 60 days); application window starts closed until set in the admin panel
insert into public.docs(coll,id,data) select 'proj','qard',('{"id":"qard","cat":"সমাজকল্যাণ","title":"কর্জে হাসানা","desc":"দরগাপাশা ইউনিয়নের মানুষের বিশেষ প্রয়োজনে (বিয়ে, চিকিৎসা, দুর্যোগ ইত্যাদি) সর্বোচ্চ ২০,০০০ টাকা সুদমুক্ত ঋণ। ৬ মাসের পাইলট প্রকল্প।","status":"পরিকল্পনাধীন","area":"দরগাপাশা ইউনিয়ন","goals":"বিশেষ প্রয়োজনে সুদমুক্ত ঋণ\nকোর স্বেচ্ছাসেবক জামিনদার\nট্রাস্টির চূড়ান্ত অনুমোদন\nসহজ মাসিক কিস্তি","link":"#/qard","period":"৬ মাস (পাইলট)","img":"","order":95,"show":true,"sponsors":[],"donors":[],"spnNote":"","videos":[],"appStart":"","appEnd":"",'
 ||'"qmax":20000,"qdays":60,"pilotEnd":"","qben":"দরগাপাশা ইউনিয়নের যেসব পরিবার বিয়ে, চিকিৎসা, দুর্যোগ, সন্তানের শিক্ষা বা অন্য কোনো বিশেষ প্রয়োজনে সাময়িক আর্থিক সংকটে পড়েছে।",'
 ||'"qhow":"অনলাইনে আবেদন করুন এবং একজন কোর স্বেচ্ছাসেবককে জামিনদার হিসেবে নির্বাচন করুন\nজামিনদার কোর স্বেচ্ছাসেবক সম্মতি দিলে আবেদন যাচাই শুরু হয়\nকোর স্বেচ্ছাসেবক যাচাই করে সুপারিশ করেন\nট্রাস্টি চূড়ান্ত অনুমোদন দেন\nঅনুমোদনের পর ঋণ দেওয়া হয় এবং মাসিক কিস্তিতে ফেরত দিতে হয় (কোনো সুদ নেই)",'
 ||'"qwhat":"সুদমুক্ত ঋণ (কর্জে হাসানা) সর্বোচ্চ ২০,০০০ টাকা\nসহজ মাসিক কিস্তি, কোনো সুদ বা সার্ভিস চার্জ নেই\nকিস্তি পরিশোধের সময় মনে করিয়ে দেওয়া হবে\nফেরত আসা টাকায় পরবর্তী আবেদনকারীকে সহায়তা",'
 ||'"qcrit":"আবেদনকারীকে দরগাপাশা ইউনিয়নের স্থায়ী বাসিন্দা হতে হবে\nজাতীয় পরিচয়পত্র (NID) থাকতে হবে\nএকজন কোর স্বেচ্ছাসেবক জামিনদার হতে হবে; জামিনদার ছাড়া আবেদন গ্রহণযোগ্য নয়\nসর্বোচ্চ ২০,০০০ টাকা, ৬ মাসের মধ্যে পরিশোধযোগ্য\nআগের কোনো কর্জে হাসানা বকেয়া থাকলে নতুন আবেদন করা যাবে না",'
 ||'"qocc":["বিয়ে","চিকিৎসা","দুর্যোগ / ক্ষতি","সন্তানের শিক্ষা","ছোট ব্যবসা","অন্যান্য"]}')::jsonb
  where not exists (select 1 from public.docs where coll='proj' and (id='qard' or data->>'title'='কর্জে হাসানা'))
    and coalesce((select (data->>'mv')::int from public.docs where coll='set' and id='main'),0)<10 on conflict(coll,id) do nothing;

-- ---------- v3 -> v4 ----------
-- roles: treasurer and donor (portal only); modules 'acc' and 'donor'
update public.docs set data=jsonb_set(data,'{perm,vol}','"edit"') where coll='roles' and id='trustee' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'acc');
update public.docs set data=jsonb_set(data,'{perm,acc}',to_jsonb(case when data->>'lvl'='trustee' or id='viewer' then 'view' else 'none' end)) where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'acc');
update public.docs set data=jsonb_set(data,'{perm,donor}',to_jsonb(case when data->>'lvl'='trustee' or id='viewer' then 'view' else 'none' end)) where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'donor');
insert into public.docs(coll,id,data) values('roles','acct','{"id":"acct","name":"হিসাবরক্ষক","perm":{"set":"none","home":"none","proj":"view","ppl":"view","cm":"none","news":"none","spn":"none","prog":"none","sch":"none","apps":"none","res":"none","vol":"view","edu":"view","qard":"view","acc":"edit","donor":"edit"}}'::jsonb) on conflict(coll,id) do nothing;
insert into public.docs(coll,id,data) values('roles','donor','{"id":"donor","name":"দাতা","lvl":"donor","portal":true,"perm":{"set":"none","home":"none","proj":"none","ppl":"none","cm":"none","news":"none","spn":"none","prog":"none","sch":"none","apps":"none","res":"none","vol":"none","edu":"none","qard":"none","acc":"none","donor":"none"}}'::jsonb) on conflict(coll,id) do nothing;
-- account settings
update public.docs set data=data||jsonb_build_object('acc',jsonb_build_object(
  'inc',jsonb_build_array('অনুদান','সদস্য অনুদান','তৃতীয় পক্ষের অনুদান','অন্যান্য আয়'),
  'exp',jsonb_build_array('প্রকল্প ব্যয়','শিক্ষাবন্ধু সহায়তা','বৃত্তি ও পুরস্কার','অনুষ্ঠান ও প্রচার','অফিস ও প্রশাসনিক','ব্যাংক চার্জ','অন্যান্য ব্যয়'),
  'payinfo','টাকা পাঠানোর তথ্য (বিকাশ / ব্যাংক) অ্যাডমিন প্যানেল থেকে যোগ করুন।'))
  where coll='set' and id='main' and not (data ? 'acc');
-- volunteer statuses -> codes
update public.docs set data=jsonb_set(data,'{st}',to_jsonb(case data->>'st' when 'নতুন' then 'new' when 'যাচাই চলছে' then 'review' when 'অনুমোদিত' then 'approved' when 'বাতিল' then 'rejected' else 'new' end))
  where coll='vol' and coalesce(data->>'st','') not in ('new','review','rec','approved','rejected');
-- people display order (alphabetical by id for existing records; change it with drag and drop in the admin)
update public.docs d set data=d.data||jsonb_build_object('order',x.rn) from (select id, row_number() over(partition by data->>'type' order by id) rn from public.docs where coll='ppl' and not (data ? 'order')) x
  where d.coll='ppl' and d.id=x.id;

-- ---------- v4 -> v5: no fixed member fee, no member portal ----------
update public.docs set data=jsonb_set(data - 'fee','{acc}',(data->'acc') - 'fee') where coll='set' and id='main' and (data->'acc') ? 'fee';
update public.docs set data=jsonb_set(data,'{acc,inc}',(select jsonb_agg(case when v='সদস্য ফি' then 'সদস্য অনুদান' else v end) from jsonb_array_elements_text(data#>'{acc,inc}') v))
  where coll='set' and id='main' and (data#>'{acc,inc}') ? 'সদস্য ফি';
update public.docs set data=jsonb_set(data,'{cat}','"সদস্য অনুদান"') where coll='tx' and data->>'cat'='সদস্য ফি';
update public.docs set data=data - 'member' - 'msince' where coll='ppl' and (data ? 'member' or data ? 'msince');
update public.profiles set role='viewer', active=false where role='member';
delete from public.docs where coll='roles' and id='member';

-- ---------- v5 -> v6: icons are names (SVG on the site), not emoji (jsonb text form has a space after the colon) ----------
update public.docs set data=replace(data::text,'"icon": "📝"','"icon": "pen"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "📝"%';
update public.docs set data=replace(data::text,'"icon": "🪪"','"icon": "idcard"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🪪"%';
update public.docs set data=replace(data::text,'"icon": "📊"','"icon": "chart"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "📊"%';
update public.docs set data=replace(data::text,'"icon": "📜"','"icon": "cert"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "📜"%';
update public.docs set data=replace(data::text,'"icon": "🏆"','"icon": "trophy"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🏆"%';
update public.docs set data=replace(data::text,'"icon": "🤝"','"icon": "hands"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🤝"%';
update public.docs set data=replace(data::text,'"icon": "🤲"','"icon": "handheart"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🤲"%';
update public.docs set data=replace(data::text,'"icon": "🙋"','"icon": "volunteer"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🙋"%';
update public.docs set data=replace(data::text,'"icon": "📞"','"icon": "phone"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "📞"%';
update public.docs set data=replace(data::text,'"icon": "🎓"','"icon": "cap"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🎓"%';
update public.docs set data=replace(data::text,'"icon": "🏅"','"icon": "medal"')::jsonb where coll in ('home','prog','proj') and data::text like '%"icon": "🏅"%';

-- ---------- v6 -> v7: core volunteers see accounts / donors only when the System Admin allows it; cash donations wait for their receiver ----------
update public.docs set data=jsonb_set(jsonb_set(data,'{perm,acc}',case when data#>>'{perm,acc}'='view' then '"none"' else coalesce(data#>'{perm,acc}','"none"') end),
  '{perm,donor}',case when data#>>'{perm,donor}'='view' then '"none"' else coalesce(data#>'{perm,donor}','"none"') end)||'{"_v7":1}'
  where coll='roles' and id='core' and not (data ? '_v7');
update public.docs t set data=t.data||jsonb_build_object('st','held','rcv',p.id,'rname',p.data->>'name')
  from public.docs p where t.coll='tx' and t.data->>'st'='pending' and t.data->>'kind'='in' and t.data->>'ctype' in ('don','fee','third') and t.data->>'method'='cash'
  and coalesce(t.data->>'rcv','')='' and p.coll='ppl' and p.id=t.data->>'pid' and (p.data->>'type'='trustee' or (p.data->>'type'='vol' and coalesce((p.data->>'core')::boolean,false)));

-- ---------- v7 -> v8: Qard repayment plan in days (max 60), Qard page texts (why, Islamic view, references, guarantor), completed projects ----------
update public.docs set data=(data - 'qmonths')||jsonb_build_object('qdays',coalesce(nullif(data->>'qdays','')::int,60)) where coll='proj' and id='qard';
update public.docs set data=data||'{"qnoint":"শূন্য সুদ: কোনো সুদ, সার্ভিস চার্জ বা লাভ নেই। যত টাকা নেবেন, ঠিক তত টাকাই ফেরত দেবেন।"}'::jsonb where coll='proj' and id='qard' and not (data ? 'qnoint');
update public.docs set data=data||'{"qwhy":"বিয়ে, চিকিৎসা, দুর্যোগ বা সন্তানের পড়াশোনার মতো হঠাৎ প্রয়োজনে আমাদের ইউনিয়নের অনেক পরিবারকে চড়া সুদে ধার নিতে হয় বা জিনিসপত্র বন্ধক রাখতে হয়। সুদের এই বোঝা পরিবারকে আরও দুর্বল করে দেয়।\nতাই আমার ইউনিয়ন-দরগাপাশা সম্পূর্ণ সুদমুক্ত কর্জে হাসানা চালু করেছে, যাতে প্রতিবেশী প্রতিবেশীর পাশে দাঁড়াতে পারে, আর ফেরত আসা টাকা দিয়ে পরের পরিবারকেও সহায়তা করা যায়।"}'::jsonb where coll='proj' and id='qard' and not (data ? 'qwhy');
update public.docs set data=data||'{"qislam":"ইসলামে কর্জে হাসানা (উত্তম ঋণ) হলো এমন ঋণ যা শুধু আল্লাহর সন্তুষ্টির জন্য দেওয়া হয়, এবং ফেরত নেওয়ার সময় মূল টাকার বেশি কিছুই নেওয়া হয় না। ঋণের ওপর যেকোনো অতিরিক্ত অর্থ বা সুবিধার শর্ত সুদ (রিবা), যা কুরআন ও হাদিসে কঠোরভাবে নিষিদ্ধ।\nঅভাবী মানুষকে ঋণ দিয়ে তার কষ্ট লাঘব করা, এবং পরিশোধে অসুবিধা হলে তাকে সময় দেওয়া, ইসলামে অত্যন্ত সওয়াবের কাজ।"}'::jsonb where coll='proj' and id='qard' and not (data ? 'qislam');
update public.docs set data=data||'{"qrefs":"কে আছে যে আল্লাহকে উত্তম ঋণ (কর্জে হাসানা) দেবে, যাতে তিনি তা তার জন্য বহুগুণ বাড়িয়ে দেন?|সূরা আল-বাকারা ২:২৪৫ (আরও দেখুন: সূরা আল-হাদিদ ৫৭:১১, সূরা আত-তাগাবুন ৬৪:১৭)\nআল্লাহ ব্যবসাকে হালাল করেছেন এবং সুদকে হারাম করেছেন।|সূরা আল-বাকারা ২:২৭৫\nঋণগ্রহীতা যদি অভাবগ্রস্ত হয়, তবে সচ্ছলতা আসা পর্যন্ত তাকে সময় দাও; আর যদি মাফ করে দাও, তবে তা তোমাদের জন্য আরও উত্তম।|সূরা আল-বাকারা ২:২৮০\nনির্দিষ্ট মেয়াদের জন্য ঋণের লেনদেন করলে তা লিখে রাখো।|সূরা আল-বাকারা ২:২৮২\nসৎকর্ম ও তাকওয়ার কাজে একে অপরকে সাহায্য করো।|সূরা আল-মায়িদা ৫:২\nযে ব্যক্তি কোনো মুমিনের দুনিয়ার একটি কষ্ট দূর করে, আল্লাহ কিয়ামতের দিন তার একটি কষ্ট দূর করবেন; বান্দা যতক্ষণ তার ভাইয়ের সাহায্যে থাকে, আল্লাহ ততক্ষণ তার সাহায্যে থাকেন।|সহিহ মুসলিম, হাদিস ২৬৯৯\nরাসুলুল্লাহ (সা.) সুদ গ্রহীতা, সুদ দাতা, সুদের লেখক ও এর দুই সাক্ষীকে অভিশাপ দিয়েছেন এবং বলেছেন, তারা সবাই সমান।|সহিহ মুসলিম, হাদিস ১৫৯৮\nএক ব্যক্তি মানুষকে ঋণ দিত এবং তার কর্মচারীকে বলত: অভাবী কারও কাছে গেলে তাকে ছাড় দিও, হয়তো আল্লাহ আমাদের ছাড় দেবেন। ফলে আল্লাহ তাকে ক্ষমা করে দেন।|সহিহ বুখারি, হাদিস ২০৭৮"}'::jsonb where coll='proj' and id='qard' and not (data ? 'qrefs');
update public.docs set data=data||'{"qguar":"আবেদন ফরমে আমাদের কোর স্বেচ্ছাসেবকদের তালিকা থেকে এমন একজনকে বেছে নিন, যিনি আপনাকে ও আপনার পরিবারকে ব্যক্তিগতভাবে চেনেন\nআবেদনের আগে তাঁর সঙ্গে কথা বলে নিন; তিনি সম্মতি না দিলে আবেদন এগোবে না\nজামিনদার আপনার পরিচয়, প্রয়োজন ও পরিশোধের সামর্থ্য যাচাই করবেন; এর জন্য বাড়ি পরিদর্শন লাগে না\nজামিনদারই আপনার সঙ্গে আলোচনা করে পরিশোধের ধরন ও মেয়াদ প্রস্তাব করবেন\nঋণ অনুমোদন ও সময়মতো পরিশোধের প্রধান দায়িত্ব ও জবাবদিহি জামিনদার স্বেচ্ছাসেবকের"}'::jsonb where coll='proj' and id='qard' and not (data ? 'qguar');
update public.docs set data=data||'{"qhow":"অনলাইনে আবেদন করুন এবং একজন কোর স্বেচ্ছাসেবককে জামিনদার হিসেবে নির্বাচন করুন\nজামিনদার কোর স্বেচ্ছাসেবক যাচাই করে অনলাইনে সম্মতি দেন; কোনো বাড়ি পরিদর্শন (হোম ভিজিট) লাগে না\nস্বেচ্ছাসেবক আপনার সঙ্গে মিলে পরিশোধের ধরন (কিস্তিতে বা এককালীন) ও মেয়াদ (সর্বোচ্চ ৬০ দিন) প্রস্তাব করে সুপারিশ করেন\nট্রাস্টি পরিশোধের শর্ত যাচাই বা প্রয়োজনে সংশোধন করে চূড়ান্ত অনুমোদন দেন\nঅনুমোদনের পর ঋণ দেওয়া হয়; নির্ধারিত তারিখে ঠিক যত টাকা নিয়েছেন তত টাকাই ফেরত দেবেন"}'::jsonb where coll='proj' and id='qard' and data->>'qhow' like '%মাসিক কিস্তিতে ফেরত%';
update public.docs set data=data||'{"qwhat":"সুদমুক্ত ঋণ (কর্জে হাসানা) সর্বোচ্চ ২০,০০০ টাকা\nকিস্তিতে বা এককালীন পরিশোধ, মেয়াদ সর্বোচ্চ ৬০ দিন\nকোনো সুদ, সার্ভিস চার্জ বা লাভ নেই\nপরিশোধের তারিখের আগে মনে করিয়ে দেওয়া হবে\nফেরত আসা টাকায় পরবর্তী আবেদনকারীকে সহায়তা"}'::jsonb where coll='proj' and id='qard' and data->>'qwhat' like '%সহজ মাসিক কিস্তি%';
update public.docs set data=data||'{"qcrit":"দরগাপাশা ইউনিয়নের স্থায়ী বাসিন্দা হতে হবে, বয়স ১৮ বছর বা তার বেশি\nজাতীয় পরিচয়পত্র (NID) ও সচল মোবাইল নম্বর থাকতে হবে\nপ্রয়োজনটি বিশেষ ও প্রকৃত হতে হবে (বিয়ে, চিকিৎসা, দুর্যোগ, সন্তানের শিক্ষা ইত্যাদি)\nএকজন কোর স্বেচ্ছাসেবক জামিনদার হতে হবে; জামিনদার ছাড়া আবেদন গ্রহণযোগ্য নয়\nসর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সর্বোচ্চ ৬০ দিন, কিস্তিতে বা এককালীন\nএকসঙ্গে একটির বেশি কর্জে হাসানা নেওয়া যাবে না; আগের ঋণ বকেয়া থাকলে নতুন আবেদন করা যাবে না\nকোনো বাড়ি পরিদর্শন লাগবে না; জামিনদার স্বেচ্ছাসেবকের যাচাই ও সুপারিশই যথেষ্ট"}'::jsonb where coll='proj' and id='qard' and data->>'qcrit' like '%৬ মাসের মধ্যে পরিশোধযোগ্য%';
update public.docs set data=(data - 'months')||'{"ask":{"type":"inst","days":60}}'::jsonb where coll='qh' and data ? 'months' and not (data ? 'ask') and not (data ? 'loan');

-- ---------- v8 -> v9: project cards, শিক্ষাবন্ধু under ইউনিয়ন স্কলারশিপ, Qard default 15 days / at most 4 instalments ----------
update public.docs set data=data||'{"icon":"","badge":"","card":[],"cardNote":"","parent":""}'::jsonb where coll='proj' and not (data ? 'card');
update public.docs set data=data||'{"icon":"cap","card":[{"l":"ধরন","v":"বৃত্তি পরীক্ষা"},{"l":"স্তর","v":"প্রাথমিক ও মাধ্যমিক"},{"l":"পুরস্কার","v":"সনদ ও নগদ"}],"cardNote":"শিক্ষাবন্ধু সহায়তাও এর অংশ"}'::jsonb where coll='proj' and id='scholar' and data->>'icon'='';
update public.docs set data=data||'{"icon":"hands","parent":"scholar"}'::jsonb where coll='proj' and id='sb' and data->>'parent'='';
update public.docs set data=data||'{"icon":"handheart","badge":"০% সুদ","card":[{"l":"ধরন","v":"সুদমুক্ত ঋণ"},{"l":"মেয়াদ","v":"১৫–৬০ দিন"},{"l":"সর্বোচ্চ","v":"২০,০০০৳"}],"cardNote":"জামিনদার: একজন কোর স্বেচ্ছাসেবক"}'::jsonb where coll='proj' and id='qard' and data->>'icon'='';
update public.docs d set data=d.data||jsonb_build_object('icon',v.i) from (values('alok','bulb'),('train','tools'),('health','health'),('env','leaf'),('social','people'),('sports','trophy')) v(id,i) where d.coll='proj' and d.id=v.id and d.data->>'icon'='';
update public.docs set data=data||'{"qdef":15,"qnmax":4}'::jsonb where coll='proj' and id='qard' and not (data ? 'qdef');
update public.docs set data=jsonb_set(data,'{qwhat}',to_jsonb(replace(data->>'qwhat','কিস্তিতে বা এককালীন পরিশোধ, মেয়াদ সর্বোচ্চ ৬০ দিন','কিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন পরিশোধ; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন'))) where coll='proj' and id='qard' and data ? 'qwhat';
update public.docs set data=jsonb_set(data,'{qcrit}',to_jsonb(replace(replace(data->>'qcrit','জাতীয় পরিচয়পত্র (NID) ও সচল মোবাইল নম্বর থাকতে হবে','জাতীয় পরিচয়পত্র (NID) বা জন্মনিবন্ধন সনদ এবং সচল মোবাইল নম্বর থাকতে হবে; আবেদনকারীর ছবি ঐচ্ছিক'),
  'সর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সর্বোচ্চ ৬০ দিন, কিস্তিতে বা এককালীন','সর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন; কিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন'))) where coll='proj' and id='qard' and data ? 'qcrit';

-- ---------- v9 -> v10: project hero (slides), আলোকবর্তিকা (coll 'alok', module 'alok'), people closed on home, project order ----------
update public.docs set data=jsonb_set(data,'{perm,alok}',to_jsonb(case when id='editor' then 'edit' when id in ('acct','exam','donor') then 'none' else coalesce(data#>>'{perm,proj}','none') end))
  where coll='roles' and jsonb_typeof(data->'perm')='object' and not (data->'perm' ? 'alok');
update public.docs set data=data||jsonb_build_object('hero','{"on":true,"tag":"","title":"","text":"","slides":[],"b1t":"","b1l":"","dim":45,"sec":6}'::jsonb) where coll='proj' and not (data ? 'hero');
update public.docs set data=data||'{"area":"শান্তিগঞ্জ উপজেলা","desc":"সমাজকে অনুপ্রাণিত করেছেন এমন মানুষের গল্প। দরগাপাশা ইউনিয়ন ও শান্তিগঞ্জ উপজেলার প্রতিটি ইউনিয়নে অসাধারণ অবদান রাখা মানুষদের জীবন ও কাজ আমরা লিখে রাখি; প্রত্যেকের জন্য আলাদা ফিচার পাতা। প্রতি বছর দেওয়া হয় আজীবন সম্মাননা ও সমাজসেবী পুরস্কার।","goals":"অনুপ্রেরণাদায়ী মানুষের জীবনের গল্প লেখা ও প্রকাশ\nপ্রত্যেকের নামে আলাদা ফিচার পাতা\nআজীবন সম্মাননা পুরস্কার\nসমাজসেবী পুরস্কার: সমাজসেবা, আইন ও বিচার, ক্রীড়া, শিক্ষা\nবছরভিত্তিক সম্মাননাপ্রাপ্তদের তালিকা সবার জন্য উন্মুক্ত","icon":"bulb","badge":"","card":[{"l":"ধরন","v":"জীবনের গল্প"},{"l":"সম্মাননা","v":"আজীবন ও সমাজসেবী"},{"l":"এলাকা","v":"শান্তিগঞ্জ উপজেলা"}],"cardNote":"অনুপ্রেরণাদায়ী মানুষের ফিচার পাতা"}'::jsonb||jsonb_build_object('link',coalesce(nullif(data->>'link',''),'#/alok'))
  where coll='proj' and id='alok' and data->>'desc' like '%শীঘ্রই যোগ করা হবে%';
update public.docs set data=data||jsonb_build_object('unions','["দরগাপাশা","পূর্ব পাগলা","পশ্চিম পাগলা","পূর্ব বীরগাঁও","পশ্চিম বীরগাঁও","জয়কলস","পাথারিয়া","শিমুলবাক"]'::jsonb) where coll='set' and id='main' and not (data ? 'unions');
update public.docs set data=data||'{"pplOpen":false}'::jsonb where coll='home' and id='main' and not (data ? 'pplOpen');
-- once: ইউনিয়ন স্কলারশিপ first, কর্জে হাসানা second, the rest keep their order (change it later by dragging in the admin)
update public.docs d set data=d.data||jsonb_build_object('order',o.n) from (
  select id, row_number() over (order by case id when 'scholar' then 0 when 'qard' then 1 else 2 end, coalesce(nullif(data->>'order','')::numeric,0), id) n
  from public.docs where coll='proj') o
  where d.coll='proj' and d.id=o.id and exists (select 1 from public.docs where coll='set' and id='main' and coalesce((data->>'mv')::int,0)<10);
update public.docs set data=data||'{"mv":10}'::jsonb where coll='set' and id='main' and coalesce((data->>'mv')::int,0)<10;

-- ---------- v10 -> v11: hero video / animation, page heroes, hidden people teams, project beneficiaries (admin only; removed from public_content);
-- only the System Admin may delete projects, programmes and programme years (policy docs_delete above) ----------
update public.docs set data=jsonb_set(data,'{hero}',(data->'hero')||'{"slides":[],"anim":"zoom","sec":6}'::jsonb) where coll='home' and id='main' and data ? 'hero' and not (data->'hero' ? 'slides');
update public.docs set data=data||'{"ph":{},"pplHide":[]}'::jsonb where coll='home' and id='main' and not (data ? 'ph');
update public.docs set data=data||'{"benef":[]}'::jsonb where coll='proj' and not (data ? 'benef');
update public.docs set data=jsonb_set(data,'{hero}',(data->'hero')||'{"video":"","anim":"zoom"}'::jsonb) where coll='proj' and data ? 'hero' and not (data->'hero' ? 'anim');

drop sequence if exists public.app_seq;

-- ---------- FIRST SUPER ADMIN ----------
-- 1) Supabase > Authentication > Users > "Add user" (email + password, tick "Auto Confirm User").
-- 2) Copy that user's UUID, then run this (edit the 3 values):
-- insert into public.profiles(user_id,uid,name,role,active) values ('PASTE-USER-UUID','you@example.com','Your Name','super',true);
-- Trustee and core-volunteer logins are added from the admin panel (Users). A core volunteer's login must be linked to
-- their person record (People, type স্বেচ্ছাসেবক, "কোর স্বেচ্ছাসেবক" ticked): that link (profiles.pid) is how the database
-- knows which কর্জে হাসানা applications they are the guarantor for.
