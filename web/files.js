import {t,pick,locale,longTime} from './i18n.js';
import {node,action,icon} from './ui.js';

const $ = id => document.getElementById(id);
const groups = {word:['Word','Word'],pdf:['PDF','PDF'],web:['网页','Web'],sheet:['表格','Spreadsheets'],
  slides:['演示','Slides'],image:['图片','Images'],media:['音视频','Media'],text:['文稿','Text'],
  code:['代码与数据','Code & data'],archive:['压缩包','Archives'],other:['其他','Other']};
const statuses={local:['本机文件','On this computer'],cloud:['待关联原文件','Conversation link'],missing:['原文件已移走','Original missing']};
const group = key => pick(...(groups[key] || groups.other));
const status = key => pick(...(statuses[key] || statuses.missing));
const btn=(zh,en,fn,glyph='')=>action(pick(zh,en),glyph,'button compact',fn);
const field=(label,value)=>{const p=node('p','file-field');p.append(node('strong','',label),node('span','',value));return p;};
const params = values => new URLSearchParams(values).toString();
const sizeText = n => new Intl.NumberFormat(locale(),{style:'unit',unit:n<1024?'byte':n<1048576?'kilobyte':'megabyte',
  maximumFractionDigits:1}).format(n/(n<1024?1:n<1048576?1024:1048576));
const specialLabels={'手动添加':['手动添加','Manually added'],'项目交付':['项目交付','Project outputs'],'自定义':['自定义','Custom']};
const provider = name => specialLabels[name]?pick(...specialLabels[name]):name;
const exportable = name=>/\.(?:docx?|docm|odt|rtf|txt|md|markdown|srt|vtt|csv|tsv|json|py|js|css|tex|ya?ml|xml|log|rst|html?)$/i.test(name);

