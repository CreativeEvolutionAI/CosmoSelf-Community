import {format,pick,t} from './i18n.js';
import {action,channelIcon,channelName,node} from './ui.js';

const $=id=>document.getElementById(id);
const day=value=>format(value,{year:'numeric',month:'short',day:'numeric'});
const matches=(row,query)=>!query || (row.title+' '+day(row.event)+' '+new Date(row.event*1000).toISOString().slice(0,10)).toLocaleLowerCase().includes(query);
const isRemote=row=>['tencent','lark'].includes(row.source);
const reason=key=>t(key==='manual'?'manualMatch':key);

export class MeetingBrowser {
  constructor({api,open,notify,error}) {
    this.api=api;
    this.open=open;
    this.notify=notify;
    this.error=error;
    this.data={local:[],remote:[],pairs:[]};
    this.page=0;
    const reset=()=>{this.page=0;this.draw();};
    $('meeting-filter').oninput=reset;
    $('meeting-scope').onchange=reset;
    $('meeting-prev').onclick=()=>{this.page--;this.draw();};
    $('meeting-next').onclick=()=>{this.page++;this.draw();};
    $('meeting-link-close').onclick=()=>$('meeting-link-dialog').close();
    $('meeting-link-query').oninput=()=>this.renderChoices();
  }

  filters(){
    const current=$('meeting-scope').value;
    const values=[['all','meetingAll'],['matched','meetingMatched'],['unmatched','meetingUnmatched'],['local','localOnly']];
    $('meeting-scope').replaceChildren(...values.map(([value,key])=>{
      const option=node('option','',t(key));option.value=value;return option;
    }));
    if(values.some(([value])=>value===current)) $('meeting-scope').value=current;
  }

  async activate(){
    this.filters();
    if(this.loaded) this.draw();
    else $('meeting-rows').replaceChildren(node('p','empty',t('loading')));
    try { await this.refresh(); }
    catch(e) { $('meeting-rows').replaceChildren(node('p','empty',t('genericError')));this.error(e); }
  }

  async refresh(){
    const serial=(this.sequence || 0)+1;
    this.sequence=serial;
    const found=await this.api('/api/meetings?since='+encodeURIComponent(this.revision || ''));
    if(this.sequence!==serial) return;
    if(!found.remote) return;
    this.loaded=true;
    this.revision=found.revision;
    this.data=found;
    this.draw();
  }

  draw(){
    const {pairs,remote,local}=this.data;
    const existing=new Map(pairs.map(item=>[item.remote.path,item]));
    const scope=$('meeting-scope').value || 'all';
    const query=$('meeting-filter').value.trim().toLocaleLowerCase();
    const rows=[];
    if(scope!=='local'){
      for(const platform of remote){
        const pair=existing.get(platform.path);
        if(scope==='matched' && !pair || scope==='unmatched' && pair) continue;
        if(!matches(platform,query) && !(pair && matches(pair.local,query))) continue;
        rows.push([platform,pair?.local,pair]);
      }
    }
    if(scope==='all' || scope==='local'){
      for(const item of local){
        if(item.linked || !matches(item,query)) continue;
        rows.push([null,item]);
      }
    }
    const header=node('div','meeting-table-head');
    header.append(node('span','',t('platformRecord')),node('span','',t('localRecord')),node('span','',t('meetingLinks')));
    const pages=Math.max(1,Math.ceil(rows.length/40));
    this.page=Math.max(0,Math.min(this.page,pages-1));
    const visible=rows.slice(this.page*40,(this.page+1)*40).map(args=>this.row(...args));
    $('meeting-rows').replaceChildren(header,...(visible.length?visible:[node('p','empty',t('meetingEmpty'))]));
    $('meeting-prev').disabled=this.page===0;
    $('meeting-next').disabled=this.page+1>=pages;
    $('meeting-page').textContent=(this.page+1)+' / '+pages;
    $('meeting-pager').hidden=pages===1;
    $('meeting-count').textContent=pick(`${pairs.length} 组已对应 · ${remote.length} 条平台 · ${local.length} 条库内`,
      `${pairs.length} matched · ${remote.length} platform · ${local.length} local`);
  }

  recordAction(record){
    const button=node('button','meeting-record-button');
    button.type='button';
    const description=node('span','meeting-record-label');
    description.append(node('strong','',record.title),node('small','',channelName(record.source)+' · '+day(record.event)));
    button.append(channelIcon(record.source),description);
    button.onclick=()=>this.open(record.path);
    return button;
  }

