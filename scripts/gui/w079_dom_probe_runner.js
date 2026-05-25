// W079: Attempt to inject DOM probe into running Electron
// This requires the Electron process to have remote debugging enabled.
// Alternative: can be loaded as a renderer script.

var child_process = require('child_process');
var http = require('http');
var path = require('path');
var fs = require('fs');

var reportDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\.agentloophub\\reports';
var probePath = path.join(reportDir, 'w079_gui_probe.json');

var results = {
  generated_at: new Date().toISOString(),
  method: 'CDP_REMOTE_DEBUGGING',
  probe_script: path.join(__dirname, 'w079_dom_probe_monitor_interval.js'),
  status: 'NOT_ATTEMPTED',
  reason: ''
};

// Try to find Electron's remote debugging port
// Default Electron debugging port is 9222 or random
var ports = [9222, 9223, 9224, 9225, 5858];

function tryPort(portIndex) {
  if (portIndex >= ports.length) {
    results.status = 'GUI_DOM_PROBE_NOT_AVAILABLE';
    results.reason = 'Could not connect to Electron remote debugging on any common port. Electron must be started with --remote-debugging-port=9222 for CDP access.';
    results.electron_pids = [];
    try {
      var proc = child_process.spawnSync('powershell', ['-NoProfile', '-Command', "Get-Process electron -ErrorAction SilentlyContinue | Select-Object Id, MainWindowTitle | ConvertTo-Json"], { encoding: 'utf8', timeout: 5000 });
      if (proc.stdout) {
        var procs = JSON.parse(proc.stdout);
        results.electron_pids = Array.isArray(procs) ? procs.map(function(p) { return p.Id; }) : [procs.Id];
        results.electron_found = results.electron_pids.length > 0;
      }
    } catch (_) {}
    finish();
    return;
  }

  var port = ports[portIndex];
  var req = http.get('http://127.0.0.1:' + port + '/json', function(res) {
    var data = '';
    res.on('data', function(chunk) { data += chunk; });
    res.on('end', function() {
      try {
        var targets = JSON.parse(data);
        results.electron_debug_port = port;
        results.debug_targets = targets.length;
        results.status = 'GUI_DOM_PROBE_NOT_AVAILABLE';
        results.reason = 'CDP connection possible but DOM probe injection requires WebSocket connection which is not supported in this CLI session. Electron at port ' + port + ' with ' + targets.length + ' debug targets.';
        finish();
      } catch (_) {
        tryPort(portIndex + 1);
      }
    });
  });
  req.on('error', function() {
    tryPort(portIndex + 1);
  });
  req.setTimeout(2000, function() {
    req.destroy();
    tryPort(portIndex + 1);
  });
}

function finish() {
  fs.writeFileSync(probePath, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));

  // Alternative: run static verification
  if (results.status === 'GUI_DOM_PROBE_NOT_AVAILABLE') {
    results.static_verification = require('./w079_static_css_verify.js');
    fs.writeFileSync(probePath, JSON.stringify(results, null, 2));
    console.log('Static CSS verification results included.');
    console.log('Report written to: ' + probePath);
  }
}

tryPort(0);
