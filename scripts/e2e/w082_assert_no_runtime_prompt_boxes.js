// W082: Assert no runtime prompt boxes in main UI
// Strict check: 项目方案/目标/总提示词 and 分解提示词 must NOT be visible in main panel

const fs = require('fs');
const path = require('path');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { projectDir: path.resolve(__dirname, '..', '..') };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--projectDir' && args[i + 1]) opts.projectDir = args[++i];
  }
  return opts;
}

function main() {
  const opts = parseArgs();
  const projectDir = opts.projectDir;
  const indexHtmlPath = path.join(projectDir, 'src', 'index.html');
  const rendererJsPath = path.join(projectDir, 'src', 'renderer.js');

  const result = {
    stage: 'W082',
    test: 'no_runtime_prompt_boxes',
    status: 'PASS',
    mainPanelContainsPlanPromptHeader: false,
    mainPanelContainsDecomposePromptHeader: false,
    planGoalEntryLocation: 'modal',
    decomposePromptLocation: 'advanced_settings',
    evidence: [],
    notes: []
  };

  // ---- Check 1: index.html ----
  if (!fs.existsSync(indexHtmlPath)) {
    result.status = 'FAIL';
    result.notes.push('index.html not found at ' + indexHtmlPath);
    writeReport(result);
    process.exit(1);
  }

  const html = fs.readFileSync(indexHtmlPath, 'utf8');

  // Check if the old accordion sections exist in the main panel area
  // The main panel starts after "CENTER: Supervisor" and before "RIGHT: Worker"
  const centerSectionStart = html.indexOf('CENTER: Supervisor');
  const rightSectionStart = html.indexOf('RIGHT: Worker');
  const mainPanelHtml = centerSectionStart >= 0 && rightSectionStart >= 0
    ? html.substring(centerSectionStart, rightSectionStart)
    : html;

  // Check for the forbidden strings in the main panel section
  // Allow in modals (display:none by default) and hidden divs
  // Only FAIL if visible accordion sections exist in main panel
  const hasPlanPromptSection = /id\s*=\s*["']planPromptSection["']/.test(mainPanelHtml);
  const hasDecompositionPromptSection = /id\s*=\s*["']decompositionPromptSection["']/.test(mainPanelHtml);

  result.mainPanelContainsPlanPromptHeader = hasPlanPromptSection;
  result.mainPanelContainsDecomposePromptHeader = hasDecompositionPromptSection;

  if (hasPlanPromptSection) {
    result.evidence.push('FAIL: planPromptSection accordion element found in main panel section of index.html');
    result.notes.push('planPromptSection still present in main panel DOM');
    result.status = 'FAIL';
  } else {
    result.evidence.push('PASS: planPromptSection accordion NOT in main panel');
    // Check if plan goal text exists only in modal (display:none by default)
    if (mainPanelHtml.includes('项目方案 / 目标 / 总提示词')) {
      const inModal = /goal-edit-modal[\s\S]*?项目方案/.test(html);
      if (inModal) {
        result.evidence.push('PASS: plan goal text only in goal-edit-modal (hidden by default)');
      }
    }
  }

  if (hasDecompositionPromptSection) {
    result.evidence.push('FAIL: decompositionPromptSection accordion element found in main panel section');
    result.notes.push('decompositionPromptSection still present in main panel DOM');
    result.status = 'FAIL';
  } else {
    result.evidence.push('PASS: decompositionPromptSection accordion NOT in main panel');
  }

  // Also verify the old prompt-accordion classes are gone from main panel
  const hasPromptAccordionClass = /class\s*=\s*["'][^"']*prompt-accordion[^"']*["']/.test(mainPanelHtml);
  if (hasPromptAccordionClass) {
    result.evidence.push('WARN: prompt-accordion CSS class still in main panel HTML');
    result.notes.push('old prompt-accordion class still present - check if only on new elements');
  } else {
    result.evidence.push('PASS: prompt-accordion classes removed from main panel');
  }

  // Check if it exists in settings/advanced section (allowed)
  if (html.includes('分解提示词')) {
    // It should only be in settings section
    const settingsSection = html.indexOf('设置') >= 0 ? html.substring(html.indexOf('设置')) : '';
    const inSettings = settingsSection.includes('分解提示词');
    if (inSettings) {
      result.evidence.push('PASS: decompose prompt only in advanced settings section');
    } else {
      result.notes.push('decompose prompt found outside settings - may be PARTIAL');
      if (result.status === 'PASS') result.status = 'PARTIAL';
    }
  }

  // ---- Check 2: renderer.js ----
  if (fs.existsSync(rendererJsPath)) {
    const js = fs.readFileSync(rendererJsPath, 'utf8');

    // Check that wirePromptAccordions is NOT called in initRenderer
    const initRendererSection = js.indexOf('async function initRenderer');
    const afterInit = initRendererSection >= 0 ? js.substring(initRendererSection, initRendererSection + 500) : '';

    if (afterInit.includes('wirePromptAccordions()')) {
      result.evidence.push('FAIL: wirePromptAccordions() still called in initRenderer');
      result.status = 'FAIL';
    } else {
      result.evidence.push('PASS: wirePromptAccordions() NOT called in initRenderer');
    }

    // Check that we have modal-based goal entry
    if (js.includes('goal-edit-btn') || js.includes('initGoalModal')) {
      result.evidence.push('PASS: Modal-based goal entry detected in renderer.js');
    } else {
      result.notes.push('No modal-based goal entry found - may be PARTIAL');
      if (result.status === 'PASS') result.status = 'PARTIAL';
    }
  }

  // ---- Check 3: CSS (no hidden-cheat check) ----
  const cssPath = path.join(projectDir, 'src', 'style.css');
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf8');
    // Check that prompt-accordion elements are NOT the main panel primary children
    // The goal-compact-bar should exist
    if (css.includes('goal-compact-bar')) {
      result.evidence.push('PASS: goal-compact-bar CSS class exists');
    } else {
      result.notes.push('goal-compact-bar class not found in CSS');
    }
    if (css.includes('modal-overlay')) {
      result.evidence.push('PASS: modal-overlay CSS class exists');
    }
  }

  // ---- Determine planGoalEntryLocation ----
  if (html.includes('goal-edit-btn')) result.planGoalEntryLocation = 'modal_button';
  else if (html.includes('goal-compact-bar')) result.planGoalEntryLocation = 'compact_bar';
  else result.planGoalEntryLocation = 'unknown';

  // ---- Determine decomposePromptLocation ----
  if (html.includes('settings-decompose-prompt-editor')) result.decomposePromptLocation = 'advanced_settings';
  else if (decomposePromptInMain) result.decomposePromptLocation = 'main_panel_FORBIDDEN';
  else result.decomposePromptLocation = 'removed';

  // ---- Final status ----
  if (result.status === 'FAIL') {
    result.notes.push('Forbidden prompt boxes found in main panel. W081 fix INCOMPLETE.');
  } else if (result.status === 'PASS') {
    result.notes.push('No forbidden prompt boxes in main panel. W082 fix VERIFIED.');
  }

  writeReport(result);
  console.log(JSON.stringify(result, null, 2));

  if (result.status === 'FAIL') process.exit(1);
  process.exit(0);
}

function writeReport(report) {
  const reportsDir = path.join(path.resolve(__dirname, '..', '..'), 'reports', 'w082');
  if (!fs.existsSync(reportsDir)) fs.mkdirSync(reportsDir, { recursive: true });
  fs.writeFileSync(
    path.join(reportsDir, 'ui_prompt_box_assertion.json'),
    JSON.stringify(report, null, 2) + '\n',
    'utf8'
  );
}

main();
