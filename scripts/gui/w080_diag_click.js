// CDP diagnostic: verify Start button click works
var net = require('net'), crypto = require('crypto'), http = require('http');
var fs = require('fs'), path = require('path');
var H = '127.0.0.1', P = 9222, TD = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

function wsFrame(payload) {
  var raw = Buffer.from(payload, 'utf8'), mk = crypto.randomBytes(4);
  var mb = Buffer.alloc(raw.length);
  for (var i = 0; i < raw.length; i++) mb[i] = raw[i] ^ mk[i % 4];
  var h = Buffer.alloc(6); h[0] = 0x81; h[1] = 0x80 | raw.length; mk.copy(h, 2);
  return Buffer.concat([h, mb]);
}
function readFrame(buf) {
  if (buf.length < 2) return null;
  var op = buf[0] & 0xf, msk = (buf[1] & 0x80) !== 0, len = buf[1] & 0x7f, off = 2;
  if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); off = 10; }
  var mo = off; if (msk) { off += 4; if (buf.length < off) return null; }
  if (buf.length < off + len) return null;
  var pl = Buffer.alloc(len);
  for (var i = 0; i < len; i++) pl[i] = msk ? buf[off + i] ^ buf[mo + (i % 4)] : buf[off + i];
  return { op: op, payload: pl.toString('utf8'), consumed: off + len };
}

http.get('http://' + H + ':' + P + '/json', function(res) {
  var d = ''; res.on('data', function(c) { d += c; }); res.on('end', function() {
    var targets = JSON.parse(d);
    var page = targets.find(function(t) { return t.type === 'page' && t.url && t.url.indexOf('index.html') >= 0; }) ||
               targets.find(function(t) { return t.type === 'page'; });
    if (!page) { console.log('NO PAGE'); process.exit(1); }
    var u = new URL(page.webSocketDebuggerUrl);
    var sock = net.createConnection({ host: u.hostname, port: P }, function() {
      var key = crypto.randomBytes(16).toString('base64');
      sock.write('GET ' + u.pathname + ' HTTP/1.1\r\nHost: ' + u.hostname + ':' + P +
        '\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ' + key +
        '\r\nSec-WebSocket-Version: 13\r\n\r\n');
      var buf = Buffer.alloc(0), up = false, mid = 0, pending = {};

      function send(method, params) {
        return new Promise(function(resolve, reject) {
          var id = ++mid;
          pending[id] = function(msg) { delete pending[id]; if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result); };
          wsSend(JSON.stringify({ id: id, method: method, params: params || {} }));
        });
      }
      function wsSend(pl) {
        var raw = Buffer.from(pl, 'utf8'), mk = crypto.randomBytes(4), mb = Buffer.alloc(raw.length);
        for (var i = 0; i < raw.length; i++) mb[i] = raw[i] ^ mk[i % 4];
        var h = Buffer.alloc(6); h[0] = 0x81; h[1] = 0x80 | raw.length; mk.copy(h, 2);
        sock.write(Buffer.concat([h, mb]));
      }

      sock.on('data', function(d2) {
        buf = Buffer.concat([buf, d2]);
        if (!up) { var txt = buf.toString(); if (txt.indexOf('101') >= 0) { up = true; buf = buf.slice(txt.indexOf('\r\n\r\n') + 4); runDiag(); } return; }
        while (true) {
          var f = readFrame(buf); if (!f) break; buf = buf.slice(f.consumed);
          if (f.op === 0x1) { try { var m = JSON.parse(f.payload); if (m.id && pending[m.id]) pending[m.id](m); } catch (_) {} }
        }
      });

      async function runDiag() {
        try {
          // 1. Add test click listener
          var r1 = await send('Runtime.evaluate', {
            expression: "(function(){window.__CDP_TEST=0;document.getElementById('start-loop').addEventListener('click',function(){window.__CDP_TEST=1;console.log('FIRED')},{once:true});return'ok';})()",
            returnByValue: true
          });
          console.log('1. Add test listener: ' + (r1.result ? r1.result.value : 'no value'));

          // 2. Click Start
          var r2 = await send('Runtime.evaluate', {
            expression: "document.getElementById('start-loop').click(); 'clicked'",
            returnByValue: true
          });
          console.log('2. Click: ' + (r2.result ? r2.result.value : 'no value'));

          // 3. Wait 2s, check if test listener fired
          await new Promise(function(r) { setTimeout(r, 2000); });
          var r3 = await send('Runtime.evaluate', {
            expression: "JSON.stringify({testFired:window.__CDP_TEST})",
            returnByValue: true
          });
          console.log('3. Test listener fired: ' + (r3.result ? r3.result.value : 'no value'));

          // 4. Check full button info
          var r4 = await send('Runtime.evaluate', {
            expression: "JSON.stringify({btn:!!document.getElementById('start-loop'), planLen:document.getElementById('project-plan')?document.getElementById('project-plan').value.length:0, builder:document.getElementById('builder-select')?document.getElementById('builder-select').value:'?', auditor:document.getElementById('auditor-select')?document.getElementById('auditor-select').value:'?'})",
            returnByValue: true
          });
          console.log('4. UI: ' + (r4.result ? r4.result.value : 'no value'));

          // 5. Check if runs dir exists
          var runsDir = path.join(TD, '.agentloophub', 'runs');
          console.log('5. Runs dir exists: ' + fs.existsSync(runsDir));
          if (fs.existsSync(runsDir)) {
            var entries = fs.readdirSync(runsDir, { withFileTypes: true });
            console.log('   Entries: ' + entries.length);
          }

          sock.destroy();
          process.exit(0);
        } catch (e) {
          console.log('DIAG ERROR: ' + e.message);
          process.exit(1);
        }
      }
    });
    sock.on('error', function(e) { console.log('SOCK ERR: ' + e.message); process.exit(1); });
  });
}).on('error', function(e) { console.log('HTTP ERR: ' + e.message); process.exit(1); });
