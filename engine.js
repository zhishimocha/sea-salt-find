export const SOURCES = {world:'世界书',chat:'聊天记录',profile:'角色设定'};
export const str = value => Array.isArray(value) ? value.map(str).join('、') : typeof value === 'string' ? value : value == null ? '' : String(value);
export const normalize = value => str(value).normalize('NFKC').toLocaleLowerCase();
export function terms(query) {
  const tokens = String(query).match(/"[^"]+"|“[^”]+”|[^\s]+/g) || [];
  return [...new Set(tokens.map(t=>normalize(t.replace(/^["“]|["”]$/g,'').trim())).filter(Boolean))];
}
export const basename = s => str(s).replace(/\.png$/i,'');
export const chatName = s => str(s).replace(/\.jsonl$/i,'');
export function parseDate(value) {
  if(typeof value==='number') return value < 1e12 ? value*1000 : value;
  const t=Date.parse(value||'');return Number.isFinite(t)?t:0;
}
export function profiles(card){
  const d=card.data||card;
  return Object.entries({名称:d.name||card.name,人物描述:d.description||card.description,性格:d.personality||card.personality,场景:d.scenario||card.scenario,开场白:d.first_mes||card.first_mes,备选开场白:d.alternate_greetings,对话示例:d.mes_example||card.mes_example,作者备注:d.creator_notes||card.creator_notes,标签:d.tags||card.tags})
    .filter(([,v])=>str(v).trim()).map(([title,v])=>({source:'profile',title,text:str(v)}));
}
export function worldRecords(bookName,book){
  const entries=Array.isArray(book?.entries)?book.entries:Object.values(book?.entries||{});
  return entries.filter(Boolean).map((e,i)=>({
    source:'world',title:str(e.comment||e.name||'未命名条目'),book:bookName,uid:String(e.uid??e.id??i),
    keywords:[str(e.key??e.keys),str(e.keysecondary??e.secondary_keys)].filter(Boolean).join('、'),
    text:str(e.content),disabled:e.disable===true||e.enabled===false
  }));
}
export function chatRecords(file,raw){
  const messages=Array.isArray(raw)?raw.filter(x=>x&&typeof x.mes==='string'):[];
  return messages.map((m,i)=>({source:'chat',title:file,chat:file,floor:i+1,speaker:str(m.name)||(m.is_user?'User':'Char'),text:m.mes,
    previous:i?{speaker:str(messages[i-1].name),text:messages[i-1].mes}:null,
    next:i+1<messages.length?{speaker:str(messages[i+1].name),text:messages[i+1].mes}:null,
    date:parseDate(m.send_date)}));
}
export function recordText(r){return normalize([r.title,r.book,r.keywords,r.speaker,r.text].filter(Boolean).join('\n'))}
export function findResults(cards,query,scope='all',sort='match'){
  const ts=terms(query);if(!ts.length)return [];
  const out=[];
  for(const group of cards){
    const recs=group.records.filter(r=>scope==='all'||r.source===scope);
    const matches=[];const covered=new Set();
    for(const r of recs){
      const hay=r._search??(r._search=recordText(r));
      const hits=ts.filter(t=>hay.includes(t));if(!hits.length)continue;
      hits.forEach(t=>covered.add(t));matches.push(r);
    }
    if(covered.size!==ts.length)continue;
    const counts={world:0,chat:0,profile:0};
    matches.forEach(r=>counts[r.source]++);
    out.push({...group,matches,counts});
  }
  return out.sort((a,b)=>sort==='recent'?(b.recent||0)-(a.recent||0)||b.matches.length-a.matches.length:b.matches.length-a.matches.length||(b.recent||0)-(a.recent||0)||a.name.localeCompare(b.name,'zh-CN'));
}
export function snippet(r,query,limit=160){
  const s=str(r.text).replace(/\s+/g,' ').trim();const ts=terms(query);const low=normalize(s);
  const positions=ts.map(t=>low.indexOf(t)).filter(i=>i>=0);
  const start=positions.length?Math.max(0,Math.min(...positions)-40):0;
  return (start?'…':'')+s.slice(start,start+limit)+(s.length>start+limit?'…':'');
}
export async function pool(items,limit,fn,signal){
  let i=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(i<items.length){if(signal?.aborted) throw new DOMException('取消','AbortError');const n=i++;await fn(items[n],n);}
  }));
}

// ST 1.16 returns {error:true} when a character has no chat directory; only suppress the warning if server-provided activity statistics also show no history.
export function isNoChatHistory(card,error){
  const zero=v=>v===0||v==='0';
  return error?.code==='ST_JSON_ERROR'&&error.responseError===true&&zero(card?.chat_size)&&zero(card?.date_last_chat);
}
