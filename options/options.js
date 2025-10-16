import { getAllItems, deleteItem, clearItems, putItems } from '../lib/idb.js';
import { domainFromUrl, loadConfig, nanoid } from '../lib/util.js';
import { rgbToLab, deltaE } from '../lib/color.js';

const grid = document.getElementById('grid');
const tagsBox = document.getElementById('tags');
const q = document.getElementById('q');
const hex = document.getElementById('hex');
const byColorBtn = document.getElementById('byColor');
const resetBtn = document.getElementById('reset');
const cardTmpl = document.getElementById('cardTmpl');
const loadConfigBtn = document.getElementById('loadConfig');
const exportJsonBtn = document.getElementById('exportJson');
const importJsonBtn = document.getElementById('importJson');
const importFileInput = document.getElementById('importFile');
const configSummary = document.getElementById('configSummary');
const versionLabel = document.getElementById('versionLabel');

let items = [];
let activeTags = new Set();
let colorDeltaE = 30;
let configLoaded = false;

if (versionLabel){
  const manifest = chrome.runtime.getManifest?.();
  if (manifest?.version){
    versionLabel.textContent = `バージョン: v${manifest.version}`;
  }
}

function applyConfig(cfg){
  const img = cfg?.image || {};
  const color = cfg?.color || {};
  colorDeltaE = Number.isFinite(color.deltaE) ? color.deltaE : 30;
  if (configSummary){
    const maxWidth = img.maxWidth ?? 'n/a';
    const quality = img.quality ?? 'n/a';
    configSummary.textContent = `ΔE < ${colorDeltaE} / maxWidth ${maxWidth}px / quality ${quality}`;
  }
  configLoaded = true;
}

async function ensureConfig(){
  if (configLoaded) return;
  const cfg = await loadConfig();
  applyConfig(cfg);
}

function renderTags(all){
  const map = new Map();
  for (const it of all){
    for (const t of (it.tags||[])){
      map.set(t, (map.get(t)||0)+1);
    }
  }
  tagsBox.innerHTML='';
  [...map.entries()].sort((a,b)=>b[1]-a[1]).forEach(([t,count])=>{
    const el = document.createElement('div');
    el.className = 'tag';
    el.textContent = `${t} (${count})`;
    el.onclick = ()=>{
      if (activeTags.has(t)) activeTags.delete(t); else activeTags.add(t);
      el.classList.toggle('active');
      render();
    };
    tagsBox.appendChild(el);
  });
}

function matchColor(item, targetHex){
  if (!targetHex) return {ok:true, score:Infinity};
  const hex = targetHex.startsWith('#') ? targetHex : ('#'+targetHex);
  const r = parseInt(hex.slice(1,3).length===1? hex[1]+hex[1] : hex.slice(1,3),16);
  const g = parseInt(hex.slice(3,5).length===1? hex[3]+hex[3] : hex.slice(3,5),16);
  const b = parseInt(hex.slice(5,7).length===1? hex[5]+hex[5] : hex.slice(5,7),16);
  const labT = rgbToLab(r,g,b);
  let best = Infinity;
  for (const p of (item.palette?.list||[])){
    const rr=parseInt(p.hex.slice(1,3),16), gg=parseInt(p.hex.slice(3,5),16), bb=parseInt(p.hex.slice(5,7),16);
    const d = deltaE(rgbToLab(rr,gg,bb), labT);
    if (d < best) best = d;
  }
  const threshold = Number.isFinite(colorDeltaE) ? colorDeltaE : 30;
  return {ok: best < threshold, score: best};
}

function matchText(item, term){
  if (!term) return true;
  const t = term.toLowerCase();
  const hay = [item.title, item.url, ...(item.tags||[])].join(' ').toLowerCase();
  return hay.includes(t);
}

function matchTags(item){
  if (activeTags.size===0) return true;
  const set = new Set(item.tags||[]);
  for (const t of activeTags){ if (!set.has(t)) return false; }
  return true;
}

function card(item){
  const frag = cardTmpl.content.cloneNode(true);
  const img = frag.querySelector('.thumb');
  const title = frag.querySelector('.title');
  const domain = frag.querySelector('.domain');
  const taglist = frag.querySelector('.taglist');
  const chips = frag.querySelector('.chips');
  img.src = item.screenshotDataUrl;
  title.textContent = item.title || item.url;
  title.href = item.url;
  domain.textContent = domainFromUrl(item.url);
  (item.tags||[]).forEach(t=>{
    const b = document.createElement('span'); b.className='badge'; b.textContent = t;
    b.onclick = ()=>{ activeTags.add(t); render(); };
    taglist.appendChild(b);
  });
  (item.palette?.list||[]).slice(0,3).forEach(p=>{
    const c = document.createElement('div'); c.className='chip'; c.style.background=p.hex; c.title=p.hex;
    c.onclick = ()=>{ hex.value = p.hex; render(); };
    chips.appendChild(c);
  });
  frag.querySelector('.open').onclick = ()=> window.open(item.url,'_blank');
  frag.querySelector('.copy').onclick = ()=> navigator.clipboard.writeText(item.url);
  frag.querySelector('.del').onclick = async ()=>{ await deleteItem(item.id); load(); };
  return frag;
}

