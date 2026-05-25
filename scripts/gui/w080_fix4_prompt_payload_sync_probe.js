// W080-FIX4: CDP payload sync probe — verifies prompt integrity through full chain
var net = require('net'); var http = require('http'); var fs = require('fs');
var path = require('path'); var crypto = require('crypto');

var CDP_HOST = '127.0.0.1'; var CDP_PORT = 9222;
var TARGET_DIR = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var REPORT_PATH = path.join(TARGET_DIR, '.agentloophub', 'reports', 'w080_fix4_prompt_payload_sync_probe.json');

var TOKEN = 'W080_FIX4_PAYLOAD_SYNC_TAG_01';
var FILE = 'auto_adapter_test/output_w080_fix4_payload_sync_01.txt';
var CONTENT = 'OPEN_CODE_AUTO_W080_FIX4_PAYLOAD_SYNC_01_OK';
var EXPECTED_PROMPT = 'Round tag: ' + TOKEN + '\n\n在当前 targetDir 内创建或更新：\n' + FILE + '\n\n内容必须完全等于：\n' + CONTENT + '\n\n完成后 Worker 必须写合法 builder_result。\nReviewer 必须审查文件存在且内容正确。\n如果证据完整，Reviewer 返回 DONE + done=true。';
var EXPECTED_SHA256 = crypto.createHash('sha256').update(EXPECTED_PROMPT, 'utf8').digest('hex');