  row(remote,local,pair){
    const row=node('div','meeting-match-row');
    row.append(remote?this.recordAction(remote):node('span','soft-copy', '—'));
    row.append(local?this.recordAction(local):node('span','soft-copy', '—'));
    const actions=node('div','meeting-row-actions');
    if(pair) {
      actions.append(node('span','meeting-badge',reason(pair.reason)),
        action(t('unlinkMeeting'),'','button ghost compact',()=>this.update(pair.remote,pair.local,false)));
    } else {
      if(remote?.candidates) actions.append(node('span','meeting-badge tentative',t('needsReview')));
      actions.append(action(t('linkMeeting'),'link','button compact',()=>this.begin(remote || local)));
    }
    row.append(actions);
    return row;
  }

  async panel(record,container){
    container.hidden=true;
    if(record.kind!=='meeting' || !['obsidian','history','tencent','lark'].includes(record.source)) return;
    const request=(this.detailSequence || 0)+1;
    this.detailSequence=request;
    try{
      const data=await this.api('/api/meetings?'+new URLSearchParams({path:record.path}));
      if(request!==this.detailSequence || container.dataset.path!==record.path || !data.eligible) return;
      const content=[];
      if(record.source==='history') content.push(node('span','meeting-provenance',t('historyNotice')));
      if(data.pair){
        const peer=data.pair.remote.path===record.path?data.pair.local:data.pair.remote;
        content.push(action(peer.title,'link','button compact',()=>this.open(peer.path)),
          node('span','meeting-badge',reason(data.pair.reason)),
          action(t('unlinkMeeting'),'','button ghost compact',()=>this.update(data.pair.remote,data.pair.local,false)));
      } else {
        content.push(action(t('linkMeeting'),'link','button compact',()=>this.begin(record,data.candidates)));
        if(data.candidates.length) content.push(node('span','meeting-badge tentative',t('needsReview')));
      }
      container.replaceChildren(...content);
      container.hidden=false;
    }catch(e){
      if(request===this.detailSequence && container.dataset.path===record.path) this.error(e);
    }
  }

  async begin(record,candidates=[]){
    this.target=record;
    this.suggested=new Set(candidates.map(row=>row.path));
    $('meeting-link-caption').textContent=record.title+' · '+day(record.event);
    $('meeting-link-query').value='';
    $('meeting-link-options').replaceChildren(node('p','empty',t('loading')));
    if(!$('meeting-link-dialog').open) $('meeting-link-dialog').showModal();
    $('meeting-link-query').focus();
    try{ await this.refresh(); this.renderChoices(); }
    catch(e) { this.error(e); }
  }

  renderChoices(){
    const record=this.target;
    if(!record) return;
    const remote=isRemote(record);
    const list=(remote?this.data.local:this.data.remote).filter(row=>!row.linked);
    const query=$('meeting-link-query').value.trim().toLocaleLowerCase();
    const rating=row=>Number(this.suggested.has(row.path))*2+Number(day(row.event)===day(record.event));
    const best=list.filter(row=>matches(row,query)).sort((a,b)=>rating(b)-rating(a)||b.event-a.event).slice(0,50);
    const options=best.map(row=>{
      const item=this.recordAction(row);
      item.onclick=()=>remote?this.update(record,row,true):this.update(row,record,true);
      if(this.suggested.has(row.path))item.append(node('small','meeting-badge tentative',t('needsReview')));
      return item;
    });
    $('meeting-link-options').replaceChildren(...(options.length?options:[node('p','empty',t('meetingEmpty'))]));
  }

  async update(remote,local,enabled){
    if(!enabled && !confirm(t('confirmUnlink'))) return;
    try{
      await this.api('/api/meeting-link',{remote:remote.path,local:local.path,enabled});
      if($('meeting-link-dialog').open) $('meeting-link-dialog').close();
      await this.refresh();
      const strip=$('related-meeting');
      const path=strip.dataset.path;
      const row=[...this.data.remote,...this.data.local].find(v=>v.path===path);
      if(row) await this.panel(row,strip);
      this.notify(t(enabled?'linkedSuccess':'unlinkSuccess'));
    }catch(e){this.error(e);}
  }
}
