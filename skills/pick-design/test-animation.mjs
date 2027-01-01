import assert from 'node:assert/strict';
import {crc32, deflateSync} from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import {pngInfo, pngResponse} from './apng.mjs';

const u32 = n => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(n); return bytes; };
function chunk(type, ...parts) {
  const data = Buffer.concat([Buffer.from(type), ...parts]);
  return Buffer.concat([u32(data.length-4), data, u32(crc32(data))]);
}

// Partial updates, PREVIOUS, BACKGROUND, alpha blending and a long hold.
// Exercise both forms of APNG, with and without a separate default image.
const red = [255,0,0,255], green = [0,255,0,255], blue = [0,0,255,255];
function animation(separate) {
  const pixels = (...rgbas) => deflateSync(Buffer.from([0,...rgbas.flat()]));
  const chunks = [
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',u32(3),u32(1),Buffer.from([8,6,0,0,0])),
    chunk('acTL',u32(4),u32(0)),
  ];
  if (separate) chunks.push(chunk('IDAT',pixels(blue,blue,blue)));
  let seq = 0;
  function frame(x, dispose, blend, ...values) {
    chunks.push(chunk('fcTL', u32(seq++),u32(values.length),u32(1),u32(x),u32(0),
      Buffer.from([0,seq===1?200:10,0,100,dispose,blend])));
    const bytes = pixels(...values);
    chunks.push(seq===1 && !separate ? chunk('IDAT',bytes) : chunk('fdAT',u32(seq++),bytes));
  }
  frame(0,0,0,red,red,red);
  frame(1,2,0,green);
  frame(2,1,0,blue);
  frame(0,0,1,[0,0,255,128]);
  chunks.push(chunk('IEND'));
  return Buffer.concat(chunks);
}

export function animationFixture(dir) {
  const options = ['motion.png','second.apng'].map((image,i) => {
    const buffer = animation(i === 1);
    fs.writeFileSync(path.join(dir,image),buffer);
    const data = pngInfo(buffer);
    assert.equal(data.animation.frames.length,4);
    assert.equal(pngInfo(pngResponse(buffer,data,false)).animation,undefined);
    const bytes = pngResponse(buffer,data,true), split = bytes.indexOf(10);
    const index = JSON.parse(bytes.subarray(0,split));
    assert.deepEqual(index.map(f=>f.delay),[2000,100,100,100]);
    assert.equal(index.reduce((n,f)=>n+f.size,split+1),bytes.length);
    assert.ok(!pngInfo(buffer.subarray(0,buffer.length-5)).animation);
    return {id:'option'+i,label:'Option '+(i+1),image};
  });
  const file = path.join(dir,'motion.json');
  fs.writeFileSync(file,JSON.stringify({title:'Motion',questions:[
    {id:'motion',title:'Play',options},
    {id:'static',title:'Static',options:[{id:'only',label:'Still',image:'shots/q1-a.png'}]},
  ]}));
  fs.writeFileSync(path.join(dir,'layout.json'),JSON.stringify({layout:'split',sidebar:true,sync:true}));
  return file;
}

export async function checkMotion(browser,start,dir) {
  const session = await start(animationFixture(dir),['--fresh']);
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  try {
    await page.goto(session.url);
    const timeline = page.locator('#timeline');
    const frame = async (i,pixels) => {
      await page.waitForFunction(n=>document.querySelectorAll('.frame canvas[data-frame="'+n+'"]').length===2,i);
      const pair = await page.locator('.frame canvas').evaluateAll(cs=>cs.map(c=>
        [...c.getContext('2d').getImageData(0,0,3,1).data]));
      for (const image of pair) assert.ok(image.every((v,j)=>Math.abs(v-pixels.flat()[j])<=1));
    };
    await frame(0,[red,red,red]);
    const press = k => page.keyboard.press(k);
    const play = page.locator('[data-do="motion:play"]');
    const options = page.getByRole('button',{name:'Playback options'});
    // Reduce Motion affects the default start, while Loop remains available.
    assert.equal(await play.getAttribute('aria-label'),'Play');
    await options.click();
    assert.equal(await page.locator('#autoplay').isChecked(),false);
    assert.equal(await page.locator('#looping').isChecked(),true);
    await press('Escape');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.reload();
    await page.waitForSelector('[data-do="motion:play"][aria-label="Pause"]');
    await timeline.focus();
    await press('End'); await press('ArrowLeft'); await frame(2,[red,red,blue]);
    await press('k'); await frame(0,[red,red,red]);
    assert.equal(await play.getAttribute('aria-label'),'Pause');
    await press('k');
    const change = async action => {
      const response = page.waitForResponse(r => r.url().endsWith('/api/layout'));
      await action();
      assert.ok((await response).ok());
    };
    await change(()=>press('Shift+a'));
    await change(()=>press('Shift+l'));
    await page.reload();
    await frame(0,[red,red,red]);
    assert.equal(await play.getAttribute('aria-label'),'Play');
    await timeline.focus();
    await press('End'); await press('ArrowLeft'); await frame(2,[red,red,blue]);
    await press('k'); await frame(3,[[127,0,128,255],red,[0,0,0,0]]);
    await page.waitForSelector('[data-do="motion:play"][aria-label="Play"]');
    await options.click();
    for (const id of ['autoplay','looping']) {
      assert.equal(await page.locator('#'+id).isChecked(),false);
      await change(()=>page.locator('#'+id).check());
    }
    await change(()=>press('Shift+l'));
    assert.equal(await page.locator('#looping').isChecked(),false);
    await change(()=>press('Shift+l'));
    assert.equal(await page.locator('#looping').isChecked(),true);
    await press('Escape');
    assert.equal(await play.getAttribute('aria-label'),'Play');
    await timeline.focus(); await press('Home');
    await press('ArrowRight'); await frame(1,[red,green,red]);
    await press('ArrowRight'); await frame(2,[red,red,blue]);
    await press('End'); await frame(3,[[127,0,128,255],red,[0,0,0,0]]);
    await press('ArrowLeft'); await frame(2,[red,red,blue]);
    await press('Home'); await frame(0,[red,red,red]);
    await press('k'); await press('k');
    await press('s'); assert.equal(await page.locator('[data-do="motion:speed"]').textContent(),'2×');
    await press('i'); await press('r'); await press('1');
    assert.ok(await page.locator('#send').isDisabled());
    await press('j');
    await page.waitForSelector('#timeline');
    await press('1'); await press('a'); await press('r');
    await press('1'); await press('Control+Enter');
    assert.ok(await page.locator('#send').isDisabled());
    await press('u'); await press('Control+Enter');
    await page.waitForSelector('text=Review sent');
    const submitted = JSON.parse((await session.exitPromise).stdout);
    assert.equal(submitted.review.outcome,'approved');
    assert.equal(submitted.review.acknowledgeUnseen,true);
    assert.equal(submitted.answers[0].pick,'option0');
    assert.equal(submitted.answers[0].flagged,false);
  } finally { await page.close(); session.child.kill(); }
}
