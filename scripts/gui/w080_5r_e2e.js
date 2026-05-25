// 5-round CDP E2E with continuous monitoring
var net=require('net'),crypto=require('crypto'),http=require('http'),fs=require('fs'),path=require('path');
var CDP_HOST='127.0.0.1',CDP_PORT=9222,TD='C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

var ROUNDS=[
  {r:1,folder:'step_01',file:'done.txt',content:'STEP_01_OK'},
  {r:2,folder:'step_02',file:'done.txt',content:'STEP_02_OK'},
  {r:3,folder:'step_03',file:'done.txt',content:'STEP_03_OK'},
  {r:4,folder:'step_04',file:'done.txt',content:'STEP_04_OK'},
  {r:5,folder:'step_05',file:'done.txt',content:'STEP_05_OK'}
];

function prompt(rd){
  return '在当前 targetDir 内：\n'+
    '1. 创建子目录 '+rd.folder+'\n'+
    '2. 在该目录下创建文件 '+rd.file+'\n'+
    '3. 文件内容必须恰好是 '+rd.content+'（无换行、无多余字符）\n\n'+
    '完成后 Worker 写合法 builder_result。\n'+
    'Reviewer 审查文件存在且内容正确，返回 DONE+done=true。';
}

// CDP WebSocket helpers
function wsFrame(payload){
  var raw=Buffer.from(payload,'utf8'),mk=crypto.randomBytes(4),mb=Buffer.alloc(raw.length);
  for(var i=0;i<raw.length;i++)mb[i]=raw[i]^mk[i%4];
  var h=Buffer.alloc(6);h[0]=0x81;h[1]=0x80|raw.length;mk.copy(h,2);
  return Buffer.concat([h,mb]);
}
function readFrame(buf){
  if(buf.length<2)return null;
  var op=buf[0]&0xf,msk=(buf[1]&0x80)!==0,len=buf[1]&0x7f,off=2;
  if(len===126){if(buf.length<4)return null;len=buf.readUInt16BE(2);off=4;}
  else if(len===127){if(buf.length<10)return null;len=Number(buf.readBigUInt64BE(2));off=10;}
  var mo=off;if(msk){off+=4;if(buf.length<off)return null;}
  if(buf.length<off+len)return null;
  var pl=Buffer.alloc(len);
  for(var i=0;i<len;i++)pl[i]=msk?buf[off+i]^buf[mo+(i%4)]:buf[off+i];
  return{op:op,payload:pl.toString('utf8'),consumed:off+len};
}
function getTargets(){
  return new Promise(function(res,rej){
    http.get('http://'+CDP_HOST+':'+CDP_PORT+'/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej);
  });
}
function cdpConnect(wsUrl){
  return new Promise(function(res,rej){
    var u=new URL(wsUrl);
    var s=net.createConnection({host:u.hostname,port:CDP_PORT},function(){
      var k=crypto.randomBytes(16).toString('base64');
      s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+CDP_PORT+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
      var buf=Buffer.alloc(0),up=false,mid=0,pending={};
      s.on('data',function(d){buf=Buffer.concat([buf,d]);
        if(!up){var txt=buf.toString();if(txt.indexOf('101')>=0){up=true;buf=buf.slice(txt.indexOf('\r\n\r\n')+4);}return;}
        while(true){var f=readFrame(buf);if(!f)break;buf=buf.slice(f.consumed);
          if(f.op===0x1){try{var m=JSON.parse(f.payload);if(m.id&&pending[m.id]){pending[m.id](m);delete pending[m.id];}}catch(_){}
        }}
      });
      res({send:function(method,params){return new Promise(function(res2,rej2){
        var id=++mid;pending[id]=function(m){if(m.error)rej2(new Error(JSON.stringify(m.error)));else res2(m.result);};
        s.write(wsFrame(JSON.stringify({id:id,method:method,params:params||{}})));
      })},close:function(){try{s.destroy()}catch(_){}}});
    });
    s.on('error',rej);
  });
}

async function main(){
  console.log('=== 5-ROUND CDP E2E ===\n');
  var targets=await getTargets();
  var page=targets.find(function(t){return t.type==='page'&&t.url&&t.url.indexOf('index.html')>=0;})||targets.find(function(t){return t.type==='page';});
  var cdp=await cdpConnect(page.webSocketDebuggerUrl);
  async function evalJS(expr){var r=await cdp.send('Runtime.evaluate',{expression:expr,returnByValue:true});return r&&r.result?r.result.value:null;}
  console.log('CDP connected\n');

  var all=[];
  var runsDir=path.join(TD,'.agentloophub','runs');

  for(var ri=0;ri<ROUNDS.length;ri++){
    var rd=ROUNDS[ri];
    console.log('=== ROUND '+rd.r+'/'+ROUNDS.length+' === folder='+rd.folder+' file='+rd.file+' content='+rd.content);
    var pr=prompt(rd);

    // Set providers + prompt + targetDir
    await evalJS("document.getElementById('project-dir').value='"+TD.replace(/\\/g,'\\\\')+"';");
    await evalJS("var s=document.getElementById('builder-select');s.value='opencode';s.dispatchEvent(new Event('change',{bubbles:true}));");
    await evalJS("var s=document.getElementById('auditor-select');s.value='claude';s.dispatchEvent(new Event('change',{bubbles:true}));");
    var safe=JSON.stringify(pr);
    await evalJS("var t=document.getElementById('project-plan');t.focus();t.value='';t.dispatchEvent(new Event('input',{bubbles:true}));t.value="+safe+";t.dispatchEvent(new Event('input',{bubbles:true}));t.blur();");

    // Readback verify
    var rb=await evalJS("document.getElementById('project-plan').value");
    if(!rb||rb.indexOf(rd.content)<0){console.log('  PROMPT FAIL');all.push({round:rd.r,pass:false,reason:'PROMPT'});continue;}
    console.log('  Prompt OK');

    // Click Start
    var prev='';try{var pe=fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).sort().reverse();prev=pe[0]||'';}catch(_){}
    await evalJS("document.getElementById('start-loop').click();");
    console.log('  Start clicked, waiting...');
    var clickTime=Date.now();
    var done=false,status='',latestRun='',bc=0,ac=0;
    while(Date.now()-clickTime<540000){
      await new Promise(function(r){setTimeout(r,3000);});
      try{
        var entries=fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).sort().reverse();
        if(entries.length===0||(entries[0]===prev&&Date.now()-clickTime<30000))continue;
        latestRun=path.join(runsDir,entries[0]);
        var sp=path.join(latestRun,'state.json');
        if(!fs.existsSync(sp))continue;
        var state=JSON.parse(fs.readFileSync(sp,'utf8'));
        var st=state.phase;if(state.done)st='FINISHED';else if(state.blocked)st='BLOCKED';else if(state.humanRequired)st='HUMAN_REQUIRED';
        bc=(state.builderResults||[]).length;ac=(state.auditorResults||[]).length;
        process.stdout.write('  ['+Math.round((Date.now()-clickTime)/1000)+'s] '+st+' b='+bc+' a='+ac+(state.blockedReason?' '+state.blockedReason:'')+'   \r');
        if(state.phase==='DONE'||state.phase==='BLOCKED'||state.phase==='HUMAN_REQUIRED'||state.phase==='RUNTIME_ERROR'){done=true;status=st;break;}
      }catch(_){}
    }
    console.log('');

    // Verify business file
    var bizPath=path.join(TD,rd.folder,rd.file);
    var fileOk=false,fileContent='';
    if(fs.existsSync(bizPath)){fileContent=fs.readFileSync(bizPath,'utf8').trim();fileOk=fileContent===rd.content;}
    var pass=status==='FINISHED'&&bc>=1&&ac>=1&&fileOk;
    console.log('  RESULT: '+(pass?'PASS':'FAIL')+' status='+status+' fileOk='+fileOk+' file='+(fileContent||'?').slice(0,25));
    all.push({round:rd.r,status:status,builderCount:bc,auditorCount:ac,fileOk:fileOk,fileContent:fileContent,pass:pass,runDir:latestRun});
  }

  // Summary
  var passed=all.filter(function(r){return r.pass;}).length;
  console.log('\n=== '+passed+'/'+ROUNDS.length+' PASS ===');
  all.forEach(function(r){console.log('R'+r.round+': '+(r.pass?'PASS':'FAIL')+' '+r.status+' file='+(r.fileContent||'?').slice(0,25));});

  // Save report
  var rp=path.join(TD,'.agentloophub','reports','w080_fix5_5round.json');
  var rd2=path.dirname(rp);if(!fs.existsSync(rd2))fs.mkdirSync(rd2,{recursive:true});
  fs.writeFileSync(rp,JSON.stringify({generated:new Date().toISOString(),rounds:ROUNDS.length,passed:passed,results:all},null,2));
  console.log('Report: '+rp);
  try{cdp.close();}catch(_){}
  process.exit(passed===ROUNDS.length?0:1);
}
main();
