const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function profiles(base, initialLanguage) {
  const file = path.join(base, 'workspaces.json');
  fs.mkdirSync(base, {recursive:true});
  let db;
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if(e.code !== 'ENOENT') throw e; db = {active:'demo-'+initialLanguage, roles:[], bins:[]}; }
  function save(){
    const tmp = file+'.'+crypto.randomUUID();
    fs.writeFileSync(tmp, JSON.stringify(db), {mode:0o600});
    fs.renameSync(tmp,file);
  }
  function list(){
    return ['zh','en'].map(language=>{
      const state=path.join(base,'Examples',language);
      return {id:'demo-'+language, name:language==='zh'?'乔布斯 · 中文':'Steve Jobs · English',demo:true,
        language,state,vault:path.join(state,'Vault')};
    }).concat(db.roles);
  }
  function find(id){ const p=list().find(p=>p.id===id); if(!p) throw Error('Unknown workspace'); return p; }
  function create(name, role, language, existing){
    name=String(name||'').trim(); role=String(role||'').trim();
    if(!name || name.length>70 || /[\r\n\x00-\x1f]/.test(name) || role.length>2000 || !['zh','en'].includes(language)) throw Error('Invalid profile');
    const id=crypto.randomUUID(), state=path.join(base,'Roles',id);
    const vault=existing ? fs.realpathSync(existing):path.join(state,'Vault');
    if(existing && (!fs.statSync(vault).isDirectory() || list().some(p=>path.resolve(p.vault)===vault) || vault.startsWith(base+path.sep)))
      throw Error('This folder is already managed. Choose its existing role or another folder.');
    const folder=path.join(state,'Connections','01_人物');
    const profile={id,name,role,language,state,vault,demo:false};
    const text='# '+name+'\n\n'+role+'\n';
    fs.mkdirSync(folder,{recursive:true});
    try {
      fs.writeFileSync(path.join(folder,'Profile.md'),'---\nname: '+JSON.stringify(name)+'\ntier: self\n---\n'+text);
      if(!existing){
        fs.mkdirSync(vault,{recursive:true});
        fs.writeFileSync(path.join(vault,language==='zh'?'我的角色.md':'My profile.md'),text,{flag:'wx'});
      }
      db.roles.push(profile);
      save();
    } catch(e) { db.roles=db.roles.filter(p=>p.id!==id); fs.rmSync(state,{recursive:true,force:true});throw e; }
    return profile;
  }
  return {db,list,find,create,save};
}
module.exports={profiles};
