(function(root){
 'use strict';
 const MODES=['独立完成','提示后完成','看解析后订正','参考旧题完成'];
 const DAY=86400000;
 const REFERENCE_ANSWER_LIMIT=4000;
 function empty(){return {version:1,attempts:[],review:{},drafts:{},sessions:{},viewedLessons:{},chapterNotes:{},referenceAnswers:{},last:null,session:null};}
 function record(state,qid,result,mode,grading,elapsed,answer,now=Date.now()){
  if(!['正确','部分正确','错误','待自评'].includes(result)||!MODES.includes(mode))throw Error('记录格式不正确');
  const prior=state.attempts.filter(a=>a.qid===qid);
  const a={qid,result,mode,grading,elapsed:Math.max(0,Math.round(elapsed)),answer,at:now,first:prior.length===0};
  state.attempts.push(a);
  let r=state.review[qid];
  if(result==='待自评')return a;
  if(result!=='正确'||mode!=='独立完成')state.review[qid]={step:0,due:now+DAY};
  else if(r){const step=Math.min(r.step+1,3);state.review[qid]={step,due:now+[1,3,7,14][Math.min(step-1,3)]*DAY};}
  return a;
 }
 function stats(attempts){
  const settled=attempts.filter(a=>a.result!=='待自评');
  const independent=settled.filter(a=>a.mode==='独立完成');
  const auto=independent.filter(a=>a.grading==='自动判分');
  const self=independent.filter(a=>a.grading==='本人对照评分');
  return {total:settled.length,independent:independent.length,correct:independent.filter(a=>a.result==='正确').length,auto: auto.length,autoCorrect:auto.filter(a=>a.result==='正确').length,self:self.length,selfCorrect:self.filter(a=>a.result==='正确').length};
 }
 function clean(raw,lessons,questions){
  if(!raw||raw.version!==1||!Array.isArray(raw.attempts))throw Error('这不是本站支持的备份文件');
  if(raw.attempts.length>100000)throw Error('备份记录过多');
  const qids=new Set(questions.map(q=>q.id)), lids=new Set(lessons.map(l=>l.id));
  const state=empty();
  const chapters=new Set(lessons.map(l=>String(l.ch??l.id.split('-')[0])));
  if(raw.chapterNotes&&typeof raw.chapterNotes==='object')for(const [id,text] of Object.entries(raw.chapterNotes)){
   if(!chapters.has(id))continue;
   if(typeof text!=='string'||text.length>1000000)throw Error('章节笔记格式不正确或过长');
   state.chapterNotes[id]=text;
  }
  if(Object.hasOwn(raw,'referenceAnswers')&&(!raw.referenceAnswers||typeof raw.referenceAnswers!=='object'||Array.isArray(raw.referenceAnswers)))throw Error('自订参考答案格式不正确');
  for(const [id,versions] of Object.entries(raw.referenceAnswers||{})){
   if(!qids.has(id))continue;
   if(!Array.isArray(versions)||!versions.length||versions.some(text=>typeof text!=='string'||text.length>REFERENCE_ANSWER_LIMIT))throw Error('自订参考答案格式不正确或过长');
   state.referenceAnswers[id]=[...new Set(versions)];
  }
  if(raw.viewedLessons&&typeof raw.viewedLessons==='object')for(const [id,at] of Object.entries(raw.viewedLessons)){
   if(lids.has(id)&&lessons.find(l=>l.id===id).covered!==false&&Number.isFinite(at)&&at>0)state.viewedLessons[id]=at;
  }
  for(const a of raw.attempts){
   if(!qids.has(a.qid))continue;
   if(!['正确','部分正确','错误','待自评'].includes(a.result)||!MODES.includes(a.mode)||!['自动判分','本人对照评分'].includes(a.grading)||!Number.isFinite(a.at)||a.at<0||typeof a.answer!=='string'||a.answer.length>50000||!Number.isFinite(a.elapsed))throw Error('备份中有无效作答记录');
   record(state,a.qid,a.result,a.mode,a.grading,a.elapsed,a.answer,a.at);
  }
  if(raw.last&&lids.has(raw.last))state.last=raw.last;
  // 兼容旧版单份练习和孤立草稿，逐字段校验，不执行导入内容。
  const qs=new Map(questions.map(q=>[q.id,q]));
  const safeId=id=>typeof id==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(id)&&!['constructor','prototype','__proto__'].includes(id);
  const addSession=s=>{
   if(!s||!safeId(s.id)||!Array.isArray(s.ids)||!s.ids.length||s.ids.length>questions.length||!s.ids.every(id=>qids.has(id)))return;
   const ids=[...new Set(s.ids)],started=Number.isFinite(s.started)?s.started:Date.now();
   state.sessions[s.id]={id:s.id,ids,index:Number.isInteger(s.index)?Math.max(0,Math.min(ids.length-1,s.index)):0,exam:s.exam===true,finished:s.finished===true,started,updatedAt:Number.isFinite(s.updatedAt)?s.updatedAt:started,report:s.report!==false};
   if(Number.isFinite(s.finishedAt))state.sessions[s.id].finishedAt=s.finishedAt;
   if(['transfer','retry','chapter'].includes(s.kind))state.sessions[s.id].kind=s.kind;
  };
  if(raw.sessions&&typeof raw.sessions==='object')Object.values(raw.sessions).forEach(addSession);
  if(raw.session&&!Object.hasOwn(state.sessions,raw.session.id))addSession(raw.session);
  if(raw.drafts&&typeof raw.drafts==='object')for(const [key,d] of Object.entries(raw.drafts)){
   const colon=key.indexOf(':'),sid=key.slice(0,colon),qid=key.slice(colon+1),q=qs.get(qid);
   if(colon<1||!safeId(sid)||!q||!d||typeof d!=='object'||typeof d.answer!=='string'||d.answer.length>50000)continue;
   if(!Object.hasOwn(state.sessions,sid))addSession({id:sid,ids:[qid],started:d.opened});
   const session=state.sessions[sid];if(!session.ids.includes(qid))session.ids.push(qid);
   const result=['正确','部分正确','错误','待自评'].includes(d.result)?d.result:undefined;
   state.drafts[key]={answer:d.answer,choice:Number.isInteger(d.choice)&&q.options&&d.choice>=0&&d.choice<q.options.length?d.choice:null,mode:MODES.includes(d.mode)?d.mode:MODES[0],help:d.help===true,peek:d.peek===true,submitted:d.submitted===true,recorded:d.recorded===true,opened:Number.isFinite(d.opened)?d.opened:Date.now(),elapsed:Number.isFinite(d.elapsed)?Math.max(0,d.elapsed):0,checks:Array.isArray(d.checks)?[...new Set(d.checks.filter(n=>Number.isInteger(n)&&n>=0&&n<(q.rubric?.length||0)))]:[]};
   if(result)state.drafts[key].result=result;
   if(d.selfGradeMethod==='direct')state.drafts[key].selfGradeMethod='direct';
   state.drafts[key].hintLevel=Number.isInteger(d.hintLevel)?Math.max(0,Math.min(3,d.hintLevel)):(d.help?1:0);
   if(state.drafts[key].hintLevel>0)state.drafts[key].help=true;
  }
  if(raw.session&&Object.hasOwn(state.sessions,raw.session.id))state.session=state.sessions[raw.session.id];
  return state;
 }
 function pick(questions,{ch='all',level='all',type='all',ids=null,count=0}={}){
  let pool=questions.filter(q=>(ch==='all'||q.ch===Number(ch))&&(level==='all'||q.level===level)&&(type==='all'||q.type===type)&&(!ids||ids.includes(q.id)));
  if(count){pool=[...pool];for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}pool=pool.slice(0,count);}
  return pool.map(q=>q.id);
 }
 const api={MODES,DAY,REFERENCE_ANSWER_LIMIT,empty,record,stats,clean,pick};
 if(typeof module!=='undefined')module.exports=api;
 root.StudyCore=api;
})(typeof window!=='undefined'?window:globalThis);
