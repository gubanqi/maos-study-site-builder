/* Marked 17.0.5（MIT）负责解析；仅将允许的文字排版元素放入页面。 */
const notePasteMarker='<!-- study-note-paste-break -->';
const notePasteDivider='<hr data-note-paste-break aria-hidden="true">';
window.StudyMarkdown=function(target,text){
 const holder=document.createElement('template');
 const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const renderer=new marked.Renderer();renderer.html=token=>escape(token.text);
 // 在Markdown处理反斜杠之前识别公式；代码块与行内代码仍由Marked处理。
 const formulas=[],prefix='NOTE_MATH_'+crypto.randomUUID().replaceAll('-','')+'_';
 const mathToken=(match,display)=>({type:display?'blockMath':'inlineMath',raw:match[0],text:match[1]??match[2],display});
 const mathRenderer=token=>{const key=prefix+formulas.length+'_END';formulas.push(token);return token.display?'<p>'+key+'</p>':key;};
 const parser=new marked.Marked({gfm:true,breaks:true,renderer,extensions:[
  {name:'notePasteBreak',level:'block',
   tokenizer(src){const match=/^<!-- study-note-paste-break -->[ \t]*(?:\n|$)/.exec(src);if(match)return {type:'notePasteBreak',raw:match[0]};},
   renderer(){return notePasteDivider;}},
  {name:'blockMath',level:'block',start:src=>src.search(/\\\[|\$\$/),tokenizer(src){const m=/^ {0,3}(?:\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$)[ \t]*(?:\n|$)/.exec(src);if(m)return mathToken(m,true);},renderer:mathRenderer},
  {name:'inlineMath',level:'inline',start:src=>src.search(/\\\(|\$/),tokenizer(src){const m=/^(?:\\\(([\s\S]*?)\\\)|\$([^$\n]+?)\$)/.exec(src);if(m)return mathToken(m,false);},renderer:mathRenderer}
 ]});
 try{holder.innerHTML=parser.parse(String(text));}
 catch{target.textContent=text;return;}
 const allowed=new Set(['P','H1','H2','H3','H4','H5','H6','STRONG','EM','DEL','BLOCKQUOTE','PRE','CODE','UL','OL','LI','TABLE','THEAD','TBODY','TR','TH','TD','HR','BR','A']);
 for(const el of [...holder.content.querySelectorAll('*')]){
  if(!allowed.has(el.tagName)){el.replaceWith(document.createTextNode(el.tagName==='IMG'?(el.getAttribute('alt')||''):el.textContent));continue;}
  const href=el.tagName==='A'?el.getAttribute('href'):null;
  const codeLanguage=el.tagName==='CODE'&&el.parentElement?.tagName==='PRE'&&/^language-[\w+-]+$/.test(el.className)?el.className:'';
  const alignment=/^(TH|TD)$/.test(el.tagName)?el.getAttribute('align'):null;
  const pasteDivider=el.tagName==='HR'&&el.hasAttribute('data-note-paste-break');
  for(const attr of [...el.attributes])el.removeAttribute(attr.name);
  if(pasteDivider){el.setAttribute('data-note-paste-break','');el.setAttribute('aria-hidden','true');}
  if(codeLanguage)el.className=codeLanguage;
  if(['left','center','right'].includes(alignment))el.setAttribute('align',alignment);
  if(href){try{const url=new URL(href,location.href);if(['https:','http:','mailto:'].includes(url.protocol)){el.setAttribute('href',url.href);el.setAttribute('target','_blank');el.setAttribute('rel','noopener noreferrer');}}catch{}}
 }
 const walker=document.createTreeWalker(holder.content,NodeFilter.SHOW_TEXT),nodes=[];
 while(walker.nextNode())if(walker.currentNode.textContent.includes(prefix))nodes.push(walker.currentNode);
 for(const node of nodes){const fragment=document.createDocumentFragment(),pattern=new RegExp(prefix+'(\\d+)_END','g');let last=0;
  for(const match of node.textContent.matchAll(pattern)){
   fragment.append(document.createTextNode(node.textContent.slice(last,match.index)));const formula=formulas[Number(match[1])],span=document.createElement('span');span.className=formula.display?'note-math display-math':'note-math';
   span.dataset.noteFormula=formula.raw;span.contentEditable='false';
   try{katex.render(formula.text,span,{output:'mathml',displayMode:formula.display,trust:false,throwOnError:true,maxSize:20,maxExpand:1000,strict:'ignore'});}
   catch{span.textContent=formula.raw;span.classList.add('note-math-error');span.title='公式语法不完整或暂不支持。可选中后替换。';}
   fragment.append(span);last=match.index+match[0].length;
  }fragment.append(document.createTextNode(node.textContent.slice(last)));node.replaceWith(fragment);
 }
 target.replaceChildren(holder.content);
};

const noteMarkdown=new TurndownService({headingStyle:'atx',codeBlockStyle:'fenced',br:''});
noteMarkdown.use(turndownPluginGfm.gfm);
noteMarkdown.addRule('notePasteBreak',{
 filter:node=>node.tagName==='HR'&&node.hasAttribute('data-note-paste-break'),
 replacement:()=> '\n\n'+notePasteMarker+'\n\n'
});
noteMarkdown.addRule('editorLine',{filter:'div',replacement:content=>'\n'+content+'\n'});
noteMarkdown.addRule('noteTableCell',{
 filter:['th','td'],
 replacement:(content,node)=>`${node.cellIndex===0?'| ': ' '}${content.replace(/(?<!\\)\|/g,'\\|').replace(/\n+/g,' ')} |`
});
noteMarkdown.addRule('noteFormula',{
 filter:node=>node.hasAttribute('data-note-formula'),
 replacement:(_,node)=>node.dataset.noteFormula
});
noteMarkdown.addRule('noteCodeLanguage',{
 filter:node=>node.tagName==='PRE'&&node.firstElementChild?.tagName==='CODE',
 replacement:(_,node)=>{
  const code=node.firstElementChild,text=code.textContent.replace(/\n$/,'');
  const fence='`'.repeat((text.match(/`+/g)||[]).reduce((length,run)=>Math.max(length,run.length+1),3));
  return `\n\n${fence}${code.className.replace(/^language-/,'')}\n${text}\n${fence}\n\n`;
 }
});
window.StudyNoteSource=field=>noteMarkdown.turndown(field);

function noteInsertMarkup(field,markup){
 if(!markup.length)return;
 const selection=getSelection();
 if(!selection.rangeCount)return;
 const range=selection.getRangeAt(0).cloneRange();
 if(!field.contains(range.commonAncestorContainer))return;
 // Preserve the browser's undo history where supported. Use Range as a fallback.
 const holder=document.createElement('div');holder.append(...markup);
 if(document.execCommand('insertHTML',false,holder.innerHTML))return;
 const last=holder.lastChild;
 range.deleteContents();
 const fragment=document.createDocumentFragment();fragment.append(...holder.childNodes);
 range.insertNode(fragment);range.setStartAfter(last);range.collapse(true);
 selection.removeAllRanges();selection.addRange(range);
}

window.StudyNotePaste=function(field,text){
 const selection=getSelection();
 if(!selection.rangeCount)return;
 const originalRange=selection.getRangeAt(0);
 if(!field.contains(originalRange.commonAncestorContainer))return;
 const anchor=selection.anchorNode;
 const anchorElement=anchor?.nodeType===Node.ELEMENT_NODE?anchor:anchor?.parentElement;
 const table=anchorElement?.closest('table');
 // Handle a trailing table before the inline-code branch, since cells can end in code.
 if(originalRange.collapsed&&table?.parentElement===field){
  const tail=document.createRange();
  tail.selectNodeContents(field);tail.setStartAfter(table);
  if(!tail.toString().trim()){
   tail.setStart(originalRange.endContainer,originalRange.endOffset);
   if(!tail.toString().trim()||text.trim().includes('\n')){
    const line=document.createElement('p');line.append(document.createElement('br'));
    field.append(line);selection.collapse(line,0);
   }
  }
 }
 if(selection.anchorNode===anchor&&anchorElement?.closest('pre,code')){
  if(!document.execCommand('insertText',false,text))noteInsertMarkup(field,[document.createTextNode(text)]);
  return;
 }
 const holder=document.createElement('div');
 // A clipboard containing only a valid TeX expression may omit math delimiters.
 if(/^\s*\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|lim|begin|binom|left|mathbf|boldsymbol)\b/.test(text)){
  try{katex.renderToString(text.trim(),{throwOnError:true,trust:false,maxSize:20,maxExpand:1000});text='$$'+text.trim()+'$$';}catch{}
 }
 StudyMarkdown(holder,text);
 const range=selection.getRangeAt(0);
 const before=document.createRange(),after=document.createRange();
 before.selectNodeContents(field);before.setEnd(range.startContainer,range.startOffset);
 after.selectNodeContents(field);after.setStart(range.endContainer,range.endOffset);
 // Mark new notes and appended groups. Text before the first marker keeps the legacy style.
 const hasBefore=!!before.toString().trim();
 if(!after.toString().trim()&&(!hasBefore||range.collapsed)&&holder.hasChildNodes()){
  const existingStart=!hasBefore&&before.cloneContents().querySelector('[data-note-paste-break]');
  const incomingStart=holder.firstElementChild?.hasAttribute('data-note-paste-break');
  if(existingStart&&incomingStart)holder.firstElementChild.remove();
  if(!existingStart&&!incomingStart){
   const divider=document.createElement('template');
   divider.innerHTML=notePasteDivider;holder.prepend(divider.content);
  }
  // Chromium can treat a caret at the end of a list or table as part of its last item.
  if(hasBefore&&field.lastElementChild?.matches('ul,ol,blockquote,table')){
   const line=document.createElement('p');line.append(document.createElement('br'));
   field.append(line);selection.collapse(line,0);
  }
  noteInsertMarkup(field,[...holder.childNodes]);
  return;
 }
 // A short paste inside an existing paragraph should stay inline.
 const nodes=holder.children.length===1&&holder.firstElementChild.tagName==='P'&&!holder.querySelector('.display-math')&&!text.includes('\n')?holder.firstElementChild.childNodes:holder.childNodes;
 noteInsertMarkup(field,nodes.length?[...nodes]:[document.createTextNode(text)]);
};

window.StudyNoteFormatTyping=function(field,event){
 if(event.inputType!=='insertText'||event.isComposing||!/[\$*`~)\]]$/.test(event.data||''))return;
 const selection=getSelection(),node=selection.focusNode;
 if(!selection.isCollapsed||node?.nodeType!==Node.TEXT_NODE||!field.contains(node)||node.parentElement.closest('pre,code,.note-math'))return;
 const before=node.textContent.slice(0,selection.focusOffset);
 const match=/(?:^|[^\\$*`~])(\$\$[^$\n]+\$\$|\$[^$\n]+\$|\\\([^\n]+\\\)|\\\[[^\n]+\\\]|\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|`[^`\n]+`)$/.exec(before);
 if(!match)return;
 const holder=document.createElement('div');StudyMarkdown(holder,match[1]);
 if(!holder.querySelector('strong,em,del,code,.note-math:not(.note-math-error)'))return;
 const range=document.createRange();range.setStart(node,selection.focusOffset-match[1].length);range.setEnd(node,selection.focusOffset);
 selection.removeAllRanges();selection.addRange(range);
 noteInsertMarkup(field,[...holder.firstElementChild.childNodes]);
};
