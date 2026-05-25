// W080-FIX2: CDP AUTONOMOUS E2E — multi-round support
var net = require('net');
var http = require('http');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');

var CDP_HOST = '127.0.0.1'; var CDP_PORT = 9222;
var TARGET_DIR = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO';
var TIMEOUT_MS = 480000;

// Parse args: --rounds=N --round-index=N
var args = process.argv.slice(2);
var totalRounds = 5;
var startRound = 1;
var endRound = 5;
for (var i = 0; i < args.length; i++) {
  var arg = args[i];
  var val = null;
  if (arg.indexOf('=') >= 0) { var parts = arg.split('='); arg = parts[0]; val = parts[1]; }
  else if (i + 1 < args.length && !args[i+1].startsWith('--')) { val = args[i+1]; i++; }
  if (arg === '--rounds' && val) { totalRounds = parseInt(val); }
  else if (arg === '--round-index' && val) { startRound = parseInt(val); endRound = startRound; }
}
var SINGLE_ROUND = process.argv.indexOf('--single') >= 0;

function getPrompt(roundIndex) {
  var fname = 'auto_adapter_test/output_w080_fix3_round_' + String(roundIndex).padStart(2,'0') + '.txt';
  var content = 'OPEN_CODE_AUTO_W080_FIX3_ROUND_' + String(roundIndex).padStart(2,'0') + '_OK';
  var token = 'W080_FIX3_ROUND_' + String(roundIndex).padStart(2,'0') + '_TAG';
  return {
    text: 'Round tag: ' + token + '\n\n在当前 targetDir 内创建或更新：\n' + fname + '\n\n内容必须完全等于（不要添加换行或空格）：\n' + content + '\n\n完成后 Worker 必须写合法 builder_result。\nReviewer 必须审查文件存在且内容正确。\n如果证据完整，Reviewer 返回 DONE + done=true。',
    fname: fname,
    content: content,
    token: token
  };
}

function getExpectedContent(roundIndex) {
  return 'OPEN_CODE_AUTO_W080_FIX3_ROUND_' + String(roundIndex).padStart(2,'0') + '_OK';
}

function getOutputFile(roundIndex) {
  return 'auto_adapter_test/output_w080_fix3_round_' + String(roundIndex).padStart(2,'0') + '.txt';
}

function getRoundToken(roundIndex) {
  return 'W080_FIX3_ROUND_' + String(roundIndex).padStart(2,'0') + '_TAG';
}

// ---- CDP helpers ----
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

function getCDPTargets() {
  return new Promise(function(res, rej) {
    http.get('http://'+CDP_HOST+':'+CDP_PORT+'/json', function(r) {
      var d = ''; r.on('data', function(c){ d += c; }); r.on('end', function(){ try { res(JSON.parse(d)); } catch(e) { rej(e); } });
    }).on('error', rej);
  });
}

function cdpConnect(wsUrl) {
  return new Promise(function(resolve, reject) {
    var u = new URL(wsUrl);
    var sock = net.createConnection({ host: u.hostname, port: u.port || CDP_PORT }, function() {
      var key = crypto.randomBytes(16).toString('base64');
      sock.write('GET '+u.pathname+' HTTP/1.1\r\nHost: '+u.hostname+':'+(u.port||CDP_PORT)+'\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: '+key+'\r\nSec-WebSocket-Version: 13\r\n\r\n');
      var buf = Buffer.alloc(0), upgraded = false;
      var msgId = 0, pending = {};
      sock.on('data', function(data) {
        buf = Buffer.concat([buf, data]);
        if (!upgraded) {
          var txt = buf.toString();
          if (txt.indexOf('\r\n\r\n') >= 0) {
            if (txt.indexOf('101') < 0) { reject(new Error('upgrade failed')); return; }
            upgraded = true;
            buf = buf.slice(txt.indexOf('\r\n\r\n') + 4);
          }
        }
        while (true) {
          var f = readFrame(buf);
          if (!f) break;
          buf = buf.slice(f.consumed);
          if (f.op === 0x1) {
            try {
              var msg = JSON.parse(f.payload);
              if (msg.id && pending[msg.id]) { pending[msg.id](msg); delete pending[msg.id]; }
            } catch(_) {}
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
            sock.write(wsFrame(0x1, JSON.stringify({ id: id, method: method, params: params || {} })));
          });
        },
        close: function() { try { sock.destroy(); } catch(_) {} }
      });
    });
    sock.on('error', reject);
  });
}