export class FileLibrary {
  constructor({api,notify,openNote}){
    Object.assign(this,{api,notify,openNote,trash:false,scope:'',offset:0,selected:new Set(),serial:0,revision:0});
    this.on('files-query','input',()=>{clearTimeout(this.filterTimer);this.filterTimer=setTimeout(()=>this.reset(),180);});
    for(const id of ['files-kind','files-status']) this.on(id,'change',()=>this.reset());
    this.on('files-bin','click',()=>this.setTrash(!this.trash));
    this.on('files-scope','click',()=>{this.scope='';this.reset();});
    this.on('files-select','change',async()=>{
      const version=this.revision;
      if($('files-select').checked){
        const rows=await this.api('/api/files?'+params({...this.filters(),ids:1}));
        if(version!==this.revision) return;
        this.selected=new Set(rows.ids);
      } else this.selected.clear();
      this.paint();
    });
    this.on('files-prev','click',()=>{this.offset=Math.max(0,this.offset-50);return this.load();});
    this.on('files-next','click',()=>{this.offset+=50;return this.load();});
    this.on('files-remove','click',()=>this.manage());
    this.on('files-scan','click',async()=>{this.progress(await this.api('/api/files/scan',{}));this.poll();});
    this.on('files-folders','click',()=>this.folders());
    this.on('files-activity','click',()=>this.activity(0,0));
    this.on('file-batch','change',()=>this.activity($('file-batch').value,0));
    this.on('changes-prev','click',()=>this.activity($('file-batch').value,this.changeOffset-30));
    this.on('changes-next','click',()=>this.activity($('file-batch').value,this.changeOffset+30));
    this.on('add-folder','click',()=>this.choose('folder'));
    this.on('files-add','click',()=>this.choose('files'));
    this.on('file-path-form','submit',async e=>{
      e.preventDefault();
      const input=$('file-path').value.trim();
      await this.acceptPaths([input],this.pickMode,this.bindID);
      $('file-path-dialog').close();
    });
    this.on('export-all','change',()=>{for(const el of $('export-parts').querySelectorAll('input')) el.checked=$('export-all').checked;this.exportButtons();});
    this.on('export-parts','change',()=>this.exportButtons());
    this.on('export-copy','click',()=>this.copy(this.chosen().map(p=>p.text).join('\n\n')));
    this.on('export-save','click',()=>this.save());
    for(const el of document.querySelectorAll('[data-dismiss]')) el.onclick=()=>$(el.dataset.dismiss).close();
  }
  on(id,event,handler){
    $(id).addEventListener(event,async e=>{try{await handler(e);}catch(err){this.notify(err.message);}});
  }
  localize(){
    for(const [id,values] of [['files-kind',groups],['files-status',statuses]]){
      const select=$(id), previous=select.value;
      select.replaceChildren(new Option(id==='files-kind'?t('allKinds'):pick('全部状态','All statuses'),''),
        ...Object.entries(values).map(([key,name])=>new Option(pick(...name),key)));
      select.value=previous;
    }
    if(this.data) this.paint();
  }
  filters(){return {q:$('files-query').value,kind:$('files-kind').value,status:$('files-status').value,trash:this.trash?1:0,note:this.scope};}
  reset(){this.offset=0;this.revision++;this.selected.clear();return this.load();}
  setTrash(on){this.trash=on;this.scope='';return this.reset();}
  async activate(scope='',trash=false){
    this.scope=scope;this.trash=trash;
    $('files-query').value=$('files-kind').value=$('files-status').value='';
    await this.reset();
  }
  async load(){
    const version=++this.serial;
    const data=await this.api('/api/files?'+params({...this.filters(),offset:this.offset}));
    if(version!==this.serial) return;
    if(!data.rows.length && data.total && this.offset){this.offset=Math.floor((data.total-1)/50)*50;return this.load();}
    this.data=data;this.paint();this.progress(data.scan);this.poll();
  }
  poll(){
    clearTimeout(this.timer);
    this.timer=setTimeout(async()=>{
      if($('files-view').hidden || document.hidden){if(!$('files-view').hidden) this.poll();return;}
      try{
        const next=await this.api('/api/files/status');
        if(next.finished!==this.data?.scan?.finished && !next.running) {await this.load();return;}
        this.progress(next);
      } catch(e){$('files-progress').textContent=e.message;}
      this.poll();
    },this.running?1000:6500);
  }
  progress(s){
    this.running=Boolean(s.running);
    $('files-meter').hidden=!this.running;$('files-scan').disabled=this.running;
    const phases={references:['正在匹配对话中的产出物','Matching conversation references'],downloads:['正在核对下载文件的来源','Checking download sources'],
      verify:['正在验证原文件链接','Verifying original file links'],files:['正在检查同步目录','Checking watched folders']};
    const line=this.running?pick(...(phases[s.phase]||phases.files))+
      ' · '+pick('已检查 '+s.checked+' 个文件',s.checked+' files checked'):
      s.error?pick('本轮索引中断','Indexing interrupted')+' · '+s.error:
      s.finished?pick('最近检查','Last checked')+' '+longTime(s.finished)+' · '+pick(s.linked+' 个本机链接，'+s.cloud+' 个待关联',s.linked+' local links, '+s.cloud+' conversation references'):
      pick('等待首次检查','Waiting for the first check');
    $('files-progress').textContent=line+(s.issues?' · '+pick(s.issues+' 项未能读取',s.issues+' unreadable items'):'');
  }
  paint(){
    const d=this.data;if(!d)return;
    const count=this.selected.size;
    $('files-count').textContent=pick('共 '+d.total+' 项 · 已选 '+count+' 项',d.total+' items · '+count+' selected');
    const all=$('files-select');all.checked=count>0&&count===d.total;all.indeterminate=count>0&&count<d.total;all.disabled=!d.total;
    $('files-remove').textContent=t(this.trash?'restoreRecord':'removeRecord');$('files-remove').disabled=!count;
    $('files-bin').textContent=this.trash?pick('返回全部文件','Back to files'):t('trash')+' · '+d.trash;
    $('files-bin').setAttribute('aria-pressed',String(this.trash));
    $('files-scope').hidden=!this.scope;$('files-scope').textContent=t('chatFiles')+' ×';
    $('files-prev').disabled=this.offset===0;$('files-next').disabled=this.offset+50>=d.total;
    $('files-page').textContent=d.total?Math.floor(this.offset/50)+1+' / '+Math.ceil(d.total/50):'0 / 0';
    $('files-rows').replaceChildren(...d.rows.map(f=>{
      const row=node('div','file-row'), box=node('input');box.type='checkbox';box.checked=this.selected.has(f.id);
      box.setAttribute('aria-label',f.name);box.onchange=()=>{if(box.checked)this.selected.add(f.id);else this.selected.delete(f.id);this.updateSelection();};
      const badge=node('span','file-type',f.name.includes('.')?f.name.split('.').pop().slice(0,5).toUpperCase():'FILE');badge.dataset.kind=f.kind;
      const info=node('div','file-name-cell'), title=node('button','file-name',f.name);title.type='button';title.title=f.name;
      title.onclick=()=>this.guarded(()=>!this.trash&&f.status==='local'?this.open(f.id,'preview'):this.details(f.id));
      info.append(title,node('small','soft-copy',[group(f.kind),provider(f.source),f.status==='local'?sizeText(f.size):''].filter(Boolean).join(' · ')));
      const meta=node('div','file-row-meta'), avail=node('span','file-state',status(f.status));avail.dataset.state=f.status;
      meta.append(avail,node('small','soft-copy',longTime(f.mtime)));
      row.append(box,badge,info,meta,btn('详情','Details',()=>this.guarded(()=>this.details(f.id))));return row;
    }));
    if(!d.rows.length)$('files-rows').append(node('p','empty',this.trash?t('noTrash'):pick('当前范围没有文件。','No files match these filters.')));
  }
  updateSelection(){
    const count=this.selected.size,total=this.data.total;
    $('files-count').textContent=pick('共 '+total+' 项 · 已选 '+count+' 项',total+' items · '+count+' selected');
    $('files-select').checked=count>0&&count===total;$('files-select').indeterminate=count>0&&count<total;
    $('files-remove').disabled=!count;
  }
  async manage(){
    const action=this.trash?'restore':'trash',ids=[...this.selected];if(!ids.length)return;
    if(action==='trash'&&!confirm(pick('将 '+ids.length+' 个文件链接移至回收站？原文件保留在当前位置。','Move '+ids.length+' links to Trash? The original files stay in place.')))return;
    $('files-remove').disabled=true;
    try{
      const r=await this.api('/api/files/manage',{ids,action});
      await this.reset();this.notify(t(action==='trash'?'trashed':'restored')+' · '+r.changed+
        (r.skipped?pick('，跳过 '+r.skipped+' 个不可修改的链接',', skipped '+r.skipped+' unwritable links'):''));
    }finally{this.updateSelection();}
  }
  async guarded(fn){try{await fn();}catch(e){this.notify(e.message);}}
  open(id,mode){return this.api('/api/files/open',{id,mode});}
  async details(id){
    const f=await this.api('/api/files/detail?id='+encodeURIComponent(id)),content=$('file-detail-content');
    $('file-detail-title').textContent=f.name;
    content.replaceChildren(field(pick('类型与状态','Type and status'),group(f.kind)+' · '+status(f.status)));
    if(f.path)content.append(field(t('localPath'),f.path));
    if(f.link)content.append(field(pick('知识库软链接','Vault symlink'),'产出物链接/'+f.link));
    const acts=node('div','file-actions'); content.append(acts);
    if(!f.trash && f.status==='local'){
      acts.append(btn('快速查看','Open preview',()=>this.guarded(()=>this.open(id,'preview')),'book'),btn('打开所在文件夹','Show in folder',()=>this.guarded(()=>this.open(id,'reveal')),'folder'));
      if(exportable(f.name))acts.append(btn('复制正文','Copy text',()=>this.guarded(()=>this.copyFile(id)),'copy'),
        btn('选择章节并导出','Choose sections & export',()=>this.guarded(()=>this.exportDialog('file',id)),'import'));
    }else if(!f.trash && ['cloud','missing'].includes(f.status)){
      content.append(node('p','file-hint',f.status==='missing'?pick('选择原文件的新位置即可修复链接。','Choose the new location of the original to repair this link.'):
        pick('可打开原对话查看这个文件。下载后可在这里关联本机原件。','Open the original conversation to access this file. After downloading, link the local original here.')));
      acts.append(btn('关联本机文件','Link local file',()=>this.guarded(()=>this.choose('bind',id)),'link'));
    }
    if(f.refs.length){
      content.append(node('h3','file-subtitle',pick('来源对话','Source conversations')));
      for(const ref of f.refs){
        const row=node('div','file-ref');
        if(ref.note){
          const name=ref.note.split('/').pop().replace(/\.md$/i,'');
          row.append(btn(name,name,()=>{$('file-detail-dialog').close();this.guarded(()=>this.openNote(ref.note));},'note'));
        } else row.append(node('span','soft-copy',pick('ChatGPT 下载来源','ChatGPT download source')));
        if(ref.origin){
          const a=node('a','button compact',t('openSource'));a.href=ref.origin;a.target='_blank';a.rel='noopener';row.append(a);
        }content.append(row);
      }
    }
    if(!$('file-detail-dialog').open)$('file-detail-dialog').showModal();
  }
  async folders(){
    const result=await this.api('/api/files/folders');
    $('watch-list').replaceChildren(...result.folders.map(root=>{
      const row=node('label','watch-row'),box=node('input');box.type='checkbox';box.checked=Boolean(root.enabled);
      const text=node('span');text.append(node('strong','',provider(root.label)),node('small','soft-copy',root.path));
      box.onchange=()=>this.guarded(async()=>{box.disabled=true;try{await this.api('/api/files/folder',{path:root.path,enabled:box.checked});}
        catch(e){box.checked=!box.checked;throw e;}finally{box.disabled=false;}});row.append(box,text);return row;
    }));
    if(!$('file-folders-dialog').open)$('file-folders-dialog').showModal();
  }
  async activity(batch,offset){
    const data=await this.api('/api/files/activity?'+params({batch,offset}));
    this.changeOffset=offset;
    $('file-batch').replaceChildren(...data.scans.map(s=>new Option(longTime(s.finished)+' · '+
      pick(s.changed+' 项变更',s.changed+' changes'),s.id)));
    $('file-batch').value=String(data.batch);
    const changes={new:['新建链接','Created link'],reference:['发现对话文件','Found reference'],missing:['原件已移走','Original missing'],
      linked:['已关联原件','Linked original'],moved:['文件已移动','File moved'],updated:['原文件已更新','Original updated']};
    $('file-changes').replaceChildren(...data.rows.map(f=>{
      const row=node('div','file-change');row.append(node('span','soft-copy',pick(...changes[f.action])),node('span','',f.name));
      if(f.trash===0)row.append(btn('详情','Details',()=>this.guarded(()=>this.details(f.id))));
      return row;
    }));
    if(!data.rows.length)$('file-changes').append(node('p','empty',pick('本批次没有文件变更。','No file changes in this batch.')));
    const total=data.scans.find(s=>s.id===data.batch)?.changed||0;
    $('changes-prev').disabled=offset===0;$('changes-next').disabled=offset+30>=total;
    if(!$('file-activity-dialog').open)$('file-activity-dialog').showModal();
  }
  async choose(mode,id){
    const native=window.webkit?.messageHandlers?.pickLocalFiles;
    if(native){const paths=await native.postMessage(mode);if(paths?.length)await this.acceptPaths(paths,mode,id);return;}
    this.pickMode=mode;this.bindID=id;$('file-path').value='';
    $('file-path-title').textContent=mode==='folder'?t('addFolder'):mode==='bind'?pick('关联本机文件','Link local file'):t('addFile');
    $('file-path-dialog').showModal();
  }
  async acceptPaths(paths,mode,id){
    if(mode==='folder'){await this.api('/api/files/folder',{path:paths[0],enabled:true});await this.folders();}
    else {
      let last;
      for(const path of paths){last=await this.api('/api/files/add',{path,id:mode==='bind'?id:undefined});}
      if(mode==='bind')await this.details(last.id);
      this.notify(pick('已关联 '+paths.length+' 个原文件',paths.length+' original files linked'));
    }
    await this.load();
  }
  parts(type,key){return this.api('/api/export/parts?'+params({type,key}));}
  async exportDialog(type,key,preferred){
    const data=await this.parts(type,key);this.exportSource={type,key,...data};
    $('export-title').textContent=data.title;$('export-message').textContent='';
    const usePreferred=data.parts.some(p=>p.id===preferred);
    $('export-parts').replaceChildren(...data.parts.map(p=>{
      const row=node('label','check'),box=node('input');box.type='checkbox';box.value=p.id;box.checked=!usePreferred||p.id===preferred;
      const label=p.id==='original'&&type==='file'?pick('完整文档','Whole document'):
        Object.hasOwn({summary:1,transcript:1,todos:1,excerpt:1,references:1,content:1,original:1,description:1},p.id)?t(p.id):p.label==='正文'?t('noteContent'):p.label;
      row.append(box,node('span','',label));return row;
    }));
    this.exportButtons();$('file-export-dialog').showModal();
  }
  chosen(){
    const ids=new Set(Array.from($('export-parts').querySelectorAll('input:checked'),x=>x.value));
    return (this.exportSource?.parts||[]).filter(p=>ids.has(p.id));
  }
  exportButtons(){
    const n=this.chosen().length,len=this.exportSource?.parts.length||0,all=$('export-all');
    all.checked=n>0&&n===len;all.indeterminate=n>0&&n<len;all.disabled=!len;
    $('export-copy').disabled=!n||this.saving;$('export-save').disabled=!n||this.saving;
  }
  async copy(text){
    if(!text)return;
    const native=window.webkit?.messageHandlers?.clipboard;
    if(native)native.postMessage(text);else await navigator.clipboard.writeText(text);
    this.notify(t('copied'));
    if($('file-export-dialog').open)$('export-message').textContent=t('copied');
  }
  async copyFile(id){
    const promise=this.parts('file',id).then(r=>r.parts.map(p=>p.text).join('\n\n'));
    if(!window.webkit?.messageHandlers?.clipboard && typeof ClipboardItem!=='undefined' && navigator.clipboard?.write){
      await navigator.clipboard.write([new ClipboardItem({'text/plain':promise.then(text=>new Blob([text],{type:'text/plain'}))})]);
      this.notify(t('copied'));
    }else await this.copy(await promise);
  }
  async save(){
    if(this.saving||!this.exportSource)return;
    this.saving=true;this.exportButtons();$('export-message').textContent=pick('正在生成文件…','Creating file…');
    try{
      const {type,key,title}=this.exportSource,format=$('export-format').value;
      const body={type,key,format,sections:this.chosen().map(part=>part.id)};
      const name=title.replace(/[\\/:*?"<>|]/g,' ').slice(0,85)+'.'+format;
      const native=window.webkit?.messageHandlers?.saveExport,token=(await this.api('/api/session')).token;
      if(native){
        const saved=await native.postMessage({token,body,name});
        if(!saved){$('export-message').textContent=t('cancel');return;}
      }else{
        const r=await fetch('/api/export',{method:'POST',headers:{'Content-Type':'application/json','X-Knowledge-Token':token},body:JSON.stringify(body)});
        if(!r.ok)throw Error((await r.json()).error);
        const url=URL.createObjectURL(await r.blob());const a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      }
      $('export-message').textContent=pick('已导出','Exported')+' · '+name;
    }catch(e){$('export-message').textContent=e.message;}
    finally{this.saving=false;this.exportButtons();}
  }
}
