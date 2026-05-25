// W079-FIX1 v4: CDP DOM PROBE — simpler two-phase approach
var net = require('net');
var http = require('http');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var REPORT_PATH = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\.agentloophub\\reports\\w079_fix1_dom_probe.json';

var probeExpr = `(function(){
var r=[];var ap=true;
function p(n,d){r.push({check:n,status:'PASS',detail:d});}
function f(n,d){r.push({check:n,status:'FAIL',detail:d});ap=false;}
var row=document.querySelector('.supervisor-status-row-compact.monitor-interval-control');
if(!row){f('row','not found');return JSON.stringify({pass:false,results:r});}
p('row','found');
var sel=document.getElementById('supervisor-monitor-interval');
if(!sel){f('sel','not found');return JSON.stringify({pass:false,results:r});}
p('sel','value='+sel.value);
var pr=row.getBoundingClientRect();
var sr=sel.getBoundingClientRect();
var ss=window.getComputedStyle(sel);
var rs=window.getComputedStyle(row);
var sw=Math.round(sr.width);
if(sw>=80)p('sw',sw+'px');else f('sw',sw+'px <80');
var rm=Math.round(pr.right-sr.right);
if(rm>=8)p('rm',rm+'px');else f('rm',rm+'px <8 CLIPPED');
if(sr.left>=pr.left)p('left','ok');else f('left','extends');
var ov=row.scrollWidth>row.clientWidth+2;
if(!ov)p('ov','no overflow');else f('ov','overflow');
if(ss.display!=='none')p('disp',ss.display);else f('disp','none');
if(ss.visibility!=='hidden')p('vis',ss.visibility);else f('vis','hidden');
if(ss.flexGrow==='0')p('flex','flexGrow=0');else f('flex','flexGrow='+ss.flexGrow);
var p2=parseInt(ss.paddingRight)||0;
if(p2>=18)p('pad','right='+p2+'px');else if(p2>=8)p('pad','right='+p2+'px');else f('pad','right='+p2+'px');
if(rs.overflow==='visible')p('rov','visible');else f('rov',rs.overflow);
if(!document.querySelector('.bottom-panel,.footer-panel'))p('bp','no');else f('bp','found');
var as=document.getElementById('auditor-auto-status');
if(!as||as.style.display==='none')p('ar','hidden');else f('ar','visible');
return JSON.stringify({pass:ap,results:r,parentRect:{l:Math.round(pr.left),t:Math.round(pr.top),w:Math.round(pr.width),h:Math.round(pr.height),r:Math.round(pr.right),b:Math.round(pr.bottom)},selectRect:{l:Math.round(sr.left),t:Math.round(sr.top),w:Math.round(sr.width),h:Math.round(sr.height),r:Math.round(sr.right),b:Math.round(sr.bottom)},parentClientWidth:row.clientWidth,parentScrollWidth:row.scrollWidth,selectRightMarginPx:rm,selectWidth:sw,hasHorizontalOverflow:ov,computedStyle:{display:ss.display,visibility:ss.visibility,flex:ss.flex,flexGrow:ss.flexGrow,maxWidth:ss.maxWidth,minWidth:ss.minWidth,width:ss.width,paddingRight:ss.paddingRight,marginRight:ss.marginRight,rowOverflow:rs.overflow,rowDisplay:rs.display}});
})()`;

function wsFrame(opcode, payload) {
  var raw = Buffer.from(payload, 'utf8');
  var mk = crypto.randomBytes(4);
  var buf = Buffer.alloc(raw.length);
  for (var i = 0; i < raw.length; i++) buf[i] = raw[i] ^ mk[i % 4];
  var hdr;
  if (buf.length < 126) { hdr = Buffer.alloc(6); hdr[0] = 0x80 | opcode; hdr[1] = 0x80 | buf.length; mk.copy(hdr, 2); }
  else if (buf.length < 65536) { hdr = Buffer.alloc(8); hdr[0] = 0x80 | opcode; hdr[1] = 0x80 | 126; hdr.writeUInt16BE(buf.length, 2); mk.copy(hdr, 4); }
  else { hdr = Buffer.alloc(14); hdr[0] = 0x80 | opcode; hdr[1] = 0x80 | 127; hdr.writeBigUInt64BE(BigInt(buf.length), 2); mk.copy(hdr, 10); }
  return Buffer.concat([hdr, buf]);
}

function readFrame(buf) {
  if (buf.length < 2) return null;
  var op = buf[0] & 0x0f, msk = (buf[1] & 0x80) !== 0, len = buf[1] & 0x7f, off = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); off = 10; }
  var mkOff = off;
  if (msk) { off += 4; if (buf.length < off) return null; }
  if (buf.length < off + len) return null;
  var pl = Buffer.alloc(len);
  for (var i = 0; i < len; i++) pl[i] = msk ? buf[off + i] ^ buf[mkOff + (i % 4)] : buf[off + i];
  return { op: op, payload: pl.toString('utf8'), consumed: off + len };
}

