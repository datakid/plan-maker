function planWindow(){
  const prev = volumePreview();
  if(prev.goal==='coverage' && !prev.reachable) return {error:'coverageUnreachable', prev};
  if(prev.invalid) return {error:'rangeInvalid', prev};
  const start = prev.start, end = prev.end;
  const days = listWorkdays(start, end);
  const work = days.filter(normalWorkday);
  return {start, end, days, work, prev};
}

function visitKindOf(f){ const k = facilityKind(f); return k==='contracted' ? 'contracted' : 'basic'; }

function fixedFromRequest(r){ return {o:r.ref, f:r.f, kind:r.kind, ord:r.window.lo, people:r.people, auto:r.auto, request:r}; }

function fixedVisitsFor(win){
  return compileRequests(win).list.filter(r=>r.source==='fixed').map(fixedFromRequest);
}

function capHit(caps, f){ return caps.find(c=>c.must && c.left<=0 && inScope(f, c.scope)); }
function capSoft(caps, f){ return caps.some(c=>!c.must && c.left<=0 && inScope(f, c.scope)); }
function capTake(caps, f){ for(const c of caps) if(inScope(f, c.scope)) c.left--; }

function selectUnits(win, fixed, demand, placed){
  const P = S().period, V = S().volume, prev = win.prev;
  placed = placed || [];
  const diags = [];
  const units = [];
  const caps = demand.caps.map(c=>Object.assign({}, c));
  const ranked = {};
  for(const k of ['basic','contracted']){
    ranked[k] = rankFacilities(schedulableFacilities().filter(f=>facilityKind(f)===k), win.start);
    ranked[k].forEach((x,i)=>{ x.rank = i+1; });
  }
  const rankOf = new Map();
  for(const k in ranked) for(const x of ranked[k]) rankOf.set(x.f.id, x);
  const picked = new Map();
  const pick = (f, slot, tier, goals)=>{
    const r = rankOf.get(f.id) || Object.assign({f, rank:'—'}, facilityScore(f, win.start));
    units.push({f, kind:visitKindOf(f), tier, deadline:slot ? slot.hardDl : null, softDl:slot ? slot.softDl : null, earliest:slot ? slot.earliest : null, strict:!!(slot && slot.strict),
      chain:!!(slot && slot.chain), first:!!(slot && slot.first), early:!!(slot && slot.early), goals:goals?[...goals]:[], overdue:r.overdue, score:r.score, rank:r.rank, copy:picked.get(f.id)||0});
    picked.set(f.id, (picked.get(f.id)||0)+1);
    capTake(caps, f);
  };
  const fixedNormal = fixed.filter(x=>normalWorkday(x.ord)).length + placed.length;
  const share = prev.total ? prev.basic/prev.total : (prev.goal==='coverage' ? 0.5 : V.share);
  const room = Math.max(0, capacityOverMax(win.work) - fixedNormal);
  let dropped = 0;
  const flat = [];
  for(const it of demand.items.values()) for(const slot of it.slots) flat.push({it, slot});
  const dl = e=>e.slot.hardDl!=null ? e.slot.hardDl : e.slot.softDl;
  const scoreOf = e=>(rankOf.get(e.it.f.id)||{score:0}).score;
  flat.sort((a,b)=>a.slot.tier-b.slot.tier || ((dl(a)==null)-(dl(b)==null)) || ((dl(a)||0)-(dl(b)||0)) || scoreOf(b)-scoreOf(a));
  const volCap = V.mode==='exact' || V.mode==='fill' ? Math.max(0, (prev.total||0) - fixedNormal) : Infinity;
  for(const e of flat){
    if(units.length>=room){ dropped++; continue; }
    if(e.slot.tier>=1 && units.length>=volCap) continue;
    if(capHit(caps, e.it.f)){ if(e.slot.tier===0) diags.push({sev:'warn', key:'dCapBlocked', args:[e.it.f.name]}); continue; }
    pick(e.it.f, e.slot, e.slot.tier, e.slot.goals);
  }
  if(dropped) diags.push({sev:'warn', key:'dGoalOverCap', args:[dropped, room]});
  if(P.goal!=='coverage' && V.fill!=='goals'){
    const fixedOfKind = k=>fixed.filter(x=>x.kind===k && normalWorkday(x.ord)).length + placed.filter(s=>s.kind===k).length;
    const selOfKind = k=>units.filter(u=>u.kind===k).length;
    const preferred = demand.preferred;
    const blocked = new Set();
    for(const g of S().goals){
      if(!g.on || g.type!=='cover' || !goalMust(g)) continue;
      const rep = demand.report[g.id];
      const since = rep ? rep.since : g.since;
      for(const f of goalFacilities(g)) if(baselineVisits(f, since, win.start, null) >= Math.max(1, g.times||1)) blocked.add(f.id);
    }
    const fixedIds = new Set(demand.preCount.keys());
    const order = list=>{
      const a = list.filter(x=>preferred.has(x.f.id)), b = list.filter(x=>!preferred.has(x.f.id) && !blocked.has(x.f.id)), c = list.filter(x=>!preferred.has(x.f.id) && blocked.has(x.f.id));
      return a.concat(b, c);
    };
    const fillFrom = (list, n)=>{
      let got = 0;
      const base = order(list).filter(x=>!fixedIds.has(x.f.id));
      while(got<n){
        const cand = base.filter(x=>!picked.has(x.f.id) && !capHit(caps, x.f));
        if(!cand.length) break;
        const x = cand.find(y=>!capSoft(caps, y.f)) || cand[0];
        pick(x.f, null, preferred.has(x.f.id) ? 2 : 3, preferred.get(x.f.id));
        got++;
      }
      return got;
    };
    if(V.mode==='quota'){
      for(const cat of Object.keys(V.quotas||{})){
        const q = Math.max(0, V.quotas[cat]|0); if(!q) continue;
        const kind = categoryKind(cat);
        if(kind!=='basic' && kind!=='contracted') continue;
        const have = units.filter(u=>u.f.category===cat).length + fixed.filter(x=>x.f.category===cat).length + placed.filter(s=>s.f.category===cat).length;
        const src = ranked[kind].filter(x=>x.f.category===cat);
        const got = fillFrom(src, q-have);
        if(have+got<q) diags.push({sev:'warn', key:'dQuotaShort', args:[cat, q, have+got]});
      }
    } else if(V.mode!=='fixed'){
      const wantB = Math.max(0, prev.basic - fixedOfKind('basic') - selOfKind('basic'));
      const wantC = Math.max(0, prev.contracted - fixedOfKind('contracted') - selOfKind('contracted'));
      const free = Math.max(0, room - units.length);
      let wB = wantB, wC = wantC;
      if(wB+wC>free){ const sh = prev.total ? prev.basic/prev.total : V.share; wB = Math.min(wB, Math.round(free*sh)); wC = Math.min(wC, free-wB); wB = Math.min(wantB, free-wC); }
      const gotB = fillFrom(ranked.basic, wB), gotC = fillFrom(ranked.contracted, wC);
      if(V.mode==='exact'){
        if(gotB<wantB) diags.push({sev:'warn', key:'dShortBasic', args:[prev.basic, prev.basic-wantB+gotB]});
        if(gotC<wantC) diags.push({sev:'warn', key:'dShortContracted', args:[prev.contracted, prev.contracted-wantC+gotC]});
      }
    }
  }
  const carry = [...ranked.basic, ...ranked.contracted].filter(x=>!picked.has(x.f.id) && !demand.preCount.has(x.f.id)).sort((a,b)=>b.score-a.score).slice(0,12).map(x=>x.f.id);
  return {units, diags, carry, ranked, rankOf, picked, caps, room};
}

