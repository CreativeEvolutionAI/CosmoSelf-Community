import {installOrbit} from './orbit.js';
import {installDesktop,installWalkthrough} from './desktop-ui.js';
import {installModelChannels} from './model-channels.js';
import {installGuide} from './setup.js';
import {language,setLanguage,locale,t,pick,format,shortTime,longTime,translate} from './i18n.js';
import {svg,node,icon,action,channelIcon,channelName,renderMarkdown,highlight,stripFront} from './ui.js';
import {KnowledgeGraph} from './graph.js';
import {ContactsUniverse} from './contacts.js';
import {MeetingBrowser} from './meetings.js';
import {ConnectorDirectory,prepareImport} from './connectors.js';
import {FileLibrary} from './files.js';

const $ = id => document.getElementById(id);
const state = {
  view:'all', folder:'', records:[], total:0, folders:[], openFolders:new Set(),
  selection:null, section:'', edit:false, status:null, token:'', loadSerial:0, readSerial:0,
  hits:[], hit:-1, toastTimer:null, searchTimer:null, initial:true, tag:'', trash:[],
};
const channelIds = ['codex','chatgpt','lark','tencent','history','imports'];
const recordSources = ['obsidian', ...channelIds];
const recordPicks=new Map(),trashPicks=new Set();
let managingRecords=false,selectionScope='';
const navItems = [['all','grid'],['library','book'],['chat','chatgpt'],['graph','people'],['contacts','graph'],['meetings','link'],
  ['artifacts','folder'],['favorites','star'],['sync','plug'],['models','plug'],['trash','trash']];
const includes = (list,value) => list.includes(value);
const route = (path, params) => path + '?' + new URLSearchParams(params);
const num = value => new Intl.NumberFormat(locale()).format(value);
const browser = navigator.userAgent.includes('ArchiveDesktop');
const hasInput = () => $('query').value.trim() || state.tag;
const special = () => ['sync','graph','contacts','meetings','trash','artifacts','chat','models'].includes(state.view);
function recordChannel(record) {
  return record.provider==='manual' ? t('manualRecord') : channelName(record.provider || record.source);
}

for (const item of document.querySelectorAll('[data-icon]')) item.innerHTML = svg(item.dataset.icon);

async function api(path, data, retrySession=true) {
  const config = data === undefined ? {cache:'no-store'} : {
    method:'POST', headers:{'Content-Type':'application/json','X-Knowledge-Token':state.token}, body:JSON.stringify(data),
  };
  const response = await fetch(path,config);
  const result = await response.json();
  if (!response.ok) {
    if(response.status===403 && data!==undefined && retrySession) {
      state.token=(await api('/api/session')).token;
      return api(path,data,false);
    }
    const error = Error(result.error || t('genericError'));
    error.code = response.status;
    throw error;
  }
  return result;
}
const handleError = error=>notify(errorText(error));
const openFromView = async path=>{
  if (!canSwitch()) return;
  if (special()) await showView('library',true);
  await openRecord(path,{focus:true});
};
const graph = new KnowledgeGraph({api,open:openFromView,error:handleError});
const contacts = new ContactsUniverse({api, openGraph:()=>showView('graph')});
$('graph-contacts').onclick=()=>showView('contacts');
const meetings = new MeetingBrowser({api,open:openFromView,error:handleError,notify});
const files = new FileLibrary({api,notify,openNote:openFromView});

const orbit=installOrbit({api,go:view=>showView(view),openNote:openFromView,notify,context:()=>{
  if(state.view==='contacts'){
    const p=contacts.people?.get(contacts.state.person);
    return {title:p?.name||t('contacts'),path:p?.cards?.length?'people:'+p.cards[0]:'',text:$('contacts-panel').innerText.slice(0,600)};
  }
  if(state.view==='graph')return {title:graph.selection?.title||t('graph'),path:graph.selection?.cluster?'':(graph.selection?.path||graph.focus||''),text:$('graph-inspector').innerText.slice(0,600)};
  if(!special()&&state.selection)return {title:state.selection.title,path:state.selection.path,text:state.selection.title};
  return {title:t(state.view),text:(state.view==='meetings'?$('meeting-rows'):document.querySelector('.main > section:not([hidden])'))?.innerText.slice(0,600)||t(state.view)};
}});

