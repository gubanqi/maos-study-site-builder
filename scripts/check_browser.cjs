/* Requires Playwright and a Chromium browser. Use only with the probability pilot. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium} = require('playwright');

const [project, executablePath, screenshotDir] = process.argv.slice(2);
if (!project) throw Error('Usage: node check_browser.cjs PROJECT [BROWSER] [SCREENSHOTS]');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-site-check-'));
const course = JSON.parse(fs.readFileSync(path.join(project, 'course.json'), 'utf8'));
const [objective] = course.questions.filter(item => item.type === '单选');
const key = 'study-site-v1:' + course.id;
const ping = url => fetch(url + '/api/health', {signal: AbortSignal.timeout(1000)});

async function portNumber() {
 const socket = net.createServer().listen(0, '127.0.0.1');
 await once(socket, 'listening');
 const port = socket.address().port;
 await new Promise(resolve => socket.close(resolve));
 return port;
}
async function runServer(port, data = dataDir) {
 const server = spawn('python', [path.join(project, 'local_server.py'), '--port', String(port), '--data-dir', data], {windowsHide:true});
 let errors = '';
 server.stderr.on('data', value => { errors += value; });
 const url = 'http://127.0.0.1:' + port;
 for (let n = 0; n < 60; n++) {
  if (server.exitCode !== null) throw Error(errors || 'Local server stopped');
  try {
   const {siteId} = await (await ping(url)).json();
   assert.equal(siteId, course.id);
   return {server,url};
  } catch {
   await new Promise(resolve => setTimeout(resolve, 150));
  }
 }
 server.kill();
 throw Error('Local server did not respond. ' + errors);
}
async function stop(server) {
 if (server?.exitCode === null && server.kill()) await once(server, 'exit');
}

(async()=>{
 const port = await portNumber();
 let local = await runServer(port);
 let browser;
 const pageErrors = [], unexpectedRequests = [];
 try {
  browser = await chromium.launch({executablePath});
  const context = await browser.newContext({viewport:{width:1440,height:950}, acceptDownloads:true});
  await context.route('**/*', route => {
   if (!route.request().url().startsWith(local.url+'/')) {
    unexpectedRequests.push(route.request().url());
    return route.abort();
   }
   return route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', event => { if(event.type()==='error')pageErrors.push(event.text()); });
  const action = name => page.locator('[data-action="'+name+'"]');
  const go = async (route, text) => {
   await page.goto(local.url+'/#'+route);
   await page.locator('main h1').filter({hasText:text}).waitFor();
  };
  const saved = () => page.waitForFunction(() => document.querySelector('#save-status')?.textContent.startsWith('已保存到此电脑'));
  const state = () => page.evaluate(storageKey => JSON.parse(localStorage.getItem(storageKey)), key);
  const checkWidth = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const checkChapterRows = async () => {
   const rows = await page.locator('main .chapterlist .chapterrow').evaluateAll(items=>items.map(row=>({
    available:row.clientWidth,
    content:row.firstElementChild.clientWidth,
    overflow:row.scrollWidth>row.clientWidth
   })));
   assert.ok(rows.length>0);
   assert.ok(rows.every(({available,content,overflow})=>content>=available*0.9&&!overflow),
    'Section titles and sources should use the width of the chapter row: '+JSON.stringify(rows));
  };

  await go('home',course.title);
  await saved();
  await page.locator('#search').fill('事件运算律');
  assert.equal(await page.locator('#searchresults a').count(),1);
  await go('lesson/sample-space','随机试验');
  await page.locator('#lesson-check-answer').fill('测试例题草稿');
  assert.equal(await page.locator('#lesson-check details').evaluate(node=>node.open),false);
  await saved();
  await page.reload();
  assert.equal(await page.locator('#lesson-check-answer').inputValue(),'测试例题草稿');
  await page.keyboard.press('ArrowRight');
  await page.locator('main h1').filter({hasText:'随机事件与事件发生'}).waitFor();
  assert.ok((await state()).viewedLessons['sample-space']);
  await go('chapter/1','随机事件');
  await page.getByText('已看完 ·',{exact:false}).waitFor();
  await checkChapterRows();
  await go('lesson/event-operations','并、交、差');
  await page.locator('#lesson-content').locator('p').first().evaluate(node=>{
   const range=document.createRange();
   range.selectNodeContents(node);
   const selection=getSelection();
   selection.removeAllRanges();
   selection.addRange(range);
  });
  await page.locator('.lesson-highlight-bar [data-color=yellow]').click();
  await saved();
  assert.equal((await state()).highlights['event-operations'][0].color,'yellow');
  await page.reload();
  await page.waitForFunction(()=>CSS.highlights.has('lesson-yellow'));
  await page.locator('img').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('main img')?.naturalWidth>0);
  assert.ok(await page.locator('.lesson table').count());
  assert.ok(await page.locator('.lesson math').count());
  await go('lesson/cumulative-probability','累加概率');
  assert.match(await page.locator('pre code.language-python').innerText(),/Fraction/);
  assert.ok(await checkWidth());
  if (screenshotDir) await page.screenshot({path:path.join(screenshotDir,'桌面-知识点.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await go('home',course.title);
  await page.locator('#menubtn').click();
  assert.equal(await page.locator('#menubtn').getAttribute('aria-expanded'),'true');
  await page.locator('#chapters a').first().click();
  assert.equal(await page.locator('#menubtn').getAttribute('aria-expanded'),'false');
  await page.locator('main h1').filter({hasText:'随机事件'}).waitFor();
  await checkChapterRows();
  await go('lesson/event-operations','并、交、差');
  await page.locator('img').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('main img')?.naturalWidth>0);
  assert.ok(await checkWidth());
  if (screenshotDir) {
   await page.evaluate(() => window.scrollBy(0, document.querySelector('main img').getBoundingClientRect().top - 425));
   await page.screenshot({path:path.join(screenshotDir,'窄屏-表格与图片.png')});
  }
  await go('lesson/cumulative-probability','累加概率');
  assert.ok(await checkWidth());
  console.log('PASS layout, navigation, search, illustration, math, code, table, example draft, highlights');

  await go('practice/1','第1题');
  await action('hint').click();
  await page.locator('input[name=answer][value="'+(objective.correct===0?1:0)+'"]').check();
  await action('submit-q').click();
  assert.match(await page.locator('.question-number[aria-current=step]').getAttribute('aria-label'),/错误/);
  await go('review','错题复测');
  await action('review-revise').first().click();
  await action('submit-q').filter({hasText:'提交订正'}).waitFor();
  assert.match(await page.locator('.question-number[aria-current=step]').getAttribute('aria-label'),/错误，订正未提交/);
  await action('peek').click();
  await page.locator('input[name=answer][value="'+objective.correct+'"]').check();
  await action('submit-q').click();
  assert.match(await page.locator('.question-number[aria-current=step]').getAttribute('aria-label'),/正确/);
  assert.equal((await state()).attempts[0].result,'错误');
  assert.equal((await state()).attempts[1].mode,'看解析后订正');
  await action('edit-reference').click();
  await page.locator('#reference-text').fill('自订参考测试');
  await page.locator('#reference-form [value=save]').click();
  assert.match(await page.locator('.exam-answer').innerText(),/自订参考测试/);
  await action('edit-reference').click();
  await page.locator('#reference-form [value=reset]').click();
  assert.doesNotMatch(await page.locator('.exam-answer').innerText(),/自订参考测试/);

  await action('goq').nth(3).click();
  await page.locator('#written').fill('正式练习草稿');
  await action('open-notes').click();
  const note = page.locator('#quiz-note');
  await note.focus();
  await note.evaluate(node=>{
   const text='**验收笔记**\n\n$P(X=1)$\n\n| 内容 | 数值 |\n| --- | --- |\n| 一 | 1 |';
   const transfer=new DataTransfer();
   transfer.setData('text/plain',text);
   node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  });
  assert.equal(await note.locator('math').count(),1);
  assert.equal(await note.locator('table').count(),1);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#written').inputValue(),'正式练习草稿');
  await saved();
  await page.reload();
  assert.equal(await page.locator('#written').inputValue(),'正式练习草稿');
  await action('self-grade-direct').filter({hasText:'我写对了'}).click();
  assert.equal((await state()).attempts.at(-1).grading,'本人对照评分');
  await go('notes/1','记事本');
  await page.locator('#chapter-note strong').filter({hasText:'验收笔记'}).waitFor();
  await page.locator('#chapter-note td').first().click();
  await page.locator('[aria-controls=chapter-note].note-select-table').click();
  assert.match(await page.evaluate(()=>getSelection().toString()),/数值/);
  await go('notes/2','记事本');
  assert.equal(await page.locator('#chapter-note').innerText(),'');
  console.log('PASS automatic grading, assisted modes, original-session correction, reference edits, shared notes, self-grade, reload');

  await go('practice/custom','自选练习');
  await action('exam').click();
  for (let i=0;i<course.questions.length;i++) {
   const current = await state();
   const item=course.questions.find(item=>item.id===current.session.ids[i]);
   assert.equal(await page.locator('.answer').count(),0);
   if (item.type==='单选') await page.locator('input[name=answer][value="'+item.correct+'"]').check();
   else await page.locator('#written').fill('闭卷测试答案');
   await action('save-q').click();
   if (i<course.questions.length-1) await action('nextq').click();
  }
  await action('finish-exam').click();
  await page.getByText('本次自测报告',{exact:true}).waitFor();
  await saved();
  await go('records','学习记录');
  const downloadEvent = page.waitForEvent('download');
  await action('export').click();
  const download = await downloadEvent;
  const bytes = fs.readFileSync(await download.path());
  const backup = JSON.parse(bytes);
  assert.equal(backup.siteId,course.id);
  const wrongSite = Buffer.from(JSON.stringify({...backup,siteId:'another-course'}));
  await page.locator('#importfile').setInputFiles({name:'other.json',mimeType:'application/json',buffer:wrongSite});
  await page.getByText('导入失败：此备份不属于本站',{exact:true}).waitFor();
  const tempSecond = fs.mkdtempSync(path.join(os.tmpdir(),'study-site-restore-'));
  await context.close();
  await stop(local.server);
  local = await runServer(port);
  const fresh = await browser.newPage();
  await fresh.goto(local.url+'/#notes/1');
  await fresh.locator('#chapter-note strong').filter({hasText:'验收笔记'}).waitFor();
  await fresh.close();
  await stop(local.server);
  local = await runServer(port,tempSecond);
  const restore = await browser.newPage();
  await restore.goto(local.url+'/#records');
  await restore.getByText('尚无已评分作答。',{exact:false}).waitFor();
  restore.on('dialog',dialog=>dialog.accept());
  await restore.locator('#importfile').setInputFiles({name:'pilot.json',mimeType:'application/json',buffer:bytes});
  await restore.getByText('已恢复学习记录。',{exact:true}).waitFor();
  await restore.waitForFunction(()=>document.querySelector('#save-status')?.textContent.startsWith('已保存到此电脑'));
  const restored = await (await fetch(local.url+'/api/state')).json();
  assert.equal(restored.state.attempts.length,backup.attempts.length);
  assert.deepEqual(restored.state.exampleDrafts,backup.exampleDrafts);
  assert.deepEqual(restored.state.highlights,backup.highlights);
  assert.deepEqual(pageErrors,[]);
  assert.deepEqual(unexpectedRequests,[]);
  console.log('PASS mixed-test answers hidden until submission, export/restore, course isolation, server restart, no browser errors or external requests');
 }finally{
  if(browser)await browser.close();
  await stop(local.server);
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
