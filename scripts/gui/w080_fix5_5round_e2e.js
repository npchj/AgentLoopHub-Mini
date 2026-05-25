// W080-FIX5: 5-round CDP E2E — one folder + one file per round
var net=require('net'),http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
var H='127.0.0.1',P=9222,TD='C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var ROUNDS=[
  {r:1,folder:'task_01',file:'hello.txt',content:'ROUND_01_DONE'},
  {r:2,folder:'task_02',file:'hello.txt',content:'ROUND_02_DONE'},
  {r:3,folder:'task_03',file:'hello.txt',content:'ROUND_03_DONE'},
  {r:4,folder:'task_04',file:'hello.txt',content:'ROUND_04_DONE'},
  {r:5,folder:'task_05',file:'hello.txt',content:'ROUND_05_DONE'}
];
function prompt(rd){return '在当前 targetDir 内：\n1. 创建子目录 '+rd.folder+'\n2. 在该目录下创建文件 '+rd.file+'\n3. 文件内容必须恰好是 '+rd.content+'（无换行、无多余字符）\n\n完成后 Worker 写合法 builder_result。\nReviewer 审查文件存在且内容正确，返回 DONE+done=true。';}
function expected(rd){return rd.content;}

// CDP helpers
function wsFrame(op,pl){var r=Buffer.from(pl,'utf8'),mk=crypto.randomBytes(4),b=Buffer.alloc(r.length);for(var i=0;i<r.length;i++)b[i]=r[i]^mk[i%4];var h;if(b.length<126){h=Buffer.alloc(6);h[0]=0x80|op;h[1]=0x80|b.length;mk.copy(h,2);}else if(b.length<65536){h=Buffer.alloc(8);h[0]=0x80|op;h[1]=0x80|126;h.writeUInt16BE(b.length,2);mk.copy(h,4);}else{h=Buffer.alloc(14);h[0]=0x80|op;h[1]=0x80|127;h.writeBigUInt64BE(BigInt(b.length),2);mk.copy(h,10);}return Buffer.concat([h,b]);}
function readFrame(buf){if(buf.length<2)return null;var op=buf[0]&0xf,m=(buf[1]&0x80)!==0,len=buf[1]&0x7f,off=2;if(len===126){if(buf.length<4)return null;len=buf.readUInt16BE(2);off=4;}else if(len===127){if(buf.length<10)return null;len=Number(buf.readBigUInt64BE(2));off=10;}var mo=off;if(m){off+=4;if(buf.length<off)return null;}if(buf.length<off+len)return null;var pl=Buffer.alloc(len);for(var i=0;i<len;i++)pl[i]=m?buf[off+i]^buf[mo+(i%4)]:buf[off+i];return{op:op,payload:pl.toString('utf8'),consumed:off+len};}

