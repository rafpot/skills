// Use the same binary outside its app bundle so Launch Services never opens
// a second app or makes a Dock icon. Test windows stay unordered in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { revisionFixture } from './test-rounds.mjs';
import { animationFixture } from './test-animation.mjs';

async function run(start, file, test, fresh = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'pick-design-native-'));
  const sessions = path.join(root,'sessions');
  fs.mkdirSync(sessions);
  const bundle = process.env.PICK_DESIGN_APP ?? path.join(os.homedir(),'Library/Application Support/PickDesign/Pick Design.app');
  const exe = path.join(bundle,'Contents/MacOS/PickDesign');
  assert.ok(fs.existsSync(exe),'Build the native app first');
  const host = path.join(root,'ReviewTestHost');
  fs.copyFileSync(exe,host);
  const server = await start(file, fresh ? ['--fresh'] : []);
  const {url, child, exitPromise} = server;
  fs.writeFileSync(path.join(sessions,'trial.json'),JSON.stringify({
    id:'trial',pid:child.pid,url,port:Number(new URL(url).port),title:'Test review',
  }));
  const app = spawn(host,[],{stdio:['ignore','ignore','inherit'],env:{...process.env,
    PICK_DESIGN_SESSIONS_DIR:sessions,PICK_DESIGN_TEST_CONTROL_DIR:root,PICK_DESIGN_SETTINGS_DIR:root}});
  const appExit = new Promise(resolve=>app.on('exit',resolve));
  async function send(obj = {}) {
    const id = randomUUID();
    const out = path.join(root,'res-'+id+'.json');
    const input = path.join(root,'input');
    fs.writeFileSync(input,JSON.stringify({action:'review',...obj}));
    fs.renameSync(input,path.join(root,'cmd-'+id+'.json'));
    for(let n=0; n<400 && app.exitCode===null; n++) {
      if (fs.existsSync(out)) {
        const result = JSON.parse(fs.readFileSync(out));
        if (result.error && result.error!=='No review') throw Error(result.error);
        return result;
      }
      await sleep(15);
    }
    throw Error('No native reply to '+JSON.stringify(obj));
  }
  async function waitFor(expected) {
    let state;
    for (let i=0;i<60;i++) {
      state = await send();
      if (state.ok && Object.entries(expected).every(([k,v])=>state[k]===v)) return state;
    }
    assert.fail(JSON.stringify({expected,state}));
  }
  const press = (key,cmd=false,shift=false)=>send({key,cmd,shift});
  const text = value=>send({event:{name:'text',value,index:0,x:0,y:0,uuid:randomUUID()}});
  async function submitted() {
    await press('enter',true);
    for (let i=0;i<120 && child.exitCode===null;i++) await sleep(25);
    assert.equal(child.exitCode,0,server.getStderr());
    return JSON.parse((await exitPromise).stdout);
  }
  try {
    await waitFor({loaded:true});
    const status = await send({action:'state'});
    assert.equal(status.windows.length,1);
    assert.equal(status.windows[0].isVisible,false);
    await test({press,send,waitFor,text,submitted});
  } finally {
    if (app.exitCode===null) app.kill();
    await appExit;
    child.kill();
    await exitPromise;
    fs.rmSync(root,{recursive:true,force:true});
  }
}

