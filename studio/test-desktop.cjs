const {_electron}=require('playwright-core');
const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'CosmoSelf packaged QA '));
const existing=fs.mkdtempSync(path.join(os.tmpdir(),'Existing Markdown '));
fs.writeFileSync(path.join(existing,'Existing.md'),'# An existing note\n');
const executablePath=process.argv[2];
let app;
async function launch(){
  app=await _electron.launch({executablePath,args:['--user-data-dir='+home,'--lang=en-US'],timeout:60000});
  const page=await app.firstWindow();
  page.setDefaultTimeout(25000);
  await page.locator('#desktop-switch').waitFor();
  if(await page.locator('#cosmo-intro[open]').count())await page.locator('#cosmo-intro button').last().click();
  if(await page.locator('.walk-card').isVisible()){
    await page.locator('#navigation [data-view=library]').click();
    await page.locator('.walk-card button').filter({hasText:/^Back$/}).click();
    for(let i=0;i<5;i++){await page.locator('.walk-card small').filter({hasText:(i+1)+' / 5'}).waitFor();await page.locator('.walk-card .primary').click();}
    await page.locator('.walk-card').waitFor({state:'detached'});
    await page.locator('#product-walk').click();await page.keyboard.press('Escape');
    await page.locator('.walk-card').waitFor({state:'detached'});
  }
  return page;
}
async function config(page){return page.evaluate(()=>fetch('/api/setup').then(r=>r.json()));}
async function switchTo(page,id){
  await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.evaluate(id=>{window.cosmoDesktop.switch(id).catch(()=>{});},id)]);
  await page.locator('#desktop-switch').waitFor();
}
async function test(){
  let page=await launch();
  assert((await config(page)).demo);
  const demoId=(await page.evaluate(()=>window.cosmoDesktop.profiles())).active;
  const notes=await page.evaluate(()=>fetch('/api/notes?q=Macintosh').then(r=>r.json()));
  assert(notes.total>0);
  await page.locator('[data-view=chat]').click();
  await page.locator('#orbit-prompt').fill('Macintosh Susan Kare icons');
  await page.locator('#orbit-send').click();
  await page.locator('.orbit-answer .orbit-ref').first().waitFor();
  assert((await page.locator('.orbit-response').innerText()).includes('[1]'));
  await page.locator('[data-view=models]').click();
  await page.locator('#orbit-provider').waitFor();
  await page.locator('#orbit-settings button').filter({hasText:/^CLI$/}).click();
  assert((await page.locator('#orbit-settings textarea').inputValue()).includes('knowledge_cli.py'));
  await page.locator('[data-view=library]').click();
  await page.locator('#orbit-fab').click();
  await page.locator('#orbit-drawer #orbit-prompt').waitFor();
  await page.locator('#orbit-drawer .orbit-close').click();
  await page.locator('#desktop-switch').click();
  await page.locator('[name=role-name]').fill('Demo Explorer');
  await page.locator('#desktop-manager textarea').fill('Explore industrial design.');
  await page.locator('#desktop-manager select').first().selectOption('en');
  await page.locator('#desktop-manager button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#desktop-switch')?.textContent.includes('Demo Explorer'));
  let s=await config(page);
  assert(!s.demo);
  assert.equal((await page.evaluate(()=>fetch('/api/agent/chats').then(r=>r.json()))).length,0);
  // Prove the backend reads the same directory selected by the desktop, even when
  // Windows returns a short path, a junction or a different drive-letter case.
  const testMarker='workspace-'+require('node:crypto').randomUUID()+'.txt';
  const desktopVault=await page.evaluate(async()=>{const p=await window.cosmoDesktop.profiles();return p.list.find(r=>r.id===p.active).vault;});
  fs.writeFileSync(path.join(desktopVault,testMarker),'role workspace',{flag:'wx'});
  assert.equal(fs.readFileSync(path.join(s.vault,testMarker),'utf8'),'role workspace');
  fs.unlinkSync(path.join(desktopVault,testMarker));
  const personalId=(await page.evaluate(()=>window.cosmoDesktop.profiles())).active;
  const contacts=await page.evaluate(()=>fetch('/api/contacts').then(r=>r.json()));
  assert(contacts.people.some(p=>p.name==='Demo Explorer'));assert(!contacts.people.some(p=>p.name==='Steve Jobs'));
  await page.locator('#add-note').click();
  await page.locator('#new-title').fill('Observations from Monday');
  await page.locator('#new-text').fill('A new document in my own role.');
  await page.locator('#create-form button[type=submit]').click();
  await page.waitForFunction(()=>!document.querySelector('#new-dialog').open);
  assert((await page.evaluate(()=>fetch('/api/notes?q=Observations%20from%20Monday').then(r=>r.json()))).total>0);
  await switchTo(page,demoId);
  assert.equal((await page.evaluate(()=>fetch('/api/notes?q=Observations%20from%20Monday').then(r=>r.json()))).total,0);
  await switchTo(page,personalId);
  await page.locator('#desktop-switch').click();
  await page.getByRole('button',{name:'Components & CLIs'}).click();
  await page.locator('#desktop-manager').getByText('DeepSeek Harness',{exact:true}).waitFor();
  assert((await page.evaluate(()=>window.cosmoDesktop.components())).some(c=>c.id==='model'));
  await page.locator('#desktop-manager header button').click();
  await app.close();page=await launch();s=await config(page);assert(!s.demo);
  assert.equal((await page.evaluate(()=>window.cosmoDesktop.profiles())).active,personalId);
  assert((await page.evaluate(()=>fetch('/api/notes?q=Observations%20from%20Monday').then(r=>r.json()))).total>0);
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});},existing);
  await page.locator('#desktop-switch').click();await page.locator('[name=role-name]').fill('Archive Reader');
  await page.locator('#desktop-manager select').last().selectOption('existing');
  await page.locator('#desktop-manager button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#desktop-switch')?.textContent.includes('Archive Reader'));
  assert.equal(fs.readFileSync(path.join((await config(page)).vault,'Existing.md'),'utf8'),'# An existing note\n');
  assert.equal(fs.readFileSync(path.join(existing,'Existing.md'),'utf8'),'# An existing note\n');
  console.log('PASS packaged UI: sample, role creation, person graph, new document, isolated switch, component UI, persistence, external vault.');
}
test().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});});