function render(term=q.value.trim(), hexTerm=hex.value.trim()){
  grid.innerHTML='';
  let arr = items
    .map(it=>{
      const c = matchColor(it, hexTerm);
      return {...it, _colorOk: c.ok, _score: c.score};
    })
    .filter(it=> matchText(it, term) && matchTags(it) && it._colorOk);
  // 並び替え: 新着優先（scoreソートはオプション）
  arr.sort((a,b)=> b.createdAt - a.createdAt);
  for (const it of arr){
    grid.appendChild(card(it));
  }
}

async function load(){
  await ensureConfig();
  items = await getAllItems();
  renderTags(items);
  render();
}

byColorBtn.onclick = ()=> render();
q.oninput = ()=> render();
resetBtn.onclick = ()=>{ q.value=''; hex.value=''; activeTags=new Set(); render(); };

if (loadConfigBtn){
  loadConfigBtn.onclick = async ()=>{
    loadConfigBtn.disabled = true;
    try{
      const cfg = await loadConfig();
      applyConfig(cfg);
      render();
    } finally {
      loadConfigBtn.disabled = false;
    }
  };
}

if (exportJsonBtn){
  exportJsonBtn.onclick = async ()=>{
    exportJsonBtn.disabled = true;
    try{
      const all = await getAllItems();
      const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const date = new Date();
      const stamp = [
        date.getFullYear(),
        String(date.getMonth()+1).padStart(2,'0'),
        String(date.getDate()).padStart(2,'0'),
        '-',
        String(date.getHours()).padStart(2,'0'),
        String(date.getMinutes()).padStart(2,'0')
      ].join('');
      a.href = url;
      a.download = `design-stock-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to export', err);
      alert('エクスポートに失敗しました');
    } finally {
      exportJsonBtn.disabled = false;
    }
  };
}

function sanitizeImportedItems(raw){
  if (!Array.isArray(raw)) return [];
  return raw.map((item)=>{
    if (!item || typeof item !== 'object') return null;
    const url = typeof item.url === 'string' ? item.url : '';
    const tags = Array.isArray(item.tags) ? item.tags.map(t=>String(t).trim().toLowerCase()).filter(Boolean) : [];
    const paletteList = Array.isArray(item.palette?.list) ? item.palette.list : [];
    const palettePrimary = typeof item.palette?.primaryHex === 'string'
      ? item.palette.primaryHex
      : (paletteList[0]?.hex || '#000000');
    return {
      id: typeof item.id === 'string' && item.id ? item.id : nanoid(),
      title: typeof item.title === 'string' ? item.title : '',
      url,
      screenshotDataUrl: typeof item.screenshotDataUrl === 'string' ? item.screenshotDataUrl : (typeof item.dataUrl === 'string' ? item.dataUrl : ''),
      tags,
      palette: {
        list: paletteList,
        primaryHex: palettePrimary
      },
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now()
    };
  }).filter(Boolean);
}

async function handleImport(file){
  try{
    const text = await file.text();
    const parsed = JSON.parse(text);
    const sanitized = sanitizeImportedItems(parsed);
    if (!sanitized.length){
      alert('有効なデータが見つかりませんでした。');
      return;
    }
    const replace = window.confirm('インポートしたデータで既存の一覧を置き換えますか？\n「キャンセル」で既存データに追加します。');
    if (replace){
      await clearItems();
      await putItems(sanitized);
      alert(`${sanitized.length}件のデータを読み込み、既存データを置き換えました。`);
    } else {
      const current = await getAllItems();
      const existingIds = new Set(current.map(it=>it.id));
      const existingUrls = new Set(current.map(it=>it.url).filter(Boolean));
      const toInsert = [];
      let skipped = 0;
      for (const item of sanitized){
        if (existingIds.has(item.id) || (item.url && existingUrls.has(item.url))){
          skipped++;
          continue;
        }
        existingIds.add(item.id);
        if (item.url) existingUrls.add(item.url);
        toInsert.push(item);
      }
      if (toInsert.length){
        await putItems(toInsert);
      }
      alert(`${toInsert.length}件を追加しました（スキップ ${skipped} 件）。`);
    }
    await load();
  } catch (err){
    console.error('Failed to import', err);
    alert('インポートに失敗しました。ファイル形式を確認してください。');
  }
}

if (importJsonBtn && importFileInput){
  importJsonBtn.onclick = ()=>{
    importFileInput.click();
  };
  importFileInput.onchange = async (event)=>{
    const file = event.target?.files?.[0];
    if (file){
      await handleImport(file);
    }
    importFileInput.value = '';
  };
}

load();
