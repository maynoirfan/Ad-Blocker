import test from "node:test";
import assert from "node:assert/strict";
import { compileFilterText } from "../src/shared/filter-import.js";
import { validateRuleScope, domainToBlockRule } from "../src/shared/rule-engine.js";
import { DEFAULT_SETTINGS, PROTECTED_DOMAINS } from "../src/shared/constants.js";
import { applyFilterRules, selectActiveRules, installValidatedRules } from "../src/background/filter-manager.js";

test("custom and exclusion rules survive full imported quota", () => {
  const imported = compileFilterText(Array.from({length:5000}, (_,i)=>`ads${i}.example.net`).join("\n"), PROTECTED_DOMAINS);
  const active = selectActiveRules({...DEFAULT_SETTINGS, customDomains:["custom.example.com"],domainExclusions:["doubleclick.net"]}, imported);
  assert.equal(active.length,5000);
  assert.ok(active.some(r=>r.action.type==="block" && r.condition.urlFilter==="||custom.example.com/"));
  assert.ok(active.some(r=>r.action.type==="allow" && r.priority===100 && r.condition.urlFilter==="||doubleclick.net/"));
  assert.deepEqual(selectActiveRules({...DEFAULT_SETTINGS,recoveryMode:true},imported),[]);
});

test("rule validator rejects protected domains, malformed URLs and broadened initiators", () => {
  const original = domainToBlockRule("ads.example.com",PROTECTED_DOMAINS);
  assert.equal(validateRuleScope(original,PROTECTED_DOMAINS),true);
  for (const patch of [
    {urlFilter:"||googlevideo.com/"},
    {urlFilter:"||ads.example.com/path"},
    {initiatorDomains:[...original.condition.initiatorDomains,"unrelated.example"]},
    {topDomains:["youtube.com","unrelated.example"]},
    {resourceTypes:["main_frame"]},
    {regexFilter:".*"},
  ]) assert.equal(validateRuleScope({...original,condition:{...original.condition,...patch}},PROTECTED_DOMAINS),false);
});

test("browser rejection restores original dynamic and static state; filters do not persist on failure", async () => {
  const previousRule=domainToBlockRule("previous.example.com",PROTECTED_DOMAINS);
  let dynamic=[previousRule], enabled=true, rejectNext=false;
  let storage={lastKnownGoodRules:[previousRule],lastKnownGoodHash:"previous"};
  globalThis.chrome={
    storage:{local:{get:async()=>storage,set:async p=>Object.assign(storage,p)}},
    declarativeNetRequest:{
      getDynamicRules:async()=>dynamic,
      getEnabledRulesets:async()=>enabled?["yt_adshield_static"]:[],
      updateDynamicRules:async p=>{dynamic=p.addRules;},
      updateEnabledRulesets:async p=>{
        if(p.disableRulesetIds.length)enabled=false;
        if(p.enableRulesetIds.length)enabled=true;
        if(rejectNext){rejectNext=false;throw Error("injected static API failure");}
      }
    }
  };
  rejectNext=true;
  await assert.rejects(applyFilterRules({...DEFAULT_SETTINGS,protectionEnabled:false}),/injected/);
  assert.equal(enabled,true);
  assert.deepEqual(dynamic,[previousRule]);
  chrome.declarativeNetRequest.updateDynamicRules=async p=>{
    if(p.addRules.some(r=>r.condition.urlFilter==="||new.example.com/"))throw Error("injected dynamic failure");
    dynamic=p.addRules;
  };
  await assert.rejects(installValidatedRules("new.example.com","hagezi-domains"),/injected/);
  assert.equal(enabled,true);
  assert.deepEqual(dynamic,[previousRule]);
  assert.equal(storage.lastKnownGoodHash,"previous");
  assert.deepEqual(storage.lastKnownGoodRules,[previousRule]);
  delete globalThis.chrome;
});
