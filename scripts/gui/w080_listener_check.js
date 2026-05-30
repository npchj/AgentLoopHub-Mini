// Check if start-loop click listener is registered
var net=require('net'),crypto=require('crypto'),http=require('http');
var H='127.0.0.1',P=9222;

function wsFrame(op,pl){var r=Buffer.from(pl,'utf8'),mk=crypto.randomBytes(4),b=Buffer.alloc(r.length);for(var i=0;i<r.length;i++)b[i]=r[i]^mk[i%4];var h;if(b.length<126){h=Buffer.alloc(6);h[0]=0x80|op;h[1]=0x80|b.length;mk.copy(h,2);}else if(b.length<65536){h=Buffer.alloc(8);h[0]=0x80|op;h[1]=0x80|126;h.writeUInt16BE(b.length,2);mk.copy(h,4);}else{h=Buffer.alloc(14);h[0]=0x80|op;h[1]=0x80|127;h.writeBigUInt64BE(BigInt(b.length),2);mk.copy(h,10);}return Buffer.concat([h,b]);}
function readF(buf){if(buf.length<2)return null;var op=buf[0]&0xf,msk=(buf[1]&0x80)!==0,len=buf[1]&0x7f,off=2;if(len===126){if(buf.length<4)return null;len=buf.readUInt16BE(2);off=4;}else if(len===127){if(buf.length<10)return null;len=Number(buf.readBigUInt64BE(2));off=10;}var mo=off;if(msk){off+=4;if(buf.length<off)return null;}if(buf.length<off+len)return null;var pl=Buffer.alloc(len);for(var i=0;i<len;i++)pl[i]=msk?buf[off+i]^buf[mo+(i%4)]:buf[off+i];return{op:op,payload:pl.toString('utf8'),consumed:off+len};}

http.get('http://'+H+':'+P+'/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){
var t=JSON.parse(d),p=t.find(function(x){return x.type==='page'});
var u=new URL(p.webSocketDebuggerUrl);
var s=net.createConnection({host:u.hostname,port:P},function(){
var k=crypto.randomBytes(16).toString('base64');
s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+P+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var b=Buffer.alloc(0),up=false,mid=0,pend={};
s.on('data',function(d2){b=Buffer.concat([b,d2]);
if(!up){if(b.toString().indexOf('101')>=0){up=true;b=b.slice(b.toString().indexOf('\r\n\r\n')+4);setTimeout(go,500);}return;}
while(true){var f=readF(b);if(!f)break;b=b.slice(f.consumed);
if(f.op===0x1){try{var m=JSON.parse(f.payload);if(m.id&&pend[m.id]){pend[m.id](m);delete pend[m.id];}}catch(_){}}
}});
function send(m,p){return new Promise(function(res,rej){var id=++mid;pend[id]=function(m2){if(m2.error)rej(new Error(JSON.stringify(m2.error)));else res(m2.result);};s.write(wsFrame(0x1,JSON.stringify({id:id,method:m,params:p||{}})));});}
async function go(){
  try{
    // Check if click listener is registered (via getEventListeners equivalent)
    var r1=await send('Runtime.evaluate',{expression:'window.__CDP_MYTEST=0;var btn=document.getElementById("start-loop");btn.addEventListener("click",function(){window.__CDP_MYTEST=1;}, {once:true}); "debug added"',returnByValue:true});
    console.log('Add debug: '+r1.result.value);
    await send('Runtime.evaluate',{expression:'document.getElementById("start-loop").click();',returnByValue:true});
    console.log('Clicked');
    await new Promise(function(r){setTimeout(r,1000);});
    var r2=await send('Runtime.evaluate',{expression:'JSON.stringify({myTest:window.__CDP_MYTEST})',returnByValue:true});
    console.log('My listener fired: '+r2.result.value);
    // Check if global loop start callback exists
    var r3=await send('Runtime.evaluate',{expression:'JSON.stringify({apiExists:!!window.agentLoopHub,loopStartExists:!!(window.agentLoopHub&&window.agentLoopHub.loop&&window.agentLoopHub.loop.start),btnExists:!!document.getElementById("start-loop")})',returnByValue:true});
    console.log('API check: '+r3.result.value);
    process.exit(0);
  }catch(e){console.log('ERR: '+e.message);process.exit(1);}
}
});
});
}).on('error',function(){process.exit(1);});
