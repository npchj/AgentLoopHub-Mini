// Minimal CDP click → verify run creation
var net=require('net'),crypto=require('crypto'),http=require('http'),fs=require('fs'),path=require('path');
var H='127.0.0.1',P=9222,TD='C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

function wsFrame(pl){var raw=Buffer.from(pl,'utf8'),mk=crypto.randomBytes(4),mb=Buffer.alloc(raw.length);for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];var h=Buffer.alloc(6);h[0]=0x81;h[1]=0x80|raw.length;mk.copy(h,2);return Buffer.concat([h,mb]);}
function readFrame(buf){if(buf.length<2)return null;var op=buf[0]&0xf,msk=(buf[1]&0x80)!==0,len=buf[1]&0x7f,off=2;if(len===126){if(buf.length<4)return null;len=buf.readUInt16BE(2);off=4;}else if(len===127){if(buf.length<10)return null;len=Number(buf.readBigUInt64BE(2));off=10;}var mo=off;if(msk){off+=4;if(buf.length<off)return null;}if(buf.length<off+len)return null;var pl=Buffer.alloc(len);for(var i=0;i<len;i++)pl[i]=msk?buf[off+i]^buf[mo+(i%4)]:buf[off+i];return{op:op,payload:pl.toString('utf8'),consumed:off+len};}

http.get('http://'+H+':'+P+'/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){
var t=JSON.parse(d),p=t.find(function(x){return x.type==='page'});
var u=new URL(p.webSocketDebuggerUrl);
var s=net.createConnection({host:u.hostname,port:P},function(){
var k=crypto.randomBytes(16).toString('base64');
s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+P+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
var buf=Buffer.alloc(0),up=false,mid=0,pending={};
s.on('data',function(d2){buf=Buffer.concat([buf,d2]);
if(!up){if(buf.toString().indexOf('101')>=0){up=true;buf=buf.slice(buf.toString().indexOf('\r\n\r\n')+4);go();}return;}
while(true){var f=readFrame(buf);if(!f)break;buf=buf.slice(f.consumed);if(f.op===0x1){try{var m=JSON.parse(f.payload);if(m.id&&pending[m.id]){pending[m.id](m);delete pending[m.id];}}catch(_){}}}
});
function sendCmd(method,params){
  return new Promise(function(res,rej){
    var id=++mid;pending[id]=function(m){if(m.error)rej(new Error(JSON.stringify(m.error)));else res(m.result);};
    s.write(wsFrame(JSON.stringify({id:id,method:method,params:params||{}})));
  });
}
async function go(){
  try{
    // Step 1: Set prompt, providers
    await sendCmd('Runtime.evaluate',{expression:"document.getElementById('project-dir').value='"+TD.replace(/\\/g,'\\\\')+"';",returnByValue:true});
    await sendCmd('Runtime.evaluate',{expression:"document.getElementById('builder-select').value='opencode';document.getElementById('builder-select').dispatchEvent(new Event('change',{bubbles:true}));",returnByValue:true});
    await sendCmd('Runtime.evaluate',{expression:"document.getElementById('auditor-select').value='claude';document.getElementById('auditor-select').dispatchEvent(new Event('change',{bubbles:true}));",returnByValue:true});
    await sendCmd('Runtime.evaluate',{expression:"var t=document.getElementById('project-plan');t.value='Create folder test1 with file ok.txt containing: HELLO_WORLD';t.dispatchEvent(new Event('input',{bubbles:true}));",returnByValue:true});
    console.log('UI configured');

    // Step 2: Verify button exists and check click
    var btnInfo=await sendCmd('Runtime.evaluate',{expression:"JSON.stringify({btn:!!document.getElementById('start-loop'),btnText:document.getElementById('start-loop')?document.getElementById('start-loop').textContent:'?',planLen:document.getElementById('project-plan')?document.getElementById('project-plan').value.length:0,onclickType:typeof document.getElementById('start-loop').onclick})",returnByValue:true});
    console.log('Button: '+btnInfo.result.value);

    // Step 3: Click
    console.log('Clicking...');
    var clickResult=await sendCmd('Runtime.evaluate',{expression:"document.getElementById('start-loop').click();",returnByValue:true});
    console.log('Click returned: '+JSON.stringify(clickResult.result));

    // Step 4: Wait and check for runs
    var runsDir=path.join(TD,'.agentloophub','runs');
    for(var i=0;i<30;i++){
      await new Promise(function(r){setTimeout(r,2000);});
      try{
        if(!fs.existsSync(runsDir)){console.log('  ['+((i+1)*2)+'s] no runs dir');continue;}
        var entries=fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).sort().reverse();
        if(entries.length===0){console.log('  ['+((i+1)*2)+'s] runs dir empty');continue;}
        var rp=path.join(runsDir,entries[0].name);
        var sp=path.join(rp,'state.json');
        if(fs.existsSync(sp)){
          var state=JSON.parse(fs.readFileSync(sp,'utf8'));
          console.log('  ['+((i+1)*2)+'s] '+entries[0].name+' phase='+state.phase);
          if(state.phase!=='IDLE')break;
        }
      }catch(_){}
    }
    s.destroy();
    console.log('Done');
    process.exit(0);
  }catch(e){console.log('ERR: '+e.message);process.exit(1);}
}
});
});
}).on('error',function(e){console.log('HTTP ERR: '+e.message)});
