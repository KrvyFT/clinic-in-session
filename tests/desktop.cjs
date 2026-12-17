// Run with cargo build --example test_bridge --no-default-features && node tests/desktop.cjs
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {createInterface}=require('node:readline');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 const engine=spawn('target/debug/examples/test_bridge',[],{stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:engine.stdout})[Symbol.asyncIterator]();
 const page=await browser.newPage({viewport:{width:1456,height:900},reducedMotion:'reduce'});
 const errors=[];
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
 page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}});
 const click=sel=>page.locator(sel).first().click();
 const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})};
 try {
 await page.exposeFunction('rust',async a=>{
 engine.stdin.write(JSON.stringify(a)+'\n');
 const result=JSON.parse((await lines.next()).value);
 if(result.error) throw Error(result.error);
 return result;
 });
 await page.addInitScript(()=>window.__TAURI__={core:{invoke:(_,args)=>window.rust(args.a)}});
 await page.goto(pathToFileURL(path.resolve('frontend/index.html')).href);
 await page.waitForSelector('#btnCampaign');
 assert(await page.isDisabled('#btnEndless'));
 await shot('home');
 await click('#btnCampaign');
 await page.waitForSelector('[data-diff]');
 assert.equal(await page.locator('[data-diff]:disabled').count(),2);
 await shot('difficulty');
 await click('[data-diff=easy]');
 await click('#btnDiffNext');
 await page.waitForSelector('[data-dept]');
 assert.equal(await page.locator('[data-dept]:disabled').count(),15);
 assert(await page.isEnabled('[data-dept=psychiatry]'));
 await shot('department');
 await click('#btnDeptNext');
 await click('#btnTutorialDecline');
 await click('#btnStartShift');
 await click('.slot-cell:not(.empty-slot)');
 await click('#btnPhysicalExam');
 await page.waitForFunction(()=>getSelectedPatient()?.physical);
 await click('#btnExam');
 const [hit,miss,expected]=await page.evaluate(()=>{
 const c=getSelectedPatient().caseData;
 return [c.exams[0].id,snapshot.checks.find(e=>!c.exams.some(x=>x.id===e.id)&&e.id.startsWith('psych_'))?.id||snapshot.checks.find(e=>!c.exams.some(x=>x.id===e.id)).id,c.exams[0].result];
 });
 assert.equal(await page.locator('[data-exam-id]:enabled').count(),27);
 await click('[data-exam-id="'+hit+'"]');
 await click('[data-exam-id="'+miss+'"]');
 await click('#examConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.examsDone.length===2);
 assert.deepEqual(await page.evaluate(()=>getSelectedPatient().examsDone.map(e=>e.result)),[expected,'未见异常']);
 await shot('game');
 await click('#btnDiag');
 await click('.diag-option');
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
 for(const id of await page.evaluate(()=>getSelectedPatient().caseData.correctDrugIds))await click('[data-drug-choice="'+id+'"]');
 await click('#drugConfirm');
 await page.waitForFunction(()=>getSelectedPatient()?.outcome==='improved'||getSelectedPatient()?.drugs_confirmed);
 await page.reload();
 await click('#btnContinue');
 await click('#btnMenuLeave');
 await page.getByText('提前离岗',{exact:true}).click();
 await page.waitForSelector('#btnNextAction');
 assert.equal(await page.evaluate(()=>snapshot.unlocked),1);
 assert.deepEqual(errors,[]);
 console.log('PASS desktop UI + Rust engine');
 }catch(e){console.error((await page.locator('body').innerText()).slice(-600));await shot('failure');throw e}
 finally{engine.kill();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
