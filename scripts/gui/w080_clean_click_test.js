// Clean CDP test - no minification
var net = require('net');
var crypto = require('crypto');
var http = require('http');
var fs = require('fs');
var path = require('path');

var CDP_HOST = '127.0.0.1';
var CDP_PORT = 9222;
var TARGET_DIR = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

function wsFrameText(payload) {
  var raw = Buffer.from(payload, 'utf8');
  var mask = crypto.randomBytes(4);
  var masked = Buffer.alloc(raw.length);
  for (var i = 0; i < raw.length; i++) masked[i] = raw[i] ^ mask[i % 4];
  var hdr = Buffer.alloc(6);
  hdr[0] = 0x81;
  hdr[1] = 0x80 | raw.length;
  mask.copy(hdr, 2);
  return Buffer.concat([hdr, masked]);
}

function readFrame(buf) {
  if (buf.length < 2) return null;
  var opcode = buf[0] & 0x0f;
  var masked = (buf[1] & 0x80) !== 0;
  var len = buf[1] & 0x7f;
  var off = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    off = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    off = 10;
  }
  var maskOff = off;
  if (masked) { off += 4; if (buf.length < off) return null; }
  if (buf.length < off + len) return null;
  var payload = Buffer.alloc(len);
  for (var i = 0; i < len; i++) {
    payload[i] = masked ? buf[off + i] ^ buf[maskOff + (i % 4)] : buf[off + i];
  }
  return { opcode: opcode, payload: payload.toString('utf8'), consumed: off + len };
}

function getCDPTargets() {
  return new Promise(function(resolve, reject) {
    http.get('http://' + CDP_HOST + ':' + CDP_PORT + '/json', function(res) {
      var data = '';
      res.on('data', function(c) { data += c; });
      res.on('end', function() {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

function cdpConnect(wsUrl) {
  return new Promise(function(resolve, reject) {
    var u = new URL(wsUrl);
    var sock = net.createConnection({ host: u.hostname, port: CDP_PORT }, function() {
      var key = crypto.randomBytes(16).toString('base64');
      var upgrade = 'GET ' + u.pathname + ' HTTP/1.1\r\n' +
        'Host: ' + u.hostname + ':' + CDP_PORT + '\r\n' +
        'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: ' + key + '\r\n' +
        'Sec-WebSocket-Version: 13\r\n\r\n';
      sock.write(upgrade);

      var buf = Buffer.alloc(0);
      var upgraded = false;
      var msgId = 0;
      var pending = {};

      sock.on('data', function(data) {
        buf = Buffer.concat([buf, data]);
        if (!upgraded) {
          var txt = buf.toString();
          var idx = txt.indexOf('\r\n\r\n');
          if (idx >= 0) {
            if (txt.indexOf('101') < 0) { reject(new Error('upgrade failed')); return; }
            upgraded = true;
            buf = buf.slice(idx + 4);
          }
        }
        while (true) {
          var frame = readFrame(buf);
          if (!frame) break;
          buf = buf.slice(frame.consumed);
          if (frame.opcode === 0x1) {
            try {
              var msg = JSON.parse(frame.payload);
              if (msg.id && pending[msg.id]) {
                pending[msg.id](msg);
                delete pending[msg.id];
              }
            } catch (_) {}
          }
        }
      });

      sock.on('error', reject);

      resolve({
        send: function(method, params) {
          return new Promise(function(res, rej) {
            var id = ++msgId;
            pending[id] = function(msg) {
              if (msg.error) rej(new Error(JSON.stringify(msg.error)));
              else res(msg.result);
            };
            var cmd = JSON.stringify({ id: id, method: method, params: params || {} });
            sock.write(wsFrameText(cmd));
          });
        },
        close: function() { try { sock.destroy(); } catch (_) {} }
      });
    });
    sock.on('error', reject);
  });
}

async function main() {
  try {
    var targets = await getCDPTargets();
    var page = targets.find(function(t) {
      return t.type === 'page' && t.url && t.url.indexOf('index.html') >= 0;
    }) || targets.find(function(t) { return t.type === 'page'; });
    if (!page) throw new Error('no page');
    console.log('Target: ' + page.title);

    var cdp = await cdpConnect(page.webSocketDebuggerUrl);

    async function evalJS(expr) {
      var r = await cdp.send('Runtime.evaluate', {
        expression: expr,
        returnByValue: true
      });
      return r && r.result ? r.result.value : null;
    }

    // Check UI state
    var ui = await evalJS("JSON.stringify({" +
      "plan: document.getElementById('project-plan') ? document.getElementById('project-plan').value.slice(0,60) : 'MISSING'," +
      "btn: !!document.getElementById('start-loop')," +
      "builder: document.getElementById('builder-select') ? document.getElementById('builder-select').value : ''," +
      "auditor: document.getElementById('auditor-select') ? document.getElementById('auditor-select').value : ''," +
      "dir: document.getElementById('project-dir') ? document.getElementById('project-dir').value.slice(-30) : ''" +
      "})");
    console.log('UI: ' + ui);

    // Click Start
    console.log('Clicking Start...');
    await evalJS("document.getElementById('start-loop').click()");
    console.log('Clicked.');

    // Poll for run
    var runsDir = path.join(TARGET_DIR, '.agentloophub', 'runs');
    var startTime = Date.now();
    console.log('Polling for run...');
    while (Date.now() - startTime < 300000) {
      await new Promise(function(r) { setTimeout(r, 3000); });
      try {
        if (!fs.existsSync(runsDir)) continue;
        var entries = fs.readdirSync(runsDir, { withFileTypes: true });
        var runs = entries.filter(function(e) {
          return e.isDirectory() && e.name.startsWith('run_');
        }).sort(function(a, b) {
          return fs.statSync(path.join(runsDir, b.name)).birthtimeMs -
                 fs.statSync(path.join(runsDir, a.name)).birthtimeMs;
        });
        if (runs.length === 0) continue;
        var rp = path.join(runsDir, runs[0].name);
        var sp = path.join(rp, 'state.json');
        if (!fs.existsSync(sp)) continue;
        var state = JSON.parse(fs.readFileSync(sp, 'utf8'));
        var st = state.phase;
        if (state.done) st = 'FINISHED';
        else if (state.blocked) st = 'BLOCKED';
        var elapsed = Math.round((Date.now() - startTime) / 1000);
        console.log('[' + elapsed + 's] ' + st +
          ' b=' + (state.builderResults || []).length +
          ' a=' + (state.auditorResults || []).length +
          (state.blockedReason ? ' reason=' + state.blockedReason : ''));
        if (st === 'FINISHED' || st === 'BLOCKED' || st === 'HUMAN_REQUIRED') {
          console.log('Final: ' + st);
          process.exit(st === 'FINISHED' ? 0 : 1);
        }
      } catch (_) {}
    }
    console.log('TIMEOUT');
    process.exit(1);
  } catch (e) {
    console.log('ERROR: ' + e.message);
    process.exit(1);
  }
}

main();
