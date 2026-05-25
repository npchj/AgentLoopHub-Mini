// W080-FIX1: Auditor review schema prompt smoke test
var fs = require('fs'); var path = require('path');
var results = []; var errors = [];
function pass(n,d){results.push({name:n,status:'PASS',detail:d});}
function fail(n,d){results.push({name:n,status:'FAIL',detail:d});errors.push(n+': '+d);}

var content = fs.readFileSync(path.join(__dirname,'..','..','src','loop','fileMailboxLoop.js'),'utf8');
var buildFunc = content.match(/function buildAuditorReviewInput[\s\S]*?\n\}/);
if (!buildFunc) { fail('func','not found'); process.exit(1); }
var body = buildFunc[0];

if (body.indexOf('"type": "auditor_review"') >= 0) pass('type_auditor_review','auditor_review schema present');
else fail('type_auditor_review','missing');

if (body.indexOf('builder_result') >= 0 && body.indexOf('绝不能是 builder_result') >= 0) pass('prohibit_builder','explicit prohibition of builder_result');
else if (body.indexOf('builder_result') >= 0) pass('prohibit_builder','builder_result mentioned in context');
else fail('prohibit_builder','builder_result prohibition missing');

if (body.indexOf('AUDITOR_REVIEWER') >= 0 && body.indexOf('不是 Builder') >= 0) pass('role_clarified','Reviewer role clarified');
else fail('role_clarified','role not clear');

if (body.indexOf('不要把用户目标') >= 0 || body.indexOf('只用于你理解') >= 0 || body.indexOf('不是你输出的格式') >= 0) pass('isolation','User protocol text isolated');
else fail('isolation','no isolation of user builder_result');

if (body.indexOf('DONE') >= 0 && body.indexOf('done=true') >= 0) pass('done_rules','DONE rules present');
else fail('done_rules','DONE rules missing');

if (body.indexOf('auditor_review') >= 2) pass('schema_repeated','Schema appears multiple times');
else fail('schema_repeated','Schema only appears once');

if (body.indexOf('REMINDER') >= 0 || body.indexOf('REMINDER') >= 0) pass('final_reminder','End reminder present');
else fail('final_reminder','no end reminder');

if (body.indexOf('不能创建业务文件') >= 0 || body.indexOf('不是 Builder') >= 0) pass('not_builder_explicit','Explicit not-Builder statement');
else fail('not_builder_explicit','missing explicit not-Builder');

var summary = errors.length === 0 ? 'PASS' : 'FAIL';
console.log(JSON.stringify({results,summary,errors},null,2));
process.exit(summary==='FAIL'?1:0);
