const button = document.getElementById('import');
const status = document.getElementById('status');
const open = document.getElementById('open');
const target = document.getElementById('target');
const cloudOrigin = 'https://chatsetting.onrender.com';
const localOrigin = 'http://127.0.0.1:8765';

async function siteTab(origin) {
  const tabs = await chrome.tabs.query({url: [origin + '/', origin + '/interface-sample.html'], currentWindow: true});
  return tabs[0];
}

async function importRequest(origin, tab, path, data) {
  if (tab) {
    const [execution] = await chrome.scripting.executeScript({
      target: {tabId: tab.id}, world: 'MAIN',
      args: [origin, path, data],
      func: async (expectedOrigin, api, payload) => {
        if (location.origin !== expectedOrigin || typeof importExtensionDocument !== 'function') {
          return {error: '请先登录云端对话拾页并刷新网页。'};
        }
        try {
          const response = await fetch(api, {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(payload), mode: 'same-origin', credentials: 'same-origin'
          });
          if (response.status === 401) return {error: '请先登录对话拾页。'};
          const result = await response.json().catch(() => null);
          if (!response.ok || !result) return {error: result?.error || '云端未能处理导入，请确认部署已更新。'};
          if (api === '/api/extension-import') {
            return await importExtensionDocument(result) || {turns: result.turns.length, images: result.imageCount};
          }
          return result;
        } catch (error) {
          return {error: error.message || '无法连接云端服务。'};
        }
      }
    });
    if (!execution?.result || execution.result.error) throw new Error(execution?.result?.error || '请刷新云端对话拾页后重试。');
    return execution.result;
  }
  const response = await fetch(localOrigin + path, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  }).catch(() => { throw new Error('无法连接本地服务，请先运行 python server.py。'); });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || '本地服务未能处理导入。');
  return result;
}

async function cropScreenshot(dataUrl, rect, viewport) {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const scaleX = image.naturalWidth / viewport.width;
  const scaleY = image.naturalHeight / viewport.height;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rect.width * scaleX);
  canvas.height = Math.round(rect.height * scaleY);
  canvas.getContext('2d').drawImage(image, rect.x * scaleX, rect.y * scaleY,
    rect.width * scaleX, rect.height * scaleY, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
open.addEventListener('click', async () => {
  const origin = target.value === 'cloud' ? cloudOrigin : localOrigin;
  const existing = await siteTab(origin);
  if (existing) await chrome.tabs.update(existing.id, {active: true});
  else await chrome.tabs.create({url: origin + '/interface-sample.html'});
});
target.addEventListener('change', () => { open.hidden = true; status.textContent = ''; });
button.addEventListener('click', async () => {
  const origin = target.value === 'cloud' ? cloudOrigin : localOrigin;
  button.disabled = true;
  target.disabled = true;
  button.textContent = '正在导入…';
  open.hidden = true;
  status.textContent = '正在读取对话结构…';
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!/^https:\/\/chatgpt\.com\/share\/[0-9a-f-]+\/?$/i.test(tab?.url || '')) {
      throw new Error('请先打开 ChatGPT 分享链接。');
    }
    const destination = await siteTab(origin);
    if (origin === cloudOrigin && !destination) {
      throw new Error('请先打开并登录云端对话拾页，保留该标签页后再回来导入。');
    }
    const shared = await importRequest(origin, destination, '/api/extension-share', {url: tab.url});
    const imageParts = (shared.linear_conversation || []).flatMap(node =>
      ((node.message || {}).content || {}).parts || []).filter(part =>
      part && typeof part === 'object' && part.content_type === 'image_asset_pointer');
    const pointers = [...new Set(imageParts.map(part => part.asset_pointer?.split('://')[1]?.split('?')[0]).filter(Boolean))];
    const sizes = Object.fromEntries(imageParts.map(part => [part.asset_pointer?.split('://')[1]?.split('?')[0],
      {width: part.width, height: part.height}]));
    const names = {};
    for (const node of shared.linear_conversation || []) {
      for (const attachment of node.message?.metadata?.attachments || []) {
        if (attachment.id && attachment.name) names[attachment.id] = attachment.name;
      }
    }
    status.textContent = `已读取对话，正在获取 ${pointers.length} 张图片…`;
    const data = await Promise.race([
      chrome.tabs.sendMessage(tab.id, {action: 'collect', pointers, sizes, conversationId: shared.backing_conversation_id}),
      new Promise((_, reject) => setTimeout(() => reject(new Error('读取超时，请刷新分享页后重试。')), 30000))
    ]).catch(error => {
      if (error.message?.includes('超时')) throw error;
      throw new Error('扩展尚未进入此页面，请刷新分享页后重试。');
    });
    if (data?.error) throw new Error(data.error);
    if (data.unresolved) {
      for (const [index, id] of pointers.entries()) {
        if (data.images[id]) continue;
        const name = names[id];
        if (!name) { data.diagnostics.failures.push(`第 ${index + 1} 张没有文件名，无法自动定位`); continue; }
        status.textContent = `正在抓取第 ${index + 1}/${pointers.length} 张：${name}`;
        try {
          const preview = await chrome.tabs.sendMessage(tab.id, {action: 'open-preview', name, size: sizes[id]});
          if (preview.error || (!preview.image && !preview.rect)) throw new Error(preview.error || '未找到大图预览');
          if (preview.image) data.images[id] = preview.image;
          else {
            const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, {format: 'png'});
            data.images[id] = await cropScreenshot(screenshot, preview.rect, preview.viewport);
          }
          await chrome.tabs.sendMessage(tab.id, {action: 'close-preview', size: sizes[id]});
          await new Promise(resolve => setTimeout(resolve, 550));
        } catch (error) {
          data.diagnostics.failures.push(`${name}：${error.message}`);
        }
      }
      data.unresolved = pointers.length - Object.keys(data.images).length;
    }
    data.shared = shared;
    const result = await importRequest(origin, destination, '/api/extension-import', data);
    status.textContent = (destination ? `已导入 ${result.turns} 轮、${result.images} 张图片。` :
      `已读取 ${result.turns} 轮、${result.images} 张图片，打开对话拾页后保存。`) +
      (data.unresolved ? ` 另有 ${data.unresolved} 张图片未读到（页面候选 ${data.diagnostics?.candidates || 0} 张；预览定位 ${data.diagnostics?.previewFound ? '成功' : '失败'}；${data.diagnostics?.failures?.join('；') || '原因未知'}）。` : '');
    open.hidden = false;
  } catch (error) {
    status.textContent = error.message || '导入失败';
    if (origin === cloudOrigin) open.hidden = false;
  } finally {
    button.disabled = false;
    target.disabled = false;
    button.textContent = '导入当前分享页';
  }
});
