const DB_NAME='workloss-preview-evidence';
const STORE='files';
const PREFIX='browser-evidence:';
export const isBrowserEvidence=(path:string)=>path.startsWith(PREFIX);
function openDb():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB_NAME,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(STORE);
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error??new Error('Cannot open evidence storage.'));
    req.onblocked=()=>reject(new Error('Evidence storage is blocked by another tab.'));
  });
}
async function request<T>(mode:IDBTransactionMode,op:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T>{
  const db=await openDb();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(STORE,mode);
    const req=op(tx.objectStore(STORE));
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=()=>reject(tx.error??req.error??new Error('Evidence storage failed.'));
    tx.onabort=()=>reject(tx.error??new Error('Evidence storage transaction aborted.'));
  });}finally{db.close();}
}
export async function saveBrowserEvidence(file:File):Promise<string>{
  const path=PREFIX+crypto.randomUUID();
  await request('readwrite',s=>s.add(file,path));
  return path;
}
export async function downloadBrowserEvidence(path:string,fileName:string):Promise<void>{
  const blob=await request<Blob|undefined>('readonly',s=>s.get(path));
  if(!(blob instanceof Blob))throw new Error('File is missing from this browser profile. Reattach the original.');
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=fileName;a.rel='noopener';document.body.appendChild(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
}
export async function removeBrowserEvidence(path:string):Promise<void>{await request('readwrite',s=>s.delete(path));}
