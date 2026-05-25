// W073-FIX4: Structured UI event logger
// Events persisted to targetDir\.agentloophub\ui_sessions\ or runs\<runId>\
const fs = require('fs');
const path = require('path');

var _sessionId = null;
var _runId = null;
var _targetDir = null;
var _events = [];
var _listeners = [];

function nowIso() { return new Date().toISOString(); }

function shortId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function init(targetDir) {
  _targetDir = targetDir;
  _sessionId = 'ui_' + shortId();
  _events = [];
  ensureSessionDir();
  return _sessionId;
}

function setRunId(runId) {
  _runId = runId;
}

function ensureSessionDir() {
  if (!_targetDir) return;
  var dir = path.join(_targetDir, '.agentloophub', 'ui_sessions', _sessionId);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
}

function getEventsPath() {
  if (!_targetDir) return null;
  if (_runId) {
    var runDir = path.join(_targetDir, '.agentloophub', 'runs', _runId);
    return path.join(runDir, 'ui_events.jsonl');
  }
  var dir = path.join(_targetDir, '.agentloophub', 'ui_sessions', _sessionId);
  return path.join(dir, 'ui_events.jsonl');
}

function log(entry) {
  var event = {
    timestamp: nowIso(),
    sessionId: _sessionId,
    runId: _runId || null,
    level: entry.level || 'info',
    source: entry.source || 'ui',
    slotId: entry.slotId || null,
    providerId: entry.providerId || null,
    eventType: entry.eventType || 'generic',
    message: entry.message || '',
    data: entry.data || null,
    diagnosticsPath: entry.diagnosticsPath || null,
    transcriptPath: entry.transcriptPath || null,
    hint: entry.hint || null
  };
  _events.push(event);
  notifyListeners(event);
  persistEvent(event);
  return event;
}

function persistEvent(event) {
  var p = getEventsPath();
  if (!p) return;
  try {
    fs.appendFileSync(p, JSON.stringify(event) + '\n', 'utf8');
  } catch (_) {}
}

function notifyListeners(event) {
  _listeners.forEach(function(fn) {
    try { fn(event); } catch (_) {}
  });
}

function addListener(fn) {
  _listeners.push(fn);
}

function getEvents(filter) {
  if (!filter) return _events.slice();
  return _events.filter(function(e) {
    if (filter.level && e.level !== filter.level) return false;
    if (filter.source && e.source !== filter.source) return false;
    if (filter.slotId && e.slotId !== filter.slotId) return false;
    if (filter.eventType && e.eventType !== filter.eventType) return false;
    if (filter.runId && e.runId !== filter.runId) return false;
    return true;
  });
}

function getCounts() {
  var total = _events.length;
  var errors = _events.filter(function(e) { return e.level === 'error'; }).length;
  var warns = _events.filter(function(e) { return e.level === 'warn'; }).length;
  return { total: total, errors: errors, warns: warns };
}

function clear() {
  _events = [];
}

module.exports = {
  init, setRunId, log, getEvents, getCounts, addListener, clear, nowIso, shortId
};
