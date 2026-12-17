import { chromium } from 'playwright';
import { createServer } from 'vite';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { unzipSync } from 'fflate';

const server = await createServer({server: {host: '127.0.0.1', port: 0}});
let browser;
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader'],
  });
  const page = await browser.newPage({ viewport: {width: 1280,height: 760} });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  page.setDefaultTimeout(process.env.CI ? 30000 : 8500);
  await page.goto(url);
  await page.locator('#loading').waitFor({state:'hidden'});
  const result = await page.evaluate(async () => (await import('/test/fixture.js')).probe());
  assert.deepEqual(errors, []);
  assert.deepEqual(result, {
    start:[255,0,0], middle:[188,0,188], end:[0,0,255], scores:[64/255,1], samples:1024,
    occluded:0, left:[255,0,0], right:[0,0,255], resident:2, // one atlas and the probe
  });
  console.log('WebGL: correct UV/atlas pairs, density, linear fade, occlusion, comparison and eviction');
  async function expect(name) {
    await page.waitForFunction(expected => document.getElementById('active').textContent === expected, name);
  }
  await expect('Full body');
  await page.click('[data-shot="1"]');
  await expect('Head');
  await page.click('#compare');
  await page.locator('#wipe').fill('35');
  await page.click('#adaptive');
  await page.click('[data-shot="2"]');
  await expect('Hands');
  await page.selectOption('#pin','0');
  await expect('Full body');
  await page.selectOption('#pin','auto');
  await expect('Hands');
  await page.click('#reset');
  await expect('Full body');
  console.log('Desktop: body → head → hands → forced body → automatic hands → body');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.click('[data-shot="1"]');
  await expect('Head');
  await page.click('#expand');
  await page.click('#showUV');
  await page.keyboard.press('Escape');
  await page.click('[data-shot="2"]');
  await expect('Hands');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),390);
  const zip = unzipSync(await (await page.request.get(`${url}uvmagic.zip`)).body());
  assert.equal(await page.locator('a[href*="rider"]').count(), 0);
  for (const name of Object.keys(zip)) {
    assert.match(name, /^uvmagic\//);
    assert.doesNotMatch(name, /(?:^|\/)(?:lab|artifacts|rider|film|\.git|\.env)(?:\/|$)|\.(?:glb|blend|bin|pem|key)$/i);
  }
  for (const file of ['LICENSE','README.md','src/three.js','demo/main.js','test/fixture.js','package-lock.json']) {
    assert.ok(zip[`uvmagic/${file}`]?.length);
  }
  assert.deepEqual(errors, []);
  console.log('Mobile: automatic head and hand shots, UV wireframe and source archive');
} catch (e) {
  const p = browser?.contexts()[0]?.pages()[0];
  if (p) console.error(await p.locator('aside').innerText({ timeout: 1200 }).catch(()=>''));
  throw e;
} finally {
  await browser?.close();
  await server.close();
}