// ---- Main E2E (supports round index parameter) ----
var suite = 'w080_fix3';
async function runRound(roundIndex) {
  var roundReport = {
    round: roundIndex,
    outputFile: getOutputFile(roundIndex),
    expectedContent: getExpectedContent(roundIndex),
    generated_at: new Date().toISOString(),
    latestRunDir: '', phase: '', final_status: '',
    builderResultsCount: 0, auditorResultsCount: 0,
    reviewerResultType: '', auditResult: '', done: false,
    retryUsed: false, retryCount: 0,
    auditorResultInvalidEvents: 0, auditorRetryDispatchedEvents: 0,
    businessFileExists: false, businessFileContent: '',
    blockedReason: '', stopReason: '',
    doneByAuditor: false, doneByEvidence: false,
    hasReviewerStep: false, pass: false, reasons: [], error: null
  };
  var PROMPT = getPrompt(roundIndex);
  var expectedContent = getExpectedContent(roundIndex);
  var outputFile = getOutputFile(roundIndex);
  var REPORT_PATH = path.join(TARGET_DIR, '.agentloophub', 'reports', suite + '_round_' + String(roundIndex).padStart(2,'0') + '.json');

  try {
    var targets = await getCDPTargets();
    var page = targets.find(function(t) { return t.type === 'page' && t.url && t.url.indexOf('index.html') >= 0; }) || targets.find(function(t) { return t.type === 'page'; });
    if (!page || !page.webSocketDebuggerUrl) throw new Error('No page WS URL');
    console.log('Round ' + roundIndex + ': CDP connected');

    var cdp = await cdpConnect(page.webSocketDebuggerUrl);
    async function evalJS(expr) {
      var r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
      return r && r.result ? r.result.value : null;
    }

    console.log('Round ' + roundIndex + ': Configuring UI...');
    // Safe prompt injection via JSON.stringify to avoid encoding bugs
    var promptObj = getPrompt(roundIndex);
    var PROMPT = promptObj.text;
    var promptSafe = JSON.stringify(PROMPT); // Safe for CDP eval
    var expectedContent = getExpectedContent(roundIndex);
    var outputFile = getOutputFile(roundIndex);
    var roundToken = getRoundToken(roundIndex);

    // Set targetDir
    await evalJS("var d=document.getElementById('project-dir'); d.value='" + TARGET_DIR.replace(/\\/g,'\\\\') + "'; d.dispatchEvent(new Event('input',{bubbles:true}));");
    // Set Worker=OpenCode, Reviewer=Claude
    await evalJS("var s=document.getElementById('builder-select'); s.value='opencode'; s.dispatchEvent(new Event('change',{bubbles:true}));");
    await evalJS("var s=document.getElementById('auditor-select'); s.value='claude'; s.dispatchEvent(new Event('change',{bubbles:true}));");
    // Clear and set prompt safely
    await evalJS("var t=document.getElementById('project-plan'); t.focus(); t.value=''; t.dispatchEvent(new Event('input',{bubbles:true})); t.value=" + promptSafe + "; t.dispatchEvent(new Event('input',{bubbles:true})); t.blur();");
    await evalJS("var d=document.getElementById('decompose-prompt'); if(d){d.focus();d.value='';d.dispatchEvent(new Event('input',{bubbles:true}));d.blur();}");

    // CRITICAL: Read back prompt and verify
    var readBack = await evalJS("document.getElementById('project-plan').value");
    console.log('Round ' + roundIndex + ': Prompt readback ' + (readBack && readBack.indexOf(roundToken) >= 0 ? 'OK (token found)' : 'FAILED'));
    if (!readBack || readBack.indexOf(roundToken) < 0) {
      roundReport.reasons.push('PROMPT_INJECTION_MISMATCH: token not in readback');
      roundReport.pass = false;
      try { cdp.close(); } catch(_) {}
      return roundReport;
    }
    await evalJS("document.getElementById('start-loop').click();");
    console.log('Round ' + roundIndex + ': Start clicked, waiting...');

    var clickTime = Date.now();
    var runsDir = path.join(TARGET_DIR, '.agentloophub', 'runs');
    var prevLatest = '';
    try {
      var entriesPre = fs.readdirSync(runsDir, { withFileTypes: true });
      prevLatest = entriesPre.filter(function(e) { return e.isDirectory() && e.name.startsWith('run_'); }).map(function(e) { return e.name; }).sort().reverse()[0] || '';
    } catch(_) {}

    var done = false;
    while (Date.now() - clickTime < TIMEOUT_MS) {
      await new Promise(function(r) { setTimeout(r, 5000); });
      var runDirs = [];
      try {
        var entries = fs.readdirSync(runsDir, { withFileTypes: true });
        runDirs = entries.filter(function(e) { return e.isDirectory() && e.name.startsWith('run_'); }).map(function(e) { return e.name; }).sort().reverse();
      } catch(_) {}
      if (runDirs.length === 0) continue;
      if (runDirs[0] === prevLatest && Date.now() - clickTime < 30000) continue;

      var currentRun = path.join(runsDir, runDirs[0]);
      roundReport.latestRunDir = currentRun;
      var statePath = path.join(currentRun, 'state.json');
      if (!fs.existsSync(statePath)) continue;
      try {
        var state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        roundReport.phase = state.phase || '';
        roundReport.builderResultsCount = (state.builderResults || []).length;
        roundReport.auditorResultsCount = (state.auditorResults || []).length;
        roundReport.doneByAuditor = state.doneByAuditor || false;
        roundReport.blockedReason = state.blockedReason || '';
        var st = state.phase; if (state.done) st = 'FINISHED'; else if (state.blocked) st = 'BLOCKED'; else if (state.humanRequired) st = 'HUMAN_REQUIRED';
        roundReport.final_status = st;
        console.log('Round ' + roundIndex + ': ' + st + ' b=' + roundReport.builderResultsCount + ' a=' + roundReport.auditorResultsCount + ' (' + Math.round((Date.now()-clickTime)/1000) + 's)');
        if (state.phase === 'DONE' || state.phase === 'BLOCKED' || state.phase === 'HUMAN_REQUIRED' || state.phase === 'RUNTIME_ERROR') { done = true; break; }
      } catch(_) {}
    }
    if (!done) { roundReport.reasons.push('TIMEOUT'); throw new Error('timeout'); }

    if (roundReport.latestRunDir) {
      var diagPath = path.join(roundReport.latestRunDir, 'run_diagnostics.json');
      if (fs.existsSync(diagPath)) {
        var diag = JSON.parse(fs.readFileSync(diagPath, 'utf8'));
        roundReport.final_status = diag.final_status || roundReport.final_status;
        roundReport.stopReason = diag.stop_reason || '';
        roundReport.hasReviewerStep = (diag.step_dirs || []).filter(function(d) { return d.indexOf('auditor_review') >= 0; }).length > 0;
        // Check reviewer result type
        var revDirs = (diag.step_dirs || []).filter(function(d) { return d.indexOf('auditor_review') >= 0; });
        if (revDirs.length > 0) {
          // Check retry dirs
          roundReport.retryCount = (diag.step_dirs || []).filter(function(d) { return d.indexOf('_retry_') >= 0; }).length;
          roundReport.retryUsed = roundReport.retryCount > 0;
          var mainRevDir = revDirs[0];
          var resPath = path.join(roundReport.latestRunDir, mainRevDir, 'result.json');
          if (fs.existsSync(resPath)) {
            try {
              var rj = JSON.parse(fs.readFileSync(resPath, 'utf8'));
              roundReport.reviewerResultType = rj.type || '';
              roundReport.auditResult = rj.audit_result || '';
              roundReport.done = rj.done === true;
            } catch(_) {}
          }
        }
      }
      // Check UI events
      var uiDir = path.join(TARGET_DIR, '.agentloophub', 'ui_sessions');
      if (fs.existsSync(uiDir)) {
        var sessions = fs.readdirSync(uiDir).filter(function(d) { return d.startsWith('ui_'); }).sort().reverse();
        if (sessions.length > 0) {
          var uiPath = path.join(uiDir, sessions[0], 'ui_events.jsonl');
          if (fs.existsSync(uiPath)) {
            var events = fs.readFileSync(uiPath, 'utf8').split('\n').filter(function(l){return l.trim();});
            for (var i = 0; i < events.length; i++) {
              try { var evt = JSON.parse(events[i]);
                if (evt.eventType === 'auditor_result_invalid') roundReport.auditorResultInvalidEvents++;
                if (evt.eventType === 'auditor_retry_dispatched') roundReport.auditorRetryDispatchedEvents++;
              } catch(_) {}
            }
          }
        }
      }
    }

    var bizPath = path.join(TARGET_DIR, 'auto_adapter_test', path.basename(outputFile));
    roundReport.businessFileExists = fs.existsSync(bizPath);
    if (roundReport.businessFileExists) {
      try { roundReport.businessFileContent = fs.readFileSync(bizPath, 'utf8').trim(); } catch(_) {}
    }

    // Validate
    if (roundReport.final_status !== 'FINISHED') roundReport.reasons.push('status=' + roundReport.final_status);
    if (roundReport.builderResultsCount < 1) roundReport.reasons.push('builder<1');
    if (roundReport.auditorResultsCount < 1) roundReport.reasons.push('auditor<1');
    if (roundReport.reviewerResultType !== 'auditor_review') roundReport.reasons.push('reviewerType=' + roundReport.reviewerResultType);
    if (roundReport.auditResult !== 'DONE') roundReport.reasons.push('auditResult=' + roundReport.auditResult);
    if (!roundReport.done) roundReport.reasons.push('done=false');
    if (!roundReport.businessFileExists) roundReport.reasons.push('file missing');
    if (roundReport.businessFileContent !== expectedContent) roundReport.reasons.push('content mismatch: ' + (roundReport.businessFileContent||'').slice(0,40));
    roundReport.pass = roundReport.reasons.length === 0;
    console.log('Round ' + roundIndex + ': ' + (roundReport.pass ? 'PASS' : 'FAIL') + (roundReport.reasons.length ? ' - ' + roundReport.reasons.join('; ') : ''));

    try { cdp.close(); } catch(_) {}
  } catch (e) {
    roundReport.error = e.message;
    roundReport.reasons.push('ERROR: ' + e.message);
    console.error('Round ' + roundIndex + ' error: ' + e.message);
  }

  var dir = path.dirname(REPORT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(REPORT_PATH, JSON.stringify(roundReport, null, 2));
  return roundReport;
}

// ---- Orchestrator ----
async function main() {
  for (var i = 0; i < args.length; i++) {
    if (args[i] === '--suite' && args[i+1]) { suite = args[i+1]; break; }
  }
  console.log('=== W080-FIX3 5-ROUND CDP E2E (suite=' + suite + ') ===');
  console.log('Rounds: ' + startRound + ' to ' + endRound);
  var allReports = [];
  var lastError = null;

  for (var r = startRound; r <= endRound; r++) {
    console.log('\n--- Round ' + r + ' of ' + endRound + ' ---');
    // Clean up old business file BEFORE round starts (so Worker creates fresh)
    try {
      var oldFile = path.join(TARGET_DIR, getOutputFile(r));
      if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile);
    } catch(_) {}
    var report = null;
    try {
      report = await runRound(r);
    } catch (e) {
      console.error('Round ' + r + ' runner crashed: ' + e.message);
      report = { round: r, pass: false, reasons: ['RUNNER_CRASHED: ' + e.message], error: e.message, final_status: 'ERROR' };
      lastError = e.message;
    }
    if (report) allReports.push(report);
  }

  var finished = allReports.filter(function(r) { return r.pass; }).length;
  var failed = allReports.length - finished;
  var summary = {
    generated_at: new Date().toISOString(),
    roundsPlanned: allReports.length,
    roundsRun: allReports.length,
    roundsFinished: finished,
    roundsFailed: failed,
    overallPass: failed === 0,
    totalRetryUsed: allReports.filter(function(r) { return r.retryUsed; }).length,
    totalAuditorInvalidEvents: allReports.reduce(function(s, r) { return s + r.auditorResultInvalidEvents; }, 0),
    totalAuditorRetryDispatchedEvents: allReports.reduce(function(s, r) { return s + r.auditorRetryDispatchedEvents; }, 0),
    roundResults: allReports
  };

  var summaryPath = path.join(TARGET_DIR, '.agentloophub', 'reports', suite + '_cdp_e2e_5round_report.json');
  var sDir = path.dirname(summaryPath);
  if (!fs.existsSync(sDir)) fs.mkdirSync(sDir, { recursive: true });
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
  console.log('\n=== SUMMARY ===');
  console.log('Rounds: ' + finished + '/' + allReports.length + ' PASS');
  console.log('Overall: ' + (summary.overallPass ? 'PASS' : 'FAIL'));
  console.log('Report: ' + summaryPath);

  // Don't exit with error if some rounds failed — let the report speak
  process.exit(0);
}

// Keep the old main() as runRound(1) for backward compat
// If called without --rounds, run just round 1
if (startRound === 1 && endRound === 5 && !process.argv.some(function(a) { return a === '--rounds'; })) {
  // Default: run all 5 rounds
  main();
} else {
  main();
}