function lastIdxBy(days, dl){ let k = -1; for(let i=0;i<days.length;i++) if(days[i]<=dl) k = i; return k; }
function firstIdxFrom(days, lo){ for(let i=0;i<days.length;i++) if(days[i]>=lo) return i; return days.length; }

function adoptsOver(cand, cur){ return cmpScore(cand, cur)<0; }

function adaptWarmPlan(warm, draft){
  const days = new Set(draft.days);
  const facs = new Set(schedulableFacilities().map(f=>f.id));
  const people = new Set(activePeople().map(p=>p.id));
  const visits = [];
  const taken = new Set();
  for(const v of warm.visits){
    if(!days.has(v.date) || !facs.has(v.facilityId)) continue;
    const c = JSON.parse(JSON.stringify(v));
    const team = {};
    for(const pk of Object.keys(c.team || {})) team[pk] = (c.team[pk] || []).filter(id=>people.has(id));
    c.team = team;
    c.locked = c.locked ? c.locked.filter(id=>people.has(id)) : c.locked;
    visits.push(c);
  }
  if(!visits.length) return null;
  const out = Object.assign({}, draft, {visits});
  refreshOpenSeats(out);
  return out;
}

function generatePlanOnce(opts){
  opts = opts || {};
  const prog = (stage, pct)=>{ if(opts.onProgress) opts.onProgress(stage, pct); };
  prog('select', 0);
  const set = S(), V = set.volume, sp = set.spacing;
  const win = planWindow();
  if(win.error) return {error:win.error};
  const days = win.days;
  if(!days.length) return {error:'noWorkdays'};
  const N = days.length;
  const dayIdx = new Map(days.map((o,i)=>[o,i]));
  const reqSet = compileRequests(win);
  const requests = reqSet.list.filter(r=>r.source!=='fixed' || dayIdx.has(r.window.lo));
  const fixed = requests.filter(r=>r.source==='fixed').map(fixedFromRequest);
  const diags = [];
  const ctx = makeCtx(win.start);
  const load = new Array(N).fill(0);
  const avail = days.map(poolAvailOn);
  const seatUse = days.map(()=>({}));
  const weekLoad = new Map();
  const facilityDays = new Map();
  const perWeek = V.perWeek;
  const dayRules = planDayRules();
  const hardRules = dayRules.filter(r=>r.hard), softRules = dayRules.filter(r=>!r.hard);
  const occ = {has:o=>{ const i = dayIdx.get(o); return i!==undefined && load[i]>0; }};
  const occupy = (d, f, kind, seatsByPool)=>{
    load[d]++;
    for(const pl of set.pools) seatUse[d][pl.id] = (seatUse[d][pl.id]||0) + (seatsByPool ? (seatsByPool[pl.id]||0) : seatsForF(pl, kind, f));
    const wk = weekKey(days[d]); weekLoad.set(wk, (weekLoad.get(wk)||0)+1);
    if(!facilityDays.has(f.id)) facilityDays.set(f.id, []);
    facilityDays.get(f.id).push(d);
  };
  const unoccupy = (d, f, kind, seatsByPool)=>{
    load[d]--;
    for(const pl of set.pools) seatUse[d][pl.id] -= (seatsByPool ? (seatsByPool[pl.id]||0) : seatsForF(pl, kind, f));
    const wk = weekKey(days[d]); weekLoad.set(wk, (weekLoad.get(wk)||1)-1);
    const list = facilityDays.get(f.id); const i = list.indexOf(d); if(i>=0) list.splice(i, 1);
  };
  const visits = [];

  const dayRulesOk = (d)=>{
    for(const r of hardRules) if(ruleBreaksOn({minRest:r.minRest, maxRun:r.maxRun, from:null, to:null}, occ, days[d])) return false;
    return true;
  };
  const dayRulesPenalty = (d)=>{
    let m = 1;
    for(const r of softRules) if(ruleBreaksOn({minRest:r.minRest, maxRun:r.maxRun, from:null, to:null}, occ, days[d])) m *= 0.25;
    return m*activitySoftDayPenalty(days[d]);
  };

  const sen = set.seniority;
  const seniorDays = new Map();
  const seniorNeeded = f=>sen.on && seniorRequired() && (f.importance||0) >= sen.threshold;
  const seniorOkOn = (f, kind, d)=>{
    if(!seniorNeeded(f)) return true;
    let key = f.id+'|'+kind;
    if(!seniorDays.has(key)){
      const q = activePeople().filter(p=>skillOf(p, kind, f.category) >= (f.importance||0) && !(p.blocked||[]).includes(f.id));
      const ds = new Set();
      for(let i=0;i<N;i++) if(q.some(p=>personAvailable(p, days[i]))) ds.add(i);
      seniorDays.set(key, ds);
    }
    const ds = seniorDays.get(key);
    return ds.size===0 || ds.has(d);
  };

  const askedOver = V.requestsExceedCap!==false;
  function blocker(u, d, ignoreDeadline){
    const ord = days[d], c = dayCfg(ord);
    if(!normalWorkday(ord)) return 'workday';
    if(u.ordLo!=null && (ord<u.ordLo || ord>u.ordHi)) return 'window';
    if(!ignoreDeadline && u.limit!=null && d>u.limit) return 'deadline';
    if(u.lo!=null && !ignoreDeadline && d<u.lo) return 'deadline';
    if(u.f.weekdays && u.f.weekdays.length && !u.f.weekdays.includes(wdOf(ord))) return 'closed';
    if(c.only && c.only.length && !c.only.includes(u.f.category)) return 'dayOnly';
    if(load[d] >= dayCap(ord) && !(u.request && askedOver)) return 'cap';
    if(perWeek && (weekLoad.get(weekKey(ord))||0) >= perWeek) return 'week';
    for(const pl of set.pools){ const need = u.seatMap ? (u.seatMap[pl.id]||0) : seatsForF(pl, u.kind, u.f); if((seatUse[d][pl.id]||0) + need > (avail[d][pl.id]||0)) return 'seats'; }
    const fd = facilityDays.get(u.f.id);
    if(fd && fd.includes(d)) return 'dup';
    if(!dayRulesOk(d)) return 'rest';
    if(u.people) for(const id of u.people){ const p = personById(id); if(p && hardOk(p, ord, u.f, ctx)) return 'people'; }
    if(!u.request && !seniorOkOn(u.f, u.kind, d)) return 'senior';
    return null;
  }
  function canPlace(u, d, ignoreDeadline){ return blocker(u, d, ignoreDeadline)===null; }
  const requestUnit = r=>({f:r.f, kind:r.kind, seatMap:r.seats, people:r.people, ordLo:r.window.lo, ordHi:r.window.hi, request:true});
  const placeRequest = (r, d, copy)=>{
    const iso = isoOf(days[d]);
    occupy(d, r.f, r.kind, r.seats);
    for(const id of r.people){
      if(r.source==='fixed' && (ctx.dayUsed.get(days[d])||new Set()).has(id)) diags.push({sev:'warn', key:'dFixedTwice', args:[(personById(id)||{}).name||'?', iso]});
      ctxTally(ctx, id, days[d], r.f, 1);
    }
    const base = {id:uid('v'), d, date:iso, facilityId:r.f.id, kind:r.kind, team:{}, open:{}, preset:r.people, auto:r.auto, seats:r.ref.seats||null, only:r.ref.only||[], never:r.ref.never||[], rules:r.ref.rules||null, guests:(r.ref.guests||[]).slice(), protect:{lo:r.window.lo, hi:r.window.hi}};
    if(r.source==='fixed') visits.push(Object.assign(base, {fixed:true, overrideId:r.ref.id, window:{from:r.ref.date, to:r.ref.date}, why:Object.assign({fixed:true}, r.mergedFrom && r.mergedFrom.length>1 ? {merged:r.mergedFrom} : {}, facilityScore(r.f, win.start))}));
    else visits.push(Object.assign(base, {special:r.ref.id, window:{from:r.ref.from||null, to:r.ref.to||null}, why:Object.assign({special:r.ref.id, tier:r.tier, goals:r.mergedFrom && r.mergedFrom.length>1 ? r.mergedFrom.slice() : [r.ref.id]}, facilityScore(r.f, win.start))}));
  };
  let fixedForced = 0;
  for(const r of requests.filter(r=>r.source==='fixed')){
    const d = dayIdx.get(r.window.lo);
    if(!canPlace(requestUnit(r), d, false)) fixedForced++;
    placeRequest(r, d, 0);
  }
  diags.push(...reqSet.diags);
  const placedSpecials = [];
  const specialItems = requestCopies(requests.filter(r=>r.source==='special')).sort((a,b)=>a.r.tier-b.r.tier || (a.r.window.hi-a.r.window.lo)-(b.r.window.hi-b.r.window.lo) || b.r.people.length-a.r.people.length);
  const spPlaced = [];
  const windowDays = r=>{ const idx = []; for(let d=0; d<N; d++) if(days[d]>=r.window.lo && days[d]<=r.window.hi) idx.push(d); return idx; };
  const dayOrderFor = item=>{
    const idx = windowDays(item.r);
    const target = idx.length ? idx[Math.min(idx.length-1, Math.floor((item.copy+0.5)*idx.length/item.r.copies))] : 0;
    return idx.map(d=>({d, sc:-Math.abs(d-target) - load[d]*0.5})).sort((x, y)=>y.sc-x.sc || x.d-y.d).map(x=>x.d);
  };
  const commitSpecial = (item, d)=>{
    placeRequest(item.r, d, item.copy);
    item.visit = visits[visits.length-1];
    item.d = d;
    spPlaced.push(item);
  };
  const uncommitSpecial = item=>{
    const i = visits.indexOf(item.visit); if(i>=0) visits.splice(i, 1);
    unoccupy(item.d, item.r.f, item.r.kind, item.r.seats);
    for(const id of item.r.people) ctxTally(ctx, id, days[item.d], item.r.f, -1);
    spPlaced.splice(spPlaced.indexOf(item), 1);
    item.visit = null;
  };
  const solveSpecial = (item, seen)=>{
    const u = requestUnit(item.r);
    const order = dayOrderFor(item);
    for(const d of order) if(canPlace(u, d, false)){ commitSpecial(item, d); return true; }
    for(const d of order){
      if(seen.has(d)) continue;
      seen.add(d);
      for(const b of spPlaced.filter(x=>x.d===d)){
        const bd = b.d;
        uncommitSpecial(b);
        if(canPlace(u, d, false)){
          commitSpecial(item, d);
          if(solveSpecial(b, seen)) return true;
          uncommitSpecial(item);
        }
        commitSpecial(b, bd);
      }
    }
    return false;
  };
  const specialCause = item=>{
    const u = requestUnit(item.r);
    const idx = windowDays(item.r);
    if(!idx.length) return {code:'window', date:null, by:null};
    const rank = ['cap', 'seats', 'people', 'week', 'rest', 'closed', 'dayOnly', 'dup', 'workday', 'deadline', 'senior', 'window'];
    let pick = null;
    for(const d of idx){
      const code = blocker(u, d, false) || 'other';
      const k = rank.indexOf(code);
      if(!pick || (k>=0 && (pick.k<0 || k<pick.k))) pick = {d, code, k};
    }
    let by = null;
    if(pick.code==='cap' || pick.code==='seats'){
      const on = visits.filter(v=>v.d===pick.d);
      const hit = on.find(v=>v.fixed) || on[0];
      if(hit) by = (facilityById(hit.facilityId)||{}).name || hit.facilityId;
    }
    return {code:pick.code, date:isoOf(days[pick.d]), by};
  };
  for(const item of specialItems){
    if(!solveSpecial(item, new Set())){
      const c = specialCause(item);
      diags.push({sev:item.r.tier===0?'warn':'info', key:'dSpecialNoDay', args:[goalTitle(item.r.ref), c.code, c.date, c.by], cause:c});
    }
  }
  for(const item of specialItems) if(item.visit) placedSpecials.push({f:item.r.f, ord:days[item.d], gid:item.r.ref.id, kind:item.r.kind});

  const demand = buildDemand(win, fixed, placedSpecials);
  const sel = selectUnits(win, fixed, demand, placedSpecials);
  prog('layout', 0.15);
  diags.unshift(...demand.diags, ...sel.diags);

  const units = sel.units.filter(u=>!u.chain);
  const chainUnits = sel.units.filter(u=>u.chain);
  const byKind = {basic:units.filter(u=>u.kind==='basic'), contracted:units.filter(u=>u.kind==='contracted')};
  const kOrder = (a,b)=>((a.deadline==null)-(b.deadline==null)) || ((a.deadline||0)-(b.deadline||0)) || a.copy-b.copy || a.tier-b.tier || b.score-a.score;
  byKind.basic.sort(kOrder); byKind.contracted.sort(kOrder);
  const pattern = interleave(byKind.basic.length, byKind.contracted.length);
  const seq = [];
  let bi = 0, ci = 0;
  for(const k of pattern) seq.push(k==='basic' ? byKind.basic[bi++] : byKind.contracted[ci++]);
  const Vn = seq.length + chainUnits.length;
  seq.forEach((u, i)=>{
    u.target = sp.mode==='pack' ? 0 : Math.floor(i*N/Math.max(1,Vn));
    if(u.deadline!=null){ const li = lastIdxBy(days, u.deadline); u.limit = li; if(li>=0) u.target = Math.min(u.target, li); }
    else if(u.softDl!=null){ const li = lastIdxBy(days, u.softDl); if(li>=0) u.target = Math.min(u.target, li); u.softLimit = li; }
  });
  const copiesOf = new Map();
  for(const u of sel.units) copiesOf.set(u.f.id, (copiesOf.get(u.f.id)||0)+1);

  function dayPref(u, d){
    const ord = days[d], c = dayCfg(ord);
    let m = 1;
    if(c.lean) m *= c.lean===u.kind ? 1.6 : 0.7;
    if(c.dist){ const b = distBand(facilityKm(u.f)); m *= b===c.dist ? 1.5 : (b==='mid' ? 1 : 0.7); }
    if(c.favor) m *= u.f.category===c.favor ? 1.4 : 1;
    if(c.min && load[d] < c.min) m *= 1.8;
    if(load[d]===0) m *= dayRulesPenalty(d);
    else if(softRules.length || activitySoftDayPenalty(ord)<1) m *= activitySoftDayPenalty(ord);
    const fd = facilityDays.get(u.f.id);
    if(fd && fd.length){
      const sep = Math.max(1, Math.floor((win.end-win.start+1)/((copiesOf.get(u.f.id)||1)+1)));
      const near = Math.min(...fd.map(e=>Math.abs(days[e]-ord)));
      if(near<sep) m *= 0.15 + 0.85*near/sep;
    }
    return m;
  }
  const requestedExtra = {n:0};
  const place = (u, d, late)=>{
    occupy(d, u.f, u.kind);
    visits.push({id:uid('v'), d, date:isoOf(days[d]), facilityId:u.f.id, kind:u.kind, team:{}, open:{}, late:!!late, limit:u.limit, softLimit:u.softLimit==null ? null : u.softLimit, lo:u.lo==null ? null : u.lo, why:{overdue:u.overdue, score:Math.round(u.score||0), rank:u.rank, tier:u.tier, goals:u.goals, deadline:u.deadline!=null ? isoOf(u.deadline) : (u.softDl!=null ? isoOf(u.softDl) : null)}});
  };
  function bestDayFor(u, target, packLast){
    let bestD = -1, bestScore = -Infinity, late = false;
    for(let pass=0; pass<3 && bestD<0; pass++){
      const lo = pass===0 ? Math.max(0, target-1) : 0;
      const hi = pass===0 ? Math.min(N-1, target+3) : N-1;
      for(let d=lo; d<=hi; d++){
        if(!canPlace(u, d, pass===2)) continue;
        let score = 1/(1+Math.abs(d-target)*(sp.mode==='pack'?1.5:0.45));
        if(sp.mode==='pack' && d<target) score *= 0.2;
        score *= dayPref(u, d);
        if(score>bestScore){ bestScore = score; bestD = d; }
      }
      if(bestD>=0 && pass===2 && u.limit!=null && bestD>u.limit) late = true;
    }
    return {d:bestD, late};
  }

  const chains = new Map();
  for(const c of demand.chains){
    const key = c.f.id+'|'+c.gid;
    chains.set(key, {key, f:c.f, kind:visitKindOf(c.f), last:c.last, days:c.days, strict:goalMust(c), gid:c.gid, stuck:new Set()});
  }
  const chainNeed = ch=>{
    const dates = (facilityDays.get(ch.f.id)||[]).map(i=>days[i]);
    let need = chainNextNeed(ch.last, dates, ch.days, win.start, win.end);
    let guard = 0;
    while(need && ch.stuck.has(need.hi+':'+need.lo) && guard++<50){
      dates.push(need.hi);
      need = chainNextNeed(ch.last, dates, ch.days, win.start, win.end);
    }
    return need;
  };
  const chainUnitFor = (ch, need)=>{
    const r = sel.rankOf.get(ch.f.id) || Object.assign({f:ch.f, rank:'—'}, facilityScore(ch.f, win.start));
    const hiIdx = lastIdxBy(days, need.hi), loIdx = Math.min(N-1, firstIdxFrom(days, need.lo));
    const u = {f:ch.f, kind:ch.kind, tier:ch.strict?0:1, deadline:ch.strict?need.hi:null, softDl:ch.strict?null:need.hi, strict:ch.strict, chain:true, first:need.first, early:need.early, goals:[ch.gid],
      overdue:r.overdue, score:r.score, rank:r.rank, copy:(facilityDays.get(ch.f.id)||[]).length};
    u.limit = ch.strict ? hiIdx : null;
    u.lo = null;
    u.target = need.early ? 0 : (need.first ? Math.min(N-1, Math.floor(N/2)) : Math.max(0, hiIdx));
    if(!need.first && !need.early && loIdx<=hiIdx) u.target = hiIdx;
    return u;
  };

  const everyDay = !!V.requireEveryEligibleDay && V.fill!=='goals';
  const eligibleIdx = days.map((o,i)=>i).filter(i=>normalWorkday(days[i]));
  const queue = seq.slice().sort((a,b)=>a.tier-b.tier || ((a.deadline==null)-(b.deadline==null)) || ((a.deadline||0)-(b.deadline||0)) || a.copy-b.copy || a.target-b.target);
  let last = 0;

  const flowInfo = {};
  prog('teams', 0.3);
  const flowStage = ()=>{
    if(!seq.length) return null;
    const freeSeq = V.mode==='quota' ? [] : seq.filter(u=>u.tier>=2 && !u.chain);
    const fixedSeq = seq.filter(u=>!freeSeq.includes(u));
    const kindQuota = {basic:freeSeq.filter(u=>u.kind==='basic').length, contracted:freeSeq.filter(u=>u.kind==='contracted').length};
    const slotTargets = {basic:freeSeq.filter(u=>u.kind==='basic').map(u=>u.target), contracted:freeSeq.filter(u=>u.kind==='contracted').map(u=>u.target)};
    const selectedFree = new Set(freeSeq.map(u=>u.f.id));
    const wDue = lvOf('due.priority').w;
    const cands = [];
    for(const k of ['basic', 'contracted']){
      if(!kindQuota[k]) continue;
      const list = sel.ranked[k];
      const n = list.length;
      for(const x of list){
        const isSel = selectedFree.has(x.f.id);
        if(!isSel){
          if(sel.picked.has(x.f.id) || demand.preCount.has(x.f.id)) continue;
          if(sel.caps.some(c=>c.left<=0 && inScope(x.f, c.scope))) continue;
        }
        const existing = isSel ? freeSeq.find(u=>u.f.id===x.f.id) : null;
        const u = existing || {f:x.f, kind:k, tier:3, deadline:null, softDl:null, strict:false, goals:[], overdue:x.overdue, score:x.score, rank:x.rank, copy:0, target:0};
        u.cand = true;
        const gl = [...(demand.preferred.get(x.f.id) || [])];
        const gw = sum(gl, gid=>{ const g = S().goals.find(q=>q.id===gid); return g ? g.lv.w : 0; });
        const intentBonus = gl.length ? wDue+1 : 0;
        u.reward = Math.round((wDue*(n>1 ? 1-(x.rank-1)/(n-1) : 1)+gw+intentBonus)*LAYOUT_UNIT);
        cands.push(u);
      }
    }
    const units = fixedSeq.concat(cands);
    const shareBasic = byKind.basic.length/Math.max(1, seq.length);
    const dayRaw = days.map(o=>dayRuleOf(o));
    const room = days.map((o, d)=>normalWorkday(o) ? Math.max(0, Math.min(dayCap(o), dayVisitCapacityMax(o)) - load[d]) : 0);
    const gapW = Math.max(1, N/Math.max(1, Vn));
    const wShape = lvOf('space.shape').w;
    const cost = (u, d)=>{
      const ord = days[d], dr = dayRaw[d];
      if(room[d]<=0) return null;
      if(u.limit!=null && d>u.limit) return null;
      if(u.lo!=null && d<u.lo) return null;
      if((facilityDays.get(u.f.id)||[]).includes(d)) return null;
      if(!seniorOkOn(u.f, u.kind, d)) return null;
      let c = 0;
      const fl = facilityLvOf(u.f).weekdays;
      if(u.f.weekdays && u.f.weekdays.length && !u.f.weekdays.includes(wdOf(ord))){ if(fl.level==='must') return null; c += fl.w*LAYOUT_UNIT; }
      if(dr.only && !dr.only.ids.includes(u.f.category)){ if(dr.only.lv.level==='must') return null; c += dr.only.lv.w*LAYOUT_UNIT; }
      const lin = (e, ok)=>{ if(!e || e.howMany==='one' || ok) return true; if(e.lv.level==='must') return false; c += e.lv.w*LAYOUT_UNIT; return true; };
      if(!lin(dr.kind, !dr.kind || u.kind===dr.kind.kind)) return null;
      if(!lin(dr.band, !dr.band || distBand(facilityKm(u.f))===dr.band.band)) return null;
      if(!lin(dr.category, !dr.category || dr.category.ids.includes(u.f.category))) return null;
      const tg = u.cand ? Math.min(...(slotTargets[u.kind].length ? slotTargets[u.kind].map(x=>Math.abs(d-x)) : [0])) : Math.abs(d-u.target);
      c += Math.round(100*wShape*tg/gapW);
      if(u.softLimit!=null && u.softLimit>=0 && d>u.softLimit) c += Math.round(5*LAYOUT_UNIT*(d-u.softLimit)/7);
      return c;
    };
    const oneFor = d=>{
      const dr = dayRaw[d];
      const cands = [];
      if(dr.kind && dr.kind.howMany==='one') cands.push({e:dr.kind, ok:x=>x.kind===dr.kind.kind});
      if(dr.band && dr.band.howMany==='one') cands.push({e:dr.band, ok:x=>distBand(facilityKm(x.f))===dr.band.band});
      if(dr.category && dr.category.howMany==='one') cands.push({e:dr.category, ok:x=>dr.category.ids.includes(x.f.category)});
      if(!cands.length) return null;
      const c = cands[0];
      const have = visits.some(v=>v.d===d && c.ok({kind:v.kind, f:facilityById(v.facilityId)}));
      if(have) return null;
      return {match:c.ok, must:c.e.lv.level==='must', w:c.e.lv.w};
    };
    const weekOf = days.map(o=>weekKey(o));
    const segments = d=>{
      const dr = dayRaw[d], R = room[d];
      const capCfg = dr.cap ? dr.cap.n : null;
      const capMust = dr.cap && dr.cap.lv.level==='must';
      const limit = capMust ? Math.max(0, Math.min(R, capCfg-load[d])) : R;
      const minE = dr.min;
      let lowerCount = minE && minE.lv.level==='must' ? Math.max(0, minE.n-load[d]) : 0;
      const everyLv = lvOf('vol.everyDay');
      if(everyDay && load[d]===0 && normalWorkday(days[d]) && everyLv.level==='must') lowerCount = Math.max(lowerCount, 1);
      lowerCount = Math.min(lowerCount, limit);
      const out = [];
      for(let i=0; i<limit; i++){
        const g = load[d]+i;
        let c = 0;
        if(minE && minE.lv.level!=='must' && g<minE.n) c -= minE.lv.w*LAYOUT_UNIT;
        if(everyDay && everyLv.level!=='must' && g===0) c -= everyLv.w*LAYOUT_UNIT;
        if(capCfg!=null && !capMust && g>=capCfg) c += dr.cap.lv.w*LAYOUT_UNIT;
        const lower = i<lowerCount;
        const last = out[out.length-1];
        if(last && last.cost===c && last.lowerFlag===lower){ last.n++; if(lower) last.lower++; }
        else out.push({n:1, cost:c, lower:lower ? 1 : 0, lowerFlag:lower});
      }
      return out;
    };
    const wl = lvOf('vol.week');
    const weekSegments = w=>{
      if(!perWeek) return [{n:1e6, cost:0}];
      const left = Math.max(0, perWeek-(weekLoad.get(w)||0));
      if(wl.level==='must') return [{n:left, cost:0}];
      return [{n:left, cost:0}, {n:1e6, cost:wl.w*LAYOUT_UNIT}];
    };
    const weekRoom = new Map();
    for(const w of weekOf) weekRoom.set(w, perWeek ? Math.max(0, perWeek-(weekLoad.get(w)||0)) : 1e6);
    const res = layoutByFlow({units, kindQuota, N, room, weekOf, weekRoom, cost, one:days.map((o, d)=>oneFor(d)), segments, weekSegments});
    res.units = units;
    res.freeSeq = freeSeq;
    return res;
  };
  const flowRes = flowStage();
  flowInfo.stage = flowRes ? {assigned:flowRes.assign.size, flow:flowRes.flow, lowerMet:flowRes.lowerMet, fixedForced} : null;
  if(flowRes){
    const fu = flowRes.units;
    const order = [...flowRes.assign.entries()].sort((a, b)=>a[1]-b[1] || (fu[a[0]].tier-fu[b[0]].tier));
    const done = [];
    let rolledBackUnits = 0;
    const partial = opts.flowPartial!==false;
    const mark = visits.length;
    for(const [i, d] of order){
      const u = fu[i];
      if(!canPlace(u, d, false)){
        rolledBackUnits++;
        if(partial) continue;
        rolledBackUnits = order.length;
        for(let k=visits.length-1; k>=mark; k--){ const v = visits[k]; unoccupy(v.d, facilityById(v.facilityId), v.kind); }
        visits.length = mark;
        done.length = 0;
        break;
      }
      place(u, d, false);
      done.push(u);
    }
    for(const u of flowRes.freeSeq){ const qi = queue.indexOf(u); if(qi>=0) queue.splice(qi, 1); }
    for(const u of done){ const qi = queue.indexOf(u); if(qi>=0) queue.splice(qi, 1); if(u.cand && !sel.picked.has(u.f.id)) sel.picked.set(u.f.id, 1); }
    for(const u of flowRes.freeSeq) if(!done.includes(u)) queue.push(u);
    if(done.length) last = visits[visits.length-1].d;
    flowInfo.stage.rolledBackUnits = rolledBackUnits;
  }

  if(everyDay){
    const uncovered = eligibleIdx.filter(i=>load[i]===0);
    const pool = queue.slice();
    const matchOf = new Map(), dayOf = new Map();
    const tryAug = (di, seen)=>{
      for(const u of pool){
        if(seen.has(u) || !canPlace(u, di, false)) continue;
        seen.add(u);
        if(!dayOf.has(u) || tryAug(dayOf.get(u), seen)){ dayOf.set(u, di); matchOf.set(di, u); return true; }
      }
      return false;
    };
    const order = uncovered.slice().sort((a,b)=>{
      const ca = pool.filter(u=>canPlace(u, a, false)).length, cb = pool.filter(u=>canPlace(u, b, false)).length;
      return ca-cb || a-b;
    });
    for(const di of order) tryAug(di, new Set());
    const matched = new Set();
    const forced = [...matchOf.entries()].sort((a,b)=>a[0]-b[0]);
    for(const [di, u] of forced){
      if(!canPlace(u, di, false)) continue;
      place(u, di, false); matched.add(u);
    }
    for(let i=queue.length-1;i>=0;i--) if(matched.has(queue[i])) queue.splice(i, 1);
    const still = eligibleIdx.filter(i=>load[i]===0);
    if(still.length && V.mode!=='exact' && V.mode!=='quota' && V.mode!=='fixed'){
      const extra = [];
      for(const k of ['basic','contracted']){
        for(const x of sel.ranked[k]){
          if(extra.length>=still.length) break;
          if(sel.picked.has(x.f.id) || demand.preCount.has(x.f.id)) continue;
          const u = {f:x.f, kind:k, tier:3, deadline:null, softDl:null, strict:false, goals:[], overdue:x.overdue, score:x.score, rank:x.rank, copy:0, target:0};
          extra.push(u);
        }
      }
      extra.sort((a,b)=>b.score-a.score);
      const eq = new Set();
      for(const di of still){
        const u = extra.find(x=>!eq.has(x) && canPlace(x, di, false));
        if(u){ eq.add(u); place(u, di, false); sel.picked.set(u.f.id, 1); requestedExtra.n++; }
      }
    }
  }

  const step = ()=>{
    let bestKey = null, bestU = null, bestCh = null, bestNeed = null;
    const cmp = (a,b)=>{ for(let i=0;i<a.length;i++){ if(a[i]!==b[i]) return a[i]-b[i]; } return 0; };
    for(const u of queue){
      const key = [u.tier, u.deadline==null?1:0, u.deadline||0, u.copy, u.target];
      if(!bestKey || cmp(key, bestKey)<0){ bestKey = key; bestU = u; bestCh = null; }
    }
    for(const ch of chains.values()){
      const need = chainNeed(ch);
      if(!need) continue;
      const key = [ch.strict?0:1, 0, need.hi, 0, 0];
      if(!bestKey || cmp(key, bestKey)<0){ bestKey = key; bestU = null; bestCh = ch; bestNeed = need; }
    }
    return {bestU, bestCh, bestNeed};
  };
  let guard = 0;
  while(guard++<5000){
    const {bestU, bestCh, bestNeed} = step();
    if(!bestU && !bestCh) break;
    if(bestU){
      queue.splice(queue.indexOf(bestU), 1);
      const target = sp.mode==='pack' ? last : bestU.target;
      const r = bestDayFor(bestU, target);
      if(r.d<0){ diags.push({sev:bestU.tier===0?'warn':'info', key:bestU.tier<=1?'dGoalNoRoom':'dNoRoom', args:[bestU.f.name]}); continue; }
      place(bestU, r.d, r.late);
      last = r.d;
    } else {
      const u = chainUnitFor(bestCh, bestNeed);
      requestedExtra.n++;
      const r = bestDayFor(u, u.target);
      if(r.d<0){
        bestCh.stuck.add(bestNeed.hi+':'+bestNeed.lo);
        diags.push({sev:u.tier===0?'warn':'info', key:'dGoalNoRoom', args:[u.f.name]});
        continue;
      }
      const late = r.late || (u.limit!=null && r.d>u.limit);
      if(late) bestCh.stuck.add(bestNeed.hi+':'+bestNeed.lo);
      place(u, r.d, late);
      last = r.d;
    }
  }

  const hasPreset = v=>!!v.preset;
  visits.sort((a,b)=>a.d-b.d || (hasPreset(b) - hasPreset(a)));
  for(const v of visits){
    const ord = days[v.d];
    if(hasPreset(v)){
      const res = assignTeam(v, ord, ctx, {preset:v.preset, auto:v.auto});
      v.team = res.team; v.open = res.open;
      commitTeam(v, ord, ctx, new Set(v.preset));
      continue;
    }
    let res = assignTeam(v, ord, ctx);
    if(res.openTotal>0){
      const f = facilityById(v.facilityId);
      const order = [];
      for(let d=0; d<N; d++) if(d!==v.d && (v.limit==null || d<=v.limit) && (v.softLimit==null || v.softLimit<0 || d<=v.softLimit) && (v.lo==null || d>=v.lo)) order.push(d);
      order.sort((a,b)=>Math.abs(a-v.d)-Math.abs(b-v.d));
      const u = {f, kind:v.kind, limit:v.limit, lo:v.lo};
      for(const d of order){
        const o = days[d];
        unoccupy(v.d, f, v.kind);
        const ok = canPlace(u, d, false);
        occupy(v.d, f, v.kind);
        if(!ok) continue;
        const trial = assignTeam(v, o, ctx);
        if(trial.openTotal===0){
          unoccupy(v.d, f, v.kind);
          occupy(d, f, v.kind);
          v.d = d; v.date = isoOf(o); res = trial; v.moved = true; break;
        }
      }
    }
    v.team = res.team; v.open = res.open;
    commitTeam(v, days[v.d], ctx);
  }
  visits.sort((a,b)=>a.d-b.d || (hasPreset(b) - hasPreset(a)));
  prog('repair', 0.45);
  repairGender(visits, days, ctx);
  repairPeopleRules(visits, ctx);
  for(const f of schedulableFacilities()) if(f.pinned && !visits.some(v=>v.facilityId===f.id)) diags.push({sev:'warn', key:'dPinnedOut', args:[f.name]});

  const requested = units.length + chainUnits.length + fixed.length + placedSpecials.length + requestedExtra.n;
  let plan = {
    id: uid('plan'), cycle: (App.data.history.lastCycle||0)+1, createdAt: Date.now(),
    approved:false, stale:false, start:isoOf(win.start), end:isoOf(win.end), days: days.map(isoOf),
    goal:set.period.goal, requested,
    visits: visits.map(v=>({id:v.id, date:v.date, facilityId:v.facilityId, kind:v.kind, team:v.team, open:v.open, why:v.why, moved:!!v.moved, fixed:!!v.fixed, overrideId:v.overrideId||null, special:v.special||null, seats:v.seats||null, only:v.only||[], never:v.never||[], rules:v.rules||null, guests:v.guests||[], late:!!v.late,
      locked:v.preset ? v.preset.slice() : null, window:v.window||null, protect:v.protect||null, auto:v.preset ? !!v.auto : true})),
    carryover: sel.carry,
    goalReport: demand.report,
    genDiags: diags
  };
  plan.targets = {mode:set.volume.mode==='fixed' ? 'exact' : set.volume.mode, upTo:set.volume.mode==='exact' && set.volume.exactMode==='upTo', basic:win.prev.basic, contracted:win.prev.contracted, share:win.prev.total ? win.prev.basic/win.prev.total : set.volume.share, quota:set.volume.mode==='quota' ? Object.assign({}, set.volume.quotas || {}) : null, pinned:schedulableFacilities().filter(f=>f.pinned).map(f=>f.id)};
  const info = {win, fixed, placed:placedSpecials, demand, sel};
  if(opts.warmFrom && opts.warmFrom.visits){
    const wp = adaptWarmPlan(opts.warmFrom, plan);
    if(wp && cmpScore(validatePlan(wp), validatePlan(plan))<=0) plan = wp;
  }
  const draftPlan = plan;
  const pre = preflightPlan(info, plan);
  let search = null;
  let val = validatePlan(plan);
  const draftHard = val.hardScore;
  prog('search', 0.55);
  const scale = opts.budgetScale==null ? 1 : opts.budgetScale;
  if(val.hard>0 && !opts.skipSearch){
    const bud = Object.assign({}, opts.budget || {});
    const proven = pre.conflicts.length>0;
    const bScale = proven ? scale*0.2 : scale;
    const T = budgetFor(N, opts.quality, plan.visits.length, bScale);
    const r = searchPlan(plan, info, {budget:bud, seed:opts.seed, span:N, quality:opts.quality, budgetScale:bScale, prefer:opts.warmFrom ? warmPrefer(plan) : null});
    plan = r.plan; search = Object.assign({}, r.info, {stage:'search'});
    val = validatePlan(plan);
    if(val.hard>0){
      const a = lnsPlan(plan, info, {seed:opts.seed, iters:bud.iters || T.lnsIters, onProgress:p=>prog('lns', 0.6+0.2*p)});
      search = Object.assign({}, search, {iters:a.info.iters, byMove:a.info.byMove, seed:a.info.seed, truncated:!!(search.truncated || a.info.truncated)});
      if(a.improved){
        const av = validatePlan(a.plan);
        if(cmpScore(av, val)<0){ plan = a.plan; val = av; search.stage = 'lns'; }
      }
    }
    if(val.hardScore>draftHard){ plan = draftPlan; val = validatePlan(plan); }
    search.found = val.hard===0 ? search.stage : null;
  }
  if(val.hard===0 && !opts.skipSearch && !opts.skipPolish && plan.visits.length>1 && (val.softScore>0 || val.intentScore>0)){
    const T = budgetFor(N, opts.quality, plan.visits.length, scale);
    const a = lnsPlan(plan, info, Object.assign({seed:opts.seed, iters:opts.iters || T.polishIters, polish:true, onProgress:p=>prog('polish', 0.6+0.3*p)}, opts.lnsMode || {}));
    search = Object.assign({}, search || {}, {stage:(search && search.stage) || 'lns', polish:{iters:a.info.iters, accepted:a.info.accepted, byMove:a.info.byMove, truncated:!!a.info.truncated}, seed:a.info.seed, truncated:!!((search && search.truncated) || a.info.truncated)});
    if(a.improved){
      const sa = makeState(a.plan), sb = makeState(plan);
      if(adoptsOver(sa, sb)){ plan = a.plan; val = sa.eval; }
    }
  }
  for(const w of pre.warnings || []) plan.genDiags.push(w);
  let status = 'valid';
  if(val.hard>0) status = pre.conflicts.length ? 'infeasible' : (opts.skipSearch ? 'invalid' : 'exhausted');
  const ib = intentBound(win, requests);
  const iu = intentUnits(val);
  search = Object.assign({}, search || {}, {score:{hard:val.hardScore, intent:val.intentScore, soft:val.softScore}, lowerBound:{intentUnits:ib.shortfall, requested:ib.requested}, intentUnits:iu, optimalOnIntent:val.hard===0 && iu<=ib.shortfall, optimal:false, seed:opts.seed==null ? null : opts.seed, truncated:!!(search && search.truncated) || genAborted()});
  prog('explain', 0.92);
  if(!opts.skipSearch && !opts.skipExplain && plan.visits.length){
    plan.why = explainPlan(plan, {seed:opts.seed, quality:opts.quality});
  }
  prog('done', 1);
  plan.gen = genSnapshot({status, conflicts:pre.conflicts, search, layout:flowInfo.stage || null});
  plan.status = status;
  plan.conflicts = pre.conflicts;
  return {plan, status, conflicts:pre.conflicts, search};
}

