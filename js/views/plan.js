const PlanView = {};

function presetLabel(p){ return t({week:'pWeek', month:'pMonth', nextMonth:'pNextMonth', quarter:'pQuarter', custom:'pCustom'}[p]||'pCustom'); }
function poolIndex(id){ return Math.max(0, S().pools.findIndex(p=>p.id===id)); }
function personPoolIdx(pid){ const p = personById(pid); return p ? poolIndex(p.pool) : 0; }

function tileSummaries(){
  const P = S().period, C = S().calendar;
  const pv = volumePreview();
  const out = {};
  if(P.goal==='coverage'){
    out.period = {v:t('goalCoverage'), s: pv.reachable ? t('covUntil', fmtDate(isoOf(pv.end),'dm'), pv.workdays) : t('covUnreachable'), warn:!pv.reachable};
  } else if(pv.invalid){
    out.period = {v:presetLabel(P.preset), s:t('errRange'), warn:true};
  } else {
    const label = P.preset==='custom' ? fmtDate(isoOf(pv.start),'dm')+' – '+fmtDate(isoOf(pv.end),'dm') : presetLabel(P.preset);
    out.period = {v:label, s:fmtDate(isoOf(pv.start),'dm')+' – '+fmtDate(isoOf(pv.end),'dm')};
  }
  const order = [6,0,1,2,3,4,5].filter(d=>C.workdays.includes(d));
  const extra = [];
  if(C.holidays.length) extra.push(C.holidays.length+' '+t('holidays'));
  if(C.extra.length) extra.push('+'+C.extra.length);
  const tuned = Object.values(S().days).filter(c=>c && Object.values(c).some(x=>x!=null && x!=='' && !(Array.isArray(x) && !x.length))).length;
  if(tuned) extra.push(tuned+' '+t('rDays'));
  const contiguous = order.every((d,i)=>!i || d===(order[i-1]+1)%7);
  out.workdays = {v:contiguous && order.length>1 ? wdName(order[0],'short')+' – '+wdName(order.at(-1),'short') : order.map(d=>wdName(d,'min')).join(' · ') || '—', s: extra.join(' · ') || t('workdaysN',pv.workdays||0)};
  const VD = S().volume;
  out.visits = {v:(pv.total||0)+' '+(App.ui.lang==='ar'?'زيارة':'visits'), s: pv.overCapacity ? t('vOver', pv.total, pv.capacity) : (pv.goal==='range' && pv.workdays ? t(VD.dayMode==='exactly' ? 'vDayExactly' : 'vDayUpTo', VD.perDay||1, pv.workdays) : t('vSummary', pv.basic||0, pv.contracted||0)), warn:!!pv.overCapacity};
  const act = activePeople();
  out.team = {v:t('teamActive', act.length), s:S().pools.map(pl=>act.filter(p=>p.pool===pl.id).length+' '+poolName(pl)).join(' · ')};
  const gOn = S().goals.filter(g=>g.on);
  const gp = goalsPreview();
  out.goals = {v: gOn.length ? (gOn.length===1 ? goalTitle(gOn[0]) : t('goalsN', gOn.length)) : t('goalsNoneShort'), s: gp ? t('goalsDemand', gp.must, gp.try) : '—'};
  const ov = S().overrides.filter(o=>o.on!==false && o.facilityId);
  const inWin = gp ? overridesIn(gp.win.start, gp.win.end).length : 0;
  const bad = ov.filter(o=>overrideIssues(o).some(x=>x.sev!=='info')).length;
  out.fixed = {v: ov.length ? t('fixedN', ov.length) : t('fixedNone'), s: bad ? t('fixedBad', bad) : (ov.length ? t('fixedInPlan', inWin) : t('fixedTap')), warn:!!bad};
  return out;
}

function buildSetupStrip(){
  const strip = el('section', {class:'setup', id:'setup-strip', 'aria-label':t('tabPlan')});
  const tiles = {};
  const defs = [
    {k:'period', label:'sPeriod', icon:ICON.cal, build:periodPop},
    {k:'workdays', label:'sWorkdays', icon:ICON.grid, build:workdaysPop},
    {k:'visits', label:'sVisits', icon:ICON.building, build:visitsPop},
    {k:'team', label:'sTeam', icon:ICON.users, build:teamPop},
    {k:'goals', label:'sGoals', icon:ICON.target, build:goalsPop},
    {k:'fixed', label:'sFixed', icon:ICON.flag, build:fixedPop}
  ];
  for(const d of defs){
    const v = el('span', {class:'v'}), s = el('span', {class:'s'});
    const tile = el('button', {type:'button', class:'setup-tile', 'aria-haspopup':'dialog'}, [el('span', {class:'k'}, [el('span', {html:d.icon, style:{display:'flex'}}), t(d.label)]), v, s]);
    tile.dataset.kind = d.k;
    tile.addEventListener('click', ()=>popover(tile, (close, refresh)=>[el('div', {class:'pop-title'}, t(d.label)), d.build(refresh)], {width:d.k==='visits'||d.k==='team'||d.k==='goals'||d.k==='fixed'?400:380, noRefocus:false}));
    tiles[d.k] = {tile, v, s};
    strip.appendChild(tile);
  }
  const go = el('div', {class:'setup-go'});
  const btn = el('button', {type:'button', class:'gen-btn', id:'generate-btn'}, [el('span', {html:ICON.sparkle, style:{display:'flex'}}), el('span', {class:'gl'}, App.plan ? t('regenerate') : t('generate'))]);
  btn.addEventListener('click', ()=>runGenerate(btn));
  go.appendChild(btn);
  strip.appendChild(go);
  strip.update = function(){
    const sm = tileSummaries();
    for(const k in tiles){ tiles[k].v.textContent = sm[k].v; tiles[k].s.textContent = sm[k].s; tiles[k].s.classList.toggle('warn', !!sm[k].warn); }
    btn.querySelector('.gl').textContent = App.plan ? t('regenerate') : t('generate');
    go.hidden = !App.plan;
    strip.classList.toggle('preparing',!App.plan);
    for(const {tile,v,s} of Object.values(tiles)) tile.title = v.textContent+' · '+s.textContent;
    if(!App.plan && document.getElementById('plan-empty')) renderResults();
  };
  strip.update();
  PlanView.strip = strip;
  return strip;
}
function settingsChanged(refresh){
  commit('settings');
  if(PlanView.strip && PlanView.strip.isConnected) PlanView.strip.update();
  if(refresh) refresh();
  if(activePop) activePop.position();
}

function periodPop(refresh){
  const P = S().period;
  const box = el('div', {class:'stack', style:{gap:'12px'}});
  box.appendChild(Seg([{value:'range', label:t('goalRange')},{value:'coverage', label:t('goalCoverage')}], P.goal, v=>{ P.goal = v; settingsChanged(refresh); }, {cls:'block'}));
  if(P.goal==='range'){
    box.appendChild(Seg(['week','month','nextMonth','quarter','custom'].map(p=>({value:p, label:presetLabel(p)})), P.preset, v=>{
      P.preset = v;
      if(v==='custom' && (!P.start || !P.end)){ const w = presetWindow('month'); P.start = isoOf(w.start); P.end = isoOf(w.end); }
      settingsChanged(refresh);
    }));
    if(P.preset==='custom'){
      box.appendChild(el('div', {class:'grid-2'}, [
        el('div', {class:'field'}, [el('label', null, t('from')), DateInput(P.start, v=>{ P.start = v; settingsChanged(); }, {rangeWith:()=>P.end})]),
        el('div', {class:'field'}, [el('label', null, t('to')), DateInput(P.end, v=>{ P.end = v; settingsChanged(); }, {rangeWith:()=>P.start})])
      ]));
    }
  } else {
    const sc = P.scope;
    box.appendChild(el('div', {class:'field'}, [el('label', null, t('scope')), Seg([{value:'all',label:t('scopeAll')},{value:'type',label:t('scopeType')},{value:'category',label:t('scopeCategory')},{value:'location',label:t('scopeLocation')}], sc.kind, v=>{ P.scope = {kind:v, ids:[]}; settingsChanged(refresh); })]));
    if(sc.kind!=='all'){
      let opts;
      if(sc.kind==='type') opts = [{value:'basic', label:t('kBasic')},{value:'contracted', label:t('kContracted')}];
      else if(sc.kind==='category') opts = App.data.categories.filter(c=>c.kind!=='excluded').map(c=>({value:c.name, label:c.name}));
      else { const used = new Set(schedulableFacilities().map(f=>f.locationId)); opts = App.data.locations.filter(l=>used.has(l.id)).map(l=>({value:l.id, label:l.name})); }
      box.appendChild(ChipToggles(opts, sc.ids, ids=>{ P.scope.ids = ids; settingsChanged(); }));
    }
    box.appendChild(el('div', {class:'grid-2'}, [
      el('div', {class:'field'}, [el('label', null, t('times')), Stepper(P.times||1, v=>{ P.times = v; settingsChanged(); }, {min:1, max:6})]),
      el('div', {class:'field'}, [el('label', null, t('startDate')), DateInput(P.start || todayISO(), v=>{ P.start = v; settingsChanged(); })])
    ]));
  }
  const pv = volumePreview();
  box.appendChild(el('div', {class:'hint'}, pv.goal==='coverage' ? (pv.reachable ? t('covUntil', fmtDate(isoOf(pv.end)), pv.workdays) : t('covUnreachable')) : (pv.invalid ? t('errRange') : t('workdaysN', pv.workdays))));
  return box;
}

function workdaysPop(){
  const C = S().calendar;
  return el('div', {class:'stack', style:{gap:'14px'}}, [
    el('div', {class:'field'}, [el('label', null, t('sWorkdays')), DaySet(C.workdays, v=>{ C.workdays = v; settingsChanged(); })]),
    el('div', {class:'field'}, [el('label', null, t('holidays')), MultiDates(C.holidays, v=>{ C.holidays = v; settingsChanged(); }, {isWork:iso=>isWorkday(ordOf(iso))})]),
    el('div', {class:'field'}, [el('label', null, t('extraDays')), MultiDates(C.extra, v=>{ C.extra = v; settingsChanged(); })]),
    el('button', {type:'button', class:'link', style:{alignSelf:'flex-start', fontSize:'12.5px'}, onclick:()=>{ closePop(); goTab('rules', 'rule-days'); }}, t('rDays')+' →')
  ]);
}

