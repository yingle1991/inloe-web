// 服务器静态容器服务脚本：SPA 静态 + /api、/logout、后端服务端页子路径反代
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'dist');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon'};
// /workbench 归前端业务端；后端服务端页按子路径转发避冲突
const backendWorkbench=/^\/workbench\/(tasks|bid|materials|hr|approvals)(\/|$|\?)/;
http.createServer((req,res)=>{
  if(req.url.startsWith('/api/')||req.url.startsWith('/logout')||backendWorkbench.test(req.url)){
    const opts={host:'host.docker.internal',port:18080,path:req.url,method:req.method,headers:req.headers};
    const up=http.request(opts,(r)=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
    up.on('error',(e)=>{res.writeHead(502);res.end(String(e));});
    req.pipe(up); return;
  }
  let p=decodeURIComponent(req.url.split('?')[0]);
  let f=path.join(root,p);
  if(!fs.existsSync(f)||fs.statSync(f).isDirectory()) f=path.join(root,'index.html');
  res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});
  fs.createReadStream(f).pipe(res);
}).listen(18088);
