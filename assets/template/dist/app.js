/* Local course content is supplied by course.js. */
(()=>{
'use strict';
const D=window.StudyCourse,K=window.StudyCore;
const $=s=>document.querySelector(s);
const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='study-site-v1:'+D.id;
const allQuestions=D.questions;
const lesson=id=>D.lessons.find(item=>item.id===id);
const question=id=>allQuestions.find(item=>item.id===id);
const chapter=id=>D.chapters.find(item=>item.id===Number(id));
const client=crypto.randomUUID();
let state={...K.empty(),exampleDrafts:{},highlights:{}}, ready=false, storageError=false, loadError=false;
let disk=false,diskBlocked=false,writing=false,queued=null,revision=0,sequence=0,cached=null;
let saveText='正在恢复学习记录…';

function restore(raw){
 if(raw?.siteId!==D.id)throw Error('此备份不属于本站');
 const restored={...K.clean(raw,D.lessons,allQuestions),exampleDrafts:{},highlights:{}};
 for(const item of D.lessons){
  const marks=raw.highlights?.[item.id];
  if(Array.isArray(marks)&&marks.length)restored.highlights[item.id]=marks.slice(0,250).filter(validHighlight);
 }
 const ids=D.lessons.map(item=>'lesson-'+item.id).concat(D.chapters.map(item=>'chapter-'+item.id));
 for(const id of ids){
  const text=raw.exampleDrafts?.[id];
  if(typeof text==='string'&&text.length<=50000)restored.exampleDrafts[id]=text;
 }
 return restored;
}
const highlightColors={red:'红色',orange:'橙色',yellow:'黄色',green:'绿色',cyan:'青色',blue:'蓝色',purple:'紫色'};
const highlightBar=document.createElement('div');
highlightBar.className='lesson-highlight-bar';
highlightBar.hidden=true;
highlightBar.setAttribute('role','group');
highlightBar.setAttribute('aria-label','选中文字的标记颜色');
highlightBar.innerHTML=Object.entries(highlightColors).map(([color,label])=>`<button type="button" data-color="${color}" title="${label}" aria-label="标成${label}">${label[0]}</button>`).join('')+'<button type="button" data-color="clear" class="secondary">清除标记</button>';
document.body.append(highlightBar);
let selectedLessonText=null;
function highlightLesson(){
 const [page,id]=location.hash.slice(1).split('/');
 const root=page==='lesson'&&$('#lesson-content');
 return root&&{root,key:id};
}
function validHighlight(m){
 return m&&Number.isSafeInteger(m.start)&&m.start>=0&&typeof m.text==='string'&&m.text.length>0&&m.text.length<=14000&&Object.hasOwn(highlightColors,m.color);
}
function readLessonHighlights(key){return state.highlights[key]||[];}
function locateLessonHighlight(mark,text){
 let start=mark.start;
 if(text.slice(start,start+mark.text.length)!==mark.text){
  start=text.indexOf(mark.text);
  if(start<0||text.indexOf(mark.text,start+1)!==-1)return null;
 }
 return {start,end:start+mark.text.length};
}
function drawLessonHighlights(){
 if(!globalThis.CSS?.highlights||!globalThis.Highlight)return;
 const current=highlightLesson();
 const colors=Object.keys(highlightColors);
 for(const color of colors)CSS.highlights.delete('lesson-'+color);
 if(!current)return;
 const marks=readLessonHighlights(current.key);
 if(!marks.length)return;
 const {root}=current,text=root.textContent,nodes=[];
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 let offset=0;
 while(walker.nextNode()){
  const node=walker.currentNode,end=offset+node.length;
  if(end>offset)nodes.push({node,start:offset,end});
  offset=end;
 }
 const ranges=Object.fromEntries(colors.map(color=>[color,[]]));
 for(const mark of marks){
  const position=locateLessonHighlight(mark,text);
  if(!position)continue;
  const {start,end}=position;
  const first=nodes.find(n=>n.end>start),last=nodes.find(n=>n.end>=end);
  if(!first||!last)continue;
  const range=document.createRange();
  range.setStart(first.node,start-first.start);
  range.setEnd(last.node,end-last.start);
  ranges[mark.color].push(range);
 }
 for(const color of colors)if(ranges[color].length)CSS.highlights.set('lesson-'+color,new Highlight(...ranges[color]));
}
function dismissLessonHighlightBar(){selectedLessonText=null;highlightBar.hidden=true;}
document.addEventListener('selectionchange',()=>{
 if(!globalThis.CSS?.highlights||!globalThis.Highlight)return;
 const current=highlightLesson(),selection=window.getSelection();
 if(!current||!selection?.rangeCount||selection.isCollapsed){
  if(!highlightBar.contains(document.activeElement))dismissLessonHighlightBar();
  return;
 }
 const range=selection.getRangeAt(0),{root}=current;
 if(!root.contains(range.startContainer)||!root.contains(range.endContainer)||!range.toString().trim()){
  dismissLessonHighlightBar();return;
 }
 const prefix=document.createRange();prefix.selectNodeContents(root);prefix.setEnd(range.startContainer,range.startOffset);
 const start=prefix.toString().length;
 selectedLessonText={...current,start,end:start+range.toString().length};
 highlightBar.hidden=false;
});
highlightBar.addEventListener('pointerdown',event=>{if(event.target.closest('button'))event.preventDefault();});
highlightBar.addEventListener('click',event=>{
 const color=event.target.closest('button')?.dataset.color;
 if(!color||!selectedLessonText)return;
 const {root,key,start,end}=selectedLessonText;
 if(!root.isConnected||highlightLesson()?.key!==key){dismissLessonHighlightBar();return;}
 const text=root.textContent,next=[];
 for(const mark of readLessonHighlights(key)){
  const position=locateLessonHighlight(mark,text);
  if(!position||position.end<=start||position.start>=end){next.push(mark);continue;}
  if(position.start<start)next.push({start:position.start,text:text.slice(position.start,start),color:mark.color});
  if(position.end>end)next.push({start:end,text:text.slice(end,position.end),color:mark.color});
 }
 if(color!=='clear'){
  const mark={start,text:text.slice(start,end),color};
  if(!validHighlight(mark))return toast('请缩短选中的文字。');
  next.push(mark);
 }
 if(next.length>250)return toast('本节已达到标记数量上限，请先清除部分标记。');
 if(next.length)state.highlights[key]=next;
 else delete state.highlights[key];
 if(!save())toast('当前无法保存文字标记。');
 window.getSelection()?.removeAllRanges();
 dismissLessonHighlightBar();
 drawLessonHighlights();
});
document.addEventListener('pointerdown',event=>{if(!highlightBar.contains(event.target))dismissLessonHighlightBar();});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&!highlightBar.hidden){window.getSelection()?.removeAllRanges();dismissLessonHighlightBar();}
});
try{
 const raw=localStorage.getItem(KEY);
 if(raw){cached=JSON.parse(raw);state=restore(cached);}
}catch{
 storageError=true;loadError=true;
}
document.title=D.title+'学习站';
$('#brand-name').textContent=D.title+'学习站';
if(D.practicals?.length)$('.top nav').insertAdjacentHTML('beforeend',link('#practical','实操学习'));

