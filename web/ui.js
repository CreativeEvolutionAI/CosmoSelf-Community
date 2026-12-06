import {pick,t} from './i18n.js';

const paths = {
  people:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-1a7 7 0 0 1 14 0v1m1-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5"/>',
  pause:'<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  play:'<path d="m7 4 12 8-12 8Z" fill="currentColor" stroke="none"/>',
  archive:'<path d="M5 7h14v13H5zM3 3h18v4H3zM9 11h6"/>',
  trash:'<path d="M4 7h16m-5 0V4H9v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  diamond:'<path d="m12 2 8 7-3 10-5 3-7-5L4 8l8-6Zm0 0-2 11 7 6M4 8l6 5"/>',
  star:'<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9L12 3Z"/>',
  sync:'<path d="M20 7v5h-5M4 17v-5h5M5.5 8a7.5 7.5 0 0 1 12.2-2L20 9M4 15l2.3 3A7.5 7.5 0 0 0 18.5 16"/>',
  plug:'<path d="M8 3v5m8-5v5M5 8h14m-2 0v3a5 5 0 0 1-10 0V8m5 8v5"/>',
  codex:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  chatgpt:'<path d="M20 11a8 8 0 0 1-8 8H5l1.5-3A8 8 0 1 1 20 11ZM9 11h6m-4-2v4"/>',
  lark:'<path d="m3 6 9 5 8-6-4 10-5 4-6-3-2-10Zm9 5-1 8"/>',
  tencent:'<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/>',
  import:'<path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  graph:'<circle cx="12" cy="5.5" r="2.5"/><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/><path d="m10.7 7.9-3.9 7m6.5-7 3.9 7M8 17.5h8"/>',
  fit:'<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>',
  search:'<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
  sort:'<path d="M8 4v15m-4-4 4 4 4-4m1-9h7m-5 4h5m-3 4h3"/>',
  book:'<path d="M5 4h13a1 1 0 0 1 1 1v15H7a3 3 0 0 1-3-3V5a1 1 0 0 1 1-1Zm-1 13a2 2 0 0 1 2-2h13M8 8h7m-7 3h5"/>',
  folder:'<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7Z"/>',
  note:'<path d="M13 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9Zm0 0v6h6M8 13h8m-8 4h6"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  edit:'<path d="m15 5 4 4M4 20l5-1 11-11-4-4L5 15l-1 5Z"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  arrow:'<path d="M13 5h6v6m0-6-8 8m6 0v6H5V7h6"/>',
  link:'<path d="m10 14 4-4m-7 7-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0m4 4a3 3 0 0 0 4 0l4-4a3 3 0 0 0-4-4l-1 1"/>',
  up:'<path d="m6 15 6-6 6 6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
};
const channelNames = {codex:'Codex',chatgpt:'ChatGPT',lark:()=>t('feishu'),tencent:()=>t('tencent'),obsidian:'Obsidian',
  history:()=>t('history'),imports:()=>pick('其他渠道','Other channels')};
const channelIcons = {history:'archive',imports:'plug'};
const brands=new Set(['codex','chatgpt','lark','tencent','obsidian']);
export function registerProviders(providers) {
  for (const provider of providers) {
    channelNames[provider.id]=()=>pick(...provider.name);
    if (!['rss','filesystem'].includes(provider.id)) brands.add(provider.id);
  }
}
export function svg(type) {
  if (type==='palette') return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.8 0 2.6-1.3 1.7-2.6-.9-1.5-.4-3.1 1.7-3.1H17A4.8 4.8 0 0 0 21 11c0-4.4-4-8-9-8Z"/><g fill="currentColor" stroke="none"><circle cx="7.6" cy="11" r="1.2"/><circle cx="10.4" cy="7.6" r="1.2"/><circle cx="15.1" cy="7.8" r="1.2"/><circle cx="17.5" cy="10.9" r="1.2"/></g></svg>';
  if (type==='rss') return '<svg viewBox="0 0 24 24" fill="none" stroke="#ed751b" stroke-width="3" aria-hidden="true"><path d="M4 4c9 0 16 7 16 16M4 11c5 0 9 4 9 9"/><circle fill="#ed751b" stroke="none" cx="5.5" cy="18.5" r="2"/></svg>';
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[type] || paths.note) + '</svg>';
}
export function node(type, className, value) {
  const element = document.createElement(type);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}
export function icon(name, className='') {
  const element = node('span', 'icon ' + className);
  element.innerHTML = svg(name);
  return element;
}
export function channelName(id) {
  const name = channelNames[id];
  return typeof name === 'function' ? name() : name || id;
}
export function channelIcon(id, options='') {
  if (!brands.has(id)) return icon(id==='filesystem'?'folder':channelIcons[id] || id, 'channel-icon tone-' + id + ' ' + options);
  const frame=node('span','icon channel-icon brand-asset tone-'+id+' '+options);
  const image=node('img');
  image.alt='';
  image.src='/brands/'+id+'.png';
  image.decoding='async';
  frame.append(image);
  return frame;
}
export function action(label, glyph, className, callback) {
  const button = node('button', className);
  button.type = 'button';
  if (glyph) button.append(icon(glyph));
  button.append(node('span','',label));
  if (callback) button.addEventListener('click', callback);
  return button;
}

