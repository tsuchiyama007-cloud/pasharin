/**
 * Claude のアーティファクト（claude.ai 上の動作確認ページ）用に、ブラウザ版を artifact/ に書き出す。
 * GitHub Pages 用（build-pwa.js）との違い：
 * - アーティファクトでは「_」で始まるフォルダ名が使えないので、JavaScript を js/app.js に置く
 * - 画像（マスコットなど）は assets/ に置き、相対パスで読む
 * - Service Worker・manifest は使えないので入れない（ホーム画面への追加・オフライン起動は GitHub Pages 版で確認する）
 * 使い方：npm run build:artifact
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const out = path.join(root, 'artifact');

fs.rmSync(dist, { recursive: true, force: true });
fs.rmSync(out, { recursive: true, force: true });
const env = { ...process.env, CI: '1' };
delete env.EXPO_BASE_URL;
execSync('npx expo export --platform web', { cwd: root, stdio: 'inherit', env });

const jsDir = path.join(dist, '_expo', 'static', 'js', 'web');
const bundle = fs.readdirSync(jsDir).find((f) => f.startsWith('index-') && f.endsWith('.js'));
fs.mkdirSync(path.join(out, 'js'), { recursive: true });
// 画像など（マスコット）を相対パスで読むようにする（アーティファクトは公開先のパスが決まっていないため）
const js = fs.readFileSync(path.join(jsDir, bundle), 'utf8').replace(/"\/assets\//g, '"assets/');
fs.writeFileSync(path.join(out, 'js', 'app.js'), js);
if (fs.existsSync(path.join(dist, 'assets'))) fs.cpSync(path.join(dist, 'assets'), path.join(out, 'assets'), { recursive: true });
fs.cpSync(path.join(root, 'public', 'demo'), path.join(out, 'demo'), { recursive: true });

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
html = html
  .replace(/src="\/_expo\/static\/js\/web\/index-[0-9a-f]+\.js"/, 'src="js/app.js"')
  .replace(/^.*rel="(manifest|apple-touch-icon|icon|shortcut icon)".*\n/gm, '')
  .replace('<title>ぱしゃりん</title>', '<title>ぱしゃりん 動作確認</title>');
if (!html.includes('src="js/app.js"')) throw new Error('index.html の書き換えに失敗しました');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('アーティファクト用のファイルを artifact/ に書き出しました');
