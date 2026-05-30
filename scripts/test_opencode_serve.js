const { spawn } = require('child_process');
const http = require('http');
const os = require('os');
const path = require('path');

const npmBinDir = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'npm')
  : path.join(os.homedir(), 'AppData', 'Roaming', 'npm');
const cmdPath = process.env.OPENCODE_CMD || path.join(npmBinDir, 'opencode.cmd');
const projectDir = path.resolve(__dirname, '..');

console.log('Starting opencode serve on port 4096...');
const child = spawn(cmdPath, ['serve', '--port', '4096', '--print-logs'], {
  shell: true, windowsHide: true, stdio: 'pipe',
  cwd: projectDir, env: Object.assign({}, process.env)
});

let stderr = '';
child.stderr.on('data', function(d) { stderr += d.toString(); });

function tryHealth() {
  return new Promise(function(resolve) {
    const req = http.get('http://127.0.0.1:4096/health', function(res) {
      let body = '';
      res.on('data', function(d) { body += d; });
      res.on('end', function() { resolve({ status: res.statusCode, body: body }); });
    });
    req.on('error', function() { resolve(null); });
    req.setTimeout(2000, function() { req.destroy(); resolve(null); });
  });
}

async function main() {
  for (let i = 0; i < 10; i++) {
    await new Promise(function(r) { setTimeout(r, 2000); });
    const h = await tryHealth();
    console.log('Attempt ' + (i+1) + ': ' + (h ? 'HTTP ' + h.status + ' ' + h.body.slice(0, 100) : 'not ready'));
    if (h) break;
  }

  console.log('\nServer stderr (last 1000):');
  console.log(stderr.slice(-1000));

  child.kill();
  setTimeout(function() { process.exit(0); }, 1000);
}

main();
