import { dataUrlToImage, downscaleDataUrl } from '../lib/util.js';
import { getPaletteFromImageData, readableTextOn, closestNamedColor } from '../lib/color.js';

const thumb = document.getElementById('thumb');
const titleEl = document.getElementById('title');
const urlEl = document.getElementById('url');
const tagsEl = document.getElementById('tags');
const paletteEl = document.getElementById('palette');
const saveBtn = document.getElementById('saveBtn');
const toast = document.getElementById('toast');
const openOptions = document.getElementById('openOptions');

let capture = null;
let palette = [];
let toastTimer = null;

const TAG_SPLIT = /[,\n\r\u3000、，]+/;

function clearCachedCapture(){
  chrome.storage?.local?.remove?.('ds_lastCapture').catch?.(()=>{});
}

function humanizeColorName(name){
  if (!name) return '';
  return name.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
}

function badgeLabelFromName(name){
  if (!name) return '';
  return name.replace(/\s+/g, '\n').toUpperCase();
}

function currentTags(){
  const raw = tagsEl.value || '';
  return raw
    .split(TAG_SPLIT)
    .map(s=>s.trim())
    .filter(Boolean)
    .map(s=>s.toLowerCase());
}

function setTags(arr){
  tagsEl.value = arr.join(', ');
}

function appendTag(tag){
  if (!tag) return;
  const normalized = tag.trim().toLowerCase();
  if (!normalized) return;
  const tags = currentTags();
  if (!tags.includes(normalized)){
    tags.push(normalized);
    setTags(tags);
  }
}

function showToast(message, { kind='info', duration=1500, closeAfter=false }={}){
  if (!message) return;
  toast.textContent = message;
  toast.classList.toggle('toast-error', kind === 'error');
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>{
    toast.hidden = true;
    if (closeAfter){
      window.close();
    }
  }, duration);
}

async function buildPalette(dataUrl){
  const img = await dataUrlToImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0,0,canvas.width, canvas.height);
  const raw = getPaletteFromImageData(imageData, 6, 4000)
    .sort((a,b)=>(b.count||0)-(a.count||0));
  const unique = [];
  const seen = new Set();
  for (const color of raw){
    if (!color?.hex) continue;
    const hex = color.hex.toUpperCase();
    if (seen.has(hex)) continue;
    seen.add(hex);
    unique.push(color);
    if (unique.length === 8) break;
  }
  palette = unique;
  paletteEl.innerHTML='';
  for (const p of palette){
    const div = document.createElement('div');
    div.className = 'color';
    div.style.background = p.hex;
    const match = closestNamedColor(p.hex);
    const friendlyName = humanizeColorName(match?.name) || p.hex.toLowerCase();
    const badge = badgeLabelFromName(friendlyName) || p.hex.slice(1,4).toUpperCase();
    div.title = match?.name ? `${friendlyName} (${match.hex})` : p.hex;
    div.addEventListener('click', ()=>{
      appendTag(friendlyName);
      navigator.clipboard.writeText(p.hex).catch(()=>{});
    });
    const label = document.createElement('span');
    label.textContent = badge;
    const textColor = readableTextOn(p.hex);
    label.style.color = textColor;
    label.style.backgroundColor = textColor === '#000000'
      ? 'rgba(255,255,255,0.72)'
      : 'rgba(0,0,0,0.6)';
    div.appendChild(label);
    paletteEl.appendChild(div);
  }
}

function requestLastCapture(){
  return new Promise((resolve)=>{
    chrome.runtime.sendMessage({ type: 'ds_get_last_capture' }, (res)=>{
      resolve(res?.payload || null);
    });
  });
}

function requestFreshCapture(){
  return new Promise((resolve)=>{
    chrome.runtime.sendMessage({ type: 'ds_request_capture' }, (res)=>{
      const err = chrome.runtime.lastError;
      if (err){
        console.error('Capture request failed', err);
        resolve(null);
        return;
      }
      if (!res || !res.ok){
        resolve(null);
        return;
      }
      resolve(res.capture || null);
    });
  });
}

async function init(){
  try{
    capture = await requestFreshCapture();
    if (!capture || !capture.dataUrl) {
      capture = await requestLastCapture();
    }
    if (!capture || !capture.dataUrl) {
      document.body.insertAdjacentHTML('beforeend','<p>キャプチャが取得できませんでした。拡張機能のアイコンをもう一度クリックしてください。</p>');
      saveBtn.disabled = true;
      return;
    }
    thumb.src = capture.dataUrl;
    titleEl.value = capture.title || '';
    urlEl.value = capture.url || '';
    await buildPalette(capture.dataUrl);
    clearCachedCapture();
  }catch(e){
    console.error(e);
    saveBtn.disabled = true;
  }
}

saveBtn.onclick = async ()=>{
  if (!capture) return;
  saveBtn.disabled = true;
  try {
    const tags = currentTags();
    const title = titleEl.value || capture.title || '';
    const url = (urlEl.value || capture.url || '').trim();
    const screenshotDataUrl = await downscaleDataUrl(capture.dataUrl);
    chrome.runtime.sendMessage({
      type: 'ds_save_item',
      payload: {
        screenshotDataUrl,
        title,
        url,
        tags,
        palette
      }
    }, async (res)=>{
      saveBtn.disabled = false;
      const err = chrome.runtime.lastError;
      if (err){
        console.error('Save failed', err);
        showToast('保存に失敗しました', { kind: 'error' });
        return;
      }
      if (!res){
        showToast('保存に失敗しました', { kind: 'error' });
        return;
      }
      if (res.duplicate){
        showToast('このURLはすでに登録されています', { kind: 'error' });
        return;
      }
      if (res.ok){
        if (url){
          try { await navigator.clipboard.writeText(url); } catch (err) { console.warn('Clipboard write failed', err); }
        }
        showToast('保存しました', { duration: 900, closeAfter: true });
        return;
      }
      showToast('保存に失敗しました', { kind: 'error' });
    });
  } catch (err) {
    console.error(err);
    saveBtn.disabled = false;
    showToast('保存に失敗しました', { kind: 'error' });
  }
};

openOptions.onclick = (e)=>{
  e.preventDefault();
  chrome.runtime.openOptionsPage();
};

init();