// ---- CDP WebSocket helpers (proven in W079) ----
function wsFrame(opcode, payload) {
  var raw = Buffer.from(payload, 'utf8'), mk = crypto.randomBytes(4);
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
  var mo = off; if (msk) { off += 4; if (buf.length < off) return null; }
  if (buf.length < off + len) return null;
  var pl = Buffer.alloc(len);
  for (var i = 0; i < len; i++) pl[i] = msk ? buf[off + i] ^ buf[mo + (i % 4)] : buf[off + i];
  return { op: op, payload: pl.toString('utf8'), consumed: off + len };
}
function getTargets() {
  return new Promise(function(res,rej) {
    http.get('http://'+CDP_HOST+':'+CDP_PORT+'/json',function(r){var d='';r.on('data',function(c){d+=c});r.on('end',function(){try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej);
  });
}
function cdpConnect(wsUrl) {
  return new Promise(function(resolve, reject) {
    var u = new URL(wsUrl);
    var s = net.createConnection({host:u.hostname,port:u.port||CDP_PORT}, function() {
      var k = crypto.randomBytes(16).toString('base64');
      s.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+(u.port||CDP_PORT)+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+k+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
      var buf = Buffer.alloc(0), up = false, mid = 0, pending = {};
      s.on('data', function(d) {
        buf = Buffer.concat([buf,d]);
        if (!up) { if (buf.toString().indexOf('101') >= 0) { up=true; buf=Buffer.alloc(0); } return; }
        while (true) {
          var f = readFrame(buf); if (!f) break; buf=buf.slice(f.consumed);
          if (f.op===0x1) { try { var m=JSON.parse(f.payload); if(m.id&&pending[m.id]){pending[m.id](m);delete pending[m.id];} } catch(_){} }
        }
      });
      resolve({ send: function(method,params) { return new Promise(function(res,rej){ var id=++mid; pending[id]=function(m){if(m.error)rej(new Error(JSON.stringify(m.error)));else res(m.result);}; s.write(wsFrame(0x1,JSON.stringify({id:id,method:method,params:params||{}})));})}, close: function(){try{s.destroy()}catch(_){}} });
    });
    s.on('error', reject);
  });
}

async function main() {
  var report = {
    stage: 'W080-FIX4-PROMPT-PAYLOAD-SYNC-GATE',
    generated_at: new Date().toISOString(),
    overallPass: false,
    expectedPromptSha256: EXPECTED_SHA256,
    domReadbackSha256: '', rendererPayloadSha256: '', mainPayloadSha256: '', userGoalSha256: '',
    tokenChecks: {}, oldPromptContaminationChecks: {},
    events: { start_payload_captured: false, main_start_payload_received: false, payload_mismatch_blocked: false },
    runDir: '', statePath: '', diagnosticsPath: '', uiEventsPath: '',
    auditorPlanInputPath: '', builderInputPath: '', businessFilePath: '', businessFileContentOk: false,
    errors: []
  };

  try {
    var targets = await getTargets();
    var page = targets.find(function(t){return t.type==='page'&&t.url&&t.url.indexOf('index.html')>=0;})||targets.find(function(t){return t.type==='page';});
    if (!page) throw new Error('no page target');
    var cdp = await cdpConnect(page.webSocketDebuggerUrl);
    async function evalJS(expr){ var r = await cdp.send('Runtime.evaluate',{expression:expr,returnByValue:true}); return r&&r.result?r.result.value:null; }
    console.log('CDP connected');

    // 1. Inject prompt via CDP
    var promptSafe = JSON.stringify(EXPECTED_PROMPT);
    await evalJS("var t=document.getElementById('project-plan'); t.focus(); t.value=''; t.dispatchEvent(new Event('input',{bubbles:true})); t.value="+promptSafe+"; t.dispatchEvent(new Event('input',{bubbles:true})); t.blur();");

    // 1a. DOM readback
    var domReadback = await evalJS("document.getElementById('project-plan').value");
    report.domReadbackSha256 = crypto.createHash('sha256').update(domReadback||'', 'utf8').digest('hex');
    console.log('DOM readback SHA256: ' + report.domReadbackSha256);
    report.tokenChecks.domContainsToken = (domReadback||'').indexOf(TOKEN) >= 0;

    // 2. Configure providers and set test fields (inject into Start click)
    var testPayloadInjection = "window.__AGLH_TEST_PAYLOAD_EXTRAS = { testExpectedToken: '"+TOKEN+"', testExpectedFile: '"+FILE+"', testExpectedSha256: '"+EXPECTED_SHA256+"' };";
    await evalJS(testPayloadInjection);
    await evalJS("var s=document.getElementById('builder-select'); s.value='opencode'; s.dispatchEvent(new Event('change',{bubbles:true}));");
    await evalJS("var s=document.getElementById('auditor-select'); s.value='claude'; s.dispatchEvent(new Event('change',{bubbles:true}));");
    console.log('Providers set, test fields injected');

    // 3. Click Start (with test fields merged into payload via window.__AGLH_TEST_PAYLOAD_EXTRAS)
    // First, verify the renderer will merge these — we hook into the existing payload
    await evalJS("if(window.__AGLH_TEST_PAYLOAD_EXTRAS){Object.assign(window.__AGLH_LAST_START_PAYLOAD||{},window.__AGLH_TEST_PAYLOAD_EXTRAS);}");
    await evalJS("document.getElementById('start-loop').click();");
    console.log('Start clicked');

    // 4. Wait for run to complete
    var runsDir = path.join(TARGET_DIR, '.agentloophub', 'runs');
    var latestRun = '';
    var startTime = Date.now();
    while (Date.now() - startTime < 480000) {
      await new Promise(function(r){setTimeout(r,5000);});
      try {
        var entries = fs.readdirSync(runsDir,{withFileTypes:true}).filter(function(e){return e.isDirectory()&&e.name.startsWith('run_');}).map(function(e){return e.name;}).sort().reverse();
        if (entries.length > 0) {
          var rp = path.join(runsDir, entries[0]);
          if (rp !== latestRun) { latestRun = rp; report.runDir = latestRun; }
          var sp = path.join(rp, 'state.json');
          if (fs.existsSync(sp)) {
            var state = JSON.parse(fs.readFileSync(sp,'utf8'));
            var st = state.phase;
            if (state.done) st = 'FINISHED';
            else if (state.blocked) st = 'BLOCKED';
            console.log('Status: ' + st + ' b='+(state.builderResults||[]).length+' a='+(state.auditorResults||[]).length+' ('+Math.round((Date.now()-startTime)/1000)+'s)');
            if (st === 'BLOCKED' && state.blockedReason && state.blockedReason.indexOf('PAYLOAD') >= 0) {
              report.events.payload_mismatch_blocked = true;
              console.log('Payload mismatch blocked (expected behavior for test)');
            }
            if (state.phase === 'DONE' || state.phase === 'BLOCKED' || state.phase === 'HUMAN_REQUIRED' || state.phase === 'RUNTIME_ERROR') break;
          }
        }
      } catch(_) {}
    }

    // 5. Check files
    if (latestRun) {
      // user_goal.md
      var ugPath = path.join(latestRun, 'user_goal.md');
      if (fs.existsSync(ugPath)) {
        var ug = fs.readFileSync(ugPath, 'utf8');
        report.userGoalSha256 = crypto.createHash('sha256').update(ug, 'utf8').digest('hex');
        report.tokenChecks.userGoalContainsToken = ug.indexOf(TOKEN) >= 0;
        report.tokenChecks.userGoalContainsFile = ug.indexOf(FILE) >= 0;
      }
      // auditor plan input
      var apDir = path.join(latestRun, '00_auditor_plan');
      if (fs.existsSync(apDir)) {
        report.auditorPlanInputPath = path.join(apDir, 'input.md');
        if (fs.existsSync(report.auditorPlanInputPath)) {
          var apInput = fs.readFileSync(report.auditorPlanInputPath, 'utf8');
          report.tokenChecks.auditorPlanContainsToken = apInput.indexOf(TOKEN) >= 0;
          report.tokenChecks.auditorPlanContainsFile = apInput.indexOf(FILE) >= 0;
        }
      }
      // builder input
      var bdDir = path.join(latestRun, '01_builder_round_001');
      if (fs.existsSync(bdDir)) {
        report.builderInputPath = path.join(bdDir, 'input.md');
        if (fs.existsSync(report.builderInputPath)) {
          var bdInput = fs.readFileSync(report.builderInputPath, 'utf8');
          report.tokenChecks.builderInputContainsToken = bdInput.indexOf(TOKEN) >= 0;
          report.tokenChecks.builderInputContainsFile = bdInput.indexOf(FILE) >= 0;
        }
      }
      report.statePath = path.join(latestRun, 'state.json');
      report.diagnosticsPath = path.join(latestRun, 'run_diagnostics.json');
    }

    // 6. Check ui_events
    var uiDir = path.join(TARGET_DIR, '.agentloophub', 'ui_sessions');
    if (fs.existsSync(uiDir)) {
      var sessions = fs.readdirSync(uiDir).filter(function(d){return d.startsWith('ui_');}).sort().reverse();
      if (sessions.length > 0) {
        report.uiEventsPath = path.join(uiDir, sessions[0], 'ui_events.jsonl');
        if (fs.existsSync(report.uiEventsPath)) {
          var lines = fs.readFileSync(report.uiEventsPath,'utf8').split('\n').filter(function(l){return l.trim();});
          for (var i = 0; i < lines.length; i++) {
            try { var evt = JSON.parse(lines[i]);
              if (evt.eventType === 'start_payload_captured') report.events.start_payload_captured = true;
              if (evt.eventType === 'main_start_payload_received') report.events.main_start_payload_received = true;
              if (evt.eventType === 'payload_mismatch_blocked') report.events.payload_mismatch_blocked = true;
            } catch(_) {}
          }
        }
      }
    }

    // 7. Check business file
    report.businessFilePath = path.join(TARGET_DIR, FILE);
    if (fs.existsSync(report.businessFilePath)) {
      var bc = fs.readFileSync(report.businessFilePath, 'utf8').trim();
      report.businessFileContentOk = bc === CONTENT;
    }

    // 8. Old prompt contamination check
    var oldNames = ['output_w080_cdp_e2e.txt', 'output_w080_fix1', 'output_w080_fix2', 'output_w080_fix3'];
    var oldFound = [];
    for (var j = 0; j < oldNames.length; j++) {
      if (EXPECTED_PROMPT.indexOf(oldNames[j]) >= 0) oldFound.push(oldNames[j]+' in prompt');
      if (ugPath && fs.existsSync(ugPath)) { var ugc = fs.readFileSync(ugPath,'utf8'); if (ugc.indexOf(oldNames[j])>=0) oldFound.push(oldNames[j]+' in user_goal'); }
      if (report.auditorPlanInputPath && fs.existsSync(report.auditorPlanInputPath)) { var apc = fs.readFileSync(report.auditorPlanInputPath,'utf8'); if (apc.indexOf(oldNames[j])>=0) oldFound.push(oldNames[j]+' in auditor_plan'); }
      if (report.builderInputPath && fs.existsSync(report.builderInputPath)) { var bdc = fs.readFileSync(report.builderInputPath,'utf8'); if (bdc.indexOf(oldNames[j])>=0) oldFound.push(oldNames[j]+' in builder_input'); }
    }
    report.oldPromptContaminationChecks.found = oldFound;
    report.oldPromptContaminationChecks.clean = oldFound.length === 0;

    // 9. Renderer payload sha256 (from window.__AGLH_LAST_START_PAYLOAD)
    var rp = await evalJS("var p=window.__AGLH_LAST_START_PAYLOAD; p?JSON.stringify({prompt:(p.totalPrompt||'')}):'null'");
    if (rp && rp !== 'null') {
      try { var rpj = JSON.parse(rp); report.rendererPayloadSha256 = crypto.createHash('sha256').update(rpj.prompt||'', 'utf8').digest('hex'); } catch(_) {}
    }

    // 10. Verify
    report.overallPass =
      report.domReadbackSha256 === EXPECTED_SHA256 &&
      report.rendererPayloadSha256 === EXPECTED_SHA256 &&
      report.tokenChecks.userGoalContainsToken &&
      report.tokenChecks.userGoalContainsFile &&
      report.tokenChecks.builderInputContainsToken &&
      report.tokenChecks.builderInputContainsFile &&
      report.oldPromptContaminationChecks.clean &&
      report.events.start_payload_captured &&
      report.events.main_start_payload_received &&
      !report.events.payload_mismatch_blocked;

    if (!report.overallPass) {
      if (report.domReadbackSha256 !== EXPECTED_SHA256) report.errors.push('DOM_READBACK_MISMATCH');
      if (report.rendererPayloadSha256 !== EXPECTED_SHA256) report.errors.push('RENDERER_PAYLOAD_MISMATCH');
      if (!report.tokenChecks.userGoalContainsToken) report.errors.push('USER_GOAL_MISSING_TOKEN');
      if (!report.tokenChecks.builderInputContainsToken) report.errors.push('BUILDER_INPUT_MISSING_TOKEN');
      if (!report.oldPromptContaminationChecks.clean) report.errors.push('OLD_PROMPT_CONTAMINATION');
      if (!report.events.start_payload_captured) report.errors.push('MISSING_start_payload_captured');
      if (!report.events.main_start_payload_received) report.errors.push('MISSING_main_start_payload_received');
      if (report.events.payload_mismatch_blocked) report.errors.push('PAYLOAD_MISMATCH_BLOCKED');
    }
  } catch (e) {
    report.errors.push('PROBE_ERROR: ' + e.message);
    console.error(e.message);
  }

  var dir = path.dirname(REPORT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));
  console.log('Report: ' + REPORT_PATH + ' PASS=' + report.overallPass);
  console.log(JSON.stringify({overallPass:report.overallPass, errors:report.errors},null,2));
  process.exit(report.overallPass ? 0 : 1);
}

main();
