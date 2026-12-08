const {app,BrowserWindow,dialog,ipcMain,shell,session,Menu,safeStorage}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {profiles}=require('./profiles.cjs');
const {components}=require('./components.cjs');
const win=process.platform==='win32';
const root=app.isPackaged?path.join(process.resourcesPath,'workspace'):path.join(__dirname,'stage');
const python=path.join(root,'python',win?'python.exe':'bin/python3');
let harness,window,store,manager,active,worker,origin='',switching=false,quitting=false;
const children=new Set();
function stop(child){if(child){child.stdin?.end(); if(child.exitCode===null)child.kill();}}
app.on('before-quit',()=>{quitting=true;for(const child of children)stop(child);});
if(!app.requestSingleInstanceLock())app.quit();
else {
  app.on('second-instance',()=>{window?.restore();window?.show();window?.focus();});
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(start).catch(e=>{dialog.showErrorBox('CosmoSelf',e.message);app.quit();});
}

function keysFor(id){
  const keys={};
  for(const [provider,cipher] of Object.entries(store.db.secrets?.[id]||{})){
    try{keys[provider]=safeStorage.decryptString(Buffer.from(cipher,'base64'));}catch{}
  }
  return keys;
}
function launch(profile){
  return new Promise((resolve,reject)=>{
    const env={...manager.environment(),PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',COSMOSELF_MODEL_PORT:String(store.db.modelPort||1234)};
    delete env.PYTHONHOME;delete env.PYTHONPATH;
    const child=spawn(python,['-B','-X','utf8',path.join(root,'worker.py')],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
    children.add(child);
    const timer=setTimeout(()=>{stop(child);reject(Error('Workspace startup timed out'));},45000);
    let issue='';
    child.stderr.on('data',buf=>issue=buf.toString().trim().split('\n').at(-1));
    child.stdin.on('error',()=>{});
    child.once('error',e=>{clearTimeout(timer);children.delete(child);reject(e);});
    child.once('exit',()=>{
      clearTimeout(timer);children.delete(child);
      reject(Error(issue||'Workspace stopped'));
      if(worker===child&&!quitting)dialog.showErrorBox('CosmoSelf',issue||'Workspace stopped. Reopen CosmoSelf to recover.');
    });
    const lines=readline.createInterface({input:child.stdout});
    lines.on('line',line=>{
      if(!line.startsWith('{"desktop_port":'))return;
      const port=JSON.parse(line).desktop_port;
      if(!Number.isInteger(port)||port<1||port>65535)return;
      clearTimeout(timer);resolve({child,url:'http://127.0.0.1:'+port,port});
    });
    child.stdin.write(JSON.stringify({...profile,keys:keysFor(profile.id),port:store.db.ports?.[profile.id]||0})+'\n');
  });
}
async function openWorkspace(id){
  if(switching)throw Error('A workspace is opening.');
  switching=true;
  const old={child:worker,origin,profile:active};
  let pending;
  try{
    const profile=store.find(id);
    if(!fs.existsSync(profile.vault)&&!profile.demo)throw Error('Knowledge folder unavailable. Reconnect the disk or choose another workspace.');
    pending=await launch(profile);
    worker=pending.child;origin=pending.url;active=profile;
    await window.loadURL(origin+'/?desktopLanguage='+profile.language+(profile.demo?'#view=graph':'#view=library'));
    store.db.active=id;
    (store.db.ports||={})[id]=pending.port;
    store.save();
    stop(old.child);
    if(harness){harness.kill();harness=null;}
  }catch(e){
    worker=old.child;origin=old.origin;active=old.profile;
    if(pending)stop(pending.child);
    if(old.origin)await window.loadURL(old.origin).catch(()=>{});
    throw e;
  }finally{switching=false;}
}
async function start(){
  const base=app.getPath('userData');
  store=profiles(base,app.getLocale().startsWith('zh')?'zh':'en');
  manager=components(base,store);
  window=new BrowserWindow({width:1340,height:850,minWidth:780,minHeight:550,title:'CosmoSelf',
    backgroundColor:'#171a25',autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webviewTag:false}});
  session.defaultSession.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
  window.webContents.on('will-navigate',(e,url)=>{
    if(!origin || new URL(url).origin!==origin || new URL(url).pathname!=='/'){e.preventDefault();external(url);}
  });
  window.webContents.setWindowOpenHandler(({url})=>{external(url);return {action:'deny'};});
  const zh=app.getLocale().startsWith('zh');
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform==='darwin'?[{role:'appMenu'}]:[]),
    {label:zh?'工作区':'Workspace',submenu:[{label:zh?'角色与知识库…':'Roles & libraries…',accelerator:'CmdOrCtrl+Shift+K',click:()=>window.webContents.send('manage')},{role:'close'}]},
    {role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}
  ]));
  register();
  try{await openWorkspace(store.db.active);}
  catch(e){
    const fallback='demo-'+(zh?'zh':'en');
    if(store.db.active===fallback)throw e;
    dialog.showErrorBox('CosmoSelf',e.message);
    await openWorkspace(fallback);
  }
}
function external(url){
  try{const u=new URL(url);if(u.protocol==='https:'||u.protocol==='http:')shell.openExternal(u.href).catch(()=>{});}catch{}
}
function register(){
  function handle(name,fn){ipcMain.handle(name,async(e,...args)=>{
    if(!window||e.sender!==window.webContents||!e.senderFrame||e.senderFrame!==e.sender.mainFrame)throw Error('Unknown window');
    const u=new URL(e.senderFrame.url);
    if(u.origin!==origin||u.pathname!=='/')throw Error('Unknown workspace');
    return fn(...args);
  });}
  handle('profiles',()=>({active:active.id,welcome:!store.db.welcomed,tourPending:!!store.db.tourPending,modelPort:store.db.modelPort||1234,list:store.list().map(({id,name,language,demo,vault,role})=>({id,name,language,demo,vault,role}))}));
  handle('welcomeDone',startTour=>{store.db.welcomed=true;store.db.tourPending=startTour===true;store.save();});
  handle('tourDone',()=>{store.db.tourPending=false;store.save();});
  handle('credential',(provider,key)=>{
    if(!['openai','deepseek'].includes(provider)||typeof key!=='string'||key.length>2048||/[\r\n]/.test(key))throw Error('Invalid API key');
    if(!safeStorage.isEncryptionAvailable())throw Error('System credential encryption is unavailable.');
    const all=store.db.secrets||={};
    const entries=all[active.id]||={};
    if(key)entries[provider]=safeStorage.encryptString(key).toString('base64');else delete entries[provider];
    store.save();worker.stdin.write(JSON.stringify({keys:keysFor(active.id)})+'\n');
  });
  handle('reveal',async()=>{const error=await shell.openPath(active.vault);if(error)throw Error(error);});
  handle('modelPort',async value=>{
    if(!Number.isInteger(value)||value<1||value>65535)throw Error('Use a local port between 1 and 65535.');
    const old=store.db.modelPort;store.db.modelPort=value;
    try{await openWorkspace(active.id);}catch(e){store.db.modelPort=old;store.save();throw e;}
  });
  handle('switch',id=>openWorkspace(id));
  handle('create',async({name,role,language,existing})=>{
    let folder;
    if(existing){
      const pick=await dialog.showOpenDialog(window,{properties:['openDirectory']});
      if(pick.canceled)return false;
      folder=pick.filePaths[0];
    }
    const profile=store.create(name,role,language,folder);
    await openWorkspace(profile.id);
    return true;
  });
  handle('components',()=>manager.state());
  handle('install',id=>manager.start(id));
  handle('installer',async id=>{
    const file=manager.installer(id);
    if(!file||!fs.existsSync(file))throw Error('Download the installer first');
    const error=await shell.openPath(file);if(error)throw Error(error);
  });
  handle('harness',async()=>{
    if(harness && harness.exitCode===null)throw Error('Harness is already running for this workspace.');
    const patch=path.join(active.state,'cosmoself.patch.yml');
    if(!fs.existsSync(patch))throw Error('Choose a model to generate your workspace configuration first.');
    const cli=manager.locate('dsh');
    if(!cli)throw Error('Install or link DeepSeek Harness in Components & CLIs.');
    const args=['web','--host','127.0.0.1','--port','0','--patch',patch];
    let exe=cli;
    if(win && /\.(cmd|bat)$/i.test(cli)){
      const manifest=path.join(path.dirname(cli),'node_modules','@deepseek-ai','dsh','package.json');
      if(!fs.existsSync(manifest))throw Error('Install the managed CLI in Components & CLIs.');
      args.unshift(path.resolve(path.dirname(manifest),JSON.parse(fs.readFileSync(manifest)).bin.dsh));
      exe=fs.existsSync(manager.nodeExe)?manager.nodeExe:'node.exe';
    }
    const env={...manager.environment(),COSMOSELF_LOCAL_KEY:'local'};
    const proc=spawn(exe,args,{env,windowsHide:true,stdio:['pipe','ignore','pipe']});
    harness=proc;children.add(proc);
    let issue='';
    proc.stderr.on('data',chunk=>issue=chunk.toString().trim().split('\n').at(-1).slice(-240));
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,1100);
      proc.once('error',e=>{clearTimeout(timer);children.delete(proc);if(harness===proc)harness=null;reject(e);});
      proc.once('exit',code=>{clearTimeout(timer);children.delete(proc);if(harness===proc)harness=null;
        if(code)reject(Error(issue||'Harness stopped'));else resolve();});
    });
    return true;
  });
  handle('link',async id=>{
    if(!manager.tools.includes(id))throw Error('Unknown CLI');
    const pick=await dialog.showOpenDialog(window,{properties:['openFile']});
    if(pick.canceled)return;
    const file=pick.filePaths[0];
    if(path.basename(file).replace(/\.(exe|cmd|bat)$/i,'').toLowerCase()!==id||!fs.statSync(file).isFile())throw Error('Choose the '+id+' executable.');
    fs.accessSync(file,fs.constants.X_OK);
    store.db.bins=[path.dirname(file),...store.db.bins.filter(p=>p!==path.dirname(file))];
    store.save();await openWorkspace(active.id);
  });
}
