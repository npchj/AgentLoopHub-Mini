var net = require('net');
var crypto = require('crypto');
var http = require('http');
var fs = require('fs');
var path = require('path');

var HOST = '127.0.0.1';
var PORT = 9222;
var TD = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

function wsSend(sock, payload) {
    var raw = Buffer.from(payload, 'utf8');
    var mask = crypto.randomBytes(4);
    var masked = Buffer.alloc(raw.length);
    for (var i = 0; i < raw.length; i++) masked[i] = raw[i] ^ mask[i % 4];
    var header = Buffer.alloc(6);
    header[0] = 0x81;
    header[1] = 0x80 | raw.length;
    mask.copy(header, 2);
    sock.write(Buffer.concat([header, masked]));
}

function readOneFrame(buf) {
    if (buf.length < 2) return null;
    var opcode = buf[0] & 0x0f;
    var isMasked = (buf[1] & 0x80) !== 0;
    var len = buf[1] & 0x7f;
    var off = 2;
    if (len === 126) { if (buf.length < 4) return null; len = buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (buf.length < 10) return null; len = Number(buf.readBigUInt64BE(2)); off = 10; }
    var maskOff = off;
    if (isMasked) { off += 4; if (buf.length < off) return null; }
    if (buf.length < off + len) return null;
    var payload = Buffer.alloc(len);
    for (var i = 0; i < len; i++) payload[i] = isMasked ? buf[off + i] ^ buf[maskOff + (i % 4)] : buf[off + i];
    return { opcode: opcode, payload: payload.toString('utf8'), consumed: off + len };
}

function getCDPTargets(cb) {
    http.get('http://' + HOST + ':' + PORT + '/json', function(res) {
        var data = '';
        res.on('data', function(c) { data += c; });
        res.on('end', function() { try { cb(null, JSON.parse(data)); } catch(e) { cb(e); } });
    }).on('error', cb);
}

function connectCDP(wsUrl, cb) {
    var u = new URL(wsUrl);
    var sock = net.createConnection({ host: u.hostname, port: PORT }, function() {
        var key = crypto.randomBytes(16).toString('base64');
        sock.write('GET ' + u.pathname + ' HTTP/1.1\r\n' +
            'Host: ' + u.hostname + ':' + PORT + '\r\n' +
            'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
            'Sec-WebSocket-Key: ' + key + '\r\n' +
            'Sec-WebSocket-Version: 13\r\n\r\n');
        var buf = Buffer.alloc(0);
        var upgraded = false;
        var msgId = 0;
        var pending = {};

        sock.on('data', function(data) {
            buf = Buffer.concat([buf, data]);
            if (!upgraded) {
                var txt = buf.toString();
                var idx = txt.indexOf('\r\n\r\n');
                if (idx >= 0 && txt.indexOf('101') >= 0) {
                    upgraded = true;
                    buf = buf.slice(idx + 4);
                }
                return;
            }
            while (true) {
                var frame = readOneFrame(buf);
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

        sock.on('error', function(e) { cb(e); });

        cb(null, {
            send: function(method, params) {
                return new Promise(function(resolve, reject) {
                    var id = ++msgId;
                    pending[id] = function(msg) {
                        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
                        else resolve(msg.result);
                    };
                    wsSend(sock, JSON.stringify({ id: id, method: method, params: params || {} }));
                });
            },
            close: function() { try { sock.destroy(); } catch (_) {} }
        });
    });
    sock.on('error', function(e) { cb(e); });
}

async function evalJS(cdp, expr) {
    var r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r && r.result ? r.result.value : null;
}

async function main() {
    getCDPTargets(async function(err, targets) {
        if (err) { console.log('HTTP ERR: ' + err.message); process.exit(1); }
        var page = targets.find(function(t) {
            return t.type === 'page' && t.url && t.url.indexOf('index.html') >= 0;
        }) || targets.find(function(t) { return t.type === 'page'; });
        if (!page) { console.log('NO PAGE'); process.exit(1); }
        console.log('Target: ' + page.title);

        connectCDP(page.webSocketDebuggerUrl, async function(err2, cdp) {
            if (err2) { console.log('WS ERR: ' + err2.message); process.exit(1); }
            console.log('CDP connected');

            // Wait for WebSocket upgrade to complete before sending commands
            await new Promise(function(r) { setTimeout(r, 500); });

            try {
                // 1. Set providers + prompt
                await evalJS(cdp, "document.getElementById('project-dir').value='" + TD.replace(/\\/g, '\\\\') + "';");
                await evalJS(cdp, "var s=document.getElementById('builder-select');s.value='opencode';s.dispatchEvent(new Event('change',{bubbles:true}));");
                await evalJS(cdp, "var s=document.getElementById('auditor-select');s.value='claude';s.dispatchEvent(new Event('change',{bubbles:true}));");
                await evalJS(cdp, "var t=document.getElementById('project-plan');t.value='Create folder test_click with file ok.txt containing HELLO';t.dispatchEvent(new Event('input',{bubbles:true}));");
                console.log('UI set');

                // 2. Verify button
                var btnInfo = await evalJS(cdp, "JSON.stringify({btn:!!document.getElementById('start-loop'),text:document.getElementById('start-loop')?document.getElementById('start-loop').textContent:'?'})");
                console.log('Button: ' + btnInfo);

                // 3. Click
                console.log('Clicking Start...');
                await evalJS(cdp, "document.getElementById('start-loop').click();");
                console.log('Clicked.');

                // 4. Poll for run
                var runsDir = path.join(TD, '.agentloophub', 'runs');
                for (var i = 0; i < 60; i++) {
                    await new Promise(function(r) { setTimeout(r, 2000); });
                    if (!fs.existsSync(runsDir)) continue;
                    var entries = fs.readdirSync(runsDir, { withFileTypes: true })
                        .filter(function(e) { return e.isDirectory() && e.name.startsWith('run_'); })
                        .sort(function(a, b) { return b.name.localeCompare(a.name); });
                    if (entries.length === 0) continue;
                    var rp = path.join(runsDir, entries[0].name);
                    var sp = path.join(rp, 'state.json');
                    if (!fs.existsSync(sp)) continue;
                    var state = JSON.parse(fs.readFileSync(sp, 'utf8'));
                    console.log('[' + ((i + 1) * 2) + 's] ' + entries[0].name + ' phase=' + state.phase +
                        ' b=' + (state.builderResults || []).length +
                        ' a=' + (state.auditorResults || []).length +
                        (state.blockedReason ? ' blocked=' + state.blockedReason : ''));
                    if (state.phase === 'DONE' || state.phase === 'BLOCKED' || state.phase === 'HUMAN_REQUIRED') {
                        console.log('FINAL: ' + state.phase);
                        break;
                    }
                }
                cdp.close();
                console.log('Test complete');
                process.exit(0);
            } catch (e) {
                console.log('ERR: ' + e.message);
                process.exit(1);
            }
        });
    });
}

main();
