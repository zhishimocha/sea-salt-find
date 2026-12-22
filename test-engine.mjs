import assert from 'node:assert/strict';
import {terms,findResults,profiles,chatRecords,worldRecords,pool,snippet,chatName} from './engine.js';
const group={id:'a',name:'周聿舟',recent:100,records:[
 ...profiles({data:{name:'周聿舟',description:'大学摄影社'}}),
 ...worldRecords('校园',{entries:{'0':{comment:'人物关系',key:['青梅竹马'],content:'共同读书'}}}),
 ...chatRecords('初见',[{chat_metadata:{}},{name:'User',mes:'好久不见'},{name:'Char',mes:'你是我的青梅竹马'},{name:'User',mes:'记得。'}])
]};
const other={id:'b',name:'沈知珩',recent:200,records:worldRecords('未关联',{entries:[{comment:'人物关系',keys:['青梅竹马'],content:'别的故事'}]})};
assert.deepEqual(terms('摄影 “青梅竹马” 摄影'),['摄影','青梅竹马']);
assert.equal(terms('ＡＢＣ')[0],'abc');
assert.equal(findResults([group,other],'青梅竹马').length,2);
assert.equal(findResults([group,other],'青梅竹马','chat').length,1);
assert.equal(findResults([group,other],'青梅竹马','world').length,2);
assert.equal(findResults([group,other],'摄影 青梅竹马').length,1);
assert.equal(findResults([group,other],'摄影 青梅竹马','world').length,0);
assert.equal(findResults([group,other],'青梅竹马','all','recent')[0].id,'b');
const hit=findResults([group],'青梅竹马','chat')[0].matches[0];
assert.equal(hit.floor,2);assert.equal(hit.previous.text,'好久不见');assert.equal(hit.next.text,'记得。');
assert.ok(snippet(hit,'青梅竹马').includes('青梅竹马'));
assert.equal(chatName('初见.jsonl'),'初见');
const seen=[];await pool([1,2,3,4,5],2,async n=>seen.push(n));assert.deepEqual(seen.sort(),[1,2,3,4,5]);
const c=new AbortController();c.abort();await assert.rejects(pool([1],2,async()=>{},c.signal),{name:'AbortError'});
console.log('PASS: 13 search, filtering, multi-keyword, preview, and concurrency assertions');
