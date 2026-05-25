const fs = require('fs');

let passed = 0;
let failed = 0;

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function handlerBody(source, id) {
  const start = source.indexOf(`document.getElementById('${id}').addEventListener`);
  if (start < 0) return '';
  const next = source.indexOf("document.getElementById('", start + 1);
  return source.slice(start, next < 0 ? source.length : next);
}

const renderer = read('src/renderer.js');
const preload = read('electron/preload.js');
const main = read('electron/main.js');
const adapter = read('src/loop/providerAdapter.js');

console.log('\n=== W056 FIX18 BUTTON LOOP WIRING SMOKE ===\n');

const buttons = [
  ['start-loop', 'api.loop.start', "ipcMain.handle('loop:start'", 'startLoop'],
  ['run-one-round', 'api.loop.runOneRound', "ipcMain.handle('loop:runOneRound'", 'runOneRound'],
  ['pause-loop', 'api.loop.pause', "ipcMain.handle('loop:pause'", 'pauseLoop'],
  ['resume-loop', 'api.loop.resume', "ipcMain.handle('loop:resume'", 'resumeLoop'],
  ['stop-loop', 'api.loop.stop', "ipcMain.handle('loop:stop'", 'stopLoop'],
  ['manual-takeover', 'api.loop.manualTakeover', "ipcMain.handle('loop:manualTakeover'", 'manualTakeoverLoop']
];

for (const [id, rendererCall, ipcMarker, functionName] of buttons) {
  const body = handlerBody(renderer, id);
  check(`${id} handler exists`, Boolean(body));
  check(`${id} calls backend loop IPC`, body.includes(rendererCall));
  check(`${id} preload exposes IPC`, preload.includes(rendererCall.replace('api.', '')) || preload.includes(ipcMarker.split("'")[1]));
  check(`${id} main IPC registered`, main.includes(ipcMarker));
  check(`${id} main handler exists`, main.includes(`function ${functionName}`));
}

check('Start no longer only writes renderer state', handlerBody(renderer, 'start-loop').includes('api.loop.start') && !/api\.state\.write\(\s*state\s*\)/.test(handlerBody(renderer, 'start-loop')));
check('Run One Round reaches provider adapter', main.includes('invokeLoopRole') && main.includes('providerAdapter.invokeRolePrompt'));
check('Pause writes checkpoint without disconnecting role sessions', main.includes("writeLoopCheckpoint('paused'") && !handlerBody(main, 'loop:pause').includes('stopTerminal'));
check('Continue can resume or run from manual checkpoint', main.includes('runOneRoundIfIdle') && main.includes("invokedBy: 'resume'"));
check('Stop writes checkpoint', main.includes("writeLoopCheckpoint('stopped'"));
check('Manual takeover approves assisted recovery', main.includes('manual_assist_approved') && main.includes('manualTakeoverLoop'));
check('roleSessionManager participates in loop roles', main.includes('roleSessionManager.markRunning(role') && main.includes('roleSessionManager.markReady(role'));
check('providerAdapter participates in mock and real roles', adapter.includes('invokeRolePrompt') && adapter.includes('invokeMockPrompt') && adapter.includes('invokeRealPrompt'));
check('Supervisor role is in the loop', main.includes("role: 'supervisor'") && main.includes('parseSupervisorDecision'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