function realLessons(ch){return D.lessons.filter(l=>!ch||l.ch===Number(ch));}
const readingSequence=D.chapters.flatMap(c=>realLessons(c.id));
function source(item){
 return (item.sources||[]).map(ref=>`${D.sources.find(src=>src.id===ref.id).name}，${ref.location}`).join('；');
}
function intro(label,title,desc){
 return `${label?`<div class="topiclabel">${label}</div>`:''}<h1>${title}</h1>${desc?`<p class="notice">${desc}</p>`:''}`;
}
function md(text){
 const target=document.createElement('div');
 window.StudyMarkdown(target,text||'');
 return target.innerHTML;
}
function inlineMd(text){
 const target=document.createElement('div');
 window.StudyMarkdown(target,text);
 const item=target.firstElementChild;
 return target.childElementCount===1&&item.tagName==='P'&&!item.querySelector('a')?item.innerHTML:e(text);
}
function figures(item){
 return (item.figures||[]).map(figure=>`<figure class="study-figure"><img src="media/${e(figure.file)}" alt="${e(figure.alt)}" loading="lazy"><figcaption>${e(figure.caption)}</figcaption></figure>`).join('');
}
function sidebar(active){
 const inPractice=/^#(?:practice|quiz)(?:\/|$)/.test(location.hash);
 $('#chapters').innerHTML=D.chapters.map(c=>`<a href="#${inPractice?'practice':'chapter'}/${c.id}" class="${c.id===Number(active)?'active':''}">第${c.id}章　${e(c.title)}<small>${realLessons(c.id).length}个讲解条目 · ${D.questions.filter(q=>q.ch===c.id).length}道练习</small></a>`).join('');
}
function home(){
 const due=Object.entries(state.review).filter(([id,r])=>question(id)&&r.due<=Date.now()).length;
 const next=lesson(state.last)||readingSequence[0];
 return `<section class="hero" aria-labelledby="home-heading"><h1 id="home-heading">${e(D.title)}学习站</h1>
 <p class="lead">${e(D.scope)}</p>
 <div class="actions">${link('#lesson/'+next.id,state.last?'继续上次学习':'开始学习','button')}${link('#notebooks','记事本','button secondary')}${link('#coverage','材料覆盖与勘误','button secondary')}</div></section>
 <div class="metrics"><div><strong>${D.lessons.length}</strong><span>知识讲解条目</span></div><div><strong>${D.questions.length}</strong><span>课程练习</span></div><div><strong>${due}</strong><span>今天待复测</span></div></div>
 <h2>按章节学习</h2><div class="chapterlist">${D.chapters.map(c=>`<div class="chapterrow"><div class="chapternum">${c.id}</div><div><h3>${link('#chapter/'+c.id,e(c.title),'titlelink')}</h3><p>${e(c.brief)}</p></div>${link('#chapter/'+c.id,'阅读本章','button secondary')}</div>`).join('')}</div>`;
}
function saveExampleDraft(field){
 const status=field.closest('.study-example').querySelector('.example-draft-status');
 state.exampleDrafts[field.dataset.exampleDraft]=field.value;
 status.textContent=save()?'草稿已提交保存，请查看保存状态。':'暂时不能保存，请复制本次作答。';
}
function studyExample(example,id,title,draftId){
 if(!example)return '';
 return `<section class="study-example content-body" id="${id}" tabindex="-1" aria-labelledby="${id}-title">
 <h2 id="${id}-title">${title}</h2><p class="notice">${e(example.origin)}</p>
 ${md(example.stem)}
 <div class="example-response"><label for="${id}-answer">作答区</label>
 <textarea id="${id}-answer" rows="5" maxlength="50000" data-example-draft="${draftId}">
${e(state.exampleDrafts[draftId]||'')}</textarea>
 <p class="notice example-draft-status" role="status">输入后自动保存草稿。</p></div>
 <details>
 <summary><span class="show-analysis">查看解析</span><span class="hide-analysis">收起解析</span></summary>
 <div class="study-example-analysis">
 <h3>答题步骤</h3><ol>${example.steps.map(step=>`<li>${md(step)}</li>`).join('')}</ol>
 <h3>参考答案</h3>${md(example.answer)}
 <h3>常见错误</h3>${md(example.pitfalls)}
 </div></details></section>`;
}
function chapterPage(id){
 const c=chapter(id);
 if(!c)return missing();
 return `${intro('第'+c.id+'章',e(c.title),e(c.brief))}
 <div class="actions">${link('#notes/'+c.id,'本章记事本','button secondary')}</div>
 <p class="notice">黄色标题表示已看完讲解。阅读时可按左右方向键切换知识点。</p>
 <div class="chapterlist">${realLessons(id).map(l=>`<div class="chapterrow lesson-row"><div><h3>${link('#lesson/'+l.id,e(l.title),state.viewedLessons[l.id]?'titlelink lesson-viewed':'titlelink')}</h3><p class="notice">${state.viewedLessons[l.id]?'已看完 · ':''}${e(source(l))}</p></div></div>`).join('')}</div>
 ${studyExample(c.check,'chapter-example','章末巩固题','chapter-'+c.id)}
 <div class="lessonfooter"><h2>本章练习</h2>${link('#practice/'+c.id,'进入本章练习','button')}</div>`;
}
function lessonPage(id){
 const l=lesson(id);
 if(!l)return missing();
 const prior=readingSequence.findIndex(item=>item.id===lastDisplayedLesson);
 if(prior>=0&&readingSequence[prior+1]?.id===id&&!state.viewedLessons[lastDisplayedLesson]){
  state.viewedLessons[lastDisplayedLesson]=Date.now();
 }
 lastDisplayedLesson=id;state.last=id;save();
 const ls=realLessons(l.ch),i=ls.indexOf(l);
 const topics=D.questions.some(q=>q.lesson===id)?link('#practice/topic/'+id,'练习这个知识点','button secondary'):'';
 return `<article class="lesson content-body"><div class="crumb">${link('#chapter/'+l.ch,'第'+l.ch+'章 '+e(chapter(l.ch).title))} / 知识点讲解</div>
 <h1>${e(l.title)}</h1><div class="actions">${btn('open-notes','本章记事本','','secondary')}${topics}</div>
 <p class="notice">材料依据 · ${e(source(l))}</p>
 <div id="lesson-content"><section><h2>这是什么</h2>${md(l.intro)}</section>
 <section><h2>怎么理解</h2>${md(l.body)}${figures(l)}</section>
 <section><h2>完整例子</h2><p class="notice">${e(l.exampleOrigin)}</p>${md(l.example)}</section>
 <section><h2>适用条件与易错点</h2>${md(l.pitfalls)}</section>
 ${l.supplement?`<section><h2>站内补充</h2>${md(l.supplement)}</section>`:''}
 </div>${studyExample(l.check,'lesson-check','本节例题','lesson-'+l.id)}
 <div class="lessonnav">${i>0?lessonNavigationLink('#lesson/'+ls[i-1].id,true):link('#chapter/'+l.ch,'本章目录')}${i<ls.length-1?lessonNavigationLink('#lesson/'+ls[i+1].id):link('#practice/'+l.ch,'进入本章练习')}</div>
 </article>`;
}
function coverage(){
 return `${intro('','材料覆盖与勘误',e(D.scope))}
 <h2>已用材料</h2><ul>${D.sources.map(s=>`<li>${e(s.name)}</li>`).join('')}</ul>
 <h2>知识点对照</h2>${table(['章节','知识点','材料位置'],readingSequence.map(l=>[chapter(l.ch).title,l.title,source(l)]))}
 ${D.limitations?.length?`<div class="note warning"><h2>材料缺口与待核事项</h2><ul>${D.limitations.map(item=>`<li>${e(item)}</li>`).join('')}</ul></div>`:''}`;
}
function practicalPage(){
 if(!D.practicals?.length)return missing();
 return `${intro('','实操学习','')}${D.practicals.map(item=>`<section class="content-body"><h2>${e(item.title)}</h2><p class="notice">${e(item.origin)}${item.sources?.length?' · '+e(source(item)):''}</p>${md(item.body)}${figures(item)}</section>`).join('')}`;
}
function render(scroll=true){
 const note=$('#chapter-note');
 if(note&&document.activeElement===note&&location.hash==='#notes/'+note.dataset.chapter){refreshNote(note);return;}
 const [page,id]=(location.hash.slice(1)||'home').split('/');
 if(page!=='lesson'&&page!=='chapter')lastDisplayedLesson=null;
 const active=['chapter','notes','practice'].includes(page)?id:page==='lesson'?lesson(id)?.ch:null;
 sidebar(active);
 const routes={home,chapter:chapterPage,notebooks:notebooksPage,notes:notesPage,lesson:lessonPage,
  practice:()=>practice(location.hash.slice(1).split('/')),quiz,review,records,coverage,practical:practicalPage};
 const html=Object.hasOwn(routes,page)?routes[page](id):missing();
 const warning=storageError?'<div class="note warning">当前记录无法读取或保存，请尝试导出本页备份。</div>':'';
 $('#main').innerHTML=warning+`<div class="save-panel"><p id="save-status" role="status">${e(saveText)}</p><details class="storage-details"><summary>保存方式与帮助</summary>${btn('retry-save','重新保存','','secondary')}<p class="notice">${disk?'作答和笔记保存在本站的本机记录文件。':'此入口使用当前浏览器存储。'}可在「学习记录」下载备份。</p></details></div>`+html;
 document.querySelectorAll('.top nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+page||page==='quiz'&&a.hash==='#practice'));
 if(scroll){window.scrollTo(0,0);$('#main').focus({preventScroll:true});}
 refreshNote($('#chapter-note'));
 if($('#notebook-dialog').open)refreshNote($('#quiz-note'));
 dismissLessonHighlightBar();drawLessonHighlights();
 $('#sidebar').classList.remove('open');
 $('#menubtn').setAttribute('aria-expanded','false');
}

function saveStatus(text){saveText=text;const el=$('#save-status');if(el)el.textContent=text;const noteStatus=$('#notebook-save-status');if(noteStatus)noteStatus.textContent=text;}
function cacheState(pending=false){try{localStorage.setItem(KEY,JSON.stringify({...state,siteId:D.id,_diskRevision:revision,_pendingDisk:pending,_diskClient:client}));return true;}catch{return false;}}
function save(){
 if(!ready||loadError)return false;
 if(state.session){state.session.updatedAt=Date.now();state.sessions[state.session.id]=state.session;}
 const cachedOK=cacheState(disk);storageError=!cachedOK&&!disk;
 if(disk){queued=JSON.stringify({...state,siteId:D.id});saveStatus('正在自动保存到此电脑…');flushDisk();return true;}
 saveStatus(cachedOK?'已自动保存到当前浏览器':'未能保存，请立即导出备份');return cachedOK;
}
async function flushDisk(){
 if(!disk||writing||diskBlocked||!queued)return;writing=true;
 try{while(queued){const snapshot=queued;queued=null;const body=JSON.stringify({state:JSON.parse(snapshot),revision,client,sequence:++sequence});
  try{const response=await fetch('/api/state',{method:'POST',headers:{'Content-Type':'application/json'},body});const result=await response.json();if(!response.ok){if(response.status===409)diskBlocked=true;throw Error(result.error||'保存失败');}revision=result.revision;cacheState(!!queued);if(!queued)saveStatus('已保存到此电脑 · '+new Date().toLocaleTimeString('zh-CN',{hour12:false}));}
  catch(err){queued=queued||snapshot;saveStatus('尚未保存到电脑：'+err.message+'。请导出备份或点击重新保存。');break;}
 }}finally{writing=false;}
}
function flushOnExit(){if(disk&&queued&&!diskBlocked){navigator.sendBeacon('/api/state',new Blob([JSON.stringify({state:JSON.parse(queued),revision,client,sequence:++sequence})],{type:'application/json'}));}}
async function boot(){
 if(location.hostname==='127.0.0.1'){
  try{const response=await fetch('/api/state',{cache:'no-store'});if(response.ok){const result=await response.json();if(result.siteId!==D.id||!Number.isInteger(result.revision))throw Error('记录服务响应不正确');revision=result.revision;
   if(cached?._pendingDisk){
    if(result.revision!==cached._diskRevision&&result.client!==cached._diskClient){
     const persisted=result.state&&restore(result.state);
     if(JSON.stringify(persisted)!==JSON.stringify(state))throw Error('电脑上有较新记录，请导出本页草稿后刷新');
    }
   }else if(result.state){state=restore(result.state);}
   disk=true;storageError=false;loadError=false;
  }else if(response.status!==404){throw Error('无法读取电脑记录');}}catch(err){saveText='电脑记录暂时无法恢复：'+err.message;diskBlocked=true;loadError=true;}
 }
 ready=true;if(!diskBlocked&&!loadError)save();else if(loadError&&!diskBlocked)saveText='原记录无法读取，暂不覆盖。请保留旧备份后联系助手检查。';render();
}
window.addEventListener('pagehide',flushOnExit);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flushOnExit();});

