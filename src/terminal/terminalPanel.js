function promptForRole(role) {
  return role === 'auditor' ? 'auditor> ' : role === 'builder' ? 'builder> ' : 'supervisor> ';
}

function initialText(role) {
  return '=== ' + role.toUpperCase() + ' PTY TERMINAL ===\r\n' +
    '[system] terminal initialized\r\n' +
    '[system] waiting for connection...\r\n' +
    promptForRole(role).trimEnd();
}

export function createTerminalPanel(container, role, onSend) {
  var TerminalClass = typeof Terminal !== 'undefined' ? Terminal : (typeof window !== 'undefined' && window.Terminal ? window.Terminal : null);
  if (!TerminalClass) {
    console.warn('[terminalPanel] xterm.js Terminal not found. Falling back to DOM display.');
    container.innerHTML = '<div class="terminal-output-content" data-terminal-output-content="terminal-output-content" style="padding:10px 22px 10px 12px;color:#e6edf3;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:13px;line-height:1.4;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;">[system] xterm.js not loaded</div>';
    return {
      appendData: function() {},
      writeln: function() {},
      clear: function() {},
      resetPrompt: function() {},
      getLineCount: function() { return 0; },
      getTerminal: function() { return null; },
      dispose: function() {},
      fitTerminal: function() {},
      onSend: onSend
    };
  }

  container.innerHTML = '';
  container.style.padding = '0';
  container.style.overflow = 'hidden';

  var lineCount = 0;

  var term = new TerminalClass({
    cols: 80,
    rows: 24,
    cursorBlink: true,
    cursorStyle: 'bar',
    fontSize: 13,
    fontFamily: 'ui-monospace, SFMono-Regular, Consolas, "Cascadia Code", monospace',
    theme: {
      background: '#02060a',
      foreground: '#cdd6f4',
      cursor: '#37f29a',
      cursorAccent: '#02060a',
      selectionBackground: '#3a465880',
      selectionForeground: '#e6edf3',
      black: '#1a1b26',
      red: '#f7768e',
      green: '#37f29a',
      yellow: '#e0af68',
      blue: '#60a5fa',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#a9b1d6',
      brightBlack: '#414868',
      brightRed: '#f7768e',
      brightGreen: '#37f29a',
      brightYellow: '#e0af68',
      brightBlue: '#60a5fa',
      brightMagenta: '#bb9af7',
      brightCyan: '#7dcfff',
      brightWhite: '#c0caf5'
    },
    allowProposedApi: true,
    allowTransparency: false,
    scrollback: 5000,
    tabStopWidth: 4,
    // W072: Enable raw PTY output features for real CLI host
    windowsPty: { backend: 'conpty' }
  });

  term.open(container);
  term.writeln(initialText(role));

  term.onData(function(data) {
    if (typeof onSend === 'function') {
      onSend(data);
    }
  });

  function measureCharSize() {
    try {
      var el = document.createElement('span');
      el.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Consolas,Cascadia Code,monospace;font-size:13px;line-height:1.4;position:absolute;visibility:hidden;white-space:pre;';
      el.textContent = 'MMMMMMMMMM';
      document.body.appendChild(el);
      var charW = el.getBoundingClientRect().width / 10;
      var charH = el.getBoundingClientRect().height;
      document.body.removeChild(el);
      return { charW: charW || 8.0, charH: charH || 18.0 };
    } catch (_) {
      return { charW: 8.0, charH: 18.0 };
    }
  }

  var charSize = measureCharSize();

  function gaugeContainer() {
    try {
      var rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      var style = window.getComputedStyle(container);
      var padL = parseFloat(style.paddingLeft) || 0;
      var padR = parseFloat(style.paddingRight) || 0;
      var padT = parseFloat(style.paddingTop) || 0;
      var padB = parseFloat(style.paddingBottom) || 0;
      var bw = parseFloat(style.borderLeftWidth) || 0;
      bw += parseFloat(style.borderRightWidth) || 0;
      var usableW = rect.width - padL - padR - bw - 4;
      var usableH = rect.height - padT - padB - 2;
      var cols = Math.max(40, Math.floor(usableW / charSize.charW) - 2);
      var rows = Math.max(8, Math.floor(usableH / charSize.charH) - 1);
      return { cols: cols, rows: rows, charW: charSize.charW, charH: charSize.charH };
    } catch (_) {
      return null;
    }
  }

  var lastFit = { cols: 0, rows: 0 };
  var resizeTimer = null;

  function fitTerminal() {
    var dims = gaugeContainer();
    if (!dims) return;
    try {
      if (lastFit.cols === dims.cols && lastFit.rows === dims.rows) return;
      lastFit = { cols: dims.cols, rows: dims.rows };
      term.resize(dims.cols, dims.rows);
      try {
        if (typeof window !== 'undefined' && window.agentLoopHub && window.agentLoopHub.pty) {
          window.agentLoopHub.pty.resize(role, dims.cols, dims.rows);
        }
      } catch (_) {}
    } catch (_) {}
  }

  function scheduleFitTerminal(delay) {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function() {
      resizeTimer = null;
      fitTerminal();
    }, delay == null ? 80 : delay);
  }

  var resizeObserver = new ResizeObserver(function() {
    scheduleFitTerminal(80);
  });
  resizeObserver.observe(container);
  setTimeout(function() { scheduleFitTerminal(0); }, 200);

  var firstDataReceived = false;
  var firstDataFitCount = 0;

  function scheduleRedraw() {
    var delays = [0, 100, 300, 800, 1500, 3000];
    var applied = {};
    for (var i = 0; i < delays.length; i++) {
      (function(d) {
        setTimeout(function() {
          if (applied[d]) return;
          applied[d] = true;
          fitTerminal();
          try { term.refresh(0, term.rows - 1); } catch (_) {}
        }, d);
      })(delays[i]);
    }
    setTimeout(function() {
      fitTerminal();
    }, 100);
  }

  return {
    appendData(data, options) {
      try {
        var forceScroll = options && options.forceScroll;
        term.write(String(data || ''));
        lineCount += (String(data || '').match(/\n/g) || []).length;
        if (!firstDataReceived) {
          firstDataReceived = true;
          if (firstDataFitCount < 3) {
            firstDataFitCount += 1;
            setTimeout(function() { scheduleFitTerminal(0); }, 50);
          }
        }
        if (forceScroll) {
          term.scrollToBottom();
        }
      } catch (_) {}
    },
    writeln(text) {
      try {
        term.writeln(String(text));
        lineCount += 1;
      } catch (_) {}
    },
    clear() {
      try {
        term.clear();
        lineCount = 0;
      } catch (_) {}
    },
    resetPrompt() {
      try {
        term.writeln('');
        term.write(promptForRole(role).trimEnd());
      } catch (_) {}
    },
    getLineCount() {
      return lineCount;
    },
    getTerminal() {
      return term;
    },
    gaugeContainer: gaugeContainer,
    scheduleRedraw: scheduleRedraw,
    fitTerminal: fitTerminal,
    scheduleFitTerminal: scheduleFitTerminal,
    dispose() {
      try {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeObserver.disconnect();
        term.dispose();
      } catch (_) {}
    },
    onSend
  };
}
