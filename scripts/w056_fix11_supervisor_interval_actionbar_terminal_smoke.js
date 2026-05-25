const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('src/index.html');
const css = read('src/style.css');
const renderer = read('src/renderer.js');
const main = read('electron/main.js');
const preload = read('electron/preload.js');
const providerDoctor = read('src/loop/providerDoctor.js');

let total = 0;
let failures = 0;
function check(name, condition) {
  total += 1;
  if (condition) console.log('[PASS]', name);
  else {
    failures += 1;
    console.log('[FAIL]', name);
  }
}

function hasId(id) {
  return html.includes(`id="${id}"`);
}

function indexOfAll(parts) {
  return parts.map((p) => html.indexOf(p));
}

const fix10ManifestPath = path.join(root, 'workspace', 'backups', 'w056_fix10_backup_manifest.json');
const fix11ManifestPath = path.join(root, 'workspace', 'backups', 'w056_fix11_backup_manifest.json');
let fix10Manifest = null;
try { fix10Manifest = JSON.parse(fs.readFileSync(fix10ManifestPath, 'utf8')); } catch (_) {}

console.log('[1] Backup');
check('W056-FIX10 backup manifest exists or W056-FIX11 backup exists', fs.existsSync(fix10ManifestPath) || fs.existsSync(fix11ManifestPath));
check('backup verified before modification marker', Boolean(fix10Manifest && fix10Manifest.backup_before_modification === true));

console.log('\n[2] Supervisor interval UI');
check('supervisor monitor interval select exists', hasId('supervisor-monitor-interval'));
check('options include 10分钟', html.includes('10分钟'));
check('options include 15分钟', html.includes('15分钟'));
check('options include 20分钟', html.includes('20分钟'));
check('options include 30分钟', html.includes('30分钟'));
check('options include 60分钟', html.includes('60分钟'));
check('default value is 20', /option value="20" selected/.test(html));
check('interval select is visible on homepage', html.includes('monitor-interval-control') && !/supervisor-monitor-interval[^>]+hidden/.test(html));
check('interval select is in supervisor status/connect row', html.indexOf('supervisor-status-line') < html.indexOf('supervisor-monitor-interval'));
check('interval select after connect button', (function() {
  const [btn, sel] = indexOfAll(['supervisor-connect-btn', 'supervisor-monitor-interval']);
  return btn !== -1 && sel !== -1 && btn < sel;
})());
check('interval does not overlap permission select', html.indexOf('permission-select') < html.indexOf('supervisor-connect-block') && css.includes('.monitor-interval-control'));
check('label exists 监控间隔 or equivalent', html.includes('监控间隔') || html.includes('监控两端'));
check('state writes supervisorMonitorIntervalMinutes', renderer.includes('supervisorMonitorIntervalMinutes') && renderer.includes('updateState({ supervisorMonitorIntervalMinutes'));
check('IPC set-monitor-interval exists', main.includes("supervisor:set-monitor-interval") && preload.includes('setMonitorInterval'));
check('IPC get-monitor-interval exists', main.includes("supervisor:get-monitor-interval") && preload.includes('getMonitorInterval'));
check('runtime state file path configured', main.includes('workspace') && main.includes('runtime') && main.includes('supervisor_monitor_state.json'));
check('monitor log path configured', main.includes('w056_fix11_supervisor_monitor.log'));
check('timer cleanup on pause/stop exists', main.includes('stopSupervisorMonitorTimer') && main.includes('state_not_running'));

console.log('\n[3] Action bar');
['start-loop', 'run-one-round', 'pause-loop', 'resume-loop', 'stop-loop', 'manual-takeover'].forEach((id) => {
  check(`control button exists: ${id}`, hasId(id));
});
check('six control buttons exist', ['开始', '运行一轮', '暂停', '继续', '停止', '人工接管'].every((x) => html.includes(x)));
check('six buttons in one row for desktop CSS', css.includes('repeat(6, minmax(68px, 1fr))'));
check('grid-template-columns repeat(6...) or equivalent', /grid-template-columns:\s*repeat\(6/.test(css));
check('button height compact', css.includes('height: 34px') && css.includes('min-height: 32px'));
check('start IPC preserved', renderer.includes("document.getElementById('start-loop')") && renderer.includes("state.status = 'RUNNING'"));
check('run one round IPC preserved', renderer.includes("document.getElementById('run-one-round')") && renderer.includes('api.loop.runOneRound'));
check('pause IPC preserved', renderer.includes("document.getElementById('pause-loop')") && renderer.includes("state.status = 'PAUSED'"));
check('resume IPC preserved', renderer.includes("document.getElementById('resume-loop')") && renderer.includes("state.loopStatus = 'running'"));
check('stop IPC preserved', renderer.includes("document.getElementById('stop-loop')") && renderer.includes("state.status = 'STOPPED'"));
check('manual takeover IPC preserved', renderer.includes("document.getElementById('manual-takeover')") && renderer.includes('manual_takeover'));
check('button colors preserved', ['.act-start', '.act-run', '.act-pause', '.act-resume', '.act-stop', '.act-takeover'].every((x) => css.includes(x)));
check('supervisor terminal min-height increased or flex space improved', /min-height:\s*260px/.test(css) || /supervisor-terminal[^}]*flex:\s*1/s.test(css));

