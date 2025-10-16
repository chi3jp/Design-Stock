export const nanoid = () => 'id-' + Math.random().toString(36).slice(2) + Date.now();

export function domainFromUrl(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

export function debounce(fn, wait=250){
  let t; return (...args)=>{ clearTimeout(t); t=setTimeout(()=>fn(...args), wait); };
}

export function dataUrlToImage(dataUrl){
  return new Promise((resolve, reject)=>{
    const img = new Image();
    img.onload = ()=> resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

const DEFAULT_CONFIG = {
  image: { maxWidth: 1800, quality: 0.9 },
  color: { deltaE: 30 }
};

let _configPromise;
export function loadConfig(){
  if (!_configPromise){
    _configPromise = fetch(chrome.runtime.getURL('config.json'))
      .then(res => res.ok ? res.json() : DEFAULT_CONFIG)
      .catch(() => DEFAULT_CONFIG)
      .then(raw => {
        const normalized = {
          image: raw.image || {
            maxWidth: raw.maxWidth,
            quality: raw.quality
          },
          color: raw.color || { deltaE: raw.deltaE }
        };
        return {
          image: {
            ...DEFAULT_CONFIG.image,
            ...Object.fromEntries(Object.entries(normalized.image || {}).filter(([,v])=>v!=null))
          },
          color: {
            ...DEFAULT_CONFIG.color,
            ...Object.fromEntries(Object.entries(normalized.color || {}).filter(([,v])=>v!=null))
          }
        };
      });
  }
  return _configPromise;
}

export async function downscaleDataUrl(dataUrl){
  const { image } = await loadConfig();
  const maxW = image?.maxWidth ?? DEFAULT_CONFIG.image.maxWidth;
  const quality = image?.quality ?? DEFAULT_CONFIG.image.quality;
  const img = await dataUrlToImage(dataUrl);
  const scale = Math.min(1, maxW / img.width);
  if (scale === 1) return dataUrl;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', quality);
}