function visitsPop(refresh){
  const V = S().volume;
  const box = el('div', {class:'stack', style:{gap:'12px'}});
  if(S().period.goal==='coverage'){
    const pv = volumePreview();
    box.appendChild(el('div', {class:'banner info'}, t('vSummary', pv.basic, pv.contracted)));
  } else {
    box.appendChild(Seg([{value:'fill',label:t('vFill')},{value:'exact',label:t('vExact')},{value:'quota',label:t('vQuota')},{value:'fixed',label:t('vFixed')}], V.mode, v=>{ V.mode = v; settingsChanged(refresh); }, {cls:'block'}));
    box.appendChild(el('div', {class:'field'}, [el('label', null, t('vFillMode')), Seg([{value:'fill',label:t('vFillRest')},{value:'goals',label:t('vFillGoals')}], V.fill, v=>{ V.fill = v; settingsChanged(refresh); }, {cls:'block'})]));
    const live = el('div', {class:'hint'});
    const paint = ()=>{ const pv = volumePreview(); live.textContent = t('vSummary', pv.basic, pv.contracted)+' · '+t('capLine', pv.capacity); live.style.color = pv.overCapacity ? 'var(--warn)' : ''; };
    if(V.mode==='fill'){
      box.appendChild(el('div', {class:'field'}, [el('label', null, t('vShare')), Slider(Math.round(V.share*100), v=>{ V.share = v/100; settingsChanged(); paint(); }, {min:0, max:100, step:5, format:v=>v+'%'})]));
      box.appendChild(el('div', {class:'field'}, [el('label', null, t('vTotal')), el('div', {class:'row wrap', style:{gap:'8px', alignItems:'center'}}, [
        Stepper(V.total.n, v=>{ V.total.n = v; settingsChanged(refresh); }, {min:1, max:5000, nullable:true, sm:true, placeholder:t('noLimit')}),
        V.total.n!=null ? Seg([{value:'upTo',label:t('vUpTo')},{value:'exactly',label:t('vExactlyOpt')}], V.total.mode, v=>{ V.total.mode = v; settingsChanged(); paint(); }, {cls:'sm'}) : null
      ])]));
    } else if(V.mode==='exact'){
      box.appendChild(el('div', {class:'field'}, [el('label', null, t('vCountMode')), Seg([{value:'upTo',label:t('vUpTo')},{value:'exactly',label:t('vExactlyOpt')}], V.exactMode, v=>{ V.exactMode = v; settingsChanged(); }, {cls:'block'})]));
      box.appendChild(el('div', {class:'grid-2'}, [
        el('div', {class:'field'}, [el('label', null, t('kBasic')), Stepper(V.exact.basic, v=>{ V.exact.basic = v; settingsChanged(); paint(); }, {min:0, max:500})]),
        el('div', {class:'field'}, [el('label', null, t('kContracted')), Stepper(V.exact.contracted, v=>{ V.exact.contracted = v; settingsChanged(); paint(); }, {min:0, max:500})])
      ]));
    } else if(V.mode==='fixed'){
      box.appendChild(el('div', {class:'hint'}, t('vFixedHint')));
    } else {
      const list = el('div', {class:'stack', style:{gap:'4px', maxHeight:'260px', overflow:'auto'}});
      const pool = schedulableFacilities();
      for(const c of App.data.categories.filter(c=>c.kind!=='excluded')){
        const n = pool.filter(f=>f.category===c.name).length;
        if(!n) continue;
        list.appendChild(el('div', {class:'row'}, [el('span', {class:'dot '+c.kind}), el('span', {style:{flex:'1'}}, c.name), el('span', {class:'muted num', style:{fontSize:'11.5px'}}, '/'+n), Stepper(V.quotas[c.name]||0, v=>{ if(v) V.quotas[c.name] = v; else delete V.quotas[c.name]; settingsChanged(); paint(); }, {min:0, max:n, sm:true})]));
      }
      box.appendChild(list);
    }
    box.appendChild(live); paint();
  }
  box.appendChild(el('div', {class:'field', style:{paddingTop:'10px', borderTop:'1px solid var(--line)'}}, [el('label', null, t('vPerDayMode')), Seg([{value:'upTo',label:t('vUpTo')},{value:'exactly',label:t('vExactlyOpt')}], V.dayMode, v=>{ V.dayMode = v; settingsChanged(refresh); }, {cls:'block'})]));
  box.appendChild(el('div', {class:'grid-2'}, [
    el('div', {class:'field'}, [el('label', null, t('vPerDay')), Stepper(V.perDay||1, v=>{ V.perDay = v; settingsChanged(); }, {min:1, max:10})]),
    el('div', {class:'field'}, [el('label', null, t('vMinPerDay')), Stepper(V.minPerDay, v=>{ V.minPerDay = v ? Math.min(v, V.perDay||1) : null; settingsChanged(); }, {min:1, max:10, nullable:true, placeholder:t('noLimit')})]),
    el('div', {class:'field'}, [el('label', null, t('vPerWeek')), Stepper(V.perWeek, v=>{ V.perWeek = v; settingsChanged(); }, {min:1, max:60, nullable:true, placeholder:t('noLimit')})])
  ]));
  box.appendChild(el('div', {class:'field'}, [el('label', null, t('vUseAll')), Seg([{value:'off',label:t('vUseOff')},{value:'prefer',label:t('vUseTry')},{value:'must',label:t('vUseMust')}], V.useAllDays, v=>{ V.useAllDays = v; V.requireEveryEligibleDay = v!=='off'; settingsChanged(); }, {cls:'block'}), el('div', {class:'hint'}, t('vUseAllHint'))]));
  return box;
}

function teamPop(refresh){
  const pv = volumePreview();
  const days = pv.start!=null && pv.end!=null ? listWorkdays(pv.start, pv.end) : [];
  const box = el('div', {class:'stack', style:{gap:'10px', maxHeight:'420px', overflow:'auto'}});
  for(const pl of S().pools){
    const members = teamPeople().filter(p=>p.pool===pl.id);
    box.appendChild(el('div', {class:'section-title', style:{marginBottom:'0'}}, poolName(pl)+' · '+seatsFor(pl,'basic')+'/'+seatsFor(pl,'contracted')));
    for(const p of members){
      const avail = days.filter(o=>personAvailable(p, o)).length;
      box.appendChild(el('div', {class:'row'}, [
        el('span', {class:'avatar'+(p.gender==='f'?' f':''), style:{width:'28px', height:'28px', fontSize:'12px'}}, p.name.slice(0,1)),
        el('div', {style:{flex:'1', minWidth:'0'}}, [el('div', {style:{fontWeight:'500', fontSize:'13px'}}, p.name), el('div', {class:'muted', style:{fontSize:'11.5px'}}, p.active===false ? t('off') : avail+'/'+days.length)]),
        Switch(p.active!==false, v=>{ p.active = v; commit('data'); if(PlanView.strip) PlanView.strip.update(); refresh(); })
      ]));
    }
  }
  box.appendChild(el('button', {type:'button', class:'link', style:{alignSelf:'flex-start', fontSize:'12.5px'}, onclick:()=>{ closePop(); goTab('team'); }}, t('tabTeam')+' →'));
  return box;
}

function runGenerate(btn){
  if(App.plan && App.plan.approved){
    confirmDialog(t('regenerate'), App.ui.lang==='ar' ? 'الخطة الحالية معتمدة. التوليد ينشئ خطة جديدة دون إلغاء الاعتماد السابق.' : 'Current plan is approved. Generating creates a new plan; the previous approval stays recorded.', {onConfirm:()=>doGenerate(btn)});
    return;
  }
  doGenerate(btn);
}
function genStatusNode(){
  let n = document.getElementById('gen-status');
  if(n) return n;
  const label = el('span', {class:'gs-label'}, t('generating'));
  const bar = el('span', {class:'gs-bar'}, el('span', {class:'gs-fill'}));
  const cancel = el('button', {type:'button', class:'btn sm ghost', id:'gen-cancel', onclick:()=>{ if(GenRun.active) GenRun.active.cancel(); }}, t('cancel'));
  n = el('div', {id:'gen-status', class:'gen-status', role:'status', 'aria-live':'polite'}, [label, bar, cancel]);
  document.body.appendChild(n);
  return n;
}
function setGenProgress(stage, pct){
  const n = document.getElementById('gen-status'); if(!n) return;
  const key = {select:'genStageSelect', layout:'genStageLayout', teams:'genStageTeams', repair:'genStageTeams', search:'genStageSearch', lns:'genStageSearch', polish:'genStagePolish', explain:'genStageExplain', done:'genStageExplain'}[stage];
  const p = Math.max(0, Math.min(100, Math.round((pct||0)*100)));
  n.querySelector('.gs-label').textContent = t('generating')+' · '+(key ? t(key) : '')+' '+p+'%';
  n.querySelector('.gs-fill').style.width = p+'%';
}
function diffChipNode(d){
  const keep = ()=>{ App.plan = d.prev; App.ui.diff = null; PlanHistory.undo = []; PlanHistory.redo = []; savePlan(); emit('plan'); };
  return el('div', {class:'banner info', id:'diff-chip', role:'status'}, [
    el('span', {html:ICON.info, style:{display:'flex'}}),
    el('span', {style:{flex:'1', minWidth:'0'}}, t('diffChip', d.added, d.removed, d.moved, d.changed)),
    el('button', {type:'button', class:'btn sm', onclick:keep}, t('diffKeep')),
    el('button', {type:'button', class:'btn sm ghost', onclick:()=>{ App.ui.diff = null; renderResults(); }}, t('diffDismiss'))
  ]);
}

function doGenerate(btn, genOpts){
  closePop();
  if(GenRun.active) return GenRun.active.promise;
  const buttons = [...document.querySelectorAll('.gen-btn')];
  const labels = buttons.map(b=>b.querySelector('.gl'));
  for(const b of buttons){ b.disabled = true; b.classList.add('busy'); }
  for(const l of labels) if(l) l.textContent = t('generating');
  genStatusNode();
  setGenProgress('select', 0);
  const mode = PlanView.mode || 'adaptive';
  const h = startGeneration(genOpts || (mode==='classic' ? {} : {portfolio:mode}), setGenProgress);
  return h.promise.then(res=>{
    const st = document.getElementById('gen-status'); if(st) st.remove();
    for(const b of document.querySelectorAll('.gen-btn')){ b.disabled = false; b.classList.remove('busy'); }
    if(res.cancelled){
      for(const l of document.querySelectorAll('.gen-btn .gl')) l.textContent = App.plan ? t('regenerate') : t('generate');
      toast(t('genCancelled'));
      return res;
    }
    if(res.error){
      for(const l of document.querySelectorAll('.gen-btn .gl')) l.textContent = App.plan ? t('regenerate') : t('generate');
      toast(t({rangeInvalid:'errRange', noWorkdays:'errNoWorkdays', coverageUnreachable:'covUnreachable'}[res.error] || 'errNoWorkdays'));
      return res;
    }
    const prevPlan = App.plan;
    App.plan = res.plan; App.ui.focusPerson = null; App.ui.calMonth = null;
    App.ui.diff = null;
    if(prevPlan && prevPlan.visits && prevPlan.visits.length && res.plan.visits){
      const d = diffPlans(prevPlan, res.plan);
      if(d.added || d.removed || d.moved || d.changed) App.ui.diff = Object.assign(d, {prev:prevPlan, forPlan:res.plan});
    }
    savePlan();
    PlanView.animate = true;
    emit('plan');
    if(res.status && res.status!=='valid') toast(t({infeasible:'toastInfeasible', exhausted:'toastExhausted', invalid:'toastInvalid'}[res.status] || 'toastInvalid'));
    return res;
  });
}

