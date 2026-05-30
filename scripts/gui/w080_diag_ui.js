var n=require('net'),c=require('crypto'),h=require('http');
h.get('http://127.0.0.1:9222/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){
var t=JSON.parse(d),p=t.find(function(x){return x.type==='page'});
var u=new URL(p.webSocketDebuggerUrl);
var s=n.createConnection({host:u.hostname,port:9222},function(){
var k=c.randomBytes(16).toString('base64');
s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var b=Buffer.alloc(0),up=false,pending={};
s.on('data',function(d){b=Buffer.concat([b,d]);
if(!up){if(b.toString().indexOf('101')>=0){up=true;b=Buffer.alloc(0);send(1,'Runtime.evaluate',{expression:'JSON.stringify({plan:document.getElementById(\"project-plan\")?document.getElementById(\"project-plan\").value.slice(0,80):\"MISSING\",startBtn:!!document.getElementById(\"start-loop\"),builder:document.getElementById(\"builder-select\")?document.getElementById(\"builder-select\").value:\"\",auditor:document.getElementById(\"auditor-select\")?document.getElementById(\"auditor-select\").value:\"\",dir:document.getElementById(\"project-dir\")?document.getElementById(\"project-dir\").value:\"\"})',returnByValue:true});}return;}
while(true){if(b.length<2)break;var op=b[0]&0xf;var ln=b[1]&0x7f;var off=2;if(ln===126){if(b.length<4)break;ln=b.readUInt16BE(2);off=4;}var m=(b[1]&0x80)!==0;var mo=off;if(m){off+=4;if(b.length<off)break;}if(b.length<off+ln)break;var pl='';for(var i=0;i<ln;i++)pl+=String.fromCharCode(m?b[off+i]^b[mo+(i%4)]:b[off+i]);b=b.slice(off+ln);if(op===0x1){var msg=JSON.parse(pl);if(msg.id&&pending[msg.id]){pending[msg.id](msg);delete pending[msg.id];if(msg.id===1){try{s.destroy()}catch(_){}process.exit(0);}}}}
});
function send(id,method,params){pending[id]=function(m){if(m.error)console.log('ERR:'+JSON.stringify(m.error));else{var v=m.result&&m.result.result&&m.result.result.value;console.log(v||'no value');}};var raw=Buffer.from(JSON.stringify({id:id,method:method,params:params}),'utf8');var mk=c.randomBytes(4),mb=Buffer.alloc(raw.length);for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];var h2=Buffer.alloc(6);h2[0]=0x81;h2[1]=0x80|raw.length;mk.copy(h2,2);s.write(Buffer.concat([h2,mb]));}
});
});
}).on('error',function(e){console.log('ERR:'+e.message)});
