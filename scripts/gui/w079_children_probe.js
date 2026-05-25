var n=require('net'),c=require('crypto'),s=n.createConnection({host:'127.0.0.1',port:9222},function(){
var k=c.randomBytes(16).toString('base64');
s.write('GET /devtools/page/1A921C09E2B9D8375602C61455FEF151 HTTP/1.1\r\nHost: 127.0.0.1:9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var b=Buffer.alloc(0),u=false;
s.on('data',function(d){
b=Buffer.concat([b,d]);
if(!u){if(b.toString().indexOf('101')>=0){u=true;b=Buffer.alloc(0);setTimeout(sendCmd,200);}else return;}
processFrames();
});
function processFrames(){
while(true){
if(b.length<2)break;var op=b[0]&0xf,m=(b[1]&0x80)!==0,ln=b[1]&0x7f,off=2;
if(ln===126){if(b.length<4)break;ln=b.readUInt16BE(2);off=4;}
else if(ln===127){if(b.length<10)break;ln=Number(b.readBigUInt64BE(2));off=10;}
var mo=off;if(m){off+=4;if(b.length<off)break;}
if(b.length<off+ln)break;
var pl=Buffer.alloc(ln);for(var i=0;i<ln;i++)pl[i]=m?b[off+i]^b[mo+(i%4)]:b[off+i];
b=b.slice(off+ln);
if(op===0x1){var msg=JSON.parse(pl.toString('utf8'));if(msg.id===1){console.log(msg.result.result.value);s.destroy();process.exit(0);}}
}
}
function wsFrame(payload){var raw=Buffer.from(payload,'utf8'),mk=c.randomBytes(4),buf=Buffer.alloc(raw.length);for(var i=0;i<raw.length;i++)buf[i]=raw[i]^mk[i%4];var h;if(buf.length<126){h=Buffer.alloc(6);h[0]=0x81;h[1]=0x80|buf.length;mk.copy(h,2);}return Buffer.concat([h,buf]);}
function sendCmd(){s.write(wsFrame(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'JSON.stringify(Array.from(document.querySelector(\".supervisor-status-row-compact\").children).map(function(c){var s=window.getComputedStyle(c);return{tag:c.tagName,cls:c.className,flex:s.flex,flexShrink:s.flexShrink,width:s.width,minWidth:s.minWidth,text:(c.textContent||\"\").slice(0,30)};}))',returnByValue:true}})));}
});
s.on('error',function(){process.exit(1);});