function getTargets(){return new Promise(function(res,rej){http.get('http://'+H+':'+P+'/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej);});}
function cdpConnect(wsUrl){return new Promise(function(res,rej){var u=new URL(wsUrl);var s=net.createConnection({host:u.hostname,port:P},function(){var k=crypto.randomBytes(16).toString('base64');s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+P+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');var buf=Buffer.alloc(0),up=false,mid=0,pending={};s.on('data',function(d){buf=Buffer.concat([buf,d]);if(!up){if(buf.toString().indexOf('101')>=0){up=true;buf=Buffer.alloc(0);}return;}while(true){var f=readFrame(buf);if(!f)break;buf=buf.slice(f.consumed);if(f.op===0x1){try{var m=JSON.parse(f.payload);if(m.id&&pending[m.id]){pending[m.id](m);delete pending[m.id];}}catch(_){}}}});res({send:function(method,params){return new Promise(function(res2,rej2){var id=++mid;pending[id]=function(m){if(m.error)rej2(new Error(JSON.stringify(m.error)));else res2(m.result);};s.write(wsFrame(0x1,JSON.stringify({id:id,method:method,params:params||{}})));})},close:function(){try{s.destroy()}catch(_){}}});});s.on('error',rej);});}

async function main(){
  var all=[];
  var targets=await getTargets();
  var page=targets.find(function(t){return t.type==='page'&&t.url&&t.url.indexOf('index.html')>=0;})||targets.find(function(t){return t.type==='page';});
  if(!page)throw new Error('no page');
  var cdp=await cdpConnect(page.webSocketDebuggerUrl);
  async function evalJS(expr){var r=await cdp.send('Runtime.evaluate',{expression:expr,returnByValue:true});return r&&r.result?r.result.value:null;}
  console.log('CDP connected. Starting 5 rounds...\n');

  for(var ri=0;ri<ROUNDS.length;ri++){
    var rd=ROUNDS[ri];
    console.log('=== ROUND '+rd.r+' === folder='+rd.folder+' file='+rd.file+' content='+rd.content);
    var pr=prompt(rd);
    var safe=JSON.stringify(pr);

    // Inject prompt
    await evalJS("var t=document.getElementById('project-plan');t.focus();t.value='';t.dispatchEvent(new Event('input',{bubbles:true}));t.value="+safe+";t.dispatchEvent(new Event('input',{bubbles:true}));t.blur();");
    var rb=await evalJS("document.getElementById('project-plan').value");
    if(!rb||rb.indexOf(rd.folder)<0){console.log('ROUND '+rd.r+': PROMPT INJECTION FAILED');all.push({round:rd.r,pass:false,reason:'PROMPT_FAIL'});continue;}

    // Set providers
    await evalJS("document.getElementById('project-dir').value='"+TD.replace(/\\/g,'\\\\')+"';");
    await evalJS("var s=document.getElementById('builder-select');s.value='opencode';s.dispatchEvent(new Event('change',{bubbles:true}));");
    await evalJS("var s=document.getElementById('auditor-select');s.value='claude';s.dispatchEvent(new Event('change',{bubbles:true}));");

    // Click Start
    await evalJS("document.getElementById('start-loop').click();");
    var clickTime=Date.now();
    console.log('  Started. Waiting for FINISHED...');

    // Poll for completion
    var runsDir=path.join(TD,'.agentloophub','runs');
    var prev='';try{var pe=fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).map(function(e){return e.name;}).sort().reverse();prev=pe[0]||'';}catch(_){}
    var done=false,latestRun='',status='',bc=0,ac=0;
    while(Date.now()-clickTime<540000){
      await new Promise(function(r){setTimeout(r,5000);});
      try{
        var entries=fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).map(function(e){return e.name;}).sort().reverse();
        if(entries.length===0||(entries[0]===prev&&Date.now()-clickTime<30000))continue;
        latestRun=path.join(runsDir,entries[0]);
        var sp=path.join(latestRun,'state.json');
        if(!fs.existsSync(sp))continue;
        var state=JSON.parse(fs.readFileSync(sp,'utf8'));
        var st=state.phase;if(state.done)st='FINISHED';else if(state.blocked)st='BLOCKED';else if(state.humanRequired)st='HUMAN_REQUIRED';
        bc=(state.builderResults||[]).length;ac=(state.auditorResults||[]).length;
        console.log('  ['+Math.round((Date.now()-clickTime)/1000)+'s] '+st+' b='+bc+' a='+ac+(state.blockedReason?' blocked:'+state.blockedReason:''));
        if(state.phase==='DONE'||state.phase==='BLOCKED'||state.phase==='HUMAN_REQUIRED'||state.phase==='RUNTIME_ERROR'){done=true;status=st;break;}
      }catch(_){}
    }

    // Verify
    var bizPath=path.join(TD,rd.folder,rd.file);
    var fileOk=false,fileContent='';
    if(fs.existsSync(bizPath)){fileContent=fs.readFileSync(bizPath,'utf8').trim();fileOk=fileContent===expected(rd);}
    var pass=status==='FINISHED'&&bc>=1&&ac>=1&&fileOk;
    console.log('  RESULT: '+(pass?'PASS':'FAIL')+' status='+status+' fileOk='+fileOk+' fileContent='+(fileContent||'(missing)').slice(0,30));
    all.push({round:rd.r,folder:rd.folder,file:rd.file,expected:expected(rd),status:status,runDir:latestRun,builderCount:bc,auditorCount:ac,fileExists:fs.existsSync(bizPath),fileContent:fileContent,pass:pass});
  }

  // Summary
  var passed=all.filter(function(r){return r.pass;}).length;
  console.log('\n=== SUMMARY: '+passed+'/'+all.length+' PASS ===');
  all.forEach(function(r){console.log('Round '+r.round+': '+(r.pass?'PASS':'FAIL')+' status='+r.status+' file='+(r.fileContent||'?').slice(0,25));});

  // Save report
  var rp=path.join(TD,'.agentloophub','reports','w080_fix5_5round_report.json');
  var rd2=path.dirname(rp);if(!fs.existsSync(rd2))fs.mkdirSync(rd2,{recursive:true});
  fs.writeFileSync(rp,JSON.stringify({generated:new Date().toISOString(),rounds:all.length,passed:passed,results:all},null,2));
  console.log('Report: '+rp);
  try{cdp.close();}catch(_){}
  process.exit(passed===all.length?0:1);
}
main();