function continueSearch(opts){
  const base = opts.continueFrom;
  if(!base || !base.visits) return {error:'fail'};
  const prev = (base.gen && base.gen.search) || {};
  const round = (prev.rounds || 0)+1;
  const seed = (((prev.seed!=null ? prev.seed : (opts.seed!=null ? opts.seed : 20260101))>>>0)+Math.imul(round, 0x9E3779B1))>>>0;
  const span = base.days.length;
  const T = budgetFor(span, 'continue', base.visits.length);
  const a = lnsPlan(base, null, {seed, iters:opts.iters || T.lnsIters, polish:true});
  const bv = validatePlan(base), av = validatePlan(a.plan);
  const better = cmpScore(av, bv)<0;
  const plan = better ? a.plan : clonePlan(base);
  const val = better ? av : bv;
  const conflicts = base.conflicts || [];
  const status = val.hard>0 ? (conflicts.length ? 'infeasible' : 'exhausted') : 'valid';
  const search = Object.assign({}, prev, {rounds:round, seed:a.info.seed, truncated:!!a.info.truncated || genAborted(), iters:(prev.iters||0)+a.info.iters,
    score:{hard:val.hardScore, intent:val.intentScore, soft:val.softScore}, found:val.hard===0 ? (prev.found || 'lns') : null, optimal:false, lowerBound:null});
  if(better && !opts.skipExplain && plan.visits.length) plan.why = explainPlan(plan, {seed:opts.seed});
  plan.gen = Object.assign({}, base.gen, {search, status, conflicts});
  plan.status = status;
  return {plan, status, conflicts, search};
}

