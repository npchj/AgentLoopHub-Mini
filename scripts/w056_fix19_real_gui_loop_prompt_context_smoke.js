const fs = require('fs');
const path = require('path');
const {
  buildFix19BuilderPrompt,
  buildFix19AuditorPrompt,
  buildFix19SupervisorPrompt
} = require('../src/loop/promptBuilder');

const root = path.resolve(__dirname, '..');
const targetDir = path.join(root, 'workspace', 'runtime_acceptance', 'w056_fix19_prompt_context_target');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'electron', 'main.js'), 'utf8');
const outputRenderer = fs.readFileSync(path.join(root, 'src', 'terminal', 'outputRenderer.js'), 'utf8');

let passed = 0;
let failed = 0;

function check(label, condition) {
  if (condition) {
    passed += 1;
    console.log('[PASS] ' + label);
  } else {
    failed += 1;
    console.error('[FAIL] ' + label);
  }
}

function hasHeader(prompt, role, round) {
  return prompt.includes('AGENTLOOPHUB_ROLE_EXECUTION_CONTEXT') &&
    prompt.includes(`role=${role}`) &&
    prompt.includes(`round=${round}`) &&
    prompt.includes(`targetDir=${targetDir}`) &&
    prompt.includes('mustUseTargetDir=true') &&
    prompt.includes('noClarification=true') &&
    prompt.includes('noGlobalConfig=true') &&
    prompt.includes('noCredentialRead=true') &&
    prompt.includes('noPaidModelSwitch=true') &&
    prompt.includes('expectedAction=') &&
    prompt.includes('expectedEvidence=');
}

console.log('\n=== W056 FIX19 REAL GUI LOOP PROMPT CONTEXT SMOKE ===\n');

const builderPrompt = buildFix19BuilderPrompt({ round: 1, targetDir, stageId: 'W056-FIX19-SMOKE' });
const auditorPrompt = buildFix19AuditorPrompt({ round: 1, targetDir, stageId: 'W056-FIX19-SMOKE' });
const supervisorPrompt = buildFix19SupervisorPrompt({ round: 2, targetDir, stageId: 'W056-FIX19-SMOKE' });

check('builder prompt contains exact targetDir context header', hasHeader(builderPrompt, 'builder', 1));
check('builder prompt forbids clarification and workspace-empty stop', builderPrompt.includes('Do not ask the user what to do') && builderPrompt.includes('Do not stop because the workspace looks empty'));
check('auditor prompt reviews files and tests in targetDir', hasHeader(auditorPrompt, 'auditor', 1) && auditorPrompt.includes('Review files in targetDir') && auditorPrompt.includes('node tests\\run_all_tests.js'));
check('supervisor prompt enforces round 1 continue and round 2 pass only with evidence', hasHeader(supervisorPrompt, 'supervisor', 2) && supervisorPrompt.includes('Round 1 must decide CONTINUE') && supervisorPrompt.includes('PARTIAL_TARGET_DIR_NO_EVIDENCE'));
check('main invokes all role prompts with targetDir', ['buildFix19BuilderPrompt', 'buildFix19AuditorPrompt', 'buildFix19SupervisorPrompt'].every((name) => main.includes(name)) && main.includes('targetDir,'));
check('provider waiting indicator is visible', main.includes('[system] waiting provider: role=') && main.includes('WAITING_PROVIDER'));
check('provider timeout is explicit partial', main.includes('PARTIAL_PROVIDER_TIMEOUT') && main.includes('result.timeout ?'));
check('raw provider JSON hidden by default', renderer.includes('DEFAULT_SHOW_RAW_PROVIDER_EVENTS = false') && main.includes('showRawProviderEvents: false') && outputRenderer.includes('showRawProviderEvents'));
check('visible terminal does not intentionally print raw session JSON', !renderer.includes('JSON.stringify(sessionState)') && !main.includes("sender.send('terminal:data', role, JSON.stringify"));
check('Supervisor collapse button has not returned', !/supervisor.*(collapse|fold|toggle)/i.test(html));
check('Bidding Mode has not returned', !/Bidding Mode|竞标模式|BID_MODE/.test(html + renderer + main));
check('Start and Run One Round use backend IPC rather than state-only stub', renderer.includes('api.loop.start') && renderer.includes('api.loop.runOneRound') && main.includes("ipcMain.handle('loop:start'") && main.includes("ipcMain.handle('loop:runOneRound'"));
check('targetDir prompt context has no C:\\MINICS fallback', !builderPrompt.includes('C:\\MINICS') && !auditorPrompt.includes('C:\\MINICS') && !supervisorPrompt.includes('C:\\MINICS'));

console.log(`\nTOTAL=${passed + failed} PASS=${passed} FAIL=${failed}`);
if (failed > 0) process.exit(1);
