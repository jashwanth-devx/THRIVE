import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';

function lifeOfflineShell():Plugin {
  return {
    name:'thrive-offline-shell',
    apply:'build',
    generateBundle(_options,bundle){
      const files=['/','/manifest.webmanifest','/icon-192.png','/icon-512.png',...Object.keys(bundle).filter(n=>n.startsWith('assets/')).map(n=>'/'+n)];
      const version=createHash('sha256').update(files.join('|')).digest('hex').slice(0,12);
      const source=`const CACHE='thrive-shell-${version}';
const FILES=${JSON.stringify(files)};
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)));self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('thrive-shell-')&&k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim();});
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return;
 if(r.mode==='navigate'){e.respondWith(fetch(r).catch(()=>caches.match('/')));return;}
 if(u.pathname.startsWith('/assets/'))e.respondWith(caches.match(r).then(hit=>hit||fetch(r)));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/app/today'));});`;
      this.emitFile({type:'asset',fileName:'sw.js',source});
    }
  };
}
export default defineConfig({
  plugins:[react(),lifeOfflineShell()],
  server:{host:'0.0.0.0',port:5173,proxy:{'/api':'http://127.0.0.1:3001'}},
  build:{outDir:'dist',sourcemap:false,rollupOptions:{output:{manualChunks:{charts:['recharts'],motion:['framer-motion']}}}},
});
