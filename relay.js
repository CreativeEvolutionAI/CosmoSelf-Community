// Runs on the Mac through the Codex desktop automation tools.
const base = 'http://127.0.0.1:8769';
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const epoch = value => {
  if (value === undefined || value === null || value === '') return NaN;
  const number = Number(value);
  return Number.isFinite(number) ? (number < 1e11 ? number * 1000 : number) : Date.parse(value);
};

async function shell(command, budget = 8000) {
  let response = await tools.exec_command({cmd:command, login:false, yield_time_ms:1000, max_output_tokens:budget});
  let output = response.output;
  while (response.session_id) {
    response = await tools.write_stdin({session_id:response.session_id, chars:'', yield_time_ms:5000, max_output_tokens:budget});
    output += response.output;
  }
  if (response.exit_code !== 0) {
    const status = output.match(/returned error: (\d{3})/)?.[1];
    const transport = output.match(/curl: \((\d+)\)/)?.[1];
    throw new Error(status ? '本机响应 HTTP '+status : transport ? '本机传输错误 '+transport : '本机执行错误 '+response.exit_code);
  }
  return output;
}

const safeJSON = value => JSON.stringify(value, (_, item) => typeof item==='string' ? item.toWellFormed() : item);
function responseJSON(response) {
  const payload = response.content.find(block => block.type==='text' && block.text.trimStart().startsWith('{'));
  if (!payload) throw new Error('来源没有返回可读取的数据');
  return JSON.parse(payload.text);
}
async function openTransport() {
  if (ALL_TOOLS.some(tool=>tool.name==='mcp__node_repl__js')) {
    const init = await tools.mcp__node_repl__js({
      title:'连接本机知识同步服务',
      code:`var knowledgeArchivePost = await (async()=> {
        const base = ${JSON.stringify(base)};
        const credentials = await (await fetch(base+'/api/status', {signal:AbortSignal.timeout(15000)})).json();
        if (!credentials.token) throw Error('Local sync token unavailable');
        return async body => {
          const reply = await fetch(base+'/api/chatgpt-snapshot', {
            method:'POST', headers:{'Content-Type':'application/json','X-Knowledge-Token':credentials.token},
            body, signal:AbortSignal.timeout(90000),
          });
          nodeRepl.write(JSON.stringify({status:reply.status, result:await reply.json()}));
        };
      })()`,
    });
    if (!init.isError) {
      return async payload => {
        const response = await tools.mcp__node_repl__js({
          title:'更新本机同步队列',
          code:'await knowledgeArchivePost('+JSON.stringify(safeJSON(payload))+')',
          timeout_ms:95000,
        });
        if (response.isError) throw new Error('本机传输错误 1');
        const {status,result} = responseJSON(response);
        if (status!==200) throw new Error('本机响应 HTTP '+status);
        return result;
      };
    }
  }
  const token = await shell(`/usr/bin/curl -fsS --max-time 15 ${base}/api/session | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])'`, 100);
  if (!/^[a-zA-Z0-9_-]{40,60}$/.test(token.trim())) throw new Error('本机知识同步服务没有返回有效会话');
  return async payload => {
    const command = '/usr/bin/curl -fsS --max-time 60 -H "Content-Type: application/json" -H '
      + shellQuote('X-Knowledge-Token: ' + token.trim())
      + ' --data-binary @- ' + base + '/api/chatgpt-snapshot'
      + " <<'KNOWLEDGE_SYNC_JSON'\n" + safeJSON(payload) + '\nKNOWLEDGE_SYNC_JSON';
    return JSON.parse(await shell(command));
  };
}
function responseData(response) {
  if (response.isError) {
    const error=new Error('ChatGPT 桌面读取工具返回错误');
    const details=response.content.filter(block=>block.type==='text').map(block=>block.text).join(' ');
    error.unavailable=/could not find|no longer available|not found|unavailable|not accessible/i.test(details);
    error.rateLimited=/rate limit|\b429\b/i.test(details);
    error.timeout=/timed out|timeout|temporarily/i.test(details);
    throw error;
  }
  return responseJSON(response);
}

function outputFiles(item, assistant=false) {
  const files=[];
  const visit=(value,owned)=>{
    if(!value || typeof value!=='object') return;
    if(Array.isArray(value)){for(const child of value)visit(child,owned);return;}
    if(value.role==='user' || value.source==='upload' || value.uploadedBy==='user')return;
    const generated=owned || value.role==='assistant' || value.generated===true ||
      ['generatedFile','fileOutput','output_file','generated','assistant'].includes(value.type || value.source);
    const path=value.localPath || value.filePath || value.sandboxPath || value.path || value.url;
    const filename=value.filename || value.fileName || value.name;
    const local=typeof path==='string' && /^(?:sandbox:\/mnt\/data\/|\/|file:\/\/\/)/.test(path);
    if(generated && (typeof filename==='string' || local)){
      const name=(typeof filename==='string'?filename:path).split('/').pop();
      if(name && name.length<256)files.push({name,...(local?{path}:{}),...(typeof value.id==='string'?{id:value.id}:{})});
    }
    for(const field of ['attachments','artifacts','outputs','files']) if(value[field])visit(value[field],generated);
  };
  visit(item,assistant);return files;
}

