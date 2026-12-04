"""Offline browser regression for imported display templates."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parent
CHROME = shutil.which('chromium') or shutil.which('chrome') or shutil.which('google-chrome')
if not CHROME:
    installed = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
    CHROME = str(installed) if installed.is_file() else None


@unittest.skipUnless(CHROME, 'Chrome or Chromium is required for the rendering regression')
class TemplateRenderingTest(unittest.TestCase):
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
