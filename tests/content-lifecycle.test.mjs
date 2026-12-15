import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { DEFAULT_SETTINGS } from "../src/shared/constants.js";

const code=await readFile(new URL("../src/content/content-script.js",import.meta.url),"utf8");
function setup({ deferSettings = false } = {}) {
  class Element {
    constructor(){this.dataset={};this.attributes=new Map();this.isConnected=true;this.muted=false;this.playbackRate=1.25;this.currentTime=4;this.classList={contains:()=>false};}
    getBoundingClientRect(){return {width:100,height:100};}
    setAttribute(key,value){this.attributes.set(key,value);}
    getAttribute(key){return this.attributes.get(key)??null;}
    removeAttribute(key){this.attributes.delete(key);if(key==="data-yt-ad-shield-hidden")delete this.dataset.ytAdShieldHidden;}
  }
  let video=new Element(),ad=false;
  const player=new Element();
  player.querySelector=()=>video;
  player.querySelectorAll=()=>[];
  player.classList.contains=key=>key==="ad-showing"&&ad;
  const promotion=new Element();promotion.setAttribute("aria-hidden","false");
  let onChange, onMutation, readSettings;
  const timers=new Map(); let timerId=0;
  const root=new Element();
  const window={};window.top=window;
  const document={documentElement:root,
    querySelector:s=>{
      if(s.startsWith("#movie_player.ad-showing")&&ad)return player;
      return null;
    },
    querySelectorAll:s=>s==="ytd-promoted-video-renderer"?[promotion]:[]};
  const context={window,document,HTMLElement:Element,location:{origin:"https://www.youtube.com",pathname:"/watch",href:"https://www.youtube.com/watch?v=test"},
    getComputedStyle:()=>({visibility:"visible",display:"block"}),
    chrome:{runtime:{onMessage:{addListener(){}},sendMessage:(message,callback)=>callback?.({ok:true,result:{settings:{...DEFAULT_SETTINGS}}})},
      storage:{
        local:{get(key, callback) {
          assert.equal(key, "ytAdShieldSettings");
          readSettings = () => callback({ytAdShieldSettings:{...DEFAULT_SETTINGS}});
          if (!deferSettings) readSettings();
        }},
        onChanged:{addListener(fn){onChange=fn;}}
      }},
    MutationObserver:class {constructor(fn){onMutation=fn;}observe(){}disconnect(){}},
    setTimeout:fn=>{const id=++timerId;timers.set(id,()=>{timers.delete(id);fn();});return id;},clearTimeout:id=>timers.delete(id),
    setInterval:fn=>{timers.set(++timerId,fn);return timerId;},clearInterval:id=>timers.delete(id),
    addEventListener(){},console};
  vm.runInNewContext(code,context);
  return {promotion,root,timers,readSettings,get video(){return video;},newVideo(){video=new Element();return video;},
    mutate(){onMutation();},setAd(value){ad=value;},
    setSettings(patch){onChange({ytAdShieldSettings:{newValue:{...DEFAULT_SETTINGS,...patch}}},"local");},
    runTimers(){for(const fn of [...timers.values()])fn();}};
}

test("a stale startup read cannot override a newer recovery setting", () => {
  const page = setup({ deferSettings: true });
  page.setAd(true);
  assert.equal(page.root.dataset.ytAdShieldPlayerFilter, undefined);
  page.setSettings({ recoveryMode: true });
  page.readSettings();
  assert.equal(page.root.dataset.ytAdShieldPlayerFilter, "false");
  assert.equal(page.promotion.dataset.ytAdShieldHidden, undefined);
  assert.equal(page.video.muted, false);
  assert.equal(page.timers.size, 0);
});

test("recovery cancels queued work and restores original accessibility/mute state",()=>{
  const page=setup();
  assert.equal(page.promotion.dataset.ytAdShieldHidden,"true");
  page.setAd(true);page.mutate();page.runTimers();
  assert.equal(page.video.muted,true);
  assert.equal(page.video.playbackRate,1.25);
  assert.equal(page.video.currentTime,4);
  page.mutate();
  const queued=[...page.timers.values()];
  page.setSettings({recoveryMode:true});
  assert.equal(page.timers.size,0);
  for(const stale of queued)stale();
  assert.equal(page.root.dataset.ytAdShieldProtection,"false");
  assert.equal(page.promotion.dataset.ytAdShieldHidden,undefined);
  assert.equal(page.promotion.getAttribute("aria-hidden"),"false");
  assert.equal(page.video.muted,false);
});

test("mute restoration targets the previous video and preserves playback speed",()=>{
  const page=setup();
  page.setAd(true);page.mutate();page.runTimers();
  const old=page.video;assert.equal(old.muted,true);
  const next=page.newVideo();page.mutate();page.runTimers();
  assert.equal(old.muted,false);assert.equal(next.muted,true);
  page.setAd(false);page.mutate();page.runTimers();
  assert.equal(next.muted,false);assert.equal(next.playbackRate,1.25);
});

test("continuous player updates cannot postpone ad handling",()=>{
  const page=setup();
  page.setAd(true);
  page.mutate();
  const first=[...page.timers.keys()][0];
  for(let i=0;i<50;i++) page.mutate();
  assert.ok(page.timers.has(first));
  page.runTimers();
  assert.equal(page.video.muted,true);
  assert.equal(page.root.dataset.ytAdShieldPlayerFilter,"true");
  page.setSettings({videoSkippingEnabled:false});
  assert.equal(page.root.dataset.ytAdShieldPlayerFilter,"false");
  assert.equal(page.video.muted,false);
});
