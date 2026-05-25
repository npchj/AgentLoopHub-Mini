const crypto = require('crypto');
const sha256 = t => crypto.createHash('sha256').update(String(t||'')).digest('hex');
const nowIso = () => new Date().toISOString();

let a = null;
const H = 'b989ea5c5dc218ec104e56b716fb009ae806bc36607801786598087275ec6a10';
function create(h) { const m = h === H; a = { id:'w042-'+nowIso(),stage:'W042',createdAt:nowIso(),expiresAt:new Date(Date.now()+600000).toISOString(),ttlSeconds:600,providerId:'opencode',role:'builder',scope:'one-round',hashMatched:m,hashRecorded:m?'b989ea5c5dc218ec':sha256(h).slice(0,16),plaintextStored:false,consumed:false,freshW042Only:true,notW033W036W040:true,reason:m?'W042_VALID':'W042_HASH_MISMATCH'}; return a; }
function validate() { if(!a) return {valid:false,reason:'NOT_CREATED'}; if(a.consumed) return {valid:false,reason:'CONSUMED'}; if(new Date()>new Date(a.expiresAt)){a.expired=true;return{valid:false,reason:'EXPIRED'}} if(!a.hashMatched) return {valid:false,reason:'HASH'}; return {valid:true,reason:'W042_VALID',hash:a.hashRecorded}; }
function consume() { if(a)a.consumed=true; return a; }
function get() { return a; }
function reset() { a = null; }
module.exports = { H, create, validate, consume, get, reset };
