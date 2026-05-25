var net=require('net'),crypto=require('crypto'),http=require('http'),fs=require('fs'),path=require('path');
var TD='C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
console.log('Starting CDP click test...');
http.get('http://127.0.0.1:9222/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){
var t=JSON.parse(d),p=t.find(function(x){return x.type==='page'});
if(!p){console.log('NO PAGE');process.exit(1);}
console.log('Target: '+p.title);
var u=new URL(p.webSocketDebuggerUrl);
var s=net.createConnection({host:u.hostname,port:9222},function(){
var k=crypto.randomBytes(16).toString('base64');
var upgrade='GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n';
s.write(upgrade);
var buf=Buffer.alloc(0),up=false;
s.on('data',function(d2){buf=Buffer.concat([buf,d2]);
if(!up){if(buf.toString().indexOf('101')>=0){up=true;console.log('WS UP');sendClick();}return;}
// parse frames
while(buf.length>=2){
var op=buf[0]&0xf,msk=(buf[1]&0x80)!==0,len=buf[1]&0x7f,off=2;
if(len===126){if(buf.length<4)break;len=buf.readUInt16BE(2);off=4;}
var mo=off;if(msk){off+=4;if(buf.length<off)break;}
if(buf.length<off+len)break;
var pl='';for(var i=0;i<len;i++)pl+=String.fromCharCode(msk?buf[off+i]^buf[mo+(i%4)]:buf[off+i]);
buf=buf.slice(off+len);
if(op===0x1){try{var msg=JSON.parse(pl);if(msg.id===1){console.log('CDP response: '+pl.slice(0,200));s.destroy();setTimeout(function(){process.exit(0);},500);}}catch(e){console.log('Parse err: '+e.message);}}
}
});
function sendClick(){
var cmd=JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'document.getElementById("start-loop").click(); "clicked"',returnByValue:true}});
var raw=Buffer.from(cmd,'utf8'),mk=crypto.randomBytes(4),mb=Buffer.alloc(raw.length);
for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];
var h=Buffer.alloc(6);h[0]=0x81;h[1]=0x80|raw.length;mk.copy(h,2);
s.write(Buffer.concat([h,mb]));
console.log('Click command sent');
}
setTimeout(function(){console.log('TIMEOUT');s.destroy();process.exit(1);},10000);
});
s.on('error',function(e){console.log('SOCK ERR: '+e.message);});
});
}).on('error',function(e){console.log('HTTP ERR: '+e.message);});