async function relay() {
  const post = await openTransport();
  const run = await post({event:'start'});
  if (run.busy) return {inProgress:true};
  if (run.cooldown) return {waitingForSource:true};
  const submit = payload => post({...payload, started:run.started});
  const seen = new Set();
  const hidden = new Set(run.hidden || []);
  const chats = [];
  let changed = 0;
  let review = 0;
  const failures = {};
  try {
    async function register(records) {
      const found = [];
      for (const chat of records) {
        if (!/^[a-zA-Z0-9_-]{4,128}$/.test(chat.id) || !Number.isFinite(epoch(chat.updatedAt))
          || hidden.has(chat.id) || seen.has(chat.id) || (run.since && epoch(chat.updatedAt) < epoch(run.since))) continue;
        seen.add(chat.id);
        const cached = epoch(run.seen[chat.id]) >= epoch(chat.updatedAt);
        found.push({id:chat.id, title:chat.title, updatedAt:chat.updatedAt, cached});
        if (!cached) chats.push(chat);
      }
      if (found.length) await submit({event:'plan', chats:found});
    }
    for (const archived of [false, true]) {
      let cursor;
      const cursors = new Set();
      do {
        const page = responseData(await tools.mcp__codex_app__list_threads({
          source:'chatgpt', mode:'history', archived, limit:50, ...(cursor ? {cursor} : {}),
        }));
        await register(page.threads);
        cursor = run.since && page.threads.length && page.threads.every(chat => epoch(chat.updatedAt) < epoch(run.since))
          ? null : page.nextCursor;
        if (cursor && cursors.has(cursor)) throw new Error('ChatGPT 对话分页重复');
        if (cursor) cursors.add(cursor);
      } while (cursor);
    }
    for (let offset=0; offset<(run.priorCount||0); offset+=50) {
      await register((await submit({event:'catalog',offset})).chats);
    }

    await submit({event:'ready'});
    let reader = Promise.resolve();
    let throttled;
    function readPage(threadId, cursor, turnLimit) {
      const result = reader.then(async () => {
        if (throttled) throw throttled;
        try {
          return responseData(await tools.mcp__codex_app__read_thread({
            threadId, turnLimit, maxOutputCharsPerItem:20000, ...(cursor ? {cursor} : {}),
          }));
        } catch (error) {
          if (error.rateLimited) throttled=error;
          throw error;
        }
      });
      reader = result.catch(() => {});
      return result;
    }
    async function process(chat) {
      const info = {id:chat.id, title:chat.title, updatedAt:chat.updatedAt};
      await submit({event:'reading',key:chat.id});
      const cursors = new Set();
      let cursor;
      let buffer = [];
      let files = [];
      let size = 0;
      async function flush(final, issue) {
        const result = await submit({chat:info, turns:buffer, files, final, issue});
        changed += result.changed;
        buffer = [];
        files = [];
        size = 0;
      }
      try {
        do {
          const part = await readPage(chat.id,cursor,5).catch(error=>{
            if (error.unavailable || error.rateLimited) throw error;
            return readPage(chat.id,cursor,1);
          });
          files.push(...outputFiles(part.attachments),...outputFiles(part.artifacts,true));
          const turns = part.turns.map(turn => ({
            startedAt:turn.startedAt,
            items:turn.items.flatMap((item,order)=>{
              const {type,id,truncated}=item;
              if(type==='agentMessage'){
                for(const field of ['attachments','artifacts','outputs','files'])files.push(...outputFiles(item[field],true));
              }else if(type!=='userMessage'){files.push(...outputFiles(item));return [];}
              const text=item.text || (Array.isArray(item.content)?item.content.filter(p=>['text','input_text','output_text'].includes(p.type)).map(p=>p.text).join('\n\n'):'');
              return [{type,id,text,truncated,order}];
            }),
          }));
          const olderThanSaved = turns.some(turn => epoch(turn.startedAt) < epoch(run.seen[chat.id]));
          cursor = part.page.hasMore && !olderThanSaved ? part.page.nextCursor : null;
          if ((part.page.hasMore && !olderThanSaved && !cursor) || (cursor && cursors.has(cursor))) {
            throw new Error('ChatGPT 对话内容分页异常');
          }
          if (cursor) cursors.add(cursor);
          for (const turn of turns) {
            const messages=JSON.stringify(turn).length>37000
              ? turn.items.map(item=>({startedAt:turn.startedAt,items:[item]})) : [turn];
            for (const message of messages) {
              const length = JSON.stringify(message).length;
              if (size+length>37000 && buffer.length) await flush(false);
              buffer.push(message);
              size += length;
            }
          }
        } while (cursor);
        await flush(true);
      } catch (error) {
        if (error.rateLimited) {
          if (buffer.length) await flush(true, 'timeout').catch(() => {});
          return;
        }
        const diagnostic=/^本机(?:响应 HTTP |传输错误 |执行错误 )\d+$/.test(error.message) ? error.message : '桌面读取未完成';
        failures[diagnostic]=(failures[diagnostic]||0)+1;
        // Record the per-chat failure without resending the payload that caused it.
        buffer=[];
        size=0;
        await flush(true, error.unavailable ? 'unavailable' : error.timeout ? 'timeout' : 'read').catch(() => {});
        review += 1;
      }
    }
    let nextIndex = 0;
    // Keep desktop reads serial while completed pages are being saved locally.
    await Promise.all(Array.from({length:Math.min(chats.length,3)}, async () => {
      while (!throttled && nextIndex < chats.length) await process(chats[nextIndex++]);
    }));
    await submit({event:throttled?'rate_limited':'done'});
    return {found:seen.size, updatedNotes:changed, readErrors:review, waitingForSource:!!throttled, failures};
  } catch (error) {
    await submit({event:error.rateLimited?'rate_limited':'error'}).catch(() => {});
    if (error.rateLimited) return {found:seen.size, updatedNotes:changed, waitingForSource:true};
    throw error;
  }
}

text(await relay());
