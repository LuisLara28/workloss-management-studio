import type { MediaRef } from './prefs';
const DB='wms-media', STORE='backgrounds', CATALOG='catalog';
export const MAX_MEDIA_BYTES=300*1024*1024;
export const MEDIA_TYPES:Record<string,MediaRef['kind']>={'video/mp4':'video','video/webm':'video','image/png':'image','image/jpeg':'image','image/webp':'image'};
const extensions:Record<string,string>={mp4:'video/mp4',webm:'video/webm',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
export const MEDIA_ACCEPT=[...Object.keys(MEDIA_TYPES),...Object.keys(extensions).map(x=>'.'+x)].join(',');
export function resolveMediaType(name:string,type:string):string {
  const mime=type.toLowerCase().split(';')[0]!.trim();
  if(MEDIA_TYPES[mime])return mime;
  if(mime&&mime!=='application/octet-stream')throw new Error('Unsupported media type. Use MP4, WebM, PNG, JPEG or WebP.');
  const fallback=extensions[name.split('.').pop()?.toLowerCase()??''];
  if(!fallback)throw new Error('Unknown file type. Use MP4, WebM, PNG, JPEG or WebP.');
  return fallback;
}
function open():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,2);
    req.onupgradeneeded=()=>{
      if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE);
      if(!req.result.objectStoreNames.contains(CATALOG))req.result.createObjectStore(CATALOG);
    };
    req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result);};
    req.onerror=()=>reject(req.error??new Error('Could not open local media library'));
    req.onblocked=()=>reject(new Error('Media library upgrade blocked. Close other app windows and retry.'));
  });
}
async function tx<T>(store:string,mode:IDBTransactionMode,run:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const t=db.transaction(store,mode), req=run(t.objectStore(store));
    t.oncomplete=()=>resolve(req.result);
    t.onerror=()=>reject(t.error??new Error('Media store error'));
    t.onabort=()=>reject(t.error??new Error('Media store aborted'));
  });}finally{db.close();}
}
async function writePair(id:string,blob:Blob|null,ref:MediaRef|null):Promise<void>{
  const db=await open();
  try{await new Promise<void>((resolve,reject)=>{
    const t=db.transaction([STORE,CATALOG],'readwrite');
    t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error??new Error('Local storage write failed'));t.onabort=()=>reject(t.error??new Error('Local storage write aborted'));
    if(blob&&ref){t.objectStore(STORE).put(blob,id);t.objectStore(CATALOG).put(ref,id);}
    else{t.objectStore(STORE).delete(id);t.objectStore(CATALOG).delete(id);}
  });}finally{db.close();}
}
/** Decode a real frame before saving. An MP4 extension does not guarantee a supported codec. */
export async function inspectMedia(blob:Blob,kind:MediaRef['kind']):Promise<{width:number;height:number;duration?:number}>{
  const url=URL.createObjectURL(blob);
  const node=kind==='video'?document.createElement('video'):document.createElement('img');
  try{return await new Promise((resolve,reject)=>{
    const timeout=window.setTimeout(()=>finish(new Error('Media decode timed out. Try a shorter MP4 (H.264) or WebM.')),20000);
    const finish=(error?:Error)=>{
      window.clearTimeout(timeout);
      node.onerror=null;
      if(node instanceof HTMLVideoElement)node.onloadeddata=null;else node.onload=null;
      if(error){reject(error);return;}
      if(node instanceof HTMLVideoElement){
        if(!node.videoWidth||!node.videoHeight||!Number.isFinite(node.duration)||node.duration<=0){reject(new Error('Video has no usable frames or duration'));return;}
        resolve({width:node.videoWidth,height:node.videoHeight,duration:node.duration});
      }else resolve({width:node.naturalWidth,height:node.naturalHeight});
    };
    node.onerror=()=>finish(new Error(kind==='video'?'Video could not be decoded by this WebView. Re-encode as MP4 H.264 or WebM.':'Image could not be decoded.'));
    if(node instanceof HTMLVideoElement){node.muted=true;node.playsInline=true;node.preload='auto';node.onloadeddata=()=>finish();}
    else node.onload=()=>finish();
    node.src=url;
    if(node instanceof HTMLVideoElement)node.load();
  });}finally{
    if(node instanceof HTMLVideoElement){node.pause();node.removeAttribute('src');node.load();}
    else node.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
export async function saveMedia(file:File):Promise<MediaRef>{
  if(!file.size)throw new Error('The file is empty.');
  if(file.size>MAX_MEDIA_BYTES)throw new Error('File exceeds the 300 MB limit. Shorten or compress it first.');
  const mime=resolveMediaType(file.name,file.type),kind=MEDIA_TYPES[mime]!;
  const blob=file.slice(0,file.size,mime);
  const dimensions=await inspectMedia(blob,kind);
  const ref:MediaRef={id:crypto.randomUUID(),name:file.name,kind,mime,size:file.size,...dimensions};
  try{await writePair(ref.id,blob,ref);}catch(e){throw new Error('Could not save media locally. Check free storage and WebView quota: '+String(e));}
  return ref;
}
export async function loadMedia(id:string):Promise<Blob|null>{
  const v=await tx<unknown>(STORE,'readonly',s=>s.get(id));
  return v instanceof Blob?v:null;
}
export async function listMedia():Promise<MediaRef[]>{return tx<MediaRef[]>(CATALOG,'readonly',s=>s.getAll());}
/** Register a referenced v1 file without copying its bytes. */
export async function registerLegacyMedia(ref:MediaRef):Promise<void>{
  const existing=await tx<MediaRef|undefined>(CATALOG,'readonly',s=>s.get(ref.id));
  if(!existing&&await loadMedia(ref.id))await tx(CATALOG,'readwrite',s=>s.put(ref,ref.id));
}
export async function deleteMedia(id:string):Promise<void>{await writePair(id,null,null);}
