// Run with cargo build --manifest-path src-tauri/Cargo.toml --example test_bridge --no-default-features && node tests/desktop.cjs
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const workup=require('../database/psychiatry/exams.json').resultsByCase;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 const engine=spawn('src-tauri/target/debug/examples/test_bridge',[],{stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:engine.stdout})[Symbol.asyncIterator]();
 const page=await browser.newPage({viewport:{width:1456,height:900},reducedMotion:'reduce'});
 const errors=[];
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}});
 const click=sel=>page.locator(sel).first().click();
 const shot=async name=>{if(process.env.SHOTS)await page.screenshot({animations:'disabled',path:path.join(process.env.SHOTS,name+'.png')})};
 try {
 await page.exposeFunction('rust',async a=>{
 engine.stdin.write(JSON.stringify(a)+'\n');
 const result=JSON.parse((await lines.next()).value);
 if(result.error) throw Error(result.error);
 return result;
 });
 await page.addInitScript(()=>window.__TAURI__={core:{invoke:(cmd,args)=>(cmd==='apply_window'||cmd==='apply_zoom')?Promise.resolve(null):window.rust(args.a)}});
 await page.goto(pathToFileURL(path.resolve('frontend/index.html')).href);
 await page.waitForSelector('#btnCampaign');
 await page.waitForSelector('#loadingOverlay', {state:'hidden'});
 assert(await page.isEnabled('#btnEndless'));
 await shot('home');
 await page.keyboard.press('ArrowDown');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btnEndless');
 await page.keyboard.press('ArrowUp');
 await page.keyboard.press('Enter');
 await page.waitForSelector('[data-diff]');
 assert.equal(await page.locator('[data-diff]:enabled').count(),4);
 for (const difficulty of ['hard','hell']) {
   const option=page.locator('[data-diff="'+difficulty+'"]');
   await option.click();
   assert(await option.evaluate(button=>button.classList.contains('selected')));
 }
 await shot('difficulty');
 await click('[data-diff=easy]');
 await click('#btnDiffNext');
 await page.waitForSelector('[data-dept]');
 assert.equal(await page.locator('[data-dept]:disabled').count(),15);
 assert(await page.isEnabled('[data-dept=psychiatry]'));
 await shot('department');
 await click('#btnDeptNext');
 await click('#btnTutorialDecline');
 await page.waitForSelector('#btnStartShift');
 assert.equal(await page.locator('[data-stage]:disabled').count(),7);
 await shot('briefing');
 await click('#btnStartShift');
 await page.waitForSelector('#hudBottomDock > #btnDoctor:first-child');
 await page.waitForSelector('#loadingOverlay', {state:'hidden'});
 assert.equal(await page.textContent('#hudCoins'),'0');
 for(const [width,height] of [[880,600],[1024,720],[1280,850],[1456,900]]) {
   await page.setViewportSize({width,height});
   await page.waitForTimeout(250);
   const dock=await page.locator('#hudBottomDock').boundingBox();
   const doctor=await page.locator('#btnDoctor').boundingBox();
   const rating=await page.locator('.bottom-rating-bar').boundingBox();
   assert(doctor.x>=dock.x && doctor.x-dock.x<20 && doctor.y>height-120 && doctor.x+doctor.width<=rating.x && dock.x+dock.width<=width);
   await shot('dock-'+width);
 }
 await click('#btnDoctor');
 assert.equal(await page.locator('.doctor-stat').count(),4);
 assert.deepEqual(await page.locator('.doctor-stat > span').allTextContents(),['压力','精力','专注','士气']);
 assert.doesNotMatch(await page.textContent('.doctor-panel'),/越低越好|越高越好/);
 assert(await page.isEnabled('#btnSkills'));
 await click('#btnSkills');
 assert.equal(await page.locator('[data-upgrade]:disabled').count(),3);
 assert.equal(await page.locator('.skill-track i').count(),25);
 await shot('skills');
 await click('#modalClose');
 // Fix the legacy pharmacology fixture; the expanded random pool also contains referral-only cases.
 await page.evaluate(async ()=>{
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=snapshot;
   save.patients=[{...save.patients[0],case:0,slot:'op-01',critical:false,status:'active'}];
   await dispatch({kind:'test_restore',save});
 });
 await click('.slot-cell:not(.empty-slot)');
 assert.equal(await page.locator('.game-shell kbd,[aria-keyshortcuts]').count(),0);
 await page.keyboard.press('w');
 assert.equal(await page.locator('#examConfirm').count(),0);
 await click('#btnPhysicalExam');
 await page.waitForFunction(()=>getSelectedPatient()?.physical);
 await click('#btnExam');
 const [examUid,caseId,hit,miss,expected,beforeExam]=await page.evaluate(()=>{
 const p=getSelectedPatient();
 const c=p.caseData;
 return [p.uid,c.id,c.exams[0].id,'crp',c.exams[0].result,snapshot.now];
 });
 assert.equal(await page.locator('[data-exam-id]:enabled').count(),66);
 await click('[data-exam-id="'+hit+'"]');
 await click('[data-exam-id="'+miss+'"]');
 await click('#examConfirm');
 const examRow = page.locator('[data-examining-patient="'+examUid+'"]');
 await examRow.waitFor();
 assert.equal(await page.evaluate(()=>snapshot.now),beforeExam);
 assert.equal(await page.evaluate(id=>gameState.patients[id].examsDone.length,examUid),0);
 for(let n=0;n<3 && await examRow.count();n++){
   const before=await page.evaluate(()=>snapshot.now);
   await click('#btnStandby30');
   await page.waitForFunction(t=>snapshot.now>t,before);
 }
 await examRow.waitFor({state:'detached'});
 const after=await page.evaluate(id=>gameState.patients[id],examUid);
 assert.equal(after.status,'active');
 assert.deepEqual(Object.fromEntries(after.examsDone.map(e=>[e.id,e.result])),{[hit]:expected,[miss]:workup[caseId][miss]});
 assert(await page.evaluate(()=>snapshot.notices.some(n=>n.includes('检查结果已回'))));
 await page.evaluate(id=>selectPatient(id),examUid);
 assert.equal(await page.textContent('#hudCoins'),'2');
 await shot('game');
 await click('#btnDiag');
 const correctDiagId=await page.evaluate(()=>getSelectedPatient().caseData.correctDiagnosisId);
 await click('.diag-option[data-diag-id="'+correctDiagId+'"]');
 await click('#diagConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.correct===true);
 await click('#btnDrug');
 await page.waitForSelector('#drugSearch');
 assert(await page.locator('#drugCommon [data-drug-choice]').count()>0);
 assert(await page.locator('#drugOther [data-drug-choice]').count()>120);
 const search=page.locator('#drugSearch');
 await shot('pharmacy');
 for (const term of ['舍曲林','左洛复','shequlin','SQL']) {
   await search.fill(term);
   assert(await page.isVisible('[data-drug-choice=sertraline]'));
 }
 await click('[data-drug-choice=sertraline]');
 await click('#drugSelected');
 assert.equal(await page.locator('[data-drug-choice]:visible').count(),1);
 await click('#drugSelected');
 await search.fill('不存在的药品');
 assert(await page.isVisible('#drugEmpty'));
 assert(await page.isEnabled('#drugConfirm'));
 await search.fill('');
 assert.equal(await page.getAttribute('[data-drug-choice=sertraline]','aria-checked'),'true');
 await click('[data-drug-choice=sertraline]');
 assert(await page.isDisabled('#drugConfirm'));
 const plan=await page.evaluate(()=>{const c=getSelectedPatient().caseData;return c.id==='ext_psychiatry_9694f079'?['quetiapine']:c.correctDrugIds});
 for(const id of plan)await click('[data-drug-choice="'+id+'"]');
 await click('#drugConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.outcome==='improved'||getSelectedPatient()?.drugs_confirmed);
 if(await page.evaluate(()=>getSelectedPatient().drugs_confirmed)){
   await click('#btnDevice');
   for(const id of await page.evaluate(()=>getSelectedPatient().caseData.correctDeviceIds)) await click('[data-device-choice="'+id+'"]');
   await click('#devConfirm');
 }
 await page.waitForFunction(()=>getSelectedPatient()?.outcome==='improved');
 const earned=await page.evaluate(()=>snapshot.coins);
 assert([27,32].includes(earned));
 assert.equal(await page.textContent('#hudCoins'),String(earned));
 await shot('reward');
 await click('#btnDoctor');
 assert.equal(await page.locator('.doctor-entry').count(),3);
 assert.match(await page.textContent('.doctor-panel'),/有效用药/);
 await page.waitForSelector('.doctor-panel',{state:'visible'});
 await shot('doctor');
 await page.keyboard.press('Escape');
 await page.reload();
 await click('#btnContinue');
 assert.equal(await page.textContent('#hudCoins'),String(earned));
 await page.keyboard.press('Escape');
 await page.waitForSelector('.modal-backdrop');
 await page.keyboard.press('Escape');
 await page.waitForSelector('.modal-backdrop',{state:'detached'});
 await click('#btnMenuLeave');
 await page.getByText('提前离岗',{exact:true}).click();
 await page.waitForSelector('#btnNextAction');
 assert.match(await page.textContent('.handoff-summary'),new RegExp('本班经济.*[+]'+earned));
 await shot('handoff');
 assert.equal(await page.evaluate(()=>snapshot.unlocked),1);
 // Restore an isolated game with enough coins and a difficult-to-read chart.
 await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'campaign',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   resetPanels();
   save.notices=[];
   save.coins=4800;
   save.patients=[{...save.patients[0],case:0,age:31,slot:'op-01',critical:false,status:'active',name:'田文'}];
   Object.assign(save.doctor,{stress:94,focus:14,energy:80,morale:82});
   Object.assign(save.skills,{insight:4,intuition:4,proficiency:6});
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
 });
 const blocks=async()=>((await page.textContent('.record-text')).match(/■/g)||[]).length;
 const masked=await blocks();
 assert(masked>2);
 assert.match(await page.textContent('#patientHistoryBody'),/■/);
 await shot('focus');
 await click('#btnDoctor');
 await click('#btnSkills');
 await click('[data-upgrade=insight]');
 await page.waitForFunction(()=>snapshot.skills.insight===5);
 assert.equal(await page.textContent('#hudCoins'),'4080');
 await click('[data-upgrade=intuition]');
 await page.waitForFunction(()=>snapshot.skills.intuition===5);
 assert(await page.isDisabled('[data-upgrade=intuition]'));
 await shot('skill-upgrades');
 await click('#modalClose');
 await click('#btnInsight');
 await page.waitForSelector('.insight-notes');
 assert.equal(await page.locator('.insight-notes p').count(),2);
 assert((await blocks())<masked && (await blocks())>0);
 assert(await page.isDisabled('#btnInsight'));
 await shot('insight');
 await click('#btnExam');
 const highlighted=async attr=>page.locator('['+attr+'].intuition-glow').evaluateAll((buttons,key)=>buttons.map(b=>b.getAttribute(key)),attr);
 const examHints=await highlighted('data-exam-id');
 assert.equal(examHints.length,2);
 const recommended=await page.evaluate(()=>getSelectedPatient().caseData.exams.map(e=>e.id));
 assert.equal(examHints.filter(id=>recommended.includes(id)).length,1);
 await shot('intuition-exam');
 await click('#examClose');
 await click('#btnDiag');
 assert.equal(await page.locator('.intuition-glow').count(),0);
 await click('[data-diag-id=anxiety]');
 await click('#diagConfirm');
 await page.waitForFunction(()=>getSelectedPatient().correct);
 await click('#btnDrug');
 const drugHints=await highlighted('data-drug-choice');
 assert.equal(drugHints.length,2);
 assert.equal(drugHints.filter(id=>['sertraline','lorazepam'].includes(id)).length,1);
 assert.equal(await page.locator('.hint-highlight').count(),0);
 await shot('intuition-drug');
 await click('#drugClose');
 await click('#btnDevice');
 assert.equal(await page.locator('.intuition-glow').count(),0);
 await click('#devClose');
 await page.evaluate(()=>dispatch({kind:'physical',i:0}));
 const physical=await page.locator('#narrativeScroll .info-block').filter({hasText:'查体'}).locator('p').first().textContent();
 assert.match(physical,/■/);
 assert.equal(await page.locator('.chart-supplement h4:has-text("本次查体") + p').textContent(),physical);
 await click('#btnDiag');
 await click('[data-diag-id=hyperthyroid]');
 await click('#diagConfirm');
 await page.waitForSelector('#btnRetry');
 assert.match(await page.textContent('.game-over-panel'),/压力达到 100/);
 await shot('stress-failure');
 // A wrong diagnosis shows the actual answer in the discharge notice and handoff review.
 await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'campaign',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   resetPanels();
   save.notices=[];
   save.patients=[{...save.patients[0],case:0,slot:'op-01',critical:false,status:'active'}];
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
 });
 const [wrongId,wrongLabel,answer]=await page.evaluate(()=>{
   const c=getSelectedPatient().caseData;
   const wrong=c.diagnosisOptions.find(d=>d.id==='hyperthyroid');
   return [wrong.id,wrong.label,c.diagnosisOptions.find(d=>d.id===c.correctDiagnosisId).label];
 });
 await click('#btnDiag');
 await click('[data-diag-id="'+wrongId+'"]');
 await click('#diagConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.diagnosisCorrect===false);
 assert.equal(await page.getByText('正确诊断',{exact:true}).count(),0);
 await click('#btnFinishDiagnosis');
 await click('[data-notif-type=finish_diag]');
 const checkDxAnswer=async selector=>{
   const panel=page.locator(selector);
   assert.match(await panel.getByText('你的诊断',{exact:true}).locator('..').textContent(),new RegExp(wrongLabel));
   assert.equal(await panel.getByText('正确诊断',{exact:true}).locator('..').textContent(),'正确诊断'+answer);
 };
 await checkDxAnswer('.modal-body');
 await click('#completenessDetailClose');
 await click('#btnMenuLeave');
 await page.getByText('提前离岗',{exact:true}).click();
 await click('#btnShiftReview');
 await checkDxAnswer('.review-detail');
 await click('#btnReviewBack');
 for (const difficulty of ['hard','hell']) {
   await click('#btnSettleMenu');
   await click('#btnEndless');
   await click('[data-diff="'+difficulty+'"]');
   await click('#btnDiffNext');
   await click('[data-dept=psychiatry]');
   await click('#btnDeptNext');
   if(await page.locator('#btnTutorialDecline').isVisible()) await click('#btnTutorialDecline');
   await click('#btnStartShift');
   await page.waitForSelector('#loadingOverlay',{state:'hidden'});
   await page.waitForFunction(level=>snapshot.phase==='game' && snapshot.difficulty===level,difficulty);
   assert.equal(await page.locator('.slot-cell:not(.empty-slot)').count(),3);
   await click('.slot-cell:not(.empty-slot)');
   await click('#btnDiag');
   assert.equal(await page.locator('.diag-option').count(),5);
   await page.keyboard.press('Escape');
   await click('#btnMenuLeave');
   await page.getByText('提前离岗',{exact:true}).click();
   await page.waitForSelector('#btnSettleMenu');
 }
 for (const index of [92,108,109,1]) {
   await page.evaluate(async index=>{
     const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'endless',level:1});
     const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
     resetPanels();
     save.notices=[];
     save.patients=[{...save.patients[0],case:index,age:index>=108?cases[index].ageRange[0]:index===92?13:76,name:index===92?'林宇':index===108?'新病例测试':'黄祥',critical:false,slot:'op-01',status:'active'}];
     await dispatch({kind:'test_restore',save});
     selectPatient('0');
   },index);
   assert.equal(await page.locator('#patientHistoryBody').getByText('知情人访谈（虚构补充）').count(),0);
   await click('#btnInterview');
   await page.locator('#patientHistoryBody').getByText('知情人访谈（虚构补充）').waitFor();
   assert.equal(await page.locator('#btnInterview').count(),0);
   const choice=await page.evaluate(async index=>{
     const c=getSelectedPatient().caseData;
     await dispatch({kind:'diagnosis',i:0,choices:[c.correctDiagnosisId]});
     if(index!==1) return c.carePlan.find(o=>o.correct).id;
     await dispatch({kind:'drug',i:0,choices:c.correctDrugIds});
     await dispatch({kind:'device',i:0,choices:c.correctDeviceIds});
     await dispatch({kind:'admit',i:0});
     await dispatch({kind:'exam',i:0,choices:['cmp','glu']});
     await dispatch({kind:'standby',minutes:30});
     selectPatient('0');
     return c.reassessment.options.find(o=>o.points===10).id;
   },index);
   if(index===109){
     assert(await page.isDisabled('#btnDrug'));
     await click('#btnPhysicalExam');
     await page.waitForFunction(()=>getSelectedPatient().physical);
     await click('#btnDrug');
     await click('#drugCommon [data-drug-choice=methylphenidate]');
     await click('#drugCommon [data-drug-choice=atomoxetine]');
     assert.equal(await page.locator('[data-drug-choice][aria-checked=true]').count(),1);
     await click('#drugConfirm');
     await page.waitForFunction(()=>getSelectedPatient().treatmentTier==='secondary');
     assert.equal(await page.evaluate(()=>getSelectedPatient().settledScore),35);
     continue;
   }
   assert.equal(await page.locator('#patientHistoryBody').getByText('旧病历辅助检查记录').count(),0);
   await click('#btnCareJump');
   assert(await page.locator('#careDetails').evaluate(el=>el.getBoundingClientRect().top < window.innerHeight));
   await shot(index===92?'care':'reassessment');
   const form=index!==1?'#careForm':'#reassessForm';
   await page.locator(form+' input[value="'+choice+'"]').check();
   await click(form+' button');
   if(index!==1) {
     await page.waitForFunction(()=>getSelectedPatient().outcome==='improved');
     assert.equal(await page.locator('#careForm').count(),0);
     assert.match(await page.locator('#narrativeScroll').innerText(),/已完成评估转介/);
     await click('#btnMenuLeave');
     await page.getByText('提前离岗',{exact:true}).click();
     await click('#btnShiftReview');
     const chart=page.locator('#reviewPatientChart');
     if(index===92) assert.match(await chart.getByText('旧病历辅助检查记录',{exact:true}).locator('..').textContent(),/IQ 60/);
     if(index===108) await chart.getByText('精神状态检查',{exact:true}).waitFor();
     assert.match(await chart.innerText(),/知情人访谈/);
   } else {
     await page.waitForSelector('[data-reassessment-result]');
     assert.match(await page.locator('[data-reassessment-result]').innerText(),/10 \/ 10/);
   }
 }
 // The fictional case displays completed baseline checks, but reveals the authored continuation only in review.
 await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'endless',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   resetPanels();
   save.notices=[];
   const i=cases.findIndex(c=>c.id==='psy_acute_toxic_delirium_huang');
   save.patients=[{...save.patients[0],case:i,age:17,name:'黄春风',critical:false,slot:'op-01',status:'active'}];
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
 });
 const history=page.locator('#patientHistoryBody');
 assert.match(await history.getByText('到院已完成检查',{exact:true}).locator('..').textContent(),/6\.4 mmol/);
 assert.equal(await history.getByText('急诊病程续记（预设剧情）',{exact:true}).count(),0);
 const answerTitle='参考答案与解析';
 assert.equal(await page.getByText(answerTitle,{exact:true}).count(),0);
 assert.equal(await page.locator('#btnWardPlan').count(),0);
 await page.evaluate(async ()=>{
   const c=getSelectedPatient().caseData;
   await dispatch({kind:'diagnosis',i:0,choices:[c.correctDiagnosisId]});
   await dispatch({kind:'device',i:0,choices:c.correctDeviceIds});
   await dispatch({kind:'admit',i:0});
   await dispatch({kind:'exam',i:0,choices:['renal','abg']});
   await dispatch({kind:'standby',minutes:30});
   selectPatient('0');
 });
 await click('#btnWardPlan');
 assert.match(await page.locator('#wardPlanForm').innerText(),/持续重度酸中毒/);
 for(const id of ['lorazepam_iv','icu','renal_support']) {
   await page.locator('#wardPlanForm input[value="'+id+'"]').check();
 }
 await click('#wardPlanConfirm');
 await page.waitForSelector('[data-ward-plan-result]');
 assert.match(await page.locator('[data-ward-plan-result]').innerText(),/8 \/ 10.*10 \/ 10/);
 assert.equal(await page.locator('#btnWardPlan').count(),0);
 await click('#btnDischarge');
 await click('[data-notif-type=finish_diag]');
 await page.locator('.modal-body').getByText(answerTitle,{exact:true}).click();
 assert.match(await page.locator('.modal-body .completeness-list').last().innerText(),/43 \/ 45/);
 assert.match(await page.locator('.modal-body .case-answer').innerText(),/意识.*阵挛.*不计首诊分/s);
 await click('#completenessDetailClose');
 await click('#btnMenuLeave');
 await page.getByText('提前离岗',{exact:true}).click();
 await click('#btnShiftReview');
 const followup=page.locator('#reviewPatientChart').getByText('急诊病程续记（预设剧情）',{exact:true});
 assert.match(await followup.locator('..').textContent(),/酸中毒.*不代表已清除可疑毒物/);
 const reviewAnswer=page.locator('#reviewPatientChart').getByText(answerTitle,{exact:true});
 await reviewAnswer.click();
 assert.match(await page.locator('#reviewPatientChart .case-answer').innerText(),/血糖.*酸中毒/s);
 assert.deepEqual(errors,[]);
 console.log('PASS desktop UI + Rust engine');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-600));await shot('failure');throw e}
 finally{engine.kill();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