let referenceEdit=null;
const referenceBox=$('#reference-dialog'), referenceField=$('#reference-text');
referenceField.maxLength=K.REFERENCE_ANSWER_LIMIT;
function editReference(q){
 const current=state.referenceAnswers[q.id]?.[0]||'';
 referenceEdit={id:q.id,current};
 referenceField.value=current||q.standardAnswer;
 $('#reference-error').textContent='';
 referenceBox.querySelector('[value=reset]').hidden=!current;
 referenceBox.showModal();
 referenceField.focus();
}
$('#reference-form').onsubmit=ev=>{
 ev.preventDefault();
 if(!referenceEdit||!ready)return;
 const {id,current}=referenceEdit,q=question(id);
 const input=referenceField.value.trim();
 const reset=ev.submitter?.value==='reset';
 const fail=message=>{$('#reference-error').textContent=message;};
 if(!reset&&(!input||input.length>K.REFERENCE_ANSWER_LIMIT))return fail('请输入参考答案，最多'+K.REFERENCE_ANSWER_LIMIT+'个字符。');
 if(loadError)return fail('原记录暂时无法读取。恢复记录后再保存。');
 const next=reset||input===q.standardAnswer.trim()?'':input;
 const previous=state.referenceAnswers[id]||[];
 const changedElsewhere=(previous[0]||'')!==current;
 const versions=[...new Set([next,...previous.slice(changedElsewhere?0:1)])];
 if(next||previous.length)state.referenceAnswers[id]=versions;
 const saved=save();
 referenceBox.close();
 render(false);
 $('.exam-answer [data-action=edit-reference]')?.focus({preventScroll:true});
 toast(saved?(next?'已更新参考答案，请查看保存状态。':'已恢复站内原版，请查看保存状态。'):'参考答案未能保存，请查看保存状态。');
};
referenceBox.addEventListener('close',()=>{referenceEdit=null;});
let toastTimer;
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),4000);}
function btn(action,label,extra='',cls=''){return `<button type="button" data-action="${action}" ${extra} class="${cls}">${label}</button>`;}
function link(url,label,cls=''){return `<a href="${url}" class="${cls}">${label}</a>`;}
function lessonNavigationLink(url,previous=false){return `<a href="${url}" rel="${previous?'prev':'next'}" aria-keyshortcuts="${previous?'ArrowLeft':'ArrowRight'}">${previous?'上一知识点':'下一知识点'}</a>`;}
function table(head,rows,caption=''){return `<div class="tablewrap"><table>${caption?`<caption>${e(caption)}</caption>`:''}<thead><tr>${head.map(x=>`<th scope="col">${e(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${e(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
function date(t){return new Date(t).toLocaleString('zh-CN',{hour12:false});}
function dateOnly(t){return new Date(t).toLocaleDateString('zh-CN');}
function backupFile(extension='json'){return new File([JSON.stringify({...state,siteId:D.id},null,2)],'学习记录_'+D.id+'_'+new Date().toISOString().slice(0,10)+'.'+extension,{type:extension==='json'?'application/json':'text/plain'});}
async function shareBackup(){
 try{if(!navigator.share||!navigator.canShare)return toast('当前浏览器不支持分享文件。请尝试“导出学习备份”，或用手机系统浏览器打开本站。');
  let file=backupFile();if(!navigator.canShare({files:[file]}))file=backupFile('txt');
  if(!navigator.canShare({files:[file]}))return toast('当前浏览器不支持分享备份文件，请用“导出学习备份”下载。');
  await navigator.share({files:[file],title:'学习备份'});toast('已交给系统分享，请在所选应用中确认文件是否发送成功。');
 }catch(err){toast(err.name==='AbortError'?'已取消分享，学习记录保持不变。':'未能打开系统分享，请用手机系统浏览器重试或直接下载备份。');}
}

const noteSources=new WeakMap();
function noteEditor(id,ch){return `<p id="${id}-help" class="notice">点进笔记就能修改。粘贴 Markdown 或 LaTeX 会自动排版。点进表格后可选中整张表。</p><div id="${id}" data-chapter="${ch}" class="markdown-body note-editor" contenteditable="true" role="textbox" aria-multiline="true" aria-label="本章笔记" aria-describedby="${id}-help" spellcheck="false"></div><button class="note-select-table secondary" type="button" aria-controls="${id}" hidden>选中整个表格</button>`;}
let activeNoteTable=null;
document.addEventListener('selectionchange',()=>{
 const selection=getSelection();
 const node=selection?.anchorNode;
 const anchor=node?.nodeType===Node.ELEMENT_NODE?node:node?.parentElement;
 let table=anchor?.closest('.note-editor table');
 if(!table&&selection?.rangeCount){
  const range=selection.getRangeAt(0);
  if(range.startContainer===range.endContainer&&range.endOffset===range.startOffset+1){
   const selected=range.startContainer.childNodes[range.startOffset];
   if(selected instanceof HTMLTableElement&&selected.closest('.note-editor'))table=selected;
  }
 }
 if(!table&&document.activeElement?.matches('.note-select-table')&&activeNoteTable?.isConnected)return;
 activeNoteTable=table||null;
 const field=table?.closest('.note-editor');
 for(const button of document.querySelectorAll('.note-select-table'))button.hidden=button.previousElementSibling!==field;
});
document.addEventListener('pointerdown',event=>{if(event.target.closest('.note-select-table'))event.preventDefault();});
document.addEventListener('click',event=>{
 const button=event.target.closest('.note-select-table');
 if(!button)return;
 const field=button.previousElementSibling,table=activeNoteTable;
 if(!table||!field.contains(table))return;
 field.focus({preventScroll:true});
 const range=document.createRange();range.selectNode(table);
 const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
 toast('已选中整张表格，可复制或剪切。');
});
function refreshNote(field){
 if(!field)return;
 const value=state.chapterNotes[field.dataset.chapter]||'';
 if(noteSources.get(field)===value)return;
 window.StudyMarkdown(field,value);noteSources.set(field,value);
}
function saveNote(field){
 if(!ready)return;
 const chapter=field.dataset.chapter,value=window.StudyNoteSource(field);
 if(value.length>1000000){noteSources.delete(field);refreshNote(field);return toast('笔记过长，这次修改没有保存。');}
 if(value===(state.chapterNotes[chapter]||''))return;
 state.chapterNotes[chapter]=value;noteSources.set(field,value);save();
}
function notebooksPage(){
 return `${intro('学习工具','记事本','选择一章，查看或编辑该章笔记。')}<div class="chapterlist">${D.chapters.map(c=>`<div class="chapterrow"><div class="chapternum">${c.id}</div><h3>${e(c.title)}</h3>${link('#notes/'+c.id,'打开记事本','button secondary')}</div>`).join('')}</div>`;
}
function notesPage(id){const c=chapter(id);if(!c)return missing();return `<section class="chapter-notebook">${intro('第'+c.id+'章 · 固定笔记页',e(c.title)+' · 记事本','可以记下概念、例子和暂时不懂的问题。输入后自动保存。')}<div class="actions">${link('#chapter/'+c.id,'返回本章目录','button secondary')}${link('#notebooks','全部章节记事本','button secondary')}</div>${noteEditor('chapter-note',c.id)}<p class="notice">关闭页面前请确认保存状态。笔记也包含在学习备份中。</p></section>`;}
let lastDisplayedLesson=null;

function chapterPractice(c){
 const ids=D.questions.filter(q=>q.ch===c.id).map(q=>q.id);
 if(!ids.length)return '<h1>本章暂无练习</h1>'+link('#practice/custom','选择其他范围','button');
 const existing=Object.values(state.sessions).filter(s=>!s.exam&&s.kind==='chapter'&&s.ids.every(id=>ids.includes(id))).sort((a,b)=>(b.updatedAt||b.started)-(a.updatedAt||a.started))[0];
 if(existing)existing.ids.push(...ids.filter(id=>!existing.ids.includes(id)));
 state.session=existing||{id:crypto.randomUUID(),ids,index:0,kind:'chapter',exam:false,finished:false,started:Date.now(),updatedAt:Date.now()};
 state.session.report=false;save();
 return `<nav class="actions chapter-practice-tabs" aria-label="选择练习章节">${D.chapters.map(item=>`<a href="#practice/${item.id}" class="button secondary" ${item.id===c.id?'aria-current="page"':''}>第${item.id}章</a>`).join('')}</nav><div class="crumb">${link('#chapter/'+c.id,'第'+c.id+'章 '+e(c.title))} / 本章练习</div>`+quiz()+`<div class="actions">${link('#practice/custom','自选练习范围','button secondary')}${btn('exam','开始混合自测','','secondary')}</div>`;
}
function practice(parts){const ch=parts[1]&&parts[1]!=='topic'?parts[1]:'all',lid=parts[1]==='topic'?parts[2]:null;
 if(!parts[1]&&D.questions.length){
  const c=state.session&&question(state.session.ids[0])?.ch;
  return chapterPractice(chapter(c)||chapter(D.questions[0].ch));
 }
 if(chapter(ch))return chapterPractice(chapter(ch));
 if(!D.questions.length)return '<h1>暂无练习</h1><p>可先阅读章节和完成随节例题。</p>'+link('#home','返回首页','button');
 return `${intro('','自选练习',lid&&lesson(lid)?'当前知识点：'+e(lesson(lid).title):'按章节与题型选择，再开始练习。')}
 ${state.session?`<div class="note">有一份${state.session.finished?'已交卷':'未完成'}的${state.session.exam?'混合自测':'练习'}。${link('#quiz',state.session.finished?'查看结果':'继续作答')}。开始新练习后，原练习仍保留在“学习记录”中，可以随时继续。</div>`:''}
 <form id="practiceform" data-lesson="${e(lid||'')}"><div class="filters"><label>章节<select name="ch"><option value="all">全部已有章节</option>${D.chapters.map(c=>`<option value="${c.id}" ${String(c.id)===ch?'selected':''}>第${c.id}章 ${e(c.title)}</option>`).join('')}</select></label><label>题型<select name="type"><option value="all">全部题型</option>${[...new Set(D.questions.map(q=>q.type))].map(t=>`<option>${e(t)}</option>`).join('')}</select></label></div><div class="actions"><button type="submit">开始${lid?'本知识点':'所选范围'}练习</button>${btn('exam','开始混合自测','','secondary')}</div></form>
 <p class="notice">章节练习可逐题交卷。混合自测在整套提交前隐藏提示和答案。单选自动判分，其他题由本人自评。</p>`;
}

function start(ids,exam=false,kind=null){if(!ids.length)return toast('这个范围暂时没有题，请换一个筛选条件。');state.session={id:crypto.randomUUID(),ids,index:0,exam,kind,finished:false,started:Date.now(),updatedAt:Date.now()};save();if(location.hash==='#quiz')render();else location.hash='#quiz';}
function draft(q){const key=state.session.id+':'+q.id;return state.drafts[key]||(state.drafts[key]={answer:'',choice:null,mode:'独立完成',help:false,hintLevel:0,peek:false,submitted:false,recorded:false,opened:Date.now()});}
function openChapterNotes(ch){
 const c=chapter(ch);if(!c)return;
 const field=$('#quiz-note');field.dataset.chapter=String(c.id);
 $('#notebook-title').textContent='第'+c.id+'章 · '+c.title+' · 记事本';
 $('#notebook-save-status').textContent=saveText;
 refreshNote(field);$('#notebook-dialog').showModal();
}
const showsResults=s=>!s.exam||s.finished;
const isWrong=result=>result==='错误'||result==='部分正确';
const isRevising=d=>!!d&&!d.recorded&&isWrong(d.result);
const displayedResult=(s,d)=>showsResults(s)&&(d?.recorded||isRevising(d))?d.result:null;
function questionNumbers(s){
 return `<nav class="question-numbers" aria-label="练习题号">${s.ids.map((id,i)=>{
  const d=state.drafts[s.id+':'+id],result=displayedResult(s,d);
  const status=result==='正确'?'correct':isWrong(result)?'wrong':'';
  const revising=isRevising(d)&&showsResults(s);
  const label=revising?`${result}，订正${d.submitted?'待自评':'未提交'}`:result||(d?.submitted?'已提交，待评分':'未评分');
  const gradeMark={'正确':'✓','部分正确':'△','错误':'×'}[result]||'';
  const pending=revising||(!result&&d?.submitted);
  const mark=gradeMark+(pending?'…':'');
  return btn('goq',`${i+1}${mark?`<span class="question-mark" aria-hidden="true">${mark}</span>`:''}`,`data-index="${i}" aria-label="第${i+1}题，${e(label)}" title="第${i+1}题，${e(label)}" ${i===s.index?'aria-current="step"':''}`,`question-number ${status}`);
 }).join('')}</nav><p class="question-legend">✓ 正确　△ 部分正确　× 错误　… 待评分或待订正</p>`;
}
function beginRevision(s,q,d){
 if(!showsResults(s)||!d?.recorded||!isWrong(d.result))return false;
 d.submitted=false;
 d.recorded=false;
 d.opened=Date.now();
 d.help=true;
 d.mode=d.peek||q.type!=='单选'?'看解析后订正':'提示后完成';
 return true;
}
function quiz(){const s=state.session;if(!s)return `<h1>还没有开始练习</h1>${link('#practice','选择练习范围','button')}`;const q=question(s.ids[s.index]),d=draft(q);save();
 if(s.finished&&s.report!==false)return report();
 const revising=isRevising(d),reveal=showsResults(s)&&(d.submitted||d.peek);
 return `${intro(s.exam?'混合自测':'章节练习',`第${s.index+1}题 / ${s.ids.length}题`,s.exam?'整套交卷前不显示解析。计时为页面作答经过时间，仅供参考。':'可以直接作答，也可以查看解析后自评。')}${questionNumbers(s)}<div class="actions">${btn('open-notes','本章记事本','','secondary')}</div><div class="progressbar"><span style="width:${(s.index+1)/s.ids.length*100}%"></span></div><div class="question"><div class="question-meta"><span class="pill">第${q.ch}章</span><span class="pill">${e(q.type)}</span>${q.level?`<span class="pill">${e(q.level)}</span>`:''}<span class="pill">${e(q.origin||'自编题')}</span>${btn('show-question-numbers','查看题号','','secondary')}</div><div id="question-stem" class="stem question-prompt" tabindex="-1">${md(q.stem)}</div>
 ${q.type==='单选'?`<fieldset class="options"><legend class="small">选择一个答案</legend>${q.options.map((o,i)=>`<label class="option"><input type="radio" name="answer" value="${i}" ${d.choice===i?'checked':''} ${d.submitted?'disabled':''}><span>${String.fromCharCode(65+i)}. ${inlineMd(o)}</span></label>`).join('')}</fieldset>`:`<label for="written" class="small">${revising?'你的订正答案':'你的作答'}（历次提交可在学习记录中查看）</label><textarea id="written" spellcheck="false" ${d.submitted?'readonly':''} placeholder="写下你的答案和推导过程">${e(d.answer)}</textarea>`}
 ${q.type==='单选'?`<p class="notice">选好后按 <kbd>Enter</kbd> ${s.exam&&!s.finished?'保存':'提交'}本题。按 <kbd>→</kbd> 进入下一题。</p>`:''}
 ${q.type!=='单选'&&!d.submitted&&!d.peek&&!s.exam&&!revising?`<section class="writing-self-grade"><h3>自己选择是否答对</h3><p class="notice">答案框可以留空。直接选择你的结果，或查看解析后再自评。</p><div class="actions">${btn('self-grade-direct','我写对了','data-result="正确"')}${btn('self-grade-direct','没写对','data-result="错误"','secondary')}</div></section>`:''}

 ${showsResults(s)&&!d.submitted?`<div class="actions">${btn('submit-q',revising?'提交订正':'提交本题作答',q.type==='单选'?'aria-keyshortcuts="Enter"':'')}${q.type==='单选'?btn('hint',(d.hintLevel||0)>0?'再给一步提示':'需要提示',` ${(d.hintLevel||0)>=3?'disabled':''}`,'secondary'):''}${btn('peek',revising?'查看解析':'暂不作答，查看解析','','secondary')}</div>`:''}
 ${s.exam&&!s.finished?`<div class="actions">${btn('save-q',d.submitted?'本题已保存':'保存本题作答',q.type==='单选'&&!d.submitted?'aria-keyshortcuts="Enter"':'')}</div>`:''}
 ${d.help&&(d.hintLevel||0)>0&&(!s.exam||s.finished)?hintMarkup(q,d):''}
 ${revising?`<p class="notice">${d.submitted?'请选择自评结果。':'修改后点「提交订正」。'}历次提交保存在学习记录中。</p>`:''}
 ${showsResults(s)&&d.recorded&&isWrong(d.result)?`<div class="actions">${btn('retry-q','修改答案')}</div>`:''}
 ${reveal?answerMarkup(q,d):d.submitted?'<div class="note">本题已保存。整套交卷后显示评分与解析。</div>':''}
 <div class="qnav">${btn('prevq','上一题',s.index===0?'disabled':'aria-keyshortcuts="ArrowLeft"','secondary')}<span>${s.exam?'完成所有题目后提交整套。':'重新练习将另记一次作答。'}</span>${btn('nextq','下一题',s.index===s.ids.length-1?'disabled':'aria-keyshortcuts="ArrowRight"','secondary')}</div>
 <div class="actions">${s.exam&&!s.finished?btn('finish-exam','提交整套自测'):s.finished?btn('report','返回自测报告','','secondary'):''}${!s.exam&&s.index===s.ids.length-1?link('#records','查看学习记录','button secondary'):''}</div></div>`;
}
function hintMarkup(q,d){const l=lesson(q.lesson),hints=q.hints||['先用自己的话写出本题要你判断或完成什么。',l.pitfalls,'结合本节例子检查解题步骤。'];return `<section class="hint-panel content-body" aria-label="分级提示"><h3>提示 ${d.hintLevel||1} / 3</h3><ol>${hints.slice(0,d.hintLevel||1).map(h=>`<li>${md(h)}</li>`).join('')}</ol><p class="notice">只显示你主动请求的提示。本次按实际帮助情况记录。${link('#lesson/'+q.lesson,'需要时返回讲解')}</p></section>`;}
function explanationMarkup(q){
 const [custom,...copies]=state.referenceAnswers[q.id]||[];
 const answerBlock=text=>md(text);
 return `<section class="exam-answer"><h3>参考答案</h3>${answerBlock(custom||q.standardAnswer)}<p class="notice">${custom?'正在显示你保存的参考写法。单选仍按站内选项判分。':'答案来源：'+e(q.answerOrigin)+'。'}</p><div class="actions">${btn('edit-reference','更改参考答案','','secondary')}</div>${custom?`<details><summary>查看站内原版</summary>${answerBlock(q.standardAnswer)}</details>`:''}${copies.length?`<details><summary>查看其他保存写法</summary>${copies.map(text=>answerBlock(text||'（站内原版）')).join('')}</details>`:''}</section><section class="beginner-answer"><h3>零基础解析</h3>${md(q.beginnerExplanation)}</section>`;}
function answerMarkup(q,d){let score='';if(q.type==='单选'){if(d.recorded&&d.result==='错误'&&!d.peek)return `<section class="feedback" aria-label="本次作答反馈"><p class="result wrong">本次选择不符合题设 · 原答已保留</p><h3>${q.feedback?'先检查这一处':'先核对题目要求'}</h3><p>${e(q.feedback?.[d.choice]||'这个选项与参考规则不符。本题暂未配置选项级诊断，系统不能确定你的具体推理错误。可以先看分步提示，再尝试一次。')}</p><div class="actions">${btn('peek','查看完整解析','','secondary')}</div><p class="notice">反馈依据所选选项编写，不代表系统读懂了你的完整推理。可修改本题答案。每次提交都会保留，订正不计首次独立做对。</p></section>`;score=d.recorded?`<p class="result ${d.result==='正确'?'':'wrong'}">${e(d.result)} · 自动判分 · ${e(d.mode)}</p>`:'<p class="notice">你在提交前查看了解析。可以参考后作答，但不计为独立完成。</p>';return `<section class="answer content-body">${score}${explanationMarkup(q)}<p class="notice">对应讲解：${link('#lesson/'+q.lesson,e(lesson(q.lesson).title))}。${e(source(lesson(q.lesson)))}</p></section>`;}
return `<section class="answer content-body">${explanationMarkup(q)}${d.recorded?`<p class="result ${d.result==='正确'?'':'wrong'}">${e(d.result)} · 本人对照评分 · ${e(d.mode)}<br>${d.selfGradeMethod==='direct'?'你直接选择的自评结果；':'历史本人自评结果；'}未经系统验证。${!d.answer.trim()?'<br>未录入原答案。':''}</p>`:(d.submitted||d.peek&&!isRevising(d))?`<div class="self-grade-choice"><h3>自己判断这道题写得怎样</h3><p class="notice">${d.answer.trim()?'按你实际完成的情况选择。':'未录入原答案，也可以自评。'}请选择是否做对。</p><div class="actions">${btn('self-grade-direct','我写对了','data-result="正确"')}${btn('self-grade-direct','没写对','data-result="错误"','secondary')}</div></div>` :'<p class="notice">请先在上方提交订正，再自评。答案框可以留空。</p>'}${d.recorded&&d.result!=='正确'?`<p class="notice">这是你选择的自评结果，可以对照参考答案订正。系统没有自动核验你的作答。</p>`:''}<p class="notice">对应讲解：${link('#lesson/'+q.lesson,e(lesson(q.lesson).title))}。${e(source(lesson(q.lesson)))}</p></section>`;
}

function forceMode(d){if(d.peek)return '看解析后订正';if(d.help&&d.mode==='独立完成')return '提示后完成';return d.mode;}
function scoreObjective(q,d){if(d.recorded)return;d.mode=forceMode(d);d.result=d.choice===q.correct?'正确':'错误';K.record(state,q.id,d.result,d.mode,'自动判分',d.elapsed,d.choice===null?'':String.fromCharCode(65+d.choice)+'. '+q.options[d.choice]);d.recorded=true;}
function submitCurrent(){const s=state.session,q=question(s.ids[s.index]),d=draft(q);if(d.submitted)return; if(q.type==='单选'&&d.choice===null)return toast('请先选择一个答案。');d.mode=forceMode(d);d.elapsed=(Date.now()-d.opened)/1000;d.submitted=true;if(!s.exam||s.finished){if(q.type==='单选')scoreObjective(q,d);}save();render(false);toast(s.exam&&!s.finished?'本题已保存':isRevising(d)||q.type!=='单选'?'已提交，请对照参考答案自评。':'已保存本次作答。');}
function report(){const s=state.session,ds=s.ids.map(id=>[question(id),draft(question(id))]), graded=ds.filter(([,d])=>displayedResult(s,d)),auto=graded.filter(([q])=>q.type==='单选'),self=graded.filter(([q])=>q.type!=='单选');
 return `${intro('已覆盖内容的阶段自测','本次自测报告','显示各题最近一次有结果的作答。客观题由系统判分，主观题由本人自评。')}<div class="metrics"><div><strong>${auto.filter(([,d])=>d.result==='正确').length}/${auto.length}</strong><span>客观题正确</span></div><div><strong>${self.length}/${ds.filter(([q])=>q.type!=='单选').length}</strong><span>主观题已自评</span></div></div><p class="notice">本次页面经过时间约${Math.round((s.finishedAt-s.started)/60000)}分钟，包含停留时间，不能直接当作闭卷独立用时。</p>${table(['题号','题型','结果','操作'],ds.map(([q,d],i)=>[i+1,q.type,displayedResult(s,d)?displayedResult(s,d)+' / '+(q.type==='单选'?'自动':'本人自评'):'待本人对照评分','在下方选择题号查看']))}${questionNumbers(s)}<p>首次与重复作答分别统计在学习记录中。依赖提示或解析的题会进入复测。</p>${link('#records','查看学习记录','button')}`;}
function latestWrongSession(id){
 return Object.values(state.sessions)
  .filter(s=>s.ids.includes(id)&&isWrong(displayedResult(s,state.drafts[s.id+':'+id])))
  .sort((a,b)=>b.updatedAt-a.updatedAt)[0];
}
function review(){const entries=Object.entries(state.review).filter(([id])=>question(id)).sort((a,b)=>a[1].due-b[1].due),due=entries.filter(([,r])=>r.due<=Date.now());return `${intro('少量、间隔、闭卷','错题复测','错误、部分正确或依赖帮助的题会进入清单。独立答对后，后续间隔约为1、3、7天。')}<div class="actions">${btn('review-due',`开始到期复测（${due.length}题）`,due.length?'':'disabled')}${btn('review-all','提前复测清单中的题',entries.length?'':'disabled','secondary')}</div>${entries.length?entries.map(([id,r])=>{const q=question(id),original=latestWrongSession(id);return `<div class="reviewrow"><span class="pill">${r.due<=Date.now()?'已到期':'待复测'}</span><span class="small">${dateOnly(r.due)} · 连续独立正确${r.step}次</span>${md(q.stem)}${original?btn('review-revise','回原练习修改',`data-id="${e(original.id)}" data-question="${q.id}"`,'secondary')+' ':''}${btn('one-q','复测这道题',`data-id="${q.id}"`,'secondary')}</div>`;}).join(''):'<p class="empty">还没有待复测题。先学习一个知识点，再完成对应练习。</p>'}`;}
function records(){const a=state.attempts,first=K.stats(a.filter(x=>x.first)),again=K.stats(a.filter(x=>!x.first)),st=K.stats(a);return `${intro('独立作答与订正记录','学习记录','选择一份未完成的练习，可以从上次位置继续。自动判分与本人对照评分分别列出。')}${sessionCards()}<div class="metrics"><div><strong>${st.autoCorrect}/${st.auto}</strong><span>独立客观题正确/作答次数</span></div><div><strong>${st.selfCorrect}/${st.self}</strong><span>独立主观题自评正确/次数</span></div></div>${table(['统计范围','已评分次数','独立作答次数','独立正确次数'],[['首次作答',first.total,first.independent,first.correct],['后续复测或重复作答',again.total,again.independent,again.correct]])}<p class="notice">“独立正确”中仍区分系统判分与本人自评。未完成自评的主观题暂不计入表格。计时为页面经过时间，不保证全程闭卷。</p><div class="backup"><h2>学习备份</h2><p>备份包括作答、草稿、笔记、已读和文字标记。导入同一站点的备份可恢复记录。</p><div class="actions">${btn('export','导出学习备份')}${btn('share-backup','分享备份文件','','secondary')}${btn('import','导入备份','','secondary')}</div></div><h2>最近作答</h2>${a.length?a.slice(-60).reverse().map(x=>`<div class="recorditem"><div>${e(date(x.at))}　${x.first?'首次':'重复/复测'} · ${e(x.mode)} · ${e(x.result)} · ${e(x.grading)}</div><p>${e(question(x.qid)?.stem||x.qid)}</p><details><summary>查看当时作答</summary><p>${e(x.answer)}</p><p class="notice">页面经过时间${x.elapsed}秒，仅供参考。</p></details></div>`).join(''):'<p class="empty">尚无已评分作答。尚未自评的主观题暂不计入独立正确记录。</p>'}`;}

function missing(){return `<h1>没有找到该内容</h1><p>可能是旧链接或该章尚缺材料。</p>${link('#home','返回首页','button')}`;}
function sessionCards(){const sessions=Object.values(state.sessions).sort((a,b)=>(b.updatedAt||b.started)-(a.updatedAt||a.started));return `<h2>我的练习</h2>${sessions.length?sessions.map(s=>{const drafts=s.ids.map(id=>state.drafts[s.id+':'+id]),answered=drafts.filter(d=>d&&(d.choice!==null||d.answer.trim())).length,submitted=drafts.filter(d=>d?.submitted).length,graded=drafts.filter(d=>d?.recorded).length,complete=graded===s.ids.length;return `<div class="reviewrow session-card"><h3>${s.kind==='retry'?'订正重试 · ':s.kind==='transfer'?'新情境检测 · ':''}${s.exam?'混合自测':s.ids.every(id=>question(id).ch===question(s.ids[0]).ch)?'第'+question(s.ids[0]).ch+'章练习':'综合练习'}</h3><p class="small">开始于${e(date(s.started))} · ${s.ids.length}题</p><p>已填写${answered}题，已提交${submitted}题，已评分${graded}题。上次在第${s.index+1}题。</p>${btn('resume-session',complete?'查看作答':s.finished?'继续订正':'继续做题',`data-id="${e(s.id)}"`,'secondary')}</div>`;}).join(''):'<p class="empty">尚未开始练习。开始后，即使未交卷，也会在这里保留。</p>'}`;}

document.addEventListener('submit',ev=>{if(ev.target.id!=='practiceform')return;ev.preventDefault();const f=new FormData(ev.target),lid=ev.target.dataset.lesson;start(K.pick(D.questions,{ch:f.get('ch'),level:'all',type:f.get('type'),ids:lid?D.questions.filter(q=>q.lesson===lid).map(q=>q.id):null}));});
document.addEventListener('input',ev=>{if(ev.target instanceof HTMLTextAreaElement&&ev.target.dataset.exampleDraft)saveExampleDraft(ev.target);});
document.addEventListener('input',ev=>{if(['chapter-note','quiz-note'].includes(ev.target.id)){window.StudyNoteFormatTyping(ev.target,ev);saveNote(ev.target);return;}if(ev.target.id==='search'){const text=ev.target.value.trim().toLowerCase();$('#searchresults').innerHTML=text?D.lessons.filter(l=>([l.title,l.intro,l.body,l.pitfalls].join(" ")).toLowerCase().includes(text)).slice(0,12).map(l=>link('#lesson/'+l.id,e(l.title))).join('')||'<p class="small">没有找到。可以试试更短的关键词。</p>':'';return;}if(ev.target.id==='written'&&state.session){const d=draft(question(state.session.ids[state.session.index]));if(!d.submitted){d.answer=ev.target.value.slice(0,50000);save();}}});
document.addEventListener('paste',ev=>{
 const field=ev.target.closest('.note-editor');if(!field)return;
 ev.preventDefault();
 const text=ev.clipboardData?.getData('text/plain');if(!text)return;
 if(text.length>1000000)return toast('粘贴内容过长，请分段粘贴。');
 window.StudyNotePaste(field,text);saveNote(field);
});
document.addEventListener('drop',ev=>{if(ev.target.closest('.note-editor'))ev.preventDefault();});
document.addEventListener('change',ev=>{if(!state.session)return;if(ev.target.name==='answer'){const d=draft(question(state.session.ids[state.session.index]));if(!d.submitted){d.choice=Number(ev.target.value);save();}}});
document.addEventListener('keydown',ev=>{
 if(!['Enter','ArrowLeft','ArrowRight'].includes(ev.key))return;
 if(!ready||ev.defaultPrevented||ev.repeat||ev.isComposing||ev.altKey||ev.ctrlKey||ev.metaKey||ev.shiftKey||$('dialog[open]'))return;
 const target=ev.target;
 if(!(target instanceof Element)||target.closest('textarea,select,input:not([type=radio]),[contenteditable]'))return;
 const direction=ev.key==='ArrowLeft'?'prev':ev.key==='ArrowRight'?'next':null;
 let action=direction?$(`.lessonnav a[rel=${direction}]`):null;
 if(!action){
  if(!$('#question-stem')||target!==document.body&&target!==$('#main')&&!target.closest('.question'))return;
  if(direction)action=$(`.question [data-action=${direction}q]:enabled`);
  else if(!target.closest('a,button,summary')&&$('.options input[name=answer]:checked:enabled'))action=$('.question [data-action=submit-q],.question [data-action=save-q]');
 }
 if(!action)return;
 ev.preventDefault();
 action.click();
});
document.addEventListener('click',ev=>{if(!ready)return;const el=ev.target.closest('[data-action]');if(!el)return;const action=el.dataset.action;const s=state.session,q=s?question(s.ids[s.index]):null,d=q?draft(q):null;

 if(action==='open-notes'){
  const [page,id]=location.hash.slice(1).split('/');
  const ch=page==='lesson'?lesson(id)?.ch:$('#question-stem')?q?.ch:null;
  return openChapterNotes(ch);
 }
 if(action==='cancel-reference')return referenceBox.close();
 if(action==='edit-reference'&&q&&el.closest('.exam-answer'))return editReference(q);
 if(action==='close-notes')return $('#notebook-dialog').close();
 if(action==='exam')return start(K.pick(D.questions,{count:20}),true);
 if(action==='one-q')return start([el.dataset.id]);
 if(action==='resume-session'||action==='review-revise'){
  const chosen=state.sessions[el.dataset.id];if(!chosen)return;
  if(action==='review-revise'){
   const index=chosen.ids.indexOf(el.dataset.question);if(index<0)return;
   const target=question(chosen.ids[index]),saved=state.drafts[chosen.id+':'+target.id];
   if(!isWrong(displayedResult(chosen,saved)))return;
   beginRevision(chosen,target,saved);
   chosen.index=index;chosen.report=false;
  }else if(!chosen.finished)chosen.report=false;
  state.session=chosen;save();if(location.hash==='#quiz')render();else location.hash='#quiz';return;
 }
 if(action==='retry-save'){if(diskBlocked)return toast('请先导出本页备份，再刷新恢复电脑上的最新记录。');save();return;}
 if(action==='review-all'||action==='review-due')return start(Object.keys(state.review).filter(id=>question(id)&&(action==='review-all'||state.review[id].due<=Date.now())));
 if(action==='share-backup')return shareBackup();
 if(action==='export'){
  const file=backupFile(),url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);return;
 }
 if(action==='import')return $('#importfile').click();
 if(!s)return;
 if(action==='submit-q'||action==='save-q')return submitCurrent();
 if(action==='hint'){if(s.exam&&!s.finished||d.submitted)return;d.hintLevel=Math.min(3,(d.hintLevel||0)+1);d.help=true;d.mode=forceMode(d);save();render(false);return;}
 if(action==='retry-q'){if(beginRevision(s,q,d)){save();render(false);($('#written')||$('input[name=answer]:checked')||$('input[name=answer]'))?.focus({preventScroll:true});}return;}
 if(action==='peek'){if(s.exam&&!s.finished)return;d.peek=true;d.mode=forceMode(d);save();render(false);return;}
 if(action==='self-grade-direct'){
  if(!d||q.type==='单选'||d.recorded||!showsResults(s))return;
  const chosen=el.dataset.result;
  if(!['正确','错误'].includes(chosen))return;
  if(isRevising(d)&&!d.submitted)return toast('请先提交订正。');
  if(!d.submitted){d.elapsed=(Date.now()-d.opened)/1000;d.submitted=true;}
  d.result=chosen;d.selfGradeMethod='direct';d.mode=forceMode(d);
  K.record(state,q.id,d.result,d.mode,'本人对照评分',d.elapsed,d.answer);
  d.recorded=true;save();render(false);return toast('已保存本人对照评分，未视为系统验证。');
 }
 if(action==='show-question-numbers'){
  const current=$('.question-number[aria-current=step]');
  current.focus({preventScroll:true});current.scrollIntoView({block:'center'});return;
 }
 if(['prevq','nextq','goq'].includes(action)){
  s.index=action==='goq'?Number(el.dataset.index):Math.max(0,Math.min(s.ids.length-1,s.index+(action==='nextq'?1:-1)));
  s.report=false;save();render(false);
  const stem=$('#question-stem');
  stem.focus({preventScroll:true});$('.question-meta').scrollIntoView({block:'start'});return;
 }
 if(action==='finish-exam'){const missing=s.ids.filter(id=>!draft(question(id)).submitted);if(missing.length)return toast(`还有${missing.length}题未保存。请先作答并保存每一题。`);if(s.finished)return;s.finished=true;s.finishedAt=Date.now();s.report=true;s.ids.forEach(id=>{const qu=question(id),dr=draft(qu);if(qu.type==='单选')scoreObjective(qu,dr);});save();render();return;}
 if(action==='report'){s.report=true;save();render();}
});
$('#menubtn').onclick=()=>{const open=$('#sidebar').classList.toggle('open');$('#menubtn').setAttribute('aria-expanded',String(open));};

$('#importfile').onchange=async event=>{
 const file=event.target.files[0];
 if(!file)return;
 try{
  if(file.size>20000000)throw Error('备份文件过大');
  const restored=restore(JSON.parse(await file.text()));
  if(diskBlocked)throw Error('请先导出当前页面，再刷新恢复电脑上的记录');
  if(!confirm('导入会替换本站当前记录。请先保留现有备份。是否继续？'))return;
  state=restored;storageError=false;loadError=false;
  save();render();toast('已恢复学习记录。');
 }catch(err){toast('导入失败：'+err.message);}
 finally{event.target.value='';}
};

$('#notebook-editor').innerHTML=noteEditor('quiz-note','');
window.addEventListener('hashchange',()=>{if(referenceBox.open)referenceBox.close();if(ready)render();});boot();
})();
