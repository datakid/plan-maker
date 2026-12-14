regress('portfolio: leave, facility closures, team quotas, rest and conflicting windows',()=>{
  let gains=0, retries=0;
  for(let seed=1;seed<=12;seed++){
    const fixture=deepClone(VISITPLAN_WEEK), rng=Fx.rng(seed);
    for(const member of fixture.members) if(rng()<.5) member.off=[1+Math.floor(5*rng())];
    if(seed%3===0) fixture.locations.forEach(l=>l.closed=[2,3,4,5]);
    Fx.use(Fx.visitplanSpec(fixture));
    const opts={seed,budgetScale:.08};
    const original=generatePlan(opts);
    for(const portfolio of ['adaptive','deep']){
      const result=generatePlan({...opts,portfolio});
      if(!original.plan || !result.plan) return verdict(false,'','no plan '+seed);
      const v=validatePlan(result.plan),cmp=cmpScore(v,original.search.score);
      if(cmp>0 || v.hard>validatePlan(original.plan).hard || cmpScore(v,result.search.score)!==0) return verdict(false,'','score '+seed+' '+portfolio);
      if(cmp<0) gains++;
      if(result.search.portfolio.scores.length>1) retries++;
    }
  }
  console.info('Stress comparisons: 24, retries:',retries,'strict improvements:',gains);
  return verdict(retries>0,'checked 24 comparisons');
});
for(const preset of ['week','month']){
  regress('portfolio: '+preset+' adaptive and deep scores',()=>withFresh(()=>{
    S().period.preset=preset;
    const opts={seed:38,budgetScale:.15};
    const baseline=generatePlan(opts);
    if(!baseline.plan) return verdict(false,'','missing baseline');
    for(const portfolio of ['adaptive','deep']){
      const p={...opts,portfolio};
      const result=generatePlan(p), repeat=generatePlan(p);
      const check=validatePlan(result.plan);
      if(cmpScore(check,baseline.search.score)>0 || cmpScore(check,repeat.search.score)!==0 || !result.search.portfolio || doubleBooked(result.plan)) return verdict(false,'',portfolio);
      console.info(preset,portfolio,JSON.stringify(result.search.portfolio));
    }
    return verdict(true,'');
  }));
}
regress('preview: calendar, languages and solver selector',()=>{
  const keep=App.plan,tab=App.ui.tab,lang=App.ui.lang;
  try{
    App.plan=null; App.ui.tab='plan';
    for(const l of ['ar','en']){
      setLang(l);
      const title=()=>document.querySelector('.month-top h2').textContent;
      const before=title();
      document.querySelectorAll('.month-arrow')[1].click();
      if(before===title()) return verdict(false,'','month');
      document.querySelector('.month-arrow').click();
      if(before!==title() || !noOverflow() || document.querySelector('.overview select').options.length!==3) return verdict(false,'',l);
    }
    return verdict(true,'');
  } finally {App.plan=keep;App.ui.tab=tab;setLang(lang);}
});