function errorText(error) {
  if (language !== 'en') return error.message ? pick(error.message,error.message) : t('genericError');
  if (error.code === 409) return /关联/.test(error.message || '')
    ? 'This note is already linked. Remove its current match first.'
    : 'This note changed on disk. Copy your edits, then reopen the note before saving.';
  if (error.code === 404) return t('disappear');
  return /[\u3400-\u9fff]/.test(error.message || '') ? t('genericError') : error.message || t('genericError');
}
function notify(message) {
  clearTimeout(state.toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  if($('toast').showPopover && !$('toast').matches(':popover-open')) $('toast').showPopover();
  state.toastTimer = setTimeout(() => {$('toast').hidePopover?.();$('toast').hidden = true;}, 3800);
}
function canSwitch() {
  return !state.edit || $('editor').value === state.selection?.text || confirm(t('discard'));
}
function options(id, entries) {
  const old = $(id).value;
  $(id).replaceChildren(...entries.map(([value,key]) => {
    const option = node('option','',t(key));
    option.value = value;
    return option;
  }));
  if (entries.some(([value]) => value === old)) $(id).value = old;
}
function languageUI() {
  document.documentElement.lang = language==='en'?'en':locale();
  document.title = t('app');
  if (browser) window.webkit?.messageHandlers?.language?.postMessage(language);
  $('locale').value=language;
  renderThemes();
  $('appearance').title=t('appearance');
  $('language').textContent = pick('EN','中文');
  $('language').setAttribute('aria-label',pick('Switch to English','切换到中文'));
  $('close-record').setAttribute('aria-label',pick('关闭记录','Close record'));
  translate();
  options('filter-kind',[['','allKinds'],['meeting','meeting'],['conversation','conversation'],['note','note']]);
  options('filter-date',[['0','allDates'],['1','today'],['7','week'],['30','month']]);
  options('sort',[['newest','newest'],['oldest','oldest'],['updated','updated']]);
  options('new-kind',[['note','note'],['meeting','meeting']]);
  updateCreateFields();
  renderDays();
  syncCenter.localize();
  renderNav();
  renderList();
  if (state.selection && !state.edit) populateReader(false);
  graph.relabel();
  contacts.localize();
  files.localize();
  meetings.filters();
  if(state.view==='meetings') meetings.draw();
  if(state.view==='trash') renderTrash();
  directory.render();
  renderConnections();
}
function renderDays() {
  const kept=$('sync-days').value || localStorage.getItem('archive-sync-days') || '7';
  $('sync-days').replaceChildren(...[7,14,30].map(n=>{
    const row=node('option','',pick(`最近 ${n} 天`,`Last ${n} days`));
    row.value=n;return row;
  }));
  $('sync-days').append(new Option(t('syncAllHistory'),'all'));
  $('sync-days').value=['7','14','30','all'].includes(kept)?kept:'7';
}
function renderNav() {
  const sourceCounts = Object.fromEntries((state.status?.sources || []).map(x=>[x.id,x.count]));
  sourceCounts.obsidian = state.status?.local_notes;
  const row = (id, glyph, isSource, count) => {
    const button = node('button','nav-item');
    button.dataset.view = id;
    button.type = 'button';
    if (state.view === id) button.setAttribute('aria-current','page');
    button.append(isSource ? channelIcon(id) : icon(glyph,'nav-icon'), node('span','nav-label',isSource ? channelName(id) : t(id)));
    if (count !== undefined) button.append(node('span','nav-count',num(count)));
    if(id==='graph'){
      button.onpointerenter=button.onfocus=()=>graph.warm();
    }
    button.onclick = () => showView(id);
    return button;
  };
  const navState=JSON.stringify([language,state.view,sourceCounts,state.status?.favorites,state.status?.trash]);
  if(navState!==state.navState) {
    $('navigation').replaceChildren(node('h2','side-heading',t('work')),
      ...navItems.map(([id,glyph])=>row(id,glyph,false,['favorites','trash'].includes(id)?state.status?.[id]:undefined)),
      node('h2','side-heading channel-heading',t('channels')),
      ...recordSources.filter(id=>id!=='imports'||sourceCounts.imports).map(id=>row(id,id,true,sourceCounts[id])));
    state.navState=navState;
  }
  const isSource = includes(recordSources,state.view);
  $('page-title').textContent = isSource ? channelName(state.view) : t(state.view);
  $('page-description').textContent = t(state.view==='obsidian' ? 'obsidianHelp' : state.view==='history' ? 'historyHelp' : isSource ? 'sourceHelp' : state.view + 'Help');
  orbit.view(state.view);
  $('folder-pane').hidden = state.view !== 'library';
  $('workspace').hidden = special();
  $('connections').hidden = state.view !== 'sync';
  $('graph-view').hidden = state.view !== 'graph';
  $('contacts-view').hidden = state.view !== 'contacts';
  $('meetings-view').hidden = state.view !== 'meetings';
  $('trash-view').hidden = state.view !== 'trash';
  $('files-view').hidden = state.view !== 'artifacts';
  $('add-note').hidden = special() && state.view !== 'meetings';
  $('sync-all').hidden = ['obsidian','imports','trash','artifacts','contacts','chat','models'].includes(state.view);
  $('sync-all').disabled = !state.token || syncCenter.submitting;
  $('sync-all').querySelector('[data-i]').textContent = t(state.view==='sync' ? 'syncStartAll' : 'syncNow');
  $('connection-link').textContent = t(state.status ? 'local' : 'disconnected');
  $('health-dot').classList.toggle('offline',!state.status);
  const live=(state.status?.sources || []).filter(row=>row.status==='running');
  const meter=$('sync-inline');
  meter.hidden=!live.length;
  meter.setAttribute('aria-label',t('syncOverview'));
  if(live.length && live.every(row=>Number.isInteger(row.progress?.total))){
    const count=live.reduce((sum,row)=>sum+row.progress.total,0);
    meter.value=count?100*live.reduce((sum,row)=>sum+row.progress.done,0)/count:100;
  }else meter.removeAttribute('value');
  if (state.view === 'library' && state.folderNavKey!==navState) {state.folderNavKey=navState;renderFolders();}
}
async function showView(view, preserve = false, fileScope='', fileTrash=false) {
  if (!preserve && !canSwitch()) return;
  if (state.view === view && !state.folder) return;
  if (!preserve) closeReader(false);
  if(state.view==='graph' && view!=='graph') graph.deactivate();
  if(state.view==='contacts' && view!=='contacts') contacts.deactivate();
  managingRecords=false;recordPicks.clear();trashPicks.clear();
  state.view = view;
  if(!preserve && ['graph','contacts','sync','obsidian'].includes(view)) history.replaceState(undefined,'','#view='+view);
  state.folder = '';
  if (!preserve) { $('query').value = ''; state.tag=''; $('tag-filter').hidden=true; }
  ++state.loadSerial;
  if (view === 'library') loadFolders();
  renderNav();
  if (view==='chat'||view==='models') return;
  if (view === 'sync') { renderConnections(); await refreshStatus(); }
  else if (view === 'graph') await graph.activate(state.status?.graph_revision);
  else if (view === 'contacts') await contacts.activate();
  else if (view === 'meetings') await meetings.activate();
  else if (view === 'trash') await loadTrash();
  else if (view === 'artifacts') await files.activate(fileScope,fileTrash);
  else await loadList({reset:true, scroll:true});
}
async function loadFolders() {
  try {
    state.folders = (await api('/api/folders')).folders;
    renderFolders();
  } catch (e) { notify(errorText(e)); }
}
function renderFolders() {
  const children = new Map();
  for (const row of state.folders) {
    const parent = row.path.split('/').slice(0,-1).join('/');
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(row);
  }
  function items(parent, level) {
    const list = node('ul','folder-tree');
    for (const folder of children.get(parent) || []) {
      const li = node('li','');
      const group = node('div','folder-row');
      const hasChildren = children.has(folder.path);
      if (hasChildren) {
        const opened = state.openFolders.has(folder.path);
        const button = action('',opened ? 'down':'up','folder-toggle' + (opened ? '' : ' collapsed'), () => {
          if (opened) state.openFolders.delete(folder.path);
          else state.openFolders.add(folder.path);
          renderFolders();
        });
        button.setAttribute('aria-label',folder.path);
        button.setAttribute('aria-expanded',String(opened));
        group.append(button);
      } else group.append(node('span','folder-spacer'));
      const btn = action(folder.path.split('/').at(-1),'folder','folder-select',() => selectFolder(folder.path));
      btn.title = folder.path;
      if (state.folder === folder.path) btn.setAttribute('aria-current','true');
      btn.append(node('span','nav-count',num(folder.count)));
      group.append(btn);
      li.append(group);
      if (state.openFolders.has(folder.path) && level < 24) li.append(items(folder.path,level+1));
      list.append(li);
    }
    return list;
  }
  const all = action(t('allFolders'),'folder','folder-select root-folder',()=>selectFolder(''));
  if (!state.folder) all.setAttribute('aria-current','true');
  $('folders').replaceChildren(all,items('',0));
}
function selectFolder(path) {
  state.folder = path;
  renderFolders();
  loadList({reset:true,scroll:true});
}
let statusSerial=0,graphWarmScheduled=false;
async function refreshStatus() {
  const serial=++statusSerial;
  try {
    const next=await api(state.view==='sync' ? '/api/status' : '/api/status?compact=1');
    if(serial!==statusSerial) return;
    state.status=next;
    if(!graphWarmScheduled && !graph.model && !graph.showing && !document.hidden &&
       !next.sources.some(source=>source.status==='running')){
      graphWarmScheduled=true;
      if(window.requestIdleCallback) window.requestIdleCallback(()=>graph.warm(),{timeout:1500});
      else setTimeout(()=>graph.warm(),200);
    }
    state.token = state.status.token;
  } catch {
    if(serial!==statusSerial) return;
    state.status = null;
  }
  renderNav();
  if (state.view === 'sync') renderConnections();
}
function recordFilters(){
  return {q:state.tag || $('query').value.trim(),source:includes(recordSources,state.view)?state.view:'',
    folder:state.view==='library'?state.folder:'',favorites:state.view==='favorites'?1:0,
    kind:$('filter-kind').value,recent:$('filter-date').value,sort:$('sort').value};
}
async function loadList({reset=false, scroll=false, quiet=false} = {}) {
  if (special()) return;
  if (quiet && (state.records.length > 40 || hasInput() || state.edit || managingRecords)) return;
  const serial = ++state.loadSerial;
  const offset = reset ? 0 : state.records.length;
  try {
    const filters=recordFilters(),scope=JSON.stringify(filters);
    if(scope!==selectionScope){selectionScope=scope;recordPicks.clear();selectionControls();}
    const result = await api(route('/api/notes',{...filters,offset}));
    if (serial !== state.loadSerial) return;
    const records = reset ? result.notes : [...state.records,...result.notes.filter(r=>!state.records.some(old=>old.path===r.path))];
    const signature = rows=>rows.map(row=>row.path+'|'+row.mtime+'|'+row.favorite).join('\n');
    const changed = state.total !== result.total || signature(state.records) !== signature(records);
    state.records = records;
    state.total = result.total;
    if (changed || !quiet) renderList();
    if (scroll) $('record-scroll').scrollTop=0;
    if (state.initial) state.initial=false;
  } catch (e) {
    if (!quiet && serial === state.loadSerial) $('record-list').replaceChildren(node('p','empty',errorText(e)));
  }
}
function selectionControls(){
  $('record-manage').textContent=t(managingRecords?'finishManage':'manage');
  $('record-bulk').hidden=!managingRecords;
  $('record-selected-count').textContent=pick('已选 '+recordPicks.size,recordPicks.size+' selected');
  $('record-bulk-trash').disabled=!recordPicks.size;
  $('record-select-all').checked=Boolean(state.total)&&recordPicks.size===state.total;
  $('record-select-all').indeterminate=recordPicks.size>0&&recordPicks.size<state.total;
}
function renderList() {
  selectionControls();
  $('record-count').textContent = num(state.total);
  $('more').hidden = state.records.length >= state.total;
  const list = [];
  let day='';
  for (const record of state.records) {
    const time = $('sort').value === 'updated' ? record.mtime:record.event;
    const group = format(time,{year:'numeric',month:'short',day:'numeric',weekday:'short'});
    if (day !== group) { list.push(node('h3','date-group',group)); day=group; }
    const button = node('button','record-row');
    button.type='button';
    button.dataset.path=record.path;
    if (state.selection?.path === record.path) button.setAttribute('aria-current','true');
    const text = node('span','record-text');
    const title = node('span','record-title',record.title);
    const meta = node('span','record-meta');
    meta.append(node('span','source-label tone-'+record.source,recordChannel(record)),node('span','','·'),
      node('span','',record.source==='lark' ? longTime(record.event) : shortTime(time)));
    if (record.favorite) meta.append(icon('star','small-star'));
    text.append(title);
    if (record.preview) text.append(node('span','record-description',record.preview));
    text.append(meta);
    button.append(channelIcon(record.provider && record.provider!=='manual' ? record.provider : record.source,'tile'),text);
    if(managingRecords){
      const row=node('div','record-pick-row'),box=node('input');
      box.type='checkbox';box.checked=recordPicks.has(record.path);box.setAttribute('aria-label',record.title);
      box.onchange=()=>{if(box.checked)recordPicks.set(record.path,record.revision);else recordPicks.delete(record.path);selectionControls();};
      button.onclick=()=>box.click();row.append(box,button);list.push(row);
    }else{button.onclick=()=>openRecord(record.path);list.push(button);}
  }
  $('record-list').replaceChildren(...(list.length ? list:[node('p','empty',t('noRecords'))]));
}

function updateURL(path) {
  const next = path ? '#record=' + encodeURIComponent(path) : location.pathname;
  history.replaceState(undefined,'',next);
}
async function openRecord(path,{edit=false,focus=false}={}) {
  if (!canSwitch()) return;
  const serial = ++state.readSerial;
  setEdit(false);
  $('reader-empty').hidden=true;
  $('reader-detail').hidden=false;
  $('workspace').classList.add('show-reader');
  $('reader-title').textContent=t('loading');
  $('reader-body').replaceChildren(node('p','empty',t('loading')));
  $('reader').classList.add('reading');
  try {
    const record = await api(route('/api/note',{path}));
    if (serial!==state.readSerial) return;
    state.selection=record;
    state.section=initialSection(record);
    $('find-text').value='';
    updateURL(path);
    renderList();
    populateReader();
    if (edit) setEdit(true);
    else if (focus) $('reader-body').focus();
  } catch (e) {
    if (serial!==state.readSerial) return;
    closeReader();
    notify(errorText(e));
  } finally {
    if (serial===state.readSerial) $('reader').classList.remove('reading');
  }
}
function closeReader(check=true) {
  if (check && !canSwitch()) return;
  ++state.readSerial;
  const previous=state.selection?.path;
  state.selection=null;
  setEdit(false);
  $('reader').classList.remove('reading');
  $('reader-detail').hidden=true;
  $('reader-empty').hidden=false;
  $('workspace').classList.remove('show-reader');
  updateURL(null);
  renderList();
  if (check && previous) Array.from($('record-list').querySelectorAll('.record-row')).find(el=>el.dataset.path===previous)?.focus();
}
function initialSection(record) {
  return record.kind==='meeting' ? ['summary','transcript','excerpt','todos','content'].find(key=>record.sections[key]) || 'content':'content';
}
function readerSections(record) {
  if (record.kind==='meeting' && record.source==='history') return ['excerpt','todos','references','content'];
  if (record.kind==='meeting' && record.source==='obsidian') return ['content','links'];
  if (record.kind==='meeting') return ['summary','transcript','todos','content'];
  if (record.kind==='conversation') return ['content',...(record.sections.answer ? ['answer']:[])];
  return ['content','links'];
}
function populateReader(resetScroll=true) {
  const r=state.selection;
  if (!r) return;
  $('reader-title').textContent=r.title;
  $('record-files').hidden=!['codex','chatgpt'].includes(r.source);
  $('reader-channel').replaceChildren(channelIcon(r.provider && r.provider!=='manual' ? r.provider : r.source),node('span','',recordChannel(r)));
  $('reader-location').textContent=r.path.split('/').slice(0,-1).join(' / ');
  const time = [[r.event_kind==='minutes_created' ? 'minutesCreated' : r.event_kind==='source' ? 'sourceTime':'fileTime',r.event],['updatedTime',r.mtime],['syncedTime',r.synced]]
    .filter(([,value])=>value);
  $('reader-meta').replaceChildren(...time.map(([key,value])=>{
    const item=node('div','');
    item.append(node('dt','',t(key)),node('dd','',longTime(value)));
    item.title=t('zone');
    return item;
  }));
  $('origin').hidden=!r.sourceUrl;
  if (r.sourceUrl) $('origin').href=r.sourceUrl;
  $('obsidian').href=r.obsidian;
  const meetingStrip=$('related-meeting');
  meetingStrip.dataset.path=r.path;
  meetings.panel(r,meetingStrip);
  renderFavorite();
  $('reader-tabs').replaceChildren(...readerSections(r).map(key=>{
    const button=action(t(key==='content' && r.kind==='note' ? 'noteContent':key),'','reader-tab',()=>pickSection(key));
    button.setAttribute('role','tab');
    button.setAttribute('aria-selected',String(state.section===key));
    return button;
  }));
  if (!state.edit) paintSection(resetScroll);
}
function pickSection(key) {
  if (state.section===key) return;
  state.section=key;
  $('find-text').value='';
  populateReader();
}
function renderFavorite() {
  if (!state.selection) return;
  const value=state.selection.favorite;
  $('favorite').replaceChildren(icon('star',value?'starred':''),node('span','',t(value?'unfavorite':'favorite')));
  $('favorite').setAttribute('aria-pressed',String(value));
}
function textOf(record,key) {
  return key==='content' ? record.sections.content || stripFront(record.text):record.sections[key] || '';
}
function paintSection(resetScroll=true) {
  const r=state.selection;
  if (!r) return;
  const body=$('reader-body');
  const previous=body.scrollTop;
  $('reader-tools').hidden=state.section==='links';
  if (state.section==='links') linksPanel(r);
  else {
    const text=textOf(r,state.section);
    if (text) renderMarkdown(body,text,r.path,target=>openWiki(r.path,target));
    else body.replaceChildren(node('p','empty',t('noSection')));
    if (!resetScroll) body.scrollTop=previous;
    else body.scrollTop=0;
    paintFind(false);
  }
}
async function openWiki(path,target) {
  try {
    const options=(await api(route('/api/resolve',{path,target}))).notes;
    if (options.length===1) {
      await openRecord(options[0].path,{focus:true});
      const heading=target.split('#')[1]?.trim().toLowerCase();
      if (heading) Array.from($('reader-body').querySelectorAll('h1,h2,h3,h4,h5,h6')).find(x=>x.textContent.trim().toLowerCase()===heading)?.scrollIntoView();
    } else if (options.length) {
      $('reader-body').prepend(node('p','soft-copy',t('selectLink')),...options.map(note=>
        action(note.title,'link','link-item',()=>openRecord(note.path,{focus:true}))));
    } else notify(t('unsupportedLink'));
  } catch (e) { notify(errorText(e)); }
}
async function linksPanel(record) {
  const body=$('reader-body');
  body.replaceChildren();
  if (record.tags.length) {
    body.append(node('h3','',t('tags')));
    const tags=node('div','tag-list');
    for (const label of record.tags) tags.append(action('#'+label,'','button compact chip',()=>filterTag(label)));
    body.append(tags);
  }
  if (Object.keys(record.properties).length) {
    body.append(node('h3','',t('properties')));
    const dl=node('dl','property-list');
    for (const [key,value] of Object.entries(record.properties)) {
      dl.append(node('dt','',key),node('dd','',typeof value==='string'?value:JSON.stringify(value)));
    }
    body.append(dl);
  }
  body.append(node('h3','',t('backlinks')));
  const links=node('div','link-list',t('loading')); body.append(links);
  try {
    const result=await api(route('/api/backlinks',{path:record.path}));
    if (state.selection?.path!==record.path || state.section!=='links') return;
    links.replaceChildren(...(result.notes.length ? result.notes.map(note=>action(note.title,'link','link-item',()=>openRecord(note.path,{focus:true})))
      : [node('p','soft-copy',t('noLinks'))]));
  } catch (e) { links.textContent=errorText(e); }
}
async function filterTag(value) {
  if (state.view!=='library') await showView('library',true);
  state.tag=value;
  $('query').value='';
  $('tag-filter').textContent='#'+value+' ×';
  $('tag-filter').hidden=false;
  loadList({reset:true,scroll:true});
}
function paintFind(move=true) {
  state.hits=highlight($('reader-body'),$('find-text').value.trim());
  state.hit=state.hits.length ? 0:-1;
  drawHit(move);
}
function drawHit(move) {
  state.hits.forEach((mark,index)=>mark.classList.toggle('current-match',state.hit===index));
  $('find-count').textContent=$('find-text').value.trim() ? (state.hit+1)+' / '+state.hits.length:'';
  $('prev-hit').disabled=$('next-hit').disabled=!state.hits.length;
  if (move && state.hit>=0) state.hits[state.hit].scrollIntoView({block:'center'});
}
function navigateHit(step) {
  if (!state.hits.length) return;
  state.hit=(state.hit+step+state.hits.length)%state.hits.length;
  drawHit(true);
}
function setEdit(value) {
  state.edit=value;
  $('edit-view').hidden=!value;
  $('reader-tabs').hidden=value;
  $('reader-body').hidden=value;
  $('reader-tools').hidden=value || state.section==='links';
  $('edit').disabled=value;
  $('remove-record').disabled=value;
  $('record-manage').disabled=value;
  $('record-export').disabled=value;
  $('edit-alert').hidden=true;
  if (value && state.selection) {
    $('editor').value=state.selection.text;
    $('editor').focus();
  }
}
async function save() {
  const current=state.selection;
  if (!current || !state.edit) return;
  $('save').disabled=true;
  try {
    const r=await api('/api/note',{path:current.path,version:current.version,text:$('editor').value});
    if (state.selection?.path!==current.path) return;
    state.selection=r;
    setEdit(false);
    populateReader();
    await loadList({reset:true});
    notify(t('saved'));
  } catch (e) {
    $('edit-alert').textContent=errorText(e);
    $('edit-alert').hidden=false;
  } finally { $('save').disabled=false; }
}
async function copyCurrent() {
  const r=state.selection;
  if (!r) return;
  const selected=state.section==='links' ? 'content':state.section;
  const body=state.edit ? $('editor').value:textOf(r,selected);
  const text=[r.title,recordChannel(r)+' · '+longTime(r.event),r.sourceUrl,body].filter(Boolean).join('\n\n');
  try {
    if (browser && window.webkit?.messageHandlers?.clipboard) window.webkit.messageHandlers.clipboard.postMessage(text);
    else await navigator.clipboard.writeText(text);
    notify(t('copied'));
  } catch { notify(t('copyFail')); }
}

const statuses = {
  reading:'syncCurrent', pending:'syncWait', saved:'syncSaved', unchanged:'syncUnchanged',
  partial:'syncPartial', metadata:'syncMetadata', blocked:'syncBlocked',
  error:'syncError', empty:'syncEmptyContent', unfinished:'syncUnfinished',
};
const review = new Set(['partial','metadata','blocked','error','empty','unfinished']);
const order = Object.keys(statuses);
const pageSize = 10;
const number = n => new Intl.NumberFormat(locale()).format(n);
const range = days => days ? pick(`最近 ${days} 天`,`Last ${days} days`) : t('syncAllHistory');
const active = source => source.progress || source;

function showReason(message) {
  if (language!=='en' || !/[\u3400-\u9fff]/.test(message)) return pick(message,message);
  if (/当前账号没有|权限不足/.test(message)) return 'This account cannot read the source artifact.';
  if (/截断/.test(message)) return 'The desktop connector truncated part of the conversation.';
  if (/超时/.test(message)) return 'The source request timed out.';
  if (/无法访问此对话/.test(message)) return 'The desktop connector cannot access this conversation.';
  if (/额度.*上限/.test(message)) return 'The source has reached its request quota.';
  if (/读取被限流/.test(message)) return 'The source paused reads because of its rate limit. Progress was saved.';
  if (/页面读取/.test(message)) return 'Some conversation pages could not be read.';
  if (/无可读正文|未返回可读正文/.test(message)) return t('syncEmptyContent');
  if (/未返回|未生成/.test(message)) {
    const parts = [/(纪要|总结)/.test(message) && 'notes', /逐字稿/.test(message) && 'transcript'].filter(Boolean);
    return parts.length ? 'Source did not return '+parts.join(' or ')+'.' : t('missingArtifacts');
  }
  if (/授权|登录/.test(message)) return 'Sign in again to refresh source authorization.';
  if (/无法写入/.test(message)) return 'The record could not be saved locally.';
  if (/没有新的/.test(message)) return t('syncHealthy');
  if (/官方导出/.test(message)) return 'Manual JSON import available.';
  if (/等待第一次/.test(message)) return 'Waiting for the first check.';
  return t('genericError');
}

class SyncCenter {
  constructor({sync, openNote}) {
    this.sync = sync;
    this.openNote = openNote;
    this.sources = [];
    this.page = 0;
    this.cache=new Map();
    this.submitting=false;
    try {this.watch=JSON.parse(sessionStorage.getItem('archive-transfer')||'null');} catch {this.watch=null;}
    this.signature = '';
    for (const id of ['sync-channel','sync-state','sync-batch','sync-query']) {
      $(id).addEventListener(id==='sync-query' ? 'input' : 'change', () => {
        this.page = 0;
        if(id==='sync-channel' && $('sync-batch').value.startsWith('h:') && $('sync-channel').value!==$('sync-batch').value.split(':')[1]) this.batchOptions('latest');
        if(id==='sync-channel' && $('sync-batch').value==='transfer' && this.watch?.source!=='all' && $('sync-channel').value!==this.watch?.source) this.batchOptions('latest');
        if(id==='sync-batch' && $('sync-batch').value.startsWith('h:')) $('sync-channel').value=$('sync-batch').value.split(':')[1];
        if(id==='sync-batch' && $('sync-batch').value==='transfer' && this.watch) $('sync-channel').value=this.watch.source==='all'?'':this.watch.source;
        this.redraw();
      });
    }
    $('sync-prev').onclick=()=>{this.page--;this.renderItems();};
    $('sync-next').onclick=()=>{this.page++;this.renderItems();};
  }

  saveWatch() { sessionStorage.setItem('archive-transfer',JSON.stringify(this.watch)); }
  begin(source, days) {
    this.watch={source,days,at:new Date().toISOString(),runs:{}};
    this.submitting=true;
    this.saveWatch();
    this.showWatch();
    renderNav();
  }
  showWatch() {
    this.page=0;
    $('sync-channel').value=this.watch.source==='all'?'':this.watch.source;
    $('sync-state').value='';
    $('sync-query').value='';
    this.batchOptions('transfer');
    this.redraw();
  }
  accept(runs) {
    this.watch.runs=runs;
    this.saveWatch();
    this.redraw();
  }
  failed(message) {
    this.watch.error=message;
    this.saveWatch();
    this.redraw();
  }
  redraw() {
    this.renderSummary();
    this.renderItems();
  }
  batchOptions(preferred=$('sync-batch').value||'latest') {
    const entries=[['latest',t('syncLatest')],['full',t('syncFull')]];
    if(this.watch) entries.unshift(['transfer',t('currentTransfer')]);
    const sources=state.status?.transfers||{};
    const history=Object.entries(sources).flatMap(([source,receipts])=>receipts.map(r=>({
      key:'h:'+source+':'+r.run_id,date:r.started,label:channelName(source)+' · '+longTime(r.started)+' · '+number(r.changed||0)+' '+pick('条写入','saved')
    }))).sort((a,b)=>b.date.localeCompare(a.date));
    const select=$('sync-batch');
    const signature=JSON.stringify([entries,history]);
    if(this.batchSignature!==signature) {
      this.batchSignature=signature;
      select.replaceChildren(...entries.map(([key,label])=>new Option(label,key)));
      if(history.length) {
        const group=node('optgroup');
        group.label=t('historyTransfers');
        group.append(...history.map(r=>new Option(r.label,r.key)));
        select.append(group);
      }
    }
    select.value=Array.from(select.options).some(opt=>opt.value===preferred)?preferred:'latest';
  }
  receipt(source,id) {
    if(source.progress?.run_id===id) return source.progress;
    if(source.run_id===id && !source.progress && source.finished) return {...source,status:source.batch_status||source.status};
    if(source.full_report?.run_id===id) return source.full_report;
    if(this.cache.has(id)) return this.cache.get(id);
    if(!(state.status?.transfers?.[source.id]||[]).some(r=>r.run_id===id)) {
      if(state.status && source.queued?.run_id!==id && Date.now()-Date.parse(this.watch?.at||'')>30000) {
        return {phase:'finished',items:[],status:'error',message:pick('这次任务已中断或不在保留范围内，请重新同步。','This transfer was interrupted or its receipt has expired. Start another sync.')};
      }
      return {phase:'queued',items:[],status:'queued'};
    }
    this.cache.set(id,{phase:'loading',items:[]});
    api(route('/api/transfer',{source:source.id,id})).then(result=>{
      this.cache.set(id,result);
      this.redraw();
    }).catch(e=>{
      this.cache.delete(id);
      $('sync-empty').hidden=false;
      $('sync-empty').textContent=errorText(e);
    });
    return this.cache.get(id);
  }
  batches() {
    const batch=$('sync-batch').value;
    const channel=$('sync-channel').value;
    const rows=[];
    for (const source of this.sources) {
      if (channel && source.id!==channel) continue;
      let run;
      if(batch==='transfer') {
        const id=this.watch?.runs?.[source.id];
        if(source.id==='imports' && this.watch?.importRuns?.length) {
          for(const batchId of this.watch.importRuns) rows.push({source,run:this.receipt(source,batchId)});
          continue;
        }
        if(id) run=this.receipt(source,id);
      } else if(batch.startsWith('h:')) {
        const [,key,id]=batch.split(':');
        if(source.id===key) run=this.receipt(source,id);
      } else if(batch==='full') {
        run=source.progress?.days===null ? source.progress : source.full_report;
      } else run=active(source);
      if(run) rows.push({source,run});
    }
    return rows;
  }

  localize() {
    const select = (id, options) => {
      const old=$(id).value;
      $(id).replaceChildren(...options.map(([value,label])=>new Option(label,value)));
      if (options.some(([value])=>value===old)) $(id).value=old;
    };
    select('sync-channel',[['',t('syncAllSources')], ...channelIds
      .map(id=>[id,channelName(id)])]);
    this.batchOptions($('sync-batch').value || (this.watch?'transfer':'latest'));
    select('sync-state',[['',pick('全部状态','All statuses')],['pending',t('syncActive')],
      ['written',t('syncSaved')],['uploaded',t('upload')],['review',t('syncReview')],['unchanged',t('syncUnchanged')]]);
    this.signature = '';
  }

  render(status) {
    if(this.trashCount!==status?.trash) this.cache.clear();
    this.trashCount=status?.trash;
    this.sources=(status?.sources||[]).filter(source=>source.id!=='imports' || source.count || source.run_id);
    this.batchOptions();
    const login=status?.tencent_login;
    const index=status?.file_index;
    if(index){
      $('sync-file-status').textContent=index.running?pick('正在检查原文件 · 已检查 '+index.checked+' 项','Checking original files · '+index.checked+' checked'):
        index.error?pick('本轮文件索引需要重试','File index needs another check'):
        index.finished?pick(index.linked+' 个本机链接 · '+index.cloud+' 个对话文件待关联 · 本轮 '+index.changed+' 项变更',
          index.linked+' local links · '+index.cloud+' conversation files to link · '+index.changed+' changes'):t('checking');
    }
    if(this.watch?.login && this.watch.login===login?.started && login.status==='authorized' && this.watch.runs.tencent!==login.run_id) {
      this.watch.runs={tencent:login.run_id};this.saveWatch();
    }
    const signature=JSON.stringify([language,this.sources,status?.conflicts,status?.trash,login,status?.transfers,this.watch]);
    if (signature===this.signature) return;
    this.signature=signature;
    this.renderSummary();
    $('channel-status').replaceChildren(...this.sources.filter(source=>source.id!=='imports').map(source=>this.channelRow(source)));
    if (!this.sources.length) $('channel-status').append(node('p','empty',t('disconnected')));
    $('sync-context').textContent=t('syncLocal')+(status?.conflicts ? ' '+pick(
      `有 ${status.conflicts} 条来源更新另存为独立笔记。`,`${status.conflicts} incoming updates were saved as separate notes.`) : '');
    this.renderItems();
  }

  renderSummary() {
    const rows=this.batches();
    const watching=$('sync-batch').value==='transfer' && this.watch;
    const login=state.status?.tencent_login||{};
    const awaitingLogin=login.status==='waiting' && (watching?.login===login.started || rows.some(({source,run})=>source.id==='tencent' && run.detail==='awaitTencent'));
    const expired=watching?.login && watching.login===login.started && login.status==='expired';
    const live=rows.filter(({run})=>['reading','listing'].includes(run.phase));
    const queued=rows.some(({run})=>run.phase==='queued'||run.phase==='loading');
    const metrics={syncFound:0,syncActive:0,syncSaved:0,syncReview:0};
    for(const {run} of rows) {
      metrics.syncFound+=run.items?.length ?? run.scanned ?? 0;
      metrics.syncSaved+=run.changed||0;
      metrics.syncActive+=(run.counts?.pending||0)+(run.counts?.reading||0);
      metrics.syncReview+=(run.items||[]).filter(item=>review.has(item.status)).length;
    }
    $('sync-stats').replaceChildren(...Object.entries(metrics).map(([label,value],i)=>{
      const tile=node('button','sync-stat sync-stat-'+i);
      tile.type='button';
      tile.onclick=()=>{
        $('sync-state').value=['','pending','written','review'][i];
        this.page=0;
        this.renderItems();
        $('activity-panel').scrollIntoView({block:'start'});
      };
      tile.append(node('span','',t(label)),node('strong','',number(value)));
      return tile;
    }));
    const bad=rows.find(({run})=>['auth','limited','error'].includes(run.status));
    const partial=rows.some(({run})=>run.status==='partial');
    const running=Boolean(live.length || queued || (watching && this.submitting) || awaitingLogin);
    const health=$('sync-health');
    const problem=watching?.error || expired;
    const tone=problem?'error':awaitingLogin?'auth':running?'running':bad?.run.status||(partial?'partial':'ok');
    health.className='status tone-status-'+tone;
    health.textContent=problem?t('syncError'):awaitingLogin?t('waitLogin'):this.submitting&&watching?pick('正在提交','Submitting')
      :live.length?t('syncCurrent'):queued?t('syncWait'):bad?t(bad.run.status):partial?pick('已结束 · 有待补内容','Finished · some content missing')
      :rows.length?pick('已完成','Completed'):t('syncNoActive');
    const detail=$('transfer-detail');
    const single=rows.length===1?rows[0]:null;
    const focused=watching || $('sync-batch').value.startsWith('h:') || $('sync-channel').value;
    detail.hidden=!focused;
    detail.replaceChildren();
    if(focused) {
      const source=watching?.source||single?.source.id||$('sync-channel').value;
      const heading=node('div','transfer-route');
      heading.append(source && source!=='all'?channelIcon(source):icon('sync'),
        node('strong','',source && source!=='all'?channelName(source):t('syncAllSources')),
        node('span','route-arrow','→'),channelIcon('obsidian'),node('strong','',t('library')));
      const details=[watching?.at || single?.run.started, !running && single?.run.finished].filter(Boolean);
      const times=details.map((d,i)=>(i?pick('完成','Finished'):pick('开始','Started'))+' '+shortTime(d));
      const outgoing=rows.filter(({run})=>run.direction==='outgoing').reduce((n,{run})=>n+(run.changed||0),0);
      const footer=node('p','soft-copy',[...times, t('upload')+' '+number(outgoing)+' '+pick('条','records')].join(' · '));
      const steps=node('ol','transfer-steps');
      const reading=live.some(({run})=>run.phase==='reading');
      const finished=rows.length>0 && !running && !problem && !bad;
      const labels=[pick('查找记录','Find records'),pick('读取并核对内容','Read & compare'),pick('写入本地知识库','Save to local library')];
      labels.forEach((label,i)=>{
        const step=node('li','',label);
        const engaged=i===0?live.length>0:i===1?reading:reading && metrics.syncSaved>0;
        step.dataset.state=finished || (i===0 && reading)?'done':engaged?'active':'idle';
        steps.append(step);
      });
      detail.append(heading,steps,footer);
      let msg=watching?.error;
      if(watching?.importing) {
        const {provider,processed,total}=watching.importing;
        msg=channelName(provider)+' · '+pick('已检查 ','Checked ')+number(processed)+' / '+number(total);
      }
      if(!msg && awaitingLogin) msg=pick('请在浏览器完成腾讯会议授权。授权成功后自动继续本次范围。','Finish signing in to Tencent Meeting in your browser. This transfer will resume automatically.');
      if(!msg && expired) msg=pick('本次授权未完成，可以重新打开授权页。','Sign-in was not completed. Open the sign-in page to try again.');
      if(!msg && bad) msg=channelName(bad.source.id)+' · '+showReason(bad.run.message||t(bad.run.status));
      if(!msg && watching && !state.status && !this.submitting) msg=t('disconnected');
      if(msg) detail.append(node('p','transfer-notice',msg));
      if((bad?.source.id==='tencent' && bad.run.status==='auth' || expired) && !awaitingLogin) {
        detail.append(action(t('reauthorize'),'arrow','button compact',signInTencent));
      }
    }
    const meter=$('sync-overall');
    meter.hidden=!running;
    const known=live.length && !queued && live.every(({run})=>Number.isInteger(run.total));
    const done=live.reduce((n,{run})=>n+run.done,0), total=live.reduce((n,{run})=>n+run.total,0);
    if(known) meter.value=total?done/total*100:100; else meter.removeAttribute('value');
    const listing=live.find(({run})=>run.phase==='listing');
    const summary=listing ? channelName(listing.source.id)+' · '+t(listing.run.detail||'listing')
      :known ? pick('读取并写入 · 已处理 '+number(done)+' / '+number(total)+' 条','Reading and saving · '+number(done)+' / '+number(total)+' processed')
      :queued ? (rows.every(({source})=>source.id==='chatgpt')?t('syncDeskWait'):t('syncFollowup'))
      :focused?pick('在记录明细中可按写入、已是最新或需关注筛选。','Filter record activity by saved, up to date or needs attention.')
      :t('syncLatestStats');
    $('sync-summary').textContent=summary;
  }

  channelRow(source) {
    const row=node('div','connection-row');
    const name=node('div','connection-name');
    name.append(channelIcon(source.id,'tile'),node('strong','',channelName(source.id)));
    const details=node('div','connection-details');
    const run=source.progress;
    let label=t(source.status);
    let text=showReason(source.message || '');
    if (run) {
      label=t(run.phase==='listing' ? 'listing' : 'reading');
      text=Number.isInteger(run.total)
        ? pick(`${range(run.days)} · 已处理 ${number(run.done)}/${number(run.total)} · 已写入 ${number(run.changed)}`,
               `${range(run.days)} · ${number(run.done)}/${number(run.total)} processed · ${number(run.changed)} saved`)
        : pick(`${range(run.days)} · ${t(run.detail||'listing')} · 已发现 ${number(run.items.length)} 条`,
               `${range(run.days)} · ${t(run.detail||'listing')} · ${number(run.items.length)} found`);
    } else if (source.queued && source.status !== 'limited') {
      label=t('syncWait');
      text=t(source.id==='chatgpt' ? 'syncDeskWait' : 'syncFollowup')+' · '+range(source.queued.days);
    } else if (Number.isInteger(source.scanned)) {
      text=pick(`检查 ${number(source.scanned)} 条 · 写入 ${number(source.changed)} 条`,
                `${number(source.scanned)} checked · ${number(source.changed)} saved`);
      if (!source.items?.length && ['auth','error','partial','limited'].includes(source.status)) text+=' · '+showReason(source.message);
    }
    const badge=node('span','status tone-status-'+(source.queued && source.status!=='limited'?'running':source.status),label);
    details.append(node('p','progress-message',text));
    if(source.id==='tencent'){
      const health=state.status?.tencent_login?.health;
      if(health?.refresh_until && health.status==='ok') details.append(node('p','soft-copy',pick('滚动续期到','Rolling authorization through')+' '+longTime(health.refresh_until)));
    }
    if(!run && source.last_ok && ['auth','limited','error'].includes(source.status)) {
      details.append(node('p','soft-copy',pick('上次成功连接','Last successful connection')+' · '+longTime(source.last_ok)));
    }
    if (run) {
      const bar=node('progress','sync-meter channel-progress');
      bar.max=Math.max(1,run.total||0);
      bar.setAttribute('aria-label',channelName(source.id)+' · '+t('syncOverview'));
      if (Number.isInteger(run.total)) bar.value=run.total?run.done:1;
      details.append(bar);
      if (source.queued) details.append(node('p','soft-copy',t('syncFollowup')+' · '+range(source.queued.days)));
    }
    if (source.queued && source.status==='limited' && !run) {
      details.append(node('p','soft-copy',showReason(source.message)+' · '+t('syncFollowup')));
    }
    const clock=node('div','connection-clock');
    const checked=node('span','',shortTime(source.time));
    checked.title=t('syncLastCheck')+' · '+longTime(source.time);
    clock.append(checked,node('small','',pick(`每 ${source.interval_minutes} 分钟`,`Every ${source.interval_minutes} min`)));
    const actions=node('div','sync-channel-actions');
    const syncButton=action(run?t('syncCurrent'):t('syncNow'),'sync','button compact',()=>this.sync(source.id));
    syncButton.disabled=this.submitting;
    actions.append(syncButton);
    if(source.id==='tencent' && (source.status==='auth' || state.status?.tencent_login?.status==='waiting')) {
      const waiting=state.status.tencent_login?.status==='waiting';
      const loginButton=action(t(waiting?'waitLogin':'reauthorize'),'arrow','button compact',signInTencent);
      loginButton.disabled=waiting || this.loginBusy;
      actions.append(loginButton);
    }
    if (source.id==='chatgpt') actions.append(action(t('import'),'import','button compact',()=>openImport('chatgpt')));
    const footer=node('div','connection-footer');
    footer.append(clock,actions);
    row.append(name,badge,details,footer);
    return row;
  }

  renderItems() {
    const openPaths=new Set(Array.from($('sync-items').querySelectorAll('details[open]'),el=>el.dataset.path));
    const filter=$('sync-state').value;
    const query=$('sync-query').value.trim().toLocaleLowerCase();
    const items=this.batches().flatMap(({source,run})=>{
      return (run.items||[]).map(item=>({...item,source:source.id,direction:run.direction||'incoming'}));
    }).filter(item=>{
      if (query && !(item.title||'').toLocaleLowerCase().includes(query)) return false;
      if (filter==='pending') return ['pending','reading'].includes(item.status);
      if (filter==='written') return item.wrote||item.status==='saved';
      if (filter==='uploaded') return item.direction==='outgoing' && (item.wrote||item.status==='saved');
      if (filter==='review') return review.has(item.status);
      return !filter||item.status===filter;
    }).sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status) || (b.date||'').localeCompare(a.date||''));
    const pages=Math.max(1,Math.ceil(items.length/pageSize));
    this.page=Math.max(0,Math.min(this.page,pages-1));
    const offset=this.page*pageSize;
    $('sync-items').replaceChildren(...items.slice(offset,offset+pageSize).map(item=>{
      const row=node('tr','sync-record');
      const name=node('td','sync-record-name');
      const title=item.title||t('untitled');
      const record=item.path ? action(title,'note','sync-record-link',()=>this.openNote(item.source,item.path))
        : node('span','sync-record-title',title);
      record.title=title;
      name.append(record);
      const channel=node('td','sync-record-channel');
      channel.append(channelIcon(item.provider||item.source),node('span','',channelName(item.provider||item.source)));
      const date=node('td','sync-record-date',longTime(item.date));
      const result=node('td','sync-record-result');
      result.append(node('span','sync-item-state sync-item-'+item.status,t(statuses[item.status]||'syncUnfinished')));
      const operation={created:'operationNew',updated:'operationUpdate',copy:'operationCopy'}[item.operation];
      const information=[operation && t(operation),...(item.artifacts||[]).map(t)];
      if(item.wrote && item.status!=='saved' && !operation) information.unshift(t('syncSaved'));
      if(information.filter(Boolean).length) result.append(node('span','sync-record-detail',information.filter(Boolean).join(' · ')));
      if (item.reason) {
        const reason=node('span','sync-record-reason',showReason(item.reason));
        reason.title=reason.textContent;
        result.append(reason);
      }
      if(item.path && (item.wrote || item.status==='saved')) {
        const destination=node('details','record-destination');
        destination.dataset.path=item.path;
        destination.open=openPaths.has(item.path);
        destination.append(node('summary','',pick('写入位置','Saved location')),node('code','',item.path));
        result.append(destination);
      }
      row.append(name,channel,date,result);
      return row;
    }));
    $('sync-empty').textContent=filter==='uploaded'
      ? pick('这个范围内向来源平台上传了 0 条。可在「'+t('syncSaved')+'」查看本机归档。','No uploads to the source in this scope. Choose “'+t('syncSaved')+'” to see local writes.')
      :t('syncEmpty');
    $('sync-empty').hidden=items.length>0;
    $('sync-items').closest('table').hidden=!items.length;
    $('sync-item-count').textContent=items.length
      ? pick(`第 ${number(offset+1)}–${number(Math.min(offset+pageSize,items.length))} 条，共 ${number(items.length)} 条`,
             `${number(offset+1)}–${number(Math.min(offset+pageSize,items.length))} of ${number(items.length)} records`) : '';
    $('sync-prev').disabled=this.page===0;
    $('sync-next').disabled=this.page>=pages-1;
  }
}

