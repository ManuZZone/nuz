/** Per-workspace HTTP/WS relay. No repository edits and no shared proxy reload. */
import http from 'node:http';
import net from 'node:net';
import {readFileSync} from 'node:fs';
import {gunzipSync,inflateSync,brotliDecompressSync} from 'node:zlib';
const [listenPort,targetPort]=process.argv.slice(2).map(Number);
if(![listenPort,targetPort].every(p=>Number.isInteger(p)&&p>=1024&&p<=65535))throw Error('Invalid view ports');
const parents=[process.env.WORKSPACE_WEB_ORIGIN];
const bridge=readFileSync(new URL('../web/static/frame-navigation.js',import.meta.url),'utf8').replace('const allowedParents = [];','const allowedParents = '+JSON.stringify(parents)+';');
const tag='<script src="/__workspace/navigation.js"></script>';
const server=http.createServer((request,response)=>{
 if(!['127.0.0.1:'+listenPort,'localhost:'+listenPort].includes(request.headers.host)){response.writeHead(403).end();return;}
 if(request.url==='/__workspace/navigation.js'){response.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'}).end(bridge);return;}
 if(request.url==='/__workspace/health'){response.writeHead(200,{'content-type':'application/json'}).end('{"service":"view"}');return;}
 const upstream=http.request({hostname:'127.0.0.1',port:targetPort,path:request.url,method:request.method,headers:{...request.headers,'accept-encoding':'identity','x-forwarded-host':request.headers.host,'x-forwarded-proto':'http'}},result=>{
  const headers={...result.headers};delete headers['transfer-encoding'];
  if(headers.location){const source='http://127.0.0.1:'+targetPort;if(headers.location.startsWith(source+'/'))headers.location='http://'+request.headers.host+headers.location.slice(source.length);}
  if(!String(headers['content-type']||'').includes('text/html')||request.method==='HEAD'){
   response.writeHead(result.statusCode,headers);result.pipe(response);return;
  }
  const chunks=[];let bytes=0,passthrough=false;
  result.on('data',chunk=>{
   if(passthrough){response.write(chunk);return;}
   bytes+=chunk.length;chunks.push(chunk);
   if(bytes>16*1024*1024){passthrough=true;response.writeHead(result.statusCode,headers);for(const part of chunks)response.write(part);chunks.length=0;}
  });
  result.on('end',()=>{
   if(passthrough){response.end();return;}
   let body=Buffer.concat(chunks);
   try{
    const encoding=headers['content-encoding'];
    if(encoding==='gzip')body=gunzipSync(body,{maxOutputLength:32*1024*1024});
    else if(encoding==='deflate')body=inflateSync(body,{maxOutputLength:32*1024*1024});
    else if(encoding==='br')body=brotliDecompressSync(body,{maxOutputLength:32*1024*1024});
    else if(encoding&&encoding!=='identity')throw Error('Unsupported encoding');
    let html=body.toString('utf8');html=/<head(?:\s[^>]*)?>/i.test(html)?html.replace(/<head(?:\s[^>]*)?>/i,match=>match+tag):tag+html;
    body=Buffer.from(html);delete headers['content-encoding'];delete headers.etag;delete headers['content-md5'];headers['cache-control']='no-store';
   }catch{body=Buffer.concat(chunks);}
   headers['content-length']=body.length;response.writeHead(result.statusCode,headers);response.end(body);
  });
  result.on('error',()=>response.destroy());
 });
 upstream.on('error',()=>{if(!response.headersSent)response.writeHead(502,{'content-type':'text/plain'});response.end('View service unavailable');});
 request.on('aborted',()=>upstream.destroy());request.pipe(upstream);
});
server.on('upgrade',(request,socket,head)=>{
 if(!['127.0.0.1:'+listenPort,'localhost:'+listenPort].includes(request.headers.host)){socket.destroy();return;}
 const upstream=net.connect(targetPort,'127.0.0.1',()=>{
  upstream.write(request.method+' '+request.url+' HTTP/'+request.httpVersion+'\r\n'+request.rawHeaders.reduce((lines,value,index,all)=>index%2===0?lines+value+': '+all[index+1]+'\r\n':lines,'')+'\r\n');
  if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);
 });
 upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());
});
server.listen(listenPort,'127.0.0.1');