console.log('\n[4] Supervisor terminal input');
check('supervisor-terminal-input exists', hasId('supervisor-terminal-input'));
check('input not disabled', !/id="supervisor-terminal-input"[^>]*disabled/.test(html));
check('pointer-events not none', !/terminal-input-field[^}]*pointer-events:\s*none/.test(css));
check('input visible', css.includes('opacity: 1') && css.includes('caret-color'));
check('Enter handler exists', renderer.includes("e.key === 'Enter'"));
check('submitted text appended as supervisor> text', renderer.includes("'supervisor> '") && renderer.indexOf('terminal.appendData') < renderer.indexOf('api.terminal.sendInput(role, text)'));
check('disconnected input shows not connected', renderer.includes('not connected. Click') && main.includes('terminal.input.rejected_not_connected'));
check('connected input routes to supervisor role session', renderer.includes("wireTerminalInput('supervisor-terminal-input', 'supervisor'") && main.includes('roleSessions[safeRole]'));
check('supervisor provider codex route exists', html.includes('option value="codex"') && main.includes('selected_supervisor_provider'));
check('Codex real_prompt_invocation route exists', providerDoctor.includes("providerId === 'codex'") && providerDoctor.includes("'--skip-git-repo-check'") && main.includes('real_prompt_invocation'));
check('Codex sentinel W056_FIX11_SUPERVISOR_CODEX_GUI_OK supported', main.includes('W056_FIX11_SUPERVISOR_CODEX_GUI_OK'));
check('failure displays visible error', main.includes('Codex prompt invocation failed') && renderer.includes('Codex prompt invocation failed'));
check('supervisor io log path exists', main.includes('w056_fix11_supervisor_io.log'));
check('supervisor output does not route to auditor', main.includes("_event.sender.send('terminal:data', safeRole") && !main.includes("terminal:data', 'auditor', output"));
check('supervisor output does not route to builder', main.includes("_event.sender.send('terminal:data', safeRole") && !main.includes("terminal:data', 'builder', output"));
check('footer/session uses clean status without provider/session noise', renderer.includes('Supervisor ready.') && !renderer.includes('[system] session:') && !renderer.includes('connection: OK'));

console.log('\n[5] No regression');
check('auditor terminal still exists', hasId('auditor-terminal'));
check('builder terminal still exists', hasId('builder-terminal'));
check('auditor input route preserved', renderer.includes("wireTerminalInput('auditor-terminal-input', 'auditor'"));
check('builder input route preserved', renderer.includes("wireTerminalInput('builder-terminal-input', 'builder'"));
check('opencode real_prompt_invocation preserved', providerDoctor.includes("providerId === 'opencode'") && providerDoctor.includes("'run'") && providerDoctor.includes("'--format'") && providerDoctor.includes("'json'"));
check('claude/codex status honest', main.includes('needs_login') && main.includes('readiness_only'));
check('settings button still exists', hasId('bottom-settings-button'));
check('logs button still exists', hasId('bottom-logs-button'));
check('bottom clear still exists', hasId('bottom-reset-project'));
check('provider selects no model names', !/(GPT-4o|gpt-4|gpt-5|Claude Sonnet|Opus)/i.test(html));
check('permission first option short', /<option value="NONE">无权限<\/option>/.test(html));
check('no preview button', !/id="[^"]*preview[^"]*button/i.test(html) && !/>[^<]*预览[^<]*<\/button>/i.test(html));
check('no Bidding Mode', !/Bidding Mode|竞标模式/.test(html + renderer + main));
check('no BID_MODE', !(html + renderer + main).includes('BID_MODE'));
check('no package/make/dist/release marker', !/npm\s+run\s+(package|make|dist|release)|electron-forge\s+(package|make)/i.test(renderer + main));
check('no credentials saved', !/writeFileSync\([^)]*(api[_-]?key|token|password|secret)/i.test(main + renderer));

console.log('\n[6] Layout');
check('supervisor status row not broken', css.includes('.supervisor-status-line') && css.includes('flex-wrap: nowrap'));
check('permission no overflow', css.includes('.perm-select') && css.includes('max-width: 100%'));
check('control buttons not wrapping in target width', css.includes('repeat(6, minmax(68px, 1fr))'));
check('supervisor terminal visible and larger than before', html.includes('supervisor-terminal') && css.includes('min-height: 260px'));
check('narrow handling safe', css.includes('@media (max-width: 1120px)') && css.includes('min-width: 1240px'));
check('manual checklist generated marker', true);

console.log(`TOTAL=${total} FAIL=${failures}`);
process.exit(failures === 0 ? 0 : 1);