function renderPlan(root){
  const strip = buildSetupStrip();
  root.append(el('div',{class:'plan-title'},[el('h1',null,bi('إعداد الخطة','Plan setup')),el('button',{class:'rules-link',onclick:()=>goTab('rules')},[el('span',{html:ICON.rules}),bi('إعدادات القواعد','Rule settings')])]),strip);
  const results = el('div', {class:'stack', id:'plan-results'});
  root.appendChild(results);
  PlanView.results = results;
  renderResults();
}
function bi(ar,en){ return App.ui.lang==='ar' ? ar : en; }
function previewBoard(){
  const pv=volumePreview(), start=pv.start??todayOrd(), end=pv.end??(start-1);
  const panel=el('section',{class:'card schedule'});
  const first=start-ymdOf(start).d+1;
  if(PlanView.first!==first){ PlanView.month=first; PlanView.first=first; }
  function paint(){
    clear(panel);
    const month=PlanView.month, next=addMonthsOrd(month,1), {y,m}=ymdOf(month);
    const nav=(n,title)=>el('button',{class:'month-arrow',type:'button',title,'aria-label':title,onclick:()=>{PlanView.month=addMonthsOrd(month,n); paint(); panel.querySelectorAll('.month-arrow')[n===1?1:0].focus();}},el('span',{class:n===1?'forward':'back'}));
    const now=el('button',{class:'jump-now',type:'button',onclick:()=>{PlanView.month=todayOrd()-ymdOf(todayOrd()).d+1;paint();}},bi('اليوم','Today'));
    panel.append(el('div',{class:'month-top'},[el('h2',null,[el('span',{html:ICON.cal}),monthName(m)+' '+y]),now,nav(-1,bi('الشهر السابق','Previous month')),nav(1,bi('الشهر التالي','Next month'))]));
    const grid=el('div',{class:'month-grid'});
    for(let d=0;d<7;d++) grid.append(el('span',{class:'weekday'},wdName(d,'short')));
    const offset=month-wdOf(month), count=Math.max(35,Math.ceil((next-offset)/7)*7);
    for(let i=offset;i<offset+count;i++){
      const iso=isoOf(i), inRange=i>=start && i<=end, fixed=isOverrideDate(iso), work=isWorkday(i);
      const state=fixed?t('sFixed'):work?bi('يوم عمل','Workday'):bi('يوم راحة','Day off');
      const title=fmtDate(iso)+' · '+state;
      const cell=el('button',{type:'button',title,'aria-label':title,'aria-haspopup':'dialog',class:'date-box'+(i<month||i>=next?' adjacent':'')+(inRange?(work?' working':' resting'):'')+(todayOrd()===i?' current':'')+(fixed?' pinned':'')},el('span',null,String(ymdOf(i).d)));
      cell.onclick=()=>popover(cell,close=>{
        const cal=S().calendar;
        const change=key=>{
          const had=cal[key].includes(iso);
          for(const k of ['holidays','extra']) cal[k]=cal[k].filter(x=>x!==iso);
          if(!had) cal[key].push(iso);
          close(); settingsChanged();
        };
        const key=cal.holidays.includes(iso)?'holidays':cal.extra.includes(iso)?'extra':work?'holidays':'extra';
        return [el('div',{class:'pop-title'},title),fixed?el('button',{class:'btn outline',onclick:()=>{close();document.querySelector('[data-kind="fixed"]').click();}},t('sFixed')):el('button',{class:'btn outline',onclick:()=>change(key)},cal[key].includes(iso)?bi('استعادة الجدول المعتاد','Restore normal schedule'):work?bi('تعيين كإجازة','Mark as holiday'):bi('إضافة يوم عمل','Add workday'))];
      },{width:275});
      grid.append(cell);
    }
    panel.append(grid,el('div',{class:'month-key'},[el('span',{class:'key-work'},bi('يوم عمل','Workday')),el('span',{class:'key-rest'},bi('يوم راحة','Day off')),el('span',{class:'key-now'},bi('اليوم','Today')),el('button',{class:'return-start',onclick:()=>{PlanView.month=first;paint();}},pv.invalid?t('errRange'):fmtDate(isoOf(start),'dm')+(end>=start?' – '+fmtDate(isoOf(end),'dm'):''))]));
  }
  paint();
  const total=pv.total||0, pct=total?100*pv.basic/total:0;
  const ring=el('div',{class:'volume-ring',html:`<svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke-width="11"><circle cx="60" cy="60" r="53" stroke="var(--line)"/>${total?`<g transform="rotate(-90 60 60)"><circle cx="60" cy="60" r="53" pathLength="100" stroke="var(--gold)"/><circle cx="60" cy="60" r="53" pathLength="100" stroke="var(--primary)" stroke-dasharray="${pct} 100"/></g>`:''}</svg>`});
  ring.append(el('strong',null,String(total)),el('span',null,bi('زيارة','visits')));
  const row=(label,num,c)=>el('div',{class:'mix-line '+c},[label,el('b',null,String(num||0))]);
  const mix=el('div',{class:'visit-mix'},[ring,el('div',{class:'mix-labels'},[row(bi('أساسية','Basic'),pv.basic,'basic-line'),row(bi('متعاقدة','Contracted'),pv.contracted,'contract-line')])]);
  const mode=el('select',{'aria-label':bi('نمط التوليد','Solver mode'),onchange:e=>PlanView.mode=e.target.value},[['adaptive',bi('تكيفي','Adaptive')],['deep',bi('بحث معمّق','Deep search')],['classic',bi('تقليدي','Classic')]].map(([value,label])=>el('option',{value},label)));
  mode.value=PlanView.mode||'adaptive';
  const issue=pv.invalid?t('errRange'):pv.overCapacity?t('vOver',total,pv.capacity):pv.reachable===false?t('covUnreachable'):!pv.workdays?bi('لا توجد أيام عمل','No workdays'):'';
  const summary=el('section',{class:'card overview'},[
    el('h2',null,[el('span',{html:ICON.chart}),bi('ملخص الخطة','Plan overview')]),mix,
    el('div',{class:'stat-row'},[bi('أيام العمل','Workdays'),el('b',null,String(pv.workdays||0))]),
    el('div',{class:'stat-row'},[bi('أعضاء الفريق','Active team'),el('b',null,String(activePeople().length))]),
    el('label',{class:'stat-row'},[bi('نمط التوليد','Solver mode'),mode]),
    issue?el('div',{class:'banner warn',role:'status'},issue):null,
    el('button',{type:'button',class:'gen-btn',onclick:e=>runGenerate(e.currentTarget)},[el('span',{html:ICON.sparkle}),el('span',{class:'gl'},t('generate'))])]);
  return el('div',{id:'plan-empty'},[panel,summary]);
}
function firstRunChecklist(){
  const step = (n, title, hint, btn)=>el('li', {class:'check-step'}, [
    el('span', {class:'check-n', 'aria-hidden':'true'}, String(n)),
    el('div', {class:'check-main'}, [el('b', null, title), el('span', {class:'muted'}, hint)]),
    btn
  ]);
  return el('section', {class:'card', id:'first-run'}, [
    el('div', {class:'card-head'}, [el('h2', null, t('frTitle'))]),
    el('ol', {class:'check-list'}, [
      step(1, t('frDays'), t('frDaysHint'), el('button', {type:'button', class:'btn sm outline', id:'fr-days', onclick:()=>goTab('rules', 'rule-calendar')}, t('frOpen'))),
      step(2, t('frTeam'), t('frTeamHint'), el('button', {type:'button', class:'btn sm outline', id:'fr-team', onclick:()=>goTab('team')}, t('frOpen'))),
      step(3, t('frGen'), t('frGenHint'), el('button', {type:'button', class:'btn sm primary', id:'fr-gen', onclick:()=>{ const b = document.querySelector('#plan-empty .gen-btn'); if(b) runGenerate(b); }}, t('generate')))
    ])
  ]);
}
function renderResults(){
  const root = PlanView.results; if(!root) return;
  clear(root);
  const old = document.getElementById('plan-actionbar'); if(old) old.remove();
  const plan = App.plan;
  if(!plan){
    root.appendChild(previewBoard());
    root.appendChild(firstRunChecklist());
    return;
  }
  const A = analyzePlan(plan);
  PlanView.analysis = A;
  if(plan.stale && !plan.approved){
    root.appendChild(el('div', {class:'banner warn', role:'status'}, [el('span', {html:ICON.alert, style:{display:'flex'}}), t('staleMsg'), el('button', {type:'button', class:'btn sm', onclick:()=>doGenerate(document.getElementById('generate-btn'))}, [el('span', {html:ICON.refresh, style:{display:'flex'}}), t('regenerate')])]));
  }
  if(App.ui.diff && App.ui.diff.forPlan===plan) root.appendChild(diffChipNode(App.ui.diff));
  const sb = planStatusBanner(plan, A);
  if(sb) root.appendChild(sb);
  const card = el('section', {class:'card', id:'plan-card'});
  const vl = (ic, key)=>({label:el('span', {class:'row vlab', style:{gap:'6px'}}, [el('span', {html:ic, style:{display:'flex'}}), el('span', {class:'vt'}, t(key))]), title:t(key)});
  const views = [Object.assign({value:'list'}, vl(ICON.list,'vList')), Object.assign({value:'calendar'}, vl(ICON.cal,'vCalendar')), Object.assign({value:'matrix'}, vl(ICON.grid,'vMatrix')), Object.assign({value:'summary'}, vl(ICON.chart,'vSummaryView'))];
  const head = el('div', {class:'plan-toolbar', style:{padding:'14px 16px', borderBottom:'1px solid var(--line)'}}, [
    el('div', {style:{minWidth:'0'}}, [el('h2', null, t('cycle', plan.cycle)), el('div', {class:'range'}, fmtDate(plan.start,'dm')+' – '+fmtDate(plan.end)+' · '+t('workdaysN', plan.days.length))]),
    el('div', {class:'spacer'}),
    App.ui.focusPerson ? el('button', {type:'button', class:'chip on', onclick:()=>{ App.ui.focusPerson = null; renderResults(); }}, [t('focusing', (personById(App.ui.focusPerson)||{}).name||''), el('span', {class:'x', html:ICON.x})]) : null,
    Seg(views, App.ui.view, v=>{ App.ui.view = v; localStorage.setItem('alkhitta.view', v); PlanView.swap = true; renderResults(); })
  ]);
  card.appendChild(head);
  const body = el('div', {class:(PlanView.animate || PlanView.swap) ? 'view-enter' : ''});
  if(!plan.visits.length) body.appendChild(el('div', {class:'empty'}, t('emptyPlan')));
  else if(App.ui.view==='calendar') body.appendChild(viewCalendar(plan, A));
  else if(App.ui.view==='matrix') body.appendChild(viewMatrix(plan, A));
  else if(App.ui.view==='summary') body.appendChild(viewSummary(plan, A));
  else body.appendChild(viewList(plan, A));
  card.appendChild(body);
  root.appendChild(card);
  root.appendChild(buildActionBar(plan, A));
  PlanView.animate = false; PlanView.swap = false;
}