async function main() {
  var report = { generated_at: new Date().toISOString(), pass: false, reason: [], error: null, parentRect: null, selectRect: null, parentClientWidth: 0, parentScrollWidth: 0, selectRightMarginPx: 0, selectWidth: 0, hasHorizontalOverflow: true, computedStyle: null, checks: [] };

  try {
    var targets = await new Promise(function(res, rej) {
      http.get('http://127.0.0.1:9222/json', function(r) { var d=''; r.on('data',function(c){d+=c;}); r.on('end',function(){try{res(JSON.parse(d));}catch(e){rej(e);}}); }).on('error',rej);
    });
    console.log('Targets: ' + targets.length);
    var page = targets.find(function(t){return t.type==='page'&&t.url&&t.url.indexOf('index.html')>=0;}) || targets.find(function(t){return t.type==='page';});
    if (!page || !page.webSocketDebuggerUrl) throw new Error('no page');
    console.log('Page: ' + page.title);

    var u = new URL(page.webSocketDebuggerUrl);
    var result = await new Promise(function(resolve, reject) {
      var sock = net.createConnection({host: u.hostname, port: u.port||9222}, function() {
        // Phase 1: HTTP upgrade
        var key = crypto.randomBytes(16).toString('base64');
        var upgrade = 'GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+(u.port||9222)+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+key+'\r\nSec-WebSocket-Version: 13\r\n\r\n';
        var buf = Buffer.alloc(0), upgraded = false, resultObj = null;
        var tid = setTimeout(function(){ try{sock.destroy();}catch(_){} reject(new Error('timeout')); }, 25000);

        function handleData(data) {
          buf = Buffer.concat([buf, data]);
          if (!upgraded) {
            var txt = buf.toString();
            var idx = txt.indexOf('\r\n\r\n');
            if (idx >= 0) {
              var hdr = txt.slice(0, idx);
              if (hdr.indexOf('101') < 0) { reject(new Error('upgrade failed: '+hdr.slice(0,100))); return; }
              console.log('Upgraded to WS');
              upgraded = true;
              buf = buf.slice(idx + 4); // consume HTTP response
            } else return;
          }
          // Phase 2: Process WebSocket frames
          while (true) {
            var frame = readFrame(buf);
            if (!frame) break;
            buf = buf.slice(frame.consumed);
            if (frame.op === 0x8) { clearTimeout(tid); reject(new Error('server closed')); return; }
            if (frame.op === 0x1) {
              try {
                var msg = JSON.parse(frame.payload);
                if (msg.id === 1) {
                  clearTimeout(tid);
                  if (msg.error) { reject(new Error(JSON.stringify(msg.error))); return; }
                  var val = msg.result && msg.result.result && msg.result.result.value;
                  if (val) {
                    try { resolve(JSON.parse(val)); } catch(e) { resolve(val); }
                  } else resolve(msg.result);
                  return;
                }
              } catch(e) { reject(e); return; }
            }
          }
        }

        sock.on('data', handleData);
        sock.on('error', function(e) { clearTimeout(tid); reject(e); });
        sock.write(upgrade);

        // Send CDP command after a short delay (upgrade should complete)
        setTimeout(function() {
          if (!upgraded) return;
          var cmd = JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:probeExpr,returnByValue:true}});
          sock.write(wsFrame(0x1, cmd));
        }, 500);
      });
      sock.on('error', reject);
    });

    console.log('Result: pass=' + (result && result.pass));
    report.pass = result && result.pass || false;
    if (result) {
      report.parentRect = result.parentRect; report.selectRect = result.selectRect;
      report.parentClientWidth = result.parentClientWidth; report.parentScrollWidth = result.parentScrollWidth;
      report.selectRightMarginPx = result.selectRightMarginPx; report.selectWidth = result.selectWidth;
      report.hasHorizontalOverflow = result.hasHorizontalOverflow; report.computedStyle = result.computedStyle;
      report.checks = result.results || [];
      if (!report.pass) report.reason = (result.results||[]).filter(function(r){return r.status==='FAIL';}).map(function(r){return r.check+': '+r.detail;});
    }
  } catch(e) {
    report.error = e.message; report.reason.push('ERROR: '+e.message);
    console.error('Error: ' + e.message);
  }

  var dir = path.dirname(REPORT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log('Report: ' + REPORT_PATH + ' PASS=' + report.pass);
  if (report.checks) report.checks.forEach(function(c) { console.log(' ['+c.status+'] '+c.check+': '+c.detail); });
  process.exit(report.pass ? 0 : 1);
}
main();
