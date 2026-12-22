import * as ST from '../../../../script.js';
import * as WI from '../../../world-info.js';
import { extension_settings, extensionTypes } from '../../../extensions.js';
import { panelStyles } from './panel-css.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import {SOURCES,str,terms,basename,chatName,parseDate,isNoChatHistory,profiles,worldRecords,chatRecords,findResults,snippet,pool} from './engine.js';

const PREFIX='ssf'; const COMMAND='sea-salt-find';
const make=(tag,cls='',txt='')=>{let e=document.createElement(tag);e.className=cls;e.textContent=txt;return e};
const button=(label,fn,cls='')=>{let b=make('button','ssf-btn '+cls,label);b.type='button';b.addEventListener('click',fn);return b};
const notice=s=>globalThis.toastr?.info(s)??console.info(s);
let panel,panelHost,panelShadow,modalHost,inlineSlot,inlineHeader,panelMode='',queryInput,clearBtn,results,status,filterBar,sortInput,refreshBtn,stopBtn,showMoreBtn;
let index=null,controller=null,query='',scope='all',sort='match',limit=24,dirty=false,debounceTimer,restoreFocus;
let expanded=new Set(),sourceExpanded=new Set(),detailExpanded=new Set(),sourceLimit=new Map();
let lastErrors=[],lastNoHistory=[],lastProgress='';
const VERSION='0.1.6';
const generating=()=>typeof ST.isGenerating==='function'?ST.isGenerating():!!ST.isGenerating;
const timeoutMs=30000;
async function api(path,body,signal){
  const local=new AbortController();const abort=()=>local.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)local.abort();
  const timer=setTimeout(abort,timeoutMs);
  try{
    const r=await fetch(path,{method:'POST',headers:ST.getRequestHeaders(),body:JSON.stringify(body),cache:'no-cache',signal:local.signal});
    if(!r.ok)throw Error('HTTP '+r.status);
    const json=await r.json();if(json?.error){const e=Error('接口返回错误');e.code='ST_JSON_ERROR';e.responseError=json.error;throw e;}return json;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
const check=signal=>{if(signal.aborted)throw new DOMException('取消','AbortError')};
function getCards(){return (Array.isArray(ST.characters)?ST.characters:[]).filter(c=>c?.avatar).map(c=>({id:c.avatar,name:str(c.name||c.data?.name||basename(c.avatar)),avatar:c.avatar,card:c,records:[],recent:parseDate(c.date_last_chat||c.last_mes),links:new Map()}))}
function addLink(g,name,why){if(typeof name!=='string'||!name.trim())return;const a=g.links.get(name)||new Set();a.add(why);g.links.set(name,a);}
function addCardLinks(g){
  const c=g.card,d=c.data||c;
  addLink(g,d.extensions?.world,'角色主世界书');
  const lore=WI.world_info?.charLore;
  if(Array.isArray(lore))for(const x of lore)if([g.avatar,basename(g.avatar)].includes(x?.name))for(const n of x.extraBooks||[])addLink(g,n,'角色附加世界书');
  if(d.character_book?.entries&&!g.links.size)g.records.push(...worldRecords(d.character_book.name||'角色内嵌世界书',d.character_book).map(r=>({...r,binding:'角色内嵌世界书'})));
}
function chatList(data){
  return Object.values(data||{}).map(v=>typeof v==='string'?{file_name:v}:v).filter(v=>v&&typeof v.file_name==='string'&&v.file_name.trim());
}
async function buildIndex(){
  if(controller)return;
  const c=new AbortController();controller=c;const signal=c.signal;
  lastErrors=[];lastNoHistory=[];lastProgress='正在读取角色列表…';updateStatus();refreshBtn.disabled=true;stopBtn.hidden=false;
  const errors=[],noHistory=[];const fail=(kind,name,e)=>{if(signal.aborted)check(signal);errors.push(kind+'：'+name+'（'+(e.message||'读取失败')+'）')};
  try{
    const cards=getCards();
    if(!cards.length)throw Error('当前尚未加载角色列表，请在酒馆角色加载完成后重试');
    let done=0,total=0,read=0,readOk=0;
    for(const g of cards){g.records.push(...profiles(g.card));addCardLinks(g)}
    const jobs=[];
    await pool(cards,4,async(g)=>{
      try{
        const list=chatList(await api('/api/characters/chats',{avatar_url:g.avatar},signal));
        if(!list.length)noHistory.push(g.name);
        for(const info of list){const name=chatName(info.file_name);if(!name||name.includes('/')||name.includes('\\'))continue;jobs.push({g,name});g.recent=Math.max(g.recent,parseDate(info.last_mes||info.last_message_date||info.date));}
      }catch(e){if(signal.aborted)check(signal);if(isNoChatHistory(g.card,e))noHistory.push(g.name);else fail('聊天列表',g.name,e)}
      done++;lastProgress='角色 '+done+'/'+cards.length+' · 发现 '+jobs.length+' 个存档';updateStatus();
    },signal);
    total=jobs.length;
    await pool(jobs,4,async({g,name})=>{
      try{
        const raw=await api('/api/chats/get',{ch_name:g.name,avatar_url:g.avatar,file_name:name},signal);
        if(!Array.isArray(raw))throw Error('聊天数据格式不支持');
        const meta=raw[0]?.chat_metadata;
        if(meta?.world_info)addLink(g,meta.world_info,'聊天绑定 · '+name);
        const rs=chatRecords(name,raw);g.records.push(...rs);
        for(const r of rs)g.recent=Math.max(g.recent,r.date||0);readOk++;
      }catch(e){fail('聊天存档',g.name+' / '+name,e)}
      read++;lastProgress='正在读取聊天 '+read+'/'+total;updateStatus();
    },signal);
    check(signal);
    let bookNames=Array.isArray(WI.world_names)?WI.world_names.slice():[];
    try{
      if(!bookNames.length){const x=await api('/api/worldinfo/list',{},signal);bookNames=Array.isArray(x)?x.map(v=>typeof v==='string'?v:v?.name).filter(Boolean):Array.isArray(x?.world_names)?x.world_names:[];}
    }catch(e){fail('世界书列表','全部',e)}
    const names=[...new Set([...bookNames,...cards.flatMap(g=>[...g.links.keys()])])].filter(n=>typeof n==='string'&&n.trim());let booksRead=0,booksOk=0;
    const unbound=[];
    await pool(names,4,async(name)=>{
      try{
        const data=await api('/api/worldinfo/get',{name},signal);
        if(!data||typeof data.entries!=='object')throw Error('世界书数据格式不支持');
        const records=worldRecords(name,data);
        const owners=cards.filter(g=>g.links.has(name));
        if(owners.length)for(const g of owners)g.records.push(...records.map(r=>({...r,binding:[...g.links.get(name)].join('、')})));
        else unbound.push({id:'book:'+name,name,avatar:null,isBook:true,records:records.map(r=>({...r,binding:'未关联角色'})),recent:0});booksOk++;
      }catch(e){fail('世界书',name,e)}
      booksRead++;lastProgress='正在读取世界书 '+booksRead+'/'+names.length;updateStatus();
    },signal);
    check(signal);
    index=[...cards,...unbound];dirty=false;lastErrors=errors;lastNoHistory=noHistory;
    lastProgress='已读取 '+cards.length+' 张角色卡 · '+readOk+' 个聊天存档 · '+booksOk+' 本世界书';
    renderResults();
  }catch(e){
    if(signal.aborted)lastProgress=index?'已取消，继续使用上次索引':'已取消，点击重新读取可再次搜索';
    else lastProgress='读取失败：'+e.message;
    lastErrors=errors;lastNoHistory=noHistory;
  }finally{controller=null;refreshBtn.disabled=false;stopBtn.hidden=true;updateStatus();}
}
function updateStatus(){
  if(!status)return;status.replaceChildren(make('span','',lastProgress));
  if(lastNoHistory.length){const d=make('details','ssf-no-history');d.append(make('summary','',''+lastNoHistory.length+' 张角色卡暂无聊天存档'));const p=make('div','ssf-status-details','');for(const name of lastNoHistory)p.append(make('div','',name));d.append(p);status.append(d)}
  if(lastErrors.length){const d=make('details','ssf-errors');d.append(make('summary','','有 '+lastErrors.length+' 处读取失败'));const p=make('div','ssf-status-details','');for(const e of lastErrors)p.append(make('div','',e));d.append(p);status.append(d)}
  if(dirty&&index&&!controller)status.append(make('span','ssf-stale','数据可能有更新，可重新读取。'));
}
function highlighted(el,text){
  const value=str(text);const ts=terms(query).sort((a,b)=>b.length-a.length);
  if(!ts.length){el.textContent=value;return}
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const regex=new RegExp(ts.map(escape).join('|'),'giu');
  let start=0;for(const m of value.matchAll(regex)){el.append(document.createTextNode(value.slice(start,m.index)),make('mark','',m[0]));start=m.index+m[0].length;}el.append(document.createTextNode(value.slice(start)));
}
function icon(name){return make('i','fa-solid '+name)}
function avatar(group){
  const a=make('div','ssf-avatar');if(group.isBook){a.append(icon('fa-book-open'));return a}
  const img=make('img');img.alt='';img.loading='lazy';img.src='/thumbnail?type=avatar&file='+encodeURIComponent(group.avatar);img.onerror=()=>{img.remove();a.append(icon('fa-user'))};a.append(img);return a;
}
async function jump(group,file){
  if(group.isBook)return;
  if(generating()||ST.isChatSaving){notice('请等当前生成或保存完成后再跳转');return}
  const id=ST.characters.findIndex(c=>c.avatar===group.avatar);
  if(id<0){notice('找不到该角色，可能已删除');return}
  if(typeof ST.selectCharacterById!=='function'){notice('当前酒馆版本不支持直接跳转');return}
  if(file&&typeof ST.openCharacterChat!=='function'){notice('当前酒馆版本不支持历史聊天跳转');return}
  try{
    if(file){const list=chatList(await api('/api/characters/chats',{avatar_url:group.avatar}));if(!list.some(x=>chatName(x.file_name)===file))throw Error('该存档已不存在，请重新读取')}
    if(generating()||ST.isChatSaving)throw Error('请等待当前任务完成');
    await ST.selectCharacterById(id);
    if(String(ST.this_chid)!==String(id))throw Error('角色尚未成功切换');
    if(file){await ST.openCharacterChat(file);if(typeof ST.getCurrentChatId==='function'&&chatName(ST.getCurrentChatId())!==file)throw Error('未确认打开该存档');}
    closePanel();
  }catch(e){notice('跳转失败：'+e.message)}
}
function detailsText(label,body){
  const wrap=make('div','ssf-body');if(label)wrap.append(make('div','ssf-small',label));const t=make('div','ssf-full');highlighted(t,body);wrap.append(t);return wrap;
}
function resultRecord(g,r,indexKey){
  const key=g.id+'|'+r.source+'|'+(r.book||r.chat||'')+'|'+(r.uid??r.floor??r.title)+'|'+indexKey;
  const wrap=make('div','ssf-record');const top=button('',()=>{
    if(detailExpanded.has(key))detailExpanded.delete(key);else detailExpanded.add(key);renderResults();
  },'ssf-record-toggle');
  const txt=make('div','ssf-record-text');
  const title=make('div','ssf-record-title');
  highlighted(title,r.source==='chat'?r.chat+' · 第 '+r.floor+' 楼 · '+r.speaker:r.source==='world'?r.book+' · '+r.title:r.title);
  const sn=make('div','ssf-snippet');highlighted(sn,snippet(r,query));txt.append(title,sn);top.append(txt,icon(detailExpanded.has(key)?'fa-chevron-up':'fa-chevron-down'));top.setAttribute('aria-expanded',String(detailExpanded.has(key)));wrap.append(top);
  if(detailExpanded.has(key)){
    const body=make('div','ssf-record-content');
    if(r.source==='world'){body.append(make('div','ssf-small',[r.binding,r.disabled?'已禁用':'' ].filter(Boolean).join(' · ')));if(r.keywords)body.append(detailsText('关键词',r.keywords));body.append(detailsText('正文',r.text));}
    else if(r.source==='chat'){if(r.previous)body.append(detailsText('上一条 · '+r.previous.speaker,r.previous.text));body.append(detailsText('命中消息 · '+r.speaker,r.text));if(r.next)body.append(detailsText('下一条 · '+r.next.speaker,r.next.text));body.append(button('打开此聊天',()=>jump(g,r.chat),'ssf-secondary'));}
    else body.append(detailsText(r.title,r.text));
    wrap.append(body);
  }return wrap;
}
function renderResults(){
  if(!results)return;const scroll=results.scrollTop;results.replaceChildren();
  if(!query.trim()){results.append(make('div','ssf-empty','输入记得的关键词，即可从所有角色中寻找。'));return}
  if(!index){results.append(make('div','ssf-empty',controller?'正在建立搜索索引…':'点击搜索以读取角色、聊天及世界书。'));return}
  const all=findResults(index,query,scope,sort);
  results.append(make('div','ssf-summary','匹配 '+all.filter(g=>!g.isBook).length+' 张角色卡'+(all.some(g=>g.isBook)?' · '+all.filter(g=>g.isBook).length+' 本未关联世界书':'')));
  if(!all.length){results.append(make('div','ssf-empty','没有匹配结果。可以尝试更短的关键词，或切换搜索范围。'));return}
  for(const g of all.slice(0,limit)){
    const card=make('section','ssf-card');
    const header=make('div','ssf-card-header');
    const open=button('',()=>{if(expanded.has(g.id))expanded.delete(g.id);else {expanded.add(g.id);for(const source of Object.keys(SOURCES))if(g.counts[source])sourceExpanded.add(g.id+'|'+source);}renderResults()},'ssf-card-toggle');
    open.setAttribute('aria-expanded',String(expanded.has(g.id)));
    const name=make('div','ssf-card-name');name.append(make('div','ssf-name',g.name));const counts=make('div','ssf-counts');
    for(const [s,label] of Object.entries(SOURCES))if(g.counts[s])counts.append(make('span','ssf-count',label+' '+g.counts[s]));name.append(counts);open.append(avatar(g),name,icon(expanded.has(g.id)?'fa-chevron-up':'fa-chevron-down'));header.append(open);
    if(!g.isBook){const j=button('打开',()=>jump(g),'ssf-open');j.title='打开角色';header.append(j)}card.append(header);
    if(expanded.has(g.id)){
      const inner=make('div','ssf-card-inner');
      for(const [s,label] of Object.entries(SOURCES)){
        if(!g.counts[s])continue;const key=g.id+'|'+s;
        const block=make('div','ssf-source');const trigger=button('',()=>{if(sourceExpanded.has(key))sourceExpanded.delete(key);else sourceExpanded.add(key);renderResults()},'ssf-source-toggle');
        trigger.append(make('span','',label+' · '+g.counts[s]+' 处'),icon(sourceExpanded.has(key)?'fa-chevron-up':'fa-chevron-down'));trigger.setAttribute('aria-expanded',String(sourceExpanded.has(key)));block.append(trigger);
        if(sourceExpanded.has(key)){
          const records=g.matches.filter(r=>r.source===s);const n=sourceLimit.get(key)||10;
          records.slice(0,n).forEach((r,i)=>block.append(resultRecord(g,r,i)));
          if(records.length>n)block.append(button('更多匹配（剩余 '+(records.length-n)+'）',()=>{sourceLimit.set(key,n+10);renderResults()},'ssf-secondary'));
        }inner.append(block);
      }card.append(inner);
    }results.append(card);
  }
  if(all.length>limit)results.append(button('加载更多角色',()=>{limit+=24;renderResults()},'ssf-secondary'));
  results.scrollTop=scroll;
}
function selectScope(value){scope=value;limit=24;for(const b of filterBar.children)b.setAttribute('aria-pressed',String(b.dataset.scope===scope));renderResults()}
function updateClearButton(){if(clearBtn)clearBtn.disabled=!queryInput?.value;}
function clearSearch(){clearTimeout(debounceTimer);queryInput.value='';expanded.clear();sourceExpanded.clear();detailExpanded.clear();sourceLimit.clear();runSearch();if(results)results.scrollTop=0;}
function runSearch(){query=queryInput.value.trim();limit=24;updateClearButton();renderResults();if(query&&!index&&!controller)void buildIndex();}

const UPDATE_KEY='sea_salt_find';
let updateBusy=false,updateReady=false,updateAvailable=false,updatePreparing=false,lastUpdateCheck=0,updateMessage='版本更新';
const updateButtons=new Set();
function updateConfig(){
  const value=extension_settings[UPDATE_KEY];
  if(!value||typeof value!=='object')extension_settings[UPDATE_KEY]={autoPrepare:true};
  else if(typeof value.autoPrepare!=='boolean')value.autoPrepare=true;
  return extension_settings[UPDATE_KEY];
}
function makeUpdateButton(){
  const b=button('',handleUpdateClick,'ssf-update ssf-icon');
  b.append(icon('fa-arrows-rotate'));updateButtons.add(b);refreshUpdateButtons();return b;
}
function refreshUpdateButtons(){
  const state=updateReady?'ready':updatePreparing?'preparing':updateAvailable?'available':'idle';
  for(const b of updateButtons){
    b.dataset.update=state;b.title=updateMessage;b.setAttribute('aria-label',updateMessage);b.disabled=updateBusy&&!updateReady;
    const i=b.querySelector('i');if(i)i.className='fa-solid fa-arrows-rotate'+(updatePreparing?' fa-spin':'');
  }
}
async function extensionRequest(action){
  const id=Object.keys(extensionTypes||{}).find(x=>x.split('/').pop()==='sea-salt-find');
  if(!id)throw Error('未找到寻卡的安装目录');
  return api('/api/extensions/'+action,{extensionName:id.split('/').pop(),global:extensionTypes[id]==='global'});
}
function canPrepare(){return !generating()&&!ST.isChatSaving&&!controller;}
async function checkUpdate(manual=false){
  if(updateReady||updateBusy||(!manual&&Date.now()-lastUpdateCheck<30000))return;
  lastUpdateCheck=Date.now();updateBusy=true;updateMessage='正在检查更新';refreshUpdateButtons();
  try{
    const r=await extensionRequest('version');
    if(!r.remoteUrl||typeof r.isUpToDate!=='boolean')throw Error('未找到可更新的 Git 仓库');
    updateAvailable=!r.isUpToDate;
    updateMessage=updateAvailable?'发现新版，点击准备更新':'当前已是最新版本';
    if(manual&&!updateAvailable)notice(updateMessage);
  }catch(e){updateMessage='检查失败，点击重试';if(manual)notice('检查失败：'+e.message);}
  finally{updateBusy=false;refreshUpdateButtons()}
  if(updateAvailable&&updateConfig().autoPrepare&&canPrepare())void prepareUpdate(true);
}
async function prepareUpdate(auto=false){
  if(updateBusy||updateReady||!updateAvailable)return;
  if(!canPrepare()){if(!auto)notice('请等待生成、保存或数据读取完成后再更新');return}
  updateBusy=true;updatePreparing=true;updateMessage='正在后台下载安装更新';refreshUpdateButtons();
  try{
    if(typeof ST.saveSettings==='function')await ST.saveSettings();
    const r=await extensionRequest('update');
    if(typeof r.isUpToDate!=='boolean'||!r.shortCommitHash)throw Error('无法确认更新结果');
    updateAvailable=false;updateReady=true;updateMessage='新版已就绪，点击刷新';
    notice('海盐寻卡：新版已就绪，点击绿色更新按钮刷新');
  }catch(e){updateMessage='更新失败，点击重试';if(!auto)notice('更新失败：'+e.message)}
  finally{updateBusy=false;updatePreparing=false;refreshUpdateButtons()}
}
async function reloadPrepared(){
  if(updateBusy||!updateReady)return;
  if(!canPrepare()){notice('请等待生成、保存或数据读取完成后再刷新');return}
  if(!confirm('海盐寻卡新版已下载，现在刷新酒馆？'))return;
  updateBusy=true;refreshUpdateButtons();
  try{if(typeof ST.saveSettings==='function')await ST.saveSettings();if(!canPrepare())throw Error('当前仍有任务进行');location.reload()}
  catch(e){updateBusy=false;refreshUpdateButtons();notice('暂未刷新：'+e.message)}
}
function handleUpdateClick(){
  if(updateReady){void reloadPrepared();return}
  if(updateBusy){notice(updateMessage);return}
  if(updateAvailable){void prepareUpdate();return}
  void checkUpdate(true);
}
function initUpdates(){
  updateConfig();void checkUpdate();
  setInterval(()=>{if(document.hidden)return;if(updateAvailable&&updateConfig().autoPrepare&&canPrepare())void prepareUpdate(true);else void checkUpdate()},300000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkUpdate()});
  window.addEventListener('online',()=>{lastUpdateCheck=0;void checkUpdate()});
}

