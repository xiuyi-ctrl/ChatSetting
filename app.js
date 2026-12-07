const $ = id => document.getElementById(id);
const themeButtons = document.querySelectorAll('[data-theme-toggle]');
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? 'night' : 'blue';
  const label = dark ? '切换到浅色模式' : '切换到深色模式';
  for (const button of themeButtons) {
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.querySelector('.theme-icon').textContent = dark ? '☀' : '☾';
    const caption = button.querySelector('.theme-label');
    if (caption) caption.textContent = dark ? '浅色模式' : '深色模式';
  }
}
applyTheme(document.documentElement.dataset.theme === 'night');
themeButtons.forEach(button => button.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'night';
  applyTheme(dark);
  try { localStorage.setItem('chatsettingTheme', dark ? 'night' : 'blue'); } catch (_) {}
}));
const docs = [];
let activeDoc = 0;
let selected = 0;
let saveQueue = Promise.resolve();
let savedRevision = 0;

function setRailCollapsed(collapsed) {
  document.querySelector('.app').classList.toggle('rail-collapsed', collapsed);
  $('railToggle').textContent = collapsed ? '›' : '‹';
  $('railToggle').setAttribute('aria-expanded', String(!collapsed));
  $('railToggle').setAttribute('aria-label', collapsed ? '展开左侧栏' : '收起左侧栏');
  $('railToggle').title = collapsed ? '展开左侧栏' : '收起左侧栏';
  try { localStorage.setItem('railCollapsed', collapsed ? '1' : '0'); } catch (_) {}
}
try { setRailCollapsed(localStorage.getItem('railCollapsed') === '1'); }
catch (_) { setRailCollapsed(false); }
$('railToggle').addEventListener('click', () => setRailCollapsed(!document.querySelector('.app').classList.contains('rail-collapsed')));

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dialogue-atlas', 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('state')) request.result.createObjectStore('state');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function writeState(nextDocs, nextActiveDoc) {
  const db = await openStore();
  try {
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('state', 'readwrite');
      const store = transaction.objectStore('state');
      const request = store.get('current');
      const revision = savedRevision + 1;
      let stale = false;
      request.onsuccess = () => {
        if ((request.result?.revision ?? 0) !== savedRevision) {
          stale = true;
          transaction.abort();
          return;
        }
        store.put({docs: nextDocs, activeDoc: nextActiveDoc, revision}, 'current');
      };
      transaction.oncomplete = () => { savedRevision = revision; resolve(); };
      transaction.onabort = () => {
        if (stale) reject(new Error('另一个标签页已更新记录，请刷新后重试。'));
        else reject(new Error('浏览器未能保存，请重试。'));
      };
    });
  } finally {
    db.close();
  }
}

function queueStateWrite(write) {
  saveQueue = saveQueue.catch(() => {}).then(write);
  return saveQueue;
}

function persist() {
  return queueStateWrite(() => writeState(docs, activeDoc));
}

