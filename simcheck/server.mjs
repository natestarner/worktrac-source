import http from 'http';import fs from 'fs';import path from 'path';
const D=process.argv[2],OUT=process.argv[3];const T={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.woff2':'font/woff2','.json':'application/json','.webmanifest':'application/manifest+json'};
const inject=`<script>(()=>{const q=new URLSearchParams(location.search).get('x');if(q)sessionStorage.x=q;window.__x=sessionStorage.x||'blur';
const L=[];const vv=()=>visualViewport;let last='';const t0=performance.now();
const el=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r?Math.round(r.top):null};
const tick=()=>{const v=[Math.round(scrollY),Math.round(vv().offsetTop),Math.round(vv().height),innerHeight,el('main [data-you-pill]'),el('#verification-code'),el('#password'),document.activeElement?.id||document.activeElement?.tagName,document.querySelectorAll('.you-turn').length,location.pathname].join(' ');if(v!==last){last=v;L.push(Math.round(performance.now()-t0)+' '+v)}requestAnimationFrame(tick)};requestAnimationFrame(tick);
for(const e of ['focusin','focusout','pointerdown','submit','contextmenu'])addEventListener(e,x=>L.push(Math.round(performance.now()-t0)+' EVENT '+e+' '+(x.target.id||x.target.tagName)),true);
const fill=(id,v)=>{const i=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}))};
const w=setInterval(()=>{if(!document.getElementById('password'))return;clearInterval(w);if(location.pathname!=='/register')return;fill('person-name','Nate');fill('email','nate@example.com');fill('password','a-long-password');
document.getElementById('email').addEventListener('focus',()=>setTimeout(()=>{L.push('SUBMIT');document.querySelector('form').requestSubmit()},25000),{once:true})},300);
setInterval(()=>{if(L.length)fetch('/log?x='+window.__x,{method:'POST',body:L.splice(0).join('\\n')+'\\n'})},400)})()</script>`;
http.createServer((q,r)=>{const u=new URL(q.url,'http://x');let b='';q.on('data',d=>b+=d);q.on('end',()=>{
if(u.pathname==='/log'){fs.appendFileSync(OUT+'/log-'+u.searchParams.get('x')+'.txt',b);return r.end()}
if(u.pathname.startsWith('/api/')){const ok=u.pathname==='/api/auth/register';return setTimeout(()=>{r.writeHead(ok?200:401,{'content-type':'application/json'});r.end(ok?'{"signUpKey":"k"}':'{"message":"no"}')},ok?700:10)}
let f=path.join(D,u.pathname);if(!f.startsWith(D)||!fs.existsSync(f)||fs.statSync(f).isDirectory())f=D+'/index.html';
const e=path.extname(f);r.writeHead(200,{'content-type':T[e]??'application/octet-stream','cache-control':'no-store'});r.end(e==='.html'?fs.readFileSync(f,'utf8').replace('<head>','<head>'+inject):fs.readFileSync(f))})}).listen(4321,()=>console.log('up'));