const syncCenter=new SyncCenter({sync,openNote:async(source,path)=>{
  await showView(source);
  await openRecord(path,{focus:true});
}});
function renderConnections() {
  syncCenter.render(state.status);
}

function selectedDays() {
  const value=$('sync-days').value;
  return value==='all'?null:Number(value||7);
}

async function sync(source) {
  if(document.documentElement.classList.contains('demo-workspace')){
    notify(pick('演示库使用虚构数据。连接自己的知识库后可同步真实来源。','This demo uses fictional records. Open your own vault to sync live sources.'));
    return;
  }
  if (syncCenter.submitting || (state.view!=='sync' && !canSwitch())) return;
  const days=selectedDays();
  if(state.view!=='sync') {
    closeReader(false);
    await showView('sync',true);
  }
  syncCenter.begin(source,days);
  $('connections').scrollTop=0;
  try {
    if (!state.token) state.token=(await api('/api/session')).token;
    const result=await api('/api/sync',{source,days});
    syncCenter.accept(result.runs);
  } catch(e) {
    syncCenter.failed(errorText(e));
  } finally {
    syncCenter.submitting=false;
    renderNav();
    await refreshStatus();
  }
}

async function signInTencent() {
  if (syncCenter.loginBusy || state.status?.tencent_login?.status==='waiting') return;
  syncCenter.loginBusy=true;
  try {
    const days=selectedDays();
    const result=await api('/api/tencent-auth',{days});
    syncCenter.begin('tencent',days);
    syncCenter.submitting=false;
    syncCenter.watch.login=result.started;
    syncCenter.saveWatch();
    await refreshStatus();
    $('connections').scrollTop=0;
  } catch(e) { notify(errorText(e)); }
  finally {syncCenter.loginBusy=false;}
}

