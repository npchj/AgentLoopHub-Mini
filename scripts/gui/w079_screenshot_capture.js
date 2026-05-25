// W079: Screenshot capture script (PowerShell-based for Windows)
// Captures full screen or active window as evidence.
// Does NOT require OpenCode to "see" the screenshot.
// Screenshots saved for human/ChatGPT review.

var child_process = require('child_process');
var path = require('path');
var fs = require('fs');

var outputDir = 'C:\\MINICS\\AGLH_FIX22_REAL_AUTO\\.agentloophub\\reports\\w079_screenshots';
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

var timestamp = new Date().toISOString().replace(/[:.]/g, '-');
var results = [];

// Method 1: Use Add-Type to capture screen via .NET (PowerShell)
var psScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$screen = [System.Windows.Forms.Screen]::PrimaryScreen
$bounds = $screen.Bounds
$bitmap = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.X, $bounds.Y, 0, 0, $bounds.Size)
$graphics.Dispose()

$path = '${outputDir.replace(/\\/g, '\\\\')}\\\\w079_screenshot_${timestamp}.png'
$bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()

Write-Output "SCREENSHOT_SAVED:$path"
Write-Output "SIZE:$( (Get-Item $path).Length )"
`;

try {
  var result = child_process.spawnSync('powershell', ['-NoProfile', '-Command', psScript], {
    encoding: 'utf8',
    timeout: 15000
  });
  
  var output = (result.stdout || '') + (result.stderr || '');
  var pathMatch = output.match(/SCREENSHOT_SAVED:(.+)/);
  var sizeMatch = output.match(/SIZE:(\d+)/);
  
  if (pathMatch) {
    results.push({ method: 'dotnet_screenshot', status: 'OK', path: pathMatch[1].trim(), sizeBytes: sizeMatch ? parseInt(sizeMatch[1]) : null });
  } else {
    results.push({ method: 'dotnet_screenshot', status: 'FAIL', error: output.slice(0, 500) });
  }
} catch (e) {
  results.push({ method: 'dotnet_screenshot', status: 'ERROR', error: e.message });
}

var report = {
  generated_at: new Date().toISOString(),
  output_dir: outputDir,
  screenshot_count: results.filter(function(r) { return r.status === 'OK'; }).length,
  results: results
};

var reportPath = path.join(outputDir, '..', 'w079_screenshot_capture_report.json');
fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log('Report written to: ' + reportPath);