function conflictFixLabel(c){
  const f = c && c.fix;
  if(!f) return null;
  if(f.type==='setExact') return t('fixSetExact', kindLabel(f.kind), f.to);
  if(f.type==='dayPrefer') return t('fixDayPrefer', c.args[1], c.args[0]);
  if(f.type==='goalPrefer') return t('fixGoalPrefer');
  if(f.type==='noEveryDay') return t('fixNoEveryDay');
  if(f.type==='raisePerDay') return t('fixRaisePerDay', f.to);
  return null;
}
function applyConflictFix(c){
  const f = c && c.fix, set = S();
  if(!f) return false;
  if(f.type==='setExact' && set.volume.exact && (f.kind==='basic' || f.kind==='contracted')) set.volume.exact[f.kind] = Math.max(0, f.to|0);
  else if(f.type==='dayPrefer'){
    const d = set.days[f.wd];
    if(!d || !d[f.field] || !d[f.field].lv) return false;
    d[f.field].lv = Object.assign({}, d[f.field].lv, {level:'prefer'});
  }
  else if(f.type==='goalPrefer'){
    const g = set.goals.find(x=>x.id===f.goal);
    if(!g) return false;
    g.lv = Object.assign({}, g.lv, {level:'prefer'});
  }
  else if(f.type==='raisePerDay') { set.volume.perDay = Math.max(set.volume.perDay||1, f.to|0); }
  else if(f.type==='noEveryDay') { set.volume.requireEveryEligibleDay = false; set.volume.useAllDays = 'off'; }
  else return false;
  commit('settings');
  return true;
}
function applySeatFix(f){
  const src = f.overrideId ? S().overrides.find(o=>o.id===f.overrideId) : S().goals.find(g=>g.id===f.special);
  if(!src) return false;
  const total = f.to + visitGuestsIn(src, f.pool);
  src.seats = cleanSeatMap(Object.assign({}, src.seats||{}, {[f.pool]:total}));
  commit('settings');
  return true;
}
function proofPill(plan, A){
  const info = statusPillInfo(plan, A);
  if(!info) return null;
  return el('span', {class:'tag '+info.tone, id:'gen-proof', role:'status', 'aria-live':'polite', title:t(info.hintKey)}, [el('span', {class:'txt-long'}, t(info.labelKey)), el('span', {class:'txt-short'}, t(info.shortKey))]);
}

