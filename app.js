const APP_VERSION='3.1.0'; // Verhoog dit nummer bij een nieuwe release
const TZ='Europe/Amsterdam';
const iso=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:TZ}).format(d);
const today=()=>iso(new Date());
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const fmtDate=s=>new Intl.DateTimeFormat('nl-NL',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long'}).format(new Date(s+'T12:00:00Z'));
const num=s=>parseFloat(String(s).replace(',','.'));
const isN=s=>/^\d+([.,]\d+)?$/.test(s);
const fmt=n=>(Math.round(n*10)/10).toLocaleString('nl-NL',{maximumFractionDigits:1});
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const uid=()=>Math.random().toString(36).slice(2,10);

const BUILTIN={banaan:[89,1.1],kip:[110,23],kipfilet:[110,23],whey:[400,80],aardappelen:[77,2],aardappel:[77,2],spinazie:[23,2.9],'gemengd gehakt':[250,17],ei:[143,12.6],havermout:[370,13],rijst:[130,2.7]};
// NIEUW: weights:{} (gewicht per datum)
const DEF={s:{kcal:1900,prot:120,w:74.5,h:174,age:34,name:'Mijn Voeding'},days:{},lib:{},weights:{},train:{}};
let st=JSON.parse(JSON.stringify(DEF)),date=today(),tab='today',msg='',errs=[];
let wmsg=''; // NIEUW: foutmelding bij gewicht loggen
let openEx={}; // NIEUW: welke krachtoefeningen zijn uitgeklapt
let tcol={}; // NIEUW: handmatig in-/uitklappen van de trainingskaart per datum

// Opslag (IndexedDB)
const db=new Promise((res,rej)=>{try{const r=indexedDB.open('mijnvoeding',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}});
const idbGet=async k=>{const d=await db;return new Promise(r=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>r(q.result);q.onerror=()=>r()})};
const save=async()=>{try{const d=await db;d.transaction('kv','readwrite').objectStore('kv').put(JSON.parse(JSON.stringify(st)),'state')}catch(e){msg='Opslaan mislukt in deze browser.'}};

// Berekeningen
const day=(d=date)=>st.days[d]||{entries:[],ae:[],exercises:[]};
const wd=d=>st.days[d]||(st.days[d]={entries:[],ae:[],exercises:[]});
const exerciseKcalPerMinute={HIIT:9,'Krachttraining':5,'Krav Maga':9,'Wandelen':4,'Fietsen':7};
const exercisesOf=d=>d.exercises||(d.exercises=[]);
const sportTot=d=>exercisesOf(d).reduce((a,e)=>a+e.kcal,0);
const dayTot=d=>d.entries.reduce((a,e)=>({k:a.k+e.kcal,p:a.p+e.prot}),{k:0,p:0});
const ingTot=i=>({k:i.g*i.k/100,p:i.g*i.p/100});
const mealTot=d=>d.ae.reduce((a,i)=>{const t=ingTot(i);return{k:a.k+t.k,p:a.p+t.p}},{k:0,p:0});

// NIEUW: gewicht en trend
const wKeys=()=>Object.keys(st.weights).sort();
const syncWeight=()=>{const k=wKeys();if(k.length)st.s.w=st.weights[k[k.length-1]]};
function trend(days,end=today()){
  const from=addDays(end,-(days-1)),t0=new Date(from+'T12:00:00Z');
  const pts=wKeys().filter(k=>k>=from&&k<=end).map(k=>[(new Date(k+'T12:00:00Z')-t0)/864e5,st.weights[k]]);
  if(pts.length<8||pts[pts.length-1][0]-pts[0][0]<14)return null;
  const n=pts.length,mx=pts.reduce((a,p)=>a+p[0],0)/n,my=pts.reduce((a,p)=>a+p[1],0)/n;
  const sxx=pts.reduce((a,p)=>a+(p[0]-mx)**2,0),sxy=pts.reduce((a,p)=>a+(p[0]-mx)*(p[1]-my),0);
  const ks=Object.keys(st.days).filter(k=>k>=from&&k<=end&&st.days[k].entries.length);
  const intake=ks.length?ks.reduce((a,k)=>a+dayTot(st.days[k]).k,0)/ks.length:null;
  return{slope:sxy/sxx,n,intake,idays:ks.length,ks}
}
// NIEUW: geschat totaalverbruik over de 28 dagen tot en met 'end'
function burnEst(end){
  const t=trend(28,end);
  if(!t||t.idays<10)return null;
  const exp=t.intake-t.slope*7700;
  // NIEUW: gemiddeld gelogde sport (zelfde dagen als de inname) eraf = 'normaal' verbruik
  const sport=t.ks.reduce((a,k)=>a+sportTot(st.days[k]),0)/t.ks.length;
  return{...t,exp,sport,base:exp-sport}
}
// NIEUW: een waarde per week (t/m zondag), tot 12 weken terug
const fmtShort=s=>new Intl.DateTimeFormat('nl-NL',{timeZone:'UTC',day:'numeric',month:'short'}).format(new Date(s+'T12:00:00Z'));
function weeklyBurn(){
  const T=today(),sun=addDays(T,-new Date(T+'T12:00:00Z').getUTCDay()),rows=[];
  for(let i=0;i<12;i++){const end=addDays(sun,-7*i),e=burnEst(end);if(e)rows.push({end,...e})}
  return rows
}
function weeklyCard(){
  const r=weeklyBurn();
  if(!r.length)return '';
  const max=Math.max(...r.map(x=>x.base));
  return `<div class="card"><h2>Verbruik per week</h2><div class="mut">Geschat normaal verbruik (totaal minus gelogde sport) per week (zondag), telkens over de 28 dagen daarvoor. Verandert mee als je gewichten of eten aanpast.</div><ul>${r.map(x=>`<li class="e"><div><b>t/m ${fmtShort(x.end)}</b><div class="bar"><i style="width:${Math.round(x.base/max*100)}%;background:var(--kc)"></i></div><div class="mut">totaal ${fmt(Math.round(x.exp))} − gelogde sport ${fmt(Math.round(x.sport))} · inname ${fmt(Math.round(x.intake))} · trend ${fmt(x.slope*7)} kg/week</div></div><div style="text-align:right"><b>${fmt(Math.round(x.base))}</b> kcal/dag</div></li>`).join('')}</ul></div>`
}
// NIEUW: trainingsmodule 2027
const TRAIN_START='2027-01-01',ANCHOR='2026-12-28'; // week 1 = de week waarin 1 januari 2027 valt
const SES={A:['Push-ups','Close-grip push-ups','Reverse crunches','Pike push-ups','Plank'],B:['Squats','Reverse lunges','Dead bugs','Side plank','Glute bridges'],C:['Diamond push-ups','Pike push-ups','Bicycle crunches','Superman holds','Plank shoulder taps']};
const SESN={A:'Training A: borst, triceps en buik',B:'Training B: benen en core',C:'Training C: armen, schouders en buik'};
const STR=[['press','Dumbbell chest press',3,'8-12'],['row','One-arm dumbbell row',3,'10-12 per arm'],['goblet','Goblet squat',3,'10-15'],['rdl','Dumbbell Romanian deadlift',3,'10-12'],['ohp','Dumbbell shoulder press',2,'10-12'],['curl','Dumbbell bicep curls',3,'10-15'],['tri','Overhead triceps extension',2,'10-15']];
const MAXKG=16;
const dowOf=d=>new Date(d+'T12:00:00Z').getUTCDay();
const mondayOf=d=>addDays(d,-((dowOf(d)+6)%7));
const weekNo=d=>Math.round((new Date(mondayOf(d)+'T12:00:00Z')-new Date(ANCHOR+'T12:00:00Z'))/6048e5)+1;
const wt=d=>{const t=st.train[d]||(st.train[d]={});t.c=t.c||{};t.lg=t.lg||{};return t};
function trainPlan(d){
  const dow=dowOf(d),wk=weekNo(d);
  const mor=(name)=>({kind:'ochtend',title:'± 10 min',items:[{id:'mor',name}]});
  const ses=l=>({kind:'ochtend',title:'2 rondes · ± 10 min',rounds:[1,2].map(r=>({name:'Ronde '+r,items:SES[l].map((n,i)=>({id:r===1?l+':'+i:l+':'+i+':2',name:n}))}))});
  const km={kind:'kravmaga',title:'1 uur',items:[{id:'km',name:'Krav Maga (vaste training)'}]};
  const kracht={kind:'kracht',title:'35-45 min · verstelbare dumbbells, max ' + MAXKG + ' kg',ex:STR.map(([id,name,sets,rep])=>({id,name,sets,rep}))};
  if(dow===1)return{title:'Core + Krav Maga',blocks:[mor('Lichte coretraining en mobiliteit'),km]};
  if(dow===2)return{title:SESN.A,blocks:[ses('A')]};
  if(dow===3)return{title:SESN.B,blocks:[ses('B')]};
  if(dow===4)return{title:'Krachttraining',blocks:[mor('Lichte mobiliteit of core'),kracht]};
  if(dow===5)return{title:SESN.C,blocks:[ses('C')]};
  if(dow===6){const l=((wk%2)+2)%2===1?'A':'B';return{title:SESN[l]+' (week '+wk+')',blocks:[ses(l)]}}
  return{title:'Rustdag',rest:true,blocks:[]}
}
function trainProg(d){
  const p=trainPlan(d);
  if(p.rest)return{rest:true,done:false,ut:0,ud:0,lt:0,ld:0,sT:0,sD:0,p};
  const c=(st.train[d]||{}).c||{};
  let ut=0,ud=0,lt=0,ld=0,sT=0,sD=0;
  p.blocks.forEach(b=>{
    (b.items||[]).forEach(i=>{ut++;lt++;if(c[i.id]){ud++;ld++}});
    (b.rounds||[]).forEach(r=>r.items.forEach(i=>{ut++;lt++;if(c[i.id]){ud++;ld++}}));
    (b.ex||[]).forEach(e=>{ut++;lt+=e.sets;sT+=e.sets;let n=0;for(let s=0;s<e.sets;s++)if(c['s:'+e.id+':'+s])n++;ld+=n;sD+=n;if(n===e.sets)ud++});
  });
  return{ut,ud,lt,ld,sT,sD,done:lt>0&&ld===lt,p}
}
function lastLog(id,before){
  const ds=Object.keys(st.train).filter(d=>d<before&&(st.train[d].lg||{})[id]).sort();
  return ds.length?st.train[ds[ds.length-1]].lg[id]:null
}
const TK={ochtend:'var(--kc)',kracht:'var(--pr)',kravmaga:'#c98a00'},TKN={ochtend:'Ochtendtraining',kracht:'Krachttraining',kravmaga:'Krav Maga'};
const cbStyle='width:26px;height:26px;padding:0;flex:none;accent-color:var(--pr)';
const lblStyle='display:flex;gap:12px;align-items:center;flex:1;margin:0;min-height:44px;font-size:1rem;color:var(--ink)';
const chk=(id,label,on)=>`<li class="e"><label style="${lblStyle}"><input type="checkbox" data-a="tk" data-id="${id}" ${on?'checked':''} style="${cbStyle}"><span style="${on?'text-decoration:line-through;color:var(--mut)':''}">${esc(label)}</span></label></li>`;
function setRows(e,c,lg){
  const last=lastLog(e.id,date)||{},cur=lg[e.id]||{},r0=(e.rep.match(/^\d+/)||[''])[0];
  let h='';
  for(let n=0;n<e.sets;n++){
    const on=c['s:'+e.id+':'+n],o=cur[n]||{},l=last[n]||last[0]||{};
    h+=`<div class="row" style="padding:2px 0"><label style="${lblStyle};flex:0 0 100px;font-size:.95rem"><input type="checkbox" data-a="tk" data-id="s:${e.id}:${n}" ${on?'checked':''} style="${cbStyle}">Set ${n+1}</label><input data-lg="${e.id}:${n}:w" inputmode="decimal" placeholder="${l.w!=null?fmt(l.w):'kg'}" value="${o.w!=null?fmt(o.w):''}" aria-label="Gewicht in kg, set ${n+1}" style="flex:1;min-width:0"><span class="mut" style="flex:0 0 auto">kg ×</span><input data-lg="${e.id}:${n}:r" inputmode="numeric" placeholder="${(last[n]||{}).r!=null?fmt(last[n].r):r0}" value="${o.r!=null?fmt(o.r):''}" aria-label="Herhalingen, set ${n+1}" style="flex:1;min-width:0"></div>`
  }
  return h
}
function trainCard(){
  if(date<TRAIN_START)return `<div class="card"><h2>Training</h2><div class="mut">Het trainingsplan start op 1 januari 2027.</div></div>`;
  const p=trainPlan(date),t=st.train[date]||{},c=t.c||{},lg=t.lg||{};
  if(p.rest)return `<div class="card" style="border-left:4px solid var(--pr)"><h2>Rustdag</h2><div class="mut">Geen verplichte training. Optioneel: wandelen of mobiliteit.</div><ul>${chk('o:walk','Wandelen (optioneel)',c['o:walk'])}${chk('o:mob','Mobiliteit (optioneel)',c['o:mob'])}</ul></div>`;
  const pr=trainProg(date),pct=Math.round(pr.ld/pr.lt*100);
  const col=tcol[date]!==undefined?tcol[date]:pr.done; // standaard dicht zodra de training voltooid is
  if(col)return `<div class="card" style="border-left:4px solid var(--pr)"><div class="row sp"><div><div class="mut">${date===today()?'Training van vandaag':'Training'}</div><b>${pr.done?'✓ ':''}${esc(p.title)}${pr.done?' voltooid':''}</b></div><button data-a="ttoggle" aria-expanded="false" style="flex:0 0 auto">Toon</button></div><div class="mut" style="margin-top:4px">${pr.ud} van ${pr.ut} oefeningen voltooid</div><div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%;background:var(--pr)"></i></div></div>`;
  const blocks=p.blocks.map(b=>{
    const head=`<div class="tag" style="text-transform:uppercase;letter-spacing:.04em;margin-top:12px;border-left:4px solid ${TK[b.kind]};padding-left:8px">${TKN[b.kind]} · ${esc(b.title)}</div>`;
    if(b.rounds)return head+b.rounds.map(r=>`<div style="margin-top:8px;font-weight:600">${r.name}</div><ul>${r.items.map(i=>chk(i.id,i.name,c[i.id])).join('')}</ul>`).join('');
    if(b.items)return head+`<ul>${b.items.map(i=>chk(i.id,i.name,c[i.id])).join('')}</ul>`;
    return head+b.ex.map(e=>{
      let n=0;for(let s=0;s<e.sets;s++)if(c['s:'+e.id+':'+s])n++;
      return `<details data-ex="${e.id}" ${openEx[e.id]===false?'':'open'} style="border-top:1px solid var(--line);padding:4px 0"><summary style="min-height:44px;display:flex;align-items:center;gap:8px;cursor:pointer"><b style="flex:1">${esc(e.name)}</b><span class="mut">${e.sets} × ${esc(e.rep)} · ${n}/${e.sets}</span><span aria-hidden="true">▾</span></summary>${setRows(e,c,lg)}</details>`
    }).join('')
  }).join('');
  return `<div class="card" style="border-left:4px solid var(--pr)"><div class="row sp"><div><div class="mut">${date===today()?'Training van vandaag':'Training'}</div><h2 style="margin:0">${esc(p.title)}</h2></div><button data-a="ttoggle" aria-expanded="true" style="flex:0 0 auto">Inklappen</button></div>
  <div class="row sp" style="margin-top:8px"><span>${pr.ud} van ${pr.ut} oefeningen voltooid · ${pr.ut-pr.ud} open</span><span class="mut" style="flex:0 0 auto">${pct}%</span></div>
  ${pr.sT?`<div class="mut">${pr.sD} van ${pr.sT} sets afgevinkt</div>`:''}
  <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%;background:var(--pr)"></i></div>
  ${pr.done?`<div role="status" style="margin:8px 0;padding:10px;border-radius:10px;background:var(--tr);color:var(--pr);font-weight:700">✓ Training voltooid!</div>`:''}
  ${blocks}</div>`
}
// Geschiedenis: consistentie per week en laatste dagen
function weekStats(n){
  const T=today(),mon=mondayOf(T),rows=[];
  for(let i=0;i<n;i++){
    const m=addDays(mon,-7*i);let pl=0,dn=0;
    for(let j=0;j<6;j++){const d=addDays(m,j);if(d<TRAIN_START||d>T)continue;const pr=trainProg(d);if(d===T&&!pr.done)continue;pl++;if(pr.done)dn++}
    if(pl)rows.push({m,pl,dn})
  }
  return rows
}
function trainHistCard(){
  const T=today(),wk=weekStats(8);
  if(!wk.length&&!Object.keys(st.train).length)return '';
  const w4=wk.slice(0,4),pl=w4.reduce((a,x)=>a+x.pl,0),dn=w4.reduce((a,x)=>a+x.dn,0);
  const days=[];
  for(let i=0;i<14;i++){
    const d=addDays(T,-i);if(d<TRAIN_START)break;
    const pr=trainProg(d);
    days.push(`<li class="e"><button style="flex:1;text-align:left;border:0;background:none" data-a="goto" data-d="${d}"><b style="text-transform:capitalize">${fmtDate(d)}</b><div class="mut">${esc(pr.p.title)} · ${pr.rest?'rustdag':pr.done?'✓ voltooid':pr.ud+' van '+pr.ut+' oefeningen'}</div></button></li>`)
  }
  return `<div class="card"><h2>Training</h2>
  <div>Consistentie laatste 4 weken: <b>${pl?Math.round(dn/pl*100):0}%</b> <span class="mut">(${dn} van ${pl} trainingsdagen volledig afgevinkt)</span></div>
  <ul>${wk.map(x=>`<li class="e"><div><b>Week van ${fmtShort(x.m)}</b><div class="bar"><i style="width:${Math.round(x.dn/x.pl*100)}%;background:var(--pr)"></i></div></div><div style="text-align:right;min-width:56px"><b>${x.dn}</b>/${x.pl}</div></li>`).join('')}</ul>
  <h2 style="margin-top:14px">Laatste dagen</h2><ul>${days.join('')}</ul></div>`
}
// Geschiedenis: voortgang per krachtoefening (progressieve overbelasting)
const spark=v=>{if(v.length<2)return '';const lo=Math.min(...v),hi=Math.max(...v),r=hi-lo||1;return `<svg viewBox="0 0 100 24" width="90" height="24" aria-hidden="true"><polyline points="${v.map((x,i)=>(i/(v.length-1)*98+1).toFixed(1)+','+(22-(x-lo)/r*20).toFixed(1)).join(' ')}" fill="none" stroke="var(--kc)" stroke-width="2" stroke-linejoin="round"/></svg>`};
function exSessions(id){
  return Object.keys(st.train).sort().map(d=>{
    const lg=(st.train[d].lg||{})[id];if(!lg)return null;
    const sets=Object.keys(lg).sort((a,b)=>a-b).map(n=>lg[n]).filter(x=>x.w>0&&x.r>0);
    if(!sets.length)return null;
    return{d,sets,topW:Math.max(...sets.map(x=>x.w)),vol:sets.reduce((a,x)=>a+x.w*x.r,0)}
  }).filter(Boolean)
}
function ovl(cur,prev){
  const up=t=>`<span style="color:var(--pr);font-weight:600">${t}</span>`;
  if(!prev)return '<span class="mut">eerste sessie</span>';
  if(cur.topW>prev.topW)return up('↑ zwaarder gewicht');
  if(cur.topW===prev.topW&&cur.vol>prev.vol)return up('↑ meer volume');
  if(cur.topW===prev.topW&&cur.vol===prev.vol)return '<span class="mut">= gelijk aan vorige sessie</span>';
  return '<span style="color:var(--over);font-weight:600">↓ lager dan vorige sessie</span>'
}
function strengthCard(){
  const rows=STR.map(([id,name,sets,rep])=>{
    const ss=exSessions(id);if(!ss.length)return '';
    const cur=ss[ss.length-1],prev=ss[ss.length-2],rmax=+rep.match(/-(\d+)/)[1];
    const reached=cur.sets.length>=sets&&cur.sets.every(x=>x.r>=rmax&&x.w===cur.topW);
    const tip=reached?(cur.topW<MAXKG?' Alle sets op '+rmax+'+ herhalingen: probeer volgende keer zwaarder.':' Je zit op het maximum van '+MAXKG+' kg: verhoog herhalingen of tempo.'):'';
    return `<li class="e"><div><b>${esc(name)}</b><div class="mut">${fmtShort(cur.d)}: ${cur.sets.map(x=>fmt(x.w)+' × '+fmt(x.r)).join(' · ')}</div><div>${ovl(cur,prev)}${tip?` <span class="mut">${tip}</span>`:''}</div></div>${spark(ss.slice(-10).map(x=>x.vol))}</li>`
  }).join('');
  if(!rows)return `<div class="card"><h2>Krachtvoortgang</h2><div class="mut">Vul bij de donderdagtraining per set gewicht en herhalingen in. Hier zie je dan per oefening of je progressieve overbelasting toepast.</div></div>`;
  return `<div class="card"><h2>Krachtvoortgang</h2><ul>${rows}</ul><div class="mut" style="margin-top:8px">Vergeleken met de vorige sessie. Zwaarder gewicht of meer totaalvolume (kg × herhalingen) telt als progressie.</div></div>`
}
function weightCard(){
  const ks=wKeys();
  if(!ks.length)return '<div class="card"><h2>Gewicht</h2><div class="mut">Log dagelijks je gewicht op het tabblad Vandaag.</div></div>';
  const T=today(),from=addDays(T,-29),pts=ks.filter(k=>k>=from).map(k=>[k,st.weights[k]]);
  const avg=(a,b)=>{const v=ks.filter(k=>k>=a&&k<=b).map(k=>st.weights[k]);return v.length?v.reduce((x,y)=>x+y,0)/v.length:null};
  const a1=avg(addDays(T,-6),T),a0=avg(addDays(T,-13),addDays(T,-7));
  let svg='';
  if(pts.length){
    const lo=Math.min(...pts.map(p=>p[1]))-.3,hi=Math.max(...pts.map(p=>p[1]))+.3,t0=new Date(from+'T12:00:00Z');
    const X=k=>(new Date(k+'T12:00:00Z')-t0)/864e5/29*296+2,Y=w=>58-(w-lo)/(hi-lo)*54;
    svg=`<svg viewBox="0 0 300 60" width="100%" height="60" role="img" aria-label="Gewicht, laatste 30 dagen" style="margin:8px 0"><polyline points="${pts.map(p=>X(p[0]).toFixed(1)+','+Y(p[1]).toFixed(1)).join(' ')}" fill="none" stroke="var(--kc)" stroke-width="2" stroke-linejoin="round"/>${pts.map(p=>`<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2.5" fill="var(--kc)"/>`).join('')}</svg>`
  }
  const t=burnEst(T);
  let est='<div class="mut">Voor een schatting van je werkelijke verbruik zijn in de laatste 28 dagen minstens 8 gewichten (verspreid over 14+ dagen) en 10 dagen met voedsel nodig.</div>';
  if(t){
    est=`<div>Normaal verbruik: <b>${fmt(Math.round(t.base))} kcal/dag</b> <span class="mut">(laatste 28 dagen)</span></div><div class="mut">Totaalverbruik ${fmt(Math.round(t.exp))} kcal/dag − gemiddeld gelogde sport ${fmt(Math.round(t.sport))} kcal/dag.</div><div class="mut">Gem. inname ${fmt(Math.round(t.intake))} kcal/dag (${t.idays} dagen), gewichtstrend ${fmt(t.slope*7)} kg/week. Indicatie op basis van 1 kg ≈ 7700 kcal; vochtschommelingen en onvolledig loggen vertekenen dit.</div>`
  }
  return `<div class="card"><h2>Gewicht</h2><div class="big">${fmt(st.weights[ks[ks.length-1]])} kg <span class="mut">laatste meting</span></div>
  <div class="mut">7-daags gemiddelde: ${a1!=null?fmt(a1)+' kg':'–'}${a1!=null&&a0!=null?` (${a1-a0>0?'+':''}${fmt(a1-a0)} kg t.o.v. week ervoor)`:''}</div>${svg}${est}</div>`
}

function parseLine(raw){
  let l=raw.trim().replace(/\s+/g,' ');
  if(!l)return null;
  let m=l.match(/^(\d+(?:[.,]\d+)?)\s*(%|\/\s*(\d+(?:[.,]\d+)?))\s*ae$/i);
  if(m){
    const v=num(m[1]),f=m[2]==='%'?v/100:v/num(m[3]);
    if(!(f>0)||!isFinite(f))return{err:`Ongeldig aandeel: "${raw}"`};
    return{kind:'portion',f,label:l}
  }
  let ae=false;
  m=l.match(/^ae\s+(.+)$/i);
  if(m){ae=true;l=m[1]}
  const t=l.split(' ');
  if(t.every(isN)){
    if(ae)return{err:`ae vraagt om "gewicht product": "${raw}"`};
    if(t.length===3){
      const[g,k,p]=t.map(num);
      return{kind:'food',name:'Handmatig product',g,k,p,src:'user'}
    }
    if(t.length===2){
      const[k,p]=t.map(num);
      return{kind:'food',name:'Handmatig totaal',kcal:k,prot:p,total:true}
    }
    return{err:`Onduidelijk aantal getallen: "${raw}"`}
  }
  m=l.match(/^(\d+(?:[.,]\d+)?)\s*(?:g|gr|gram)?\s+(.+?)(?:\s+a\s+(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?))?$/i);
  if(!m)return{err:`Niet herkend: "${raw}"`};
  const g=num(m[1]),name=m[2].trim();
  let k,p,src,est=false;
  if(m[3]){
    k=num(m[3]);p=num(m[4]);src='user'
  }else{
    const key=name.toLowerCase(),lb=st.lib[key];
    if(lb){k=lb.k;p=lb.p;src=lb.src;est=lb.est}
    else if(BUILTIN[key]){[k,p]=BUILTIN[key];src='ingebouwd (indicatief)';est=true}
    else return{err:`Onbekend product "${name}". Geef waarden per 100 g: "${g}g ${name} a <kcal> <eiwit>"`}
  }
  return{kind:ae?'ae':'food',name,g,k,p,src,est,fromUser:!!m[3]}
}

function addInput(text){
  const lines=text.split('\n'),items=[],errors=[];
  lines.forEach(l=>{const r=parseLine(l);if(!r)return;r.err?errors.push(r.err):items.push(r)});
  if(errors.length){errs=errors;return false}
  if(!items.length)return false;
  const d=wd(date);let ts=Date.now();
  for(const r of items){
    if(r.kind==='portion'){
      const mt=mealTot(d);
      if(mt.k<=0&&mt.p<=0){errs=['Er staat nog niets in de avondmaaltijd (ae).'];return false}
      d.entries.push({id:uid(),ts:ts++,type:'ae',name:'Avondmaaltijd '+r.label,f:r.f,mk:mt.k,mp:mt.p,kcal:mt.k*r.f,prot:mt.p*r.f})
    }else if(r.kind==='ae'){
      d.ae.push({id:uid(),name:r.name,g:r.g,k:r.k,p:r.p,est:r.est})
    }else if(r.total){
      d.entries.push({id:uid(),ts:ts++,type:'food',name:r.name,kcal:r.kcal,prot:r.prot})
    }else{
      d.entries.push({id:uid(),ts:ts++,type:'food',name:r.name,g:r.g,k:r.k,p:r.p,kcal:r.g*r.k/100,prot:r.g*r.p/100})
    }
    if(r.name&&r.k!=null&&r.name!=='Handmatig product'&&(r.fromUser||!st.lib[r.name.toLowerCase()]))
      st.lib[r.name.toLowerCase()]={name:r.name,k:r.k,p:r.p,src:r.fromUser?'door mij opgegeven':r.src,est:r.fromUser?false:!!r.est,fav:(st.lib[r.name.toLowerCase()]||{}).fav||false};
  }
  errs=[];save();return true;
}

// Dialoogvenster
function ask(title,fields,ok='Opslaan'){
  return new Promise(res=>{
    const o=document.createElement('div');o.className='ov';
    o.innerHTML=`<form class="card"><h2>${title}</h2>${fields.map((f,i)=>`<label>${f[0]}${f[3]?`<select name="f${i}">${f[3].map(o=>`<option${o===f[1]?' selected':''}>${esc(o)}</option>`).join('')}</select>`:`<input name="f${i}" value="${esc(f[1])}" ${f[2]?'':'inputmode="decimal"'}>`}</label>`).join('')}<div class="row"><button type="button" class="c">Annuleer</button><button class="p">${ok}</button></div></form>`;
    document.body.appendChild(o);
    const f=o.querySelector('form'),first=f.querySelector('input');
    first&&first.focus();
    o.querySelector('.c').onclick=()=>{o.remove();res(null)};
    f.onsubmit=e=>{e.preventDefault();const v=fields.map((_,i)=>f['f'+i].value);o.remove();res(v)}
  })
}

// Voortgangsbalk
const bar=(lab,v,goal,unit,col)=>{
  const pct=Math.round(v/goal*100),r=goal-v;
  return `<div class="card"><div class="row sp"><h2>${lab}</h2><span class="mut">${pct}% van doel</span></div>
  <div class="big">${fmt(v)} <span class="mut">/ ${fmt(goal)} ${unit}</span></div>
  <div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100,pct)}%;background:${r<0?'var(--over)':col}"></i></div>
  ${r<0?`<div class="over">${fmt(-r)} ${unit} boven doel</div>`:`<div class="mut">${fmt(r)} ${unit} resterend</div>`}</div>`
};

function vToday(){
  const d=day(),t=dayTot(d),mt=mealTot(d),has=d.ae.length>0,sp=sportTot(d),net=t.k-sp;
  return `<div class="row"><button class="i" data-a="prev" aria-label="Vorige dag">‹</button><div class="date">${fmtDate(date)}</div><button class="i" data-a="next" aria-label="Volgende dag">›</button></div>
  <div class="row" style="margin:8px 0 12px"><button data-a="today">Vandaag</button><button data-a="newday">Nieuwe dag</button></div>
  ${trainCard()}${bar('Netto calorieën',net,st.s.kcal,'kcal','var(--kc)')}<div class="mut" style="text-align:center;margin:-4px 0 10px">Gegeten: ${fmt(t.k)} kcal − sport: ${fmt(sp)} kcal</div>${bar('Eiwitten',t.p,st.s.prot,'g','var(--pr)')}
  <div class="card"><h2>Toevoegen</h2><textarea id="in" placeholder="138 144 2&#10;450 54&#10;100g banaan&#10;125g sateschnitzel a 253 19,6&#10;ae 200g aardappelen&#10;50% ae" aria-label="Invoer"></textarea>
  ${errs.length?`<div class="err">${errs.map(esc).join('<br>')}<br>Er is niets opgeslagen.</div>`:''}
  <button class="p" data-a="add" style="width:100%;margin-top:8px">Toevoegen</button></div>
  <div class="card"><h2>Sport en verbranding</h2><div class="mut">Geschatte verbranding wordt van je calorieën afgetrokken. Eiwitten blijven gelijk.</div><button class="p" data-a="addsport" style="width:100%;margin-top:8px">Sport toevoegen</button>${exercisesOf(d).length?`<ul>${exercisesOf(d).map(e=>`<li class="e"><div>${esc(e.name)}<div class="mut">${fmt(e.minutes)} min · geschat</div></div><div style="text-align:right"><b>−${fmt(e.kcal)}</b> kcal</div><button class="i" data-a="delsport" data-id="${e.id}" aria-label="Sport verwijderen">✕</button></li>`).join('')}</ul><div class="mut">Totaal sport: −${fmt(sp)} kcal</div>`:'<div class="mut" style="margin-top:8px">Nog geen sport geregistreerd.</div>'}</div>
  <div class="card"><h2>Gewicht</h2><div class="row sp"><div class="big">${st.weights[date]!=null?fmt(st.weights[date])+' kg':'–'}</div><button class="p" data-a="weight">${st.weights[date]!=null?'Aanpassen':'Gewicht loggen'}</button>${st.weights[date]!=null?'<button class="i" data-a="delweight" aria-label="Gewicht verwijderen">✕</button>':''}</div>${wmsg?`<div class="err">${esc(wmsg)}</div>`:''}</div>
  ${has?`<div class="card"><h2>Avondmaaltijd (ae) · nog niet geteld</h2>
  <div class="big">${fmt(mt.k)} kcal · ${fmt(mt.p)} g eiwit</div>
  <ul>${d.ae.map(i=>{const x=ingTot(i);return `<li class="e"><div>${esc(i.name)}${i.est?' <span class="tag">(geschat)</span>':''}<div class="mut">${fmt(i.g)} g · ${fmt(x.k)} kcal · ${fmt(x.p)} g eiwit</div></div><button class="i" data-a="ied" data-id="${i.id}" aria-label="Aanpassen">✎</button><button class="i" data-a="idel" data-id="${i.id}" aria-label="Verwijderen">✕</button></li>`}).join('')}</ul>
  <div class="row" style="margin-top:8px">${[['25%',.25],['50%',.5],['100%',1]].map(p=>`<button data-a="portion" data-f="${p[1]}" data-l="${p[0]}">${p[0]} eten</button>`).join('')}</div>
  <button data-a="clearae" style="width:100%;margin-top:8px">Maaltijd leegmaken</button></div>`:''}
  <div class="card"><h2>Vandaag gegeten</h2>${d.entries.length?`<ul>${[...d.entries].sort((a,b)=>a.ts-b.ts).map(e=>`<li class="e"><div>${esc(e.name)}<div class="mut">${e.type==='ae'?fmt(e.f*100)+'% van '+fmt(e.mk)+' kcal':e.g!=null?fmt(e.g)+' g · '+fmt(e.k)+' kcal/100 g':'totaalwaarden'}</div></div><div style="text-align:right"><b>${fmt(e.kcal)}</b> kcal<div class="mut">${fmt(e.prot)} g</div></div><button class="i" data-a="ed" data-id="${e.id}" aria-label="Aanpassen">✎</button><button class="i" data-a="del" data-id="${e.id}" aria-label="Verwijderen">✕</button></li>`).join('')}</ul>`:'<div class="mut">Nog niets ingevoerd voor deze dag.</div>'}</div>`
}

function vHist(){
  const ds=Object.keys(st.days).filter(k=>st.days[k].entries.length).sort().reverse();
  const rows=ds.map(k=>{const d=st.days[k],raw=dayTot(d),t={k:raw.k-sportTot(d),p:raw.p};return{k,t,pk:Math.round(t.k/st.s.kcal*100),pp:Math.round(t.p/st.s.prot*100)}});
  const w=[];
  for(let i=6;i>=0;i--){
    const k=addDays(today(),-i),d=day(k),raw=dayTot(d);
    w.push({k:raw.k-sportTot(d),p:raw.p})
  }
  const act=w.filter(x=>x.k>0),n=act.length||1,ak=act.reduce((a,x)=>a+x.k,0)/n,ap=act.reduce((a,x)=>a+x.p,0)/n;
  const ch=[];
  for(let i=13;i>=0;i--){
    const k=addDays(today(),-i),d=day(k),raw=dayTot(d),net=raw.k-sportTot(d);
    ch.push(`<i title="${k}" style="height:${Math.max(0,Math.min(100,net/st.s.kcal*100))}%${net>st.s.kcal?';background:var(--over)':''}"></i>`)
  }
  return `<h1>Geschiedenis</h1>${weightCard()}${weeklyCard()}${trainHistCard()}${strengthCard()}<div class="card"><h2>Laatste 7 dagen (${act.length} dagen met invoer)</h2>
  <div>Gemiddeld <b>${fmt(ak)} kcal</b> (${Math.round(ak/st.s.kcal*100)}%) · <b>${fmt(ap)} g eiwit</b> (${Math.round(ap/st.s.prot*100)}%)</div>
  <div class="ch" aria-label="Kcal per dag, laatste 14 dagen">${ch.join('')}</div><div class="mut">kcal t.o.v. doel, laatste 14 dagen</div></div>
  <div class="card">${rows.length?`<ul>${rows.map(r=>`<li class="e"><button style="flex:1;text-align:left;border:0;background:none" data-a="goto" data-d="${r.k}"><b style="text-transform:capitalize">${fmtDate(r.k)}</b><div class="mut">${fmt(r.t.k)} kcal (${r.pk}%) · ${fmt(r.t.p)} g eiwit (${r.pp}%)</div></button></li>`).join('')}</ul>`:'<div class="mut">Nog geen dagen geregistreerd.</div>'}</div>`
}

function vFood(){
  const l=Object.entries(st.lib).sort((a,b)=>(b[1].fav-a[1].fav)||a[0].localeCompare(b[0]));
  return `<h1>Voedingsmiddelen</h1><div class="card">${l.length?`<ul>${l.map(([k,f])=>`<li class="e"><div>${esc(f.name)}${f.est?' <span class="tag">(geschat)</span>':''}<div class="mut">${fmt(f.k)} kcal · ${fmt(f.p)} g eiwit per 100 g · ${esc(f.src||'')}</div></div><button class="i fav" data-a="fav" data-k="${esc(k)}" aria-label="Favoriet">${f.fav?'★':'☆'}</button><button data-a="use" data-k="${esc(k)}">Voeg toe</button><button class="i" data-a="libdel" data-k="${esc(k)}" aria-label="Verwijderen">✕</button></li>`).join('')}</ul>`:'<div class="mut">Producten die je invoert met waarden per 100 g of die herkend worden, verschijnen hier.</div>'}</div>`
}

function vSet(){
  const s=st.s;
  const f=(k,l,t)=>`<label>${l}<input data-s="${k}" value="${esc(s[k])}" ${t?'':'inputmode="decimal"'}></label>`;
  return `<h1>Instellingen</h1><div class="card">${f('kcal','Dagelijks kcal-doel')}${f('prot','Dagelijks eiwitdoel (g)')}${f('w','Gewicht (kg)')}${f('h','Lengte (cm)')}${f('age','Leeftijd')}${f('name','Naam van de app',1)}
  <button class="p" data-a="savesets" style="width:100%">Opslaan</button>${msg?`<div class="mut" style="margin-top:8px">${esc(msg)}</div>`:''}</div>
  <div class="card"><h2>Gegevens</h2><button data-a="export" style="width:100%;margin-bottom:8px">Exporteer back-up (JSON)</button><button data-a="import" style="width:100%;margin-bottom:8px">Importeer back-up</button><button data-a="wipe" style="width:100%;color:var(--over)">Alle gegevens verwijderen</button></div>
  <div class="card app-info"><h2>Over deze app</h2><div class="mut">Versie <strong>${APP_VERSION}</strong></div></div>`
}

function render(){
  document.title=st.s.name;
  document.getElementById('app').innerHTML=(tab==='today'?`<h1>${esc(st.s.name)}</h1>`:'')+({today:vToday,hist:vHist,food:vFood,set:vSet}[tab])();
  document.getElementById('nav').innerHTML=[['today','Vandaag'],['hist','Geschiedenis'],['food','Voeding'],['set','Instellingen']].map(t=>`<button data-a="tab" data-t="${t[0]}" class="${tab===t[0]?'on':''}">${t[1]}</button>`).join('')
}

const done=()=>{save();render()};

async function showText(title,text,ro){
  return new Promise(res=>{
    const o=document.createElement('div');o.className='ov';
    o.innerHTML=`<form class="card"><h2>${title}</h2><textarea style="min-height:200px" ${ro?'readonly':''}>${esc(text)}</textarea><div class="row" style="margin-top:8px"><button type="button" class="c">Sluiten</button>${ro?'<button type="button" class="p k">Kopieer</button>':'<button class="p">Importeer</button>'}</div></form>`;
    document.body.appendChild(o);
    const ta=o.querySelector('textarea');
    o.querySelector('.c').onclick=()=>{o.remove();res(null)};
    if(ro){
      ta.select();
      o.querySelector('.k').onclick=async()=>{ta.select();try{await navigator.clipboard.writeText(text)}catch(e){document.execCommand('copy')}}
    }
    o.querySelector('form').onsubmit=e=>{e.preventDefault();o.remove();res(ta.value)}
  })
}

document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-a]');
  if(!b)return;
  const a=b.dataset.a;

  if(a==='tab'){tab=b.dataset.t;msg='';return render()}
  if(a==='prev'){date=addDays(date,-1);errs=[];wmsg='';return render()}
  if(a==='next'){date=addDays(date,1);errs=[];wmsg='';return render()}
  if(a==='today'){date=today();errs=[];wmsg='';return render()}
  if(a==='newday'){
    const ks=Object.keys(st.days).filter(k=>st.days[k].entries.length||st.days[k].ae.length).sort();
    const last=ks.length?ks[ks.length-1]:null;
    date=last&&last>=today()?addDays(last,1):today();errs=[];wmsg='';return render()
  }
  if(a==='goto'){date=b.dataset.d;tab='today';return render()}
  if(a==='add'){const ta=document.getElementById('in');if(addInput(ta.value))ta.value='';return render()}
  if(a==='portion'){addInput(b.dataset.l.replace('%','% ae'));return render()}

  if(a==='addsport'){
    const v=await ask('Sport toevoegen',[
      ['Activiteit','Krachttraining',1,Object.keys(exerciseKcalPerMinute)],
      ['Duur in minuten','10']
    ],'Toevoegen');
    if(!v)return;
    const name=v[0].trim(),minutes=num(v[1]);
    const key=Object.keys(exerciseKcalPerMinute).find(k=>k.toLowerCase()===name.toLowerCase());
    if(!key||!(minutes>0)||!isFinite(minutes)){
      msg='Kies een bekende activiteit en vul een duur groter dan 0 in.';
      return render()
    }
    const kcal=Math.round(minutes*exerciseKcalPerMinute[key]);
    exercisesOf(wd(date)).push({id:uid(),name:key,minutes,kcal});
    msg='Sport toegevoegd (verbranding is een schatting).';
    return done()
  }

  if(a==='delsport'){
    const w=wd(date);
    w.exercises=exercisesOf(w).filter(e=>e.id!==b.dataset.id);
    return done()
  }

  // NIEUW: gewicht loggen, aanpassen en verwijderen
  if(a==='weight'){
    const cur=st.weights[date]!=null?st.weights[date]:st.s.w;
    const v=await ask('Gewicht op '+fmtDate(date),[['Gewicht (kg)',fmt(cur)]]);
    if(!v)return;
    const w=num(v[0]);
    if(!(w>20&&w<400)){wmsg='Vul een realistisch gewicht in (kg).';return render()}
    st.weights[date]=Math.round(w*10)/10;
    wmsg='';syncWeight();
    return done()
  }

  if(a==='delweight'){
    delete st.weights[date];
    wmsg='';syncWeight();
    return done()
  }

  // NIEUW: training afvinken
  if(a==='tk'){
    const t=wt(date),id=b.dataset.id,was=trainProg(date).done;
    if(t.c[id])delete t.c[id];else t.c[id]=1;
    if(!was&&trainProg(date).done)delete tcol[date]; // net voltooid: klap de kaart dicht
    return done()
  }

  if(a==='ttoggle'){
    const cur=tcol[date]!==undefined?tcol[date]:trainProg(date).done;
    tcol[date]=!cur;
    return render()
  }

  if(a==='del'){
    const w=wd(date);
    w.entries=w.entries.filter(e=>e.id!==b.dataset.id);
    return done()
  }

  if(a==='idel'){
    const w=wd(date);
    w.ae=w.ae.filter(e=>e.id!==b.dataset.id);
    return done()
  }

  if(a==='clearae'){wd(date).ae=[];return done()}

  if(a==='ed'){
    const e=wd(date).entries.find(x=>x.id===b.dataset.id);
    let v;
    if(e.type==='ae'){
      v=await ask('Portie aanpassen',[['Percentage van de maaltijd',fmt(e.f*100)]]);
      if(!v)return;
      const f=num(v[0])/100;
      if(!(f>0))return;
      e.f=f;e.kcal=e.mk*f;e.prot=e.mp*f;e.name='Avondmaaltijd '+fmt(f*100)+'% ae'
    }else if(e.g!=null){
      v=await ask('Aanpassen',[['Naam',e.name,1],['Gewicht (g)',fmt(e.g)],['kcal per 100 g',fmt(e.k)],['Eiwit per 100 g',fmt(e.p)]]);
      if(!v)return;
      const [n,g,k,p]=[v[0],num(v[1]),num(v[2]),num(v[3])];
      if([g,k,p].some(x=>!isFinite(x)||x<0))return;
      Object.assign(e,{name:n,g,k,p,kcal:g*k/100,prot:g*p/100})
    }else{
      v=await ask('Aanpassen',[['Totaal kcal',fmt(e.kcal)],['Totaal eiwit (g)',fmt(e.prot)]]);
      if(!v)return;
      const k=num(v[0]),p=num(v[1]);
      if(![k,p].every(x=>isFinite(x)&&x>=0))return;
      e.kcal=k;e.prot=p
    }
    return done()
  }

  if(a==='ied'){
    const i=wd(date).ae.find(x=>x.id===b.dataset.id);
    const v=await ask('Ingrediënt aanpassen',[['Naam',i.name,1],['Gewicht (g)',fmt(i.g)],['kcal per 100 g',fmt(i.k)],['Eiwit per 100 g',fmt(i.p)]]);
    if(!v)return;
    const g=num(v[1]),k=num(v[2]),p=num(v[3]);
    if([g,k,p].some(x=>!isFinite(x)||x<0))return;
    Object.assign(i,{name:v[0],g,k,p});
    return done()
  }

  if(a==='fav'){const f=st.lib[b.dataset.k];f.fav=!f.fav;return done()}
  if(a==='libdel'){delete st.lib[b.dataset.k];return done()}

  if(a==='use'){
    const f=st.lib[b.dataset.k],v=await ask('Hoeveelheid '+esc(f.name),[['Gewicht (g)','100']],'Toevoegen');
    if(!v||!(num(v[0])>0))return;
    const g=num(v[0]);
    wd(date).entries.push({id:uid(),ts:Date.now(),type:'food',name:f.name,g,k:f.k,p:f.p,kcal:g*f.k/100,prot:g*f.p/100});
    tab='today';
    return done()
  }

  if(a==='savesets'){
    const o={};let ok=true;
    document.querySelectorAll('[data-s]').forEach(i=>{
      const k=i.dataset.s;
      if(k==='name')o[k]=i.value.trim()||'Mijn Voeding';
      else{
        const n=num(i.value);
        if(!(n>0))ok=false;
        o[k]=n
      }
    });
    if(!ok){msg='Vul overal een getal groter dan 0 in.';return render()}
    Object.assign(st.s,o);
    msg='Opgeslagen.';
    return done()
  }

  if(a==='export')return showText('Back-up: kopieer en bewaar deze tekst',JSON.stringify({app:'mijn-voeding',v:1,data:st},null,1),true);

  if(a==='import'){
    const t=await showText('Plak je back-up (JSON) en importeer','',false);
    if(!t)return;
    try{
      const j=JSON.parse(t),x=j.data||j;
      if(!x.s||!x.days||!x.lib)throw 0;
      st=x;st.weights=st.weights||{};st.train=st.train||{}; // NIEUW: oude back-ups zonder gewichten
      msg='Back-up teruggezet.';
      return done()
    }catch(e){
      msg='Ongeldige back-up: niets gewijzigd.';
      return render()
    }
  }

  if(a==='wipe'){
    const v=await ask('Alles verwijderen?',[['Typ VERWIJDER om te bevestigen','',1]],'Verwijder');
    if(v&&v[0].trim().toUpperCase()==='VERWIJDER'){
      st=JSON.parse(JSON.stringify(DEF));
      msg='Alle gegevens zijn verwijderd.';
      return done()
    }
  }
});

// NIEUW: gewicht/herhalingen per set opslaan (zonder te herrenderen)
document.addEventListener('change',ev=>{
  const i=ev.target.closest&&ev.target.closest('[data-lg]');
  if(!i)return;
  const [ex,n,f]=i.dataset.lg.split(':'),t=wt(date),v=i.value.trim();
  const sets=t.lg[ex]=t.lg[ex]||{},o=sets[n]=sets[n]||{};
  if(!v)delete o[f];
  else{
    const x=num(v);
    if(!(x>0&&x<1000)){i.value=o[f]!=null?fmt(o[f]):'';return}
    o[f]=x
  }
  save()
});
document.addEventListener('toggle',ev=>{const d=ev.target;if(d.dataset&&d.dataset.ex)openEx[d.dataset.ex]=d.open},true);

(async()=>{
  try{
    const s=await idbGet('state');
    if(s&&s.s){st=s;st.weights=st.weights||{};st.train=st.train||{}} // NIEUW: bestaande data krijgt een gewichtenlijst
  }catch(e){}
  render()
})();