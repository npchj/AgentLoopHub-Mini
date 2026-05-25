var n=require('net'),c=require('crypto');
var s=n.createConnection({host:'127.0.0.1',port:9222},function(){
var k=c.randomBytes(16).toString('base64');
s.write('GET /devtools/page/1A921C09E2B9D8375602C61455FEF151 HTTP/1.1\r\nHost: 127.0.0.1:9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var b=Buffer.alloc(0),u=false;
s.on('data',function(d){
b=Buffer.concat([b,d]);
if(!u){if(b.toString().indexOf('101')>=0){u=true;b=Buffer.alloc(0);
  var cmd=JSON.stringify({id:1,method:'Page.reload',params:{ignoreCache:true}});
  var raw=Buffer.from(cmd,'utf8'),mk=c.randomBytes(4),mb=Buffer.alloc(raw.length);
  for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];
  var h=Buffer.alloc(6);h[0]=0x81;h[1]=0x80|raw.length;mk.copy(h,2);
  s.write(Buffer.concat([h,mb]));
  setTimeout(function(){try{s.destroy();}catch(_){}process.exit(0);},2000);
}}
});
});
