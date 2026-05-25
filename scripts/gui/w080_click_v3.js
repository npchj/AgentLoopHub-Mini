// Final CDP click test - uses proven CDP pattern from w079_fix1_cdp_dom_probe.js
var net = require('net');
var crypto = require('crypto');
var http = require('http');
var fs = require('fs');
var path = require('path');

var H = '127.0.0.1', P = 9222, TD = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';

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
    var mo = off;
    if (msk) { off += 4; if (buf.length < off) return null; }
    if (buf.length < off + len) return null;
    var pl = Buffer.alloc(len);
    for (var i = 0; i < len; i++) pl[i] = msk ? buf[off + i] ^ buf[mo + (i % 4)] : buf[off + i];
    return { op: op, payload: pl.toString('utf8'), consumed: off + len };
}

function getTargets() {
    return new Promise(function(res, rej) {
        http.get('http://' + H + ':' + P + '/json', function(r) {
            var d = ''; r.on('data', function(c) { d += c; }); r.on('end', function() { try { res(JSON.parse(d)); } catch(e) { rej(e); } });
        }).on('error', rej);
    });
}

function cdpConnect(wsUrl) {
    return new Promise(function(resolve, reject) {
        var u = new URL(wsUrl);
        var sock = net.createConnection({ host: u.hostname, port: P }, function() {
            var key = crypto.randomBytes(16).toString('base64');
            sock.write('GET ' + u.pathname + ' HTTP/1.1\r\n' +
                'Host: ' + u.hostname + ':' + P + '\r\n' +
                'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
                'Sec-WebSocket-Key: ' + key + '\r\n' +
                'Sec-WebSocket-Version: 13\r\n\r\n');
            var buf = Buffer.alloc(0), up = false;
            var mid = 0, pending = {};

            sock.on('data', function(d) {
                buf = Buffer.concat([buf, d]);
                if (!up) {
                    var txt = buf.toString();
                    if (txt.indexOf('101') >= 0) { up = true; buf = buf.slice(txt.indexOf('\r\n\r\n') + 4); }
                    return;
                }
                while (true) {
                    var f = readFrame(buf);
                    if (!f) break;
                    buf = buf.slice(f.consumed);
                    if (f.op === 0x1) {
                        try {
                            var m = JSON.parse(f.payload);
                            if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
                        } catch (_) {}
                    }
                }
            });

            sock.on('error', reject);

            // Return cdp interface AFTER upgrade completes
            function checkUp() {
                if (up) {
                    resolve({
                        send: function(method, params) {
                            return new Promise(function(res, rej) {
                                var id = ++mid;
                                pending[id] = function(m) {
                                    if (m.error) rej(new Error(JSON.stringify(m.error)));
                                    else res(m.result);
                                };
                                sock.write(wsFrame(0x1, JSON.stringify({ id: id, method: method, params: params || {} })));
                            });
                        },
                        close: function() { try { sock.destroy(); } catch (_) {} }
                    });
                } else {
                    setTimeout(checkUp, 50);
                }
            }
            setTimeout(checkUp, 300); // Give upgrade time
        });
        sock.on('error', reject);
    });
}

async function evalJS(cdp, expr) {
    var r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r && r.result ? r.result.value : null;
}

async function main() {
    try {
        var targets = await getTargets();
        var page = targets.find(function(t) {
            return t.type === 'page' && t.url && t.url.indexOf('index.html') >= 0;
        }) || targets.find(function(t) { return t.type === 'page'; });
        if (!page) throw new Error('no page');

        console.log('Target: ' + page.title);
        var cdp = await cdpConnect(page.webSocketDebuggerUrl);
        console.log('CDP ready');

        // Set UI
        await evalJS(cdp, "document.getElementById('project-dir').value='" + TD.replace(/\\/g, '\\\\') + "';");
        await evalJS(cdp, "var s=document.getElementById('builder-select');s.value='opencode';s.dispatchEvent(new Event('change',{bubbles:true}));");
        await evalJS(cdp, "var s=document.getElementById('auditor-select');s.value='claude';s.dispatchEvent(new Event('change',{bubbles:true}));");
        await evalJS(cdp, "var t=document.getElementById('project-plan');t.value='Create folder final_test with file ok.txt containing FINAL_OK';t.dispatchEvent(new Event('input',{bubbles:true}));");
        console.log('UI set');

        // Verify button
        var info = await evalJS(cdp, "JSON.stringify({btn:!!document.getElementById('start-loop'),text:document.getElementById('start-loop')?document.getElementById('start-loop').textContent:'?',builder:document.getElementById('builder-select')?document.getElementById('builder-select').value:'?',auditor:document.getElementById('auditor-select')?document.getElementById('auditor-select').value:'?'})");
        console.log('Button info: ' + info);

        // Click
        console.log('Clicking Start...');
        await evalJS(cdp, "document.getElementById('start-loop').click();");
        console.log('Clicked. Polling for run...');

        // Poll
        var runsDir = path.join(TD, '.agentloophub', 'runs');
        var start = Date.now();
        while (Date.now() - start < 120000) {
            await new Promise(function(r) { setTimeout(r, 3000); });
            if (!fs.existsSync(runsDir)) continue;
            var entries = fs.readdirSync(runsDir, { withFileTypes: true })
                .filter(function(e) { return e.isDirectory() && e.name.startsWith('run_'); })
                .sort(function(a, b) { return b.name.localeCompare(a.name); });
            if (entries.length === 0) continue;
            var rp = path.join(runsDir, entries[0].name);
            var sp = path.join(rp, 'state.json');
            if (!fs.existsSync(sp)) continue;
            var state = JSON.parse(fs.readFileSync(sp, 'utf8'));
            var st = state.phase;
            if (state.done) st = 'FINISHED';
            else if (state.blocked) st = 'BLOCKED';
            console.log('[' + Math.round((Date.now() - start) / 1000) + 's] ' + st +
                ' b=' + (state.builderResults || []).length +
                ' a=' + (state.auditorResults || []).length +
                (state.blockedReason ? ' ' + state.blockedReason : ''));
            if (state.phase === 'DONE' || state.phase === 'BLOCKED' || state.phase === 'HUMAN_REQUIRED') {
                console.log('FINAL: ' + st);
                break;
            }
        }
        cdp.close();
        console.log('Done');
        process.exit(0);
    } catch (e) {
        console.log('ERR: ' + e.message);
        process.exit(1);
    }
}

main();
