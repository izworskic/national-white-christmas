const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

test('regenerating the city guides preserves a single shared ad loader on every published page', t => {
  // The platform can run the package build again after its configured build.
  // Use actual generator output and leave the source tree untouched.
  const root = path.resolve(__dirname, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'christmas-ads-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  for (const name of ['public', 'scripts', 'data', 'config', 'lib', 'package.json', 'vercel.json']) {
    fs.cpSync(path.join(root, name), path.join(dir, name), {recursive:true});
  }
  assert.equal(require('../vercel.json').buildCommand, 'npm run vercel-build');
  const robots = '<head><meta name="robots" content="noindex,follow"></head>';
  fs.writeFileSync(path.join(dir, 'public/preview.html'), robots);
  for (let pass = 1; pass <= 2; pass++) {
    execFileSync('npm', ['run', 'vercel-build'], {cwd:dir, stdio:'pipe'});
    const routes = JSON.parse(fs.readFileSync(path.join(dir,'public/white-christmas-route-manifest.json'))).routes;
    assert.ok(routes.some(r => r.route.endsWith('/cities/')));
    assert.ok(routes.some(r => r.route.endsWith('/cities/buffalo-ny/')));
    for (const {route, file} of routes) {
      const html = fs.readFileSync(path.join(dir, file),'utf8');
      if (/<meta[^>]+name=["']robots["'][^>]+noindex/i.test(html)) continue;
      const head = html.split(/<\/head>/i)[0];
      const label = route + ' pass ' + pass;
      assert.match(head, /<script defer src="https:\/\/chrisizworski\.com\/assets\/network-ads-v1\.js"><\/script>/, label);
      assert.equal(html.split('network-ads-v1.js').length - 1, 1, label);
      assert.doesNotMatch(html, /adsbygoogle\.js/, label);
    }
    assert.doesNotMatch(fs.readFileSync(path.join(dir,'public/preview.html'),'utf8'), /network-ads-v1/);
  }
});