const md = window.markdownit({html:false, linkify:false, breaks:false, typographer:false});
export const stripFront = value => value.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

function localImage(path, target) {
  if (!/\.(png|jpe?g|gif|webp|avif)$/i.test(target) || /^(https?:|data:|\/\/)/i.test(target)) return '';
  return '/api/attachment?' + new URLSearchParams({path,target});
}

export function renderMarkdown(container, text, path, wiki, {resolveLink,images=true}={}) {
  // Obsidian aliases can contain a pipe inside a Markdown table cell.
  const markdown=resolveLink?text.replace(/^\s*\|[^\n]+/gm,line=>line.replace(/\[\[[^\]\n]+\]\]/g,
    link=>link.replace(/(?<!\\)\|/g,'\\|'))):text;
  container.innerHTML = md.render(markdown);
  for (const a of container.querySelectorAll('a')) {
    const href = a.getAttribute('href') || '';
    const resolved=resolveLink?.(href);
    if(typeof resolved==='function'){
      a.href='#';a.onclick=e=>{e.preventDefault();resolved();};
    } else if(typeof resolved==='string' && resolved.startsWith('obsidian://open?')){
      a.href=resolved;
    } else if (/^https?:\/\//i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    } else if (href.startsWith('#')) {
      a.addEventListener('click', event => {
        event.preventDefault();
        const label = href.slice(1).replaceAll('-', ' ').toLowerCase();
        Array.from(container.querySelectorAll('h1,h2,h3,h4')).find(h => h.textContent.trim().toLowerCase() === label)?.scrollIntoView();
      });
    } else if (/\.md(?:#.*)?$/i.test(href)) {
      a.addEventListener('click', event => {
        event.preventDefault();
        try { wiki(decodeURIComponent(href)); } catch { wiki(href); }
      });
    } else {
      a.removeAttribute('href');
    }
  }
  for (const img of container.querySelectorAll('img')) {
    const src = img.getAttribute('src') || '';
    let target = src;
    try { target = decodeURIComponent(src); } catch {}
    const local = images && localImage(path, target);
    if (local) img.src = local;
    else img.replaceWith(node('span','attachment-label', img.alt || pick('外部图片','External image')));
  }
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const textNode = walker.currentNode;
    if (textNode.data.includes('[[') && !textNode.parentElement.closest('pre,code,a,button')) nodes.push(textNode);
  }
  for (const textNode of nodes) {
    const fragment = document.createDocumentFragment();
    const parsed = /(!?)\[\[([^\]\n]+)\]\]/g;
    let last = 0;
    for (const match of textNode.data.matchAll(parsed)) {
      fragment.append(textNode.data.slice(last,match.index));
      const [target,label] = match[2].split('|');
      const image = images && match[1] && localImage(path,target);
      if (image) {
        const img = node('img');
        img.alt = label || target;
        img.src = image;
        img.loading = 'lazy';
        fragment.append(img);
      } else {
        const resolved=resolveLink?.(target),caption=label || target.replace(/^.*\//,'');
        if(typeof resolved==='string' && resolved.startsWith('obsidian://open?')){
          const anchor=node('a','inline-link',caption);anchor.href=resolved;fragment.append(anchor);
        }else fragment.append(action(caption,'','inline-link',typeof resolved==='function'?resolved:()=>wiki(target)));
      }
      last = match.index + match[0].length;
    }
    if (last) {
      fragment.append(textNode.data.slice(last));
      textNode.replaceWith(fragment);
    }
  }
}

export function clearHits(container) {
  for (const mark of container.querySelectorAll('mark.match')) mark.replaceWith(document.createTextNode(mark.textContent));
  container.normalize();
}
export function highlight(container, value) {
  clearHits(container);
  const query = value.toLocaleLowerCase();
  if (!query) return [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const hits = [], nodes = [];
  while (walker.nextNode()) if (walker.currentNode.data.toLocaleLowerCase().includes(query)) nodes.push(walker.currentNode);
  for (const text of nodes) {
    const fragment = document.createDocumentFragment();
    const lower = text.data.toLocaleLowerCase();
    let cursor = 0;
    while (cursor < lower.length) {
      const next = lower.indexOf(query,cursor);
      if (next < 0) break;
      fragment.append(text.data.slice(cursor,next));
      const mark = node('mark','match',text.data.slice(next,next+query.length));
      hits.push(mark);
      fragment.append(mark);
      cursor = next + query.length;
    }
    fragment.append(text.data.slice(cursor));
    text.replaceWith(fragment);
  }
  return hits;
}