const themeNames={graphite:['石墨','Graphite'],ocean:['海蓝','Ocean'],jade:['松绿','Jade'],iris:['鸢紫','Iris'],night:['夜色','Night']};
function setTheme(theme) {
  const value=Object.hasOwn(themeNames,theme)?theme:'graphite';
  document.documentElement.dataset.theme=value;
  document.documentElement.classList.toggle('theme-dark',value==='night');
  if(browser) window.webkit?.messageHandlers?.appearance?.postMessage(value==='night'?'dark':'light');
  localStorage.setItem('archive-theme',value);
  renderThemes();
  if(state.view==='graph') graph.draw();
}
function renderThemes() {
  const selected=document.documentElement.dataset.theme||'graphite';
  $('themes').replaceChildren(...Object.entries(themeNames).map(([id,label])=>{
    const btn=action(pick(...label),'','theme-choice',()=>setTheme(id));
    btn.dataset.swatch=id;
    btn.setAttribute('aria-pressed',String(id===selected));
    return btn;
  }));
}
$('appearance').onclick=()=>$('appearance-dialog').showModal();
function setGlass(value){
  document.documentElement.dataset.glass=value?'on':'off';
  $('glass-toggle').checked=value;
  localStorage.setItem('archive-glass',value?'on':'off');
}
$('glass-toggle').onchange=()=>setGlass($('glass-toggle').checked);
setGlass(localStorage.getItem('archive-glass')!=='off');
$('record-export').onclick=()=>{if(state.selection) files.exportDialog('record',state.selection.path,state.section).catch(handleError);};
$('record-files').onclick=()=>{if(state.selection) showView('artifacts',false,state.selection.path).catch(handleError);};
$('open-file-trash').onclick=()=>showView('artifacts',false,'',true).catch(handleError);
$('sync-file-link').onclick=()=>showView('artifacts').catch(handleError);
$('appearance-close').onclick=()=>$('appearance-dialog').close();
$('locale').onchange=()=>{setLanguage($('locale').value);languageUI();};
for(const btn of document.querySelectorAll('[data-jump]')) {
  btn.onclick=()=>$(btn.dataset.jump).scrollIntoView({block:'start'});
}
let importProvider='';
function openImport(provider='') {
  importProvider=provider;
  $('import-file').click();
}
const directory=new ConnectorDirectory(openImport,async value=>{
  try {
    if(browser && window.webkit?.messageHandlers?.clipboard) window.webkit.messageHandlers.clipboard.postMessage(value);
    else await navigator.clipboard.writeText(value);
    notify(t('copied'));
  } catch { notify(t('copyFail')); }
});
function keyboard(event) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='f') {
    event.preventDefault();
    (state.selection&&!state.edit&&state.section!=='links' ? $('find-text'):$('query')).focus();
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='s' && state.edit) {
    event.preventDefault(); save();
  }
  if (event.key==='Escape' && !state.edit && state.selection && !document.querySelector('dialog[open]')) closeReader();
}
window.archiveFocusFind = () => (state.selection&&!state.edit&&state.section!=='links' ? $('find-text'):$('query')).focus();
document.addEventListener('keydown',keyboard);
$('language').onclick=()=>{setLanguage(language==='en' ? 'zh':'en');languageUI();};
$('connection-link').onclick=()=>showView('sync');
$('sync-all').onclick=()=>sync(channelIds.includes(state.view)?state.view:'all');
$('sync-days').onchange=()=>localStorage.setItem('archive-sync-days',$('sync-days').value);
$('record-graph').onclick=()=>{
  if(!state.selection || !canSwitch()) return;
  graph.setLocal(state.selection.path);
  showView('graph',true);
};
$('more').onclick=()=>loadList();
for (const id of ['filter-kind','filter-date','sort']) $(id).onchange=()=>loadList({reset:true,scroll:true});
$('query').oninput=()=>{
  state.tag='';$('tag-filter').hidden=true;
  clearTimeout(state.searchTimer);
  state.searchTimer=setTimeout(()=>loadList({reset:true,scroll:true}),210);
};
$('tag-filter').onclick=()=>{state.tag='';$('tag-filter').hidden=true;loadList({reset:true,scroll:true});};
$('close-record').onclick=()=>closeReader();
$('find-text').oninput=()=>paintFind();
$('find-text').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();navigateHit(e.shiftKey ? -1:1);}};
$('prev-hit').onclick=()=>navigateHit(-1);
$('next-hit').onclick=()=>navigateHit(1);
$('edit').onclick=()=>setEdit(true);
$('cancel').onclick=()=>{if(canSwitch()){setEdit(false);populateReader(false);}};
$('save').onclick=save;
$('copy').onclick=copyCurrent;
$('favorite').onclick=async()=>{
  const current=state.selection;
  if (!current) return;
  try {
    const r=await api('/api/favorite',{path:current.path,enabled:!current.favorite});
    if(state.selection?.path===current.path){current.favorite=r.favorite;renderFavorite();}
    await Promise.all([refreshStatus(),loadList({reset:true})]);
  } catch (e) {notify(errorText(e));}
};
$('add-note').onclick=()=>{
  $('create-form').reset();
  $('new-kind').value=['lark','tencent','history','meetings'].includes(state.view) ? 'meeting':'note';
  $('new-date').value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);
  updateCreateFields();
  $('new-dialog').showModal();
  $('new-title').focus();
};
function updateCreateFields() {
  const meeting=$('new-kind').value==='meeting';
  $('new-meeting-time').hidden=!meeting;
  $('new-transcript-fields').hidden=!meeting;
  $('new-date').required=meeting;
  $('new-text-label').textContent=t(meeting?'summary':'noteContent');
  $('new-folder').textContent=meeting?t('manualRecord'):(state.folder || t('library')+' / '+pick('个人知识','Personal knowledge'));
}
$('new-kind').onchange=updateCreateFields;
$('new-cancel').onclick=()=>$('new-dialog').close();
$('create-form').onsubmit=async event=>{
  event.preventDefault();
  if(!canSwitch()) return;
  const button=event.submitter || $('create-form').querySelector('[type=submit]');
  if (button) button.disabled=true;
  try {
    const kind=$('new-kind').value;
    const created=await api('/api/create-note',{title:$('new-title').value,kind,
      folder:state.view==='library'?state.folder:'',text:$('new-text').value,
      date:kind==='meeting'?new Date($('new-date').value).toISOString():null,transcript:$('new-transcript').value});
    $('new-dialog').close();
    if (kind==='meeting' && state.view!=='all' && state.view!=='imports') await showView('all',true);
    else if(kind==='note' && state.view!=='library' && state.view!=='all') await showView('library',true);
    await openRecord(created.path,{edit:kind==='note' && !$('new-text').value.trim()});
    await Promise.all([refreshStatus(),loadList({reset:true}),loadFolders()]);
  } catch (e) {notify(errorText(e));}
  finally {if (button) button.disabled=false;}
};