async function restore() {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('state').objectStore('state').get('current');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

function savePosition() {
  persist().catch(error => { $('parseStatus').textContent = error.message || '浏览器未能保存阅读位置'; });
}

function textOf(blocks) {
  return blocks.filter(b => b.type === 'text').map(b => b.value).join(' ');
}

function revealInList(container, item) {
  if (!item || !container.clientHeight) return;
  const bounds = item.getBoundingClientRect();
  const area = container.getBoundingClientRect();
  if (bounds.top < area.top) container.scrollTop -= area.top - bounds.top;
  else if (bounds.bottom > area.bottom) container.scrollTop += bounds.bottom - area.bottom;
}

function escapeHTML(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function renderPlainMarkdown(source) {
  const math = [];
  const protectedSource = source.split(/(```[\s\S]*?```)/g).map((part, index) => {
    if (index % 2) return part;
    return part.replace(/\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\\\(([\s\S]*?)\\\)|(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_, bracket, dollars, inline, dollarInline) => {
      const token = `MATHTOKEN${math.length}END`;
      math.push({token, tex: bracket ?? dollars ?? inline ?? dollarInline, display: bracket !== undefined || dollars !== undefined});
      return token;
    });
  }).join('');
  const parsed = new DOMParser().parseFromString(`<div>${marked.parse(protectedSource, {gfm: true, breaks: true})}</div>`, 'text/html');
  const root = parsed.body.firstElementChild;
  const allowed = new Set(['P', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'STRONG', 'EM', 'DEL', 'HR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A', 'IMG']);
  for (const element of [...root.querySelectorAll('*')]) {
    if ((element.tagName === 'BADGE' || element.tagName === 'TEXT') && element.closest('td, th')) {
      const span = parsed.createElement('span');
      const color = element.getAttribute('color');
      if (element.tagName === 'BADGE') {
        span.className = 'component-badge';
        if (color === 'success' || color === 'info') span.classList.add('component-' + color);
      } else {
        if (color === 'warning') span.classList.add('component-warning');
        if (color === 'secondary') span.classList.add('component-secondary');
        if (element.getAttribute('weight') === 'medium') span.classList.add('component-medium');
      }
      span.textContent = element.textContent;
      element.replaceWith(span);
      continue;
    }
    if (!allowed.has(element.tagName)) {
      element.replaceWith(parsed.createTextNode(element.textContent || ''));
      continue;
    }
    const href = element.getAttribute('href');
    const src = element.getAttribute('src');
    const alt = element.getAttribute('alt');
    for (const attribute of [...element.attributes]) element.removeAttribute(attribute.name);
    if (element.tagName === 'A' && /^https?:\/\//i.test(href || '')) {
      element.setAttribute('href', href);
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
    if (element.tagName === 'IMG' && /^(https?:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/i.test(src || '')) {
      element.setAttribute('src', src);
      element.setAttribute('alt', alt || '图片');
    }
  }
  let html = root.innerHTML;
  for (const item of math) {
    html = html.replaceAll(item.token, katex.renderToString(item.tex.trim(), {
      displayMode: item.display, throwOnError: false, trust: false
    }));
  }
  return html;
}

function renderChart(raw) {
  try {
    const match = raw.match(/^<Chart\s+content=\{(\{[\s\S]*\})\}\s*\/>$/);
    const chart = JSON.parse(match[1]);
    if (!Array.isArray(chart.data) || !Array.isArray(chart.series)) throw new Error('invalid chart');
    const title = chart.meta?.title ? `<strong>${escapeHTML(String(chart.meta.title))}</strong>` : '';
    const description = chart.meta?.description ? `<small>${escapeHTML(String(chart.meta.description))}</small>` : '';
    const series = chart.series.filter(item => item && typeof item.dataKey === 'string');
    const min = Number(chart.yAxisMin) || 0;
    const max = Number(chart.yAxisMax) || 1;
    const head = series.map(item => `<th>${escapeHTML(String(item.label || item.dataKey))}</th>`).join('');
    const rows = chart.data.map(row => `<tr><th>${escapeHTML(String(row[chart.xKey] ?? ''))}</th>${series.map(item => {
      const value = Number(row[item.dataKey]);
      if (!Number.isFinite(value)) return '<td>—</td>';
      const width = Math.max(0, Math.min(100, (value - min) / (max - min || 1) * 100));
      return `<td>${chart.chartType === 'bar' ? `<span class="component-chart-bar" style="width:${width}%"></span>` : ''}${escapeHTML(String(row[item.dataKey]))}</td>`;
    }).join('')}</tr>`).join('');
    return `<div class="component-chart">${title}${description}<div class="component-chart-scroll"><table><thead><tr><th>${escapeHTML(String(chart.xKey || '项目'))}</th>${head}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
  } catch (_) {
    return '<div class="component-chart">图表数据暂无法显示</div>';
  }
}

function renderPaperFilter(source) {
  const tagsMatch = source.match(/\{@body const tags=(\[[^\]]*\])\}/);
  const papersMatch = source.match(/\{@body const papers=\[([\s\S]*?)\]\}/);
  if (!tagsMatch || !papersMatch) return null;
  try {
    const tags = JSON.parse(tagsMatch[1]);
    const papers = [...papersMatch[1].matchAll(/\{name:"([^"]+)",tags:(\[[^\]]*\]),cost:"([^"]+)",difficulty:"([^"]+)"\}/g)]
      .map(match => ({name: match[1], tags: JSON.parse(match[2]), cost: match[3], difficulty: match[4]}));
    if (!Array.isArray(tags) || !papers.length) return null;
    const caption = source.match(/<caption>([\s\S]*?)<\/caption>/)?.[1] || '';
    return `<section class="paper-filter" data-papers="${encodeURIComponent(JSON.stringify(papers))}"><div class="paper-filter-head"><strong>论文标签筛选器</strong><span class="paper-filter-count"></span></div><div class="paper-filter-tags">${tags.map(tag => `<button type="button" data-tag="${escapeHTML(tag)}">${escapeHTML(tag)}</button>`).join('')}</div><div class="paper-filter-scroll"><table><thead><tr><th>论文</th><th>算力</th><th>难度</th></tr></thead><tbody></tbody></table></div><p class="paper-filter-caption">${escapeHTML(caption)}</p><button class="paper-filter-clear" type="button">清除筛选</button></section>`;
  } catch (_) { return null; }
}

function renderComponentText(source) {
  const lines = source.replace(/^\n+|\n+$/g, '').split('\n');
  const indents = lines.filter(line => line.trim()).map(line => line.match(/^ */)[0].length);
  const indent = Math.min(...indents);
  return renderPlainMarkdown(lines.map(line => line.slice(indent)).join('\n'));
}

function renderRanking(source) {
  const data = source.match(/\{#each \[([\s\S]*?)\] as item,i\}/)?.[1];
  if (!data) return null;
  const items = [...data.matchAll(/\{n:"([^"]+)",name:"([^"]+)",tag:"([^"]+)",desc:"([^"]+)"\}/g)];
  if (!items.length) return null;
  return `<ol class="ranking-list">${items.map(([, number, name, tag, description]) => `<li><span class="ranking-number">${escapeHTML(number)}</span><div class="ranking-detail"><strong>${escapeHTML(name)}</strong><p>${escapeHTML(description)}</p></div><span class="ranking-tag">${escapeHTML(tag)}</span></li>`).join('')}</ol>`;
}

function renderSurvey(source) {
  const defaults = Object.fromEntries([...source.matchAll(/\{@body const \[(\w+),\w+\] = DIL\.useState\("([^"]+)"\)\}/g)].map(([, key, value]) => [key, value]));
  const groups = [...source.matchAll(/\*\*([^*]+)\*\*\s*<radio-group[^>]*value=\{(\w+)\}[^>]*>([\s\S]*?)<\/radio-group>/g)];
  if (groups.length !== 4) return null;
  const fields = groups.map(([, title, key, body]) => {
    const options = [...body.matchAll(/<radio value="([^"]+)">([^<]+)<\/radio>/g)].map(([, value, label]) =>
      `<label><input type="radio" name="survey-${escapeHTML(key)}" value="${escapeHTML(value)}"${defaults[key] === value ? ' checked' : ''}><span>${escapeHTML(label)}</span></label>`
    ).join('');
    return `<fieldset><legend>${escapeHTML(title)}</legend>${options}</fieldset>`;
  }).join('');
  return `<form class="research-survey">${fields}<button type="button" class="survey-submit">生成研究方案提问</button><textarea class="survey-prompt" readonly hidden aria-label="研究方案提问"></textarea></form>`;
}

function renderChecklist(title, json) {
  let tasks;
  try { tasks = JSON.parse(json); } catch (_) { return null; }
  if (!Array.isArray(tasks) || !tasks.length || tasks.some(task => typeof task !== 'string')) return null;
  const items = tasks.map(task => `<label><input type="checkbox"><span>${escapeHTML(task)}</span></label>`).join('');
  return `<section class="review-checklist"><strong>${escapeHTML(title)}</strong><div class="checklist-summary"><span class="checklist-count" aria-live="polite">0/${tasks.length} 项完成</span><span class="checklist-percent" aria-hidden="true">0%</span></div><progress value="0" max="${tasks.length}" aria-label="清单完成进度"></progress>${items}</section>`;
}

function renderFocusSurvey(source, defaultChoice) {
  const options = [...source.matchAll(/<radio value="([ABC])">\s*\*\*([^*\r\n]+)\*\*\s*([^<]+?)\s*<\/radio>/g)];
  if (options.map(option => option[1]).join('') !== 'ABC') return null;
  const fields = options.map(([, value, title, description]) =>
    `<label><input type="radio" name="survey-choice" value="${value}"${value === defaultChoice ? ' checked' : ''}><span><strong>${escapeHTML(title)}</strong><span class="survey-description">${escapeHTML(description)}</span></span></label>`
  ).join('');
  return `<form class="research-survey focus-survey" aria-label="研究侧重点">${fields}<button type="button" class="survey-submit">确定研究侧重点</button><textarea class="survey-prompt" readonly hidden aria-label="研究方案提问"></textarea></form>`;
}

function bindChecklists(root) {
  root.querySelectorAll('.review-checklist').forEach(checklist => {
    const progress = checklist.querySelector('progress');
    checklist.addEventListener('change', () => {
      const completed = checklist.querySelectorAll('input:checked').length;
      progress.value = completed;
      checklist.querySelector('.checklist-count').textContent = `${completed}/${progress.max} 项完成`;
      checklist.querySelector('.checklist-percent').textContent = `${Math.round(completed / progress.max * 100)}%`;
    });
  });
}

function renderPixelComparison(source) {
  const before = source.includes('viewBox="0 0 320 115"') && source.includes('96-7*i');
  const after = source.includes('viewBox="0 0 320 135"') && source.includes('90-v*30');
  if (!before && !after) return null;
  const numbers = source.match(/\{#each \[(-?\d+(?:\.\d+)?(?:,\s*-?\d+(?:\.\d+)?){5})\] as v,i\}/)?.[1];
  if (!numbers) return null;
  const values = numbers.split(',').map(Number);
  if (!values.every(value => Number.isFinite(value) &&
      (before ? Number.isInteger(value) && value >= 0 && value <= 255 : Math.abs(value) <= 1.28))) return null;

  const color = before ? '#5795c7' : '#D97732';
  const points = values.map((value, i) => [55 + i * 45, before ? 96 - i * 7 : (90 - value * 30).toFixed(2)]);
  const swatches = values.map((value, i) => {
    const x = points[i][0];
    const gray = before ? value : Math.round((value + 1.28) / 2.56 * 255);
    const label = before ? value : value.toFixed(2);
    return `<rect x="${x - 20}" y="4" width="40" height="28" rx="2" fill="rgb(${gray},${gray},${gray})"/><text x="${x}" y="47" font-size="10" text-anchor="middle" fill="currentColor">${label}</text>`;
  }).join('');
  const dots = points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${color}"/>`).join('');
  const baseline = after ? '<path d="M35 90 H302" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="4 3"/>' : '';
  return `<svg class="component-diagram component-pixel-comparison" viewBox="0 0 320 ${before ? 115 : 135}" role="img" aria-label="${before ? '映射前' : '映射后'}的像素值：${values.join('、')}">${swatches}${baseline}<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="2.5"/>${dots}</svg>`;
}

function renderDenoiseDiagram() {
  const beach = '<rect width="66" height="49" rx="2" fill="#afd7ed"/><path d="M0 22H66V49H0Z" fill="#518c9e"/><path d="M0 40 Q34 29 66 33 V49H0Z" fill="#d9c099"/><path d="M0 39 Q34 27 66 32" fill="none" stroke="#f6f4e5" stroke-width="2"/><path d="M44 22L53 17L60 19L66 18V23Z" fill="#435f4e"/>';
  const panels = ['低', '中', '高'].map((label, k) => {
    const noise = Array.from({length: 75 + k * 65}, (_, j) => {
      const size = (1 + k * .7).toFixed(1);
      return `<rect x="${((j * 37.31) % 65).toFixed(2)}" y="${((j * 19.77) % 48).toFixed(2)}" width="${size}" height="${size}" fill="${j % 2 ? '#eaf0f7' : '#233d58'}" opacity="${(.25 + k * .16).toFixed(2)}"/>`;
    }).join('');
    const residual = Array.from({length: 15 + k * 14}, (_, j) =>
      `<rect x="${((j * 17.31) % 65).toFixed(2)}" y="${((j * 13.77) % 48).toFixed(2)}" width="1.2" height="1.2" fill="#4b6472" opacity=".25"/>`
    ).join('');
    return `<g transform="translate(${12 + k * 125},99)">${beach}${noise}<text x="33" y="64">${label}强度噪声</text><path d="M33 70V85L29 80M33 85L37 80" stroke="currentColor" fill="none"/><g transform="translate(0,91)">${beach}${residual}</g><text x="33" y="154">重建图像 ${k + 1}</text></g>`;
  }).join('');
  return `<svg class="component-diagram denoise-diagram" viewBox="0 0 340 260" role="img" aria-label="原始图像经三种强度加噪再分别去噪重建的流程图"><g font-size="11" fill="currentColor" text-anchor="middle"><g transform="translate(137,3)">${beach}</g><text x="170" y="65">原始图像</text><path d="M170 73V82 M45 92V82H295V92 M170 82V92" stroke="currentColor" fill="none" opacity=".6"/>${panels}</g></svg>`;
}

function renderSharedDiagram(source) {
  if (source.includes('viewBox="0 0 340 240"') && source.includes('id="beach"') &&
      source.includes('length:75+k*65') && source.includes('高强度噪声')) return renderDenoiseDiagram();
  if (/viewBox="0 0 300 95"/.test(source) && source.includes('n*155+15') &&
      source.includes('真实图像') && source.includes('AI 生成图像')) {
    const landscape = '<rect width="115" height="65" rx="4" fill="#b2d4e5"/><circle cx="88" cy="15" r="9" fill="#f2d28b"/><path d="M0 56 L30 18 L59 46 L82 26 L115 55 V65 H0Z" fill="#63897a"/><path d="M0 57 Q40 44 75 56 T115 52 V65 H0Z" fill="#365e4e"/>';
    const panels = ['真实图像', 'AI 生成图像'].map((label, index) => {
      const overlay = index ? Array.from({length: 24}, (_, i) =>
        `<rect x="${i % 8 * 14}" y="${Math.floor(i / 8) * 21}" width="14" height="21" fill="#c3bdd3" opacity=".12"/>`
      ).join('') : '';
      return `<g transform="translate(${15 + index * 155},3)">${landscape}${overlay}<text x="57" y="84" text-anchor="middle" font-size="11" fill="currentColor">${label}</text></g>`;
    }).join('');
    return `<svg class="component-diagram" viewBox="0 0 300 95" role="img" aria-label="真实图像与 AI 生成图像示意">${panels}</svg>`;
  }
  if (/viewBox="0 0 300 72"/.test(source) && source.includes('length:288') && source.includes('Math.sin(i*17.23)')) {
    const palette = ['#a0a2a0', '#4d5f65', '#beb6ac', '#777280', '#d3d0c6', '#8c9f97'];
    const pixels = Array.from({length: 576}, (_, index) => {
      const i = index % 288;
      const row = Math.floor(i / 24);
      const column = i % 24;
      const right = index >= 288;
      const color = right ? ((row + column) % 2 ? 4 : 1) : Math.floor(Math.abs(Math.sin(i * 17.23) * 6));
      return `<rect x="${((right ? 170 : 15) + column * 4.8).toFixed(1)}" y="${(4 + row * 4.8).toFixed(1)}" width="4.9" height="4.9" fill="${palette[color]}"/>`;
    }).join('');
    return `<svg class="component-diagram" viewBox="0 0 300 72" role="img" aria-label="两种像素映射结果示意">${pixels}</svg>`;
  }
  return renderPixelComparison(source) || renderStaticSvg(source);
}

function renderStaticSvg(source) {
  if (/\{[#/:@]|=\s*\{|>\s*\{/.test(source)) {
    try { source = expandSvgTemplate(source); }
    catch (_) { return ''; }
  }
  const attributeNames = {
    strokeWidth: 'stroke-width', strokeDasharray: 'stroke-dasharray', strokeDashoffset: 'stroke-dashoffset',
    strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', strokeOpacity: 'stroke-opacity',
    fillOpacity: 'fill-opacity', fillRule: 'fill-rule', textAnchor: 'text-anchor',
    dominantBaseline: 'dominant-baseline', fontSize: 'font-size', fontWeight: 'font-weight',
    fontFamily: 'font-family', markerStart: 'marker-start', markerMid: 'marker-mid', markerEnd: 'marker-end',
    stopColor: 'stop-color', stopOpacity: 'stop-opacity', clipPath: 'clip-path'
  };
  const normalized = source.replace(/<[\w:-]+(?:"[^"]*"|'[^']*'|[^"'<>])*>/g, tag =>
    tag.replace(/(\s)([\w:-]+)(\s*=\s*)("[^"]*"|'[^']*')/g,
      (_, space, name, equals, value) => `${space}${Object.hasOwn(attributeNames, name) ? attributeNames[name] : name}${equals}${value}`));
  const namespace = 'http://www.w3.org/2000/svg';
  const parser = new DOMParser();
  let svg = parser.parseFromString(normalized, 'image/svg+xml').documentElement;
  if (svg.localName !== 'svg') return '';
  if (!svg.namespaceURI) {
    svg = parser.parseFromString(normalized.replace(/^<svg\b/, `<svg xmlns="${namespace}"`), 'image/svg+xml').documentElement;
  }
  if (svg.namespaceURI !== namespace) return '';
  const title = svg.querySelector(':scope > title')?.textContent.trim();
  const data = encodeURIComponent(new XMLSerializer().serializeToString(svg));
  // SVG loaded as an image cannot run scripts or load external resources.
  return `<img class="shared-svg" src="data:image/svg+xml,${data}" alt="${escapeHTML(svg.getAttribute('aria-label') || title || '对话示意图')}">`;
}

function expandSvgTemplate(source, scope = Object.create(null)) {
  let iterations = 0;
  function expand(body, bindings) {
    const tokens = /\{#each\s+([^\r\n]+?)\s+as\s+([\w$]+)(?:,\s*([\w$]+))?\}|(=\s*)?\{(`[^`]*`|[^{}\r\n]+)\}/g;
    let output = '';
    let offset = 0;
    let match;
    while ((match = tokens.exec(body))) {
      output += body.slice(offset, match.index);
      if (match[1]) {
        const boundary = findTemplateEnd(body, tokens.lastIndex, 'each');
        const values = readSvgExpression(match[1], bindings);
        if (!boundary || !Array.isArray(values)) throw new Error('Invalid SVG loop');
        const content = body.slice(tokens.lastIndex, boundary.start);
        for (const [index, value] of values.entries()) {
          if (++iterations > 2048) throw new Error('Too many SVG elements');
          const next = Object.assign(Object.create(null), bindings, {[match[2]]: value});
          if (match[3]) next[match[3]] = index;
          output += expand(content, next);
        }
        tokens.lastIndex = boundary.end;
      } else {
        const value = readSvgExpression(match[5], bindings);
        if (typeof value !== 'string' && !Number.isFinite(value)) throw new Error('Invalid SVG value');
        const text = escapeHTML(String(value)).replaceAll('{', '&#123;').replaceAll('}', '&#125;');
        output += match[4] ? `${match[4]}"${text}"` : text;
      }
      if (output.length > 200000) throw new Error('SVG output too large');
      offset = tokens.lastIndex;
    }
    return output + body.slice(offset);
  }
  if (source.length > 200000) throw new Error('SVG source too large');
  return expand(source, scope);
}

function readSvgExpression(source, bindings) {
  source = source.trim();
  if (source.startsWith('`') && source.endsWith('`')) {
    return source.slice(1, -1).replace(/\$\{([^{}]+)\}/g, (_, expression) => {
      const value = readSvgExpression(expression, bindings);
      if (typeof value !== 'string' && !Number.isFinite(value)) throw new Error('Invalid SVG interpolation');
      return String(value);
    });
  }
  if (source.length > 8000) throw new Error('SVG expression too large');
  const token = /\s*("(?:[^"\\]|\\.)*"|\d+(?:\.\d*)?|\.\d+|[a-zA-Z_$][\w$]*|===|[()[\]{},:.?+*/%-])/gy;
  const parts = [];
  while (token.lastIndex < source.length) {
    const match = token.exec(source);
    if (!match) throw new Error('Unsupported SVG expression');
    parts.push(match[1]);
  }
  let pos = 0;
  const take = value => {
    if (parts[pos] !== value) return false;
    pos++;
    return true;
  };
  const expect = value => { if (!take(value)) throw new Error('Invalid SVG expression'); };
  const operators = {'===': 1, '+': 2, '-': 2, '*': 3, '/': 3, '%': 3};
  function expression(min = 1) {
    let result = primary();
    while (Object.hasOwn(operators, parts[pos]) && operators[parts[pos]] >= min) {
      const op = parts[pos++];
      const right = expression(operators[op] + 1);
      if (op === '===') result = result === right;
      else {
        if (!Number.isFinite(result) || !Number.isFinite(right)) throw new Error('Invalid SVG arithmetic');
        if (op === '+') result += right;
        if (op === '-') result -= right;
        if (op === '*') result *= right;
        if (op === '/') result /= right;
        if (op === '%') result %= right;
      }
    }
    if (min === 1 && take('?')) {
      const yes = expression();
      expect(':');
      const no = expression();
      return result ? yes : no;
    }
    return result;
  }
  function primary() {
    let value;
    const first = parts[pos++];
    if (first === '-') return -primary();
    if (first === '(') { value = expression(); expect(')'); }
    else if (first === '[') {
      const start = pos - 1;
      let depth = 1;
      while (pos < parts.length && depth) {
        const part = parts[pos++];
        if (part === '[') depth++;
        if (part === ']') depth--;
      }
      value = readTemplateArray(parts.slice(start, pos).join(' '));
      if (!value) throw new Error('Invalid SVG array');
    } else if (/^\d|^\.\d/.test(first)) value = Number(first);
    else if (first?.startsWith('"')) value = JSON.parse(first);
    else if (Object.hasOwn(bindings, first)) value = bindings[first];
    else if (first === 'Math' && take('.') && take('floor') && take('(')) {
      value = Math.floor(expression());
      expect(')');
    } else throw new Error('Unsupported SVG value');
    while (parts[pos] === '.' || parts[pos] === '[') {
      let key;
      if (take('.')) key = parts[pos++];
      else { expect('['); key = expression(); expect(']'); }
      if (!value || typeof value !== 'object' || !['string', 'number'].includes(typeof key) || !Object.hasOwn(value, key)) {
        throw new Error('Unknown SVG field');
      }
      value = value[key];
    }
    return value;
  }
  const value = expression();
  if (pos !== parts.length) throw new Error('Unexpected SVG expression');
  return value;
}

function renderArtifactGrid(light, dark, label, isAlternate = (_, row, column) => (row + column) % 2 !== 0) {
  const cells = Array.from({length: 64}, (_, i) => {
    const row = Math.floor(i / 8);
    const column = i % 8;
    const fill = isAlternate(i, row, column) ? dark : light;
    return `<rect x="${column * 18}" y="${row * 18}" width="18" height="18" fill="${fill}"/>`;
  }).join('');
  return `<svg class="artifact-grid" viewBox="0 0 144 144" role="img" aria-label="${label}">${cells}</svg><p>${label}</p>`;
}

function renderArtifactExample(source) {
  const pattern = /<card\b[^>]*>\s*<grid\b[^>]*>\s*\{#each \[0,1\] as n\}\s*<grid-item>[\s\S]*?<\/grid-item>\s*\{\/each\}\s*<\/grid>\s*<caption>([^<]+)<\/caption>\s*<\/card>/g;
  for (const match of source.matchAll(pattern)) {
    const template = match[0];
    let columns;
    if (template.includes('100+(i+Math.floor(i/8))%2') &&
        template.includes('"#8f8f8f":"#f3f3f3"') && template.includes('棋盘格异常更加明显')) {
      columns = [false, true].map(generated => {
        const before = renderArtifactGrid('#646464', generated ? '#656565' : '#646464', generated ? '存在微弱周期性异常' : '像素值相同');
        const after = renderArtifactGrid('#8f8f8f', generated ? '#f3f3f3' : '#8f8f8f', generated ? '棋盘格异常更加明显' : '仍然保持均匀');
        return `<div class="artifact-column"><strong>${generated ? 'AI 生成图像' : '真实图像'}</strong>${before}<span class="artifact-step">↓ 像素级映射 ↓</span>${after}</div>`;
      }).join('');
    } else if (template.includes('"原始生成图像":"非单调映射后"') &&
               template.includes('"#656565":"#eaeaea"') && template.includes('"#666666":"#454545"')) {
      const before = renderArtifactGrid('#656565', '#666666', '101、102 交替排列，差异微弱');
      const after = renderArtifactGrid('#eaeaea', '#454545', '1.16、-0.40 交替排列，差异明显');
      columns = `<div class="artifact-column"><strong>原始生成图像</strong>${before}</div><div class="artifact-column"><strong>非单调映射后</strong>${after}</div>`;
    } else {
      continue;
    }
    const html = `<figure class="component-box artifact-example"><div class="artifact-columns">${columns}</div><figcaption>${escapeHTML(match[1].trim())}</figcaption></figure>`;
    return {start: match.index, end: match.index + template.length, html};
  }
  return null;
}

function parseMetricItems(data, max) {
  const itemPattern = /\{(?:n|name):\s*("(?:[^"\\]|\\.)*"),\s*v:\s*(\d+(?:\.\d+)?)\}/g;
  const items = [...data.matchAll(itemPattern)];
  if (!items.length || data.replace(itemPattern, '').replace(/[\s,]/g, '')) return null;
  try {
    const values = items.map(([, label, numeric]) => ({name: JSON.parse(label), value: Number(numeric)}));
    return values.every(({value}) => Number.isFinite(value) && value <= max) ? values : null;
  } catch (_) { return null; }
}

function renderBarRow(label, value, width, highlighted) {
  return `<li${highlighted ? ' class="metric-highlight"' : ''}><div class="metric-label"><span>${escapeHTML(label)}</span><span>${value}</span></div><div class="metric-track" aria-hidden="true"><span class="component-chart-bar" style="width:${width}%"></span></div></li>`;
}

function renderMetricCard(title, data, digits = 1, caption = '', emphasizeMax = false) {
  const items = parseMetricItems(data, 100);
  if (!items) return null;
  const maximum = Math.max(...items.map(item => item.value));
  const bars = items.map(({name, value}, index) =>
    renderBarRow(name, value.toFixed(digits) + '%', value,
      emphasizeMax ? value === maximum : digits === 2 || !title ? index === 0 : value > 97)
  ).join('');
  const heading = title ? `<strong>${escapeHTML(title.trim())}</strong>` : '';
  const note = caption ? `<small>${escapeHTML(caption.trim())}</small>` : '';
  return `<div class="component-chart metric-card">${heading}${note}<ul>${bars}</ul></div>`;
}

function readTemplateArray(source) {
  if (source.length > 8000 || !source.trim().startsWith('[')) return null;
  const token = /\s*("(?:[^"\\]|\\.)*"|[a-zA-Z_$][\w$]*|-?(?:\d+(?:\.\d+)?|\.\d+)|[[\]{},:])/gy;
  const tokens = [];
  source = source.trim();
  while (token.lastIndex < source.length) {
    const match = token.exec(source);
    if (!match || tokens.length > 1500) return null;
    tokens.push(match[1]);
  }
  const json = tokens.map((part, i) => {
    if (/^[a-zA-Z_$]/.test(part) && tokens[i + 1] === ':') return JSON.stringify(part);
    if (/^-?[\d.]/.test(part)) return String(Number(part));
    return part;
  }).join(' ');
  try {
    const data = JSON.parse(json);
    return Array.isArray(data) && data.length <= 64 ? data : null;
  } catch (_) { return null; }
}

function findTemplateEnd(source, offset, kind) {
  const delimiters = /\{([#/])(each|if)\b/g;
  delimiters.lastIndex = offset;
  const stack = [kind];
  let match;
  while ((match = delimiters.exec(source))) {
    if (match[1] === '#') stack.push(match[2]);
    else if (stack.pop() !== match[2]) return null;
    else if (!stack.length && source[delimiters.lastIndex] === '}') {
      return {start: match.index, end: delimiters.lastIndex + 1};
    }
  }
  return null;
}

function renderStaticLoop(header, body) {
  const match = header.match(/^\{#each[ \t]+(.+?)[ \t]+as[ \t]+([a-zA-Z_$][\w$]*)(?:,\s*([a-zA-Z_$][\w$]*))?\}$/);
  const data = match && readTemplateArray(match[1]);
  if (!data) return '<p class="template-note">此动态组件暂无法显示。</p>';
  if (body.length * data.length > 120000) return '<p class="template-note">此组件的数据量过大，暂无法显示。</p>';
  const [, , variable, indexName] = match;
  const parts = [];
  for (const [index, record] of data.entries()) {
    const scope = Object.assign(Object.create(null), {[variable]: record});
    if (indexName) scope[indexName] = index;
    const withDiagrams = body.replace(/<svg\b[^>]*>[\s\S]*?<\/svg\s*>/gi, svg => {
      try { return expandSvgTemplate(svg, scope); }
      catch (_) { return svg; }
    });
    let unsupported = /\{[#/:@]/.test(withDiagrams);
    const resolved = withDiagrams.replace(/\{([a-zA-Z_$][\w$]*)(?:\.([a-zA-Z_$][\w$]*))?(?:\.toFixed\(([0-6])\))?\}/g, (raw, name, field, digits) => {
      let value = name === variable ? record : name === indexName ? index : undefined;
      if (field) value = value && typeof value === 'object' && Object.hasOwn(value, field) ? value[field] : undefined;
      if (typeof value !== 'string' && typeof value !== 'number') {
        unsupported = true;
        return raw;
      }
      if (digits !== undefined) {
        if (typeof value !== 'number') { unsupported = true; return raw; }
        value = value.toFixed(Number(digits));
      }
      return [...String(value)].map(char => `&#${char.codePointAt(0)};`).join('');
    });
    if (unsupported || /\{(?!\s*(?:\d+(?:\.\d+)?|true|false)\s*\})/.test(resolved)) {
      const rows = data.map(entry => entry && typeof entry === 'object' ? Object.values(entry).map(String).join(' · ') : String(entry));
      return `<div class="template-note"><p>此组件的原始数据</p><ul>${rows.map(row => `<li>${escapeHTML(row)}</li>`).join('')}</ul></div>`;
    }
    parts.push(resolved);
  }
  return renderMarkdown(parts.join('\n'));
}

function renderClassProbabilities(values, template) {
  const probabilities = readTemplateArray('[' + values + ']');
  const actual = Number(template.match(/\{#if i===(\d+)\}/)?.[1]);
  const predicted = Number(template.match(/\{:else if i===(\d+)\}/)?.[1]);
  if (!probabilities?.length || probabilities.some(value => typeof value !== 'number' || value < 0 || value > 1) ||
      !Number.isInteger(actual) || !Number.isInteger(predicted) || actual >= probabilities.length || predicted >= probabilities.length) return null;
  return `<ul class="class-probabilities">${probabilities.map((probability, index) => {
    const percent = Math.round(probability * 100);
    const kind = index === actual ? 'actual' : index === predicted ? 'predicted' : '';
    const label = kind === 'actual' ? '真实类别' : kind === 'predicted' ? '预测类别' : '';
    return `<li class="${kind}"><span>类别 ${index}</span><div class="metric-track" aria-hidden="true"><span class="component-chart-bar" style="width:${percent}%"></span></div><strong>${percent}%</strong><span class="class-role">${label}</span></li>`;
  }).join('')}</ul>`;
}

function renderRatingCard(data) {
  const items = parseMetricItems(data, 5);
  if (!items || items.some(({value}) => !Number.isInteger(value))) return null;
  const rows = items.map(({name, value}) => {
    const segments = '<i class="rating-filled"></i>'.repeat(value) + '<i></i>'.repeat(5 - value);
    return `<li><span class="rating-name">${escapeHTML(name)}</span><span class="rating-segments" aria-hidden="true">${segments}</span><span class="rating-value">${value}/5</span></li>`;
  }).join('');
  return `<ul class="component-box rating-card">${rows}</ul>`;
}

function renderSpatialExample() {
  const original = renderArtifactGrid('#656565', '#666666', '伪影不明显');
  const mapped = renderArtifactGrid('#eeeeee', '#555555', '伪影得到突出');
  const shuffled = renderArtifactGrid('#eeeeee', '#555555', '周期结构被破坏', i => Math.sin(i * 18.39) <= 0);
  return `<div class="artifact-columns artifact-spatial"><div class="artifact-column"><strong>原始图像</strong>${original}</div><div class="artifact-column"><strong>像素级映射</strong>${mapped}</div><div class="artifact-column"><strong>随机打乱像素</strong>${shuffled}</div></div>`;
}

function pixelMapping(value) {
  const normalized = value / 256;
  const rounded = Math.round(normalized * 100) / 100;
  const approximate = rounded * 256;
  return {normalized, rounded, approximate, result: value - approximate};
}

function renderPixelCalculator(initial, caption) {
  const points = Array.from({length: 256}, (_, value) =>
    `${(25 + value / 255 * 285).toFixed(2)},${(62.5 - pixelMapping(value).result * 38).toFixed(2)}`
  ).join(' ');
  return `<section class="component-box pixel-calculator">
    <label><span class="pixel-calculator-label">原始像素值 <strong data-pixel="value">${initial}</strong></span>
      <input type="range" min="0" max="255" step="1" value="${initial}">
    </label>
    <div class="pixel-calculator-scale" aria-hidden="true"><span>0</span><span>128</span><span>255</span></div>
    <dl><div><dt>除以 256</dt><dd data-pixel="normalized"></dd></div>
      <div><dt>保留两位小数</dt><dd data-pixel="rounded"></dd></div>
      <div><dt>乘以 256</dt><dd data-pixel="approximate"></dd></div>
    </dl>
    <div>最终映射结果</div><strong class="pixel-result" data-pixel="result"></strong>
    <div class="pixel-equation" data-pixel="equation"></div>
    <svg class="component-diagram pixel-diagram" viewBox="0 0 320 135" role="img" aria-label="像素值与固定映射结果的变化曲线">
      <path d="M25 10 V115 H310" fill="none" stroke="currentColor" stroke-opacity=".4"/>
      <path d="M25 62.5 H310" stroke="currentColor" stroke-opacity=".15" stroke-dasharray="4 3"/>
      <polyline points="${points}" stroke="#6489b6" fill="none"/>
      <line y1="10" y2="115" stroke="#b5641e" stroke-dasharray="3 3"/>
      <circle r="4" fill="#b5641e"/>
      <g font-size="9" fill="currentColor">
        <text x="2" y="17">1.28</text><text x="13" y="66">0</text><text x="0" y="114">−1.28</text>
        <text x="25" y="129">0</text><text x="160" y="129">128</text><text x="291" y="129">255</text>
      </g>
    </svg>
    <div class="component-caption"><p>${escapeHTML(caption.trim())}</p></div>
  </section>`;
}

function bindPixelCalculators(root) {
  root.querySelectorAll('.pixel-calculator').forEach(calculator => {
    const slider = calculator.querySelector('input');
    const fields = Object.fromEntries([...calculator.querySelectorAll('[data-pixel]')].map(node => [node.dataset.pixel, node]));
    const line = calculator.querySelector('line');
    const point = calculator.querySelector('circle');
    const update = () => {
      const value = slider.valueAsNumber;
      const {normalized, rounded, approximate, result} = pixelMapping(value);
      fields.value.textContent = value;
      fields.normalized.textContent = normalized.toFixed(8);
      fields.rounded.textContent = rounded.toFixed(2);
      fields.approximate.textContent = approximate.toFixed(2);
      fields.result.textContent = result.toFixed(2);
      fields.equation.textContent = `${value} − ${approximate.toFixed(2)} = ${result.toFixed(2)}`;
      const x = (25 + value / 255 * 285).toFixed(2);
      line.setAttribute('x1', x);
      line.setAttribute('x2', x);
      point.setAttribute('cx', x);
      point.setAttribute('cy', (62.5 - result * 38).toFixed(2));
    };
    slider.addEventListener('input', update);
    update();
  });
}

function renderPixelSwatches(values, caption, mapped) {
  const numbers = values.split(',').map(value => Number(value.trim()));
  if (numbers.length !== 6 || numbers.some(value => !Number.isFinite(value) ||
      (mapped ? Math.abs(value) > 1.28 : !Number.isInteger(value) || value < 0 || value > 255))) return null;
  const colors = numbers.map(value => {
    const gray = mapped ? Math.round((value + 1.28) / 2.56 * 255) : value;
    return `<span style="background:rgb(${gray},${gray},${gray})" title="${value}"></span>`;
  }).join('');
  const title = mapped ? '映射后' : '映射前';
  return `<div class="pixel-swatches"><strong>${title}</strong><div class="pixel-swatches-row" role="img" aria-label="${title}的像素值：${numbers.join('、')}">${colors}</div><div class="component-caption"><p>${escapeHTML(caption.trim())}</p></div></div>`;
}

function renderRandomExamples(data) {
  const itemPattern = /\{name:"([^"\r\n]+)",a:\[([-\d., \t]+)\]\}/g;
  const items = [...data.matchAll(itemPattern)];
  if (items.length !== 3 || data.replace(itemPattern, '').replace(/[\s,]/g, '')) return null;
  const captions = [
    '原有平滑结构被明显破坏。',
    '100 和 101 映射后仍然接近，但整体平滑结构被破坏。',
    '理论上可能发生，但连续多个像素恰好保持平滑的概率较低。'
  ];
  const charts = [];
  for (const [index, [, title, dataPoints]] of items.entries()) {
    const values = dataPoints.split(',').map(Number);
    if (values.length !== 6 || values.some(value => !Number.isFinite(value) || Math.abs(value) > 1)) return null;
    const points = values.map((value, i) => [40 + i * 50, (47.5 - value * 36).toFixed(2)]);
    const labels = points.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#4986bc"/><text x="${x}" y="${Number(y) - 8}" text-anchor="middle">${values[i].toFixed(2)}</text><text x="${x}" y="105" text-anchor="middle">${100 + i}</text>`).join('');
    charts.push(`<div class="random-example"><strong>${escapeHTML(title)}</strong><svg class="component-diagram random-line" viewBox="0 0 320 115" role="img" aria-label="${escapeHTML(title)}：${values.join('、')}"><path d="M30 8 V87 H302 M30 47.5 H302" fill="none" stroke="currentColor" stroke-opacity=".2"/><polyline points="${points.join(' ')}" stroke="#4986bc" stroke-width="2.5" fill="none"/><g font-size="10" fill="currentColor">${labels}</g></svg><div class="component-caption"><p>${captions[index]}</p></div></div>`);
  }
  return `<div class="component-box random-examples">${charts.join('<hr class="component-divider">')}</div>`;
}

function renderProbabilityCard(rows, caption) {
  const segments = [...rows.matchAll(/<row align="center">\s*<box background="(#[0-9a-fA-F]{6})" size="10px" radius="sm"\/>\s*<text size="sm">([^<]+)<\/text>\s*<spacer\/>\s*\*\*(\d+(?:\.\d+)?)%\*\*\s*<\/row>/g)];
  if (segments.length !== 2 || Math.abs(segments.reduce((sum, row) => sum + Number(row[3]), 0) - 100) > 0.01) return null;
  const keys = segments.map(([, color, label, percent]) => `<div><i style="background:${color}" aria-hidden="true"></i><span>${escapeHTML(label)}</span><strong>${percent}%</strong></div>`).join('');
  const bar = segments.map(([, color, , percent]) => `<span style="width:${percent}%;background:${color}"></span>`).join('');
  return `<figure class="component-box probability-card"><div class="probability-keys">${keys}</div><div class="probability-bar" aria-hidden="true">${bar}</div><figcaption>${escapeHTML(caption.trim())}</figcaption></figure>`;
}

function renderBitPlaneCard(bits) {
  let high = 0;
  let low = 0;
  const cells = bits.map((bit, index) => {
    const position = 7 - index;
    const weight = 2 ** position;
    if (index < 5) high += Number(bit) * weight;
    else low += Number(bit) * weight;
    return `<li class="${index < 5 ? 'bit-high' : 'bit-low'}"><span>b${position}</span><strong>${bit}</strong><small>${weight}</small></li>`;
  }).join('');
  return `<div class="component-box bit-plane-card"><div class="bit-plane-key"><span>高位：主要视觉信息</span><span>低位：细微变化</span></div><ol aria-label="从高位到低位的二进制位及权重">${cells}</ol><dl><div><dt>高五位贡献</dt><dd>${high}</dd></div><div><dt>低三位贡献（LOTA 提取）</dt><dd>${low}</dd></div></dl></div>`;
}

function renderLowBitDemo(title, value, caption) {
  const bits = Array.from({length: 8}, (_, i) => `<li class="${i < 5 ? 'bit-high' : 'bit-low'}"><span>b${7 - i}</span><strong data-bit="${7 - i}"></strong></li>`).join('');
  const results = ['低位图', 'Scaling', 'Thresholding'].map(name =>
    `<div><span class="low-bit-swatch" aria-hidden="true"></span><strong></strong><span>${name}</span></div>`
  ).join('');
  return `<section class="component-box bit-plane-card pixel-calculator low-bit-demo">
    <strong>${escapeHTML(title)}</strong><label><span class="pixel-calculator-label">原始像素值 <strong class="low-bit-value">${value}</strong></span>
    <input type="range" min="0" max="255" step="1" value="${value}"></label>
    <ol aria-label="八位二进制值">${bits}</ol><div class="low-bit-results">${results}</div>
    <div class="component-caption"><p>${escapeHTML(caption)}</p></div></section>`;
}

function bindLowBitDemos(root) {
  root.querySelectorAll('.low-bit-demo').forEach(demo => {
    const slider = demo.querySelector('input');
    const bits = [...demo.querySelectorAll('[data-bit]')];
    const results = [...demo.querySelectorAll('.low-bit-results > div')];
    const update = () => {
      const value = slider.valueAsNumber;
      const low = value % 8;
      demo.querySelector('.low-bit-value').textContent = value;
      bits.forEach(bit => { bit.textContent = (value >> Number(bit.dataset.bit)) & 1; });
      [low, Math.round(low * 255 / 7), low === 0 ? 0 : 255].forEach((result, i) => {
        results[i].querySelector('strong').textContent = result;
        results[i].querySelector('.low-bit-swatch').style.backgroundColor = `rgb(${result},${result},${result})`;
      });
    };
    slider.addEventListener('input', update);
    update();
  });
}

function renderGradientKernels(source) {
  const pattern = /\{name:"([^"]+)",a:\[(-?1(?:,-?1|,0){1,3}|0(?:,-?1|,0){1,3})\],cols:([12]),dir:"([hvda])"\}/g;
  const kernels = [...source.matchAll(pattern)];
  if (kernels.length !== 4 || source.replace(pattern, '').replace(/[\s,]/g, '')) return null;
  const arrows = {h: '→', v: '↓', d: '↘', a: '↙'};
  return `<div class="gradient-kernels">${kernels.map(([, name, values, columns, direction]) => {
    const cells = values.split(',').map(value => `<span class="kernel-${value === '0' ? 'zero' : value === '1' ? 'positive' : 'negative'}">${value}</span>`).join('');
    return `<div class="component-box gradient-kernel"><strong>${escapeHTML(name)}</strong><div><span class="kernel-matrix" style="grid-template-columns:repeat(${columns},1fr)">${cells}</span><span class="kernel-arrow" aria-hidden="true">${arrows[direction]}</span></div></div>`;
  }).join('')}</div>`;
}

function renderPatchScores(items, caption) {
  if (items.some(({index, value}) => !Number.isSafeInteger(index) || !Number.isSafeInteger(value))) return null;
  const maximum = Math.max(...items.map(item => item.value));
  if (maximum <= 0) return null;
  const rows = items.map(({index, value}) =>
    renderBarRow(`Patch ${index}`, value, value / maximum * 100, value === maximum)
  ).join('');
  return `<figure class="component-chart metric-card patch-scores"><ul>${rows}</ul><figcaption>${escapeHTML(caption.trim())}</figcaption></figure>`;
}

function renderNumberSequence(sequence, template) {
  const danger = template.includes('v===0?"danger"') ? value => value === 0 :
    template.includes('v<0?"danger"') ? value => value < 0 : () => false;
  const values = sequence.split(',').map(value => value.trim());
  return `<ol class="pixel-number-sequence" aria-label="像素数值序列">${values.map(value =>
    `<li${danger(Number(value)) ? ' class="pixel-number-emphasis"' : ''}>${value}</li>`
  ).join('')}</ol>`;
}

const gmmComponents = [[27, 9, .48], [52, 8, .32], [70, 6, .20]];
const gmmThreshold = .09;
const gmmDensity = (x, [mean, spread, weight]) => weight * Math.exp(-.5 * ((x - mean) / spread) ** 2);
const gmmMixture = x => gmmComponents.reduce((sum, component) => sum + gmmDensity(x, component), 0);
const gmmX = x => (24 + x * 2.92).toFixed(2);
const gmmY = score => (152 - score * 220).toFixed(2);

function renderGmmDemo(initial, caption) {
  const path = density => Array.from({length: 101}, (_, x) => `${x ? 'L' : 'M'}${gmmX(x)},${gmmY(density(x))}`).join(' ');
  const components = gmmComponents.map(component =>
    `<path d="${path(x => gmmDensity(x, component))}" stroke="#6496c8" stroke-dasharray="4 3" opacity=".6" fill="none"/>`
  ).join('');
  const mixture = path(gmmMixture);
  const thresholdY = gmmY(gmmThreshold);
  return `<section class="component-box pixel-calculator gmm-demo">
    <strong>GMM 异常检测原理</strong>
    <svg class="component-diagram gmm-diagram" viewBox="0 0 340 184" role="img" aria-label="三个高斯分量、混合概率密度与示例阈值">
      <path d="M24 17V152H321" stroke="currentColor" opacity=".5" fill="none"/>${components}
      <path d="${mixture} L316 152 L24 152 Z" fill="#3984cd" fill-opacity=".09"/>
      <path d="${mixture}" stroke="#3984cd" stroke-width="2.5" fill="none"/>
      <path d="M24 ${thresholdY}H316" stroke="#d97706" stroke-dasharray="5 4"/>
      <text x="315" y="${Number(thresholdY) - 5}" fill="#965113" font-size="10" text-anchor="end">示例阈值</text>
      <line y2="152" stroke="currentColor" stroke-dasharray="3 3"/>
      <circle r="5" stroke="white" stroke-width="1.5"/>
      <text x="170" y="174" font-size="11" fill="currentColor" text-anchor="middle">图像特征（简化为一维）</text>
      <text x="18" y="12" font-size="10" fill="currentColor">概率密度</text>
    </svg>
    <label><span class="pixel-calculator-label">移动待检测图像特征 <strong data-gmm="position">${initial}</strong></span><input type="range" min="0" max="100" step="1" value="${initial}"></label>
    <dl class="gmm-results"><div><dt>示意密度分数</dt><dd data-gmm="score"></dd></div><div><dt>检测结果</dt><dd data-gmm="result"></dd></div></dl>
    <div class="component-caption"><p>${escapeHTML(caption.trim())}</p></div>
  </section>`;
}

function bindGmmDemos(root) {
  root.querySelectorAll('.gmm-demo').forEach(demo => {
    const slider = demo.querySelector('input');
    const line = demo.querySelector('line');
    const point = demo.querySelector('circle');
    const positionOutput = demo.querySelector('[data-gmm="position"]');
    const scoreOutput = demo.querySelector('[data-gmm="score"]');
    const resultOutput = demo.querySelector('[data-gmm="result"]');
    const update = () => {
      const position = slider.valueAsNumber;
      const score = gmmMixture(position);
      const real = score >= gmmThreshold;
      positionOutput.textContent = position;
      scoreOutput.textContent = score.toFixed(3);
      resultOutput.textContent = real ? '真实图像' : 'AI 生成图像';
      resultOutput.classList.toggle('gmm-anomaly', !real);
      line.setAttribute('x1', gmmX(position));
      line.setAttribute('x2', gmmX(position));
      line.setAttribute('y1', gmmY(score));
      point.setAttribute('cx', gmmX(position));
      point.setAttribute('cy', gmmY(score));
      point.setAttribute('fill', real ? '#16a34a' : '#dc2626');
    };
    slider.addEventListener('input', update);
    update();
  });
}

function renderFeatureVector(data) {
  const values = data.split(',').map(Number);
  const swatches = values.map(value => `<span title="${value}" style="background:rgba(65,130,190,${value})"></span>`).join('');
  return `<div class="feature-vector" role="img" aria-label="特征值：${values.join('、')}">${swatches}</div>`;
}

function readSliderControls(template, declarations) {
  const sliders = [...template.matchAll(/<label>([^<]+)<\/label>(?:(?!<\/row>)[\s\S])*<\/row>\s*<slider min=\{(-?[\d.]+)\} max=\{(-?[\d.]+)\} step=\{([\d.]+)\} value=\{(\w+)\} onChange=\{\w+\}\/>/g)];
  const defaults = Object.fromEntries([...declarations.matchAll(/\[(\w+),\w+\]\s*=\s*DIL\.useState\((-?[\d.]+)\)/g)].map(([, name, value]) => [name, Number(value)]));
  const controls = sliders.map(([, label, min, max, step, key]) => ({
    key, label: label.trim(), min: Number(min), max: Number(max), step: Number(step), value: Object.hasOwn(defaults, key) ? defaults[key] : undefined
  }));
  if (controls.some(({min, max, step, value}) => ![min, max, step, value].every(Number.isFinite) ||
      max <= min || step <= 0 || value < min || value > max)) return null;
  return controls;
}

function readLikelihoodModel(template, declarations) {
  const controls = readSliderControls(template, declarations);
  if (!controls || controls.length < 1 || controls.length > 2) return null;
  const threshold = Number(template.match(/>=(-?(?:\d+(?:\.\d+)?|\.\d+))\?/)?.[1]);
  if (!Number.isFinite(threshold)) return null;
  const body = declarations.replace(/\s+/g, '');
  const gaussian = body.match(/Math\.exp\(-\.5\*\(\w+-([\d.]+)\)\*\*2\)\/Math\.sqrt\(2\*Math\.PI\)/);
  if (controls.length === 1 && gaussian && Number.isFinite(Number(gaussian[1])) && template.includes('对数似然值')) {
    return {controls, threshold, mean: Number(gaussian[1])};
  }
  const gaussian2d = /([\d.]+)\/\(2\*Math\.PI\*[\d.]+\*[\d.]+\)\*Math\.exp\(-\.5\*\(\(\(\w+-([\d.]+)\)\/([\d.]+)\)\*\*2\+\(\(\w+-([\d.]+)\)\/([\d.]+)\)\*\*2\)\)/g;
  const components = [...body.matchAll(gaussian2d)].map(match => match.slice(1).map(Number));
  if (controls.length === 2 && components.length && components.length <= 6 && template.includes('对数似然分数') &&
      components.every(([weight, x, sx, y, sy]) => [weight, x, sx, y, sy].every(Number.isFinite) && weight > 0 && sx > 0 && sy > 0)) {
    const examples = [...template.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"[^>]*\/>\s*<text\b[^>]*>([A-Z])<\/text>/g)]
      .map(([, cx, cy, label]) => ({cx: Number(cx), cy: Number(cy), label}))
      .filter(({cx, cy}) => Number.isFinite(cx) && Number.isFinite(cy) && cx <= 340 && cy <= 265);
    return {controls, threshold, components, examples};
  }
  return null;
}

function likelihoodPosition(model, x, y = 0) {
  const [first, second] = model.controls;
  const px = (model.components ? 38 : 22) + ((x - first.min) / (first.max - first.min)) * (model.components ? 270 : 300);
  const py = second ? 228 - (y - second.min) / (second.max - second.min) * 207 :
    140 - 120 * Math.exp(-.5 * (x - model.mean) ** 2);
  return [px, py].map(value => value.toFixed(2));
}

function likelihoodPlot(model) {
  const {controls, components} = model;
  const [first] = controls;
  if (!components) {
    const path = Array.from({length: 201}, (_, i) =>
      likelihoodPosition(model, first.min + (first.max - first.min) * i / 200).join(',')
    ).join(' ');
    const labels = [first.min, model.mean, first.max].map(value =>
      `<text x="${likelihoodPosition(model, value)[0]}" y="156" text-anchor="middle">${value}</text>`
    ).join('');
    return `<svg class="component-diagram gmm-diagram" viewBox="0 0 340 168" role="img" aria-label="真实图像特征的似然曲线"><path d="M22 10V140H322" fill="none" stroke="currentColor" opacity=".4"/><polyline points="${path}" fill="none" stroke="#3984cd" stroke-width="2.5"/><g font-size="10" fill="currentColor">${labels}</g><line y2="140" stroke="currentColor" stroke-dasharray="4 3"/><circle r="5"/></svg>`;
  }
  const second = controls[1];
  const marks = [2, 4, 6, 8].map(value => {
    const [x, y] = likelihoodPosition(model, value, value);
    const xTick = value >= first.min && value <= first.max ?
      `<path d="M${x} 12V228" opacity=".08" stroke="currentColor"/><text x="${x}" y="243" text-anchor="middle">${value}</text>` : '';
    const yTick = value >= second.min && value <= second.max ?
      `<path d="M38 ${y}H320" opacity=".08" stroke="currentColor"/><text x="30" y="${Number(y) + 4}" text-anchor="end">${value}</text>` : '';
    return xTick + yTick;
  }).join('');
  const clusters = components.map(([, x, sx, y, sy]) => {
    const [cx, cy] = likelihoodPosition(model, x, y);
    return [3, 2, 1].map(r => `<ellipse cx="${cx}" cy="${cy}" rx="${(270 * sx * r / (first.max - first.min)).toFixed(2)}" ry="${(207 * sy * r / (second.max - second.min)).toFixed(2)}" fill="#3984cd" fill-opacity=".07" stroke="#3984cd" stroke-opacity=".55"/>`).join('');
  }).join('');
  const examples = model.examples.map(({cx, cy, label}) =>
    `<circle cx="${cx}" cy="${cy}" r="5" fill="#168558"/><text x="${cx + 7}" y="${cy - 6}" fill="currentColor">${label}</text>`
  ).join('');
  return `<svg class="component-diagram gmm-diagram" viewBox="0 0 340 265" role="img" aria-label="真实图像特征分布与待检测图像 C"><g fill="currentColor" font-size="10">${marks}</g><path d="M38 12V228H320" stroke="currentColor" fill="none"/>${clusters}<g font-size="12">${examples}<text x="175" y="259" text-anchor="middle" fill="currentColor">特征 f₁</text><text x="12" y="16" fill="currentColor">f₂</text></g><circle class="likelihood-point" r="6" stroke="white"/><text class="likelihood-point-label" font-size="12" font-weight="bold">C</text></svg>`;
}

function renderLikelihoodDemo(title, model, caption) {
  const sliders = model.controls.map(({label, min, max, step, value}) =>
    `<label><span class="pixel-calculator-label">${escapeHTML(label)} <strong data-likelihood="position">${value.toFixed(1)}</strong></span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
  ).join('');
  const density = model.components ? '' : '<div><dt>似然值</dt><dd data-likelihood="density"></dd></div>';
  return `<section class="component-box pixel-calculator likelihood-demo" data-likelihood-model="${escapeHTML(JSON.stringify(model))}"><strong>${escapeHTML(title)}</strong>${likelihoodPlot(model)}<div class="likelihood-sliders">${sliders}</div><dl class="gmm-results">${density}<div><dt>对数似然${model.components ? '分数' : '值'}</dt><dd data-likelihood="score"></dd></div><div><dt>示例检测结果（阈值 ${model.threshold}）</dt><dd data-likelihood="result"></dd></div></dl><div class="component-caption"><p>${escapeHTML(caption)}</p></div></section>`;
}

function bindLikelihoodDemos(root) {
  root.querySelectorAll('.likelihood-demo').forEach(demo => {
    const model = JSON.parse(demo.dataset.likelihoodModel);
    const sliders = [...demo.querySelectorAll('input')];
    const positions = demo.querySelectorAll('[data-likelihood="position"]');
    const scoreOutput = demo.querySelector('[data-likelihood="score"]');
    const densityOutput = demo.querySelector('[data-likelihood="density"]');
    const resultOutput = demo.querySelector('[data-likelihood="result"]');
    const point = demo.querySelector('.likelihood-point') || demo.querySelector('circle');
    const label = demo.querySelector('.likelihood-point-label');
    const line = demo.querySelector('line');
    const update = () => {
      const [x, y] = sliders.map((slider, i) => {
        positions[i].textContent = slider.valueAsNumber.toFixed(1);
        return slider.valueAsNumber;
      });
      const density = model.components ? model.components.reduce((sum, [weight, mx, sx, my, sy]) =>
        sum + weight / (2 * Math.PI * sx * sy) * Math.exp(-.5 * (((x - mx) / sx) ** 2 + ((y - my) / sy) ** 2)), 0) :
        Math.exp(-.5 * (x - model.mean) ** 2) / Math.sqrt(2 * Math.PI);
      const score = Math.log(density);
      const isReal = score >= model.threshold;
      const color = isReal ? '#168558' : '#dc2626';
      if (densityOutput) densityOutput.textContent = density.toFixed(7);
      scoreOutput.textContent = score.toFixed(model.components ? 2 : 3);
      resultOutput.textContent = isReal ? '真实图像' : 'AI 生成图像';
      resultOutput.classList.toggle('gmm-anomaly', !isReal);
      const [px, py] = likelihoodPosition(model, x, y);
      point.setAttribute('cx', px);
      point.setAttribute('cy', py);
      point.setAttribute('fill', color);
      if (line) {
        line.setAttribute('x1', px);
        line.setAttribute('x2', px);
        line.setAttribute('y1', py);
      }
      if (label) {
        label.setAttribute('x', Number(px) - 9);
        label.setAttribute('y', Number(py) - 10);
        label.setAttribute('fill', color);
      }
    };
    sliders.forEach(slider => slider.addEventListener('input', update));
    update();
  });
}

function renderContrastiveLoss(template, declarations) {
  if (!template.includes('CMCL 损失')) return '';
  const formula = declarations.replace(/\s+/g, '').match(/=1\/\(1\+([1-9]\d*)\*Math\.exp\(\((\w+)-(\w+)\)\/(\w+)\)\)\}/);
  if (!formula) return '';
  const [, count, negative, positive, temperature] = formula;
  const sliders = readSliderControls(template, declarations);
  if (!sliders || sliders.length !== 3 || new Set([positive, negative, temperature]).size !== 3) return '';
  const controls = [positive, negative, temperature].map(key => sliders.find(control => control.key === key));
  if (controls.some(control => !control) || controls[2].min <= 0 || !Number.isSafeInteger(Number(count))) return '';
  const caption = template.match(/<caption>([^<]+)<\/caption>/)?.[1];
  const fields = controls.map(({label, min, max, step, value}) =>
    `<label><span class="pixel-calculator-label">${escapeHTML(label)} <strong></strong></span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`
  ).join('');
  return `<section class="component-box pixel-calculator contrastive-loss" data-negative-count="${count}">${caption ? `<p class="component-caption">${escapeHTML(caption)}</p>` : ''}<div class="likelihood-sliders">${fields}</div><dl class="gmm-results" aria-live="polite"><div><dt>正样本指数项占比</dt><dd class="contrastive-probability"></dd></div><div><dt>CMCL 损失</dt><dd class="contrastive-score"></dd></div></dl><div class="contrastive-bar" aria-hidden="true"><span></span></div><div class="pixel-calculator-scale"><span>正样本贡献</span><span>负样本贡献</span></div><button type="button" class="dialog-cancel contrastive-reset">重置参数</button></section>`;
}

function bindContrastiveLossDemos(root) {
  root.querySelectorAll('.contrastive-loss').forEach(demo => {
    const sliders = [...demo.querySelectorAll('input')];
    const values = demo.querySelectorAll('.pixel-calculator-label strong');
    const probability = demo.querySelector('.contrastive-probability');
    const score = demo.querySelector('.contrastive-score');
    const bar = demo.querySelector('.contrastive-bar span');
    const update = () => {
      const [pos, neg, temp] = sliders.map((slider, index) => {
        values[index].textContent = slider.valueAsNumber.toFixed(2);
        return slider.valueAsNumber;
      });
      const difference = Math.log(Number(demo.dataset.negativeCount)) + (neg - pos) / temp;
      const loss = Math.max(0, difference) + Math.log1p(Math.exp(-Math.abs(difference)));
      const share = Math.exp(-loss) * 100;
      probability.textContent = `${share.toFixed(2)}%`;
      score.textContent = loss.toFixed(4);
      bar.style.width = `${share}%`;
    };
    sliders.forEach(slider => slider.addEventListener('input', update));
    demo.querySelector('.contrastive-reset').addEventListener('click', () => {
      sliders.forEach(slider => { slider.value = slider.defaultValue; });
      update();
    });
    update();
  });
}

function renderMarkdown(source) {
  const contrastiveCards = /((?:^[ \t]*\{@body[^\r\n]*\}[ \t]*\r?\n)+)\s*<card\b[^>]*>((?:(?!<\/card>)[\s\S])*)<\/card>/gm;
  for (const match of source.matchAll(contrastiveCards)) {
    const demo = renderContrastiveLoss(match[2], match[1]);
    if (demo) return renderMarkdown(source.slice(0, match.index)) + demo + renderMarkdown(source.slice(match.index + match[0].length));
  }
  const likelihoods = /((?:^[ \t]*\{@body[^\r\n]*\}\s*)+)<card\b[^>]*>\s*<title\b[^>]*>([^<]+)<\/title>((?:(?!<\/card>)[\s\S])*?)<caption>([^<]+)<\/caption>\s*<\/card>/gm;
  for (const match of source.matchAll(likelihoods)) {
    const model = readLikelihoodModel(match[3], match[1]);
    if (model) return renderMarkdown(source.slice(0, match.index)) + renderLikelihoodDemo(match[2], model, match[4]) +
      renderMarkdown(source.slice(match.index + match[0].length));
  }
  const classification = source.match(/<card\b[^>]*>\s*<title\b[^>]*>([^<]+)<\/title>\s*\{#each \[([\d., \t]+)\] as p,i\}((?:(?!<\/card>)[\s\S])*?)\{\/each\}((?:(?!<\/card>)[\s\S])*?)<\/card>/);
  if (classification && classification[3].includes('Math.round(p*100)') &&
      classification[3].includes('真实类别') && classification[3].includes('预测类别')) {
    const chart = renderClassProbabilities(classification[2], classification[3]);
    if (chart) return renderMarkdown(source.slice(0, classification.index)) +
      `<div class="component-box"><strong>${escapeHTML(classification[1])}</strong>${chart}${renderMarkdown(classification[4])}</div>` +
      renderMarkdown(source.slice(classification.index + classification[0].length));
  }
  const gmm = source.match(/\{@body const \[pos,setPos\]=DIL\.useState\((\d{1,3})\)\}\s*\{@body const mix=[^\r\n]*\}\s*\{@body const px=[^\r\n]*\}\s*\{@body const py=[^\r\n]*\}\s*<card\b[^>]*>\s*<title\b[^>]*>GMM 异常检测原理<\/title>(?:(?!<\/card>)[\s\S])*?<caption>(交互式原理示例，[^<]+)<\/caption>\s*<\/card>/);
  if (gmm && Number(gmm[1]) <= 100 && gmm[0].includes('[[27,9,.48],[52,8,.32],[70,6,.20]]') &&
      gmm[0].includes('mix(pos)>=.09') && gmm[0].includes('<slider min={0} max={100} step={1} value={pos}')) {
    return renderMarkdown(source.slice(0, gmm.index)) + renderGmmDemo(Number(gmm[1]), gmm[2]) +
      renderMarkdown(source.slice(gmm.index + gmm[0].length));
  }
  const moduleBars = source.match(/<box\b[^>]*>\s*\{#each \[([^\r\n]+)\] as item,i\}\s*<box gap=\{1\}>\s*<row>\s*<text weight=\{i===0\?"medium":"normal"\}>\{item\.name\}<\/text>\s*<spacer\/>\s*\*\*\{item\.v\.toFixed\(1\)\}%\*\*(?:(?!\{\/each\})[\s\S])*?\{\/each\}\s*<\/box>/);
  if (moduleBars && moduleBars[0].includes('width={`${item.v}%`}')) {
    const chart = renderMetricCard('', moduleBars[1]);
    if (chart) return renderMarkdown(source.slice(0, moduleBars.index)) + chart +
      renderMarkdown(source.slice(moduleBars.index + moduleBars[0].length));
  }
  const numberedPatches = source.match(/<box\b[^>]*>\s*\{#each \[((?:\{n:\d+,v:\d+\},\s*){5}\{n:\d+,v:\d+\})\] as item\}\s*<row\b[^>]*>(?:(?!\{\/each\})[\s\S])*?\{\/each\}\s*<caption>(假设 Patch \d+ 的梯度得分最高，[^<]+)<\/caption>\s*<\/box>/);
  if (numberedPatches && numberedPatches[0].includes('${item.n}') && numberedPatches[0].includes('${item.v/')) {
    const items = [...numberedPatches[1].matchAll(/\{n:(\d+),v:(\d+)\}/g)].map(([, index, value]) => ({index: Number(index), value: Number(value)}));
    const chart = renderPatchScores(items, numberedPatches[2]);
    if (chart) return renderMarkdown(source.slice(0, numberedPatches.index)) + chart +
      renderMarkdown(source.slice(numberedPatches.index + numberedPatches[0].length));
  }
  const lowBits = source.match(/\{@body const \[pixel,setPixel\]=DIL\.useState\((\d{1,3})\)\}\s*\{@body const bits=Array\.from[^\r\n]*\}\s*<card\b[^>]*>\s*<title\b[^>]*>([^<]+)<\/title>(?:(?!<\/card>)[\s\S])*?<caption>(拖动滑块观察变化。[^<]+)<\/caption>\s*<\/card>/);
  if (lowBits && Number(lowBits[1]) <= 255 && lowBits[0].includes('pixel%8===0?0:255') &&
      lowBits[0].includes('Math.round((pixel%8)*255/7)')) {
    return renderMarkdown(source.slice(0, lowBits.index)) + renderLowBitDemo(lowBits[2], Number(lowBits[1]), lowBits[3]) +
      renderMarkdown(source.slice(lowBits.index + lowBits[0].length));
  }
  const gradient = source.match(/<grid columns=\{2\} gap=\{3\}>\s*\{#each \[([^\r\n]+)\] as item\}\s*<grid-item>(?:(?!<\/grid>)[\s\S])*?<\/grid-item>\s*\{\/each\}\s*<\/grid>/);
  if (gradient && gradient[0].includes('item.a as v,i') && gradient[0].includes('item.dir==="h"')) {
    const chart = renderGradientKernels(gradient[1]);
    if (chart) return renderMarkdown(source.slice(0, gradient.index)) + chart +
      renderMarkdown(source.slice(gradient.index + gradient[0].length));
  }
  const patches = source.match(/<card\b[^>]*>\s*\{#each \[(\d+(?:,\d+){5})\] as v,i\}(?:(?!<\/card>)[\s\S])*?\{\/each\}\s*<caption>(示例数据：最终选择 Patch [^<]+)<\/caption>\s*<\/card>/);
  if (patches && patches[0].includes('check-circle-filled')) {
    const items = patches[1].split(',').map((value, i) => ({index: i + 1, value: Number(value)}));
    const chart = renderPatchScores(items, patches[2]);
    if (chart) return renderMarkdown(source.slice(0, patches.index)) + chart +
      renderMarkdown(source.slice(patches.index + patches[0].length));
  }
  const bitPlane = source.match(/<card\b[^>]*>(?:(?!<\/card>)[\s\S])*?<grid columns=\{8\} gap=\{1\}>\s*\{#each \[([01](?:,\s*[01]){7})\] as b,i\}(?:(?!<\/card>)[\s\S])*?<\/card>/);
  if (bitPlane && bitPlane[0].includes('{2**(7-i)}') && bitPlane[0].includes('低三位贡献（LOTA 提取）')) {
    return renderMarkdown(source.slice(0, bitPlane.index)) + renderBitPlaneCard(bitPlane[1].split(',').map(bit => bit.trim())) +
      renderMarkdown(source.slice(bitPlane.index + bitPlane[0].length));
  }
  const random = source.match(/<card\b[^>]*>\s*\{#each \[([^\r\n]+)\] as d\}\s*<text weight="medium">\{d\.name\}<\/text>(?:(?!<\/card>)[\s\S])*?\{\/each\}\s*<\/card>/);
  if (random && random[0].includes('47.5-v*36') && random[0].includes('{100+i}') &&
      random[0].includes('连续多个像素恰好保持平滑的概率较低')) {
    const charts = renderRandomExamples(random[1]);
    if (charts) return renderMarkdown(source.slice(0, random.index)) + charts +
      renderMarkdown(source.slice(random.index + random[0].length));
  }
  const probability = source.match(/<card\b[^>]*>\s*(<row align="center">\s*<box background="#D99B50" size="10px"(?:(?!<\/card>)[\s\S])*?)<row gap=\{0\} height="24px" radius="md" clip>\s*<box background="#D99B50" width="[\d.]+%"\/>\s*<box background="#548BBF" width="[\d.]+%"\/>\s*<\/row>\s*<caption>([^<]+)<\/caption>\s*<\/card>/);
  if (probability) {
    const chart = renderProbabilityCard(probability[1], probability[2]);
    if (chart) return renderMarkdown(source.slice(0, probability.index)) + chart +
      renderMarkdown(source.slice(probability.index + probability[0].length));
  }
  const swatches = source.match(/<box\b[^>]*>\s*\*\*映射前\*\*\s*<row\b[^>]*>\s*\{#each \[([-\d., \t]+)\] as v\}\s*<box\b[^>]*\/\s*>\s*\{\/each\}\s*<\/row>\s*<caption>([^<]+)<\/caption>\s*<divider\b[^>]*\/>\s*\*\*映射后\*\*\s*<row\b[^>]*>\s*\{#each \[([-\d., \t]+)\] as v\}\s*<box\b[^>]*\/\s*>\s*\{\/each\}\s*<\/row>\s*<caption>([^<]+)<\/caption>\s*<\/box>/);
  if (swatches && swatches[0].includes('rgb(${v},${v},${v})') &&
      swatches[0].includes('Math.round((v+1.28)/2.56*255)')) {
    const before = renderPixelSwatches(swatches[1], swatches[2], false);
    const after = renderPixelSwatches(swatches[3], swatches[4], true);
    if (before && after) return renderMarkdown(source.slice(0, swatches.index)) +
      `<figure class="component-box pixel-swatches-card">${before}<hr class="component-divider">${after}</figure>` +
      renderMarkdown(source.slice(swatches.index + swatches[0].length));
  }
  const calculator = source.match(/\{@body const \[v,setV\]=DIL\.useState\((\d{1,3})\)\}\s*\{@body const r=Math\.round\(v\/256\*100\)\/100\}\s*\{@body const q=r\*256\}\s*<card\b[^>]*>(?:(?!<\/card>)[\s\S])*?<\/svg>\s*<caption>([^<]+)<\/caption>\s*<\/card>/);
  if (calculator && Number(calculator[1]) <= 255 &&
      calculator[0].includes('<slider min={0} max={255} step={1} value={v}')) {
    return renderMarkdown(source.slice(0, calculator.index)) +
      renderPixelCalculator(Number(calculator[1]), calculator[2]) +
      renderMarkdown(source.slice(calculator.index + calculator[0].length));
  }
  const spatial = source.match(/<grid\b[^>]*>\s*\{#each \["原始图像","像素级映射","随机打乱像素"\] as name,n\}(?:(?!<\/grid>)[\s\S])*?<\/grid-item>\s*\{\/each\}\s*<\/grid>/);
  if (spatial && spatial[0].includes('Math.sin(i*18.39)')) {
    return renderMarkdown(source.slice(0, spatial.index)) + renderSpatialExample() +
      renderMarkdown(source.slice(spatial.index + spatial[0].length));
  }
  const ratings = /<box\b[^>]*>\s*\{#each \[([^\r\n]+)\] as d\}\s*<row\b[^>]*>(?:(?!\{\/each\}\s*<\/box>)[\s\S])*?<caption>\{d\.v\}\/5<\/caption>\s*<\/row>\s*\{\/each\}\s*<\/box>/g;
  for (const match of source.matchAll(ratings)) {
    if (!match[0].includes('Array.from({length:5})')) continue;
    const chart = renderRatingCard(match[1]);
    if (chart) return renderMarkdown(source.slice(0, match.index)) + chart +
      renderMarkdown(source.slice(match.index + match[0].length));
  }
  const metrics = /<card\b[^>]*>\s*(?:<title\b[^>]*>([^<]+)<\/title>\s*)?(?:<caption>([^<]+)<\/caption>\s*)?\{#each \[([^\r\n]+)\] as (\w+)\}(?:(?!<\/card>)[\s\S])*?\{\/each\}\s*<\/card>/g;
  for (const match of source.matchAll(metrics)) {
    const precision = match[0].match(new RegExp(match[4] + '\\.v\\.toFixed\\(([12])\\)'))?.[1];
    if ((!match[1] && !match[2]) || !precision || !match[0].includes('width=')) continue;
    const chart = renderMetricCard(match[1] || match[2], match[3], Number(precision), match[1] ? match[2] : '', !match[1]);
    if (chart) return renderMarkdown(source.slice(0, match.index)) + chart +
      renderMarkdown(source.slice(match.index + match[0].length));
  }
  const artifactExample = renderArtifactExample(source);
  if (artifactExample) {
    return renderMarkdown(source.slice(0, artifactExample.start)) + artifactExample.html +
      renderMarkdown(source.slice(artifactExample.end));
  }
  const focusSurvey = source.match(/\{@body const \[choice,setChoice\]\s*=\s*DIL\.useState\("([ABC])"\)\}\s*<box\b[^>]*>\s*<radio-group\b[^>]*value=\{choice\}[^>]*>([\s\S]*?)<\/radio-group>\s*<button\b[^\r\n]*>确定研究侧重点<\/button>\s*<\/box>/);
  if (focusSurvey) {
    const rendered = renderFocusSurvey(focusSurvey[2], focusSurvey[1]);
    if (rendered) return renderMarkdown(source.slice(0, focusSurvey.index)) + rendered +
      renderMarkdown(source.slice(focusSurvey.index + focusSurvey[0].length));
  }
  const checklistPattern = /<box\b[^>]*>\s*\*\*([^*\r\n]+)\*\*\s*\{@body const (week\d+)\s*=\s*(\[[^\r\n]*\])\}\s*\{@body const \[done\d+,setDone\d+\]\s*=\s*DIL\.useState\(\[\]\)\}[\s\S]*?\{#each \2 as task,i\}\s*<checkbox[^\r\n]*\{task\}<\/checkbox>\s*\{\/each\}\s*<\/box>/g;
  for (const checklist of source.matchAll(checklistPattern)) {
    const rendered = renderChecklist(checklist[1], checklist[3]);
    if (rendered) return renderMarkdown(source.slice(0, checklist.index)) + rendered +
      renderMarkdown(source.slice(checklist.index + checklist[0].length));
  }
  const surveyStart = source.indexOf('{@body const [track,setTrack]');
  if (surveyStart >= 0) {
    const surveyEnd = source.indexOf('</box>', surveyStart);
    if (surveyEnd >= 0) {
      const survey = renderSurvey(source.slice(surveyStart, surveyEnd + 6));
      if (survey) return renderMarkdown(source.slice(0, surveyStart)) + survey + renderMarkdown(source.slice(surveyEnd + 6));
    }
  }
  const ranking = source.match(/<box\b[^>]*>\s*\{#each \[[\s\S]*?\{\/each\}\s*<\/box>/);
  if (ranking) {
    const rendered = renderRanking(ranking[0]);
    if (rendered) return renderMarkdown(source.slice(0, ranking.index)) + rendered + renderMarkdown(source.slice(ranking.index + ranking[0].length));
  }
  const filterStart = source.indexOf('{@body const tags=');
  if (filterStart >= 0) {
    const filterEnd = source.indexOf('\n## ', filterStart);
    const section = source.slice(filterStart, filterEnd < 0 ? undefined : filterEnd);
    const filter = renderPaperFilter(section);
    if (filter) return renderMarkdown(source.slice(0, filterStart)) + filter +
      (filterEnd < 0 ? '' : renderMarkdown(source.slice(filterEnd)));
  }
  const tags = /^[ \t]{0,3}(`{3,}|~{3,})[^\r\n]*\r?\n[\s\S]*?^[ \t]{0,3}\1[ \t]*(?=\r?$)|<row gap=\{1\}>\s*\{#each \[(?<pixelNumbers>-?\d{1,6}(?:,\s*-?\d{1,6}){1,15})\] as v\}\s*<box flex=\{1\} background="surface-secondary"[^>]*>\s*(?:\*\*\{v\}\*\*|<title\b[^>]*>\{v\}<\/title>)\s*<\/box>\s*\{\/each\}\s*<\/row>|<row justify="center" gap=\{1\}>\s*\{#each \[(?<featureValues>0\.\d(?:,\s*0\.\d){11})\] as v\}\s*<box width="14px" height="25px" radius="sm" background=\{\x60rgba\(65,130,190,\$\{v\}\)\x60\}\/>\s*\{\/each\}\s*<\/row>|(?<reconstructionLabels><grid columns=\{3\} gap=\{1\}>\s*\{#each \["重建图像 1","重建图像 2","重建图像 3"\] as s\}<grid-item><text size="xs" textAlign="center">\{s\}<\/text><\/grid-item>\{\/each\}\s*<\/grid>)|<svg\b[^>]*>[\s\S]*?<\/svg\s*>|<\/?(?:box|card|grid|grid-item|row|text|list|list-item|CodeBlock|WritingBlock|badge|title|caption|divider|icon|Chart|Cite|AsyncImage)\b[^>]*>/gim;
  const templateTags = /(?<templateEach>\{#each[ \t]+[^\r\n]*?[ \t]+as[ \t]+\w+(?:,\s*\w+)?\})|(?<templateIf>\{#if[ \t]+[^\r\n}]+\})|(?:\{@body[^\r\n]*\}\s*)+<card\b[^>]*>\s*<title\b[^>]*>(?<sliderFallbackTitle>[^<]+)<\/title>(?:(?!<\/card>)[\s\S])*?<slider\b(?:(?!<\/card>)[\s\S])*?<\/card>/;
  const tokens = new RegExp(tags.source + '|' + templateTags.source, tags.flags);
  const icons = {'arrow-down': '↓', image: '▧', waves: '≋', camera: '▣'};
  const stack = [];
  let html = '';
  let offset = 0;
  let match;
  while ((match = tokens.exec(source))) {
    const raw = match[0];
    if (match[1]) continue;
    const name = raw.match(/^<\/?([\w-]+)/)?.[1].toLowerCase();
    if (stack[stack.length - 1] === 'codeblock' && !/^<\/codeblock\s*>$/i.test(raw)) continue;
    // Let Markdown parse a pipe-delimited table row as a unit.
    if (name === 'badge' || name === 'text') {
      const lineStart = source.lastIndexOf('\n', match.index - 1) + 1;
      const lineEnd = source.indexOf('\n', match.index);
      const line = source.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim();
      if (line.startsWith('|') && line.endsWith('|')) continue;
    }
    if (match.index > offset && source.slice(offset, match.index).trim()) html += stack[stack.length - 1] === 'codeblock' ? escapeHTML(source.slice(offset, match.index).replace(/^\n|\n$/g, '')) : stack.length ? renderComponentText(source.slice(offset, match.index)) : renderPlainMarkdown(source.slice(offset, match.index));
    if (match.groups.templateEach || match.groups.templateIf) {
      const boundary = findTemplateEnd(source, tokens.lastIndex, match.groups.templateEach ? 'each' : 'if');
      if (boundary) {
        html += match.groups.templateEach ? renderStaticLoop(raw, source.slice(tokens.lastIndex, boundary.start)) :
          '<p class="template-note">此条件组件暂无法显示。</p>';
        offset = tokens.lastIndex = boundary.end;
        continue;
      }
    } else if (match.groups.sliderFallbackTitle) {
      const captions = [...raw.matchAll(/<caption>([^<{}]+)<\/caption>/g)];
      const summary = captions.at(-1)?.[1]?.trim();
      html += `<div class="component-box"><strong>${escapeHTML(match.groups.sliderFallbackTitle.trim())}</strong><p class="template-note">此交互组件暂无法运行。</p>${summary ? `<p>${escapeHTML(summary)}</p>` : ''}</div>`;
    } else if (match.groups.pixelNumbers) {
      html += renderNumberSequence(match.groups.pixelNumbers, raw);
    } else if (match.groups.featureValues) {
      html += renderFeatureVector(match.groups.featureValues);
    } else if (match.groups.reconstructionLabels) {
      if (!/viewBox="0 0 340 240"/.test(source.slice(0, match.index).split('<svg').pop())) {
        html += '<p class="component-caption">重建图像 1 · 重建图像 2 · 重建图像 3</p>';
      }
    } else if (raw.startsWith('</')) {
      if (stack[stack.length - 1] === name) { stack.pop(); html += name === 'codeblock' ? '</code></pre>' : name === 'list' ? '</ol>' : name === 'list-item' ? '</li>' : '</div>'; }
    } else if (name === 'svg') {
      html += renderSharedDiagram(raw) || '<div class="component-caption">此示意图暂无法显示</div>';
    } else if (name === 'chart') {
      html += renderChart(raw);
    } else if (name === 'cite') {
      // Citation targets in shared content are internal IDs, not public links.
    } else if (name === 'asyncimage') {
      if (/\bgroup=/.test(raw)) html += '<span class="template-note">原分享未提供图片文件</span>';
    } else if (name === 'icon') {
      const icon = raw.match(/\bname="([\w-]+)"/)?.[1];
      html += `<span class="component-icon" aria-hidden="true">${icons[icon] || '•'}</span>`;
    } else if (name === 'divider') {
      html += '<hr class="component-divider">';
    } else if (name === 'list') {
      html += /\bmarker="number"/.test(raw) ? '<ol class="component-list">' : '<ul class="component-list">';
      stack.push(name);
    } else if (name === 'list-item') {
      html += '<li class="component-list-item">';
      stack.push(name);
    } else if (name === 'codeblock') {
      html += '<pre class="component-codeblock"><code>';
      stack.push(name);
    } else {
      const classes = [`component-${name}`];
      if (name === 'card') classes.push('component-box');
      const columns = name === 'grid' ? raw.match(/\bcolumns=\{([1-4])\}/)?.[1] : null;
      if (/\b(?:align|justify)="center"/.test(raw)) classes.push('component-center');
      if (/\bbackground="surface-secondary"/.test(raw)) classes.push('component-muted');
      if (/\bbackground="rgba\(42,110,190/.test(raw)) classes.push('component-blue');
      if (name === 'box' && /\bbackground="#E5EEF9"/i.test(raw)) classes.push('component-mapping-fixed');
      if (name === 'box' && /\bbackground="#FCEBD8"/i.test(raw)) classes.push('component-mapping-random');
      if (name === 'text' && /\bsize="xs"/.test(raw)) classes.push('component-small');
      if (name === 'text' && /\bcolor="secondary"/.test(raw)) classes.push('component-secondary');
      if (name === 'badge' && /\bcolor="success"/.test(raw)) classes.push('component-success');
      html += `<div class="${classes.join(' ')}"${columns ? ` style="--component-columns:${columns}"` : ''}>`;
      if (/\/\s*>$/.test(raw)) html += '</div>';
      else stack.push(name);
    }
    offset = match.index + raw.length;
  }
  if (offset < source.length && source.slice(offset).trim()) html += stack[stack.length - 1] === 'codeblock' ? escapeHTML(source.slice(offset).replace(/^\n|\n$/g, '')) : stack.length ? renderComponentText(source.slice(offset)) : renderPlainMarkdown(source.slice(offset));
  while (stack.length) { const name = stack.pop(); html += name === 'codeblock' ? '</code></pre>' : name === 'list' ? '</ol>' : name === 'list-item' ? '</li>' : '</div>'; }
  return html;
}

const numberedSection = /^[一二三四五六七八九十百]+、\s*\S/;

function renderWordAnswer(text) {
  const html = [];
  let paragraph = [];
  for (const line of text.split('\n')) {
    if (numberedSection.test(line.trim())) {
      if (paragraph.length) html.push('<p>' + paragraph.join('<br>') + '</p>');
      html.push('<h2 class="word-section-heading">' + escapeHTML(line.trim()) + '</h2>');
      paragraph = [];
    } else {
      paragraph.push(escapeHTML(line));
    }
  }
  if (paragraph.length) html.push('<p>' + paragraph.join('<br>') + '</p>');
  return html.join('');
}

function renderBlocks(blocks, label, markdown = false, side = '') {
  return blocks.map((block, index) => block.type === 'image'
    ? `<div class="image-wrap"><img src="${block.value}" alt="${label}中的图片" tabindex="0"></div><div class="image-caption">${markdown ? '分享链接图片' : 'Word 文档内嵌图片'} · 点击查看大图</div>`
    : block.type === 'attachment'
      ? `<div class="attachment"><span class="attachment-icon" aria-hidden="true">DOC</span><span><b>${escapeHTML(block.value)}</b><small>${block.size ? `${Math.ceil(block.size / 1024)} KB · ` : ''}上传文件</small></span>${block.preview !== undefined ? `<button class="attachment-preview" type="button" data-side="${side}" data-index="${index}">查看</button>` : ''}${block.data ? `<button class="attachment-download" type="button" data-side="${side}" data-index="${index}">下载</button>` : ''}<a href="${escapeHTML(block.url)}" target="_blank" rel="noopener noreferrer">原分享页 ↗</a></div>`
    : block.type === 'missing-image'
      ? `<div class="missing-image">这张图片暂时无法从 ChatGPT 分享链接读取。<a href="${escapeHTML(block.value)}" target="_blank" rel="noopener noreferrer">在原分享页查看图片 ↗</a>${window.AndroidBridge ? `<button type="button" class="fill-image" data-side="${side}" data-index="${index}">从手机选择图片补全</button>` : ''}</div>`
    : markdown ? `<div class="markdown">${renderMarkdown(block.value)}</div>`
      : side === 'answer' ? renderWordAnswer(block.value)
        : `<p>${escapeHTML(block.value).replaceAll('\n', '<br>')}</p>`).join('') || '<p class="empty">没有文字或图片</p>';
}

let expandedTurn = null;

function answerSections() {
  const headings = [...$('answer').querySelectorAll(':is(.markdown,.component-writingblock) > :is(h1,h2,h3,h4,h5,h6), .word-section-heading')];
  const numbered = headings.filter(heading => numberedSection.test(heading.textContent.trim()));
  const candidates = numbered.length ? numbered : headings;
  const level = Math.min(...candidates.map(heading => Number(heading.tagName[1])));
  return candidates.filter(heading => Number(heading.tagName[1]) === level);
}

function turnSummary(blocks, markdown) {
  const text = textOf(blocks).trim();
  if (!markdown) return text.slice(0, 27);

  const preview = document.createElement('template');
  const source = text.slice(0, 512).replace(/([^\s\n][ \t]+)#{2,6}[ \t]+(?=\S)/g, '$1');
  preview.innerHTML = marked.parse(source);
  return preview.content.textContent.replace(/\s+/g, ' ').trim().slice(0, 27);
}

function searchPattern(query) {
  const spelling = query.split(/\s+/).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(spelling.join('\\s+'), 'giu');
}

function highlightSearchSnippet(text, query) {
  if (!query) return escapeHTML(text);
  let html = '';
  let end = 0;
  for (const match of text.matchAll(searchPattern(query))) {
    html += escapeHTML(text.slice(end, match.index)) + '<mark>' + escapeHTML(match[0]) + '</mark>';
    end = match.index + match[0].length;
  }
  return html + escapeHTML(text.slice(end));
}

function readableSearchText(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (node.matches('.katex-mathml, svg, [hidden]')) return NodeFilter.FILTER_REJECT;
      return node.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    }
  });
  let text = '';
  let block;
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType !== Node.TEXT_NODE) { text += '\n'; continue; }
    const container = node.parentElement.closest('p, div, li, pre, td, th, h1, h2, h3, h4, h5, h6');
    if (block !== container && text) text += '\n';
    block = container;
    nodes.push({node, start: text.length, end: text.length + node.length});
    text += node.data;
  }
  return {text, nodes};
}

const searchTextCache = new WeakMap();

function searchableBlocks(blocks, doc, side) {
  if (!searchTextCache.has(blocks)) {
    const template = document.createElement('template');
    let text;
    try {
      template.innerHTML = renderBlocks(blocks.filter(block => block.type === 'text'), '', doc.type === 'link', side);
      text = readableSearchText(template.content).text;
    } catch (_) { text = textOf(blocks); }
    searchTextCache.set(blocks, text.trim().replace(/\s+/g, ' '));
  }
  return searchTextCache.get(blocks);
}

function highlightReadingSearch(query) {
  let hitOffset = 0;
  for (const root of [$('question'), $('answer')]) {
    for (const mark of root.querySelectorAll('mark[data-search-hit]')) {
      const parent = mark.parentNode;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    }
    if (!query) continue;
    const {text, nodes} = readableSearchText(root);
    const matches = [...text.matchAll(searchPattern(query))];
    let index = matches.length - 1;
    for (const {node, start, end} of nodes.reverse()) {
      while (index >= 0 && matches[index].index < end) {
        const match = matches[index];
        const matchEnd = match.index + match[0].length;
        if (matchEnd <= start) break;
        const range = document.createRange();
        range.setStart(node, Math.max(0, match.index - start));
        range.setEnd(node, Math.min(end, matchEnd) - start);
        const mark = document.createElement('mark');
        mark.dataset.searchHit = String(hitOffset + index);
        range.surroundContents(mark);
        if (match.index < start) break;
        index--;
      }
    }
    hitOffset += matches.length;
  }
  updateReadingHits();
}

let readingHit = -1;
let readingHits = [];

function updateReadingHits() {
  const marks = document.querySelectorAll('.main mark[data-search-hit]');
  readingHits = [...new Set([...marks].map(mark => mark.dataset.searchHit))];
  readingHit = -1;
  $('readingSearch').hidden = !readingHits.length;
  $('readingTools').classList.toggle('has-reading-hits', readingHits.length > 0);
  updateReadingHitControls();
}

function updateReadingHitControls() {
  $('readingHitCount').textContent = readingHit < 0 ? `共 ${readingHits.length} 处` : `${readingHit + 1} / ${readingHits.length}`;
  $('previousHit').disabled = readingHit <= 0;
  $('nextHit').disabled = readingHit >= readingHits.length - 1;
}

function jumpToReadingHit(index) {
  if (index < 0 || index >= readingHits.length) return;
  readingHit = index;
  const marks = [...document.querySelectorAll('.main mark[data-search-hit]')];
  for (const mark of marks) mark.classList.toggle('current-hit', mark.dataset.searchHit === readingHits[index]);
  scrollToReadingNode(marks.find(mark => mark.classList.contains('current-hit')));
  updateReadingHitControls();
}

function scrollToReadingNode(node) {
  const pane = document.querySelector('.main');
  pane.scrollTop += node.getBoundingClientRect().top - pane.getBoundingClientRect().top - $('readingTools').offsetHeight - 16;
}

function revealReadingSearch() {
  document.querySelector('.main').scrollTop = 0;
  jumpToReadingHit(0);
}

function renderWorkspaceSearch(query) {
  const results = [];
  docs.forEach((doc, docIndex) => {
    const title = doc.title || doc.filename;
    if (title.toLowerCase().includes(query) && doc.turns.length) {
      results.push({docIndex, title, index: 0, preview: '标题匹配 · 打开第 1 轮'});
    }
    doc.turns.forEach((turn, index) => {
      for (const [side, label] of [['question', '提问'], ['answer', '回答']]) {
        const text = searchableBlocks(turn[side], doc, side);
        const position = text.toLowerCase().indexOf(query);
        if (position < 0) continue;
        const start = Math.max(0, position - 18);
        const end = Math.min(text.length, position + Math.min(query.length, 40) + 28);
        const excerpt = `${start ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
        results.push({docIndex, title, index, preview: `${label} · ${excerpt}`});
        break;
      }
    });
  });
  $('count').textContent = `找到 ${results.length} 条结果`;
  const list = $('turns');
  const groups = new Map();
  for (const result of results) {
    if (!groups.has(result.docIndex)) groups.set(result.docIndex, []);
    groups.get(result.docIndex).push(result);
  }
  list.innerHTML = [...groups.values()].map(group => `
    <section class="search-group"><h3>${highlightSearchSnippet(group[0].title, query)}<small>${group.length} 条</small></h3>
    ${group.map(({docIndex, index, preview}) => `<button type="button" class="turn search-result" data-doc="${docIndex}" data-index="${index}"><b>第 ${index + 1} 轮</b><small>${highlightSearchSnippet(preview, query)}</small></button>`).join('')}</section>`
  ).join('') || '<div class="empty">全部对话中没有找到匹配内容</div>';
  list.querySelectorAll('.search-result').forEach(button => button.addEventListener('click', event => {
    activeDoc = Number(button.dataset.doc);
    selected = Number(button.dataset.index);
    docs[activeDoc].selected = selected;
    expandedTurn = null;
    const scrollTop = list.scrollTop;
    updateWorkspace();
    render();
    list.scrollTop = scrollTop;
    setMobileView('read');
    $('heading').tabIndex = -1;
    if (event.detail === 0) $('heading').focus({preventScroll: true});
    revealReadingSearch();
    savePosition();
  }));
}

function bookmarkLocation(index, sections, section) {
  const heading = sections[section]?.textContent.trim() || '';
  const occurrence = heading ? sections.slice(0, section).filter(item => item.textContent.trim() === heading).length : 0;
  return {turn: index, heading, occurrence};
}

function findBookmark(doc, location) {
  return doc.bookmarks?.find(item => item.turn === location.turn && item.heading === location.heading && item.occurrence === location.occurrence);
}

function bookmarkButton(doc, index, sections, section = -1) {
  const saved = findBookmark(doc, bookmarkLocation(index, sections, section));
  return `<button type="button" class="bookmark-target" data-bookmark-turn="${index}" data-bookmark-section="${section}" aria-pressed="${Boolean(saved)}" aria-label="${saved ? '编辑书签和笔记' : '添加书签和笔记'}" title="${saved ? '编辑书签和笔记' : '添加书签和笔记'}"></button>`;
}

function editBookmarkTarget(button) {
  const doc = docs[activeDoc];
  const location = bookmarkLocation(Number(button.dataset.bookmarkTurn), answerSections(), Number(button.dataset.bookmarkSection));
  openBookmarkEditor(doc, findBookmark(doc, location) || {...location, note: ''});
}

let readingSections = [];

function updateReadingTools(doc) {
  const sections = answerSections();
  readingSections = sections;
  $('readingTools').hidden = false;
  for (const [index, heading] of sections.entries()) {
    const button = heading.querySelector('.bookmark-target');
    const markup = bookmarkButton(doc, selected, sections, index);
    if (button) {
      const saved = Boolean(findBookmark(doc, bookmarkLocation(selected, sections, index)));
      const label = saved ? '编辑书签和笔记' : '添加书签和笔记';
      button.setAttribute('aria-pressed', String(saved));
      button.setAttribute('aria-label', label);
      button.title = label;
    } else heading.insertAdjacentHTML('beforeend', markup);
  }
  updateReadingSection();
}

function updateReadingSection() {
  if (!docs[activeDoc]) return;
  const pane = document.querySelector('.main');
  const top = pane.getBoundingClientRect().top + $('readingTools').offsetHeight + 24;
  let index = -1;
  if (pane.clientHeight) {
    for (const [position, heading] of readingSections.entries()) {
      if (heading.getBoundingClientRect().top > top) break;
      index = position;
    }
  }
  const section = readingSections[index]?.textContent.trim();
  $('readingLocation').textContent = `第 ${selected + 1} 轮${section ? ' · ' + section : ''}`;
  $('readingLocation').title = $('readingLocation').textContent;
  for (const button of document.querySelectorAll('[data-section], [data-reading-section]')) {
    const target = Number(button.dataset.section ?? button.dataset.readingSection);
    if (target === index) button.setAttribute('aria-current', 'location');
    else button.removeAttribute('aria-current');
  }
}

function revealSection(heading) {
  setMobileView('read');
  const pane = document.querySelector('.main');
  if (!heading) { pane.scrollTop = 0; updateReadingSection(); return; }
  heading.tabIndex = -1;
  heading.focus({preventScroll: true});
  scrollToReadingNode(heading);
  updateReadingSection();
}

function renderList() {
  const doc = docs[activeDoc];
  if (!doc) return;
  const query = $('search').value.trim().replace(/\s+/g, ' ').toLowerCase();
  highlightReadingSearch(query);
  $('turnsLabel').textContent = query ? '搜索结果' : '全部轮次';
  if (query && $('searchScope').value === 'workspace') {
    renderWorkspaceSearch(query);
    updateReadingTools(doc);
    return;
  }
  const matches = doc.turns.map((turn, index) => ({turn, index}))
    .filter(({turn}) => !query || ['question', 'answer'].some(side => searchableBlocks(turn[side], doc, side).toLowerCase().includes(query)));
  const sections = answerSections();
  const expanded = expandedTurn === doc.turns[selected] && sections.length > 0;
  $('count').textContent = query ? `找到 ${matches.length} 轮` : `共 ${doc.turns.length} 轮`;
  $('turns').innerHTML = matches.length ? matches.map(({turn, index}) => {
    const summary = turnSummary(turn.question, doc.type === 'link') || (turn.question.some(b => b.type === 'attachment') ? '附件提问' : '图片提问');
    const hasImage = turn.question.some(b => b.type === 'image' || b.type === 'missing-image') || turn.answer.some(b => b.type === 'image' || b.type === 'missing-image');
    const active = selected === index;
    const expandable = active && sections.length > 0;
    const outline = active && expanded ? `<div class="turn-outline" aria-label="本轮章节"><button type="button" data-section="-1">查看整轮</button>${sections.map((heading, section) =>
      `<div class="bookmark-section"><button type="button" data-section="${section}">${escapeHTML(heading.textContent.trim())}</button>${bookmarkButton(doc, index, sections, section)}</div>`
    ).join('')}</div>` : '';
    return `<div class="bookmark-turn"><button class="turn ${active ? 'active' : ''}${expandable ? ' has-outline' : ''}" data-index="${index}"${expandable ? ` aria-expanded="${expanded}"` : ''}><span class="num">${String(index + 1).padStart(2, '0')}</span><b>${highlightSearchSnippet(summary, query)}</b><small>${turn.warnings.length ? escapeHTML(turn.warnings.join('、')) : '完整问答'}${hasImage ? '<span class="pill">图片</span>' : ''}</small></button>${bookmarkButton(doc, index, [])}</div>${outline}`;
  }).join('') : '<div class="empty">没有找到匹配的轮次</div>';
  $('turns').querySelectorAll('.turn').forEach(button => button.addEventListener('click', event => {
    const index = Number(button.dataset.index);
    const turn = doc.turns[index];
    if (!query && index === selected && sections.length) {
      expandedTurn = expanded ? null : turn;
      renderList();
      if (event.detail === 0) $('turns').querySelector('.turn.active').focus({preventScroll: true});
      return;
    }
    selected = index;
    doc.selected = selected;
    expandedTurn = turn;
    render();
    if (query || !answerSections().length) setMobileView('read');
    revealReadingSearch();
    savePosition();
  }));
  $('turns').querySelectorAll('[data-section]').forEach(button => button.addEventListener('click', () => revealSection(sections[Number(button.dataset.section)])));
  $('turns').querySelectorAll('[data-bookmark-turn]').forEach(button => button.addEventListener('click', () => editBookmarkTarget(button)));
  updateReadingTools(doc);
  revealInList($('turns'), $('turns').querySelector('.turn.active'));
}

function setMobileView(view) {
  document.querySelector('.app').dataset.mobileView = view;
  if (view === 'list') revealInList($('turns'), $('turns').querySelector('.turn.active'));
  document.querySelectorAll('.mobile-tabs [data-view]').forEach(button => {
    button.setAttribute('aria-selected', String(button.dataset.view === view));
  });
  if (view === 'read') updateReadingSection();
}

document.querySelectorAll('.mobile-tabs [data-view]').forEach(button => button.addEventListener('click', () => setMobileView(button.dataset.view)));

function render() {
  const doc = docs[activeDoc];
  if (!doc) { renderEmpty(); return; }
  if (!Number.isInteger(selected) || selected < 0 || selected >= doc.turns.length) {
    selected = doc.selected = 0;
  }
  document.querySelector('.thread').hidden = false;
  document.querySelector('.footer-nav').hidden = false;
  const turn = doc.turns[selected];
  $('heading').textContent = '问答详情';
  $('counter').textContent = `${String(selected + 1).padStart(2, '0')} / ${String(doc.turns.length).padStart(2, '0')}`;
  $('crumb').textContent = `第 ${selected + 1} 轮`;
  $('docName').textContent = doc.title;
  $('docMeta').textContent = `${doc.type === 'link' ? (doc.platform || '分享') + '链接' : 'Word 文档'} · ${doc.turns.length} 轮问答`;
  $('docCrumb').textContent = doc.title;
  $('description').textContent = turn.warnings.length ? turn.warnings.join('；') : '按原始文档顺序展示，图片保留在所属消息中。';
  $('qmeta').textContent = turn.question.some(b => b.type === 'image' || b.type === 'missing-image') ? '图文内容' : '文字内容';
  $('ameta').textContent = turn.answer.some(b => b.type === 'image' || b.type === 'missing-image') ? '图文内容' : '文字内容';
  $('prev').disabled = selected === 0;
  $('next').disabled = selected === doc.turns.length - 1;
  $('parseStatus').textContent = '已完成解析';
  for (const [side, label] of [['question', '提问'], ['answer', '回答']]) {
    try {
      $(side).innerHTML = renderBlocks(turn[side], label, doc.type === 'link', side);
    } catch (error) {
      $(side).textContent = `本轮${label}显示失败。`;
      $('parseStatus').textContent = '本轮部分内容显示失败';
      console.error(error);
    }
  }
  renderList();
  document.querySelectorAll('#question img, #answer img').forEach(img => {
    img.tabIndex = 0;
    img.addEventListener('click', () => openImage(img));
    img.addEventListener('keydown', e => { if (e.key === 'Enter') openImage(img); });
  });
  document.querySelectorAll('.paper-filter').forEach(filter => {
    const papers = JSON.parse(decodeURIComponent(filter.dataset.papers));
    const selected = new Set(filter.querySelector('[data-tag="无训练"]') ? ['无训练'] : []);
    const update = () => {
      const matched = papers.filter(paper => [...selected].every(tag => paper.tags.includes(tag)));
      filter.querySelector('.paper-filter-count').textContent = `${matched.length} 篇匹配`;
      filter.querySelector('tbody').innerHTML = matched.map(paper => `<tr><td>${escapeHTML(paper.name)}</td><td>${escapeHTML(paper.cost)}</td><td>${escapeHTML(paper.difficulty)}</td></tr>`).join('') || '<tr><td colspan="3">暂无匹配论文</td></tr>';
      filter.querySelectorAll('[data-tag]').forEach(button => button.setAttribute('aria-pressed', String(selected.has(button.dataset.tag))));
    };
    filter.querySelectorAll('[data-tag]').forEach(button => button.addEventListener('click', () => {
      selected.has(button.dataset.tag) ? selected.delete(button.dataset.tag) : selected.add(button.dataset.tag);
      update();
    }));
    filter.querySelector('.paper-filter-clear').addEventListener('click', () => { selected.clear(); update(); });
    update();
  });
  bindChecklists(document);
  bindPixelCalculators(document);
  bindLowBitDemos(document);
  bindGmmDemos(document);
  bindLikelihoodDemos(document);
  bindContrastiveLossDemos(document);
  document.querySelectorAll('.research-survey').forEach(survey => survey.querySelector('.survey-submit').addEventListener('click', () => {
    const output = survey.querySelector('.survey-prompt');
    if (survey.classList.contains('focus-survey')) {
      const title = survey.querySelector('input:checked + span strong').textContent;
      output.value = `我希望研究成果更接近「${title}」。请基于这个选择进一步收敛我的 AI 生成图像检测课题，给出具体研究方案。`;
    } else {
      const choices = [...survey.querySelectorAll('fieldset')].map(group => `${group.querySelector('legend').textContent} ${group.querySelector('input:checked')?.nextElementSibling.textContent || ''}`);
      output.value = `请根据我的选择制定具体的 AI 生成图像检测研究方案：\n${choices.join('\n')}\n请给出具体研究问题、创新点、基线论文、技术架构、实验设计、复现顺序和风险分析。`;
    }
    output.hidden = false;
    output.focus();
    output.select();
  }));
  document.querySelectorAll('.fill-image').forEach(button => button.addEventListener('click', () => {
    pendingImage = {doc, turn, side: button.dataset.side, index: Number(button.dataset.index)};
    $('imageInput').click();
  }));
  document.querySelectorAll('.attachment-preview').forEach(button => button.addEventListener('click', () => {
    const block = turn[button.dataset.side][Number(button.dataset.index)];
    $('attachmentTitle').textContent = block.value;
    $('attachmentContent').textContent = block.preview;
    $('attachmentDialog').showModal();
  }));
  document.querySelectorAll('.attachment-download').forEach(button => button.addEventListener('click', () => {
    const block = turn[button.dataset.side][Number(button.dataset.index)];
    if (window.AndroidBridge) { window.AndroidBridge.saveAttachment(block.data, block.value); return; }
    const bytes = Uint8Array.from(atob(block.data), char => char.charCodeAt(0));
    const href = URL.createObjectURL(new Blob([bytes], {type: 'application/octet-stream'}));
    const link = document.createElement('a');
    link.href = href;
    link.download = block.value;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }));
}
let pendingImage = null;
$('imageInput').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !pendingImage) return;
  const target = pendingImage;
  pendingImage = null;
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 8_000_000) {
    alert('请选择不超过 8 MB 的 PNG、JPEG、WebP 或 GIF 图片');
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    target.turn[target.side][target.index] = {...target.turn[target.side][target.index], type: 'image', value: reader.result};
    target.doc.imageCount = (target.doc.imageCount || 0) + 1;
    if (![...target.turn.question, ...target.turn.answer].some(block => block.type === 'missing-image')) {
      target.turn.warnings = target.turn.warnings.filter(warning => warning !== '图片需在原分享页查看');
      target.doc.warnings = target.doc.warnings.filter(warning => warning !== `第 ${target.turn.line} 轮：图片需在原分享页查看`);
    }
    updateWorkspace();
    render();
    try { await persist(); }
    catch (_) { $('parseStatus').textContent = '图片未能保存，刷新后可能丢失'; }
  };
  reader.onerror = () => alert('无法读取所选图片');
  reader.readAsDataURL(file);
});

function openImage(img) {
  $('previewImage').src = img.currentSrc || img.src;
  $('previewImage').alt = img.alt || '放大的对话图片';
  $('imageDialog').showModal();
  $('closeImage').focus();
}

function renderEmpty() {
  readingSections = [];
  $('readingTools').hidden = true;
  $('docName').textContent = '暂无文档';
  $('docMeta').textContent = '导入 Word 文档开始';
  $('docCrumb').textContent = '暂无文档';
  $('crumb').textContent = '';
  $('heading').textContent = '从导入文档开始';
  $('counter').textContent = '0 / 0';
  $('description').textContent = '点击左侧“导入新文档”，添加对话记录。';
  $('turnsLabel').textContent = '全部轮次';
  $('count').textContent = '共 0 轮';
  $('turns').innerHTML = '';
  $('parseStatus').textContent = '暂无对话记录';
  document.querySelector('.thread').hidden = true;
  document.querySelector('.footer-nav').hidden = true;
}

let pendingDeletion = null;

function confirmDocumentDelete(doc) {
  const dialog = $('deleteDialog');
  pendingDeletion = doc;
  $('deleteFilename').textContent = doc.filename || doc.title;
  $('deleteStatus').textContent = '';
  dialog.showModal();
}

function activeAfterDeletion(index, current, remaining) {
  if (!remaining) return 0;
  if (index < current) return current - 1;
  return Math.min(current, remaining - 1);
}

function deleteDocument(doc) {
  return queueStateWrite(async () => {
    const index = docs.indexOf(doc);
    if (index < 0) return;
    const remaining = docs.filter(item => item !== doc);
    await writeState(remaining, activeAfterDeletion(index, activeDoc, remaining.length));
    activeDoc = activeAfterDeletion(index, activeDoc, docs.length - 1);
    docs.splice(index, 1);
    selected = docs[activeDoc]?.selected || 0;
  });
}

let editingBookmark;

function bookmarkLabel(item) {
  const round = item.turn === null ? '原轮次已变更' : `第 ${item.turn + 1} 轮`;
  return `${round} · ${item.heading || item.summary || '整轮'}`;
}

function renderBookmarks() {
  const currentOnly = $('bookmarkScope').value === 'current';
  $('bookmarkItems').innerHTML = docs.flatMap((doc, docIndex) => currentOnly && docIndex !== activeDoc ? [] : (doc.bookmarks || []).map((item, index) =>
    `<li class="saved-bookmark"><div><strong>${escapeHTML(bookmarkLabel(item))}</strong><small>${escapeHTML(doc.title || doc.filename)}</small>${item.note ? `<p>${escapeHTML(item.note)}</p>` : ''}</div><div class="bookmark-actions"><button type="button" data-bookmark-action="open" data-doc="${docIndex}" data-item="${index}"${item.turn === null ? ' disabled' : ''}>跳转</button><button type="button" data-bookmark-action="edit" data-doc="${docIndex}" data-item="${index}">编辑</button></div></li>`
  )).join('') || `<li class="empty">${currentOnly ? '当前对话还没有书签。' : '还没有书签。点轮次或章节旁的 ☆ 添加。'}</li>`;
}

function openBookmarkEditor(doc, item) {
  editingBookmark = {doc, item};
  const existing = doc.bookmarks?.includes(item);
  $('bookmarkEditTitle').textContent = existing ? '编辑书签和笔记' : '添加书签和笔记';
  $('bookmarkLocation').textContent = bookmarkLabel(item);
  $('bookmarkNote').value = item.note;
  $('bookmarkStatus').textContent = '';
  $('removeBookmark').hidden = !existing;
  $('bookmarkEditor').showModal();
}

async function saveBookmark(remove) {
  const {doc, item} = editingBookmark;
  const note = $('bookmarkNote').value.trim();
  const save = $('saveBookmark');
  if (save.disabled) return;
  save.disabled = $('removeBookmark').disabled = $('cancelBookmark').disabled = true;
  $('bookmarkStatus').textContent = '正在保存…';
  try {
    await queueStateWrite(async () => {
      if (!docs.includes(doc)) throw new Error('对话已更新，请重新打开书签。');
      const bookmarks = (doc.bookmarks || []).filter(entry => entry !== item);
      if (!remove) {
        const updated = {...item, note};
        if (!updated.heading && !updated.summary && doc.turns[item.turn]) {
          updated.summary = turnSummary(doc.turns[item.turn].question, doc.type === 'link');
        }
        bookmarks.push(updated);
      }
      await writeState(docs.map(entry => entry === doc ? {...doc, bookmarks} : entry), activeDoc);
      doc.bookmarks = bookmarks;
    });
    $('bookmarkEditor').close();
    renderList();
    if ($('bookmarksDialog').open) renderBookmarks();
  } catch (error) {
    $('bookmarkStatus').textContent = error.message || '保存失败，请重试。';
  } finally {
    save.disabled = $('removeBookmark').disabled = $('cancelBookmark').disabled = false;
  }
}

$('openBookmarks').addEventListener('click', () => { renderBookmarks(); $('bookmarksDialog').showModal(); });
$('bookmarkScope').addEventListener('change', renderBookmarks);
$('closeBookmarks').addEventListener('click', () => $('bookmarksDialog').close());
$('cancelBookmark').addEventListener('click', () => $('bookmarkEditor').close());
$('bookmarkEditor').addEventListener('cancel', event => { if ($('saveBookmark').disabled) event.preventDefault(); });
$('bookmarkForm').addEventListener('submit', event => { event.preventDefault(); saveBookmark(false); });
$('removeBookmark').addEventListener('click', () => saveBookmark(true));
$('bookmarkItems').addEventListener('click', event => {
  const button = event.target.closest('[data-bookmark-action]');
  if (!button) return;
  const docIndex = Number(button.dataset.doc);
  const doc = docs[docIndex];
  const item = doc?.bookmarks?.[Number(button.dataset.item)];
  if (!item) return;
  if (button.dataset.bookmarkAction === 'edit') { openBookmarkEditor(doc, item); return; }
  if (!doc.turns[item.turn]) return;
  $('bookmarksDialog').close();
  $('search').value = '';
  activeDoc = docIndex;
  selected = doc.selected = item.turn;
  expandedTurn = doc.turns[selected];
  updateWorkspace();
  render();
  const heading = answerSections().filter(element => element.textContent.trim() === item.heading)[item.occurrence];
  revealSection(heading);
  if (item.heading && !heading) $('parseStatus').textContent = '原章节标题已变更，已打开所在轮次。';
  savePosition();
});

async function importFiles(files) {
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.docx')) {
      alert(`暂只支持 .docx 文件：${file.name}`);
      continue;
    }
    $('parseStatus').textContent = `正在解析 ${file.name}…`;
    try {
      if (window.AndroidBridge) {
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = () => reject(new Error('无法读取文档'));
          reader.readAsDataURL(file);
        });
        await addDocument(await nativeCall('parseDocx', encoded, file.name));
        continue;
      }
      const response = await fetch('/api/parse', {
        method: 'POST',
        headers: {'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'X-Filename': encodeURIComponent(file.name)},
        body: file
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '解析失败');
      await addDocument(result);
    } catch (error) {
      $('parseStatus').textContent = `导入失败：${error.message}`;
      alert(`${file.name}：${error.message}`);
    }
  }
  $('fileInput').value = '';
}

async function addDocument(result) {
  await workspaceReady;
  await queueStateWrite(async () => {
    const source = shareSourceKey(result.sourceUrl);
    const existing = source ? docs.findIndex(doc => shareSourceKey(doc.sourceUrl) === source) : -1;
    const nextDocs = [...docs];
    const index = existing >= 0 ? existing : docs.length;
    result.selected = 0;
    if (existing >= 0) refreshImportedDocument(docs[existing], result);
    nextDocs[index] = result;
    await writeState(nextDocs, index);
    docs[index] = result;
    activeDoc = index;
    selected = result.selected;
    $('search').value = '';
    updateWorkspace();
    render();
    setMobileView('list');
    closeMobileImport();
  });
}

function shareSourceKey(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/\/+$/, '');
    return url.origin + (url.hostname === 'chatgpt.com' ? path.toLowerCase() : path);
  } catch (_) { return value; }
}

function turnAnchor(turn) {
  return ['question', 'answer'].map(side => textOf(turn[side]).trim().replace(/\s+/g, ' ') ||
    turn[side].map(block => block.assetId).filter(Boolean).join(' '));
}

function findImportedTurn(anchors, anchor) {
  const [question, answer] = anchor;
  const sameQuestion = anchors.flatMap(([text], index) => text === question ? [index] : []);
  const exact = sameQuestion.filter(index => anchors[index][1] === answer);
  if ((question || answer) && exact.length === 1) return exact[0];
  if (question && sameQuestion.length === 1) return sameQuestion[0];
  return null;
}

function refreshImportedDocument(previous, result) {
  if (previous.renamed) {
    result.title = previous.title;
    result.renamed = true;
  }
  const anchors = result.turns.map(turnAnchor);
  const previousTurn = previous.turns[previous.selected];
  if (previousTurn) result.selected = findImportedTurn(anchors, turnAnchor(previousTurn)) ?? 0;
  result.bookmarks = (previous.bookmarks || []).map(item => {
    const oldTurn = previous.turns[item.turn];
    const anchor = oldTurn ? turnAnchor(oldTurn) : item.anchor;
    if (!anchor) return item;
    const turn = findImportedTurn(anchors, anchor);
    const bookmark = {...item, turn};
    if (turn === null) bookmark.anchor = anchor;
    else delete bookmark.anchor;
    return bookmark;
  });
  // Match saved images by attachment ID, or by unchanged text and block order for older imports.
  const images = new Map(previous.turns.flatMap(turn => [...turn.question, ...turn.answer])
    .filter(block => block.type === 'image' && block.assetId).map(block => [block.assetId, block]));
  for (const turn of result.turns) {
    for (const side of ['question', 'answer']) {
      for (const [index, block] of turn[side].entries()) {
        if (block.type === 'missing-image' && images.has(block.assetId)) turn[side][index] = images.get(block.assetId);
      }
    }
  }
  for (const old of previous.turns) {
    if (![...old.question, ...old.answer].some(block => block.type === 'image' && !block.assetId)) continue;
    const anchor = turnAnchor(old);
    const index = findImportedTurn(anchors, anchor);
    const next = result.turns[index];
    if (!next || !anchors[index].every((text, side) => text === anchor[side])) continue;
    for (const side of ['question', 'answer']) {
      const blocks = old[side];
      if (blocks.length !== next[side].length || !blocks.every((block, i) => {
        const other = next[side][i];
        return ['image', 'missing-image'].includes(block.type)
          ? ['image', 'missing-image'].includes(other.type) : block.type === other.type && block.value === other.value;
      })) continue;
      next[side].forEach((block, i) => {
        if (block.type === 'missing-image' && blocks[i].type === 'image' && !blocks[i].assetId) {
          next[side][i] = {...blocks[i], assetId: block.assetId};
        }
      });
    }
  }
  const missingWarning = '图片需在原分享页查看';
  result.imageCount = result.turns.reduce((count, turn) => {
    const blocks = [...turn.question, ...turn.answer];
    if (!blocks.some(block => block.type === 'missing-image')) turn.warnings = turn.warnings.filter(warning => warning !== missingWarning);
    return count + blocks.filter(block => block.type === 'image').length;
  }, 0);
  result.warnings = (result.warnings || []).filter(warning => !warning.endsWith(missingWarning));
  result.turns.forEach((turn, index) => {
    if (turn.warnings.includes(missingWarning)) result.warnings.push(`第 ${index + 1} 轮：${missingWarning}`);
  });
}

function closeMobileImport() {
  document.querySelector('.app').classList.remove('import-open');
  $('mobileImportTrigger').setAttribute('aria-expanded', 'false');
}
$('mobileImportTrigger').addEventListener('click', () => {
  closeMobileDocMenu();
  const open = document.querySelector('.app').classList.toggle('import-open');
  $('mobileImportTrigger').setAttribute('aria-expanded', String(open));
});
$('mobileImportBackdrop').addEventListener('click', closeMobileImport);
$('closeImport').addEventListener('click', closeMobileImport);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeMobileImport(); closeMobileDocMenu(); } });

async function importLink(url) {
  $('parseStatus').textContent = '正在读取分享链接…';
  try {
    if (window.AndroidBridge) {
      const dialog = $('importProgressDialog');
      $('importProgressText').textContent = '正在连接分享链接…';
      $('importProgressBar').value = 0;
      $('importProgressPercent').textContent = '0%';
      dialog.showModal();
      try {
        await addDocument(await nativeCall('parseLink', url));
        $('linkInput').value = '';
        $('importProgressText').textContent = '导入完成';
        $('importProgressBar').value = 100;
        $('importProgressPercent').textContent = '100%';
        await new Promise(resolve => setTimeout(resolve, 300));
      } finally {
        dialog.close();
      }
      return;
    }
    const response = await fetch('/api/parse-link', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({url})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '链接导入失败');
    await addDocument(result);
    $('linkInput').value = '';
  } catch (error) {
    $('parseStatus').textContent = `链接导入失败：${error.message}`;
    alert(error.message);
  }
}

let nativeRequestId = 0;
const nativeRequests = new Map();
function nativeCall(method, ...args) {
  return new Promise((resolve, reject) => {
    const id = ++nativeRequestId;
    nativeRequests.set(id, {resolve, reject});
    window.AndroidBridge[method](...args, id);
  });
}
window.nativeResolve = (id, value, error) => {
  const request = nativeRequests.get(id);
  if (!request) return;
  nativeRequests.delete(id);
  if (error) request.reject(new Error(error));
  else request.resolve(JSON.parse(value));
};
window.nativeProgress = (id, percent, message) => {
  if (!nativeRequests.has(id) || !$('importProgressDialog').open) return;
  const value = Math.max($('importProgressBar').value, Math.min(99, Math.max(0, percent)));
  $('importProgressBar').value = value;
  $('importProgressPercent').textContent = `${value}%`;
  $('importProgressText').textContent = message;
};

function updateWorkspace() {
  let container = $('workspaceDocs');
  if (!container) {
    container = document.createElement('div');
    container.id = 'workspaceDocs';
    container.className = 'workspace-docs';
    const rail = document.querySelector('.rail');
    const workspace = rail.querySelector('.workspace') || rail;
    workspace.append(container);
  }
  container.innerHTML = docs.map((doc, index) =>
    `<div class="workspace-entry"><button class="workspace-doc ${index === activeDoc ? 'active' : ''}" type="button" data-index="${index}" ${index === activeDoc ? 'aria-current="true"' : ''} title="${escapeHTML(doc.title || doc.filename)}"><span class="workspace-doc-icon">${String(index + 1).padStart(2, '0')}</span><span class="workspace-doc-text"><b>${escapeHTML(doc.title || doc.filename)}</b><small>${doc.turns.length} 轮问答 · ${doc.imageCount} 张可查看图片${doc.turns.some(turn => [...turn.question, ...turn.answer].some(block => block.type === 'missing-image')) ? ' · 部分图片需在原页查看' : ''}</small></span></button><button class="workspace-rename" type="button" data-index="${index}" aria-label="重命名 ${escapeHTML(doc.title || doc.filename)}" title="重命名标题">✎</button><button class="workspace-delete" type="button" data-index="${index}" aria-label="删除 ${escapeHTML(doc.title || doc.filename)}" title="删除这份文档">×</button></div>`
  ).join('');
  $('mobileDocLabel').textContent = docs.length ? `${String(activeDoc + 1).padStart(2, '0')} · ${docs[activeDoc].title || docs[activeDoc].filename}` : '暂无对话记录';
  $('mobileDocTrigger').disabled = !docs.length;
  $('mobileDocRename').disabled = !docs.length;
  $('mobileDocMenu').innerHTML = `<div class="mobile-doc-menu-title">选择对话记录 · ${docs.length} 份</div>` + docs.map((doc, index) =>
    `<button class="mobile-doc-option ${index === activeDoc ? 'active' : ''}" type="button" role="option" aria-selected="${index === activeDoc}" data-index="${index}"><span class="mobile-doc-number">${String(index + 1).padStart(2, '0')}</span><span><b>${escapeHTML(doc.title || doc.filename)}</b><small>${doc.turns.length} 轮问答</small></span>${index === activeDoc ? '<span class="check" aria-hidden="true">✓</span>' : ''}</button>`
  ).join('');
  $('mobileDocDelete').disabled = !docs.length;
  document.querySelectorAll('.workspace-doc').forEach(button => button.addEventListener('click', () => {
    activeDoc = Number(button.dataset.index);
    selected = docs[activeDoc].selected || 0;
    $('search').value = '';
    updateWorkspace();
    render();
    setMobileView('list');
    savePosition();
  }));
  document.querySelectorAll('.workspace-delete').forEach(button => button.addEventListener('click', () => {
    confirmDocumentDelete(docs[Number(button.dataset.index)]);
  }));
  document.querySelectorAll('.workspace-rename').forEach(button => button.addEventListener('click', () => openRename(Number(button.dataset.index))));
  revealInList(container, container.querySelector('.workspace-doc.active'));
}

function openRename(index) {
  $('renameDialog').dataset.index = index;
  $('renameInput').value = docs[index].title || docs[index].filename;
  $('renameDialog').showModal();
  $('renameInput').focus();
  $('renameInput').select();
}

$('mobileDocTrigger').addEventListener('click', () => {
  closeMobileImport();
  const open = document.querySelector('.app').classList.toggle('doc-menu-open');
  $('mobileDocTrigger').setAttribute('aria-expanded', String(open));
  if (open) revealInList($('mobileDocMenu'), $('mobileDocMenu').querySelector('.mobile-doc-option.active'));
});
function closeMobileDocMenu() {
  document.querySelector('.app').classList.remove('doc-menu-open');
  $('mobileDocTrigger').setAttribute('aria-expanded', 'false');
}
$('mobileDocBackdrop').addEventListener('click', closeMobileDocMenu);
$('mobileDocMenu').addEventListener('click', e => {
  const option = e.target.closest('.mobile-doc-option');
  if (!option) return;
  closeMobileDocMenu();
  document.querySelector(`.workspace-doc[data-index="${option.dataset.index}"]`)?.click();
});
$('mobileDocDelete').addEventListener('click', () => {
  closeMobileDocMenu();
  document.querySelector(`.workspace-delete[data-index="${activeDoc}"]`)?.click();
});
$('mobileDocRename').addEventListener('click', () => {
  closeMobileDocMenu();
  openRename(activeDoc);
});
$('renameForm').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('renameInput').value.trim();
  if (!title) { $('renameInput').value = ''; $('renameInput').focus(); return; }
  const doc = docs[Number($('renameDialog').dataset.index)];
  doc.title = title;
  doc.renamed = true;
  $('renameDialog').close();
  updateWorkspace();
  render();
  try { await persist(); }
  catch (_) { $('parseStatus').textContent = '重命名未能保存，刷新后可能恢复原标题'; }
});
$('cancelRename').addEventListener('click', () => $('renameDialog').close());

$('importButton').addEventListener('click', () => $('fileInput').click());
document.querySelector('a[download]').addEventListener('click', e => {
  if (window.AndroidBridge) { e.preventDefault(); window.AndroidBridge.saveTemplate(); }
});
$('linkForm').addEventListener('submit', e => { e.preventDefault(); importLink($('linkInput').value.trim()); });
$('cancelDelete').addEventListener('click', () => $('deleteDialog').close('cancel'));
$('confirmDelete').addEventListener('click', async () => {
  const button = $('confirmDelete');
  if (!pendingDeletion || button.disabled) return;
  button.disabled = $('cancelDelete').disabled = true;
  $('deleteStatus').textContent = '正在保存删除…';
  try {
    await deleteDocument(pendingDeletion);
  } catch (error) {
    $('deleteStatus').textContent = error.message || '删除未能保存，请刷新后重试。';
    return;
  } finally {
    button.disabled = $('cancelDelete').disabled = false;
  }
  $('deleteDialog').close('delete');
  $('search').value = '';
  updateWorkspace();
  render();
});
$('deleteDialog').addEventListener('close', () => { pendingDeletion = null; });
$('deleteDialog').addEventListener('cancel', e => { if ($('confirmDelete').disabled) e.preventDefault(); });
$('deleteDialog').addEventListener('click', e => {
  if (e.target === $('deleteDialog') && !$('confirmDelete').disabled) $('deleteDialog').close('cancel');
});
$('closeImage').addEventListener('click', () => $('imageDialog').close());
$('closeAttachment').addEventListener('click', () => $('attachmentDialog').close());
$('imageDialog').addEventListener('click', e => { if (e.target === $('imageDialog')) $('imageDialog').close(); });
$('imageDialog').addEventListener('close', () => $('previewImage').removeAttribute('src'));
$('fileInput').addEventListener('change', e => importFiles(e.target.files));
$('search').addEventListener('input', () => {
  $('turns').scrollTop = 0;
  renderList();
});
$('searchScope').addEventListener('change', () => {
  $('search').placeholder = $('searchScope').value === 'workspace' ? '搜索标题或问答…' : '搜索当前对话…';
  $('turns').scrollTop = 0;
  renderList();
});
const readingPane = document.querySelector('.main');
const backToTop = $('backToTop');
readingPane.addEventListener('scroll', () => {
  backToTop.hidden = readingPane.scrollTop <= 0;
  updateReadingSection();
}, {passive: true});
$('previousHit').addEventListener('click', () => jumpToReadingHit(readingHit - 1));
$('nextHit').addEventListener('click', () => jumpToReadingHit(readingHit + 1));
$('answer').addEventListener('click', event => {
  const button = event.target.closest('[data-bookmark-turn]');
  if (button) editBookmarkTarget(button);
});
function openReadingSections() {
  $('readingSectionItems').innerHTML = ['本轮开头', ...readingSections.map(heading => heading.textContent.trim())]
    .map((label, index) => `<button type="button" data-reading-section="${index - 1}">${escapeHTML(label)}</button>`).join('');
  $('sectionsDialog').showModal();
  updateReadingSection();
}

let chapterSwipe = null;
readingPane.addEventListener('touchstart', event => {
  chapterSwipe = null;
  if (event.touches.length !== 1 || !readingSections.length || !matchMedia('(max-width:760px)').matches ||
      readingPane.closest('.app').dataset.mobileView !== 'read' || event.target.closest('a, button, input, select, textarea, img, svg')) return;
  for (let target = event.target; target !== readingPane; target = target.parentElement) {
    if (target.scrollWidth > target.clientWidth + 2 && /^(auto|scroll)$/.test(getComputedStyle(target).overflowX)) return;
  }
  const touch = event.touches[0];
  chapterSwipe = {id: touch.identifier, x: touch.clientX, y: touch.clientY};
}, {passive: true});
readingPane.addEventListener('touchend', event => {
  const start = chapterSwipe;
  chapterSwipe = null;
  if (!start || event.touches.length || !readingSections.length || document.querySelector('dialog[open]') ||
      readingPane.closest('.app').dataset.mobileView !== 'read' || window.getSelection()?.isCollapsed === false) return;
  const touch = Array.from(event.changedTouches).find(point => point.identifier === start.id);
  if (!touch) return;
  const horizontal = touch.clientX - start.x;
  const vertical = Math.abs(touch.clientY - start.y);
  if (horizontal >= 64 && horizontal > vertical * 1.5) openReadingSections();
}, {passive: true});
readingPane.addEventListener('touchcancel', () => { chapterSwipe = null; }, {passive: true});
$('closeSections').addEventListener('click', () => $('sectionsDialog').close());
$('readingSectionItems').addEventListener('click', event => {
  const button = event.target.closest('[data-reading-section]');
  if (!button) return;
  $('sectionsDialog').close();
  revealSection(readingSections[Number(button.dataset.readingSection)]);
});

const directoryResize = $('directoryResize');
const directoryPane = directoryResize.parentElement;
function setDirectoryWidth(width) {
  const left = directoryPane.getBoundingClientRect().left;
  const max = Math.max(220, Math.min(480, Math.floor(innerWidth - left - 320)));
  const size = Math.min(max, Math.max(220, Math.round(width)));
  directoryPane.closest('.app').style.setProperty('--directory-width', `${size}px`);
  directoryResize.setAttribute('aria-valuemax', String(max));
  directoryResize.setAttribute('aria-valuenow', String(size));
}
try {
  const width = Number(localStorage.getItem('directoryWidth'));
  if (width > 0 && directoryPane.clientWidth) setDirectoryWidth(width);
} catch (_) {}
function rememberDirectoryWidth() {
  try { localStorage.setItem('directoryWidth', directoryResize.getAttribute('aria-valuenow')); } catch (_) {}
}
directoryResize.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  event.preventDefault();
  directoryResize.focus();
  directoryResize.setPointerCapture(event.pointerId);
});
directoryResize.addEventListener('pointermove', event => {
  if (directoryResize.hasPointerCapture(event.pointerId)) setDirectoryWidth(event.clientX - directoryPane.getBoundingClientRect().left);
});
directoryResize.addEventListener('lostpointercapture', rememberDirectoryWidth);
directoryResize.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  setDirectoryWidth(directoryPane.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? -16 : 16));
  rememberDirectoryWidth();
});
backToTop.addEventListener('click', () => {
  readingPane.scrollTop = 0;
  backToTop.hidden = true;
});
$('prev').addEventListener('click', () => { if (selected > 0) { docs[activeDoc].selected = --selected; render(); savePosition(); } });
$('next').addEventListener('click', () => { if (selected < docs[activeDoc].turns.length - 1) { docs[activeDoc].selected = ++selected; render(); document.querySelector('.main').scrollTop = 0; savePosition(); } });
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || !docs.length || document.querySelector('dialog[open]') || ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (e.key === 'ArrowUp' && selected > 0) { docs[activeDoc].selected = --selected; render(); savePosition(); }
  if (e.key === 'ArrowDown' && selected < docs[activeDoc].turns.length - 1) { docs[activeDoc].selected = ++selected; render(); savePosition(); }
});

const localServer = ['127.0.0.1', 'localhost'].includes(location.hostname);

async function initialize() {
  try {
    const state = await restore();
    if (state && Array.isArray(state.docs) && !docs.length) {
      savedRevision = state.revision ?? 0;
      docs.push(...state.docs);
      activeDoc = docs.length ? Math.min(state.activeDoc || 0, docs.length - 1) : 0;
      selected = docs[activeDoc]?.selected || 0;
      updateWorkspace();
      render();
      return;
    }
  } catch (_) {
    $('parseStatus').textContent = '浏览器本地存储不可用';
  }
  if (!localServer || window.AndroidBridge) { updateWorkspace(); render(); return; }
  try {
    const response = await fetch('/api/sample');
    if (!response.ok) { updateWorkspace(); render(); return; }
    const result = await response.json();
    if (!docs.length) {
      result.selected = 3;
      docs.push(result);
      selected = 3;
      updateWorkspace();
      render();
    }
  } catch (_) { updateWorkspace(); render(); }
}
const workspaceReady = initialize();
async function importExtensionDocument(result) {
  await addDocument(result);
  return {turns: result.turns.length, images: result.imageCount};
}
if (localServer && !window.AndroidBridge) {
  let checkingImport = false;
  setInterval(async () => {
    if (checkingImport) return;
    checkingImport = true;
    try {
      const response = await fetch('/api/pending-import');
      if (response.ok) {
        const result = await response.json();
        if (result) {
          try { await addDocument(result); }
          catch (error) { $('parseStatus').textContent = `扩展导入未保存：${error.message}`; }
        }
      }
    } catch (_) {
      // Local server may be restarting.
    } finally {
      checkingImport = false;
    }
  }, 1500);
}
