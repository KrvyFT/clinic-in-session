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
 const signature = body=>page.locator(body).getByRole('heading',{name:'医师签名',exact:true}).locator('..').locator('p').innerText();
 const doctorPool=['沈闻笙','许以宁','周叙白','顾知微','陆清禾','林予川','叶听澜','程映竹','温叙言','梁见秋'];
 const signedBy=await signature('#patientHistoryBody');
 const chartFootnote=page.locator('#patientHistoryBody > .chart-footnote:last-child');
 assert(await chartFootnote.isVisible());
 assert.match(await chartFootnote.innerText(),/不作为诊疗建议/);
 assert.equal(await chartFootnote.locator('summary, details').count(),0);
 assert(await chartFootnote.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)<14));

 assert(doctorPool.includes(signedBy), `unexpected signature: ${signedBy}`);
 await click('#patientHistoryBody [data-chart-type=admission]');
 assert.equal(await signature('#patientHistoryBody'),signedBy);
 await click('#btnFullChart');
 assert.equal(await signature('#patientHistoryBody'),signedBy);
 assert.deepEqual(await page.locator('#patientActionButtons > button').evaluateAll(buttons=>buttons.map(b=>b.id)),
   ['btnExam','btnDiag','btnDrug','btnDevice','btnConsult','btnSurgery','btnFullChart','btnTransfer',
    'btnCareJump','btnReassessment','btnFinishDiagnosis']);
 assert(await page.isEnabled('#btnCareJump'));
 assert(await page.isEnabled('#btnReassessment'));
 assert.equal(await page.locator('.game-shell kbd,[aria-keyshortcuts]').count(),0);
 await page.keyboard.press('w');
 assert.equal(await page.locator('#examConfirm').count(),0);
 const chartButtonLook=await page.evaluate(()=>['btnInterview','btnPhysicalExam'].map(id=>{
   const b=document.getElementById(id);
   const css=getComputedStyle(b);
   return ['backgroundColor','boxShadow','color','fontSize','padding','borderRadius'].map(key=>css[key]);
 }));
 assert.deepEqual(chartButtonLook[1],chartButtonLook[0]);
 assert.equal(await page.locator('#btnPhysicalExam .pending-pointer-tag').count(),0);
 const assertChartRow=async()=>{
   const [interview,physical]=await Promise.all(['#btnInterview','#btnPhysicalExam'].map(sel=>page.locator(sel).boundingBox()));
   assert(interview && physical);
   assert(Math.abs(interview.y-physical.y) < 2);
   assert(interview.x+interview.width<=physical.x);
   assert.equal(interview.height,physical.height);
 };
 await assertChartRow();
 await shot('chart-actions');
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>selectPatient('0'));
 await assertChartRow();
 await shot('chart-actions-mobile');
 await page.setViewportSize({width:1456,height:900});
 await page.evaluate(()=>selectPatient('0'));
 await click('#btnPhysicalExam');
 await page.waitForFunction(()=>getSelectedPatient()?.physical);
 assert.equal(await page.locator('.chart-actions #btnPhysicalExam').count(),0);
 assert.equal(await page.locator('.chart-actions #btnInterview').count(),1);
 assert.equal(await page.locator('#narrativeScroll > .info-block').getByRole('heading',{name:'查体',exact:true}).count(),1);
 await click('#btnExam');
 const [examUid,caseId,hit,miss,expected,beforeExam]=await page.evaluate(()=>{
 const p=getSelectedPatient();
 const c=p.caseData;
 return [p.uid,c.id,c.exams[0].id,'crp',c.exams[0].result,snapshot.now];
 });
 assert.equal(await page.locator('[data-exam-id]:enabled').count(),74);
 const scales=page.locator('.exam-group').filter({has:page.getByRole('heading',{name:'精神科常用量表与专项检查',exact:true})});
 assert.equal(await scales.locator('[data-exam-id]').count(),8);
 assert.match(await page.locator('.exam-policy-note').filter({hasText:'量表不占额外排查额度'}).innerText(),/量表不占额外排查额度/);
 const scalePolicy=await page.evaluate(()=>getSelectedPatient().options.exam
   .filter(e=>['phq9','gad7','panss','ymrs','ybocs','mmse_moca','psg','tdm_lithium_valproate'].includes(e.id)));
 assert.equal(scalePolicy.filter(e=>e.standardizedScale && !e.countsAsWorkup).length,6);
 assert.equal(scalePolicy.filter(e=>!e.standardizedScale && e.countsAsWorkup).length,2);

 await page.locator('#examSearch').fill('PANSS');
 assert(await scales.locator('[data-exam-id=panss]').isVisible());
 await page.locator('#examSearch').fill('');
 await click('[data-exam-id="'+hit+'"]');
 await click('[data-exam-id="'+miss+'"]');
 await click('#examConfirm');
 const examRow = page.locator('[data-examining-patient="'+examUid+'"]');
 await examRow.waitFor();
 assert.equal(await examRow.locator('xpath=ancestor::section/..').getAttribute('id'),'patientWorkbench');
 // Stress the layout without altering the engine or the saved shift.
 await page.evaluate(id=>{
   const original=gameState.patients;
   const exam=original.find(p=>p.uid===id);
   window.examLayoutFixture={original,selected:gameState.selectedPatientId,exam};
   gameState.patients=[{...exam,uid:'layout-active',status:'active',slotKey:'op-01'}];
   gameState.selectedPatientId='layout-active';
   renderGameHUD();
 },examUid);
 const bedBounds=await page.locator('.right-slots .slot-cell').first().boundingBox();
 const queue=page.locator('#examiningPatientList');
 const emptyHeight=await queue.evaluate(list=>list.clientHeight);
 assert(await queue.getByText('暂无检查中的患者').isVisible());
 for(const count of [1,3,4,5,16]){
   await page.evaluate(n=>{
     const {exam}=window.examLayoutFixture;
     gameState.patients.splice(1,Infinity,...Array.from({length:n},(_,i)=>({...exam,uid:'layout-exam-'+i})));
     renderGameHUD();
   },count);
   assert.equal(await queue.locator('[data-examining-patient]').count(),count);
   const [height,overflow]=await queue.evaluate(list=>[list.clientHeight,list.scrollHeight>list.clientHeight]);
   assert.equal(height,emptyHeight);
   assert.equal(overflow,count>4);
 }
 assert.deepEqual(await page.locator('.right-slots .slot-cell').first().boundingBox(),bedBounds);
 for (const [width,height] of [[1650,1000],[1456,900],[1280,850],[390,844]]) {
   await page.setViewportSize({width,height});
   const host=width>=1024 ? '#patientWorkbench > #examiningPatients' : '.right-slots + #examiningPatients';
   await page.locator(host).waitFor();
   const layout=await queue.evaluate(list=>{
     const box=list.getBoundingClientRect();
     const actions=document.querySelector('.workbench-controls').getBoundingClientRect();
     const panel=document.querySelector('#patientWorkbench').getBoundingClientRect();
     return {afterActions:box.top>=actions.bottom,docked:Math.abs(panel.bottom-box.bottom)<30,overflow:list.scrollHeight>list.clientHeight};
   });
   assert(layout.overflow);
   if(width>=1024) assert(layout.afterActions);
   if(width>=1440) assert(layout.docked);
 }
 await page.setViewportSize({width:1456,height:900});
 await page.locator('#patientWorkbench > #examiningPatients').waitFor();
 await page.setViewportSize({width:1680,height:1000});
 for (const zoom of [0.8,1.15]) {
   await page.evaluate(scale=>document.documentElement.style.zoom=String(scale),zoom);
   const placement=await queue.evaluate(list=>{
     const box=list.getBoundingClientRect();
     const actions=document.querySelector('.workbench-controls').getBoundingClientRect();
     const panel=document.querySelector('#patientWorkbench').getBoundingClientRect();
     return [box.top>=actions.bottom,Math.abs(panel.bottom-box.bottom)<35,list.scrollHeight>list.clientHeight];
   });
   assert.deepEqual(placement,[true,true,true]);
 }
 await page.evaluate(()=>document.documentElement.style.zoom='');
 await page.setViewportSize({width:1456,height:900});
 await queue.hover();
 const outerBefore=await page.locator('#patientWorkbench').evaluate(el=>el.scrollTop);
 await page.mouse.wheel(0,100);
 await page.waitForFunction(()=>document.getElementById('examiningPatientList').scrollTop>0);
 const queueBefore=await queue.evaluate(el=>el.scrollTop);
 await page.evaluate(()=>renderGameHUD());
 assert.equal(await queue.evaluate(el=>el.scrollTop),queueBefore);
 assert.equal(await page.locator('#patientWorkbench').evaluate(el=>el.scrollTop),outerBefore);
 await page.evaluate(()=>{
   const {original,selected}=window.examLayoutFixture;
   gameState.patients=original;
   gameState.selectedPatientId=selected;
   delete window.examLayoutFixture;
   renderGameHUD();
 });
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
 for (const index of [92,108,109,1,217]) {
   await page.evaluate(async index=>{
     const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'endless',level:1});
     const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
     resetPanels();
     save.notices=[];
     save.patients=[{...save.patients[0],case:index,age:index>=108?cases[index].ageRange[0]:index===92?13:76,name:index===92?'林宇':index===108?'新病例测试':'黄祥',critical:false,slot:'op-01',status:'active'}];
     await dispatch({kind:'test_restore',save});
     selectPatient('0');
   },index);
   if(index===1) {
     await click('#btnReassessment');
     assert.match(await page.locator('.reassessment-panel .modal-body').innerText(),/待完成：.*收治入院/);
     assert.equal(await page.locator('#reassessForm').count(),0);
     await page.keyboard.press('Escape');
     await page.locator('.reassessment-panel').waitFor({state:'detached'});
   }
   if(index===217) {
     await click('#btnCareJump');
     assert.equal(await page.locator('#careForm input').count(),3);
     assert(await page.isDisabled('#careConfirm'));
     await click('#careCancel');
     assert.equal(await page.evaluate(()=>getSelectedPatient().interviewed),false);
   }
   assert.equal(await page.locator('#patientHistoryBody').getByText('知情人访谈').count(),0);
   await click('#btnInterview');
   await page.locator('#patientHistoryBody').getByText('知情人访谈',{exact:true}).waitFor();
   assert.doesNotMatch(await page.locator('#patientHistoryBody').innerText(),/虚构补充|本人同意/);
   if(index===217) assert.match(await page.locator('#narrativeScroll').innerText(),/室友：/);
   assert.equal(await page.locator('#btnInterview').count(),0);
   const choice=await page.evaluate(async index=>{
     const c=getSelectedPatient().caseData;
     if(index!==217) await dispatch({kind:'diagnosis',i:0,choices:[c.correctDiagnosisId]});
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
     await click('[data-drug-choice=atomoxetine]');
     assert.equal(await page.locator('[data-drug-choice][aria-checked=true]').count(),1);
     await click('#drugConfirm');
     await page.waitForFunction(()=>getSelectedPatient().treatmentTier==='secondary');
     assert.equal(await page.evaluate(()=>getSelectedPatient().settledScore),35);
     continue;
   }
   assert.equal(await page.locator('#patientHistoryBody').getByText('旧病历辅助检查记录').count(),0);
   if(index!==1) {
     await click('#btnCareJump');
     assert(await page.locator('.care-referral-panel').isVisible());
     assert.equal(await page.locator('#narrativeScroll #careForm').count(),0);
     await shot('care');
     await page.locator('#careForm input[value="'+choice+'"]').check();
     await click('#careConfirm');
     await page.waitForFunction(()=>getSelectedPatient().outcome==='improved');
     if(index===217) assert.equal(await page.evaluate(()=>getSelectedPatient().diagnosisId),'');
     assert(await page.isDisabled('#btnCareJump'));
     assert.equal(await page.locator('#btnTransfer + #btnCareJump + #btnReassessment').count(),1);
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
     assert.equal(await page.locator('#narrativeScroll #reassessForm').count(),0);
     assert.equal(await page.locator('#btnReassessment + #btnDischarge').count(),1);
     const button=page.getByRole('button',{name:/^留观复评/});
     await button.click();
     await page.getByRole('heading',{name:'留观复评 · 黄祥'}).waitFor();
     assert.doesNotMatch(await page.locator('.reassessment-panel').innerText(),/虚构情境/);
     assert(await page.isDisabled('#reassessConfirm'));
     await page.locator('#reassessForm input').first().check();
     await page.locator('#reassessForm input').last().check();
     assert.equal(await page.locator('#reassessForm input:checked').count(),1);
     await click('#reassessCancel');
     assert.equal(await page.evaluate(()=>getSelectedPatient().reassessment_result ?? null),null);
     await button.click();
     await shot('reassessment');
     assert(await page.isDisabled('#reassessConfirm'));
     await page.locator('#reassessForm input[value="'+choice+'"]').check();
     await click('#reassessConfirm');
     await page.waitForFunction(()=>getSelectedPatient().reassessment_result?.points===10);
     assert.equal(await page.locator('#narrativeScroll [data-reassessment-result]').count(),0);
     await button.click();
     assert.match(await page.locator('[data-reassessment-result]').innerText(),/10 \/ 10/);
     assert.equal(await page.locator('#reassessConfirm').count(),0);
     await click('#modalClose');
   }
 }
 // Newly imported single-choice routes require no added review; drug + devices settle only together.
 for (const id of ['exp_psy_waiting_for_brunch','exp_psy_acute_serotonin_clonus']) {
   const [drug,devices]=await page.evaluate(async id=>{
     const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'endless',level:1});
     const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
     const index=cases.findIndex(c=>c.id===id);
     const chosen=cases[index];
     resetPanels(); save.notices=[];
     save.patients=[{...save.patients[0],case:index,age:chosen.ageRange[0],name:'导入方案测试',critical:false,slot:'op-01',status:'active'}];
     await dispatch({kind:'test_restore',save});
     selectPatient('0');
     await dispatch({kind:'diagnosis',i:0,choices:[chosen.correctDiagnosisId]});
     return [chosen.correctDrugIds[0],chosen.correctDeviceIds];
   },id);
   assert(await page.isEnabled('#btnDrug'));
   assert.equal(await page.evaluate(()=>getSelectedPatient().options.treatment.selectionMode),'single');
   await click('#btnDrug');
   await click('[data-drug-choice="'+drug+'"]');
   await click('#drugConfirm');
   if(devices.length) {
     await page.waitForFunction(()=>getSelectedPatient()?.drugsConfirmed);
     assert.notEqual(await page.evaluate(()=>getSelectedPatient().outcome),'improved');
     await click('#btnDevice');
     for(const dev of devices) await click('[data-device-choice="'+dev+'"]');
     await click('#devConfirm');
   }
   await page.waitForFunction(()=>getSelectedPatient()?.outcome==='improved');
   assert.equal(await page.evaluate(()=>getSelectedPatient().settledScore),45);
 }
 // The screenshot's delirium case must not be ready for discharge after monitoring alone.
 await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'normal',mode:'endless',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   resetPanels();
   save.notices=[];
   const i=cases.findIndex(c=>c.id==='exp_psy_acute_delirium_hearing');
   save.patients=[{...save.patients[0],case:i,age:83,name:'韩彤',critical:true,countdown:70,needs_admission:true,admitted:false,slot:'op-01',status:'active'}];
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
   await dispatch({kind:'diagnosis',i:0,choices:[cases[i].correctDiagnosisId]});
 });
 await click('#btnExam');
 await click('[data-exam-id=spo2]');
 await click('#examConfirm');
 await page.locator('[data-examining-patient="0"]').waitFor();
 await click('#btnStandby15');
 await page.waitForFunction(()=>gameState.patients[0]?.status==='active');
 assert.equal(await page.evaluate(()=>gameState.patients[0].slotKey),'op-01');
 assert.equal(await page.evaluate(()=>snapshot.patients[0].admitted),false);
 await page.evaluate(()=>selectPatient('0'));
 await click('#btnTransfer');
 await click('[data-modal-action="收治入院"]');
 await page.waitForFunction(()=>getSelectedPatient()?.slotKey==='wd-01');
 await click('#btnDevice');
 for(const id of ['pulse_oximeter','monitor_multi']) await click('[data-device-choice="'+id+'"]');
 await click('#devConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.treatmentTier==='monitoring');
 assert.match(await page.locator('#narrativeScroll').innerText(),/已完成监护稳定，仍需评估转介/);
 assert.doesNotMatch(await page.locator('#btnDischarge').innerText(),/可办理出院/);
 await click('#btnInterview');
 await page.waitForFunction(()=>getSelectedPatient()?.interviewed);
 await click('#btnCareJump');
 await page.locator('#careForm input[value="assessment"]').check();
 await click('#careConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.treatmentTier==='referral');
 assert.equal(await page.evaluate(()=>getSelectedPatient().settledScore),45);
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
 await click('#btnDiag');
 const diagnosisChoices=await page.locator('.diag-option').allTextContents();
 assert(diagnosisChoices.some(label=>/5-羟色胺综合征|高血压脑病/.test(label)));
 assert(diagnosisChoices.every(label=>!/待排|尚不足以单独确诊/.test(label)));
 await click('#diagClose');
 const history=page.locator('#patientHistoryBody');
 assert.match(await history.getByText('到院已完成检查',{exact:true}).locator('..').textContent(),/6\.4 mmol/);
 assert.equal(await history.getByText('急诊病程续记',{exact:true}).count(),0);
 const answerTitle='参考答案与解析';
 assert.equal(await page.getByText(answerTitle,{exact:true}).count(),0);
 assert.equal(await page.locator('#btnWardPlan + #btnFinishDiagnosis').count(),1);
 await click('#btnWardPlan');
 assert.match(await page.locator('#wardPlanForm').innerText(),/等待血气分析回报/);
 assert.equal(await page.locator('#wardPlanConfirm').count(),0);
 await click('#wardPlanCancel');
 await page.evaluate(async ()=>{
   const p=getSelectedPatient();
   const wrong=p.options.diagnosis.find(o=>o.id!==p.caseData.correctDiagnosisId);
   await dispatch({kind:'diagnosis',i:0,choices:[wrong.id]});
 });
 await click('#btnWardPlan');
 assert.equal(await page.locator('#wardPlanForm [role=checkbox]').count(),10);
 assert.doesNotMatch(await page.locator('#wardPlanForm').innerText(),/持续重度酸中毒/);
 await click('[data-ward-choice=diazepam_iv]');
 await click('#wardPlanConfirm');
 await page.waitForFunction(()=>snapshot.notices.some(n=>JSON.stringify(n).includes('本次不计分')));
 assert.equal(await page.locator('[data-ward-plan-result]').count(),0);
 await page.evaluate(async ()=>{
   const c=getSelectedPatient().caseData;
   await dispatch({kind:'diagnosis',i:0,choices:[c.correctDiagnosisId]});
   await dispatch({kind:'device',i:0,choices:c.correctDeviceIds});
   await dispatch({kind:'admit',i:0});
   await dispatch({kind:'exam',i:0,choices:['renal','abg']});
   await dispatch({kind:'standby',minutes:30});
   selectPatient('0');
 });
 assert.equal(await page.evaluate(()=>getSelectedPatient().outcome),'partial');
 for(const id of ['#btnDrug','#btnDevice','#btnConsult']) assert(await page.isEnabled(id));
 await click('#btnDrug');
 assert(await page.locator('[data-drug-choice=sertraline]').isVisible());
 await click('#drugClose');
 await click('#btnConsult');
 assert(await page.locator('[data-dept-id=nephrology]').isVisible());
 await click('#consultClose');
 await click('#btnWardPlan');
 assert.match(await page.locator('#wardPlanForm').innerText(),/持续重度酸中毒/);
 await click('[data-ward-choice=icu]');
 await click('#wardPlanConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.options.wardPlan.until > snapshot.now);
 assert(await page.isDisabled('#btnDischarge'));
 assert.match(await page.locator('#narrativeScroll').innerText(),/留观处置中/);
 await click('#btnStandby30');
 await page.waitForFunction(()=>getSelectedPatient()?.ward_plan_result?.care===5);
 assert.match(await page.locator('#btnWardPlan').innerText(),/留观处置/);
 assert.doesNotMatch(await page.locator('#btnWardPlan').innerText(),/已完成/);
 assert.doesNotMatch(await page.locator('#btnDischarge').innerText(),/可办理出院/);
 await click('#btnWardPlan');
 assert.equal(await page.locator('[data-ward-choice=icu]').getAttribute('aria-checked'),'true');
 const opts=page.locator('#wardPlanForm [role=checkbox]');
 assert.equal(await opts.count(),10);
 const first=page.locator('[data-ward-choice=lorazepam_iv]');
 assert.match(await first.innerText(),/^劳拉西泮注射液\s+10 分钟$/);
 await first.focus();
 await page.keyboard.press('Space');
 assert.equal(await first.getAttribute('aria-checked'),'true');
 await click('[data-ward-choice=renal_support]');
 assert.equal(await page.locator('#wardPlanConfirm .confirm-count-badge').innerText(),'3');
 await shot('ward-plan');
 assert.equal(await page.locator('#btnCareJump + #btnWardPlan').count(),1);
 const beforeWard=await page.evaluate(()=>snapshot.now);
 await click('#wardPlanConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.options.wardPlan.until > snapshot.now);
 assert.equal(await page.evaluate(()=>snapshot.now),beforeWard);
 assert.equal(await page.evaluate(()=>getSelectedPatient().options.wardPlan.until-snapshot.now),60);
 assert.equal(await page.evaluate(()=>getSelectedPatient().slotKey),'wd-01');
 assert(await page.isDisabled('#btnTransfer'));
 assert(await page.isDisabled('#btnDischarge'));
 for (let n=0;n<4 && !(await page.evaluate(()=>getSelectedPatient()?.options.wardPlan.complete));n++) {
   const now=await page.evaluate(()=>snapshot.now);
   await click('#btnStandby30');
   await page.waitForFunction(t=>snapshot.now>t,now);
 }
 await page.waitForFunction(()=>getSelectedPatient()?.options.wardPlan.complete);
 assert.match(await page.locator('[data-ward-plan-result]').innerText(),/8 \/ 10.*10 \/ 10/);
 assert.equal(await page.locator('#btnWardPlan + #btnDischarge').count(),1);
 await click('#btnWardPlan');
 assert.match(await page.locator('.modal-body [data-ward-plan-result]').innerText(),/8 \/ 10.*10 \/ 10/);
 assert.equal(await page.locator('#wardPlanConfirm').count(),0);
 await click('#modalClose');
 await click('#btnDischarge');
 await click('[data-notif-type=finish_diag]');
 const receiptPanel=page.locator('.completeness-panel');
 assert(await receiptPanel.isVisible());
 assert.equal(await receiptPanel.getByRole('heading',{name:'结诊结算',exact:true}).count(),1);
 assert.equal(await receiptPanel.locator('.diagnosis-comparison .review-kv').count(),2);
 assert.equal(await receiptPanel.locator('details.case-answer').evaluate(node=>node.open),false);
 assert.match(await receiptPanel.locator('.completeness-summary').innerText(),/项目合计 88\/90 · 折合 98\/100/);
 assert.equal(await receiptPanel.locator('.completeness-row').count(),3);
 assert.doesNotMatch(await receiptPanel.locator('.completeness-list').innerText(),/体格检查|知情人访谈/);
 await shot('case-receipt');
 await page.locator('.modal-body').getByText(answerTitle,{exact:true}).click();
 assert.match(await page.locator('.modal-body .completeness-list').last().innerText(),/43 \/ 45/);
 assert.match(await page.locator('.modal-body .case-answer').innerText(),/意识.*阵挛.*不计首诊分/s);
 await click('#completenessDetailClose');
 await click('#btnMenuLeave');
 await page.getByText('提前离岗',{exact:true}).click();
 await click('#btnShiftReview');
 const followup=page.locator('#reviewPatientChart').getByText('急诊病程续记',{exact:true});
 assert.match(await followup.locator('..').textContent(),/酸中毒.*不代表已清除可疑毒物/);
 const reviewAnswer=page.locator('#reviewPatientChart').getByText(answerTitle,{exact:true});
 await reviewAnswer.click();
 assert.match(await page.locator('#reviewPatientChart .case-answer').innerText(),/血糖.*酸中毒/s);
 const reviewFootnote=page.locator('#reviewPatientChart > .chart-footnote:last-child');
 assert.match(await reviewFootnote.innerText(),/不作为诊疗建议/);
 assert.equal(await page.locator('#reviewPatientChart summary').filter({hasText:'资料来源'}).count(),0);
 const subtypeId=await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'easy',mode:'endless',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   const index=cases.findIndex(c=>c.diagnosisOptions.some(o=>o.label==='特定恐惧症（情境型）'));
   const id=cases[index].diagnosisOptions.find(o=>o.label==='特定恐惧症（情境型）').id;
   resetPanels();
   save.notices=[];
   save.patients=[{...save.patients[0],case:index,age:cases[index].ageRange[0],critical:false,slot:'op-01',status:'active'}];
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
   return id;
 });
 await click('#btnDiag');
 const subtype=page.locator('.diag-option[data-diag-id="'+subtypeId+'"]');
 assert.match(await subtype.innerText(),/特定恐惧症/);
 assert.doesNotMatch(await subtype.innerText(),/情境型/);
 await subtype.click();
 await click('#diagConfirm');
 await page.waitForFunction(id=>getSelectedPatient()?.diagnosisId===id,subtypeId);
 assert.doesNotMatch(await page.locator('#narrativeScroll').innerText(),/情境型/);
 const doctors=await page.evaluate(()=>{
   const box=document.createElement('div');
   const p=getSelectedPatient();
   return snapshot.cases.map((caseData,index)=>{
     renderPatientChart({...p,case:index,caseData},box,'outpatient');
     const heading=[...box.querySelectorAll('h3')].find(node=>node.textContent==='医师签名');
     return heading?.nextElementSibling?.textContent;
   });
 });
 assert.deepEqual([...new Set(doctors)].sort(),doctorPool.slice().sort());
 await page.evaluate(async ()=>{
   const state=await window.rust({kind:'start',department:'psychiatry',difficulty:'easy',mode:'endless',level:1});
   const {cases,options,checks,departments,drugs,devices,surgeries,abbreviations,...save}=state;
   resetPanels();
   save.coins=24;
   save.notices=[];
   save.patients=[{...save.patients[0],case:0,age:25,critical:false,slot:'op-01',status:'active'}];
   await dispatch({kind:'test_restore',save});
   selectPatient('0');
 });
 const penaltyStart=await page.evaluate(()=>[snapshot.coins,snapshot.stats.completeness_score,snapshot.doctor.stress,snapshot.now]);
 await click('#btnCareJump');
 await click('#careCancel');
 assert.deepEqual(await page.evaluate(()=>[snapshot.coins,snapshot.stats.completeness_score,snapshot.doctor.stress,snapshot.now]),penaltyStart);
 for (const [n,button,id,confirm] of [
   [1,'#btnCareJump','unplanned_referral','#careConfirm'],
   [2,'#btnReassessment','unplanned_observation','#reassessConfirm']
 ]) {
   await click(button);
   await page.locator('input[value="'+id+'"]').check();
   await click(confirm);
   await page.waitForFunction(({base,n})=>snapshot.stats.completeness_score===base-25*n,{base:penaltyStart[1],n});
   assert.equal(await page.textContent('#hudCoins'),String(penaltyStart[0]-12*n));
   assert.equal(await page.evaluate(()=>snapshot.doctor.stress),penaltyStart[2]+10*n);
   assert.equal(await page.evaluate(()=>getSelectedPatient().slotKey),'op-01');
 }
 assert.deepEqual(errors,[]);
 console.log('PASS desktop UI + Rust engine');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-600));await shot('failure');throw e}
 finally{engine.kill();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