export async function testMac(start,dir) {
  const longDeck = path.join(dir,'sidebar.json');
  fs.writeFileSync(longDeck, JSON.stringify({
    title:'Long sidebar',
    questions:Array.from({length:48},(_,i)=>({
      id:'screen'+i, title:'Screen '+i, section:'Section '+Math.floor(i/6),
      options:[{id:'A',label:'A',image:'shots/q1-a.png'}]
    }))
  }));
  fs.writeFileSync(path.join(dir,'layout.json'),JSON.stringify({layout:'focus',sidebar:true,sync:true}));
  await run(start,longDeck,async({press,send,waitFor})=>{
    // Jump far enough to recycle the first row, then come back. Check reuse
    // without depending on the refresh rate or the speed of the test machine.
    await waitFor({row:0,thumbnailReady:true});
    for (const row of [47,0]) {
      await press('g'); await send({query:'Screen '+row}); await press('enter');
      await waitFor({row,thumbnailReady:true});
      const cached = await send({cachedRows:[0,47]});
      assert.deepEqual(cached.cachedRows,[0,47]);
    }
    console.log('Native sidebar keeps previews across long jumps.');
  });
  const motion = animationFixture(dir);
  await run(start,motion,async ({press,waitFor,send})=>{
    const initial = await waitFor({count:4,frames:2,looping:true});
    assert.ok((await send({snapshot:path.join(dir,'motion-preview.png')})).snapshot);
    assert.equal(initial.playing,initial.autoplay);
    // Start on the penultimate frame and cross the real timer boundary.
    await press('end'); await press('{'); await waitFor({index:2,playing:false});
    await press('k'); await waitFor({index:0,playing:true,frames:2});
    const hidden = await send({windowVisible:false});
    assert.equal((await send()).elapsed,hidden.elapsed);
    await send({windowVisible:true});
    assert.ok((await send()).elapsed > hidden.elapsed);
    await press('k');
    const paused = await waitFor({playing:false});
    await send({windowVisible:false}); await send({windowVisible:true});
    await waitFor({playing:false,elapsed:paused.elapsed});
    if (initial.autoplay) await press('a',false,true);
    await press('l',false,true);
    await waitFor({looping:false,autoplay:false,playing:false,elapsed:paused.elapsed,status:'Saved'});
    await press('end'); await press('{'); await waitFor({index:2});
    await press('k'); await waitFor({index:3,playing:false,elapsed:2300});
  });
  await run(start,motion,async ({press,waitFor,send,text,submitted})=>{
    await waitFor({count:4,frames:2,playing:false,autoplay:false,looping:false});
    await press('k',true); await send({query:'Turn on loop'}); await press('enter');
    await waitFor({looping:true,autoplay:false,playing:false});
    await press('a',false,true);
    await waitFor({autoplay:true,looping:true,playing:false,status:'Saved'});
    console.log('Native loop boundary, play once, independent playback settings and restart passed.');
    await press('y'); await press('i'); await waitFor({option:1,mode:'split'});
    await press('z'); await press('down',false,true); await press('i',false,true);
    await waitFor({option:0,mode:'split'}); await press('y');
    await press('home'); await press('}'); await waitFor({index:1,playing:false});
    await press('2'); await waitFor({option:1,mode:'focus',index:1,frames:1,ready:true});
    await press('b'); await waitFor({index:1,frames:2});
    await press('1'); await press('end'); await waitFor({index:3});
    await press('k',false,true); await waitFor({playing:true}); await press('k');
    await press('r'); await press('1'); await waitFor({summary:true,canSubmit:false,outcome:''});
    await press('j'); await press('2'); await press('a');
    await press('p'); await press('d'); await press('enter'); await waitFor({draft:true});
    await text('Keep the icon'); await press('enter',true); await waitFor({draft:false,status:'Saved'});
    await press('n'); await text('Shorten heading');
    await press('x',true,true);
    await press('k',true); await waitFor({modal:'actions'});
    await send({query:'Apply to Option 1'}); await press('enter');
    await waitFor({draft:true,modal:''}); await press('enter',true);
    await press('r'); await press('1');
    await waitFor({outcome:'approve-with-changes',canSubmit:false});
    await press('enter',true); await waitFor({summary:true,canSubmit:false});
    await press('u'); await waitFor({canSubmit:true});
    const result = await submitted();
    assert.equal(result.review.acknowledgeUnseen,true);
    assert.equal(result.answers[0].flagged,false);
    assert.equal(result.answers[0].pick,'option1');
    const [pin, request] = result.answers[0].feedback;
    assert.equal(pin.scope,'point'); assert.equal(pin.optionId,'option1');
    assert.equal(request.optionId,'option0'); assert.equal(request.kind,'request');
    console.log('Native timeline, layouts, pin, scoped feedback, approvals and keyboard submission passed.');
  });
  const linked = revisionFixture(dir);
  await run(start,linked,async({press,waitFor,text})=>{
    await waitFor({row:1,visible:2});
    await press('d'); await waitFor({version:'before'});
    await press('d'); await waitFor({version:'both'});
    await press('i'); await press('z'); await press('i'); await press('0');
    await press('d'); await press('right'); await waitFor({row:3,version:'current'});
    await press('u'); await waitFor({visible:6});
    await press('n'); await text('Resume this draft');
    await waitFor({draft:true,status:'Saved'});
  });
  await run(start,linked,async({press,waitFor,submitted})=>{
    await waitFor({row:3,visible:6,draft:true});
    await press('esc'); await press('r'); await press('2'); await waitFor({canSubmit:true});
    const result = await submitted();
    assert.equal(result.review.outcome,'revise');
    assert.equal(result.answers[3].feedback[0].text,'Resume this draft');
    assert.equal(result.answers.filter(a=>a.carried).length,4);
    console.log('Native linked rounds, navigation, older versions, feedback recovery and revision passed.');
  },false);
  await run(start,path.join(dir,'flow.json'),async({press,send,waitFor,text,submitted})=>{
    await press('a'); await press('a');
    await press('g'); await send({query:'Edit navigation'}); await press('enter');
    await waitFor({row:2});
    await press('c'); await waitFor({draft:true});
    await text('Keep this'); await press('esc');
    await press('n'); await text('Discard me'); await press('esc',true);
    await press('l'); await press('r'); await press('3');
    await waitFor({summary:true,canSubmit:true,outcome:'feedback'});
    const result = await submitted();
    assert.equal(result.review.outcome,'feedback');
    assert.equal(result.answers[3].decision,'pending');
    assert.equal(result.answers[2].flagged,true);
    assert.deepEqual(result.answers[2].feedback.map(x=>x.text),['Keep this']);
    console.log('Native keyboard jump, undo approval, save, discard and feedback-only submission passed.');
  });
}