function generatePlan(opts={}){
  if(!opts || !opts.portfolio || opts.continueFrom || opts.skipSearch) return solveBaseline(opts);
  const deep = opts.portfolio==='deep';
  const phases = deep ? [0,.4,.65,.84,1] : [0,.7,1];
  const progress = i=>(stage,pct)=>opts.onProgress?.(stage,phases[i]+(phases[i+1]-phases[i])*pct);
  const base = {...opts, portfolio:null,onProgress:progress(0)};
  let best = solveBaseline(base);
  if(!best.plan || best.error) return best;
  const scores = [{...best.search.score}];
  const initial = best.plan;
  let winner = 0;
  for(let i=1;i<phases.length-1;i++){
    if(opts.abort?.() || isPerfect(best.search.score)) break;
    const score = best.search.score;
    if(!deep && (!score.hard && best.search.optimalOnIntent || best.conflicts?.length || initial.visits.length>180)) break;
    const seed = ((opts.seed??20260101)+Math.imul(i,0x9e3779b1))>>>0;
    const run = {...base,seed,budgetScale:(opts.budgetScale??1)*(deep ? 0.75 : 0.4),onProgress:progress(i)};
    if(i===1 && !score.hard || i===3) run.warmFrom = clonePlan(best.plan);
    if(i===2) run.quality='thorough';
    const candidate = i===1 && score.hard ? solveBaseline({...run,alternateLayout:true}) : solveBaseline(run);
    if(!candidate.plan || candidate.error) continue;
    const check = validatePlan(candidate.plan);
    scores.push({...candidate.search.score});
    const incumbent = validatePlan(best.plan);
    if(cmpScore(check,incumbent)<0 && check.hard<=incumbent.hard){ best=candidate; winner=i; }
  }
  best.search.portfolio = {winner,scores};
  best.plan.gen.search.portfolio = best.search.portfolio;
  opts.onProgress?.('done',1);
  return best;
}

