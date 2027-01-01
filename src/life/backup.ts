const signature=new TextEncoder().encode('THRIVE-BACKUP-V1\n');
const iterations=600000;
async function derive(password:string,salt:Uint8Array<ArrayBuffer>){
  if(!globalThis.crypto?.subtle)throw new Error('Encrypted backups require HTTPS or localhost.');
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
export async function createBackup(password:string){
  if(password.length<12)throw new Error('Use at least 12 characters.');
  const r=await fetch('/api/life/export/json',{credentials:'same-origin'});
  if(!r.ok)throw new Error('Could not retrieve your private backup.');
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await derive(password,salt);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:signature},key,await r.arrayBuffer());
  download(new Blob([signature,salt,iv,encrypted],{type:'application/octet-stream'}),'thrive-'+new Date().toISOString().slice(0,10)+'.thrive');
}
export async function openBackup(file:File,password:string){
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length<signature.length+44||!signature.every((v,i)=>bytes[i]===v))throw new Error('This is not a THRIVE backup.');
  const salt=bytes.slice(signature.length,signature.length+16),iv=bytes.slice(signature.length+16,signature.length+28);
  const key=await derive(password,salt);
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:signature},key,bytes.slice(signature.length+28));
    JSON.parse(new TextDecoder().decode(plain));
    download(new Blob([plain],{type:'application/json'}),'thrive-recovered.json');
  }catch{throw new Error('The password is incorrect or the backup is damaged.');}
}
