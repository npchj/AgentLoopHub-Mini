const crypto = require('crypto');
const sha256 = t => crypto.createHash('sha256').update(String(t||'')).digest('hex');
const nowIso = () => new Date().toISOString();

let a = null;
const H = '442aff63fe9c0055c37d42f85db95cbbd9a920a69596e3a179bd3bee4e8bf8d1';
const APPROVED_PROMPT = '\u8bf7\u53ea\u56de\u590d\u4e00\u884c\uff1aAGENTLOOP_ONE_ROUND_OK\n\u4e0d\u8981\u8bfb\u53d6\u6587\u4ef6\uff0c\u4e0d\u8981\u4fee\u6539\u6587\u4ef6\uff0c\u4e0d\u8981\u8fd0\u884c\u547d\u4ee4\uff0c\u4e0d\u8981\u8bbf\u95ee\u914d\u7f6e\u6216\u51ed\u8bc1\u3002';
const PROMPT_HASH = sha256(APPROVED_PROMPT);

function create(h) { const m = h === H; a = { id:'w044-'+nowIso(),stage:'W044',createdAt:nowIso(),expiresAt:new Date(Date.now()+600000).toISOString(),ttlSeconds:600,providerId:'opencode',role:'builder',scope:'one-round',hashMatched:m,hashRecorded:m?'442aff63fe9c0055':sha256(h).slice(0,16),promptHashRecorded:PROMPT_HASH.slice(0,16),plaintextStored:false,promptPlaintextPubliclyStored:false,consumed:false,freshW044Only:true,reason:m?'W044_VALID':'W044_HASH_MISMATCH'}; return a; }
function validate() { if(!a) return {valid:false,reason:'NOT_CREATED'}; if(a.consumed) return {valid:false,reason:'CONSUMED'}; if(new Date()>new Date(a.expiresAt)){a.expired=true;return{valid:false,reason:'EXPIRED'}} if(!a.hashMatched) return {valid:false,reason:'HASH'}; return {valid:true,reason:'W044_VALID',hash:a.hashRecorded}; }
function consume() { if(a)a.consumed=true; return a; }
function get() { return a; }
function reset() { a = null; }
module.exports = { H, APPROVED_PROMPT, PROMPT_HASH, create, validate, consume, get, reset };