function solveBaseline(opts){
  opts = opts || {};
  const prevAbort = GenGuard.abort;
  GenGuard.abort = typeof opts.abort==='function' ? opts.abort : null;
  try{
    if(opts.continueFrom) return continueSearch(opts);
    if(opts.alternateLayout) return generatePlanOnce({...opts,flowPartial:false});
    const first = generatePlanOnce(Object.assign({}, opts, {flowPartial:true}));
    const lay = first.plan && first.plan.gen && first.plan.gen.layout;
    const a = first.search && first.search.score;
    const wrong = !!a && (a.hard>0 || (a.intent||0)>0);
    if(first.error || !lay || !lay.rolledBackUnits || !wrong) return first;
    const second = generatePlanOnce(Object.assign({}, opts, {flowPartial:false, budgetScale:(opts.budgetScale==null ? 1 : opts.budgetScale)*0.5}));
    if(second.error || !second.plan) return first;
    const better = cmpScore(second.search.score, a)<0;
    const pick = better ? second : first;
    const pl = pick.plan.gen && pick.plan.gen.layout;
    if(pl) pl.retriedAllOrNothing = better ? 'kept' : 'discarded';
    return pick;
  } finally { GenGuard.abort = prevAbort; }
}

function goalsPreview(){
  const win = planWindow();
  if(win.error) return null;
  const fixed = fixedVisitsFor(win);
  const demand = buildDemand(win, fixed, []);
  const sp = specialRequests(win);
  let must = 0, tryN = 0;
  for(const it of demand.items.values()) for(const s of it.slots){ if(s.tier===0) must++; else tryN++; }
  for(const s of sp.list){ if(s.tier===0) must++; else tryN++; }
  return {must, try:tryN, fixed:fixed.length, report:demand.report, win};
}
