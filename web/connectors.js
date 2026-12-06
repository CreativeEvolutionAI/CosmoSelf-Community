import {pick, t} from './i18n.js';
import {action, channelIcon, icon, node, registerProviders} from './ui.js';

const local = names => pick(...names);
const byId = id => document.getElementById(id);

export class ConnectorDirectory {
  constructor(importFile, copy) {
    this.importFile=importFile;
    this.copy=copy;
    this.group='ai';
    this.query='';
  }

  async load(api) {
    this.catalog=await api('/api/connectors');
    registerProviders(this.catalog.providers);
    this.render();
  }

  render() {
    const host=byId('extensions');
    if (!this.catalog) return;
    const bar=node('div','directory-tools');
    const search=node('label','search');
    const input=node('input');
    input.type='search';
    input.value=this.query;
    input.placeholder=pick('搜索全部渠道','Search all connectors');
    input.setAttribute('aria-label',input.placeholder);
    search.append(icon('search'),input);
    const adapter=action(pick('通用 JSON 接口','JSON interface'),'plug','button compact',()=>this.open());
    bar.append(search,adapter);
    const filters=node('div','directory-groups');
    const cards=node('div','directory-cards');
    const draw=()=>{
      const query=this.query.trim().toLowerCase();
      const entries=this.catalog.providers.filter(p=>query
        ? [p.id,...p.name].some(name=>name.toLowerCase().includes(query))
        : p.group===this.group);
      filters.replaceChildren(...this.catalog.groups.map(g=>{
        const button=action(local(g.name),'','directory-filter',()=>{
          this.group=g.id;
          input.value=this.query='';
          draw();
        });
        button.setAttribute('aria-pressed',String(!query && this.group===g.id));
        return button;
      }));
      cards.replaceChildren(...entries.map(provider=>{
        const button=node('button','connector-card');
        button.type='button';
        button.dataset.provider=provider.id;
        const copy=node('span','connector-copy');
        copy.append(node('strong','',local(provider.name)),node('small','',provider.mode==='export'
          ? pick('可导入官方导出','Import official export') : pick('接口预留 · 渠道 JSON','Adapter slot · channel JSON')));
        button.append(channelIcon(provider.id,'tile'),copy,icon('down','card-arrow'));
        button.onclick=()=>this.open(provider);
        return button;
      }));
      if(!entries.length) cards.append(node('p','empty',pick('没有匹配的渠道。','No matching connectors.')));
    };
    input.oninput=()=>{this.query=input.value;draw();};
    host.replaceChildren(bar,filters,cards);
    draw();
    if (this.dialog?.open) this.fillDialog(this.selected);
  }

  open(provider) {
    if (!this.dialog) {
      this.dialog=node('dialog','connector-dialog');
      this.dialog.setAttribute('aria-labelledby','connector-title');
      document.body.append(this.dialog);
    }
    this.fillDialog(provider);
    this.dialog.showModal();
    this.dialog.querySelector('button').focus();
  }

  fillDialog(provider) {
    this.selected=provider;
    const header=node('div','dialog-title');
    const title=node('h2','',provider?local(provider.name):'MCP · JSON API');
    title.id='connector-title';
    const close=action('','close','icon-button',()=>this.dialog.close());
    close.setAttribute('aria-label',t('close'));
    const name=node('div','connection-name');
    if(provider) name.append(channelIcon(provider.id,'tile'));
    name.append(title);
    header.append(name,close);
    const description=node('p','soft-copy',provider?local(provider.description)
      :pick('通过本机 MCP 搜索和读取笔记。适配器可向本机 JSON 接口提交已获授权的记录。','Search and read notes through local MCP. Adapters can submit authorized records to the local JSON endpoint.'));
    const target=node('div','connector-destination',pick('保存位置','Destination')+' · '+t('library')+' / AI 同步 / 其他渠道');
    const schema=node('details','schema');
    schema.open=!provider;
    schema.append(node('summary','',pick('渠道 JSON 格式与接口','Channel JSON format & endpoint')));
    schema.append(node('code','endpoint','POST /api/ingest'));
    const example=JSON.stringify({provider:provider?.id||'other',records:[{
      id:'example-001',title:pick('示例记录','Example record'),time:'2026-11-26T09:00:00+08:00',
      kind:provider?.group==='ai'?'conversation':'note',content:pick('请替换为自己的正文。','Replace with your own text.'),
    }]},null,2);
    schema.append(node('pre','',example),action(pick('复制模板','Copy template'),'copy','button compact',()=>this.copy(example)),
      node('p','soft-copy',pick('适配器通过 GET /api/status 获取本机令牌，在 X-Knowledge-Token 请求头中提交。每个请求最多 500 条、32 MB。相同渠道和 ID 会更新原记录。',
        'Get the local token from GET /api/status and send it in X-Knowledge-Token. Each request accepts up to 500 records and 32 MB. Matching provider and ID update the same record.')));
    const actions=node('div','dialog-actions');
    if(provider?.help) {
      const link=node('a','button',provider.mode==='export'?pick('官方导出说明','Official export guide'):pick('官方入口','Provider website'));
      link.href=provider.help;
      link.target='_blank';
      link.rel='noopener noreferrer';
      actions.append(link);
    }
    actions.append(action(provider?.mode==='export'?pick('导入导出文件','Import export file'):pick('导入渠道 JSON','Import channel JSON'),
      'import','button primary',()=>{this.dialog.close();this.importFile(provider?.id||'');}));
    this.dialog.replaceChildren(header,description,target,schema,actions);
  }
}