function createPanel(){
  panelHost=document.createElement('sea-salt-find-root');panelHost.id='sea-salt-find-root';
  const hostStyles={all:'initial',position:'relative',width:'100%',height:'100%',margin:'0',padding:'0',border:'0',overflow:'visible',display:'block','pointer-events':'auto',visibility:'visible',opacity:'1',transform:'none','box-sizing':'border-box'};
  for(const [key,value] of Object.entries(hostStyles))panelHost.style.setProperty(key,value,'important');
  panelShadow=typeof panelHost.attachShadow==='function'?panelHost.attachShadow({mode:'open'}):panelHost;
  const sheet=make('style');sheet.textContent=panelStyles;panelShadow.append(sheet);
  panel=make('div','ssf-overlay');panel.id='sea-salt-find-panel';panel.hidden=false;
  const dialog=make('div','ssf-dialog');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','ssf-heading');
  const head=make('header','ssf-head');const title=make('h2','','海盐寻卡');title.id='ssf-heading';const close=button('',closePanel,'ssf-icon');close.title='关闭';close.setAttribute('aria-label','关闭');close.append(icon('fa-xmark'));const headActions=make('div','ssf-head-actions');headActions.append(makeUpdateButton(),close);head.append(title,headActions);
  const tools=make('div','ssf-tools');const form=make('form','ssf-search');queryInput=make('input');queryInput.type='search';queryInput.placeholder='输入记得的关键词';queryInput.autocomplete='off';queryInput.setAttribute('aria-label','搜索关键词');const field=make('div','ssf-search-field');clearBtn=button('',clearSearch,'ssf-clear');clearBtn.title='清空搜索';clearBtn.setAttribute('aria-label','清空搜索');clearBtn.append(icon('fa-xmark'));clearBtn.disabled=true;field.append(queryInput,clearBtn);const submit=button('搜索',()=>{},'ssf-primary');submit.type='submit';form.append(field,submit);form.addEventListener('submit',e=>{e.preventDefault();clearTimeout(debounceTimer);runSearch()});queryInput.addEventListener('input',()=>{updateClearButton();clearTimeout(debounceTimer);debounceTimer=setTimeout(runSearch,350)});
  filterBar=make('div','ssf-filters');for(const [s,label] of Object.entries({all:'全部',...SOURCES})){const b=button(label,()=>selectScope(s));b.dataset.scope=s;b.setAttribute('aria-pressed',String(s===scope));filterBar.append(b)}
  const control=make('div','ssf-controls');sortInput=make('select');sortInput.setAttribute('aria-label','结果排序');for(const [value,label] of [['match','匹配优先'],['recent','最近游玩']]){const o=make('option','',label);o.value=value;sortInput.append(o)}sortInput.addEventListener('change',()=>{sort=sortInput.value;renderResults()});
  refreshBtn=button('重新读取',()=>void buildIndex(),'ssf-secondary');stopBtn=button('停止读取',()=>controller?.abort(),'ssf-secondary');stopBtn.hidden=true;
  const autoLabel=make('label','ssf-auto-label');const autoToggle=make('input');autoToggle.type='checkbox';autoToggle.checked=updateConfig().autoPrepare;
  autoToggle.onchange=()=>{updateConfig().autoPrepare=autoToggle.checked;ST.saveSettingsDebounced?.();if(autoToggle.checked&&updateAvailable)void prepareUpdate(true)};
  autoLabel.append(autoToggle,document.createTextNode('自动准备更新'));
  control.append(sortInput,refreshBtn,stopBtn,autoLabel);
  status=make('div','ssf-status');status.setAttribute('aria-live','polite');tools.append(form,filterBar,control,status);results=make('div','ssf-results');dialog.append(head,tools,results);panel.append(dialog);panelShadow.append(panel);
  panel.addEventListener('click',e=>{if(e.target===panel)closePanel()});panel.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePanel()}else if(e.key==='Tab'){const focus=[...dialog.querySelectorAll('button,input,select,summary')].filter(el=>!el.disabled&&el.getClientRects().length);if(focus.length&&e.shiftKey&&panelShadow.activeElement===focus[0]){e.preventDefault();focus.at(-1).focus()}else if(focus.length&&!e.shiftKey&&panelShadow.activeElement===focus.at(-1)){e.preventDefault();focus[0].focus()}}});
  renderResults();updateStatus();
}
function setImportant(el,props){for(const [key,value] of Object.entries(props))el.style.setProperty(key,value,'important');return el;}
function reportOpenError(error){console.error('[海盐寻卡] 打开失败',error);if(globalThis.toastr?.error)globalThis.toastr.error('寻卡打开失败：'+(error?.message||error));else globalThis.alert?.('寻卡打开失败：'+(error?.message||error));}
function ensurePanel(){
  if(panel&&panelHost)return;
  try{createPanel();}catch(e){panelHost?.remove();panel=null;panelHost=null;panelShadow=null;throw e;}
}
function ensureModal(){
  if(modalHost)return;
  modalHost=document.createElement('dialog');modalHost.id='ssf-native-modal';
  setImportant(modalHost,{position:'fixed',inset:'0',width:'100%',height:'100%','max-width':'none','max-height':'none',margin:'0',padding:'0',border:'0',background:'transparent',overflow:'hidden','z-index':'2147483647','box-sizing':'border-box',display:'none'});
  modalHost.addEventListener('cancel',e=>{e.preventDefault();closePanel()});
  modalHost.addEventListener('close',()=>{if(modalHost.open)return;modalHost.style.setProperty('display','none','important');if(panelMode==='modal')panelMode='';});
  if(globalThis.CSS?.supports?.('height','100dvh'))modalHost.style.setProperty('height','100dvh','important');
  document.body.append(modalHost);
}
function showInline(){
  try{
    ensurePanel();if(!inlineSlot)return;
    if(modalHost?.open){modalHost.close();modalHost.style.setProperty('display','none','important')}
    inlineSlot.append(panelHost);panelMode='inline';panel.dataset.mode='inline';panel.hidden=false;
    panelHost.style.setProperty('height','auto','important');panelHost.style.setProperty('display','block','important');
    renderResults();updateStatus();
  }catch(e){reportOpenError(e);if(inlineSlot){inlineSlot.replaceChildren(make('div','','打开失败：'+(e?.message||e)));}}
}
function openPanel(){
  try{
    ensurePanel();ensureModal();restoreFocus=document.activeElement;
    modalHost.append(panelHost);panelMode='modal';panel.dataset.mode='modal';panel.hidden=false;
    panelHost.style.setProperty('height','100%','important');panelHost.style.setProperty('display','block','important');
    modalHost.style.setProperty('display','block','important');
    if(!modalHost.open){if(typeof modalHost.showModal==='function'){try{modalHost.showModal()}catch{modalHost.setAttribute('open','')}}else modalHost.setAttribute('open','')}
    requestAnimationFrame(()=>{if(!globalThis.matchMedia?.('(pointer: coarse)').matches)queryInput?.focus({preventScroll:true})});
  }catch(e){if(modalHost)modalHost.style.setProperty('display','none','important');reportOpenError(e);}
}
function closePanel(){
  if(!panel)return;
  if(panelMode==='inline'){if(inlineHeader&&inlineSlot?.getClientRects().length)inlineHeader.click();return;}
  if(modalHost){if(modalHost.open&&typeof modalHost.close==='function')modalHost.close();else modalHost.removeAttribute('open');modalHost.style.setProperty('display','none','important')}
  panelMode='';restoreFocus?.focus?.({preventScroll:true});

}
function nativeSettings(target){
  const outer=make('div');outer.id='sea-salt-find-settings';
  const drawer=make('div','inline-drawer');
  const header=make('div','inline-drawer-toggle inline-drawer-header ssf-launch-header');inlineHeader=header;header.setAttribute('role','button');header.tabIndex=0;
  const title=make('b','','海盐寻卡');
  const update=makeUpdateButton();update.addEventListener('click',e=>e.stopPropagation());
  const arrow=make('div','inline-drawer-icon fa-solid fa-circle-chevron-right down');
  header.append(title,update,arrow);
  drawer.append(header);outer.append(drawer);target.append(outer);
  const launch=e=>{e.preventDefault();e.stopImmediatePropagation?.();e.stopPropagation();openPanel()};
  header.addEventListener('click',launch);
  header.addEventListener('keydown',e=>{if(e.target===header&&(e.key==='Enter'||e.key===' '))launch(e)});
}
function ensureEntry(){
  const menu=document.querySelector('#extensionsMenu');
  if(menu&&!document.getElementById('sea-salt-find-menu')){
    const entry=make('div','extension_container');entry.id='sea-salt-find-menu';
    const item=make('div','list-group-item flex-container');item.setAttribute('role','button');item.tabIndex=0;item.append(icon('fa-magnifying-glass'),make('span','','海盐寻卡'));item.addEventListener('click',openPanel);
    item.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openPanel()}});
    entry.append(item);menu.append(entry);
  }
  const settings=document.querySelector('#extensions_settings2')||document.querySelector('#extensions_settings');
  if(settings&&!document.getElementById('sea-salt-find-settings'))nativeSettings(settings);
  return !!(menu||settings);
}

function init(){
  if(globalThis.seaSaltFind?.version===VERSION)return;
  globalThis.seaSaltFind={open:openPanel,version:VERSION};
  SlashCommandParser.addCommandObject(SlashCommand.fromProps({name:COMMAND,callback:()=>{openPanel();return ''},helpString:'打开海盐寻卡，搜索角色、历史聊天及世界书。'}));
  ensureEntry();initUpdates();let tries=0;const t=setInterval(()=>{ensureEntry();if(++tries>=25)clearInterval(t)},1200);
  for(const key of ['CHAT_CHANGED','MESSAGE_RECEIVED','MESSAGE_SENT','MESSAGE_EDITED','MESSAGE_DELETED','CHARACTER_EDITED','CHARACTER_DELETED','WORLDINFO_UPDATED']){
    const ev=ST.event_types?.[key];if(ev&&ST.eventSource?.on)ST.eventSource.on(ev,()=>{dirty=true;updateStatus()});
  }
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
