// Direct IPC test v2 - cleaner prompt construction
var n=require('net'),c=require('crypto'),h=require('http'),fs=require('fs'),path=require('path');
var TD='C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var PR='Create subdirectory test_cdp_ipc. In it create hello.txt with exact content: IPC_TEST_OK. Worker writes builder_result. Reviewer checks and returns DONE.';

h.get('http://127.0.0.1:9222/json',function(r){var d='';r.on('data',function(c2){d+=c2});r.on('end',function(){
var t=JSON.parse(d),p=t.find(function(x){return x.type==='page'});
if(!p){console.log('NO PAGE');process.exit(1);}
var u=new URL(p.webSocketDebuggerUrl);
var s=n.createConnection({host:u.hostname,port:9222},function(){
var k=c.randomBytes(16).toString('base64');
s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':9222\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var b=Buffer.alloc(0),up=false,mid=0,pending={};
s.on('data',function(d2){b=Buffer.concat([b,d2]);
if(!up){var txt=b.toString();if(txt.indexOf('101')>=0){up=true;b=b.slice(txt.indexOf('\r\n\r\n')+4);go();}return;}
while(true){if(b.length<2)break;var op=b[0]&0xf,msk=(b[1]&0x80)!==0,len=b[1]&0x7f,off=2;
if(len===126){if(b.length<4)break;len=b.readUInt16BE(2);off=4}
else if(len===127){if(b.length<10)break;len=Number(b.readBigUInt64BE(2));off=10}
var mo=off;if(msk){off+=4;if(b.length<off)break}
if(b.length<off+len)break;
var pl='';for(var i=0;i<len;i++)pl+=String.fromCharCode(msk?b[off+i]^b[mo+(i%4)]:b[off+i]);
b=b.slice(off+len);
if(op===0x1){try{var msg=JSON.parse(pl);if(msg.id&&pending[msg.id])pending[msg.id](msg)}catch(_){}}
}});
function wsSend(pl){var raw=Buffer.from(pl,'utf8'),mk=c.randomBytes(4),mb=Buffer.alloc(raw.length);for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];var h2=Buffer.alloc(6);h2[0]=0x81;h2[1]=0x80|raw.length;mk.copy(h2,2);s.write(Buffer.concat([h2,mb]));}
function call(method,params){return new Promise(function(res,rej){var id=++mid;pending[id]=function(m){delete pending[id];if(m.error)rej(new Error(JSON.stringify(m.error)));else res(m.result);};wsSend(JSON.stringify({id:id,method:method,params:params||{}}));});}

async function go(){
  try{
    // Just do a simple eval to test connectivity and then click start
    var r1=await call('Runtime.evaluate',{expression:'document.getElementById("start-loop").click(); "clicked"',returnByValue:true});
    console.log('Click result: '+r1.result.value);

    // Wait for run
    console.log('Waiting for run (max 5min)...');
    var runsDir=path.join(TD,'.agentloophub','runs');
    var start=Date.now();
    while(Date.now()-start<300000){
      await new Promise(function(r){setTimeout(r,3000);});
      try{
        var entries=fs.readdirSync(runsDir,{withFileTypes:true});
        var runs=entries.filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).sort(function(a,b){return fs.statSync(path.join(runsDir,b.name)).birthtimeMs-fs.statSync(path.join(runsDir,a.name)).birthtimeMs;});
        if(runs.length>0){
          var rp=path.join(runsDir,runs[0].name);
          var sp=path.join(rp,'state.json');
          if(fs.existsSync(sp)){
            var state=JSON.parse(fs.readFileSync(sp,'utf8'));
            var st=state.phase;if(state.done)st='FINISHED';else if(state.blocked)st='BLOCKED';
            process.stdout.write('['+Math.round((Date.now()-start)/1000)+'s] '+st+' b='+(state.builderResults||[]).length+' a='+(state.auditorResults||[]).length+'  \r');
            if(st==='FINISHED'||st==='BLOCKED'||st==='HUMAN_REQUIRED'){
              console.log('\nDONE: '+st+' reason='+(state.blockedReason||'none'));
              process.exit(st==='FINISHED'?0:1);
            }
          }
        }
      }catch(_){}
    }
    console.log('\nTIMEOUT');
    process.exit(1);
  }catch(e){console.log('ERROR: '+e.message);process.exit(1);}
}
});
});
}).on('error',function(e){console.log('ERR: '+e.message);process.exit(1);});
