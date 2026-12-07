"""Offline browser regression for imported display templates."""
import json
import re
import shutil
import subprocess
import tempfile
import unittest
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread


ROOT = Path(__file__).resolve().parent
CHROME = shutil.which('chromium') or shutil.which('chrome') or shutil.which('google-chrome')
if not CHROME:
    installed = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
    CHROME = str(installed) if installed.is_file() else None


@unittest.skipUnless(CHROME, 'Chrome or Chromium is required for the rendering regression')
class TemplateRenderingTest(unittest.TestCase):
    def test_workspace_search_and_reimport(self):
        complete = Event()
        assertions = r"""
(async()=>{
const check=(ok,label)=>{if(!ok)throw Error(label)};
const block=value=>({type:'text',value});
const doc=(answer='Read **CMCL** loss',title='Paper')=>({title,filename:title,type:'link',sourceUrl:'https://chatgpt.com/share/example',imageCount:0,turns:[{question:[block('Question')],answer:[block(answer)],warnings:[]}]});
try {
 await workspaceReady;
 await addDocument(doc());
 check(document.documentElement.dataset.theme==='blue','blue is default');
 const themeToggle=[...document.querySelectorAll('[data-theme-toggle]')].find(button=>button.getClientRects().length);
 check(themeToggle && themeToggle.getAttribute('aria-pressed')==='false','theme switch visible');
 themeToggle.click();
 check(document.documentElement.dataset.theme==='night' && themeToggle.getAttribute('aria-pressed')==='true' &&
  getComputedStyle(document.querySelector('.message')).backgroundColor==='rgb(29, 38, 54)','night reading surface');
 check(getComputedStyle(document.querySelector('#bookmarkEditor')).backgroundColor==='rgb(29, 38, 54)', 'night dialog surface');
 const search=document.querySelector('#search');
 search.value='CMCL loss';
 search.dispatchEvent(new Event('input'));
 check(document.querySelector('#answer p').textContent==='Read CMCL loss' && document.querySelector('#turns .turn'),'visible formatted phrase found');
 document.querySelector('#searchScope').value='workspace';
 document.querySelector('#searchScope').dispatchEvent(new Event('change'));
 check(document.querySelector('#turns .search-result mark').textContent==='CMCL loss','global formatting case');
 document.querySelector('#turns .search-result').click();
 check([...document.querySelectorAll('#answer mark')].map(node=>node.textContent).join('')==='CMCL loss','highlights across inline formatting');
 search.value='';
 await addDocument({...doc(),sourceUrl:doc().sourceUrl+'/?from=browser#top'});
 check(docs.length===1,'same source deduplicated');
 docs[0].bookmarks=[{turn:0,heading:'',occurrence:0,note:'Saved note'}];
 await addDocument(doc('Read **CMCL** loss with one more word'));
 check(docs[0].bookmarks[0].turn===0,'unique question retains note after answer edit');
 const unrelated=doc();
 unrelated.turns[0].question=[block('Different question')];
 await addDocument(unrelated);
 check(docs[0].bookmarks[0].turn===null && docs[0].bookmarks[0].anchor,'unmatched note keeps location clues');
 await addDocument(doc());
 check(docs[0].bookmarks[0].turn===0 && docs[0].bookmarks[0].note==='Saved note','restored original location');
 const saved=doc();
 saved.turns[0].question.push({type:'image',value:'data:image/png;base64,YWJj',assetId:'file-1'});
 await addDocument(saved);
 const missing=doc();
 missing.turns[0].question.push({type:'missing-image',value:missing.sourceUrl,assetId:'file-1'});
 missing.turns[0].warnings.push('图片需在原分享页查看');
 await addDocument(missing);
 check(docs[0].imageCount===1 && docs[0].turns[0].question[1].type==='image' && docs[0].warnings.length===0,'retains previously imported image');
 await addDocument(doc('## 一、方法\n\nCMCL loss\n\n' + 'Analysis.\n\n'.repeat(30) +
  '## 二、实验\n\n**CMCL** loss\n\n' + 'Results.\n\n'.repeat(35)));
 const resize=document.querySelector('#directoryResize');
 setMobileView('read');
 check(!document.querySelector('#readingTools').getClientRects().length,'no reading strip when not searching');
 if (matchMedia('(min-width:761px)').matches) {
  const width=resize.parentElement.clientWidth;
  resize.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',cancelable:true,bubbles:true}));
  check(resize.parentElement.clientWidth===width+16 && Number(localStorage.getItem('directoryWidth'))>width,'resizable directory');
 } else check(!resize.getClientRects().length,'mobile does not show resize handle');
 search.value='CMCL loss';
 search.dispatchEvent(new Event('input'));
 check(document.querySelector('.search-group h3').textContent.includes('Paper') &&
  document.querySelector('.search-group h3 small').textContent==='1 条','grouped result count');
 document.querySelector('.search-result').click();
 check(document.querySelector('#readingHitCount').textContent==='1 / 2','split text counts as one hit');
 document.querySelector('#nextHit').click();
 check(document.querySelector('#readingHitCount').textContent==='2 / 2' &&
  document.querySelector('#nextHit').disabled && document.querySelectorAll('.current-hit').length===2,'next highlighted occurrence');
 document.querySelector('#previousHit').click();
 check(document.querySelector('#readingHitCount').textContent==='1 / 2','previous highlighted occurrence');
 check(!document.querySelector('#openSections'),'chapter button removed');
 check(!document.querySelector('#readingLocation'),'round and chapter heading strip removed');
 const sectionsDialog=document.querySelector('#sectionsDialog');
 const swipe=(dx,dy,target=document.querySelector('#answer p'))=>{
  const startPoint={identifier:1,clientX:120,clientY:180};
  const endPoint={identifier:1,clientX:120+dx,clientY:180+dy};
  for (const [type,touches,changedTouches] of [['touchstart',[startPoint],[startPoint]],['touchend',[],[endPoint]]]) {
   const event=new Event(type,{bubbles:true});
   Object.assign(event,{touches,changedTouches});
   target.dispatchEvent(event);
  }
 };
 if (matchMedia('(min-width:761px)').matches) {
  swipe(-100,8);
  check(!sectionsDialog.open && document.querySelector('#readingSearch').getClientRects().length,'desktop shows only search navigation');
 } else {
  swipe(100,4);
  swipe(-80,130);
  swipe(-100,4,document.querySelector('#nextHit'));
  check(!sectionsDialog.open,'right swipe, vertical scroll and controls do not open drawer');
  swipe(-100,8);
  check(sectionsDialog.open && document.querySelector('.app').dataset.mobileView==='read','left swipe opens in-reader drawer');
  document.querySelector('[data-reading-section="1"]').click();
  check(!sectionsDialog.open && document.activeElement.textContent.includes('二、实验'),'in-reader chapter navigation');
 }
 const chapterStar=document.querySelector('#answer [data-bookmark-section="1"]');
 chapterStar.click();
 document.querySelector('#bookmarkNote').value='Note from the reading pane';
 document.querySelector('#saveBookmark').click();
 await saveQueue;
 check(chapterStar.getAttribute('aria-pressed')==='true' && docs[0].bookmarks.at(-1).heading==='二、实验','bookmark from the reading pane');
 const frame=document.createElement('iframe'); frame.src='/interface-sample.html'; document.body.append(frame);
 for(let i=0; !frame.contentDocument?.querySelector('.workspace-entry') && i<100;i++)
  await new Promise(resolve=>setTimeout(resolve,20));
 check(frame.contentDocument.querySelector('.workspace-entry'),'second tab loaded');
 check(frame.contentDocument.documentElement.dataset.theme==='night','saved theme used on new load');
 await addDocument({...doc(),title:'New',sourceUrl:'https://chatgpt.com/share/new'});
 let rejected=false;
 try { await frame.contentWindow.importExtensionDocument({...doc(),title:'Lost',sourceUrl:'https://chatgpt.com/share/lost'}); }
 catch(error) { rejected=error.message.includes('另一个标签页'); }
 check(rejected && frame.contentDocument.querySelectorAll('.workspace-entry').length===1,'stale tab reports failure and does not expose unsaved record');
 check(!(await restore()).docs.some(d=>d.title==='Lost'),'expected imported doc absent from persisted state');
 document.querySelector('#openBookmarks').click();
 const bookmarkScope=document.querySelector('#bookmarkScope');
 bookmarkScope.value='current';
 bookmarkScope.dispatchEvent(new Event('change'));
 check(document.querySelector('#bookmarkItems .empty'),'current conversation bookmark filter');
 bookmarkScope.value='all';
 bookmarkScope.dispatchEvent(new Event('change'));
 check(document.querySelector('#bookmarkItems').textContent.includes('Note from the reading pane'),'all conversations bookmark filter');
 document.querySelector('#closeBookmarks').click();
 themeToggle.click();
 check(document.documentElement.dataset.theme==='blue' && localStorage.getItem('chatsettingTheme')==='blue','return to blue');
 document.body.dataset.result='pass';
} catch(error){document.body.dataset.error=error.message;}
finally{fetch('/done');}
})();
"""
        class WorkspaceHandler(SimpleHTTPRequestHandler):
            def __init__(self, *args, **kwargs):
                super().__init__(*args, directory=ROOT, **kwargs)

            def log_message(self, *_):
                pass

            def do_GET(self):
                if self.path in ('/hold', '/done'):
                    if self.path == '/hold':
                        complete.wait(12)
                    else:
                        complete.set()
                    self.send_response(204)
                    self.end_headers()
                elif self.path == '/check':
                    page = (ROOT / 'interface-sample.html').read_text(encoding='utf-8')
                    scripts = '<iframe hidden src="/hold"></iframe><script>' + assertions + '</script>'
                    content = page.replace('</body>', scripts + '</body>').encode()
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/html; charset=utf-8')
                    self.send_header('Content-Length', str(len(content)))
                    self.end_headers()
                    self.wfile.write(content)
                else:
                    super().do_GET()

        with ThreadingHTTPServer(('127.0.0.1', 0), WorkspaceHandler) as server, \
                tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                result = subprocess.run(
                    [CHROME, '--headless', '--disable-gpu', '--no-first-run',
                     f'--user-data-dir={directory}', f'--window-size={self.workspace_window_size}',
                     '--dump-dom', f'http://127.0.0.1:{server.server_port}/check'],
                    capture_output=True, check=True, timeout=25,
                )
                body_tag = re.search(rb'<body[^>]*>', result.stdout)
                self.assertIn(b'data-result="pass"', body_tag.group() if body_tag else b'')
            finally:
                complete.set()
                server.shutdown()

    workspace_window_size = '1280,900'

    def test_contrastive_loss_controls(self):
        sample = '''
## Loss example
{@body const [positive,setPositive]=DIL.useState(0.8)}
{@body const [negative,setNegative]=DIL.useState(0.4)}
{@body const [temperature,setTemperature]=DIL.useState(1)}
{@body const prob=1/(1+3*Math.exp((negative-positive)/temperature))}
<card gap={3}>
  <caption>One positive and three negatives.</caption>
  <row>
    <label>正样本相似度</label><text>{positive.toFixed(2)}</text>
  </row>
  <slider min={-1} max={1} step={0.05} value={positive} onChange={setPositive}/>
  <row><label>负样本相似度</label></row>
  <slider min={-1} max={1} step={0.05} value={negative} onChange={setNegative}/>
  <row><label>温度系数 τ</label></row>
  <slider min={0.05} max={1} step={0.05} value={temperature} onChange={setTemperature}/>
  <caption>CMCL 损失</caption>
</card>

## Following heading
'''
        assertions = r'''
try {
  document.body.innerHTML = renderMarkdown(sample);
  bindContrastiveLossDemos(document);
  const demo = document.querySelector('.contrastive-loss');
  const [pos, neg, temp] = demo.querySelectorAll('input');
  const probability = demo.querySelector('.contrastive-probability');
  const score = demo.querySelector('.contrastive-score');
  const initial = [probability.textContent, score.textContent];
  if (initial[0] !== '33.21%' || temp.min !== '0.05' || pos.step !== '0.05') throw Error('initial display');
  pos.value = neg.value;
  temp.value = 0.05;
  temp.dispatchEvent(new Event('input'));
  if (probability.textContent !== '25.00%' || score.textContent !== '1.3863' ||
      demo.querySelector('.contrastive-bar span').style.width !== '25%') throw Error('slider updates');
  demo.querySelector('button').click();
  if (pos.value !== '0.8' || temp.value !== '1' || score.textContent !== initial[1]) throw Error('reset');
  if (demo.nextElementSibling.textContent !== 'Following heading' || document.body.textContent.includes('DIL.useState')) {
    throw Error('component boundary');
  }
  document.body.dataset.result = 'pass';
} catch (error) { document.body.dataset.error = error.message; }
'''
        self.assert_rendering(sample, assertions)

    def test_imported_svg_flowchart_loads_as_image(self):
        sample = '''
## Classification flow

<card><svg viewBox="0 0 300 90" onload="parent.diagramScriptRan=true">
  <title>RGB and NPR</title>
  <defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z"/></marker></defs>
  <rect x="10" y="10" width={85} height="25" fill="#aaccee"/>
  <path d="M95 22H160" stroke="black" strokeWidth={2} strokeDasharray="4 3" markerEnd="url(#arrow)"/>
  {#each [{x:12,t:"Input"},{x:150,t:"Output"}] as node,i}
    {#each [0,1] as j}
      <circle cx={node.x+j*5} cy={i===0?60:65} r="2"/>
    {/each}
    <path d={`M${node.x+1} 46 V55`}/><text x={node.x} y="46">{node.t}</text>
  {/each}
  <text x="15" y="27">RGB</text><text x="165" y="27">Classification</text>
</svg><caption>Training-only connections are dashed.</caption></card>

{#each [{x:4,title:"Outer"}] as node}
<box><svg viewBox="0 0 100 30"><text x={node.x+2} y="15">{node.title}</text></svg></box>
{/each}

<svg viewBox="0 0 10 10"><rect width={size*2} height="10"/></svg>

```svg
<svg viewBox="0 0 10 10"><circle r="4"/></svg>
```
'''
        assertions = r'''
(async () => {
  try {
    document.body.innerHTML = renderMarkdown(sample);
    const images = document.querySelectorAll('img');
    if (images.length !== 2) throw Error('expected two SVG images');
    const diagram = images[0];
    await diagram.decode();
    if (!diagram.naturalWidth || diagram.alt !== 'RGB and NPR') throw Error('image failed to load');
    const svg = decodeURIComponent(diagram.getAttribute('src').split(',')[1]);
    if (!svg.includes('stroke-width="2"') || !svg.includes('marker-end="url(#arrow)"') ||
        !svg.includes('cx="155" cy="65"') || !svg.includes('M151 46 V55') || !svg.includes('>Output<')) {
      throw Error('diagram geometry changed');
    }
    if (!decodeURIComponent(images[1].src).includes('<text x="6" y="15">Outer</text>')) throw Error('outer loop diagram');
    if (document.querySelector('svg') || window.diagramScriptRan) throw Error('SVG escaped its image context');
    if (!document.querySelector('code').textContent.includes('<svg')) throw Error('fenced source should stay code');
    if (!document.body.textContent.includes('此示意图暂无法显示')) throw Error('dynamic fallback missing');
    document.body.dataset.result = 'pass';
  } catch (error) { document.body.dataset.error = error.message; }
})();
'''
        self.assert_rendering(sample, assertions)

    def test_static_loops_captions_and_fallback(self):
        sample = """
<grid columns={3}>
{#each [{name:"First",score:7.2},{name:"Second",score:8}] as record,i}
<grid-item><text>{i}: {record.name} {record.score.toFixed(1)}</text></grid-item>
{/each}
</grid>

<card>
<caption>Accuracy</caption>
{#each [{n:"Baseline",v:94.90},{n:"Combined",v:95.97}] as result}
<row><text>{result.n}</text><text>{result.v.toFixed(2)}%</text></row>
<box width={WIDTH}/>
{/each}
</card>

<box>
{#each [{name:"Visible",v:17}] as entry}
{#if entry.v>1}<row>{callUnsupported()}</row>{/if}
{/each}
</box>

<CodeBlock language="text">
{#each [1,2] as v}<row>{v}</row>{/each}
</CodeBlock>

## Following heading
"""
        assertions = r"""
try {
  document.body.innerHTML = '<div class="markdown">' + renderMarkdown(sample) + '</div>';
  const sections = [...document.querySelectorAll('.component-grid-item')].map(item => item.textContent.trim());
  const results = [...document.querySelectorAll('.metric-label span:last-child')].map(item => item.textContent);
  const heading = document.querySelector('.markdown > h2');
  if (sections.join('|') !== '0: First 7.2|1: Second 8.0') throw Error('static object loop');
  if (document.querySelector('.component-grid').style.getPropertyValue('--component-columns') !== '3') throw Error('grid columns');
  if (results.join('|') !== '94.90%|95.97%' || !document.querySelector('.metric-highlight').textContent.includes('Combined')) throw Error('caption-only metric with renamed binding');
  if (document.querySelector('.template-note li').textContent !== 'Visible · 17') throw Error('conditional fallback data');
  if (!document.querySelector('pre code').textContent.includes('{#each')) throw Error('literal code');
  if (heading.textContent !== 'Following heading') throw Error('reading continues outside the components');
  document.body.dataset.result = 'pass';
} catch (error) {
  document.body.dataset.error = error.message;
}
"""
        self.assert_rendering(sample, assertions)

    def test_likelihood_slider_accepts_renamed_binding(self):
        sample = """
{@body const [position,move]=DIL.useState(6)}
{@body const likelihood=Math.exp(-.5*(position-5)**2)/Math.sqrt(2*Math.PI)}
<card>
  <title>似然演示</title>
  <row align="center"><label>特征值</label><spacer/><text>{position.toFixed(1)}</text></row>
  <slider min={0} max={10} step={0.1} value={position} onChange={move}/>
  <caption>对数似然值</caption>
  <text>{Math.log(likelihood)>=-4?"真实图像":"AI 生成图像"}</text>
  <caption>演示说明。</caption>
</card>

## Following heading
"""
        assertions = r"""
try {
  document.body.innerHTML = renderMarkdown(sample);
  bindLikelihoodDemos(document);
  const demo = document.querySelector('.likelihood-demo');
  const slider = demo.querySelector('input');
  const score = demo.querySelector('[data-likelihood="score"]');
  const result = demo.querySelector('[data-likelihood="result"]');
  const point = demo.querySelector('circle');
  if (score.textContent !== '-1.419' || point.getAttribute('cx') !== '202.00' ||
      result.classList.contains('gmm-anomaly')) throw Error('default state');
  slider.value = 10;
  slider.dispatchEvent(new Event('input'));
  if (score.textContent !== '-13.419' || point.getAttribute('cx') !== '322.00' ||
      !result.classList.contains('gmm-anomaly')) throw Error('slider update');
  if (demo.nextElementSibling.textContent !== 'Following heading') throw Error('card boundary');
  document.body.dataset.result = 'pass';
} catch (error) {
  document.body.dataset.error = error.message;
}
"""
        self.assert_rendering(sample, assertions)

    def assert_rendering(self, sample, assertions):
        script = (ROOT / 'app.js').read_text(encoding='utf-8')
        renderer = script[script.index('function escapeHTML'):script.index('const numberedSection')]
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
            path = Path(directory)
            shutil.copyfile(ROOT / 'assets' / 'marked.umd.js', path / 'marked.js')
            (path / 'test.js').write_text(
                renderer + '\nconst sample = ' + json.dumps(sample) + ';\n' + assertions,
                encoding='utf-8',
            )
            page = path / 'test.html'
            page.write_text(
                '<meta charset="utf-8"><body><script src="marked.js"></script><script src="test.js"></script>',
                encoding='utf-8',
            )
            result = subprocess.run(
                [CHROME, '--headless', '--disable-gpu', '--no-first-run',
                 f'--user-data-dir={path / "profile"}', '--dump-dom', page.as_uri()],
                capture_output=True, timeout=25, check=True,
            )
            self.assertIn(b'data-result="pass"', result.stdout, result.stdout.decode('utf-8', errors='replace')[:1600])


if __name__ == '__main__':
    unittest.main()