function exportText(value) {
  if (typeof value!=='string') return '';
  if (!/<[a-z][\w-]*(?:\s[^>]*|\s*\/?)>/i.test(value)) return value.trim();
  const template=document.createElement('template');
  template.innerHTML=value.replace(/<br\s*\/?\s*>|<\/(?:p|div|li)>/gi,'\n');
  template.content.querySelectorAll('script,style').forEach(el=>el.remove());
  return template.content.textContent.trim();
}

export function prepareImport(payload, selected) {
  const invalid=()=>Error(pick('文件格式不匹配，请选择对应渠道的导出 JSON 或使用接口模板。','Unrecognized export. Choose a matching JSON export or use the channel template.'));
  if(payload?.mapping && (!selected || selected==='chatgpt')) payload=[payload];
  if (payload && Array.isArray(payload.records)) {
    if (!payload.provider || (selected && payload.provider!==selected) || !payload.records.length) throw invalid();
    return {...payload,skipped:0};
  }
  if (!Array.isArray(payload) || !payload.length) throw invalid();
  const provider=selected || (payload.some(r=>Array.isArray(r?.chat_messages))?'claude'
    : payload.some(isGemini)?'gemini':'chatgpt');
  if (provider==='chatgpt' && payload.some(r=>r?.mapping)) return {provider,chatgpt:payload};
  if (!['claude','gemini'].includes(provider)) throw invalid();
  const records=[];
  for (const row of payload) {
    if (!row) continue;
    if(provider==='claude' && Array.isArray(row.chat_messages) && row.uuid) {
      const time=row.updated_at||row.created_at;
      const turns=row.chat_messages.flatMap(message=>{
        const text=message?.text?.trim() || (Array.isArray(message?.content)?message.content:[])
          .filter(block=>block?.type==='text' && typeof block.text==='string').map(block=>block.text).join('\n\n').trim();
        if (!text || !['assistant','human','user'].includes(message.sender)) return [];
        return ['## '+(message.sender==='assistant'?'Claude':'User')+'\n\n'+text];
      });
      if (turns.length && Number.isFinite(Date.parse(time))) records.push({
        id:String(row.uuid),title:row.name||'Claude',time,kind:'conversation',content:turns.join('\n\n'),
      });
    }
    if(provider==='gemini' && isGemini(row) && Number.isFinite(Date.parse(row.time))) {
      const title=exportText(row.title);
      const htmlItems=Array.isArray(row.safeHtmlItem)?row.safeHtmlItem:[];
      const body=[title,exportText(row.description),...htmlItems.map(s=>exportText(s?.html)),
        ...(Array.isArray(row.subtitles)?row.subtitles:[]).map(s=>exportText(s?.name))].filter(Boolean);
      if (!body.length) continue;
      records.push({id:String(row.id||row.time+'|'+title.slice(0,250)),title:title.slice(0,120)||'Gemini',
        time:row.time,kind:'conversation',source_url:typeof row.titleUrl==='string'?row.titleUrl:'',content:body.join('\n\n')});
    }
  }
  if(!records.length) throw invalid();
  return {provider,records,skipped:payload.length-records.length};
}
function isGemini(row) {
  return [row?.header,...(Array.isArray(row?.products)?row.products:[])].some(value=>/\b(?:gemini|bard)\b/i.test(String(value)));
}
