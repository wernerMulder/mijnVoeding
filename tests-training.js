// Tests voor de trainingsmodule. Uitvoeren met: node tests-training.js
const vm=require('vm'),fs=require('fs'),assert=require('assert');
process.on('unhandledRejection',()=>{});
const L={};
const RealDate=Date;
class FakeDate extends RealDate{constructor(...a){a.length?super(...a):super('2027-01-14T10:00:00Z')}}
const ctx=vm.createContext({console,Date:FakeDate,
  document:{getElementById:()=>({}),addEventListener(t,f){L[t]=f},createElement:()=>({}),title:''},
  indexedDB:{open(){throw new Error('geen idb')}}});
vm.runInContext(fs.readFileSync(__dirname+'/app.js','utf8'),ctx);
const run=c=>vm.runInContext(c,ctx);
const click=async(a,data={})=>L.click({target:{closest:()=>({dataset:{a,...data}})}});
const change=(lg,value)=>L.change({target:{closest:()=>({dataset:{lg},value})}});
const go=d=>run(`date=${JSON.stringify(d)}`);
const prog=d=>JSON.parse(run(`JSON.stringify((p=>({ut:p.ut,ud:p.ud,lt:p.lt,ld:p.ld,sT:p.sT,sD:p.sD,done:p.done,rest:!!p.rest,title:p.p.title}))(trainProg(${JSON.stringify(d)})))`));
const names=d=>JSON.parse(run(`JSON.stringify(trainPlan(${JSON.stringify(d)}).blocks.flatMap(b=>(b.rounds?b.rounds[0].items:(b.items||[])).map(i=>i.name).concat((b.ex||[]).map(e=>e.name))))`));
let fails=0;
const t=async(n,f)=>{try{run('st=JSON.parse(JSON.stringify(DEF))');await f();console.log('ok    '+n)}catch(e){fails++;console.log('FOUT  '+n+': '+e.message)}};
(async()=>{
await t('1 juiste training per weekdag',()=>{
  // 4 jan 2027 = maandag
  assert.deepStrictEqual(names('2027-01-04'),['Lichte coretraining en mobiliteit','Krav Maga (vaste training)']);
  assert.deepStrictEqual(names('2027-01-05'),['Push-ups','Close-grip push-ups','Reverse crunches','Pike push-ups','Plank']);
  assert.deepStrictEqual(names('2027-01-06'),['Squats','Reverse lunges','Dead bugs','Side plank','Glute bridges']);
  assert.strictEqual(names('2027-01-07')[0],'Lichte mobiliteit of core');
  assert.deepStrictEqual(names('2027-01-08'),['Diamond push-ups','Pike push-ups','Bicycle crunches','Superman holds','Plank shoulder taps']);
  assert.strictEqual(prog('2027-01-10').rest,true);
  assert.ok(run('trainCard.call(null)').length>0);
});
await t('2 checkboxes werken onafhankelijk',async()=>{
  go('2027-01-05');await click('tk',{id:'A:0'});
  assert.strictEqual(prog('2027-01-05').ud,1);
  await click('tk',{id:'A:3'});assert.strictEqual(prog('2027-01-05').ud,2);
  await click('tk',{id:'A:0'});assert.strictEqual(prog('2027-01-05').ud,1);
  assert.strictEqual(run('Object.keys(st.train["2027-01-05"].c).join()'),'A:3');
});
await t('3 voortgang per datum, nieuwe dag begint leeg',async()=>{
  go('2027-01-05');await click('tk',{id:'A:0'});
  go('2027-01-12');assert.strictEqual(prog('2027-01-12').ud,0,'volgende dinsdag moet leeg zijn');
  go('2027-01-06');assert.strictEqual(prog('2027-01-06').ud,0);
  assert.strictEqual(prog('2027-01-05').ud,1);
});
await t('4 donderdag: alle oefeningen en sets los afvinkbaar',async()=>{
  const p=prog('2027-01-07');
  assert.strictEqual(p.ut,8);assert.strictEqual(p.sT,19);assert.strictEqual(p.lt,20);
  const h=run('date="2027-01-07";trainCard()');
  ['Dumbbell chest press','One-arm dumbbell row','Goblet squat','Dumbbell Romanian deadlift','Dumbbell shoulder press','Dumbbell bicep curls','Overhead triceps extension','3 × 8-12','2 × 10-15'].forEach(x=>assert.ok(h.includes(x),x));
  assert.strictEqual((h.match(/data-id="s:/g)||[]).length,19);
  go('2027-01-07');
  await click('tk',{id:'s:press:0'});await click('tk',{id:'s:press:1'});
  let q=prog('2027-01-07');assert.strictEqual(q.sD,2);assert.strictEqual(q.ud,0,'oefening pas klaar bij alle sets');
  await click('tk',{id:'s:press:2'});q=prog('2027-01-07');assert.strictEqual(q.ud,1);assert.strictEqual(q.sD,3);
  await click('tk',{id:'s:row:0'});assert.strictEqual(prog('2027-01-07').sD,4);assert.strictEqual(prog('2027-01-07').ud,1);
});
await t('5 zaterdag wisselt wekelijks A/B',()=>{
  const n=d=>names(d)[0];
  assert.strictEqual(n('2027-01-02'),'Push-ups');          // week 1 = A
  assert.strictEqual(n('2027-01-09'),'Squats');            // week 2 = B
  assert.strictEqual(n('2027-01-16'),'Push-ups');          // week 3 = A
  assert.strictEqual(n('2027-01-23'),'Squats');            // week 4 = B
  assert.strictEqual(n('2027-01-30'),'Push-ups');
  assert.ok(prog('2027-01-09').title.includes('week 2'));
});
await t('5b twee rondes, ook op zaterdag (A en B zoals di/wo)',async()=>{
  for(const d of ['2027-01-05','2027-01-06','2027-01-02','2027-01-09','2027-01-08']){
    assert.strictEqual(prog(d).ut,10,d);
    const h=run('date='+JSON.stringify(d)+';trainCard()');
    assert.ok(h.includes('Ronde 1')&&h.includes('Ronde 2'),d);
  }
  assert.ok(run('date="2027-01-02";trainCard()').includes('Training A: borst, triceps en buik'));
  assert.ok(run('date="2027-01-09";trainCard()').includes('Training B: benen en core'));
  go('2027-01-02');await click('tk',{id:'A:0'});
  assert.strictEqual(prog('2027-01-02').ud,1);assert.strictEqual(prog('2027-01-05').ud,0);
  assert.ok(!run('date="2027-01-07";trainCard()').includes('Ronde 2'),'donderdag blijft ongewijzigd');
});
await t('5c kaart dicht bij voltooid, handmatig in-/uitklappen',async()=>{
  go('2027-01-06');
  assert.ok(run('trainCard()').includes('Ronde 1'),'onvoltooid = open');
  await click('ttoggle');assert.ok(!run('trainCard()').includes('Ronde 1'));assert.ok(run('trainCard()').includes('0 van 10'));
  await click('ttoggle');assert.ok(run('trainCard()').includes('Ronde 1'));
  for(let r of ['','::2'])for(let i=0;i<5;i++)await click('tk',{id:'B:'+i+(r?':2':'')});
  assert.strictEqual(prog('2027-01-06').done,true);
  assert.ok(!run('trainCard()').includes('Ronde 1'),'dicht na laatste vinkje');
  await click('ttoggle');assert.ok(run('trainCard()').includes('Ronde 1'),'handmatig openen werkt');
  await click('tk',{id:'B:0'});assert.ok(run('trainCard()').includes('Ronde 1'),'onvoltooid = open');
  await click('tk',{id:'B:0'});assert.ok(!run('trainCard()').includes('Ronde 1'),'opnieuw voltooid = weer dicht');
});
await t('5d sport toevoegen: standaard krachttraining en 10 minuten',()=>{
  const src=fs.readFileSync(__dirname+'/app.js','utf8');
  assert.ok(src.includes("['Activiteit','Krachttraining',1,")&&src.includes("['Duur in minuten','10']"));
});
await t('6 historie blijft correct, voltooid-melding, niet-afgevinkt telt niet',async()=>{
  go('2027-01-05');
  for(const i of [0,1,2,3,4])await click('tk',{id:'A:'+i});
  assert.strictEqual(prog('2027-01-05').done,false,'ronde 1 alleen is niet genoeg');
  for(const i of [0,1,2,3])await click('tk',{id:'A:'+i+':2'});
  assert.strictEqual(prog('2027-01-05').done,false);
  assert.ok(!run('trainCard()').includes('Training voltooid'));
  await click('tk',{id:'A:4:2'});
  assert.strictEqual(prog('2027-01-05').done,true);
  assert.ok(run('trainCard()').includes('Toon')&&!run('trainCard()').includes('Ronde 1'),'kaart klapt dicht bij voltooid');
  await click('ttoggle');assert.ok(run('trainCard()').includes('Training voltooid'));
  go('2027-01-06');await click('tk',{id:'B:0'});
  go('2027-01-05');assert.strictEqual(prog('2027-01-05').ud,10);assert.strictEqual(prog('2027-01-06').ud,1);
  const h=run('trainHistCard()');assert.ok(h.includes('voltooid')&&h.includes('1 van 10'));
  assert.ok(run('vHist()').includes('Krachtvoortgang'));
});
await t('7 gewicht/herhalingen opslaan en progressie herkennen',async()=>{
  go('2027-01-07');await change('press:0:w','12');await change('press:0:r','10');
  assert.strictEqual(run('st.train["2027-01-07"].lg.press[0].w'),12);
  go('2027-01-14');await change('press:0:w','14');await change('press:0:r','8');
  const s=JSON.parse(run('JSON.stringify(exSessions("press"))'));
  assert.strictEqual(s.length,2);
  assert.ok(run('strengthCard()').includes('zwaarder gewicht'));
  go('2027-01-21');assert.ok(run('trainCard()').includes('placeholder="14"'),'vorige waarde als placeholder');
  go('2027-01-21');await change('press:0:w','abc');assert.ok(!run('(st.train["2027-01-21"].lg.press||{})[0]||{}').w);
});
await t('8 bestaande voeding werkt nog',()=>{
  go('2027-01-05');run('addInput("138 144 2")');
  const k=run('dayTot(day()).k');assert.ok(Math.abs(k-198.72)<1e-9);
  assert.ok(run('vToday()').includes('Netto calorieën'));
  run('addInput("ae 200g aardappelen")');run('addInput("50% ae")');
  assert.ok(Math.abs(run('dayTot(day()).k')-198.72-77)<1e-9);
});
await t('9 omtrekken verwijderd',()=>{
  assert.strictEqual(run('typeof measCard'),'undefined');
  assert.ok(!run('vHist()').includes('Omtrekken')&&!run('vToday()').includes('Wekelijkse meting'));
});
console.log(fails?fails+' test(s) mislukt':'Alle trainingstests geslaagd. Opslag na heropenen (IndexedDB) controleer je handmatig in de browser.');
process.exitCode=fails?1:0;
})();