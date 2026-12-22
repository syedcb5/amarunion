/* Amar Union - shared data layer (public site + admin panel).
   LOCAL mode : config.js has no Supabase keys -> data in localStorage (same browser/origin). For testing only.
   CLOUD mode : config.js has Supabase URL + anon key -> real database (see supabase/schema.sql).
   Data model: see docs/DATA-MODEL.md (programmes `prog`, editions `ed` = programme x year, home page `home`). */
(function(){
'use strict';
const C=window.AU_CONFIG||{},CLOUD=!!(C.supabaseUrl&&C.supabaseKey),LK='au_db';
const IDS=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const PX='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const MODS=['set','home','proj','ppl','cm','news','spn','alok','prog','sch','apps','res','vol','edu','qard','acc','donor'];
/* Roles. `lvl` gives approval rights on শিক্ষাবন্ধু and কর্জে হাসানা: 'core' = first-level approval (and guarantor),
   'trustee' = final approval. Role 'super' (System Admin) can do everything. */
const DR=()=>{const P=f=>{const o={};MODS.forEach(m=>{o[m]=f(m)});return o};
 return[{id:'super',name:'সিস্টেম অ্যাডমিন',perm:'all'},
 {id:'trustee',name:'ট্রাস্টি',lvl:'trustee',perm:P(m=>['edu','qard','vol'].includes(m)?'edit':'view')},
 {id:'acct',name:'হিসাবরক্ষক',perm:P(m=>['acc','donor'].includes(m)?'edit':['proj','ppl','qard','edu','vol'].includes(m)?'view':'none')},
 {id:'core',name:'কোর স্বেচ্ছাসেবক',lvl:'core',perm:P(m=>['edu','qard','vol'].includes(m)?'edit':['set','home','news','spn','acc','donor'].includes(m)?'none':'view')},
 {id:'editor',name:'কনটেন্ট এডিটর',perm:P(m=>['set','home','proj','ppl','cm','news','spn','vol','alok'].includes(m)?'edit':'none')},
 {id:'exam',name:'পরীক্ষা কর্মকর্তা',perm:P(m=>['cm','prog','sch','apps','res'].includes(m)?'edit':'none')},
 {id:'viewer',name:'দর্শক (শুধু দেখা)',perm:P(()=>'view')},
 /* portal-only login (donors): they see only their own giving, pledges and the projects they are allowed to follow */
 {id:'donor',name:'দাতা',lvl:'donor',portal:true,perm:P(()=>'none')}]};
/* শিক্ষাবন্ধু statuses: new -> review -> rec (core volunteer recommended) -> approved (trustee) | rejected
   কর্জে হাসানা statuses: new -> gok (guarantor core volunteer accepted) -> rec (core recommended) -> approved (trustee) -> disb (paid out) -> closed (repaid) | rejected */
const SBS_ST=['new','review','rec','approved','rejected'],QH_ST=['new','gok','rec','approved','disb','closed','rejected'];
const NEED_LVL={rec:['core','trustee'],gok:['core'],approved:['trustee'],disb:['trustee'],closed:['core','trustee']};
const canSet=(role,st)=>!NEED_LVL[st]||(role&&(role.perm==='all'||NEED_LVL[st].includes(role.lvl)));
/* v8 repayment plan: type 'inst' (n equal instalments spread over the term) or 'once' (one-off at the end); days = term, at most QMAXD (60) days.
   loan = {amount, type, days, n, terms, start}. Loans made before v8 have {months} and keep the old monthly schedule. */
const QMAXD=60,QNMAX=4,QDEF=15,QPLAN={inst:'কিস্তিতে',once:'এককালীন'};
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
/* clean a plan; returns null if not valid. max = the project's own maximum term (never above 60) */
function qPlan(p,max){p=p||{};const M=Math.min(QMAXD,+max||QMAXD),type=QPLAN[p.type]?p.type:'',days=Math.round(+p.days||0),n=type=='once'?1:Math.round(+p.n||0);
 if(!type||!(days>=1&&days<=M)||!(n>=1&&n<=QNMAX)||(type=='inst'&&(n<2||n>days)))return null;return{type,days,n,terms:norm(p.terms).slice(0,500)}}
function qSched(x){const L=x&&x.loan;if(!L||!L.start||!+L.amount)return null;
 if(L.days){const n=L.type=='once'?1:Math.max(1,+L.n||1),inst=Math.ceil(+L.amount/n),paid=(x.pays||[]).reduce((s,p)=>s+(+p.a||0),0),now=Date.now(),rows=[];
  for(let i=1;i<=n;i++)rows.push({i,d:addDays(L.start,Math.round(+L.days*i/n)),a:i<n?inst:(+L.amount-inst*(n-1))});
  let cum=0,due=0;rows.forEach(r=>{cum+=r.a;r.cum=cum;r.paid=paid>=cum;if(new Date(r.d+'T23:59:59').getTime()<now)due=cum});
  const next=rows.find(r=>!r.paid)||null;return{rows,inst,paid,left:Math.max(0,+L.amount-paid),overdue:Math.max(0,due-paid),next,done:paid>=+L.amount,type:L.type,days:+L.days,end:rows[rows.length-1].d}}
 const n=Math.max(1,+L.months||6),inst=Math.ceil(+L.amount/n),paid=(x.pays||[]).reduce((s,p)=>s+(+p.a||0),0),now=Date.now(),rows=[];
 for(let i=1;i<=n;i++){const s0=new Date(L.start+'T12:00:00'),d=new Date(s0.getFullYear(),s0.getMonth()+i,1,12);d.setDate(Math.min(s0.getDate(),new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));const amt=i<n?inst:(+L.amount-inst*(n-1));rows.push({i,d:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),a:amt})}
 let cum=0,due=0;rows.forEach(r=>{cum+=r.a;r.cum=cum;r.paid=paid>=cum;if(new Date(r.d+'T23:59:59').getTime()<now)due=cum});
 const next=rows.find(r=>!r.paid)||null;return{rows,inst,paid,left:Math.max(0,+L.amount-paid),overdue:Math.max(0,due-paid),next,done:paid>=+L.amount}}
const SUBJ=()=>[{n:'বাংলা',m:20},{n:'ইংরেজি',m:20},{n:'গণিত',m:20},{n:'বিজ্ঞান',m:20},{n:'সাধারণ জ্ঞান',m:20}];
const INST='১) কার্ডটি পরীক্ষার দিন সঙ্গে আনুন ও কেন্দ্রে দেখান। ২) কার্ডের তথ্যে ভুল থাকলে আগেই যোগাযোগ করুন। ৩) পরীক্ষকের নির্দেশনা মেনে চলুন।';
const PROG=()=>[
 {id:'shikkhabondhu',name:'শিক্ষাবন্ধু',en:'ShikkhaBondhu',type:'support',prefix:'SB',order:1,show:true,icon:'hands',img:'',
  short:'আর্থিকভাবে অসচ্ছল শিক্ষার্থীরা পড়ালেখার সহায়তার জন্য আবেদন করতে পারে। যাচাই করে আমরা আবেদন অনুমোদন করি।',
  sponsors:[],videos:[],desc:'শিক্ষাবন্ধু আমার ইউনিয়ন-দরগাপাশার একটি শিক্ষা সহায়তা প্রকল্প। আর্থিক অসচ্ছলতার কারণে যেন কোনো শিক্ষার্থীর পড়ালেখা বন্ধ না হয়, সেই লক্ষ্যে অসচ্ছল পরিবারের শিক্ষার্থীরা অনলাইনে সহায়তার আবেদন করতে পারে। আবেদন যাচাই (প্রয়োজনে বাড়ি পরিদর্শন) শেষে অনুমোদিত শিক্ষার্থীদের পরীক্ষার ফি, বেতন, বই-খাতা ও শিক্ষা উপকরণ বা মাসিক বৃত্তি দেওয়া হয়।',
  elig:'দরগাপাশা ইউনিয়নের আর্থিকভাবে অসচ্ছল পরিবারের যেকোনো শ্রেণির শিক্ষার্থী।',
  types:['পরীক্ষার ফি / বেতন','বই-খাতা ও শিক্ষা উপকরণ','মাসিক শিক্ষাবৃত্তি','অন্যান্য']},
 {id:'primary',name:'প্রাথমিক বৃত্তি পরীক্ষা',en:'Scholarship Exam (Primary School)',type:'exam',prefix:'PS',order:2,show:true,icon:'cap',img:'',
  short:'প্রাথমিক স্তরের মেধাবী শিক্ষার্থীদের জন্য প্রতি বছর মেধা বৃত্তি পরীক্ষা। সনদ, উপহার ও নগদ পুরস্কার।',
  desc:'শান্তিগঞ্জ উপজেলার প্রাথমিক বিদ্যালয়ের শিক্ষার্থীদের জন্য প্রতি বছর অনুষ্ঠিত মেধা বৃত্তি পরীক্ষা। অনলাইনে রেজিস্ট্রেশন, অ্যাডমিট কার্ড, ফলাফল, অনলাইন সনদ ও সফল শিক্ষার্থীদের তালিকা।',
  cls:['পঞ্চম','চতুর্থ','তৃতীয়','দ্বিতীয়','প্রথম']},
 {id:'high',name:'মাধ্যমিক স্কলারশিপ',en:'Scholarship (High School)',type:'exam',prefix:'HS',order:3,show:true,icon:'medal',img:'',
  short:'মাধ্যমিক স্তরের মেধাবী শিক্ষার্থীদের জন্য প্রতি বছর স্কলারশিপ পরীক্ষা। সনদ ও সফল শিক্ষার্থীদের তালিকা।',
  desc:'মাধ্যমিক বিদ্যালয়ের মেধাবী শিক্ষার্থীদের জন্য বার্ষিক স্কলারশিপ পরীক্ষা। শ্রেণি, বিষয়, নম্বর ও পুরস্কারের বিস্তারিত শীঘ্রই ঘোষণা করা হবে।',
  cls:['দশম','নবম','অষ্টম','সপ্তম','ষষ্ঠ']}];
const exEd=(prog,year,o)=>({id:prog+'-'+year,prog,year,show:true,open:false,start:'',end:'',exam:'ঘোষণা হবে',center:'ঘোষণা হবে',elig:'',need:'শিক্ষার্থীর ছবি, জন্মনিবন্ধন সনদ, প্রধান শিক্ষকের নাম ও মোবাইল নম্বর।',cls:'',subjects:SUBJ(),total:100,pub:false,slist:false,pz:{gold:0,g1:0,g2:0,g3:0},ct:{gold:0,g1:0,g2:0,g3:0},med:'',inst:INST,goldCrit:false,signs:['পরীক্ষা নিয়ন্ত্রক','সভাপতি'],videos:[],seq:0,...(o||{})});
const HOME=()=>({
 notices:[{id:'nt1',text:'শিক্ষাবন্ধু ২০২৭: আর্থিকভাবে অসচ্ছল শিক্ষার্থীদের সহায়তার আবেদন চলছে।',link:'#/scholarship/shikkhabondhu/2027/apply',end:'',show:true},{id:'nt2',text:'প্রাথমিক বৃত্তি পরীক্ষা ২০২৬-এর ফলাফল ও সফল শিক্ষার্থীদের তালিকা প্রকাশিত হয়েছে।',link:'#/scholarship/primary/2026/success',end:'',show:true}],
 hero:{tag:'শান্তিগঞ্জ উপজেলা, সুনামগঞ্জ',title:'শিক্ষায় এগিয়ে',title2:'দরগাপাশা ইউনিয়ন',text:'শিক্ষা, স্বাস্থ্য, পরিবেশ ও সমাজকল্যাণে সবাই মিলে আমরা গড়ছি একটি সমৃদ্ধ ইউনিয়ন।',img:'img/hero.jpg',b1t:'ইউনিয়ন স্কলারশিপ',b1l:'#/scholarship',b2t:'আমাদের প্রকল্প',b2l:'#/projects',showReg:true,
  /* background of the whole hero: bg = 'none' | 'image' | 'video'. bgImg = uploaded image (data URL) or URL; bgVideo = .mp4/.webm URL (e.g. a stock video) or a YouTube link; dim = darkening 0-80 (%) */
  bg:'none',bgImg:'',bgVideo:'',dim:45,
  /* v11: several pictures (slides [{img,cap}]) = slideshow every `sec` s; one picture gets `anim` (API.ANIMS) */
  slides:[],anim:'zoom',sec:6},
 quick:[['pen','স্কলারশিপ রেজিস্ট্রেশন','#/scholarship'],['idcard','অ্যাডমিট কার্ড','#/scholarship/primary/2026/admit'],['chart','ফলাফল','#/scholarship/primary/2026/result'],['cert','অনলাইন সনদ','#/scholarship/primary/2026/cert'],['trophy','সফল শিক্ষার্থী','#/scholarship/primary/2026/success'],['hands','শিক্ষাবন্ধু আবেদন','#/scholarship/shikkhabondhu'],['handheart','কর্জে হাসানা','#/qard'],['volunteer','স্বেচ্ছাসেবক হোন','#/apply'],['phone','যোগাযোগ','#/about/contact']].map((q,i)=>({id:'q'+i,icon:q[0],label:q[1],link:q[2],show:true})),
 about:{title:'আমাদের সম্পর্কে',text:'আমার ইউনিয়ন-দরগাপাশা একটি অরাজনৈতিক, অলাভজনক সামাজিক সংগঠন। দরগাপাশা ইউনিয়নের শিক্ষা, স্বাস্থ্য, পরিবেশ ও সমাজকল্যাণে স্থানীয় ও প্রবাসী সবাইকে নিয়ে আমরা কাজ করি।',mission:'মেধাবী ও অসচ্ছল শিক্ষার্থীদের পাশে দাঁড়ানো এবং ইউনিয়নের মানুষের জীবনমান উন্নয়ন।',vision:'সুশিক্ষিত, সুস্থ ও সমৃদ্ধ দরগাপাশা ইউনিয়ন।',img:'',stats:[{n:'৩০০+',l:'শিক্ষার্থী'},{n:'৬',l:'প্রকল্প'},{n:'৫০+',l:'স্বেচ্ছাসেবক'}]},
 union:{title:'দরগাপাশা ইউনিয়ন পরিচিতি',text:'দরগাপাশা সুনামগঞ্জ জেলার শান্তিগঞ্জ উপজেলার একটি ইউনিয়ন। (ইউনিয়নের ইতিহাস, ভৌগোলিক অবস্থান ও বিশেষত্ব নিয়ে বিস্তারিত লেখা অ্যাডমিন প্যানেল থেকে যোগ করুন।)',facts:[{l:'উপজেলা',v:'শান্তিগঞ্জ'},{l:'জেলা',v:'সুনামগঞ্জ'},{l:'বিভাগ',v:'সিলেট'},{l:'গ্রাম',v:'তথ্য যোগ করা হবে'},{l:'জনসংখ্যা',v:'তথ্য যোগ করা হবে'},{l:'শিক্ষাপ্রতিষ্ঠান',v:'তথ্য যোগ করা হবে'}],map:'',img:''},
 sec:{quick:true,projects:true,people:true,about:true,union:true,news:true},
 /* v10: people on the home page start closed (a button opens the cards); pplOpen:true shows them at once */
 pplOpen:false,
 /* v11: page heroes of the main pages (API.PAGES), and people teams hidden on the website (types, e.g. ['trustee','director']) */
 ph:{},pplHide:[]});
/* People types shown under "আমাদের মানুষ" (About us). `core:true` on a volunteer = core volunteer (can be a কর্জে হাসানা guarantor). */
const PTYPES=[['advisor','উপদেষ্টা'],['trustee','ট্রাস্টি'],['director','পরিচালক'],['donor','দাতা'],['vol','স্বেচ্ছাসেবক']];
const QARD=()=>({qmax:20000,qdays:60,qdef:15,qnmax:4,pilotEnd:'2027-06-30',
 qnoint:'শূন্য সুদ: কোনো সুদ, সার্ভিস চার্জ বা লাভ নেই। যত টাকা নেবেন, ঠিক তত টাকাই ফেরত দেবেন।',
 qwhy:'বিয়ে, চিকিৎসা, দুর্যোগ বা সন্তানের পড়াশোনার মতো হঠাৎ প্রয়োজনে আমাদের ইউনিয়নের অনেক পরিবারকে চড়া সুদে ধার নিতে হয় বা জিনিসপত্র বন্ধক রাখতে হয়। সুদের এই বোঝা পরিবারকে আরও দুর্বল করে দেয়।\nতাই আমার ইউনিয়ন-দরগাপাশা সম্পূর্ণ সুদমুক্ত কর্জে হাসানা চালু করেছে, যাতে প্রতিবেশী প্রতিবেশীর পাশে দাঁড়াতে পারে, আর ফেরত আসা টাকা দিয়ে পরের পরিবারকেও সহায়তা করা যায়।',
 qislam:'ইসলামে কর্জে হাসানা (উত্তম ঋণ) হলো এমন ঋণ যা শুধু আল্লাহর সন্তুষ্টির জন্য দেওয়া হয়, এবং ফেরত নেওয়ার সময় মূল টাকার বেশি কিছুই নেওয়া হয় না। ঋণের ওপর যেকোনো অতিরিক্ত অর্থ বা সুবিধার শর্ত সুদ (রিবা), যা কুরআন ও হাদিসে কঠোরভাবে নিষিদ্ধ।\nঅভাবী মানুষকে ঋণ দিয়ে তার কষ্ট লাঘব করা, এবং পরিশোধে অসুবিধা হলে তাকে সময় দেওয়া, ইসলামে অত্যন্ত সওয়াবের কাজ।',
 qrefs:'কে আছে যে আল্লাহকে উত্তম ঋণ (কর্জে হাসানা) দেবে, যাতে তিনি তা তার জন্য বহুগুণ বাড়িয়ে দেন?|সূরা আল-বাকারা ২:২৪৫ (আরও দেখুন: সূরা আল-হাদিদ ৫৭:১১, সূরা আত-তাগাবুন ৬৪:১৭)\nআল্লাহ ব্যবসাকে হালাল করেছেন এবং সুদকে হারাম করেছেন।|সূরা আল-বাকারা ২:২৭৫\nঋণগ্রহীতা যদি অভাবগ্রস্ত হয়, তবে সচ্ছলতা আসা পর্যন্ত তাকে সময় দাও; আর যদি মাফ করে দাও, তবে তা তোমাদের জন্য আরও উত্তম।|সূরা আল-বাকারা ২:২৮০\nনির্দিষ্ট মেয়াদের জন্য ঋণের লেনদেন করলে তা লিখে রাখো।|সূরা আল-বাকারা ২:২৮২\nসৎকর্ম ও তাকওয়ার কাজে একে অপরকে সাহায্য করো।|সূরা আল-মায়িদা ৫:২\nযে ব্যক্তি কোনো মুমিনের দুনিয়ার একটি কষ্ট দূর করে, আল্লাহ কিয়ামতের দিন তার একটি কষ্ট দূর করবেন; বান্দা যতক্ষণ তার ভাইয়ের সাহায্যে থাকে, আল্লাহ ততক্ষণ তার সাহায্যে থাকেন।|সহিহ মুসলিম, হাদিস ২৬৯৯\nরাসুলুল্লাহ (সা.) সুদ গ্রহীতা, সুদ দাতা, সুদের লেখক ও এর দুই সাক্ষীকে অভিশাপ দিয়েছেন এবং বলেছেন, তারা সবাই সমান।|সহিহ মুসলিম, হাদিস ১৫৯৮\nএক ব্যক্তি মানুষকে ঋণ দিত এবং তার কর্মচারীকে বলত: অভাবী কারও কাছে গেলে তাকে ছাড় দিও, হয়তো আল্লাহ আমাদের ছাড় দেবেন। ফলে আল্লাহ তাকে ক্ষমা করে দেন।|সহিহ বুখারি, হাদিস ২০৭৮',
 qben:'দরগাপাশা ইউনিয়নের যেসব পরিবার বিয়ে, চিকিৎসা, দুর্যোগ, সন্তানের শিক্ষা বা অন্য কোনো বিশেষ প্রয়োজনে সাময়িক আর্থিক সংকটে পড়েছে।',
 qhow:'অনলাইনে আবেদন করুন এবং একজন কোর স্বেচ্ছাসেবককে জামিনদার হিসেবে নির্বাচন করুন\nজামিনদার কোর স্বেচ্ছাসেবক যাচাই করে অনলাইনে সম্মতি দেন; কোনো বাড়ি পরিদর্শন (হোম ভিজিট) লাগে না\nস্বেচ্ছাসেবক আপনার সঙ্গে মিলে পরিশোধের ধরন (কিস্তিতে বা এককালীন) ও মেয়াদ (সর্বোচ্চ ৬০ দিন) প্রস্তাব করে সুপারিশ করেন\nট্রাস্টি পরিশোধের শর্ত যাচাই বা প্রয়োজনে সংশোধন করে চূড়ান্ত অনুমোদন দেন\nঅনুমোদনের পর ঋণ দেওয়া হয়; নির্ধারিত তারিখে ঠিক যত টাকা নিয়েছেন তত টাকাই ফেরত দেবেন',
 qwhat:'সুদমুক্ত ঋণ (কর্জে হাসানা) সর্বোচ্চ ২০,০০০ টাকা\nকিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন পরিশোধ; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন\nকোনো সুদ, সার্ভিস চার্জ বা লাভ নেই\nপরিশোধের তারিখের আগে মনে করিয়ে দেওয়া হবে\nফেরত আসা টাকায় পরবর্তী আবেদনকারীকে সহায়তা',
 qguar:'আবেদন ফরমে আমাদের কোর স্বেচ্ছাসেবকদের তালিকা থেকে এমন একজনকে বেছে নিন, যিনি আপনাকে ও আপনার পরিবারকে ব্যক্তিগতভাবে চেনেন\nআবেদনের আগে তাঁর সঙ্গে কথা বলে নিন; তিনি সম্মতি না দিলে আবেদন এগোবে না\nজামিনদার আপনার পরিচয়, প্রয়োজন ও পরিশোধের সামর্থ্য যাচাই করবেন; এর জন্য বাড়ি পরিদর্শন লাগে না\nজামিনদারই আপনার সঙ্গে আলোচনা করে পরিশোধের ধরন ও মেয়াদ প্রস্তাব করবেন\nঋণ অনুমোদন ও সময়মতো পরিশোধের প্রধান দায়িত্ব ও জবাবদিহি জামিনদার স্বেচ্ছাসেবকের',
 qcrit:'দরগাপাশা ইউনিয়নের স্থায়ী বাসিন্দা হতে হবে, বয়স ১৮ বছর বা তার বেশি\nজাতীয় পরিচয়পত্র (NID) বা জন্মনিবন্ধন সনদ এবং সচল মোবাইল নম্বর থাকতে হবে; আবেদনকারীর ছবি ঐচ্ছিক\nপ্রয়োজনটি বিশেষ ও প্রকৃত হতে হবে (বিয়ে, চিকিৎসা, দুর্যোগ, সন্তানের শিক্ষা ইত্যাদি)\nএকজন কোর স্বেচ্ছাসেবক জামিনদার হতে হবে; জামিনদার ছাড়া আবেদন গ্রহণযোগ্য নয়\nসর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন; কিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন\nএকসঙ্গে একটির বেশি কর্জে হাসানা নেওয়া যাবে না; আগের ঋণ বকেয়া থাকলে নতুন আবেদন করা যাবে না\nকোনো বাড়ি পরিদর্শন লাগবে না; জামিনদার স্বেচ্ছাসেবকের যাচাই ও সুপারিশই যথেষ্ট',
 qocc:['বিয়ে','চিকিৎসা','দুর্যোগ / ক্ষতি','সন্তানের শিক্ষা','ছোট ব্যবসা','অন্যান্য']});
/* v9 project card (home page carousel), all editable in the admin: icon (API.svg name), badge (short label on the picture),
   card = up to 3 {l: label, v: value} shown in the info bar (empty = বিভাগ / অবস্থা / এলাকা), cardNote = one line under it.
   parent = id of a parent project: such a project (e.g. শিক্ষাবন্ধু under ইউনিয়ন স্কলারশিপ) is not listed on its own. */
const PCARD={scholar:{icon:'cap',badge:'',card:[{l:'ধরন',v:'বৃত্তি পরীক্ষা'},{l:'স্তর',v:'প্রাথমিক ও মাধ্যমিক'},{l:'পুরস্কার',v:'সনদ ও নগদ'}],cardNote:'শিক্ষাবন্ধু সহায়তাও এর অংশ'},
 sb:{icon:'hands',parent:'scholar'},alok:{icon:'bulb',badge:'',card:[{l:'ধরন',v:'জীবনের গল্প'},{l:'সম্মাননা',v:'আজীবন ও সমাজসেবী'},{l:'এলাকা',v:'শান্তিগঞ্জ উপজেলা'}],cardNote:'অনুপ্রেরণাদায়ী মানুষের ফিচার পাতা'},train:{icon:'tools'},health:{icon:'health'},env:{icon:'leaf'},social:{icon:'people'},sports:{icon:'trophy'},
 qard:{icon:'handheart',badge:'০% সুদ',card:[{l:'ধরন',v:'সুদমুক্ত ঋণ'},{l:'মেয়াদ',v:'১৫–৬০ দিন'},{l:'সর্বোচ্চ',v:'২০,০০০৳'}],cardNote:'জামিনদার: একজন কোর স্বেচ্ছাসেবক'}};
/* v10: every project page opens with its own hero. slides = [{img,cap}] (pictures change every `sec` seconds); empty title/text = project title/description */
const PHERO=()=>({on:true,tag:'',title:'',text:'',slides:[],video:'',anim:'zoom',b1t:'',b1l:'',dim:45,sec:6});
/* v11 hero media: video (.mp4/.webm URL or YouTube link) is used instead of pictures; several pictures = slideshow;
   one picture = still picture with `anim`. Page heroes for the main pages: home.ph[key] (same shape as PHERO), keys in PAGES. */
const ANIMS={zoom:'ধীরে জুম-ইন',zoomout:'ধীরে জুম-আউট',pan:'ধীরে পাশে সরে যাওয়া',fade:'ধীরে ফুটে ওঠা',none:'কোনো অ্যানিমেশন নয়'};
const PAGES=[['projects','প্রকল্পসমূহ'],['scholarship','ইউনিয়ন স্কলারশিপ'],['about','আমাদের সম্পর্কে'],['people','আমাদের মানুষ'],['committee','পরীক্ষা কমিটি'],['news','সংবাদ ও নোটিশ'],['find','খুঁজুন'],['apply','আবেদন ও স্বেচ্ছাসেবক']];
const pageHero=(home,k)=>({...PHERO(),on:false,...(((home||{}).ph||{})[k]||{})});
/* v11 beneficiaries of a project (admin only, never public): proj.benef = [{id,name,village,mobile,what,amount,date,note}] */
const BNF_F=[['name','নাম'],['village','গ্রাম / ঠিকানা'],['mobile','মোবাইল'],['what','কী সহায়তা'],['amount','পরিমাণ (৳)'],['date','তারিখ'],['note','মন্তব্য']];
/* v10 আলোকবর্তিকা (coll 'alok'): stories of people who inspire the community, one feature page each (#/alok/<id>),
   and the yearly awards. award = {type:'life'|'social', cat (social award only):'social'|'law'|'sports'|'edu', year, note} */
const AWARDS={life:'আজীবন সম্মাননা',social:'সমাজসেবী পুরস্কার'},AW_CAT={social:'সমাজসেবা',law:'আইন ও বিচার',sports:'ক্রীড়া',edu:'শিক্ষা'};
/* unions of Shantiganj Upazila (editable in Settings) */
const UNIONS=['দরগাপাশা','পূর্ব পাগলা','পশ্চিম পাগলা','পূর্ব বীরগাঁও','পশ্চিম বীরগাঁও','জয়কলস','পাথারিয়া','শিমুলবাক'];
const awName=a=>a?(AWARDS[a.type]||'')+(a.type=='social'&&AW_CAT[a.cat]?' ('+AW_CAT[a.cat]+')':''):'';
const ALOKP=()=>({cat:'শিক্ষা ও সংস্কৃতি',area:'শান্তিগঞ্জ উপজেলা',link:'#/alok',desc:'সমাজকে অনুপ্রাণিত করেছেন এমন মানুষের গল্প। দরগাপাশা ইউনিয়ন ও শান্তিগঞ্জ উপজেলার প্রতিটি ইউনিয়নে অসাধারণ অবদান রাখা মানুষদের জীবন ও কাজ আমরা লিখে রাখি; প্রত্যেকের জন্য আলাদা ফিচার পাতা। প্রতি বছর দেওয়া হয় আজীবন সম্মাননা ও সমাজসেবী পুরস্কার।',
 goals:'অনুপ্রেরণাদায়ী মানুষের জীবনের গল্প লেখা ও প্রকাশ\nপ্রত্যেকের নামে আলাদা ফিচার পাতা\nআজীবন সম্মাননা পুরস্কার\nসমাজসেবী পুরস্কার: সমাজসেবা, আইন ও বিচার, ক্রীড়া, শিক্ষা\nবছরভিত্তিক সম্মাননাপ্রাপ্তদের তালিকা সবার জন্য উন্মুক্ত',...PCARD.alok});
const ALOK=()=>[];
/* project status: a 'সম্পন্ন' (completed) project leaves the home page and is listed under "সম্পন্ন প্রকল্প" on the projects page */
const PSTAT=['চলমান','আবেদন চলছে','পরিকল্পনাধীন','শীঘ্রই আসছে','সম্পন্ন'];
const isDone=p=>!!p&&(p.status=='সম্পন্ন'||p.done===true);
const SEED=()=>({roles:DR(),log:[],apps:[],vol:[],edu:[],qh:[],acct:[],tx:[],bill:[],pledge:[],pexp:[],vch:[],
users:[],
set:{name:'আমার ইউনিয়ন-দরগাপাশা',tag:'সুশিক্ষায় গড়ুন জাতি, সততায় গড়ুন দেশ, সাম্য-মৈত্রী-ঐক্যে গড়ুন ইউনিয়নের পরিবেশ',phone:'+447984983421',email:'amarunion.org@gmail.com',addr:'দরগাপাশা-৩০০১, শান্তিগঞ্জ, সুনামগঞ্জ',fb:'https://www.facebook.com/amaruniondargapasha',unions:UNIONS.slice(),mv:10,acc:ACCSET()},
home:HOME(),prog:PROG(),alok:ALOK(),
ed:[exEd('primary',2026,{nop:'US26',open:false,start:'2026-10-11',end:'2026-10-25',exam:'নভেম্বর ২০২৬ (তারিখ ঘোষণা হবে)',center:'শান্তিগঞ্জ উপজেলা (কেন্দ্র নির্ধারণাধীন)',elig:'শান্তিগঞ্জ উপজেলার স্কুলের মেধাবী ছাত্র-ছাত্রী',cls:'পঞ্চম',pz:{gold:10000,g1:5000,g2:3000,g3:1500},ct:{gold:1,g1:5,g2:10,g3:14},med:'উত্তীর্ণ প্রত্যেক শিক্ষার্থীর ১ জন অভিভাবককে বিশেষ সম্মাননা মেডেল দেওয়া হবে।',goldCrit:true}),
 exEd('high',2027,{elig:'মাধ্যমিক বিদ্যালয়ের মেধাবী শিক্ষার্থী (শ্রেণি ঘোষণা হবে)',cls:'অষ্টম'}),
 {id:'shikkhabondhu-2027',prog:'shikkhabondhu',year:2027,show:true,open:true,start:'2026-12-01',end:'2027-01-31',note:'আবেদন যাচাই শেষে মোবাইলে জানানো হবে। আবেদন নম্বর ও মোবাইল নম্বর দিয়ে অবস্থা দেখা যাবে।',seq:0}],
proj:[['scholar','স্কলারশিপ বৃত্তি','ইউনিয়ন স্কলারশিপ','প্রাথমিক ও মাধ্যমিক স্তরের মেধাবী শিক্ষার্থীদের জন্য বার্ষিক বৃত্তি পরীক্ষা। সনদ, উপহার ও নগদ পুরস্কার।','চলমান','শান্তিগঞ্জ উপজেলা','শিক্ষার্থীদের পড়ালেখায় মনোযোগ বাড়ানো\nমেধাবীদের সনদ, উপহার ও নগদ পুরস্কারে সম্মান\nঅভিভাবক সম্মাননা মেডেল\nঅনলাইনে রেজিস্ট্রেশন, অ্যাডমিট কার্ড, ফলাফল ও সনদ','#/scholarship'],
 ['sb','শিক্ষা সহায়তা','শিক্ষাবন্ধু','আর্থিকভাবে অসচ্ছল শিক্ষার্থীদের পরীক্ষার ফি, বেতন, শিক্ষা উপকরণ ও শিক্ষাবৃত্তিতে আবেদনের ভিত্তিতে যাচাই করে সহায়তা।','আবেদন চলছে','দরগাপাশা ইউনিয়ন','পরীক্ষার ফরম ও বেতনে সহায়তা\nশিক্ষা উপকরণ কিনে দেওয়া\nমাসিক শিক্ষাবৃত্তি\nযাচাই করে সরাসরি সহায়তা','#/scholarship/shikkhabondhu'],
 ['alok','শিক্ষা ও সংস্কৃতি','আলোকবর্তিকা','আলোকবর্তিকা প্রকল্পের বিস্তারিত তথ্য শীঘ্রই যোগ করা হবে।','চলমান','দরগাপাশা ইউনিয়ন','প্রকল্পের লক্ষ্য ও কার্যক্রম অ্যাডমিন প্যানেল থেকে যোগ করুন',''],
 ['train','প্রশিক্ষণ','কারিগরি প্রশিক্ষণ','কম্পিউটার ও ইংরেজি ভাষার বিনামূল্যে প্রশিক্ষণ।','পরিকল্পনাধীন','দরগাপাশা ইউনিয়ন','কম্পিউটার প্রশিক্ষণ\nইংরেজি ভাষা প্রশিক্ষণ',''],
 ['health','স্বাস্থ্য','স্বাস্থ্য সেবা','মেডিকেল ক্যাম্প, চক্ষু শিবির ও অসুস্থদের সহায়তা।','চলমান','দরগাপাশা ইউনিয়ন','মেডিকেল ক্যাম্প ও চক্ষু শিবির\nঅসুস্থদের সহায়তা ও ঔষধ',''],
 ['env','পরিবেশ','বৃক্ষরোপণ ও চারা বিতরণ','পরিবেশ রক্ষায় বৃক্ষরোপণ ও চারা বিতরণ।','চলমান','দরগাপাশা ইউনিয়ন','বৃক্ষরোপণ\nচারা বিতরণ',''],
 ['social','সমাজকল্যাণ','সামাজিক বেষ্টনী','ইয়াতিম ও মিসকিনদের জন্য সহযোগিতা তহবিল।','চলমান','দরগাপাশা ইউনিয়ন','বিভিন্ন ভাতার ব্যবস্থা\nইয়াতিম ও মিসকিনদের তহবিল',''],
 ['qard','সমাজকল্যাণ','কর্জে হাসানা','দরগাপাশা ইউনিয়নের মানুষের বিশেষ প্রয়োজনে (বিয়ে, চিকিৎসা, দুর্যোগ ইত্যাদি) সর্বোচ্চ ২০,০০০ টাকা সুদমুক্ত ঋণ। ৬ মাসের পাইলট প্রকল্প।','আবেদন চলছে','দরগাপাশা ইউনিয়ন','বিশেষ প্রয়োজনে সুদমুক্ত ঋণ\nকোর স্বেচ্ছাসেবক জামিনদার\nট্রাস্টির চূড়ান্ত অনুমোদন\nসহজ মাসিক কিস্তি','#/qard'],
 ['sports','খেলাধুলা','খেলাধুলা','ইউনিয়নের তরুণদের জন্য খেলাধুলা ও টুর্নামেন্ট আয়োজন। শীঘ্রই আসছে।','শীঘ্রই আসছে','দরগাপাশা ইউনিয়ন','খেলাধুলার সামগ্রী বিতরণ\nআন্তঃগ্রাম টুর্নামেন্ট','']].map((p,i)=>({id:p[0],cat:p[1],title:p[2],desc:p[3],status:p[4],area:p[5],goals:p[6],link:p[7],period:'',img:'',icon:'',badge:'',card:[],cardNote:'',parent:'',...(PCARD[p[0]]||{}),...(p[0]=='alok'?ALOKP():{}),benef:[],hero:PHERO(),order:({scholar:1,qard:2})[p[0]]||i+2,show:true,sponsors:[],donors:[],spnNote:'',videos:[],appStart:'',appEnd:'',...(p[0]=='qard'?{...QARD(),period:'৬ মাস (পাইলট)',appStart:'2026-12-15',appEnd:'2027-03-31'}:{})})),
ppl:[],
cm:[],
news:[]});
const seed=demo=>{const d=SEED();d.spn=[{id:'s1',name:'AJ Foundation',img:'',show:true},{id:'s2',name:'Syedshab Foundation',img:'',show:true}];return d};
/* ---------- migration from the single-exam (v1) data ---------- */
function migrate(d){if(!d)return d;let ch=false;const dflt=SEED();
 /* data already at v10+ (set.mv) never gets built-in projects re-added: the System Admin may have deleted them */
 const old=!(d.set&&+d.set.mv>=10);
 if(!d.home){d.home=dflt.home;if(d.set&&d.set.notice){d.home.notices=[{id:'nt0',text:d.set.notice,link:'',end:'',show:d.set.noticeShow!==false}]}ch=true}
 if(!d.prog||!d.prog.length){d.prog=PROG();ch=true}
 if(!d.ed||!d.ed.length){d.ed=dflt.ed.filter(e=>e.prog!='primary');const s=d.sch||{};
  d.ed.unshift(exEd('primary',2026,{nop:'US26',open:s.open!==false,start:s.start||'2026-10-11',end:s.end||'2026-10-25',exam:s.exam||'ঘোষণা হবে',center:s.center||'ঘোষণা হবে',elig:s.elig||'',cls:s.cls||'পঞ্চম',total:+s.total||100,pub:!!s.pub,pz:s.pz||{gold:0,g1:0,g2:0,g3:0},ct:s.ct||{gold:0,g1:0,g2:0,g3:0},med:s.med||'',goldCrit:true,seq:Math.max(+d.seq||0,...(d.apps||[]).map(a=>+String(a.no||'').split('-')[1]||0))}));ch=true}
 if(d.sch){delete d.sch;ch=true}if('seq' in d){delete d.seq;ch=true}
 (d.apps||[]).forEach(a=>{if(!a.ed){a.ed='primary-2026';a.prog='primary';a.year=2026;if(a.pubok===undefined)a.pubok=false;ch=true}});
 const sbe=d.ed.find(e=>e.prog=='shikkhabondhu');
 (d.edu||[]).forEach(a=>{if(!a.ed&&sbe){a.ed=sbe.id;a.prog='shikkhabondhu';a.year=sbe.year;a.no=a.no||('SB'+String(sbe.year).slice(2)+'-'+String(++sbe.seq).padStart(4,'0'));a.st=({'নতুন':'new','যাচাই চলছে':'review','অনুমোদিত':'approved','বাতিল':'rejected'})[a.st]||(['new','review','approved','rejected'].includes(a.st)?a.st:'new');a.reason=a.reason||a.note||'';a.village=a.village||a.addr||'';a.hist=a.hist||[];a.pays=a.pays||[];ch=true}});
 (d.proj||[]).forEach((p,i)=>{if(p.order===undefined){p.order=i+1;ch=true}if(p.img===undefined){p.img='';ch=true}if(p.link=='#/apply/edu'){p.link='#/scholarship/shikkhabondhu';ch=true}});
 if(old&&d.proj&&!d.proj.some(p=>p.id=='alok'||/আলোকবর্তিকা/.test(p.title))){d.proj.push({...dflt.proj.find(p=>p.id=='alok'),order:d.proj.length+1});ch=true}
 if(old&&d.proj&&!d.proj.some(p=>p.id=='sports'||/খেলাধুলা/.test(p.title))){d.proj.push({...dflt.proj.find(p=>p.id=='sports'),order:d.proj.length+1});ch=true}
 (d.roles||[]).forEach(r=>{if(r.perm&&r.perm!=='all'){if(!r.perm.home){r.perm.home=r.perm.set||'none';ch=true}if(!r.perm.prog){r.perm.prog=r.perm.sch||'none';ch=true}}});
 /* v2 -> v3: roles, people section, Qard-e-Hasanah, per-project sponsors/videos */
 if(!d.qh){d.qh=[];ch=true}
 if(old&&d.proj&&!d.proj.some(p=>p.id=='qard')){d.proj.push({...dflt.proj.find(p=>p.id=='qard'),order:d.proj.length+1});ch=true}
 if(d.roles){(d.roles||[]).forEach(r=>{if(r.perm&&r.perm!=='all'&&!r.perm.qard){r.perm.qard=r.perm.edu||'none';ch=true}});
  const sp=d.roles.find(r=>r.id=='super');if(sp&&sp.name=='সুপার অ্যাডমিন'){sp.name='সিস্টেম অ্যাডমিন';ch=true}
  DR().filter(r=>r.lvl&&!d.roles.some(x=>x.id==r.id)).forEach(r=>{d.roles.push(r);ch=true})}
 if(d.home&&d.home.sec&&d.home.sec.people===undefined){d.home.sec.people=d.home.sec.trustees!==false;delete d.home.sec.trustees;delete d.home.sec.current;ch=true}
 if(d.home&&d.home.hero&&d.home.hero.bg===undefined){Object.assign(d.home.hero,{bg:'none',bgImg:'',bgVideo:'',dim:45});ch=true}
 /* v3 -> v4: accounts, donors/members, volunteer approval */
 ['acct','tx','bill','pledge'].forEach(k=>{if(!d[k]){d[k]=[];ch=true}});
 if(d.set&&!d.set.acc){d.set.acc=ACCSET();ch=true}
 const VM={'নতুন':'new','যাচাই চলছে':'review','অনুমোদিত':'approved','বাতিল':'rejected'};(d.vol||[]).forEach(v=>{if(VM[v.st]){v.st=VM[v.st];v.hist=v.hist||[];ch=true}else if(!VOL_ST.includes(v.st)){v.st='new';ch=true}});
 if(d.roles){(d.roles||[]).forEach(r=>{if(r.perm&&r.perm!=='all'){if(!r.perm.acc){r.perm.acc=r.lvl=='trustee'||r.id=='viewer'?'view':'none';ch=true}if(!r.perm.donor){r.perm.donor=r.lvl=='trustee'||r.id=='viewer'?'view':'none';ch=true}}});
  DR().filter(r=>['acct','donor'].includes(r.id)&&!d.roles.some(x=>x.id==r.id)).forEach(r=>{d.roles.push(r);ch=true})}
 (d.ppl||[]).forEach((p,i)=>{if(p.order===undefined){p.order=i+1;ch=true}});
 /* v10 -> v11: hero video / animation, page heroes, hidden people teams, project beneficiaries */
 if(d.home){const h=d.home;if(h.hero&&h.hero.slides===undefined){Object.assign(h.hero,{slides:[],anim:'zoom',sec:6});ch=true}if(!h.ph){h.ph={};ch=true}if(!h.pplHide){h.pplHide=[];ch=true}}
 (d.proj||[]).forEach(p=>{if(!p.benef){p.benef=[];ch=true}if(p.hero&&p.hero.anim===undefined){p.hero.video='';p.hero.anim='zoom';ch=true}});
 /* v9 -> v10: project hero, আলোকবর্তিকা, people closed on home, ইউনিয়ন স্কলারশিপ then কর্জে হাসানা first */
 if(!d.alok){d.alok=ALOK();ch=true}
 if(d.set&&!d.set.unions){d.set.unions=UNIONS.slice();ch=true}
 if(d.home&&d.home.pplOpen===undefined){d.home.pplOpen=false;ch=true}
 (d.roles||[]).forEach(r=>{if(r.perm&&r.perm!=='all'&&!r.perm.alok){const x=DR().find(y=>y.id==r.id);r.perm.alok=x&&x.perm.alok?x.perm.alok:(r.perm.proj||'none');ch=true}});
 (d.proj||[]).forEach(p=>{if(!p.hero){p.hero=PHERO();ch=true}
  if(p.id=='alok'&&/শীঘ্রই যোগ করা হবে/.test(p.desc||'')){const a=ALOKP();['desc','goals','area'].forEach(k=>{p[k]=a[k]});if(!p.link)p.link=a.link;if(!(p.card||[]).length){p.card=a.card;p.cardNote=a.cardNote}ch=true}});
 if(d.set&&d.proj&&!(+d.set.mv>=10)){const o=d.proj.slice().sort(byOrd),f=['scholar','qard'].map(id=>o.find(p=>p.id==id)).filter(Boolean);
  f.concat(o.filter(p=>!f.includes(p))).forEach((p,i)=>{p.order=i+1});d.set.mv=10;ch=true}
 /* v8 -> v9: project cards, শিক্ষাবন্ধু under ইউনিয়ন স্কলারশিপ, Qard default 15 days / max 4 instalments */
 (d.proj||[]).forEach(p=>{const c=PCARD[p.id]||{};if(p.card===undefined){Object.assign(p,{icon:'',badge:'',card:[],cardNote:'',parent:''},c);ch=true}
  if(p.id=='qard'){if(p.qdef===undefined){p.qdef=15;p.qnmax=4;ch=true}
   [['qwhat','কিস্তিতে বা এককালীন পরিশোধ, মেয়াদ সর্বোচ্চ ৬০ দিন','কিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন পরিশোধ; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন'],['qcrit','জাতীয় পরিচয়পত্র (NID) ও সচল মোবাইল নম্বর থাকতে হবে','জাতীয় পরিচয়পত্র (NID) বা জন্মনিবন্ধন সনদ এবং সচল মোবাইল নম্বর থাকতে হবে; আবেদনকারীর ছবি ঐচ্ছিক'],['qcrit','সর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সর্বোচ্চ ৬০ দিন, কিস্তিতে বা এককালীন','সর্বোচ্চ ২০,০০০ টাকা; মেয়াদ সাধারণত ১৫ দিন, সর্বোচ্চ ৬০ দিন; কিস্তিতে (সর্বোচ্চ ৪টি) বা এককালীন']].forEach(([k,a,b])=>{if((p[k]||'').includes(a)){p[k]=p[k].replace(a,b);ch=true}})}});
 /* v7 -> v8: Qard repayment plan in days (max 60), new Qard page texts, completed projects */
 (d.proj||[]).forEach(p=>{if(p.id!='qard')return;const Q=QARD();if(p.qmonths!==undefined){delete p.qmonths;ch=true}
  ['qdays','qnoint','qwhy','qislam','qrefs','qguar'].forEach(k=>{if(p[k]===undefined){p[k]=Q[k];ch=true}});
  if(/মাসিক কিস্তিতে ফেরত/.test(p.qhow||'')){p.qhow=Q.qhow;ch=true}if(/সহজ মাসিক কিস্তি/.test(p.qwhat||'')){p.qwhat=Q.qwhat;ch=true}if(/৬ মাসের মধ্যে পরিশোধযোগ্য/.test(p.qcrit||'')){p.qcrit=Q.qcrit;ch=true}});
 (d.qh||[]).forEach(x=>{if(x.months!==undefined&&!x.ask&&!x.loan){x.ask={type:'inst',days:QMAXD};delete x.months;ch=true}});
 /* v6 -> v7: core volunteers see accounts/donors only if the System Admin allows it; cash donations wait for their receiver */
 (d.roles||[]).forEach(r=>{if(r.id=='core'&&r.perm&&typeof r.perm=='object'&&!r._v7){['acc','donor'].forEach(m=>{if(r.perm[m]=='view')r.perm[m]='none'});r._v7=1;ch=true}});
 (d.tx||[]).forEach(t=>{if(t.st=='pending'&&isCashDon(t)&&!t.rcv){const p=(d.ppl||[]).find(x=>x.id==t.pid);if(isRcv(p)){t.st='held';t.rcv=p.id;t.rname=p.name;ch=true}}});
 /* v5 -> v6: icons are names, not emoji */
 (((d.home||{}).quick)||[]).concat(d.prog||[],d.proj||[]).forEach(x=>{if(x&&x.icon&&!SIC[x.icon]){const n=iconName(x.icon);if(n){x.icon=n;ch=true}}});
 /* v4 -> v5: no fixed member fee, no member portal */
 if(d.set&&d.set.acc){if(d.set.acc.fee){delete d.set.acc.fee;ch=true}const ix=(d.set.acc.inc||[]).indexOf('সদস্য ফি');if(ix>=0){d.set.acc.inc[ix]='সদস্য অনুদান';ch=true}}
 (d.tx||[]).forEach(t=>{if(t.cat=='সদস্য ফি'){t.cat='সদস্য অনুদান';ch=true}});
 (d.ppl||[]).forEach(p=>{if('member' in p||'msince' in p){delete p.member;delete p.msince;ch=true}});
 if(d.roles&&d.roles.some(r=>r.id=='member')){d.roles=d.roles.filter(r=>r.id!='member');ch=true}
 (d.users||[]).forEach(u=>{if(u.role=='member'){u.role='viewer';u.on=false;ch=true}});
 (d.ed||[]).forEach(e=>{const pre=noPrefix(d,e)+'-',mx=Math.max(0,...[...(d.apps||[]),...(d.edu||[])].filter(x=>String(x.no||'').startsWith(pre)).map(x=>+String(x.no).slice(pre.length)||0));if(mx>(+e.seq||0)){e.seq=mx;ch=true}});
 if(ch)d._mig=true;return d}
/* ---------- helpers ---------- */
const byOrd=(a,b)=>(+a.order||0)-(+b.order||0);
const edOf=(d,id)=>(d.ed||[]).find(e=>e.id==id);
const progOf=(d,id)=>(d.prog||[]).find(p=>p.id==id);
const gradeOf=(e,r)=>{let c=0;for(const k of['gold','g1','g2','g3']){c+=+((e.ct||{})[k]||0);if(r<=c)return k}return null};
function ranking(d,edId){const e=edOf(d,edId||'primary-2026')||{};const a=(d.apps||[]).filter(x=>(x.ed||'primary-2026')==e.id&&x.st=='approved'&&x.roll&&x.marks!==undefined&&x.marks!==null&&x.marks!=='').sort((p,q)=>q.marks-p.marks);let r=0,pv=null;a.forEach((x,i)=>{if(x.marks!==pv){r=i+1;pv=x.marks}x._r=r;x._g=gradeOf(e,r)});return a}
const siteUrl=()=>C.siteUrl||(location.origin+location.pathname.replace(/admin\/(index\.html)?$/,'').replace(/index\.html$/,''));
const norm=s=>String(s==null?'':s).trim();
const closedEd=e=>!e||!e.open||(e.end&&Date.now()>new Date(e.end+'T23:59:59').getTime())||(e.start&&Date.now()<new Date(e.start+'T00:00:00').getTime());
const noPrefix=(d,e)=>e.nop||((progOf(d,e.prog)||{}).prefix||'AU')+String(e.year).slice(2);
const nextNo=(d,e)=>{e.seq=(+e.seq||0)+1;return noPrefix(d,e)+'-'+String(e.seq).padStart(4,'0')};
const certNo=(d,e,roll)=>noPrefix(d,e)+'-C'+roll;
const pubEd=e=>{const x={...e};delete x.seq;return x};
const pick=(p,f)=>{const o={};f.forEach(k=>{if(p[k]!==undefined&&p[k]!=='')o[k]=typeof p[k]=='string'?p[k].slice(0,k=='photo'||k=='bc'?600000:2000):p[k]});return o};
const SF=['name','father','mother','dob','cls','school','village','mobile','hm','hmp','photo'];
const EF=['name','cls','school','dob','father','mother','guardian','gjob','income','members','village','mobile','type','reason','lastres','photo'];
const pubApp=x=>({no:x.no,ed:x.ed,prog:x.prog,year:x.year,name:x.name,father:x.father,mother:x.mother,dob:x.dob,cls:x.cls,school:x.school,village:x.village,mobile:x.mobile,hm:x.hm,hmp:x.hmp,photo:x.photo,hasbc:!!(x.hasbc||x.bc),st:x.st,roll:x.st=='approved'?x.roll:undefined,vt:x.st=='approved'&&x.roll?x.vt:undefined,at:x.at});
const sbStats=d=>{const m={};(d.edu||[]).filter(x=>x.st=='approved').forEach(x=>{const y=x.year||'';m[y]=m[y]||{year:y,n:0,amt:0};m[y].n++;m[y].amt+=(x.pays||[]).reduce((s,p)=>s+(+p.a||0),0)});return Object.values(m).sort((a,b)=>b.year-a.year)};
/* a project's application window (appStart/appEnd, YYYY-MM-DD). state: 'soon' (starts later), 'open', 'closed' or '' (no window set) */
const winState=p=>{if(!p||!p.appStart)return '';const n=Date.now();if(n<new Date(p.appStart+'T00:00:00').getTime())return 'soon';if(p.appEnd&&n>new Date(p.appEnd+'T23:59:59').getTime())return 'closed';return 'open'};
const qNo=n=>'QH'+String(new Date().getFullYear()).slice(2)+'-'+String(n).padStart(4,'0');
const QF=['name','father','dob','idtype','nid','mobile','village','job','income','members','occ','amount','purpose','gid','photo'];
const qPub=(d,x)=>({no:x.no,name:x.name,at:x.at,occ:x.occ,amount:x.amount,st:x.st,gname:x.gname,pnote:x.pnote||'',ask:x.ask||null,loan:['approved','disb','closed'].includes(x.st)?x.loan||null:null,sched:x.st=='disb'||x.st=='closed'?qSched(x):null});
const resOf=(d,e,r)=>({photo:r.pubok&&(r.pubr||r._g)?(r.photo||''):'',name:r.name,roll:r.roll,school:r.school,cls:r.cls,marks:r.marks,rank:r._r,grade:r._g,total:e.total||100,ed:e.id,year:e.year,prog:e.prog});
/* ===================== v6: site icons (inline SVG line icons, no emoji anywhere) =====================
   Data stores an icon NAME (e.g. 'cap'); API.svg(name) returns the <svg>. Old emoji values are mapped by EMO. */
const SIC={
 form:['আবেদন ফরম','<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3"/><path d="M8.5 11h7M8.5 15h5"/>'],
 pen:['লেখা / রেজিস্ট্রেশন','<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'],
 idcard:['আইডি / অ্যাডমিট কার্ড','<rect x="2.5" y="5" width="19" height="14" rx="2"/><circle cx="8.5" cy="11" r="2.2"/><path d="M5 16.5c.6-1.6 2-2.4 3.5-2.4s2.9.8 3.5 2.4"/><path d="M14.5 10h4.5M14.5 13.5h3.5"/>'],
 chart:['ফলাফল / চার্ট','<path d="M3 3v18h18"/><path d="M8 17v-5M12.5 17V8M17 17v-8"/>'],
 cert:['সনদ','<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M7 8h10M7 11.5h6"/><circle cx="16.5" cy="14.5" r="2.5"/><path d="m15 16.6-.8 4.4 2.3-1.3 2.3 1.3-.8-4.4"/>'],
 trophy:['ট্রফি / সফলতা','<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8.5 21h7M9.5 17h5v4h-5z"/>'],
 hands:['সহায়তা / হাত মেলানো','<path d="m11 17 2 2a1.4 1.4 0 0 0 2-2"/><path d="m14 14 2.5 2.5a1.4 1.4 0 0 0 2-2l-3.9-3.9a2 2 0 0 0-2.8 0l-.9.9a1.4 1.4 0 0 1-2-2l2.8-2.8a5 5 0 0 1 6.1-.7l.5.3a2.5 2.5 0 0 0 1.6.3L21 6"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1.4 1.4 0 0 0 2-2"/><path d="M3 4h8"/>'],
 heart:['ভালোবাসা / দান','<path d="M12 20s-7.5-4.4-7.5-10A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.5 3c0 5.6-7.5 10-7.5 10z"/>'],
 handheart:['কর্জে হাসানা / সাহায্যের হাত','<path d="M11 14h2a2 2 0 0 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 16"/><path d="m7 20 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.8-2.9l-4.2 3.9"/><path d="m2 15 6 6"/><path d="M19.5 8.5c.7-.7 1.5-1.6 1.5-2.7A2.2 2.2 0 0 0 18.8 3.6c-.9 0-1.5.3-2.3 1-.8-.7-1.4-1-2.3-1A2.2 2.2 0 0 0 12 5.8c0 1.2.8 2 1.5 2.7l3 3z"/>'],
 volunteer:['স্বেচ্ছাসেবক','<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M19 8v6M16 11h6"/>'],
 people:['মানুষ / দল','<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 3.5a4 4 0 0 1 0 8"/><path d="M22 21v-1a6 6 0 0 0-4-5.6"/>'],
 phone:['ফোন / যোগাযোগ','<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'],
 mail:['ইমেইল','<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'],
 pin:['ঠিকানা / স্থান','<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'],
 fb:['ফেসবুক','<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v2H7v4h3v7h4v-7h3l1-4h-4V8.5a.5.5 0 0 1 .5-.5z"/>'],
 megaphone:['নোটিশ / ঘোষণা','<path d="M3 11v3a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/><path d="M7 15l1.5 5h2.5L10 16"/>'],
 cap:['শিক্ষা / বৃত্তি','<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/><path d="M22 9v6"/>'],
 medal:['পদক','<circle cx="12" cy="15" r="5"/><path d="m9 10.5-3-7.5h4l2 5M15 10.5l3-7.5h-4l-1.2 3"/><path d="m12 13 .8 1.6 1.7.3-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.3z"/>'],
 book:['বই / পড়াশোনা','<path d="M4 19.5V5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h14"/><path d="M8 7h8"/>'],
 health:['স্বাস্থ্য','<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'],
 leaf:['পরিবেশ','<path d="M5 21c0-9 5-14 15-16-1 10-6 15-14 15"/><path d="M5 21c3-5 6-8 10-10"/>'],
 tools:['প্রশিক্ষণ / দক্ষতা','<path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-5-5 1.3-1.3a4 4 0 0 0-5-5L3 8l5-5 2 2"/><path d="m8 8 8 8"/>'],
 bulb:['আলো / উদ্যোগ','<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'],
 money:['টাকা / অনুদান','<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9.5v.01M18 14.5v.01"/>'],
 calendar:['তারিখ / সময়সূচি','<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
 news:['সংবাদ','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>'],
 home:['হোম','<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>'],
 search:['খুঁজুন / যাচাই','<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'],
 link:['লিংক','<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'],
 star:['তারকা','<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'],
 check:['ঠিক চিহ্ন','<path d="m5 12.5 4.5 4.5L19 7"/>'],
 scissors:['কাঁচি','<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>'],
 menu:['মেনু','<path d="M4 6h16M4 12h16M4 18h16"/>']};
/* old emoji -> icon name (for data saved before v6, also in the cloud) */
const EMO={'📝':'pen','✍':'pen','📋':'form','🪪':'idcard','🎫':'idcard','📊':'chart','📈':'chart','📜':'cert','🏆':'trophy','🥇':'medal','🏅':'medal','🎖':'medal','🤝':'hands','🤲':'handheart','❤':'heart','💚':'heart','🙋':'volunteer','👥':'people','👨‍👩‍👧':'people','📞':'phone','☎':'phone','📱':'phone','✉':'mail','📧':'mail','📍':'pin','👍':'fb','📢':'megaphone','📣':'megaphone','🎓':'cap','📚':'book','📖':'book','🏥':'health','⚕':'health','🌳':'leaf','🌱':'leaf','🌿':'leaf','🛠':'tools','🔧':'tools','💡':'bulb','💰':'money','💵':'money','📅':'calendar','📰':'news','🏠':'home','🔍':'search','🔗':'link','⭐':'star','✔':'check','✅':'check','✂':'scissors'};
const iconName=v=>{v=String(v||'').replace(/[️‍]+$/,'').trim();if(SIC[v])return v;if(EMO[v])return EMO[v];const k=Object.keys(EMO).find(e=>v.startsWith(e));return k?EMO[k]:''};
function svg(name,cls){const n=iconName(name)||(SIC[name]?name:'');if(!n)return '';return `<svg class="${cls||'sic'}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIC[n][1]}</svg>`}
const SIC_LIST=()=>Object.keys(SIC).filter(k=>!['check','scissors','menu'].includes(k)).map(k=>[k,SIC[k][0]]);

/* ===================== v4: donors, members' contributions, accounts, volunteer approval =====================
   Collections: acct (money accounts), tx (transactions), bill (payables), pledge (donor commitments). Settings: set.acc.
   tx.kind: 'in' income | 'out' expense | 'xfer' transfer acc -> acc2 | 'lout' কর্জে হাসানা loan paid out | 'lin' loan repayment received.
   tx.st: 'pending' (submitted by a donor, waiting for the treasurer) | 'held' (CASH donation held by its receiver, not yet in any account) | 'ok' (counted) | 'void'.
   v7 cash rule: every donation paid in cash names a receiver (tx.rcv = person id, tx.rname): a trustee or a core volunteer (API.receivers).
   It stays 'held' and is NOT counted in any account until that receiver (or the System Admin) confirms it was deposited to a bank account:
   then st='ok', acc = the bank account, dep = {d: deposit date, ref: bank slip / reference, by: login id, at}.
   Contribution types (ctype): 'don' donation, 'fee' member donation (voluntary, any amount, from a trustee / volunteer / adviser / director;
   there is NO fixed or monthly member fee), 'third' donation collected from a third party. */
const ACCSET=()=>({inc:['অনুদান','সদস্য অনুদান','তৃতীয় পক্ষের অনুদান','অন্যান্য আয়'],exp:['প্রকল্প ব্যয়','শিক্ষাবন্ধু সহায়তা','বৃত্তি ও পুরস্কার','অনুষ্ঠান ও প্রচার','অফিস ও প্রশাসনিক','ব্যাংক চার্জ','অন্যান্য ব্যয়'],
 payinfo:'বিকাশ (মার্চেন্ট): 01XXXXXXXXX\nব্যাংক: হিসাবের নাম ও নম্বর অ্যাডমিন প্যানেল থেকে যোগ করুন\nটাকা পাঠিয়ে লেনদেন নম্বর (TrxID) দিয়ে অনুদান জমা দিন।'});
const METHODS=[['cash','হাতে নগদ'],['bank','ব্যাংক'],['bkash','বিকাশ'],['nagad','নগদ'],['rocket','রকেট'],['cheque','চেক']];
const CTYPES={don:'অনুদান',fee:'সদস্য অনুদান',third:'তৃতীয় পক্ষের অনুদান'};
const CTCAT={don:'অনুদান',fee:'সদস্য অনুদান',third:'তৃতীয় পক্ষের অনুদান'};
/* people types that may give a 'member donation' */
const MEMBER_T=['trustee','vol','advisor','director'];
const VOL_ST=['new','review','rec','approved','rejected'];
/* who may receive cash: trustees and core volunteers */
const isRcv=p=>!!p&&(p.type=='trustee'||(p.type=='vol'&&!!p.core));
const receivers=d=>(d.ppl||[]).filter(isRcv).map(p=>({id:p.id,name:p.name,role:p.role||'',type:p.type}));
const DON_CT=['don','fee','third'];
/* a cash donation: must name a receiver and start as 'held' */
const isCashDon=t=>t&&t.kind=='in'&&DON_CT.includes(t.ctype)&&t.method=='cash';
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const txNo=d=>{const pre='TX'+String(new Date().getFullYear()).slice(2)+'-',mx=Math.max(0,...(d.tx||[]).filter(t=>String(t.no||'').startsWith(pre)).map(t=>+String(t.no).slice(pre.length)||0));return pre+String(mx+1).padStart(4,'0')};
/* number of periods (months / years) that have started from `start` up to today (or `end`) */
function periods(start,freq,end){if(!start)return 0;if(freq=='once')return 1;const s=new Date(start+'T12:00:00'),n=end&&new Date(end+'T12:00:00')<new Date()?new Date(end+'T12:00:00'):new Date();if(n<s)return 0;
 const m=(n.getFullYear()-s.getFullYear())*12+n.getMonth()-s.getMonth()+(n.getDate()>=s.getDate()?1:0);return freq=='yearly'?Math.floor((m-1)/12)+1:Math.max(0,m)}
const okTx=d=>(d.tx||[]).filter(t=>t.st=='ok');
const sum=(a,f)=>a.reduce((s,x)=>s+(+(f?f(x):x)||0),0);
function pledgeDue(d,p){const exp=periods(p.start,p.freq,p.end)*(+p.amount||0),paid=sum(okTx(d).filter(t=>t.kind=='in'&&t.pledge==p.id),t=>t.amount);return{id:p.id,pid:p.pid,proj:p.proj||'',amount:+p.amount||0,freq:p.freq,expected:exp,paid,due:Math.max(0,exp-paid)}}
function projFin(d,p){const T=okTx(d),i=T.filter(t=>t.kind=='in'&&t.proj==p.id),o=T.filter(t=>t.kind=='out'&&t.proj==p.id),heads={};
 (p.budget||[]).forEach(b=>{heads[b.h]={h:b.h,budget:+b.a||0,spent:0}});o.forEach(t=>{const h=t.head||'অন্যান্য';(heads[h]=heads[h]||{h,budget:0,spent:0}).spent+=+t.amount||0});
 const budget=sum(p.budget||[],b=>b.a),inc=sum(i,t=>t.amount),exp=sum(o,t=>t.amount),pend=sum((d.pexp||[]).filter(x=>x.proj==p.id&&x.st=='pending'),x=>x.tout);return{id:p.id,title:p.title,goal:+p.goal||0,budget,inc,exp,pend,bal:inc-exp,left:budget-exp,heads:Object.values(heads)}}
/* কর্জে হাসানা: a loan fund, not income/expense. fund = money given to the qard project; out = loans paid out; back = repayments. */
function qardFin(d){const T=okTx(d),fund=sum(T.filter(t=>t.kind=='in'&&t.proj=='qard'),t=>t.amount),spent=sum(T.filter(t=>t.kind=='out'&&t.proj=='qard'),t=>t.amount),Q=(d.qh||[]).filter(x=>['disb','closed'].includes(x.st)&&x.loan),
 out=sum(Q,x=>x.loan.amount),back=sum(Q,x=>sum(x.pays||[],p=>p.a)),S=Q.map(qSched).filter(Boolean);
 return{fund,spent,out,back,outstanding:Math.max(0,out-back),available:fund-spent-out+back,overdue:sum(S,s=>s.overdue),active:Q.filter(x=>x.st=='disb').length,closed:Q.filter(x=>x.st=='closed').length,
  pending:(d.qh||[]).filter(x=>['new','gok','rec','approved'].includes(x.st)).length,requested:sum((d.qh||[]).filter(x=>x.st=='approved'),x=>(x.loan||{}).amount||x.amount)}}
/* whole-organisation summary for the accounts screen */
function ledger(d){const A=(d.acct||[]),bal={};A.forEach(a=>{bal[a.id]=+a.open||0});
 okTx(d).forEach(t=>{const a=+t.amount||0;if(t.kind=='in'||t.kind=='lin'){if(t.acc in bal)bal[t.acc]+=a}else if(t.kind=='out'||t.kind=='lout'){if(t.acc in bal)bal[t.acc]-=a}else if(t.kind=='xfer'){if(t.acc in bal)bal[t.acc]-=a;if(t.acc2 in bal)bal[t.acc2]+=a}});
 const k=x=>sum(A.filter(a=>a.kind==x),a=>bal[a.id]),T=okTx(d),bills=(d.bill||[]).filter(b=>b.st!='paid'),pl=(d.pledge||[]).filter(p=>p.st=='active').map(p=>pledgeDue(d,p));
 return{bal,total:sum(A,a=>bal[a.id]),bank:k('bank'),cash:k('cash'),mobile:k('mobile'),
  cashBy:A.filter(a=>a.kind=='cash').map(a=>({acc:a.id,name:a.name,holder:a.holder||'',amount:bal[a.id]})),
  inc:sum(T.filter(t=>t.kind=='in'),t=>t.amount),exp:sum(T.filter(t=>t.kind=='out'),t=>t.amount),
  pending:(d.tx||[]).filter(t=>t.st=='pending'),
  held:(d.tx||[]).filter(t=>t.st=='held'),heldTotal:sum((d.tx||[]).filter(t=>t.st=='held'),t=>t.amount),
  heldBy:Object.values((d.tx||[]).filter(t=>t.st=='held').reduce((o,t)=>{const k=t.rcv||'';(o[k]=o[k]||{pid:k,name:t.rname||'',amount:0,count:0}).amount+=+t.amount||0;o[k].count++;return o},{})),payable:sum(bills,b=>b.amount),bills,
  pledges:pl,pledgeDue:sum(pl,p=>p.due),
  proj:(d.proj||[]).map(p=>projFin(d,p)),qard:qardFin(d)}}
const txPub=t=>({id:t.id,no:t.no,d:t.d,kind:t.kind,pledge:t.pledge||'',ctype:t.ctype,cat:t.cat,amount:t.amount,proj:t.proj,party:t.party||'',method:t.method,ref:t.ref||'',st:t.st,note:t.note||'',at:t.at,rcv:t.rcv||'',rname:t.rname||'',pname:t.pname||'',dep:t.dep||null});
/* public project record: no budget, only public updates */
const pubProj=p=>{const x={...p};delete x.budget;delete x.benef;delete x.seq;delete x.leader;x.updates=(p.updates||[]).filter(u=>u.aud!='donor');return x};
/* what a logged-in donor (or a staff user with a linked person) sees: own giving, pledges, allowed projects */
function portalOf(d,u){const me=(d.ppl||[]).find(p=>p.id==(u&&u.pid))||null,scope=me&&me.type=='donor'&&me.scope=='list'?(me.projs||[]):null;
 return{me:me&&{id:me.id,name:me.name,type:me.type,dkind:me.dkind||'',role:me.role||'',img:me.img||'',core:!!me.core},
  tx:(d.tx||[]).filter(t=>t.kind=='in'&&((me&&t.pid==me.id)||(u&&t.by==u.uid))).map(txPub).sort((a,b)=>String(b.d).localeCompare(String(a.d))),
  pledges:(d.pledge||[]).filter(p=>me&&p.pid==me.id).map(p=>({...p,...pledgeDue(d,p)})),
  projects:(d.proj||[]).filter(p=>p.show!==false&&(!scope||scope.includes(p.id))).sort(byOrd).map(p=>({id:p.id,title:p.title,cat:p.cat,status:p.status,desc:p.desc,img:p.img||'',progress:+p.progress||0,updates:p.updates||[],videos:p.videos||[],fin:projFin(d,p)})),
  acc:{payinfo:(((d.set||{}).acc)||ACCSET()).payinfo},
  receivers:receivers(d),
  /* cash I received as a trustee / core volunteer and still have to deposit (and the bank accounts to deposit into) */
  held:me&&isRcv(me)?(d.tx||[]).filter(t=>t.st=='held'&&t.rcv==me.id).map(txPub):[],
  banks:me&&isRcv(me)?(d.acct||[]).filter(a=>a.kind=='bank'&&a.on!==false).map(a=>({id:a.id,name:a.name})):[]}}
/* cloud: my_portal returns raw sums; compute dues and project finance the same way as local mode */
function finishPortal(r){r=r||{};const me=r.me,acc=r.acc||{},d={tx:(r.tx||[]).map(t=>({...t,pid:me?me.id:''}))};
 r.pledges=(r.pledges||[]).map(p=>({...p,...pledgeDue(d,p)}));
 r.projects=(r.projects||[]).map(p=>{const heads={};(p.budget||[]).forEach(b=>{heads[b.h]={h:b.h,budget:+b.a||0,spent:0}});Object.entries(p.heads||{}).forEach(([h,v])=>{(heads[h]=heads[h]||{h,budget:0,spent:0}).spent=+v||0});
  const budget=sum(p.budget||[],b=>b.a),inc=+p.inc||0,exp=+p.exp||0;const x={...p,fin:{id:p.id,title:p.title,goal:+p.goal||0,budget,inc,exp,bal:inc-exp,left:budget-exp,heads:Object.values(heads)}};delete x.budget;delete x.heads;delete x.inc;delete x.exp;return x});
 /* giving only: a project leader's approved expenses carry their name too */
 r.tx=(r.tx||[]).filter(t=>t.kind=='in');return r}
function mkContribution(d,u,p){const me=(d.ppl||[]).find(x=>x.id==(u&&u.pid)),ct=CTYPES[p.ctype]?p.ctype:'',a=Math.round(+p.amount||0);
 if(!u||!ct||!(a>0)||a>10000000||(ct=='third'&&!norm(p.party))||(ct=='fee'&&!(me&&MEMBER_T.includes(me.type))))throw new Error('invalid');
 if(p.proj&&!(d.proj||[]).some(x=>x.id==p.proj))throw new Error('invalid');
 if(p.pledge&&!(d.pledge||[]).some(x=>x.id==p.pledge&&me&&x.pid==me.id))throw new Error('invalid');
 const t={id:IDS(),no:txNo(d),d:/^\d{4}-\d\d-\d\d$/.test(p.d||'')?p.d:today(),kind:'in',ctype:ct,cat:CTCAT[ct],amount:a,proj:ct=='fee'?'':(p.proj||''),pid:me?me.id:'',pname:me?me.name:(u.name||''),
  party:ct=='third'?norm(p.party).slice(0,200):'',method:METHODS.some(m=>m[0]==p.method)?p.method:'cash',ref:norm(p.ref).slice(0,80),note:norm(p.note).slice(0,500),pledge:p.pledge||'',acc:'',st:'pending',by:u.uid,at:Date.now()};
 if(t.method=='cash'){const r=(d.ppl||[]).find(x=>x.id==p.rcv);if(!isRcv(r))throw new Error('receiver');t.rcv=r.id;t.rname=r.name;t.st='held'}
 (d.tx=d.tx||[]).push(t);return t}
/* the receiver (or the System Admin) confirms that held cash was deposited to a bank account. ids = one or more held tx. Mutates d. */
function cashDeposit(d,u,ids,acc,dd,ref){const role=(d.roles||[]).find(r=>r.id==(u&&u.role)),sup=!!role&&role.perm==='all',a=(d.acct||[]).find(x=>x.id==acc&&x.kind=='bank'&&x.on!==false);
 if(!u||!a||!Array.isArray(ids)||!ids.length)throw new Error('invalid');const T=ids.map(id=>(d.tx||[]).find(t=>t.id==id));
 if(T.some(t=>!t||t.st!='held'||!(sup||(u.pid&&t.rcv==u.pid))))throw new Error('not allowed');
 const dep={d:/^\d{4}-\d\d-\d\d$/.test(dd||'')?dd:today(),ref:norm(ref).slice(0,80),by:u.uid,at:Date.now()};T.forEach(t=>{t.st='ok';t.acc=a.id;t.dep={...dep}});return T}
/* ===================== v12: project expenses =====================
   proj.leader = the person (core volunteer) who runs the project. The leader submits one expense (type 'one') or a full in/out report (type 'rep').
   pexp: {id, no (PEyy-0001), at, by, pid, pname, proj, type, d, title, rows[], tin, tout, st: 'pending'|'ok'|'rejected', hist[], acc, selfm, tx[]}
   rows: {k:'in', src, n, a} with src 'prev' (money the leader already had from the organisation) | 'self' (own money) | 'don' (collected donation, n = donor)
         {k:'out', d, n (description), h (budget head), a, v (voucher id in vch)}.  The money received must cover the spending.
   Approval (trustee, accountant = 'acc' edit, or System Admin) writes the ledger: every 'out' row and every 'don' row is a tx with rep = pexp id;
   'self' becomes a donation (selfm 'don') or nothing (selfm 'back': the account pays the leader back); 'prev' is never new income. */
const EXP_SRC={prev:'আগের ব্যালান্স',self:'নিজ তহবিল',don:'সংগৃহীত অনুদান'};
const expAll=d=>{const r=(d.roles||[]);return u=>{const x=r.find(z=>z.id==(u&&u.role))||{};return{full:x.perm==='all'||(x.perm||{}).acc=='edit',ok:x.perm==='all'||x.lvl=='trustee'||(x.perm||{}).acc=='edit'}}};
const expLog=(d,u,a)=>{(d.log=d.log||[]).unshift({id:IDS(),t:Date.now(),u:u.uid,a});d.log.length=Math.min(d.log.length,200)};
function expOf(d,u){const me=(d.ppl||[]).find(p=>p.id==(u&&u.pid)),P=me?(d.proj||[]).filter(p=>p.leader==me.id).sort(byOrd):[],L=P.map(p=>p.id);
 return{me:me?me.id:null,projects:P.map(p=>({id:p.id,title:p.title,status:p.status||'',fin:projFin(d,p)})),
  list:me?(d.pexp||[]).filter(x=>x.pid==me.id||L.includes(x.proj)).map(x=>{const y={...x,ptitle:((d.proj||[]).find(p=>p.id==x.proj)||{}).title||x.proj};delete y.acc;delete y.tx;return y}).sort((a,b)=>(b.at||0)-(a.at||0)):[]}}
function mkExpense(d,u,p){const me=(d.ppl||[]).find(x=>x.id==(u&&u.pid)),pr=(d.proj||[]).find(x=>x.id==p.proj),D8=/^\d{4}-\d\d-\d\d$/,m2=v=>Math.round(v*100)/100;
 if(!me||!pr||pr.leader!=me.id)throw new Error('not allowed: only the project leader can submit');
 if(!['one','rep'].includes(p.type)||!Array.isArray(p.rows)||p.rows.length<2||p.rows.length>120||(p.type=='one'&&p.rows.length!=2)||(p.type=='rep'&&!norm(p.title)))throw new Error('invalid');
 const nid=!p.id&&/^[A-Za-z0-9_-]{8,60}$/.test(p.nid||'')?p.nid:'',o=(d.pexp||[]).find(x=>x.id==(p.id||nid))||null;if((p.id&&!o)||(o&&(o.pid!=me.id||!['pending','rejected'].includes(o.st))))throw new Error('not allowed: already decided');
 const id=o?o.id:nid||'e'+IDS(),dd=D8.test(p.d||'')?p.d:today(),nv=[],rows=p.rows.map(r=>{const a=+r.a;if(!(a>0)||a>99999999||m2(a)!==a)throw new Error('invalid: amount');
  if(r.k=='in'&&EXP_SRC[r.src]){if(r.src=='don'&&!norm(r.n))throw new Error('invalid: donor name');return{k:'in',src:r.src,n:norm(r.n).slice(0,200),a}}
  if(r.k!='out')throw new Error('invalid');if(!norm(r.n))throw new Error('invalid: description');let v='';
  if(r.img){if(r.img.length>900000||!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(r.img))throw new Error('invalid: picture');v='v'+IDS();nv.push({id:v,x:id,img:r.img})}else if(r.v&&(d.vch||[]).some(z=>z.id==r.v&&z.x==id))v=r.v;
  return{k:'out',d:D8.test(r.d||'')?r.d:dd,n:norm(r.n).slice(0,300),h:(pr.budget||[]).some(b=>b.h==r.h)?r.h:'',a,v}});
 const tin=m2(sum(rows.filter(r=>r.k=='in'),r=>r.a)),tout=m2(sum(rows.filter(r=>r.k=='out'),r=>r.a));
 if(!(tout>0)||tin<tout||(p.type=='one'&&(tin!=tout||rows.some(r=>r.src=='don'))))throw new Error('invalid: money received must cover the spending');
 const pre='PE'+String(new Date().getFullYear()).slice(2)+'-',no=o?o.no:pre+String(Math.max(0,...(d.pexp||[]).filter(x=>String(x.no||'').startsWith(pre)).map(x=>+String(x.no).slice(pre.length)||0))+1).padStart(4,'0');
 const x={id,no,at:o?o.at:Date.now(),by:u.uid,pid:me.id,pname:me.name,proj:pr.id,type:p.type,d:dd,title:norm(p.title).slice(0,200),rows,tin,tout,st:'pending',hist:[...((o&&o.hist)||[]),{t:Date.now(),by:u.uid,st:'pending',n:o?'সংশোধন করে আবার জমা':'জমা'}]};
 d.pexp=(d.pexp||[]).filter(z=>z.id!=id).concat(x);d.vch=(d.vch||[]).filter(z=>z.x!=id||rows.some(r=>r.v==z.id)).concat(nv);expLog(d,u,'প্রকল্পের খরচ জমা: '+no+' · '+pr.title+' · ৳'+tout);return x}
function decideExpense(d,u,id,st,note,acc,self,rev){const R=expAll(d)(u),x=(d.pexp||[]).find(z=>z.id==id),t0=Date.now(),same=()=>{if(rev!==(x.hist||[]).length)throw new Error('changed: the submission was corrected meanwhile')};note=norm(note).slice(0,500);let out=[];
 if(!u||!R.ok)throw new Error('not allowed');if(!x)throw new Error('invalid: not found');
 if(st=='ok'){if(x.st!='pending')throw new Error('not allowed: already decided');same();if(!(d.acct||[]).some(a=>a.id==acc&&a.on!==false))throw new Error('invalid: account');
  const own=sum(x.rows.filter(r=>r.src=='self'),r=>r.a);if(own>0&&!['back','don'].includes(self))throw new Error('invalid: own money');
  x.rows.filter(r=>r.k=='out'||r.src=='don'||(r.src=='self'&&self=='don')).forEach((r,i)=>{const t={id:'t'+IDS()+i,no:txNo(d),d:r.d||x.d,amount:r.a,acc,proj:x.proj,pid:x.pid,pname:x.pname,ref:x.no,rep:x.id,st:'ok',by:x.by,at:t0+i+1,cby:u.uid,cat_at:t0};
   Object.assign(t,r.k=='out'?{kind:'out',cat:'প্রকল্প ব্যয়',head:r.h,party:'',method:'rep',note:r.n,vch:r.v}:r.src=='self'?{kind:'in',cat:CTCAT.don,ctype:'don',party:'',method:'self',pledge:'',note:r.n||'প্রকল্পে নিজ তহবিল থেকে খরচ'}:{kind:'in',cat:CTCAT.third,ctype:'third',party:r.n,method:'rep',pledge:'',note:'প্রকল্পের রিপোর্ট থেকে'});
   (d.tx=d.tx||[]).push(t);out.push(t)});
  Object.assign(x,{st:'ok',acc,selfm:own>0?self:'',tx:out.map(t=>t.id)})}
 else if(st=='rejected'){if(!note)throw new Error('invalid: reason');if(x.st=='ok'&&!R.full)throw new Error('not allowed: only the accountant or the System Admin can undo an approval');if(!['pending','ok'].includes(x.st))throw new Error('not allowed: already decided');same();
  if(x.st=='ok')out=(d.tx||[]).filter(t=>t.rep==id&&t.st!='void').map(t=>Object.assign(t,{st:'void',vnote:note,vby:u.uid,vat:t0}));x.st='rejected'}
 else if(st=='delete'){if(!R.full)throw new Error('not allowed');const del=(d.tx||[]).filter(t=>t.rep==id).map(t=>t.id);d.tx=(d.tx||[]).filter(t=>t.rep!=id);d.vch=(d.vch||[]).filter(v=>v.x!=id);d.pexp=d.pexp.filter(z=>z.id!=id);
  expLog(d,u,'প্রকল্পের খরচ মোছা: '+x.no+' · '+x.pname+' · ৳'+x.tout+' · লেনদেন '+del.length+' টি');return{x:null,tx:[],del}}
 else throw new Error('invalid');
 (x.hist=x.hist||[]).push({t:t0,by:u.uid,st,n:note});expLog(d,u,'প্রকল্পের খরচ '+(st=='ok'?'অনুমোদন: ':'বাতিল: ')+x.no+' · '+x.pname+' · ৳'+x.tout+(note?' – '+note:''));return{x,tx:out,del:[]}}
/* v9: every admin-panel user can fill their own public profile (People). Linked person = user.pid; without one a hidden person is created
   (type from the role: trustee / core volunteer / donor / volunteer) and the System Admin decides whether it shows on the website. */
const PROF_F=['name','role','bio','phone','email','village','img'];
function profType(d,u){const r=(d.roles||[]).find(x=>x.id==(u&&u.role))||{};return r.lvl=='trustee'?['trustee',false]:r.lvl=='core'?['vol',true]:r.lvl=='donor'?['donor',false]:['vol',false]}
function saveProfile(d,u,p){if(!u)throw new Error('login');p=p||{};const o={};PROF_F.forEach(k=>{if(p[k]!==undefined)o[k]=k=='img'?String(p[k]||''):norm(p[k]).slice(0,k=='bio'?2000:200)});
 if(o.img&&!/^data:image\/|^https?:\/\/|^img\//.test(o.img))throw new Error('invalid');if(o.img&&o.img.length>600000)throw new Error('too big');if('name' in o&&!o.name)throw new Error('invalid');
 let me=(d.ppl||[]).find(x=>x.id==u.pid);
 if(!me){if(!o.name)throw new Error('invalid');const[t,c]=profType(d,u);me={id:'p'+IDS(),name:o.name,type:t,role:'',core:c,order:(d.ppl||[]).length+1,bio:'',phone:'',email:'',village:'',img:'',show:false,self:true};(d.ppl=d.ppl||[]).push(me);
  const us=(d.users||[]).find(x=>x.uid==u.uid);if(us)us.pid=me.id;u.pid=me.id}
 Object.assign(me,o,{upd:Date.now()});return me}
function mkPledge(d,u,p){const me=(d.ppl||[]).find(x=>x.id==(u&&u.pid));if(!me)throw new Error('invalid');
 if(p.id){const x=(d.pledge||[]).find(z=>z.id==p.id&&z.pid==me.id);if(!x)throw new Error('invalid');if(p.st=='ended'||p.st=='active'||p.st=='paused')x.st=p.st;if(+p.amount>0)x.amount=Math.round(+p.amount);x.upd=Date.now();return x}
 const a=Math.round(+p.amount||0);if(!(a>0)||!['once','monthly','yearly'].includes(p.freq)||(p.proj&&!(d.proj||[]).some(x=>x.id==p.proj)))throw new Error('invalid');
 const x={id:IDS(),pid:me.id,pname:me.name,proj:p.proj||'',amount:a,freq:p.freq,start:/^\d{4}-\d\d-\d\d$/.test(p.start||'')?p.start:today(),st:'active',note:norm(p.note).slice(0,500),at:Date.now(),by:u.uid};(d.pledge=d.pledge||[]).push(x);return x}
/* volunteer application decision. st: review | rec | approved | rejected. Final approval: System Admin, or a trustee whose role has 'vol' = edit.
   On approval the volunteer is added to the people list (type vol) and linked by v.pid. Mutates d; returns {v, p} (p = new person or null). */
function canVol(role,st){if(!role)return false;if(role.perm==='all')return true;const pv=(role.perm||{}).vol;if(st=='approved')return role.lvl=='trustee'&&pv=='edit';return pv=='edit'}
function volDecide(d,u,id,st,note){const role=(d.roles||[]).find(r=>r.id==(u&&u.role)),v=(d.vol||[]).find(x=>x.id==id);
 if(!v||!VOL_ST.includes(st)||!norm(note))throw new Error('invalid');if(!canVol(role,st))throw new Error('not allowed');
 v.st=st;(v.hist=v.hist||[]).push({t:Date.now(),by:u.uid,st,n:norm(note).slice(0,1000)});let p=null;
 if(st=='approved'&&!v.pid){const ord=Math.max(0,...(d.ppl||[]).filter(x=>x.type=='vol').map(x=>+x.order||0))+1;
  p={id:'p'+IDS(),name:v.name,type:'vol',role:v.skill?'স্বেচ্ছাসেবক · '+v.skill:'স্বেচ্ছাসেবক',bio:v.note||'',phone:v.mobile||'',email:'',village:v.addr||'',img:v.photo||'',core:false,order:ord,show:true,from:v.id};
  (d.ppl=d.ppl||[]).push(p);v.pid=p.id}
 return{v,p}}
/* ---------------- LOCAL driver ---------------- */
const L={mode:'local',
get(){try{const s=localStorage.getItem(LK);if(s){const d=migrate(JSON.parse(s));if(d._mig){delete d._mig;L.put(d)}return d}}catch(e){}const d=seed(true);L.put(d);return d},
put(d){localStorage.setItem(LK,JSON.stringify(d))},
async content(){const d=L.get(),f=a=>(a||[]).filter(x=>x.show!==false),pg=f(d.prog).sort(byOrd);const st={...d.set};delete st.acc;return{set:st,home:d.home,proj:f(d.proj).sort(byOrd).map(pubProj),ppl:f(d.ppl).sort(byOrd).map(p=>{const x={...p};delete x.msince;return x}),cm:f(d.cm),news:f(d.news),spn:f(d.spn),alok:f(d.alok).sort(byOrd),prog:pg,ed:f(d.ed).filter(e=>pg.some(p=>p.id==e.prog)).map(pubEd),sbs:sbStats(d)}},
async apply(kind,p){const d=L.get();
 if(kind=='scholar'){const e=edOf(d,p.ed);if(!e||(progOf(d,e.prog)||{}).type!='exam'||closedEd(e))throw new Error('closed');
  if(d.apps.some(x=>x.ed==e.id&&x.name==p.name&&x.dob==p.dob&&x.mobile==p.mobile))throw new Error('duplicate');
  const x={...pick(p,SF),bc:p.bc||'',id:IDS(),ed:e.id,prog:e.prog,year:e.year,no:nextNo(d,e),st:'pending',at:Date.now(),hasbc:!!p.bc,pubok:!!p.pubok,pubr:!!p.pubok};d.apps.push(x);L.put(d);return{no:x.no,at:x.at}}
 if(kind=='edu'){const e=edOf(d,p.ed);if(!e||(progOf(d,e.prog)||{}).type!='support'||closedEd(e))throw new Error('closed');
  if(d.edu.some(x=>x.ed==e.id&&x.name==p.name&&x.dob==p.dob&&x.mobile==p.mobile))throw new Error('duplicate');
  const x={...pick(p,EF),bc:p.bc||'',id:IDS(),ed:e.id,prog:e.prog,year:e.year,no:nextNo(d,e),st:'new',at:Date.now(),hasbc:!!p.bc,hist:[],pays:[]};d.edu.push(x);L.put(d);return{no:x.no,at:x.at}}
 if(kind=='qard'){const q=(d.proj||[]).find(p=>p.id=='qard');if(!q||winState(q)!='open')throw new Error('closed');const g=(d.ppl||[]).find(x=>x.id==p.gid&&x.type=='vol'&&x.core);
  /* v9: applicant photo optional; NID or birth-registration number AND a picture of that document (bc) are required; family members optional */
  if(!g||!p.name||!/^01[0-9]{9}$/.test(p.mobile||'')||!/^[0-9]{10,17}$/.test(p.nid||'')||!['nid','brn'].includes(p.idtype||'nid')||!/^data:image\//.test(p.bc||'')||!(+p.amount>0)||+p.amount>(+q.qmax||20000))throw new Error('invalid');
  if(d.qh.some(x=>x.nid==p.nid&&!['closed','rejected'].includes(x.st)))throw new Error('duplicate');
  const pl=qPlan({type:p.ptype,days:p.days,n:p.n||(p.ptype=='inst'?2:1)},q.qdays);if(!pl)throw new Error('invalid');
  q.seq=(+q.seq||0)+1;const x={...pick(p,QF),amount:+p.amount,ask:{type:pl.type,days:pl.days,n:pl.n},plan:null,gname:g.name,bc:p.bc||'',hasbc:!!p.bc,id:IDS(),no:qNo(q.seq),st:'new',at:Date.now(),hist:[],pays:[],cmts:[]};d.qh.push(x);L.put(d);return{no:x.no,at:x.at}}
 if(kind!='vol')throw new Error('invalid');if(!norm(p.name)||!/^01[0-9]{9}$/.test(norm(p.mobile)))throw new Error('invalid');const x={...pick(p,['name','mobile','addr','skill','job','note','photo']),id:IDS(),st:'new',hist:[],at:Date.now()};d.vol.push(x);L.put(d);return{no:x.id}},
async lookup(no,mobile){const d=L.get(),x=d.apps.find(a=>String(a.no).toUpperCase()==norm(no).toUpperCase()&&String(a.mobile)==norm(mobile));return x?pubApp(x):null},
async sbLookup(no,mobile){const d=L.get(),x=d.edu.find(a=>String(a.no).toUpperCase()==norm(no).toUpperCase()&&String(a.mobile)==norm(mobile));return x?{no:x.no,ed:x.ed,year:x.year,name:x.name,cls:x.cls,school:x.school,type:x.type,st:x.st,at:x.at,sup:x.st=='approved'?x.sup||null:null,pnote:x.pnote||''}:null},
async qLookup(no,mobile){const d=L.get(),x=(d.qh||[]).find(a=>String(a.no).toUpperCase()==norm(no).toUpperCase()&&String(a.mobile)==norm(mobile));return x?qPub(d,x):null},
async result(ed,roll){const d=L.get(),e=edOf(d,ed);if(!e)return null;if(!e.pub)return{hidden:true};const r=ranking(d,e.id).find(x=>String(x.roll)==norm(roll));return r?resOf(d,e,r):null},
async cert(ed,roll,mobile){const d=L.get(),e=edOf(d,ed);if(!e)return null;if(!e.pub)return{hidden:true};const r=ranking(d,e.id).find(x=>String(x.roll)==norm(roll)&&String(x.mobile)==norm(mobile));return r?{...resOf(d,e,r),father:r.father,photo:r.photo,certNo:certNo(d,e,r.roll),vt:r.vt}:null},
async verify(roll,key){const d=L.get(),x=d.apps.find(a=>String(a.roll)==norm(roll)&&a.st=='approved'&&a.vt&&a.vt==norm(key));if(!x)return null;const e=edOf(d,x.ed)||{};return{name:x.name,roll:x.roll,cls:x.cls,school:x.school,photo:x.photo,center:e.center,exam:e.exam,ed:e.id,year:e.year,prog:e.prog}},
async verifyCert(ed,roll,key){const d=L.get(),e=edOf(d,ed);if(!e||!e.pub)return null;const r=ranking(d,e.id).find(x=>String(x.roll)==norm(roll)&&x.vt&&x.vt==norm(key));return r?{...resOf(d,e,r),certNo:certNo(d,e,r.roll)}:null},
async success(ed){const d=L.get(),e=edOf(d,ed);if(!e)return null;if(!e.pub||!e.slist)return{hidden:true};return{total:e.total||100,list:ranking(d,e.id).filter(x=>x._g&&!x.hide).map(x=>({name:x.name,school:x.school,cls:x.cls,roll:x.roll,marks:x.marks,rank:x._r,grade:x._g,photo:x.pubok&&x.photo&&x.photo.length>200?x.photo:''}))}},
/* no built-in logins: in local test mode the first visit to the admin panel creates the System Admin */
needSetup(){return !L.get().users.some(u=>u.on&&u.role=='super')},
setupAdmin(p){const d=L.get();if(d.users.some(u=>u.on&&u.role=='super'))throw new Error('exists');d.users.push({id:'u'+IDS(),uid:p.uid,name:p.name,pass:p.pass,role:'super',on:true});L.put(d);return true},
async putBc(){},
async login(id,pw){const u=L.get().users.find(x=>x.uid==id&&x.pass==pw&&x.on);if(!u)throw new Error('bad');sessionStorage.setItem('au_sess',u.uid);return{id:u.id,uid:u.uid,name:u.name,role:u.role,pid:u.pid||'',on:true}},
async session(){const id=sessionStorage.getItem('au_sess');if(!id)return null;const u=L.get().users.find(x=>x.uid==id&&x.on);return u?{id:u.id,uid:u.uid,name:u.name,role:u.role,pid:u.pid||'',on:true}:null},
logout(){sessionStorage.removeItem('au_sess')},
/* portal + contributions (they write straight to storage: an admin screen must reload its data afterwards) */
async portal(){const u=await L.session();if(!u)throw new Error('login');return portalOf(L.get(),u)},
async contribute(p){const u=await L.session(),d=L.get();const t=mkContribution(d,u,p);L.put(d);return txPub(t)},
async pledge(p){const u=await L.session(),d=L.get();const x=mkPledge(d,u,p);L.put(d);return x},
/* volunteer decision on the admin's in-memory data d (the admin saves afterwards) */
async volDecide(d,u,id,st,note){return volDecide(d,u,id,st,note)},
/* own profile on the caller's data d (admin): also saved to storage */
async myProfile(){const u=await L.session();if(!u)throw new Error('login');const me=(L.get().ppl||[]).find(x=>x.id==u.pid);if(!me)return null;const o={id:me.id,type:me.type,core:!!me.core,show:me.show!==false};PROF_F.forEach(k=>o[k]=me[k]||'');return o},
async saveProfile(d,u,p){const me=saveProfile(d,u,p);const s=L.get();const i=(s.ppl||[]).findIndex(x=>x.id==me.id);if(i>=0)s.ppl[i]={...me};else s.ppl.push({...me});const us=(s.users||[]).find(x=>x.uid==u.uid);if(us)us.pid=me.id;L.put(s);return me},
/* held cash -> bank, on the caller's data d (admin): saves to storage too, so the portal/my screens see it at once */
async cashDeposit(d,u,ids,acc,dd,ref){const T=cashDeposit(d,u,ids,acc,dd,ref);const s=L.get();T.forEach(t=>{const i=(s.tx||[]).findIndex(x=>x.id==t.id);if(i>=0)s.tx[i]={...t}});L.put(s);return T.map(txPub)},
/* v12 project expenses: the leader's page works on storage (an admin screen must reload its data afterwards); decisions work on the caller's data d */
async myExp(){const u=await L.session();if(!u)throw new Error('login');return expOf(L.get(),u)},
async expSubmit(p){const u=await L.session(),d=L.get();if(!u)throw new Error('login');const x=mkExpense(d,u,p);L.put(d);return x},
async expDecide(d,u,id,st,note,acc,self,rev){const r=decideExpense(d,u,id,st,note,acc,self,rev);L.put(d);return r},
async voucher(id){return((L.get().vch||[]).find(v=>v.id==id)||{}).img||''},
async saveFin(d,id,o){const p=(d.proj||[]).find(x=>x.id==id);Object.assign(p,o);return p},
async load(){return L.get()},async save(d){L.put(d)},async getBc(x){return x.bc||''},async createUser(){throw new Error('local mode')}};
/* ---------------- CLOUD driver (Supabase REST) ---------------- */
let SNAP={},PREV=null,Q=Promise.resolve();
const tk=()=>sessionStorage.getItem('au_tok');
async function rest(path,o,t){o=o||{};
 const go=async tok=>{const r=await fetch(C.supabaseUrl+path,{...o,headers:{apikey:C.supabaseKey,Authorization:'Bearer '+(tok||C.supabaseKey),'Content-Type':'application/json',...(o.headers||{})}});const x=await r.text();if(!r.ok){let m=x;try{const j=JSON.parse(x);m=j.message||j.msg||j.error_description||x}catch(e){}const er=new Error(m);er.status=r.status;throw er}return x?JSON.parse(x):null};
 try{return await go(t)}catch(e){if(t&&(e.status==401||/JWT/i.test(e.message))&&await refresh())return go(tk());throw e}}
async function refresh(){const rt=sessionStorage.getItem('au_rt');if(!rt)return false;try{const r=await rest('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:rt})});sessionStorage.setItem('au_tok',r.access_token);sessionStorage.setItem('au_rt',r.refresh_token);return true}catch(e){return false}}
const rpc=(fn,a)=>rest('/rest/v1/rpc/'+fn,{method:'POST',body:JSON.stringify(a||{})},tk());
const ARR=['apps','vol','edu','qh','acct','tx','bill','pledge','pexp','proj','ppl','cm','news','spn','alok','roles','log','prog','ed'],ONE=['set','home'],ser=x=>JSON.stringify(x,(k,v)=>k[0]=='_'&&k!='_v7'?undefined:v);
/* A ledger number is given in this browser. If another login, or an approval on the server, used it first, the database refuses the save:
   the new entries then get the next free numbers (also in their log lines). d._ren = {old: new} lets the panel show them. */
async function renum(d,docs,lgs,t){const N=docs.filter(u=>u.coll=='tx'&&!SNAP[u.key]),S=[],map={};if(!N.length)return false;
 for(let o=0;;o+=1000){const r=await rest('/rest/v1/docs?select=id,no:data->>no&coll=eq.tx&order=id.asc',{headers:{Range:o+'-'+(o+999)}},t);S.push(...r);if(r.length<1000)break}
 for(const u of N){const x=(d.tx||[]).find(z=>z.id==u.id);if(!x||!S.some(s=>s.no==x.no&&s.id!=x.id))continue;const no=txNo({tx:[...S,...d.tx]});map[x.no]=no;x.no=no;u.s=ser(x)}
 if(!Object.keys(map).length)return false;
 lgs.forEach(u=>{const x=(d.log||[]).find(z=>z.id==u.id);if(x){x.a=String(x.a).replace(/TX\d\d-\d+/g,m=>map[m]||m);u.s=ser(x)}});d._ren={...(d._ren||{}),...map};return true}
/* A project is edited in two places: its own form, and budget / leader / progress in the accounts. A save sends the whole record, so the parts
   not changed here first take what someone else saved meanwhile. */
async function mergeProj(d,docs,t){const P=docs.filter(u=>u.coll=='proj'&&SNAP[u.key]);if(!P.length)return;
 const r=await rest('/rest/v1/docs?select=id,data&coll=eq.proj&id=in.('+P.map(u=>encodeURIComponent('"'+String(u.id).replace(/["\\]/g,'\\$&')+'"')).join(',')+')',{},t);
 for(const u of P){const s=(r.find(z=>z.id==u.id)||{}).data,x=(d.proj||[]).find(z=>z.id==u.id);if(!s)continue;const b=JSON.parse(SNAP[u.key]),m=JSON.parse(u.s);
  for(const k of new Set([...Object.keys(s),...Object.keys(m)])){const v=ser(m[k]);if(v!==ser(b[k])||v===ser(s[k]))continue;
   if(x&&ser(x[k])===v){if(k in s)x[k]=s[k];else delete x[k]}if(k in s)m[k]=s[k];else delete m[k]}
  u.s=ser(m)}}
async function push(d){const t=tk(),up=[],del=[],seen={};
 const add=(coll,id,obj)=>{const key=coll+'|'+id,s=ser(obj);seen[key]=1;if(SNAP[key]!==s)up.push({coll,id,s,key})};
 ARR.forEach(k=>(d[k]||[]).forEach(x=>{if(!x.id)x.id=IDS();add(k,x.id,x)}));ONE.forEach(k=>add(k,'main',d[k]));
 for(const key in SNAP)if(!seen[key]&&!key.startsWith('u|')&&!(d.users||[]).some(u=>'u|'+u.id==key))del.push(key);
 /* log rows go in their own plain insert: staff may add to the log but not read it, and an upsert (on_conflict) needs read access */
 const lgs=up.filter(u=>u.coll=='log'),docs=up.filter(u=>u.coll!='log');
 await mergeProj(d,docs,t);
 for(let i=0,n=0;i<docs.length;i+=100){const b=docs.slice(i,i+100);
  try{await rest('/rest/v1/docs?on_conflict=coll,id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:'['+b.map(u=>JSON.stringify({coll:u.coll,id:String(u.id),data:JSON.parse(u.s)})).join(',')+']'},t)}
  catch(e){if(n++<3&&/docs_no_unique/.test(e.message)&&await renum(d,docs,lgs,t)){i-=100;continue}throw e}
  b.forEach(u=>{SNAP[u.key]=u.s})}
 if(lgs.length){const put=L=>rest('/rest/v1/docs',{method:'POST',headers:{Prefer:'return=minimal'},body:'['+L.map(u=>JSON.stringify({coll:'log',id:String(u.id),data:JSON.parse(u.s)})).join(',')+']'},t);
  /* 409: the row already arrived, only its answer was lost (weak connection) */
  try{await put(lgs)}catch(e){if(e.status!=409)throw e;for(const u of lgs)try{await put([u])}catch(e2){if(e2.status!=409)throw e2}}
  lgs.forEach(u=>{SNAP[u.key]=u.s})}
 for(const key of del){if(key.startsWith('u|'))continue;const p=key.indexOf('|');await rest('/rest/v1/docs?coll=eq.'+encodeURIComponent(key.slice(0,p))+'&id=eq.'+encodeURIComponent(key.slice(p+1)),{method:'DELETE'},t);delete SNAP[key]}
 const uk={};(d.users||[]).forEach(u=>{const key='u|'+u.id,s=ser({uid:u.uid,name:u.name,role:u.role,on:u.on,pid:u.pid||''});uk[key]=1;if(SNAP[key]!==s){SNAP[key]=s;uk[key]=u}});
 for(const key in uk)if(uk[key]!==1)await rest('/rest/v1/profiles?on_conflict=user_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({user_id:uk[key].id,uid:uk[key].uid,name:uk[key].name,role:uk[key].role,pid:uk[key].pid||null,active:!!uk[key].on})},t);
 for(const key in SNAP)if(key.startsWith('u|')&&!uk[key]){const id=key.slice(2);await rest('/rest/v1/profiles?user_id=eq.'+encodeURIComponent(id),{method:'DELETE'},t);delete SNAP[key]}}
/* modules whose 'edit' right allows writing a collection, where the names differ (can_edit in schema.sql) */
const CAN_W={apps:['apps','res'],ed:['sch','res'],qh:['qard'],acct:['acc'],tx:['acc'],bill:['acc'],pledge:['acc','donor'],pexp:[],roles:[],log:[]};
const K={mode:'cloud',
content:()=>rpc('public_content'),
apply:(kind,p)=>rpc('submit_application',{kind,payload:p}),
lookup:(no,mobile)=>rpc('get_application',{p_no:norm(no),p_mobile:norm(mobile)}),
sbLookup:(no,mobile)=>rpc('get_support_status',{p_no:norm(no),p_mobile:norm(mobile)}),
qLookup:async(no,mobile)=>{const x=await rpc('get_qard_status',{p_no:norm(no),p_mobile:norm(mobile)});if(x&&(x.st=='disb'||x.st=='closed'))x.sched=qSched(x);return x},
result:(ed,roll)=>rpc('get_result_ed',{p_ed:norm(ed),p_roll:norm(roll)}),
cert:(ed,roll,mobile)=>rpc('get_certificate',{p_ed:norm(ed),p_roll:norm(roll),p_mobile:norm(mobile)}),
verify:(roll,key)=>rpc('verify_roll',{p_roll:norm(roll),p_key:norm(key)}),
verifyCert:(ed,roll,key)=>rpc('verify_certificate',{p_ed:norm(ed),p_roll:norm(roll),p_key:norm(key)}),
success:ed=>rpc('get_success_list',{p_ed:norm(ed)}),
async profile(){const id=sessionStorage.getItem('au_uid'),t=tk();if(!t)return null;const r=await rest('/rest/v1/profiles?user_id=eq.'+encodeURIComponent(id)+'&select=*',{},t);return r&&r[0]&&r[0].active?{id:r[0].user_id,uid:r[0].uid,name:r[0].name,role:r[0].role,pid:r[0].pid||'',on:true}:null},
needSetup(){return false},
async putBc(id,img){await rest('/rest/v1/docs?on_conflict=coll,id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify([{coll:'bc',id:String(id),data:{img}}])},tk())},
async login(id,pw){const r=await rest('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email:id,password:pw})});sessionStorage.setItem('au_tok',r.access_token);sessionStorage.setItem('au_rt',r.refresh_token);sessionStorage.setItem('au_uid',r.user.id);const p=await K.profile();if(!p){K.logout();throw new Error('no profile')}return p},
async session(){if(!tk())return null;try{return await K.profile()}catch(e){return null}},
logout(){['au_tok','au_rt','au_uid'].forEach(k=>sessionStorage.removeItem(k))},
portal:async()=>finishPortal(await rpc('my_portal',{})),
contribute:p=>rpc('submit_contribution',{p}),
pledge:p=>rpc('save_pledge',{p}),
/* runs on the server (security definer: adds the person even if the trustee cannot edit People), then mirrors the change into d */
myProfile:()=>rpc('get_my_profile',{}),
async saveProfile(d,u,p){const me=await rpc('save_my_profile',{p});if(me&&me.id){const i=(d.ppl||[]).findIndex(x=>x.id==me.id);if(i>=0)d.ppl[i]=me;else (d.ppl=d.ppl||[]).push(me);SNAP['ppl|'+me.id]=ser(me);if(u)u.pid=me.id;const us=(d.users||[]).find(x=>u&&x.uid==u.uid);if(us){us.pid=me.id;SNAP['u|'+us.id]=ser({uid:us.uid,name:us.name,role:us.role,on:us.on,pid:us.pid||''})}}return me},
async cashDeposit(d,u,ids,acc,dd,ref){const r=await rpc('confirm_cash_deposit',{p_ids:ids,p_acc:acc,p_d:dd||'',p_ref:ref||''})||[];(r||[]).forEach(t=>{const i=(d.tx||[]).findIndex(x=>x.id==t.id);if(i>=0){d.tx[i]=t;SNAP['tx|'+t.id]=ser(t)}});return r},
/* v12 project expenses: everything runs on the server; the results are mirrored into d and the snapshot, so they are not saved a second time */
async myExp(){const r=await rpc('my_expenses',{})||{};r.projects=(r.projects||[]).map(p=>{const heads={};(p.budget||[]).forEach(b=>{heads[b.h]={h:b.h,budget:+b.a||0,spent:0}});Object.entries(p.heads||{}).forEach(([h,v])=>{(heads[h]=heads[h]||{h,budget:0,spent:0}).spent=+v||0});
 const budget=sum(p.budget||[],b=>b.a),exp=+p.exp||0;return{id:p.id,title:p.title,status:p.status,fin:{id:p.id,title:p.title,budget,exp,pend:+p.pend||0,left:budget-exp,heads:Object.values(heads)}}});r.list=r.list||[];return r},
expSubmit:p=>rpc('submit_expense',{p}),
async expDecide(d,u,id,st,note,acc,self,rev){const r=await rpc('decide_expense',{p_id:id,p_st:st,p_note:note||'',p_acc:acc||'',p_self:self||'',p_rev:rev??null}),put=(k,x)=>{const i=d[k].findIndex(z=>z.id==x.id);if(i>=0)d[k][i]=x;else d[k].push(x);SNAP[k+'|'+x.id]=ser(x)},rm=(k,i)=>{d[k]=d[k].filter(z=>z.id!=i);delete SNAP[k+'|'+i]};
 if(r.x)put('pexp',r.x);else rm('pexp',id);(r.tx||[]).forEach(t=>put('tx',t));(r.del||[]).forEach(i=>rm('tx',i));return r},
voucher:id=>rpc('get_voucher',{p_id:id}),
async saveFin(d,id,o){const r=await rpc('save_project_finance',{p_id:id,p:o}),p=(d.proj||[]).find(x=>x.id==id),k='proj|'+id;if(p)Object.assign(p,r);if(SNAP[k])SNAP[k]=ser(Object.assign(JSON.parse(SNAP[k]),r));return p},
async volDecide(d,u,id,st,note){const r=await rpc('decide_volunteer',{p_id:id,p_st:st,p_note:note});const i=d.vol.findIndex(x=>x.id==id);if(i>=0&&r.v){d.vol[i]=r.v;SNAP['vol|'+id]=ser(r.v)}if(r.p){d.ppl.push(r.p);SNAP['ppl|'+r.p.id]=ser(r.p)}return r},
async load(){const t=tk(),rows=[];for(let o=0;;o+=1000){const r=await rest('/rest/v1/docs?select=coll,id,data&coll=not.in.(bc,vch)&order=coll.asc,id.asc',{headers:{Range:o+'-'+(o+999)}},t);rows.push(...r);if(r.length<1000)break}
 const d=seed(false);ARR.forEach(k=>{d[k]=[]});let had={};
 rows.forEach(x=>{had[x.coll]=1;if(ONE.includes(x.coll)||x.coll=='sch')d[x.coll]=x.data;else if(d[x.coll])d[x.coll].push(x.data)});
 if(!had.home)delete d.home;
 d.log.sort((a,b)=>b.t-a.t);const pr=await rest('/rest/v1/profiles?select=*',{},t);d.users=pr.map(p=>({id:p.user_id,uid:p.uid,name:p.name,role:p.role,pid:p.pid||'',on:p.active}));
 if(!d.roles.length)d.roles=DR();
 PREV=SNAP;SNAP={};ARR.forEach(k=>d[k].forEach(x=>{SNAP[k+'|'+x.id]=ser(x)}));ONE.forEach(k=>{if(had[k])SNAP[k+'|main']=ser(d[k])});if(had.sch)SNAP['sch|main']='{}';d.users.forEach(u=>{SNAP['u|'+u.id]=ser({uid:u.uid,name:u.name,role:u.role,on:u.on,pid:u.pid||''})});
 const my=(d.users.find(u=>u.id==sessionStorage.getItem('au_uid'))||{}).role,pm=my=='super'?null:JSON.parse(JSON.stringify((d.roles.find(r=>r.id==my)||{}).perm||{}));
 migrate(d);delete d._mig;
 /* the number counter (seq) is worked out on load; the server numbers applications itself, so it is not a change to save */
 d.ed.forEach(e=>{const k='ed|'+e.id;if(SNAP[k]&&ser({...JSON.parse(SNAP[k]),seq:0})===ser({...e,seq:0}))SNAP[k]=ser(e)});
 /* what migrate() filled in is saved by a user who may write that collection (same rules as can_edit in schema.sql). For anyone else it is not
    a change: the database would refuse their whole save because of, for example, a project they may only view. */
 if(pm)ARR.concat(ONE).forEach(k=>{if((CAN_W[k]||[k]).some(m=>pm[m]=='edit'))return;(ONE.includes(k)?[['main',d[k]]]:d[k].map(x=>[x.id,x])).forEach(([id,x])=>{if(SNAP[k+'|'+id])SNAP[k+'|'+id]=ser(x)})});
 return d},
/* the loaded data was not used (something was edited meanwhile): go back to the previous snapshot */
keep(){if(PREV){SNAP=PREV;PREV=null}},
save(d){const p=Q.catch(()=>{}).then(()=>push(d));Q=p;return p},
async getBc(x){const r=await rest('/rest/v1/docs?coll=eq.bc&id=eq.'+encodeURIComponent(x.id)+'&select=data',{},tk());return r&&r[0]?r[0].data.img:''},
async setPassword(id,pw){await rpc('set_user_password',{p_user:id,p_pass:pw})},
async createUser(email,pw,name,role,pid){const r=await rest('/auth/v1/signup',{method:'POST',body:JSON.stringify({email,password:pw})});const id=r.id||(r.user&&r.user.id);if(!id)throw new Error('Signup failed - check Supabase Auth settings');await rest('/rest/v1/profiles',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({user_id:id,uid:email,name,role,pid:pid||null,active:true})},tk());SNAP['u|'+id]=ser({uid:email,name,role,on:true,pid:pid||''});return id}};
const API=CLOUD?K:L;Object.assign(API,{EXP_SRC,ANIMS,PAGES,pageHero,BNF_F,PHERO,AWARDS,AW_CAT,UNIONS,awName,ALOK,ALOKP,byOrd,QNMAX,QDEF,PCARD,PROF_F,QMAXD,QPLAN,qPlan,addDays,PSTAT,isDone,receivers,isRcv,isCashDon,svg,iconName,SIC_LIST,MEMBER_T,ledger,projFin,qardFin,pledgeDue,periods,ACCSET,METHODS,CTYPES,VOL_ST,canVol,txNo,portalOf,today,pubProj,qSched,canSet,winState,PTYPES,QARD,SBS_ST,QH_ST,SEED:seed,DR,siteUrl,IDS,PX,ranking,migrate,closedEd,noPrefix,certNo,exEd,HOME,PROG,MODS});window.API=API;
})();
