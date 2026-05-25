const pd = require('../src/loop/providerDoctor');
const cliDiscovery = require('../src/cli/cliDiscovery');

async function main() {
  const discovery = cliDiscovery.resolveOpenCodeExecutable();
  console.log('CLI:', discovery.resolvedPath, discovery.versionCheckResult);

  console.log('\n=== Testing Session Capture ===');
  const result = await pd.startAndCaptureSession(discovery.resolvedPath, process.cwd(), 25000);
  console.log('Session captured:', !!result.sessionId);
  console.log('Session ID:', result.sessionId);
  console.log('Method:', result.captureMethod);
  console.log('Stderr tail:', result.stderr.slice(-300) || '(empty)');

  if (result.sessionId) {
    console.log('\n=== Testing Readiness Verification ===');
    const SENTINEL = 'ALH_PROVIDER_READY_OK';
    const verifyResult = await pd.verifyReadiness(discovery.resolvedPath, result.sessionId, SENTINEL, process.cwd(), 120000);
    console.log('Sentinel found:', verifyResult.sentinelFound);
    console.log('Exit code:', verifyResult.exitCode);
    console.log('Error code:', verifyResult.errorCode);
    console.log('Stdout tail:', verifyResult.stdoutTail.slice(-500));
    console.log('Stderr tail:', verifyResult.stderrTail.slice(-500));
    console.log('Session not found:', verifyResult.sessionNotFound);
  }

  process.exit(0);
}

main().catch(function(e) { console.error('Error:', e.message); process.exit(1); });
