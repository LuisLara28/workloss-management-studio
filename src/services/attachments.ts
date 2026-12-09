import { invoke, isTauri } from '@tauri-apps/api/core';
import type { DbAdapter } from '@/database/adapter';
import { addAttachmentRecord, deleteAttachmentRecord, type EntityType } from '@/repositories/entity.repo';
import { sha256 } from '@/utils/hash';
import { downloadBrowserEvidence,isBrowserEvidence,removeBrowserEvidence,saveBrowserEvidence } from './browser-evidence';

export const attachmentsAvailable = () => isTauri() || (typeof indexedDB!=='undefined' && typeof crypto!=='undefined' && !!crypto.subtle);
export const attachmentStorageLabel=()=>isTauri()?'Desktop · up to 100 MB per file. Copies in app data folder.':'Browser preview · up to 25 MB per file. Local to this browser profile; not synced or included in desktop backups. Keep originals.';
async function deleteStored(path:string){
  if(isBrowserEvidence(path)){if(!isTauri())await removeBrowserEvidence(path);}
  else if(isTauri())await invoke('attachment_delete',{storedPath:path});
}
/** Store a copy before committing the metadata. Compensate if the metadata insert fails. */
export async function attachFile(db: DbAdapter, type: EntityType, id: number, file: File): Promise<void> {
  if(!attachmentsAvailable())throw new Error('Local evidence storage is unavailable.');
  const max=isTauri()?100:25;
  if(file.size>max*1024*1024)throw new Error(`Files larger than ${max} MB are not attached.`);
  if(!file.size)throw new Error('Empty files are not attached.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const hash=await sha256(bytes);
  const storedPath=isTauri()?await invoke<string>('attachment_save',bytes,{headers:{'x-entity':type,'x-id':String(id),'x-name':encodeURIComponent(file.name)}}):await saveBrowserEvidence(file);
  try{await addAttachmentRecord(db,{type,id,fileName:file.name,storedPath,mimeType:file.type||null,sizeBytes:file.size,sha256:hash});}
  catch(err){await deleteStored(storedPath).catch(()=>undefined);throw err;}
}
export async function openAttachment(storedPath:string,fileName:string):Promise<void>{
  if(isBrowserEvidence(storedPath)){
    if(isTauri())throw new Error('This file is in the browser preview profile. Reattach it in the desktop app.');
    await downloadBrowserEvidence(storedPath,fileName);
  }else if(isTauri())await invoke('attachment_open',{storedPath});
  else throw new Error('This attachment belongs to the desktop app.');
}
export async function removeAttachment(db:DbAdapter,attachmentId:number):Promise<void>{
  const path=await deleteAttachmentRecord(db,attachmentId);
  if(path)await deleteStored(path);
}
export async function removeFiles(paths:string[]):Promise<void>{for(const p of paths)await deleteStored(p).catch(()=>undefined);}
