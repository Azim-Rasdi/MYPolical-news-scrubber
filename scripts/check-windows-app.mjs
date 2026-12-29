// Starts the built Windows app, waits for real news, and opens a full story.
// Runs in the Windows build, which first opens the app's debugging port (9222) on the build machine.
// Usage: node scripts/check-windows-app.mjs <path to the .exe>
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 9222;
const app = spawn(process.argv[2], { stdio: 'inherit' });
app.on('error', (err) => {
  console.log(`FAIL could not start the app: ${err.message}`);
  process.exit(1);
});

async function waitFor(what, check, seconds) {
  const end = Date.now() + seconds * 1000;
  for (;;) {
    const value = await check().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(500);
  }
}

let evaluate = null;
try {
  const page = await waitFor(
    'the app window',
    async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page' && t.url.includes('tauri.localhost')),
    30
  );
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Could not connect to the app window'));
  });
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message.result);
    pending.delete(message.id);
  };
  let id = 0;
  evaluate = async (expression) => {
    const result = await new Promise((resolve) => {
      pending.set(++id, resolve);
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'Script error');
    return result.result.value;
  };

  const count = await waitFor('news', () => evaluate(`Number(document.body.innerText.match(/(\\d+) loaded stories/)?.[1] ?? 0)`), 60);
  console.log(`ok   ${count} stories loaded`);
  console.log(await evaluate(`[...document.querySelectorAll('main article h2')].slice(0, 5).map((h) => '       ' + h.innerText).join('\\n')`));

  const version = await evaluate(`document.body.innerText.match(/Version (\\d+\\.\\d+\\.\\d+)/)?.[1]`);
  if (!version || version !== (process.env.VITE_APP_VERSION ?? version)) throw new Error(`Wrong version shown: ${version}`);
  console.log(`ok   shows version ${version}`);

  // Some stories are for subscribers only or refuse the request, so try a few.
  let words = 0;
  for (let i = 0; i < 12 && !words; i += 1) {
    const found = await evaluate(`(() => { const b = document.querySelectorAll('main article h2')[${i}]?.closest('button'); b?.click(); return Boolean(b); })()`);
    if (!found) break;
    await sleep(300);
    await evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Read Full Text')?.click()`);
    words = await waitFor('a full story', () => evaluate(`Number(document.body.innerText.match(/Full Text · (\\d+) words/i)?.[1] ?? 0)`), 8).catch(() => 0);
  }
  if (!words) throw new Error('No full story could be opened');
  console.log(`ok   full story opened, ${words} words`);

  const blocked = await evaluate(
    `window.__TAURI_INTERNALS__.invoke('http_get', { url: 'http://127.0.0.1:${PORT}/json', accept: '*/*', userAgent: 'x' }).then(() => false, () => true)`
  );
  if (!blocked) throw new Error('The app may read addresses on this computer');
  console.log('ok   private addresses are refused');
  if (!(await evaluate(`window.__TAURI_INTERNALS__.invoke('open_download', { url: 'https://example.com/a-setup.exe' }).then(() => false, () => true)`))) {
    throw new Error('The app may open downloads from other sites');
  }
  console.log('ok   other downloads are refused');
} catch (err) {
  console.log(`FAIL ${err.message}`);
  console.log(`App exit code: ${app.exitCode ?? 'still running'}`);
  console.log('Windows:', await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.text()).catch((e) => String(e.cause ?? e)));
  const list = "Get-CimInstance Win32_Process | Where-Object Name -match 'pantaumy|msedgewebview2' | ForEach-Object { $_.Name + ' ' + $_.CommandLine }";
  console.log(execFileSync('powershell', ['-NoProfile', '-Command', list], { encoding: 'utf8' }).slice(0, 6000));
  if (evaluate) console.log((await evaluate('document.body.innerText').catch(() => '')).slice(0, 2000));
  process.exitCode = 1;
} finally {
  app.kill();
}
process.exit();