$('remove-record').onclick=()=>{
  if (!state.selection || state.edit) return;
  $('remove-name').textContent=state.selection.title;
  $('remove-dialog').showModal();
  $('remove-cancel').focus();
};
$('remove-cancel').onclick=()=>$('remove-dialog').close();
$('remove-form').onsubmit=async event=>{
  event.preventDefault();
  const current=state.selection;
  if (!current || state.edit || $('remove-confirm').disabled) return;
  $('remove-confirm').disabled=true;
  try {
    await api('/api/trash',{path:current.path,version:current.version});
    $('remove-dialog').close();
    closeReader(false);
    await Promise.all([refreshStatus(),loadList({reset:true}),loadFolders()]);
    notify(t('trashed'));
  } catch (e) {handleError(e);}
  finally {$('remove-confirm').disabled=false;}
};
async function loadTrash() {
  try {
    state.trash=(await api('/api/trash')).records;
    if(state.view==='trash') renderTrash();
  } catch (e) {handleError(e);}
}
function renderTrash() {
  const selected=()=>{const n=trashPicks.size,all=$('trash-select-all');all.checked=n>0&&n===state.trash.length;all.indeterminate=n>0&&n<state.trash.length;
    all.disabled=!state.trash.length;$('trash-restore-all').disabled=!n;};
  const valid=new Set(state.trash.map(r=>r.id));for(const id of trashPicks)if(!valid.has(id))trashPicks.delete(id);
  $('trash-records').replaceChildren(...state.trash.map(record=>{
    const row=node('div','trash-row');
    const text=node('div','trash-record-text');
    text.append(node('strong','',record.title),node('p','soft-copy',
      [recordChannel(record), t(record.kind), t('removedAt')+' '+longTime(record.removed)].join(' · ')));
    const restore=action(t('restoreRecord'),'archive','button compact',async()=>{
      restore.disabled=true;
      try {
        await api('/api/restore',{id:record.id});
        await Promise.all([loadTrash(),refreshStatus(),loadFolders()]);
        notify(t('restored'));
      } catch (e) {handleError(e);}
      finally {restore.disabled=false;}
    });
    const box=node('input');box.type='checkbox';box.checked=trashPicks.has(record.id);box.setAttribute('aria-label',record.title);
    box.onchange=()=>{if(box.checked)trashPicks.add(record.id);else trashPicks.delete(record.id);selected();};
    row.append(box,channelIcon(record.provider && record.provider!=='manual' ? record.provider : record.source,'tile'),text,restore);
    return row;
  }));
  if (!state.trash.length) $('trash-records').append(node('p','empty',t('noTrash')));
  selected();
}
$('record-manage').onclick=()=>{managingRecords=!managingRecords;recordPicks.clear();renderList();};
$('record-select-all').onchange=async()=>{
  const scope=selectionScope;
  try{
    recordPicks.clear();
    if($('record-select-all').checked){
      const found=await api(route('/api/notes',{...recordFilters(),selection:1}));
      if(scope!==selectionScope || !managingRecords || special())return;
      for(const r of found.records)recordPicks.set(r.path,r.revision);
    }
    renderList();
  }catch(e){handleError(e);renderList();}
};
$('record-bulk-trash').onclick=async()=>{
  const records=Array.from(recordPicks,([path,revision])=>({path,revision}));
  if(!records.length||!confirm(pick('将选中的 '+records.length+' 条笔记移至回收站？可在记录回收站恢复。','Move '+records.length+' selected notes to Trash? You can restore them from Record trash.')))return;
  $('record-bulk-trash').disabled=true;
  try{
    const result=await api('/api/records/manage',{action:'trash',records});
    if(recordPicks.has(state.selection?.path))closeReader(false);
    recordPicks.clear();await Promise.all([refreshStatus(),loadList({reset:true}),loadFolders()]);
    notify(t('trashed')+' · '+result.changed+(result.skipped?pick('，跳过已变化的记录 ','; changed or unavailable records skipped ')+result.skipped:''));
  }catch(e){handleError(e);}finally{selectionControls();}
};
$('trash-select-all').onchange=()=>{trashPicks.clear();if($('trash-select-all').checked)for(const r of state.trash)trashPicks.add(r.id);renderTrash();};
$('trash-restore-all').onclick=async()=>{
  $('trash-restore-all').disabled=true;
  try{
    const result=await api('/api/records/manage',{action:'restore',ids:[...trashPicks]});
    trashPicks.clear();await Promise.all([loadTrash(),refreshStatus(),loadFolders()]);
    notify(t('restored')+' · '+result.changed+(result.skipped?pick('，原位置已有文件 ','; occupied paths skipped ')+result.skipped:''));
  }catch(e){handleError(e);}finally{renderTrash();}
};
$('import-file').onchange=async event=>{
  const file=event.target.files[0];
  const selected=importProvider;
  event.target.value='';
  importProvider='';
  if(!file || syncCenter.submitting) return;
  let changed=0, processed=0, importing=false;
  try {
    if(file.size>32*1024*1024) throw Error(t('importError'));
    const payload=prepareImport(JSON.parse(await file.text()),selected);
    if(state.view!=='sync') await showView('sync');
    if(state.view!=='sync') return;
    const channel=payload.chatgpt?'chatgpt':'imports';
    syncCenter.begin(channel,null);
    importing=true;
    $('connections').scrollTop=0;
    if(payload.chatgpt) {
      const done=await api('/api/import-chatgpt',payload.chatgpt);
      changed=done.changed;
      processed=payload.chatgpt.length;
      if(done.run_id) syncCenter.accept({chatgpt:done.run_id});
    } else {
      const runs=[];
      for(let start=0;start<payload.records.length;start+=500) {
        const records=payload.records.slice(start,start+500);
        syncCenter.watch.importing={provider:payload.provider,processed,total:payload.records.length};
        syncCenter.redraw();
        const done=await api('/api/ingest',{provider:payload.provider,records});
        runs.push(done.run_id);
        changed+=done.changed;
        processed+=records.length;
      }
      syncCenter.watch.importing=null;
      syncCenter.watch.importRuns=runs;
      syncCenter.accept({imports:runs.at(-1)});
    }
    notify(pick('已检查 '+processed+' 条，写入 '+changed+' 条',processed+' checked, '+changed+' saved')+
      (payload.skipped?pick('，跳过 '+payload.skipped+' 条无匹配正文','; '+payload.skipped+' unmatched or empty entries skipped'):''));
    await Promise.all([refreshStatus(),loadList({reset:true})]);
  } catch(e) {
    const msg=(processed?pick('已检查 '+processed+' 条，写入 '+changed+' 条。','Processed '+processed+' and saved '+changed+'. '):'')+errorText(e);
    if(importing) {syncCenter.watch.importing=null;syncCenter.failed(msg);}
    notify(msg);
  } finally {
    if(importing){syncCenter.submitting=false;syncCenter.redraw();renderNav();}
  }
};
window.addEventListener('beforeunload', event=>{
  if(state.edit && $('editor').value!==state.selection?.text) {
    event.preventDefault();event.returnValue='';
  }
});
setTheme(localStorage.getItem('archive-theme')||'graphite');
languageUI();
api('/api/session').then(result=>{state.token=result.token;renderNav();}).catch(handleError);
directory.load(api).then(()=>{renderList(); if(state.selection && !state.edit) populateReader(false);}).catch(e=>{
  $('extensions').replaceChildren(node('p','soft-copy',errorText(e)),action(pick('重试','Retry'),'sync','button compact',()=>directory.load(api).catch(handleError)));
});
installModelChannels({api,notify,openLibrary:()=>showView('library')});
installGuide({api,notify,openLibrary:()=>showView('library'),askPage:()=>orbit.sidebar(),applyLanguage:value=>{setLanguage(value);languageUI();}});
refreshStatus();
const entry=new URLSearchParams(location.hash.slice(1));
const entrySource=entry.get('source'),entryBatch=entry.get('transfer');
if(entry.get('view')==='sync' || (channelIds.includes(entrySource) && /^[a-f0-9]{24}$/.test(entryBatch||''))) {
  showView('sync',true).then(()=>{
    if(state.view!=='sync') return;
    if(entryBatch) {
      const exists=state.status?.transfers?.[entrySource]?.some(run=>run.run_id===entryBatch);
      if(exists) {
        syncCenter.batchOptions('h:'+entrySource+':'+entryBatch);
        $('sync-channel').value=entrySource;
        $('sync-state').value=entry.get('filter')==='written'?'written':'';
        syncCenter.redraw();
      } else notify(pick('这个任务的明细已超过保留范围。','This transfer receipt is no longer available.'));
    }
    if(entry.get('section')==='connectors') $('extensions-panel').scrollIntoView({block:'start'});
  });
} else if(['library','meetings','artifacts','graph','contacts','obsidian','chat','models'].includes(entry.get('view'))){
  showView(entry.get('view'),true).catch(handleError);
} else {
  loadList({reset:true}).then(()=>{
    if(special()) return;
    const path=entry.get('record');
    if(path) openRecord(path);
    else if(matchMedia('(min-width: 1100px)').matches && state.records.length) openRecord(state.records[0].path);
  });
}
async function pollStatus(){
  if(!document.hidden){
    const before=state.status?.graph_revision;
    await refreshStatus();
    if(state.view==='graph') graph.refreshIfChanged(state.status?.graph_revision);
    if(state.view==='contacts') contacts.refresh();
    if(state.view==='meetings' && before!==state.status?.graph_revision) meetings.refresh().catch(handleError);
  }
  const active=state.status?.tencent_login?.status==='waiting' || (state.status?.sources || []).some(source=>source.status==='running');
  setTimeout(pollStatus,active?1500:5000);
}
setTimeout(pollStatus,5000);
async function refreshReader(){
  if(document.hidden) return;
  await loadList({reset:true,quiet:true});
  if(state.selection&&!state.edit&&state.section!=='links'){
    const {path,version}=state.selection;
    try {
      const found=await api(route('/api/note',{path}));
      if(state.selection?.path===path && !state.edit && found.version!==version){state.selection=found;populateReader(false);}
    } catch(e) {if(e.code===404) notify(t('disappear'));}
  }
}
async function pollReader(){
  try {await refreshReader();}
  finally {setTimeout(pollReader,12000);}
}
setTimeout(pollReader,12000);

const beginWalkthrough=installWalkthrough(canSwitch);
installDesktop(canSwitch,beginWalkthrough).catch(handleError);