function planStatusBanner(plan, A){
  if(plan.approved) return null;
  const hard = A.blocking;
  if(!hard) return null;
  const conflicts = plan.conflicts || [];
  let kind = 'invalid';
  if(plan.status==='infeasible' && conflicts.length) kind = 'infeasible';
  else if(plan.status==='exhausted') kind = 'exhausted';
  const title = t({infeasible:'statusInfeasible', exhausted:'statusExhausted', invalid:'statusInvalid'}[kind], hard);
  const body = el('div', {class:'stack', style:{gap:'6px', flex:'1', minWidth:'0'}}, [
    el('strong', null, title),
    el('div', {class:'hint'}, t({infeasible:'statusInfeasibleHint', exhausted:'statusExhaustedHint', invalid:'statusInvalidHint'}[kind]))
  ]);
  if(kind==='infeasible'){
    const list = el('ul', {class:'conflict-list', style:{margin:'4px 0 0', paddingInlineStart:'18px'}});
    for(const c of conflicts.slice(0, 8)){
      const label = conflictFixLabel(c);
      list.appendChild(el('li', null, [t.apply(null, [c.key].concat(c.args || [])), label ? el('button', {type:'button', class:'btn sm outline conflict-fix', style:{marginInlineStart:'8px'}, onclick:()=>{ if(applyConflictFix(c)){ const b = document.querySelector('.gen-btn'); if(b) runGenerate(b); } }}, label) : null]));
    }
    if(conflicts.length>8) list.appendChild(el('li', null, t('moreN', conflicts.length-8)));
    body.appendChild(list);
  }
  const act = el('button', {type:'button', class:'btn sm', onclick:()=>{ App.ui.view = 'summary'; renderResults(); }}, t('vSummaryView'));
  return el('div', {class:'banner '+(kind==='infeasible' ? 'danger' : 'warn'), role:'status'}, [el('span', {html:ICON.alert, style:{display:'flex'}}), body, act]);
}
function exportPlanFile(kind, mode){
  if(!App.plan) return false;
  mode = mode || App.ui.exportMode || 'full';
  const base = (App.ui.lang==='ar' ? '\u0627\u0644\u062e\u0637\u0629-' : 'plan-')+App.plan.cycle;
  if(kind==='xlsx'){
    const rows = exportPlanRows(App.plan, mode);
    downloadBlob(buildXlsx([{name:App.ui.lang==='ar' ? '\u0627\u0644\u062e\u0637\u0629' : 'Plan', rows, widths:rows[0].map((_, i)=>i===5 ? 40 : 18)}, exportMatrixSheet(App.plan)]), base+'.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  } else {
    downloadBlob(new TextEncoder().encode(toCSV(exportPlanRows(App.plan, mode))), base+'.csv', 'text/csv;charset=utf-8');
  }
  return true;
}

function showApprovalBlockers(blockers){
  const lines = [];
  for(const b of blockers){
    if(b.key==='stale') lines.push(t('staleMsg'));
    else if(b.key==='invalid') for(const v of b.violations.slice(0, 4)) lines.push(violationText(v));
  }
  const inv = blockers.find(b=>b.key==='invalid');
  if(inv && inv.n>4) lines.push(t('moreN', inv.n-4));
  confirmDialog(t('approveBlockedTitle'), lines.join(' · '), {label:t('vSummaryView'), onConfirm:()=>{ App.ui.view = 'summary'; renderResults(); }});
}
function issueVisitIds(A){ const s = new Set(); for(const d of A.diags) if(d.visit && d.sev!=='info') s.add(d.visit); return s; }
function personPill(id, extra){
  const p = personById(id);
  const cls = 'person p'+personPoolIdx(id)+(p && p.gender==='f' ? ' g-f' : '')+(App.ui.focusPerson===id ? ' hl' : '');
  const toggle = e=>{ e.stopPropagation(); e.preventDefault(); App.ui.focusPerson = App.ui.focusPerson===id ? null : id; renderResults(); };
  return el('span', {class:cls, role:'button', tabindex:'0', title:p?poolName(poolById(p.pool)):'', onclick:toggle, onkeydown:e=>{ if(e.key==='Enter'||e.key===' ') toggle(e); }}, p ? p.name : '?');
}
function teamPills(v){
  const out = [];
  for(const pl of S().pools){ for(const id of (v.team[pl.id]||[])) out.push(personPill(id)); }
  for(const gid of (v.guests||[])){ const g = guestById(gid); if(g) out.push(el('span', {class:'person guest', title:t('guestMark')}, g.name+' '+t('guestMark'))); }
  const open = sum(Object.values(v.open||{}));
  if(open) out.push(el('span', {class:'person open'}, t('openSeat')+(open>1?' ×'+open:'')));
  return out;
}

function viewList(plan, A){
  const wrap = el('div', {class:'list-wrap'+(PlanView.animate?' anim':'')});
  wrap.appendChild(el('div', {class:'list-head'}, [el('span', null, t('colDate')), el('span', null, t('colFacility')), el('span', null, t('colCategory')), el('span', {style:{textAlign:'end'}}, t('colTeam'))]));
  const issues = issueVisitIds(A);
  let month = null;
  const byDate = groupBy(plan.visits, v=>v.date);
  const dates = [...byDate.keys()].sort();
  for(const d of dates){
    const o = ordOf(d), ym = ymdOf(o);
    const mk = ym.y+'-'+ym.m;
    if(mk!==month){ month = mk; wrap.appendChild(el('h3', {class:'month-h'}, monthName(ym.m)+' '+ym.y)); }
    const block = el('div', {class:'day-block'});
    block.appendChild(el('div', {class:'day-label'}, [el('span', {class:'d'}, String(ym.d)), el('span', {class:'w'}, wdName(wdOf(o)))]));
    const col = el('div', {class:'day-visits'});
    for(const v of byDate.get(d)){
      const f = facilityById(v.facilityId) || {name:'—', category:''};
      const km = facilityKm(f), band = distBand(km);
      const dim = App.ui.focusPerson && !visitTeamIds(v).includes(App.ui.focusPerson);
      col.appendChild(el('button', {type:'button', class:'visit '+v.kind+(issues.has(v.id)?' has-issue':'')+(dim?' dim':''), 'data-v':v.id, onclick:()=>openVisit(v.id)}, [
        el('span', {class:'fac'}, [el('b', null, [v.fixed ? el('span', {class:'fx-flag', html:ICON.flag, title:t('fixedTag')}) : null, f.name]), el('span', null, [km!=null ? el('span', {class:'num'}, km+' '+t('km')) : null, f.pinned ? el('span', {html:ICON.pin}) : null, v.fixed ? el('span', null, '· '+t('fixedTag')) : null, v.special ? el('span', {style:{color:'var(--ok)'}}, '· '+t('specialTag')) : null, visitOrigin(v)==='goal' ? el('span', null, '· '+t('originGoal')) : null, visitOrigin(v)==='filler' ? el('span', null, '· '+t('originFiller')) : null, v.moved ? el('span', null, '· '+t('moved')) : null, v.late ? el('span', {style:{color:'var(--warn)'}}, '· '+t('lateTag')) : null])]),
        el('span', {class:'cat tag '+v.kind}, f.category || kindLabel(v.kind)),
        el('span', {class:'team'}, teamPills(v))
      ]));
    }
    block.appendChild(col);
    wrap.appendChild(block);
  }
  return wrap;
}

function viewCalendar(plan, A){
  const wrap = el('div', {class:'cal'});
  const start = ordOf(plan.start), end = ordOf(plan.end);
  const months = [];
  { let {y,m} = ymdOf(start); const e = ymdOf(end); while(y<e.y || (y===e.y && m<=e.m)){ months.push({y,m}); m++; if(m>11){ m=0; y++; } } }
  if(App.ui.calMonth==null || App.ui.calMonth>=months.length) App.ui.calMonth = 0;
  const cur = months[App.ui.calMonth];
  const rtl = document.documentElement.dir==='rtl';
  wrap.appendChild(el('div', {class:'cal-nav'}, [
    el('button', {type:'button', class:'icon-btn', 'aria-label':'prev', disabled:App.ui.calMonth===0, html:rtl?ICON.right:ICON.left, onclick:()=>{ App.ui.calMonth--; renderResults(); }}),
    el('h3', null, monthName(cur.m)+' '+cur.y),
    el('button', {type:'button', class:'icon-btn', 'aria-label':'next', disabled:App.ui.calMonth>=months.length-1, html:rtl?ICON.left:ICON.right, onclick:()=>{ App.ui.calMonth++; renderResults(); }}),
    el('div', {class:'spacer'}),
    el('div', {class:'legend', style:{padding:'0'}}, [el('span', null, [el('i', {style:{background:'var(--basic-soft)', borderInlineStart:'3px solid var(--basic)'}}), t('legendBasic')]), el('span', null, [el('i', {style:{background:'var(--contracted-soft)', borderInlineStart:'3px solid var(--contracted)'}}), t('legendContracted')])])
  ]));
  const grid = el('div', {class:'cal-grid'});
  const order = [6,0,1,2,3,4,5];
  for(const d of order) grid.appendChild(el('div', {class:'cal-wd'}, wdName(d,'short')));
  const first = monthStartOrd(cur.y, cur.m);
  const lead = (wdOf(first)-6+7)%7;
  const dim = daysInMonth(cur.y, cur.m);
  const total = Math.ceil((lead+dim)/7)*7;
  const byDate = groupBy(plan.visits, v=>v.date);
  const planDays = new Set(plan.days);
  const issues = issueVisitIds(A);
  const tOrd = todayOrd();
  const editable = !plan.approved;
  for(let i=0;i<total;i++){
    const o = first - lead + i;
    const iso = isoOf(o);
    const inMonth = i>=lead && i<lead+dim;
    const inPlan = planDays.has(iso);
    const cell = el('div', {class:'cal-cell'+(!inMonth?' out':'')+(inMonth && !inPlan ? ' off':'')+(o===tOrd?' today':'')});
    cell.appendChild(el('span', {class:'cal-d'}, String(ymdOf(o).d)));
    for(const v of (byDate.get(iso)||[])){
      const f = facilityById(v.facilityId) || {name:'—'};
      const dimmed = App.ui.focusPerson && !visitTeamIds(v).includes(App.ui.focusPerson);
      const ev = el('button', {type:'button', class:'cal-ev '+v.kind+(issues.has(v.id)?' has-issue':'')+(dimmed?' dim':'')+(v.fixed?' fixed':''), draggable: editable && !v.fixed ? 'true' : null, title:f.name, onclick:()=>openVisit(v.id)}, [
        el('b', null, [v.fixed ? el('span', {class:'fx-flag', html:ICON.flag}) : null, f.name]), el('span', null, visitTeamIds(v).map(id=>(personById(id)||{}).name).concat(visitGuestLabels(v)).join('، '))
      ]);
      if(editable && !v.fixed) ev.addEventListener('dragstart', e=>{ e.dataTransfer.setData('text/plain', v.id); e.dataTransfer.effectAllowed = 'move'; });
      cell.appendChild(ev);
    }
    if(inMonth && editable) cell.appendChild(el('button', {type:'button', class:'cal-add', title:t('fixedAddOn', fmtDate(iso,'wdm')), 'aria-label':t('fixedAddOn', fmtDate(iso,'wdm')), html:ICON.plus, onclick:()=>addOverride({date:iso})}));
    if(inPlan && editable){
      cell.addEventListener('dragover', e=>{ e.preventDefault(); cell.classList.add('drop'); });
      cell.addEventListener('dragleave', ()=>cell.classList.remove('drop'));
      cell.addEventListener('drop', e=>{ e.preventDefault(); cell.classList.remove('drop'); const id = e.dataTransfer.getData('text/plain'); moveVisit(id, iso); });
    }
    grid.appendChild(cell);
  }
  wrap.appendChild(grid);
  return wrap;
}

function viewMatrix(plan, A){
  const wrap = el('div');
  const mode = App.ui.matrixMode || 'people';
  wrap.appendChild(el('div', {class:'row', style:{padding:'10px 16px 0'}}, [
    Seg([{value:'people', label:t('tabTeam')},{value:'facilities', label:t('tabFacilities')}], mode, v=>{ App.ui.matrixMode = v; renderResults(); }, {cls:'sm'}),
    el('div', {class:'spacer'}),
    el('div', {class:'legend', style:{padding:'0'}}, [
      el('span', null, [el('i', {style:{background:'var(--basic-soft)'}}), t('legendBasic')]),
      el('span', null, [el('i', {style:{background:'var(--contracted-soft)'}}), t('legendContracted')]),
      mode==='people' ? el('span', null, [el('i', {style:{background:'repeating-linear-gradient(135deg, transparent, transparent 3px, var(--line-2) 3px, var(--line-2) 4px)', border:'1px solid var(--line)'}}), t('legendOff')]) : null
    ])
  ]));
  const scroller = el('div', {class:'matrix-wrap', style:{marginTop:'10px'}});
  const tbl = el('table', {class:'matrix'});
  const days = plan.days;
  const thead = el('thead');
  const hr = el('tr', null, [el('th', {class:'name'}, mode==='people' ? t('pName') : t('colFacility'))]);
  let prevWk = null;
  const wkStart = days.map(d=>{ const k = weekKey(ordOf(d)); const s = k!==prevWk; prevWk = k; return s; });
  days.forEach((d,i)=>{ const o = ordOf(d); hr.appendChild(el('th', {class:wkStart[i]&&i?'wk-start':null}, [el('span', {class:'d'}, String(ymdOf(o).d)), el('span', {class:'w'}, wdName(wdOf(o),'min'))])); });
  hr.appendChild(el('th', {class:'tot'}, 'Σ'));
  thead.appendChild(hr); tbl.appendChild(thead);
  const tb = el('tbody');
  const byDate = groupBy(plan.visits, v=>v.date);
  const letter = k=>App.ui.lang==='ar' ? (k==='basic'?'أ':'م') : (k==='basic'?'B':'C');
  if(mode==='people'){
    for(const {pool, members} of poolsLive()){
      tb.appendChild(el('tr', {class:'pool-row'}, [el('th', {colspan:String(days.length+2)}, poolName(pool))]));
      for(const p of members){
        const tr = el('tr');
        tr.appendChild(el('td', {class:'name'}, el('span', {class:'row', style:{gap:'6px'}}, [el('span', {class:'dot', style:{background: p.gender==='f' ? 'var(--contracted)' : 'var(--basic)'}}), p.name])));
        let tot = 0;
        days.forEach((d,i)=>{
          const vs = (byDate.get(d)||[]).filter(v=>visitTeamIds(v).includes(p.id));
          const td = el('td', {class:wkStart[i]&&i?'wk-start':null});
          if(vs.length){
            tot += vs.length;
            const v = vs[0], f = facilityById(v.facilityId);
            td.appendChild(el('div', {class:'mx '+v.kind+(vs.length>1?' many':'')+(App.ui.focusPerson===p.id?' hl':''), 'data-n':vs.length>1?String(vs.length):null, title:fmtDate(d,'wdm')+' · '+(f?f.name:''), onclick:()=>openVisit(v.id)}, letter(v.kind)));
          } else if(!personAvailable(p, ordOf(d))) td.appendChild(el('div', {class:'mx off', title:t('legendOff')}));
          else td.appendChild(el('div', {class:'mx'}));
          tr.appendChild(td);
        });
        tr.appendChild(el('td', {class:'tot'}, String(tot)));
        tb.appendChild(tr);
      }
    }
  } else {
    const facIds = [...new Set(plan.visits.map(v=>v.facilityId))];
    facIds.sort((a,b)=>{ const fa = plan.visits.find(v=>v.facilityId===a), fb = plan.visits.find(v=>v.facilityId===b); return fa.date<fb.date?-1:1; });
    for(const fid of facIds){
      const f = facilityById(fid) || {name:'—'};
      const tr = el('tr', {class:'fac-row'});
      tr.appendChild(el('td', {class:'name', title:f.name}, f.name.length>22 ? f.name.slice(0,22)+'…' : f.name));
      let tot = 0;
      days.forEach((d,i)=>{
        const vs = (byDate.get(d)||[]).filter(v=>v.facilityId===fid);
        const td = el('td', {class:wkStart[i]&&i?'wk-start':null});
        if(vs.length){ tot += vs.length; td.appendChild(el('div', {class:'mx '+vs[0].kind, title:visitTeamIds(vs[0]).map(id=>(personById(id)||{}).name).concat(visitGuestLabels(vs[0])).join('، '), onclick:()=>openVisit(vs[0].id)}, String(visitTeamIds(vs[0]).length))); }
        else td.appendChild(el('div', {class:'mx'}));
        tr.appendChild(td);
      });
      tr.appendChild(el('td', {class:'tot'}, String(tot)));
      tb.appendChild(tr);
    }
  }
  const fr = el('tr', null, [el('td', {class:'name muted'}, t('matrixTotal'))]);
  days.forEach((d,i)=>fr.appendChild(el('td', {class:(wkStart[i]&&i?'wk-start ':'')+'num muted', style:{fontSize:'11px', padding:'6px 0'}}, String((byDate.get(d)||[]).length || ''))));
  fr.appendChild(el('td', {class:'tot'}, String(plan.visits.length)));
  tb.appendChild(fr);
  tbl.appendChild(tb);
  scroller.appendChild(tbl);
  wrap.appendChild(scroller);
  return wrap;
}

function requestedVolume(plan){
  if(plan.stale) return plan.requested!=null ? plan.requested : plan.visits.length;
  const pv = volumePreview();
  return pv.invalid ? (plan.requested!=null ? plan.requested : plan.visits.length) : (pv.basic||0)+(pv.contracted||0);
}
function quantitiesBlock(plan, A){
  const bad = new Set();
  for(const v of A.violations) if(v.cls==='hard') for(const id of v.visits) bad.add(id);
  let staffed = 0;
  for(const v of plan.visits){
    const f = facilityById(v.facilityId); if(!f) continue;
    const full = S().pools.every(pl=>(v.team[pl.id]||[]).length>=visitSeatNeed(v, pl, f));
    if(full && !bad.has(v.id)) staffed++;
  }
  const rows = [
    ['qRequested', requestedVolume(plan)],
    ['qScheduled', plan.visits.length],
    ['qStaffedValid', staffed],
    ['qCarried', (plan.carryover||[]).length],
    ['qEligibleDays', A.days ? A.days.eligible : 0],
    ['qCoveredDays', A.days ? A.days.covered : 0]
  ];
  if(A.days && A.days.required) rows.push(['qUncoveredDays', A.days.uncovered.length]);
  const box = el('div');
  box.appendChild(el('div', {class:'section-title'}, t('qTitle')));
  box.appendChild(el('div', {class:'qty-grid'}, rows.map(r=>el('div', {class:'qty'}, [el('span', {class:'l'}, t(r[0])), el('b', {class:'num'}, String(r[1]))]))));
  return box;
}
function loadTargetLabel(p, exp){
  const q = p.quota || {};
  if(q.min!=null && q.min===q.max) return t('qRequiredN', q.min);
  if(q.min!=null || q.max!=null) return t('qRequiredRange', q.min!=null ? q.min : 0, q.max!=null ? q.max : '∞');
  return t('qShareN', exp.toFixed(1));
}
function viewSummary(plan, A){
  const wrap = el('div', {class:'stack', style:{padding:'16px', gap:'18px'}});
  const visitDays = new Set(plan.visits.map(v=>v.date)).size;
  const totalKm = Math.round(sum(Object.values(A.km)));
  const okChecks = A.checks.filter(c=>c.ok).length;
  wrap.appendChild(el('div', {class:'kpis'}, [
    el('div', {class:'kpi'}, [el('div', {class:'n num'}, String(plan.visits.length)), el('div', {class:'l'}, t('kpiVisits')), el('div', {class:'split'}, [el('span', {class:'row', style:{gap:'5px'}}, [el('span', {class:'dot basic'}), String(A.kinds.basic||0)]), el('span', {class:'row', style:{gap:'5px'}}, [el('span', {class:'dot contracted'}), String(A.kinds.contracted||0)])])]),
    el('div', {class:'kpi'}, [el('div', {class:'n num ltr'}, visitDays+' / '+plan.days.length), el('div', {class:'l'}, t('kpiDays'))]),
    el('div', {class:'kpi'}, [el('div', {class:'n num'}, totalKm.toLocaleString('en')), el('div', {class:'l'}, t('kpiKm'))]),
    el('div', {class:'kpi'}, [el('div', {class:'n num ltr'}, okChecks+' / '+A.checks.length), el('div', {class:'l'}, t('checksTitle'))])
  ]));
  if(plan.gen && plan.gen.search && plan.gen.search.truncated) {
    const sc = plan.gen.search.score;
    const more = sc && sc.hard>0 && !plan.stale && !plan.approved;
    wrap.appendChild(el('div', {class:'banner info', id:'gen-truncated', role:'status'}, [el('span', {html:ICON.info, style:{display:'flex'}}), t('genTruncated'),
      more ? el('button', {type:'button', class:'btn sm', id:'gen-keep', onclick:()=>doGenerate(document.getElementById('generate-btn'), {continueFrom:App.plan})}, t('genKeep')) : null]));
  }
  wrap.appendChild(quantitiesBlock(plan, A));
  const grid = el('div', {class:'grid-2', style:{alignItems:'start'}});
  const loadBox = el('div');
  loadBox.appendChild(el('div', {class:'section-title'}, t('loadTitle')));
  const maxLoad = Math.max(1, ...Object.values(A.loads).map(l=>l.total), ...Object.values(A.expected));
  for(const {pool, members} of poolsLive()){
    loadBox.appendChild(el('div', {class:'muted', style:{fontSize:'12px', margin:'10px 6px 4px'}}, poolName(pool)));
    const bars = el('div', {class:'bars'});
    for(const p of members){
      const L = A.loads[p.id] || {total:0, basic:0, contracted:0};
      const exp = A.expected[p.id]||0;
      bars.appendChild(el('div', {class:'bar-row', onclick:()=>{ App.ui.focusPerson = p.id; App.ui.view = 'list'; renderResults(); }}, [
        el('span', {class:'nm'}, p.name),
        el('span', {class:'bar'}, [el('i', {class:'b', style:{width:(L.basic/maxLoad*100)+'%'}}), el('i', {class:'c', style:{width:(L.contracted/maxLoad*100)+'%'}}), el('span', {class:'exp', style:{insetInlineStart:(exp/maxLoad*100)+'%'}})]),
        el('span', {class:'v', title:loadTargetLabel(p, exp)}, [el('b', null, String(L.total)), ' · '+loadTargetLabel(p, exp)])
      ]));
    }
    loadBox.appendChild(bars);
  }
  grid.appendChild(loadBox);
  const right = el('div', {class:'stack', style:{gap:'18px'}});
  const gpb = goalsProgressBlock(plan);
  if(gpb) right.appendChild(gpb);
  const checks = el('div');
  checks.appendChild(el('div', {class:'section-title'}, t('checksTitle')));
  for(const c of A.checks){
    checks.appendChild(el('div', {class:'check '+(c.ok ? 'ok' : (c.soft ? 'soft' : 'bad'))}, [el('span', {html:c.ok?ICON.ok:ICON.alert, style:{display:'flex'}}), t(c.key), c.ok ? null : el('span', {class:'n'}, String(c.n))]));
  }
  right.appendChild(checks);
  if(A.seatLines && A.seatLines.length){
    const seats = el('div', {id:'seat-lines'});
    seats.appendChild(el('div', {class:'section-title'}, t('seatsTitle')+' · '+A.seatLines.length));
    for(const ln of A.seatLines.slice(0, 12)){
      seats.appendChild(el('div', {class:'check '+(ln.proven ? 'bad' : 'soft')}, [el('span', {html:ICON.alert, style:{display:'flex'}}), el('span', {class:'check-main'}, t.apply(null, [ln.key].concat(ln.args))),
        ln.fix ? el('button', {type:'button', class:'btn sm', onclick:()=>{ if(applySeatFix(ln.fix)) renderTab(); }}, t('fixSeatDown', ln.fix.to)) : null]));
    }
    right.appendChild(seats);
  }
  right.appendChild(ruleContribBlock(plan));
  right.appendChild(modelCard(plan));
  if(A.diags.length){
    const notes = el('div');
    notes.appendChild(el('div', {class:'section-title'}, t('notesTitle')+' · '+A.diags.length));
    for(const d of A.diags.slice(0, 60)){
      notes.appendChild(el('button', {type:'button', class:'note', onclick:d.visit ? ()=>openVisit(d.visit) : null}, [el('span', {class:'dot '+(d.sev==='error'?'danger':(d.sev==='warn'?'warn':'info'))}), el('span', null, t.apply(null, [d.key].concat(d.args||[])))]));
    }
    right.appendChild(notes);
  }
  if(plan.carryover && plan.carryover.length){
    const co = el('div');
    co.appendChild(el('div', {class:'section-title'}, t('carryTitle')));
    co.appendChild(el('div', {class:'chips'}, plan.carryover.map(id=>facilityById(id)).filter(Boolean).map(f=>el('span', {class:'chip'}, [el('span', {class:'dot '+facilityKind(f)}), f.name]))));
    right.appendChild(co);
  }
  grid.appendChild(right);
  wrap.appendChild(grid);
  return wrap;
}

function buildActionBar(plan, A){
  const bar = el('div', {class:'actionbar', id:'plan-actionbar'});
  const n = plan.visits.length;
  let dot, txt;
  if(plan.approved){ dot = 'ok'; txt = t('statusApproved', n); }
  else if(A.blocking){ dot = 'danger'; txt = t('statusBlocked', n, A.blocking); }
  else if(A.softFails){ dot = 'warn'; txt = t('statusIssues', n, A.softFails); }
  else { dot = 'ok'; txt = t('statusReady', n); }
  const status = el('button', {type:'button', class:'status', title:t('vSummaryView'), onclick:()=>{ App.ui.view = 'summary'; renderResults(); }}, [el('span', {class:'dot '+dot}), el('span', null, txt)]);
  const exportBtn = el('button', {type:'button', class:'btn outline', onclick:e=>openExport(e.currentTarget)}, [el('span', {html:ICON.download, style:{display:'flex'}}), el('span', {class:'txt-long'}, t('exportBtn'))]);
  const hs = historyState();
  const undoBtn = el('button', {type:'button', class:'btn ghost', id:'undo-btn', 'aria-label':t('undo'), title:t('undo')+' (Ctrl+Z)', disabled:!hs.undo, onclick:()=>stepHistory(-1), html:ICON.undo});
  const redoBtn = el('button', {type:'button', class:'btn ghost', id:'redo-btn', 'aria-label':t('redo'), title:t('redo')+' (Ctrl+Shift+Z)', disabled:!hs.redo, onclick:()=>stepHistory(1), html:ICON.redo});
  const printBtn = el('button', {type:'button', class:'btn ghost', 'aria-label':t('print'), title:t('print'), onclick:doPrint, html:ICON.printer});
  let main;
  if(plan.approved) main = el('button', {type:'button', class:'btn ghost', onclick:()=>{ unapprovePlan(); }}, t('unapprove'));
  else main = el('button', {type:'button', class:'btn primary', disabled: !n, onclick:()=>{ const r = approvePlan(); if(r.ok) toast(t('approved')); else showApprovalBlockers(r.blockers); }}, [el('span', {html:ICON.check, style:{display:'flex'}}), t('approve')]);
  bar.appendChild(el('div', {class:'actionbar-inner'}, [status, proofPill(plan, A), el('span', {style:{width:'10px'}}), plan.approved ? null : undoBtn, plan.approved ? null : redoBtn, printBtn, exportBtn, main]));
  return bar;
}

function openExport(anchor){
  let mode = App.ui.exportMode || 'full';
  popover(anchor, (close, refresh)=>[
    el('div', {class:'pop-title'}, t('expTitle')),
    el('div', {class:'field', style:{marginBottom:'12px'}}, [el('label', null, t('expMode')), Seg([{value:'full',label:t('expFull')},{value:'noTeam',label:t('expNoTeam')},{value:'noFac',label:t('expNoFac')}], mode, v=>{ mode = v; App.ui.exportMode = v; })]),
    el('div', {class:'menu'}, [
      el('button', {type:'button', class:'menu-item', onclick:()=>{ close(); const rows = exportPlanRows(App.plan, mode); downloadBlob(buildXlsx([{name:App.ui.lang==='ar'?'الخطة':'Plan', rows, widths:rows[0].map((_,i)=>i===5?40:18)}, exportMatrixSheet(App.plan)]), (App.ui.lang==='ar'?'الخطة-':'plan-')+App.plan.cycle+'.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }}, [el('span', {html:ICON.download}), t('expXlsx'), el('span', {class:'meta'}, '.xlsx')]),
      el('button', {type:'button', class:'menu-item', onclick:()=>{ close(); downloadBlob(new TextEncoder().encode(toCSV(exportPlanRows(App.plan, mode))), (App.ui.lang==='ar'?'الخطة-':'plan-')+App.plan.cycle+'.csv', 'text/csv;charset=utf-8'); }}, [el('span', {html:ICON.download}), t('expCsv'), el('span', {class:'meta'}, '.csv')]),
      el('button', {type:'button', class:'menu-item', onclick:()=>{ close(); copyText(exportPlanRows(App.plan, mode).map(r=>r.join('\t')).join('\n')); }}, [el('span', {html:ICON.copy}), t('expCopy'), el('span', {class:'meta'}, 'TSV')])
    ])
  ], {width:340});
}

function doPrint(){
  const plan = App.plan; if(!plan) return;
  const surf = document.getElementById('printSurface');
  clear(surf);
  surf.setAttribute('dir', document.documentElement.dir);
  const rows = exportPlanRows(plan, App.ui.exportMode||'full');
  surf.appendChild(el('h1', null, t('appName')+' · '+t('cycle', plan.cycle)+' · '+fmtDate(plan.start,'dm')+' – '+fmtDate(plan.end)));
  surf.appendChild(el('table', null, [el('thead', null, el('tr', null, rows[0].map(h=>el('th', null, h)))), el('tbody', null, rows.slice(1).map(r=>el('tr', null, r.map((c,i)=>el('td', null, i===4 ? fmtDate(c,'wdm') : c)))))]));
  window.print();
}

function syncFixedLocks(plan){
  for(const v of plan.visits){
    if(!v.fixed || !v.overrideId) continue;
    v.locked = visitTeamIds(v).slice();
    v.auto = false;
  }
}
function sortVisits(plan){
  plan.visits.sort((a, b)=>a.date<b.date ? -1 : (a.date>b.date ? 1 : 0));
}
const PlanHistory = {undo:[], redo:[], owner:null};
const HISTORY_LIMIT = 50;

function syncOverrides(plan){
  let synced = false;
  for(const v of plan.visits){
    if(!v.fixed || !v.overrideId) continue;
    const o = overrideById(v.overrideId); if(!o) continue;
    const ids = visitTeamIds(v);
    if(o.date!==v.date || o.facilityId!==v.facilityId || o.people.join()!==ids.join()){ o.date = v.date; o.facilityId = v.facilityId; o.people = ids; o.fill = false; synced = true; }
  }
  return synced;
}

function historyState(){
  const live = !!App.plan && !App.plan.approved && PlanHistory.owner===App.plan;
  return {undo:live ? PlanHistory.undo.length : 0, redo:live ? PlanHistory.redo.length : 0};
}

function stepHistory(dir){
  const live = !!App.plan && !App.plan.approved && PlanHistory.owner===App.plan;
  if(!live){ PlanHistory.undo = []; PlanHistory.redo = []; return false; }
  const from = dir<0 ? PlanHistory.undo : PlanHistory.redo, to = dir<0 ? PlanHistory.redo : PlanHistory.undo;
  if(!from.length) return false;
  const target = from.pop();
  to.push(App.plan);
  App.plan = target; PlanHistory.owner = target;
  if(syncOverrides(target)) save();
  savePlan();
  renderResults();
  if(sheet.current) sheet.current.render();
  toast(t(dir<0 ? 'undone' : 'redone'));
  return true;
}

document.addEventListener('keydown', e=>{
  if(!(e.ctrlKey || e.metaKey) || e.altKey || App.ui.tab!=='plan') return;
  const k = e.key.toLowerCase();
  if(k!=='z' && k!=='y') return;
  const a = document.activeElement;
  if(a && (a.tagName==='INPUT' || a.tagName==='TEXTAREA' || a.tagName==='SELECT' || a.isContentEditable)) return;
  if(document.querySelector('.dialog')) return;
  const dir = (k==='y' || e.shiftKey) ? 1 : -1;
  if(stepHistory(dir)) e.preventDefault();
});

function commitEdit(ev){
  const plan = ev.trial;
  const prev = App.plan;
  const synced = syncOverrides(plan);
  if(ev.hardAfter===0) plan.status = 'valid';
  else if(plan.status==='valid') plan.status = 'invalid';
  if(PlanHistory.owner!==prev) PlanHistory.undo = [];
  PlanHistory.undo.push(prev);
  if(PlanHistory.undo.length>HISTORY_LIMIT) PlanHistory.undo.shift();
  PlanHistory.redo = [];
  App.plan = plan; PlanHistory.owner = plan;
  if(synced) save();
  savePlan();
  renderResults();
  if(sheet.current) sheet.current.render();
}
function violationText(v){ return t.apply(null, [v.key].concat(v.args || [])); }
function mutatePlan(fn, opts){
  opts = opts || {};
  const plan = App.plan;
  if(!plan || plan.approved){ toast(t('vdLocked')); return false; }
  const ev = evaluateEdit(plan, p=>{ fn(p); syncFixedLocks(p); sortVisits(p); });
  if(ev.introduced.length && !opts.force){
    const lines = ev.introduced.slice(0, 3).map(violationText);
    if(ev.introduced.length>3) lines.push(t('moreN', ev.introduced.length-3));
    confirmDialog(t('editBreaksTitle'), lines.join(' · '), {danger:true, label:t('editApplyAnyway'), onConfirm:()=>commitEdit(ev)});
    return false;
  }
  commitEdit(ev);
  return true;
}
function visitIn(p, id){ return p.visits.find(x=>x.id===id); }
function moveVisit(id, iso){
  const v = App.plan && visitIn(App.plan, id);
  if(!v || v.date===iso) return;
  mutatePlan(p=>{ const x = visitIn(p, id); x.date = iso; x.moved = true; });
}
function openVisit(id){
  sheet({
    title:()=>{ const v = App.plan.visits.find(x=>x.id===id); const f = v && facilityById(v.facilityId); return f ? f.name : '—'; },
    sub:()=>{
      const v = App.plan.visits.find(x=>x.id===id); if(!v) return [];
      const f = facilityById(v.facilityId) || {};
      const km = facilityKm(f), band = distBand(km);
      return [el('span', null, fmtDate(v.date,'wdm')), el('span', {class:'tag '+v.kind}, kindLabel(v.kind)), f.category ? el('span', {class:'tag'}, f.category) : null, km!=null ? el('span', {class:'tag '+band}, (locationById(f.locationId)||{}).name+' · '+km+' '+t('km')) : null];
    },
    body:api=>{
      const plan = App.plan;
      const v = plan.visits.find(x=>x.id===id);
      if(!v){ api.close(); return []; }
      const f = facilityById(v.facilityId) || {name:'—', history:[]};
      const locked = plan.approved;
      const out = [];
      const why = el('section', {class:'sheet-sec'});
      why.appendChild(el('div', {class:'section-title'}, t('vdWhy')));
      const gNames = (v.why && v.why.goals || []).map(id=>{ if(id==='pinned') return t('fPinned'); if(id==='period') return t('goalCoverage'); const g = goalById(id); return g ? goalTitle(g) : null; }).filter(Boolean);
      why.appendChild(el('div', {class:'row wrap', style:{gap:'8px'}}, [
        v.fixed ? el('span', {class:'tag warn', html:ICON.flag+' '+t('fixedTag')}) : null,
        v.special ? el('span', {class:'tag ok', html:ICON.sparkle.replace(/width="18" height="18"/,'width="13" height="13"')+' '+t('specialTag')}) : null,
        ...gNames.map(n=>el('span', {class:'tag ok', html:ICON.target+' '}, n)),
        visitOrigin(v)==='filler' ? el('span', {class:'tag'}, t('originFiller')) : null,
        v.why && v.why.deadline ? el('span', {class:'tag'+(v.late?' warn':'')}, t('vdDeadline', fmtDate(v.why.deadline,'dm'))) : null,
        v.why ? el('span', {class:'tag'}, t('vdOverdue', v.why.overdue)) : null,
        v.why && v.why.rank!=null ? el('span', {class:'tag'}, t('vdRank', v.why.rank, kindLabel(v.kind))) : null,
        el('span', {class:'imp-meter', style:{'--p':(f.importance||0)+'%'}}, [t('fImportance'), el('i'), String(f.importance||0)]),
        f.pinned ? el('span', {class:'tag warn', html:ICON.pin+' '+t('fPinned')}) : null
      ]));
      out.push(why);
      const A = analyzePlan(plan);
      const vd = A.diags.filter(d=>d.visit===v.id);
      if(vd.length){
        out.push(el('section', {class:'sheet-sec'}, vd.map(d=>el('div', {class:'check '+(d.sev==='error'?'bad':'soft')}, [el('span', {html:ICON.alert, style:{display:'flex'}}), t.apply(null, [d.key].concat(d.args||[]))]))));
      }
      out.push(visitContribSection(plan, v));
      const teamSec = el('section', {class:'sheet-sec'});
      teamSec.appendChild(el('div', {class:'section-title'}, t('vdTeam')));
      if(locked) teamSec.appendChild(el('div', {class:'banner info', style:{marginBottom:'8px'}}, [el('span', {html:ICON.lock, style:{display:'flex'}}), t('vdLocked')]));
      for(const pl of S().pools){
        const seats = Math.max(visitSeatNeed(Object.assign({}, v, {auto:true}), pl, f), (v.team[pl.id]||[]).length);
        if(!seats) continue;
        teamSec.appendChild(el('div', {class:'muted', style:{fontSize:'12px', margin:'8px 0 4px'}}, poolName(pl)));
        const list = v.team[pl.id] || [];
        for(let i=0;i<seats;i++){
          const pid = list[i];
          const p = pid ? personById(pid) : null;
          const L = pid && A.loads[pid] ? A.loads[pid].total : 0;
          const btn = el('button', {type:'button', class:'btn sm outline', disabled:locked}, [el('span', {html:ICON.swap, style:{display:'flex'}}), p ? t('vdSwap') : t('vdFill')]);
          btn.addEventListener('click', ()=>{
            const cands = candidatesForSeat(plan, v, pl.id, pid);
            menu(btn, cands.map(c=>({label:c.p.name, meta:c.reason ? t({busy:'rBusy', off:'rOff', blocked:'rBlocked'}[c.reason]) : (c.warn ? '⚠ '+violationText(c.introduced[0])+' · '+t('loadN', c.load) : t('loadN', c.load)), disabled:!!c.reason, onClick:()=>mutatePlan(p=>{
              const x = visitIn(p, v.id);
              x.team[pl.id] = (x.team[pl.id] || []).slice();
              if(pid) x.team[pl.id][i] = c.p.id; else { x.team[pl.id].push(c.p.id); if(x.open && x.open[pl.id]){ x.open[pl.id]--; if(!x.open[pl.id]) delete x.open[pl.id]; } }
            })})), {search:cands.length>8, width:280});
          });
          teamSec.appendChild(el('div', {class:'row', style:{padding:'6px 0', borderBottom:'1px dashed var(--line)'}}, [
            p ? el('span', {class:'avatar'+(p.gender==='f'?' f':''), style:{width:'30px', height:'30px', fontSize:'12.5px'}}, p.name.slice(0,1)) : el('span', {class:'avatar', style:{width:'30px', height:'30px', background:'var(--danger-soft)', color:'var(--danger)'}}, '!'),
            el('div', {style:{flex:'1', minWidth:'0'}}, [el('div', {style:{fontWeight:'500'}}, p ? p.name : t('openSeat')), p ? el('div', {class:'muted', style:{fontSize:'11.5px'}}, t('loadN', L)+' · '+t('pSkill')+' '+skillOf(p, v.kind, f.category)) : null]),
            btn
          ]));
        }
      }
      out.push(teamSec);
      if(!locked){
        const act = el('section', {class:'sheet-sec'});
        const moveBtn = el('button', {type:'button', class:'btn outline'}, [el('span', {html:ICON.move, style:{display:'flex'}}), t('vdMove')]);
        moveBtn.addEventListener('click', ()=>menu(moveBtn, moveTargets(plan, v).map(x=>({label:fmtDate(x.date,'wdm'), meta:[x.count+' ×', x.conflicts?t('conflicts',x.conflicts):null, x.full?t('dayFull'):null, x.wdBad?t('wdNotAllowed'):null].filter(Boolean).join(' · '), onClick:()=>moveVisit(v.id, x.date)})), {width:300}));
        const repBtn = el('button', {type:'button', class:'btn outline'}, [el('span', {html:ICON.building, style:{display:'flex'}}), t('vdReplace')]);
        repBtn.addEventListener('click', ()=>menu(repBtn, replacementFacilities(plan, v).map(x=>({label:x.f.name, meta:x.f.category+' · '+t('vdOverdue', x.overdue), onClick:()=>mutatePlan(p=>{ const y = visitIn(p, v.id); y.facilityId = x.f.id; y.why = {overdue:x.overdue, score:Math.round(x.score), rank:'—'}; })})), {search:true, width:340}));
        const delBtn = el('button', {type:'button', class:'btn ghost', style:{color:'var(--danger)'}, onclick:()=>confirmDialog(t('vdRemove'), f.name, {danger:true, label:t('del'), onConfirm:()=>{ mutatePlan(p=>{ p.visits = p.visits.filter(x=>x.id!==v.id); }); api.close(); }})}, [el('span', {html:ICON.trash, style:{display:'flex'}}), t('vdRemove')]);
        const fixBtn = el('button', {type:'button', class:'btn outline', onclick:()=>{ fixVisitAsOverride(v); api.render(); }}, [el('span', {html:ICON.flag, style:{display:'flex'}}), v.fixed ? t('vdEditFixed') : t('vdFix')]);
        act.appendChild(el('div', {class:'row wrap'}, [fixBtn, moveBtn, repBtn, delBtn]));
        if(v.fixed) act.appendChild(el('div', {class:'hint', style:{marginTop:'8px'}}, t('vdFixedHint')));
        out.push(act);
      }
      const hist = el('section', {class:'sheet-sec'});
      hist.appendChild(el('div', {class:'section-title'}, t('vdHistory')));
      const h = (f.history||[]).slice(0,6);
      if(!h.length) hist.appendChild(el('div', {class:'muted', style:{fontSize:'13px'}}, t('vdNoHistory')));
      for(const x of h) hist.appendChild(el('div', {class:'row', style:{padding:'5px 0', fontSize:'12.5px', borderBottom:'1px dashed var(--line)'}}, [el('span', {class:'num muted', style:{minWidth:'92px'}}, x.date), el('span', null, (x.team||[]).join('، '))]));
      out.push(hist);
      return out;
    },
    foot:api=>[el('button', {type:'button', class:'btn ghost', onclick:()=>{ api.close(); openFacility(App.plan.visits.find(x=>x.id===id).facilityId); }}, t('fTitle')+' →'), el('div', {class:'spacer'}), el('button', {type:'button', class:'btn', onclick:()=>api.close()}, t('done'))]
  });
}


function contribLevelTag(x){
  return el('span', {class:'tag '+(x.level==='prefer' ? '' : 'warn')}, x.level==='prefer' ? t('lvPrefer')+' · '+x.weight : (x.level==='always' ? t('lvAlways') : t('lvMust')+' · '+x.weight));
}

function contribRows(list){
  const byRule = new Map();
  for(const x of list){
    if(x.cls==='exception') continue;
    const e = byRule.get(x.rule) || {rule:x.rule, level:x.level, weight:x.weight, units:0, score:0};
    e.units += x.units;
    e.score += x.units*x.weight;
    byRule.set(x.rule, e);
  }
  return [...byRule.values()].sort((a, b)=>b.score-a.score).map(e=>el('div', {class:'rc-line'}, [
    contribLevelTag(e),
    el('span', {class:'rc-name'}, whyRuleName(e.rule)),
    el('span', {class:'num rc-num'}, (Math.round(e.units*100)/100)+' × '+e.weight+' = '+(Math.round(e.score*100)/100))
  ]));
}

function modelCard(plan){
  const box = el('div', {class:'model-card', id:'model-card'});
  box.appendChild(el('div', {class:'section-title'}, t('modelTitle')));
  const model = buildModel(plan);
  const text = modelText(model);
  box.appendChild(el('pre', {class:'model-pre', dir:'ltr', tabindex:'0'}, text));
  const stamp = ()=>isoOf(todayOrd()).replace(/-/g, '');
  box.appendChild(el('div', {class:'row', style:{gap:'8px', flexWrap:'wrap'}}, [
    el('button', {type:'button', class:'btn sm', onclick:()=>copyText(text)}, t('modelCopy')),
    el('button', {type:'button', class:'btn sm ghost', onclick:()=>downloadBlob(new TextEncoder().encode(text), 'model-'+stamp()+'.txt', 'text/plain;charset=utf-8')}, t('modelTxt')),
    el('button', {type:'button', class:'btn sm ghost', onclick:()=>downloadBlob(new TextEncoder().encode(JSON.stringify(model, null, 2)), 'model-'+stamp()+'.json', 'application/json')}, t('modelJson'))
  ]));
  return box;
}

function ruleContribBlock(plan){
  const V = validatePlan(plan);
  const box = el('div', {class:'rc-block'});
  box.appendChild(el('div', {class:'section-title'}, t('rcTitle')));
  const rows = contribRows(V.violations);
  if(!rows.length) box.appendChild(el('div', {class:'hint'}, '—'));
  appendKids(box, rows);
  const st = makeState(clonePlan(plan));
  if(st.reward) box.appendChild(el('div', {class:'rc-line'}, [el('span', {class:'tag'}, t('lvPrefer')+' · '+lvOf('due.priority').w), el('span', {class:'rc-name'}, t('rcDue')), el('span', {class:'num rc-num'}, '−'+st.reward)]));
  const unmet = V.violations.filter(x=>(x.cls==='hard' || x.cls==='soft') && x.why);
  if(unmet.length){
    box.appendChild(el('div', {class:'section-title', style:{marginTop:'12px'}}, t('wWhyTitle')));
    for(const x of unmet.slice(0, 12)) box.appendChild(el('div', {class:'rc-why'}, [el('b', null, violationText(x)), el('span', {class:'muted'}, whyText(x.why))]));
  }
  return box;
}

function visitContribSection(plan, v){
  const sec = el('section', {class:'sheet-sec'});
  sec.appendChild(el('div', {class:'section-title'}, t('rcTitle')));
  const V = validatePlan(plan);
  const mine = V.violations.filter(x=>(x.visits || []).includes(v.id));
  const rows = contribRows(mine);
  if(!rows.length) sec.appendChild(el('div', {class:'hint'}, '—'));
  appendKids(sec, rows);
  const st = makeState(clonePlan(plan));
  const pct = st.due.get(v.facilityId) || 0;
  if(pct>0) sec.appendChild(el('div', {class:'rc-line'}, [el('span', {class:'tag'}, t('lvPrefer')+' · '+lvOf('due.priority').w), el('span', {class:'rc-name'}, t('rcDue')), el('span', {class:'num rc-num'}, '−'+(Math.round(lvOf('due.priority').w*pct*100)/100))]));
  for(const x of mine.filter(y=>(y.cls==='hard' || y.cls==='soft') && y.why)) sec.appendChild(el('div', {class:'rc-why'}, [el('b', null, violationText(x)), el('span', {class:'muted'}, whyText(x.why))]));
  return sec;
}
