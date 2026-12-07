const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');

const win=process.platform==='win32';
const packages={codex:'@openai/codex@0.174.0','lark-cli':'@larksuite/cli@1.0.100',tmeet:'@tencentcloud/tmeet@1.1.3',dsh:'@deepseek-ai/dsh@0.2.2-rc.5'};
const tools=[...Object.keys(packages),'ollama','lms'];
const installers={
  ollama:['https://github.com/ollama/ollama/releases/latest/download/'+(win?'OllamaSetup.exe':'Ollama.dmg'),win?'OllamaSetup.exe':'Ollama.dmg'],
  lms:['https://lmstudio.ai/download/latest/'+(win?'win32/x64':'darwin/arm64'),win?'LM-Studio.exe':'LM-Studio.dmg']
};
function run(file,args,env,onLine){
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let detail='';
    function observe(chunk){detail=chunk.toString().trim().split(/[\r\n]/).at(-1).slice(-220);if(detail)onLine?.(detail);}
    child.stdout.on('data',observe);child.stderr.on('data',observe);child.once('error',reject);
    child.once('close',code=>code===0?resolve():reject(Error(detail||'Process exited '+code)));
  });
}
function components(base,settings){
  const root=path.join(base,'Components'), prefix=path.join(root,'cli'), downloads=path.join(root,'Downloads');
  const bundle='node-v24.14.0-'+(win?'win-x64':'darwin-arm64');
  const nodeHome=path.join(root,bundle),nodeBin=win?nodeHome:path.join(nodeHome,'bin');
  const nodeExe=path.join(nodeBin,win?'node.exe':'node');
  const npm=path.join(nodeHome,win?'node_modules':'lib/node_modules','npm/bin/npm-cli.js');
  const installedBin=win?prefix:path.join(prefix,'bin');
  const jobs=new Map();
  fs.mkdirSync(downloads,{recursive:true});
  function environment(){
    const standards=win?[path.join(process.env.APPDATA||os.homedir(),'npm'),path.join(process.env.LOCALAPPDATA||os.homedir(),'Programs','Ollama')]:
      ['/opt/homebrew/bin','/usr/local/bin',path.join(os.homedir(),'.local/bin'),path.join(os.homedir(),'.lmstudio/bin'),'/Applications/Ollama.app/Contents/Resources'];
    return {...process.env,PATH:[...settings.db.bins,installedBin,nodeBin,...standards,process.env.PATH||''].join(path.delimiter)};
  }
  function locate(id){
    for(const dir of environment().PATH.split(path.delimiter)){
      if(!dir)continue;
      for(const suffix of win?['.exe','.cmd','.bat']:['']){
        const loc=path.join(dir,id+suffix);
        try{if(fs.statSync(loc).isFile()) {fs.accessSync(loc,fs.constants.X_OK);return loc;}}catch{}
      }
    }
    return '';
  }
  async function fetchFile(url,dest,job,sha){
    const temp=dest+'.part-'+crypto.randomUUID();
    try{
      const res=await fetch(url,{signal:AbortSignal.timeout(30*60*1000)});
      if(!res.ok||!res.body||!res.url.startsWith('https://')) throw Error('Download failed: HTTP '+res.status);
      const digest=crypto.createHash('sha256');
      Object.assign(job,{phase:'download',bytes:0,total:Number(res.headers.get('content-length'))||0});
      await pipeline(Readable.fromWeb(res.body),new Transform({transform(chunk,enc,done){
        digest.update(chunk);job.bytes+=chunk.length;done(null,chunk);
      }}),fs.createWriteStream(temp,{flags:'wx'}));
      if(!job.bytes || (job.total && job.total!==job.bytes) || (sha && sha!==digest.digest('hex')))throw Error('Incomplete or invalid download');
      fs.renameSync(temp,dest);
    }finally{fs.rmSync(temp,{force:true});}
  }
  async function ensureNode(job){
    if(fs.existsSync(nodeExe)&&fs.existsSync(npm))return;
    const ext=win?'.zip':'.tar.gz', name=bundle+ext, archive=path.join(downloads,name);
    job.detail='Node.js 24.14.0';
    await fetchFile('https://nodejs.org/dist/v24.14.0/'+name,archive,job,win?'313fa40c0d7b18575821de8cb17483031fe07d95de5994f6f435f3b345f85c66':'a1a54f46a750d2523d628d924aab61758a51c9dad3e0238beb14141be9615dd3');
    job.phase='install';
    const stage=fs.mkdtempSync(path.join(root,'node-'));
    try{
      await run(win?path.join(process.env.SystemRoot,'System32','tar.exe'):'/usr/bin/tar',['-xf',archive,'-C',stage],environment());
      fs.renameSync(path.join(stage,bundle),nodeHome);
    }finally{fs.rmSync(stage,{recursive:true,force:true});}
  }
  async function processJob(id,job){
    if(Object.hasOwn(packages,id)){
      await ensureNode(job);
      Object.assign(job,{phase:'install',detail:packages[id],bytes:0,total:0});
      await run(nodeExe,[npm,'install','--global','--prefix',prefix,'--registry=https://registry.npmjs.org','--no-audit','--no-fund',packages[id]],environment(),line=>job.detail=line);
      if(!locate(id))throw Error('The CLI was not found after installation');
      job.phase='done';
    }else if(id==='model'){
      const res=await fetch('http://127.0.0.1:11434/api/pull',{method:'POST',body:JSON.stringify({model:'qwen2.5:1.5b',stream:true}),headers:{'Content-Type':'application/json'}});
      if(!res.ok)throw Error('Start Ollama before downloading model weights');
      const lines=require('node:readline').createInterface({input:Readable.fromWeb(res.body)});
      let completed=false;
      for await(const line of lines){
        const msg=JSON.parse(line);if(msg.error)throw Error(msg.error);
        Object.assign(job,{phase:'download',detail:msg.status,bytes:msg.completed||0,total:msg.total||0});
        if(msg.status==='success')completed=true;
      }
      if(!completed)throw Error('The model download was interrupted');
      job.phase='done';
    }else{
      const [url,name]=installers[id];
      await fetchFile(url,path.join(downloads,name),job);
      job.phase='installer';
    }
  }
  function start(id){
    if(!tools.includes(id)&&id!=='model')throw Error('Unknown component');
    if([...jobs.values()].some(j=>['prepare','download','install'].includes(j.phase)))throw Error('Another component is being installed.');
    const job={id,phase:'prepare',detail:'',bytes:0,total:0};
    jobs.set(id,job);
    processJob(id,job).catch(e=>Object.assign(job,{phase:'failed',detail:e.message}));
  }
  function state(){
    return [...tools,'model'].map(id=>({id,location:id==='model'?'':locate(id),...jobs.get(id),
      installer: Object.hasOwn(installers,id)&&fs.existsSync(path.join(downloads,installers[id][1]))}));
  }
  return {state,start,environment,tools,locate,nodeExe,prefix,installer:id=>Object.hasOwn(installers,id)?path.join(downloads,installers[id][1]):null};
}
module.exports={components};
