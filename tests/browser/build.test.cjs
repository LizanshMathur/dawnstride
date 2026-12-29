const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {test} = require('node:test');

const root = join(__dirname,'..','..');
const expected = [
  'index.html','app.html','dashboard.html','privacy.html','terms.html',
  'app.js','state.js','check-in.js','challenge.js','google-health.js','member.js',
  'profile.js','privacy.js','motion.js','site.js','install.js','morning.js',
  'dashboard.css','styles.css','legal.css','morning.css',
  'manifest.webmanifest','dawnstride-app-512.png','dawnstride-mark.png','valley.png',
  'app.png','day.webp','door.webp','dusk.webp','mobile-night.webp','mobile.webp',
  'morning.webp','night.webp','shoe.webp','spot-0.webp','spot-1.webp','spot-2.webp',
  'phone.svg','gsap.min.js','lucide-LICENSE.txt','manrope-LICENSE.txt','manrope.woff2',
  'newsreader-LICENSE.txt','newsreader.woff2'
].sort();

test('production build preserves flat asset URLs and excludes server code, docs and secrets', () => {
  const workspace = mkdtempSync(join(tmpdir(),'dawnstride-build-'));
  try {
    for(const path of ['src','build.sh','wrangler.jsonc']) {
      cpSync(join(root,path),join(workspace,path),{recursive:true});
    }
    writeFileSync(join(workspace,'src','unlisted.txt'),'fixture');
    writeFileSync(join(workspace,'.env'),'fixture');
    const build = () => spawnSync('bash',['build.sh'],{cwd:workspace,encoding:'utf8'});
    const first = build();
    assert.equal(first.status,0,first.stderr);
    assert.equal(build().status,0);
    const output = join(workspace,'public');
    assert.deepEqual(readdirSync(output).sort(),expected);
    const config = JSON.parse(readFileSync(join(workspace,'wrangler.jsonc'),'utf8'));
    assert.equal(config.assets.directory,'./public');
    assert.equal(config.assets.html_handling,'auto-trailing-slash');
    const manifest = JSON.parse(readFileSync(join(output,'manifest.webmanifest'),'utf8'));
    assert.equal(manifest.id,'./');
    assert.equal(manifest.start_url,'/dashboard');
    assert.ok(expected.includes(manifest.start_url.slice(1)+'.html'));
    assert.equal(manifest.scope,'./');
    for (const icon of manifest.icons) assert.ok(expected.includes(icon.src));
    for (const name of expected.filter(file=>/\.html$/.test(file))) {
      const html = readFileSync(join(output,name),'utf8');
      for (const [,url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
        if (/^(https?:|mailto:|#)/.test(url) || url === '/') continue;
        const base = url.replace(/^\//,'').split(/[?#]/)[0];
        assert.ok(expected.includes(base) || expected.includes(base+'.html'),name+' -> '+url);
      }
    }
    assert.match(readFileSync(join(output,'dashboard.css'),'utf8'), /url\(valley\.png\)/);
    const homepageCss = readFileSync(join(output,'morning.css'),'utf8');
    for (const [,name] of homepageCss.matchAll(/url\(\/([^)]*)\)/g)) {
      assert.ok(expected.includes(name), 'Missing homepage asset '+name);
    }
    const stalePath = join(output,'unintended.txt');
    writeFileSync(stalePath,'preserve for review');
    assert.match(build().stderr,/Unexpected output/);
    assert.equal(readFileSync(stalePath,'utf8'),'preserve for review');
    rmSync(stalePath);
    const splash = join(workspace,'src','assets','images','valley.png');
    rmSync(splash);
    symlinkSync(join(output,'valley.png'),splash);
    assert.match(build().stderr,/invalid website file/);
  } finally {
    rmSync(workspace,{recursive:true,force:true});
  }
});
