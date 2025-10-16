import { nanoid } from './lib/util.js';
import { putItem, getItemByUrl } from './lib/idb.js';

let lastCapture = null;

async function captureVisible({ openPopup = true } = {}){
  const [tab] = await chrome.tabs.query({active:true, lastFocusedWindow:true});
  if (!tab) return;
  const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  const capture = {
    dataUrl,
    title: tab.title || '',
    url: tab.url || ''
  };
  lastCapture = capture;
  chrome.storage.local.set({ ds_lastCapture: lastCapture }).catch(err=>{
    console.warn('Failed to cache capture', err);
  });
  if (openPopup){
    try {
      await chrome.action.openPopup();
    } catch (e) {
      console.warn('Failed to open popup:', e);
    }
  }
  return capture;
}

chrome.action.onClicked.addListener(captureVisible);

chrome.commands.onCommand.addListener(async (cmd)=>{
  if (cmd === 'capture-and-save'){
    await captureVisible();
  }
});

// Message handler from popup to handle saves / fetch capture
chrome.runtime.onMessage.addListener((msg, sender, sendResponse)=>{
  if (msg.type === 'ds_save_item'){
    const { screenshotDataUrl, dataUrl, title, url, tags, palette } = msg.payload;
    const screenshot = screenshotDataUrl || dataUrl;
    const normalizedUrl = (url || '').trim();
    const item = {
      id: nanoid(),
      title,
      url: normalizedUrl,
      screenshotDataUrl: screenshot,
      tags,
      palette: {
        list: palette,
        primaryHex: palette?.[0]?.hex || '#000000'
      },
      createdAt: Date.now()
    };
    const work = async ()=>{
      if (normalizedUrl){
        const existing = await getItemByUrl(normalizedUrl);
        if (existing){
          return { ok: false, duplicate: true };
        }
      }
      await putItem(item);
      return { ok: true };
    };

    work()
      .then((res)=>{
        sendResponse(res);
      })
      .catch(err=>{
        console.error('Failed to save item', err);
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }
  if (msg.type === 'ds_get_last_capture'){
    chrome.storage.local.get('ds_lastCapture').then(({ ds_lastCapture })=>{
      const payload = ds_lastCapture || lastCapture;
      sendResponse({ payload });
      if (payload){
        lastCapture = null;
        chrome.storage.local.remove('ds_lastCapture');
      }
    }).catch(err=>{
      console.error('Failed to read capture', err);
      sendResponse({ payload: null, error: String(err) });
    });
    return true;
  }
  if (msg.type === 'ds_request_capture'){
    captureVisible({ openPopup: false })
      .then((capture)=>{
        sendResponse({ ok: true, capture });
      })
      .catch(err=>{
        console.error('Failed to capture on demand', err);
        sendResponse({ ok: false, error: String(err) });
      });
    return true;
  }
});
