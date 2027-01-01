// Trial run on Windows: starts Accanto.exe against the development server, with a second person in Node, and takes pictures. Usage: node windows/probe.mjs Accanto.exe FOLDER
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startServer } from '../dev/server.mjs';
import { user } from '../test/helpers.mjs';

const exe = resolve(process.argv[2]), out = resolve(process.argv[3]), DEBUG = 9333; mkdirSync(out, { recursive: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, what, ms = 20_000) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { const x = await fn(); if (x) return x; } catch (e) { last = e; } await pause(150); } throw new Error(`Timed out: ${what}${last ? ` (${last.message})` : ''}`); }
const shell = script => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; ${script}`], { encoding: 'utf8', timeout: 40_000 }).trim();
const API = `Add-Type -Name U -Namespace P -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, System.UIntPtr x); [DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr w, uint m, System.IntPtr a, System.IntPtr b); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);';`;
const screen = name => shell(`${API} [void][P.U]::SetProcessDPIAware(); Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $r=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b=New-Object System.Drawing.Bitmap $r.Width,$r.Height; $g=[System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.Location,[System.Drawing.Point]::Empty,$r.Size); $b.Save('${join(out, name)}.png')`);
const windowOf = pid => shell(`(Get-Process -Id ${pid}).MainWindowHandle`) !== '0';
const closeWindow = pid => shell(`${API} [void][P.U]::PostMessage((Get-Process -Id ${pid}).MainWindowHandle,0x112,[IntPtr]0xF060,0)`); // like a click on the X
const press = (...keys) => shell(`${API} ${keys.map(k => `[P.U]::keybd_event(${k},0,0,[UIntPtr]::Zero);`).join('')} ${keys.toReversed().map(k => `[P.U]::keybd_event(${k},0,2,[UIntPtr]::Zero);`).join('')}`);

const click = (x, y) => shell(`${API} [void][P.U]::SetProcessDPIAware(); [void][P.U]::SetCursorPos(${x},${y}); Start-Sleep -Milliseconds 300; [P.U]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [P.U]::mouse_event(4,0,0,0,[UIntPtr]::Zero)`);

/** What belongs to Accanto and how much memory it takes: [[kind, private, in use]] in MB */
const memory = pid => JSON.parse(shell(`$all = Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'Accanto.exe','msedgewebview2.exe' }; $ids = @(${pid}); do { $n = $ids.Count; $ids += @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object { $_.ProcessId }) } while ($ids.Count -gt $n); ConvertTo-Json -Compress @($all | Where-Object { $ids -contains $_.ProcessId } | ForEach-Object { $k = if ($_.Name -eq 'Accanto.exe') { 'Accanto.exe' } elseif ($_.CommandLine -match '--utility-sub-type=([\\w.]+)') { $Matches[1] } elseif ($_.CommandLine -match '--type=([\\w-]+)') { $Matches[1] } else { 'browser' }; "$k|$($_.PrivatePageCount)|$($_.WorkingSetSize)" })`)).map(x => x.split('|').map((v, i) => i ? Math.round(v / 1048576) : v));
const weigh = (name, pid) => { const all = memory(pid), sum = i => all.reduce((n, x) => n + x[i], 0); console.log(`  ${name}: ${all.length} processes, private ${sum(1)} MB, in use ${sum(2)} MB\n    ${all.map(x => x.join(' ')).join(', ')}`); return sum(2); };
/** The symbol next to the clock may be tucked away, so it gets the right click as Windows would pass it on. → the middle of the menu that opens */
const TRAY = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class T { delegate bool F(IntPtr w, IntPtr x); [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; } [DllImport("user32.dll")] static extern bool EnumWindows(F f, IntPtr x); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p); [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w); [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out R r); public static void Right(uint pid) { EnumWindows((w, x) => { uint p; GetWindowThreadProcessId(w, out p); if (p == pid) PostMessage(w, 0x800, IntPtr.Zero, (IntPtr)0x205); return true; }, IntPtr.Zero); } public static string Menu(uint pid) { var s = ""; EnumWindows((w, x) => { uint p; R r; GetWindowThreadProcessId(w, out p); if (p == pid && IsWindowVisible(w) && GetWindowRect(w, out r) && r.b - r.t > 40) s = (r.l + r.r) / 2 + " " + (r.t + r.b) / 2; return true; }, IntPtr.Zero); return s; } }';`;
const menu = async pid => { shell(`${API} [void][P.U]::SetCursorPos(500,400); ${TRAY} [T]::Right(${pid})`); return until(() => shell(`${TRAY} [T]::Menu(${pid})`), 'menu').then(x => x.split(' ').map(Number)); };

/** The page through the browser's debugging port */
async function page() {
  const { webSocketDebuggerUrl: url } = await until(async () => (await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json()).find(x => x.type === 'page'), 'debugging port', 60_000);
  const ws = new WebSocket(url), waiting = new Map(); let n = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = ({ data }) => { const x = JSON.parse(data); if (x.method === 'Runtime.exceptionThrown' || (x.method === 'Runtime.consoleAPICalled' && x.params.type === 'error')) console.log('  page:', JSON.stringify(x.params.exceptionDetails ?? x.params.args).slice(0, 400)); waiting.get(x.id)?.(x); waiting.delete(x.id); };
  const send = (method, params = {}) => new Promise((r, no) => { const id = ++n; setTimeout(() => { if (waiting.delete(id)) no(new Error(`no answer to ${method}`)); }, 10_000).unref(); waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable');
  const js = async code => { const { result } = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value; };
  const button = text => `[...document.querySelectorAll('button, a.btn, a.row')].find(b => !b.hidden && b.textContent.includes(${JSON.stringify(text)}))`;
  return { js, close: () => ws.close(), click: text => until(() => js(`(b => b && (b.click(), true))(${button(text)})`), `button ${text}`), sees: text => until(() => js(`document.body.innerText.includes(${JSON.stringify(text)})`), `text ${text}`),
    fill: (css, text) => js(`(f => { f.focus(); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector(${JSON.stringify(css)}))`) };
}

let bad = 0; const step = async (name, fn) => { const t = Date.now(); try { const x = await fn(); console.log('ok  ', name, `${Date.now() - t} ms`, x ?? ''); } catch (e) { bad++; console.log('FAIL', name, e.message, '\n    window:', app.gone ? 'ended' : 'running'); await (async () => p.js('JSON.stringify([document.title, document.hidden, document.hasFocus(), location.hash, document.querySelector("main")?.innerText.slice(-300)])'))().then(x => console.log('    window: page', x), x => console.log('    window: page', x.message)); try { shell(`Get-Process | Where-Object MainWindowTitle | ForEach-Object { "$($_.Id) $($_.ProcessName) $($_.MainWindowTitle)" }`).split('\n').forEach(x => console.log('    window:', x.trim())); screen(`fehler-${bad}`); } catch { /* no picture then */ } } };
const s = await startServer({ port: 0 }), args = [`--home=${s.http}/`, `--data=${join(out, 'daten')}`, `--debug=${DEBUG}`], start = (...more) => { const p = spawn(exe, [...args, ...more], { stdio: 'inherit' }); p.on('exit', code => { p.gone = true; p.code = code; console.log('  ended with', code); }); return p; };
const ben = await user(s, 'Ben'); let app = start(), p, me;
await step('Window and page', async () => { p = await page(); await until(() => p.js('!!globalThis.accantoDesk'), 'the shell in the page'); await p.js('localStorage.setItem("accanto-sprache", "de"); setTimeout(() => location.reload(), 0)'); await pause(500); await until(() => p.js('document.documentElement.lang === "de" && !!document.querySelector("main input")'), 'first page'); screen('1-start'); return p.js('accantoDesk.version + " " + navigator.userAgent'); });
await step('Set up a profile', async () => { await p.fill('main input', 'Anna'); await p.click('Loslegen'); await until(() => p.js('!document.querySelector("main form")'), 'inside'); await pause(500); await pause(300); screen('2-seite'); });
await step('Connect with Ben', async () => {
  const code = ben.inviteCode(await ben.newInvite()); await p.js(`location.hash = '#/add/${code}?n=Ben'`); await p.click('Annehmen und schreiben');
  me = await until(() => ben.requests?.()[0]?.id ?? ben.conversations().find(c => !c.accepted)?.id, 'request'); await ben.acceptConversation(me); await ben.send(me, { text: 'Hallo Anna' }); await p.sees('Hallo Anna'); await pause(300); screen('3-chat');
});
await step('Closing keeps it running, a message is reported', async () => {
  const quiet = async () => { press(0x5B, 0x4E); await pause(2500); press(0x20); await pause(500); press(0x1B); await pause(500); }; // “do not disturb” is on here at first; the keys only switch it, they don’t tell which way
  await quiet();
  await p.js('location.hash = "#/"'); closeWindow(app.pid); await until(() => p.js('document.hidden'), 'hidden'); assert.ok(!app.gone); assert.ok(!windowOf(app.pid));
  await ben.send(me, { text: 'Kommst du heute Abend?' }); await until(() => p.js('document.title.startsWith("(1)")'), 'arrived while closed'); await pause(1500); screen('4-mitteilung');
  const there = ms => until(() => p.js('!document.hidden && location.hash.startsWith("#/chat/") && document.title === "Accanto"'), 'a click leads into the chat, and it counts as read', ms);
  for (let i = 1; ; i++) { // how fast the notification appears, and whether the keys above did their work, varies here; that a click on it leads into the chat does not
    await pause(1000); click(800, 650); if (await there(5000).catch(e => { if (i === 5) throw e; })) break;
    if (i % 2 === 0) await quiet(); await ben.send(me, { text: `Oder morgen? ${i}` }); await pause(1500); screen('4-mitteilung');
  } await pause(500); closeWindow(app.pid); await until(() => p.js('document.hidden'), 'hidden once more');
});
await step('After closing, memory is given back and messages still arrive', async () => {
  press(0x1B); start(); await until(() => p.js('!document.hidden'), 'open'); await pause(3000); weigh('open', app.pid); closeWindow(app.pid); await until(() => p.js('document.hidden'), 'hidden'); await pause(4000); const before = weigh('closed, 4 s', app.pid);
  await pause(26_000); const after = weigh('closed, 30 s', app.pid); const n = await p.js('document.title'), sent = Date.now(); await ben.send(me, { text: 'Noch da?' }); await until(() => p.js(`document.title !== ${JSON.stringify(n)}`), 'arrives'); const took = Date.now() - sent; await pause(10_000); weigh('closed, after a message', app.pid);
  start(); await until(() => p.js('!document.hidden'), 'open again'); await p.js('location.hash = "#/"'); await p.click('Ben'); await p.sees('Noch da?'); await p.js('location.hash = "#/"'); await pause(1500); weigh('open again', app.pid); closeWindow(app.pid); await until(() => p.js('document.hidden'), 'hidden'); assert.ok(after < before * .8, 'gives memory back'); return `${before} → ${after} MB, message after ${took} ms`;
});
await step('Shortcut brings it back and hides it', async () => { press(0x11, 0x12, 0x41); await pause(700); assert.ok(await p.js('document.hidden'), 'none is set at first');
  await p.js(`chrome.webview.postMessage({ id: 'probe', method: 'settings', args: { name: 'show', keys: 'Ctrl+Alt+A' } })`); await pause(300); press(0x11, 0x12, 0x41); await until(() => p.js('!document.hidden'), 'visible again'); await pause(800); screen('5-wieder-da'); press(0x11, 0x12, 0x41); await until(() => p.js('document.hidden'), 'hidden again'); });
await step('Starting it a second time shows the first', async () => { const two = start(); await until(() => two.gone, 'second one ends'); await until(() => p.js('!document.hidden'), 'visible'); assert.ok(!app.gone); });
await step('An invite from the browser opens in the running window', async () => {
  const code = ben.inviteCode(await ben.newInvite()), two = start('--link', `accanto:add/${code}?n=O'Neil%20(neu)`, '--quit'); await until(() => two.gone, 'second one ends'); assert.ok(!app.gone, 'what follows the link is not a switch');
  await until(() => p.js(`location.hash.startsWith('#/add/${code}')`), 'the invite'); await pause(300); screen('5-einladung'); await p.js('location.hash = "#/"');
});
await step('Settings', async () => { await p.js('location.hash = "#/settings/desk"'); await until(() => p.js('document.querySelectorAll("main .row").length >= 3'), 'rows'); await pause(300); screen('6-einstellungen'); await p.js('location.hash = "#/settings/notes"'); await pause(300); await pause(300); screen('7-mitteilungen'); });
await step('Sharing the screen', async () => { await p.js('globalThis.got = ""; navigator.mediaDevices.getDisplayMedia({ video: true }).then(x => { got = "yes"; }, e => { got = e.name; }); 0'); await pause(3000); screen('8-bildschirm'); press(0x1B); await pause(500); return p.js('got'); });
await step('Links go to the browser, not into the window', async () => { await p.js('location.href = "https://example.org/"').catch(() => {}); await pause(1500); shell('Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue'); assert.equal(await p.js('location.origin'), s.http); });
await step('Remembers everything and starts next to the clock', async () => {
  p.close(); start('--quit'); await until(() => app.gone, 'ended'); assert.equal(app.code, 0); app = start('--tray'); p = await page(); await until(() => p.js('document.title.includes("Accanto") && document.hidden'), 'hidden from the start'); assert.ok(!windowOf(app.pid));
  await ben.send(me, { text: 'Bist du da?' }); await until(() => p.js('/^\\([12]\\)/.test(document.title)'), 'arrives without a window'); await pause(1000); screen('9-ohne-fenster'); p.close(); start('--quit'); await until(() => app.gone, 'ended again'); assert.equal(app.code, 0);
});
await step('Set up and remove', async () => {
  const home = join(process.env.LOCALAPPDATA, 'Programs', 'Accanto', 'Accanto.exe'), key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Accanto';
  execFileSync(exe, ['--install'], { timeout: 30_000 }); assert.ok(existsSync(home) && readFileSync(home).equals(readFileSync(exe))); assert.equal(shell(`(Get-ItemProperty 'HKCU:\\Software\\Classes\\accanto\\shell\\open\\command').'(default)'`), `"${home}" --link "%1"`); assert.ok(existsSync(join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Accanto.lnk'))); const version = shell(`(Get-ItemProperty '${key}').DisplayVersion`);
  // Next to the clock: the menu switches starting with the computer on and off, the page hears of it
  const run = () => shell("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').Accanto"), approved = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
  app = spawn(home, [...args, '--tray'], { stdio: 'inherit' }); app.on('exit', () => { app.gone = true; }); p = await page(); await until(() => p.js('!!globalThis.accantoDesk && document.hidden'), 'installed one runs'); await p.js('location.hash = "#/settings/desk"'); const shows = on => until(() => p.js(`document.querySelector("main [role=switch]")?.checked === ${on}`), `the page shows ${on}`); await shows(false);
  click(...await menu(app.pid)); await shows(true); assert.equal(run(), `"${home}" --tray`); await menu(app.pid); await pause(300); screen('10-menue'); press(0x1B); await pause(300);
  shell(`if (!(Test-Path '${approved}')) { [void](New-Item -Force '${approved}') }; Set-ItemProperty '${approved}' Accanto ([byte[]](3,0,0,0,0,0,0,0,0,0,0,0)) -Type Binary`); await p.js('location.reload()').catch(() => {}); await shows(false); // switched off in the task manager
  click(...await menu(app.pid)); await shows(true); click(...await menu(app.pid)); await shows(false); assert.equal(run(), ''); p.close(); execFileSync(home, [...args, '--quit']); await until(() => app.gone, 'ended');
  execFileSync(home, ['--remove', '--quiet'], { timeout: 30_000 }); await until(() => !existsSync(home), 'gone'); assert.equal(shell(`Test-Path '${key}'`), 'False'); assert.equal(shell("Test-Path 'HKCU:\\Software\\Classes\\accanto'"), 'False'); return version;
});
ben.stop(); await s.close(); console.log(bad ? `${bad} failed` : 'all good'); process.exit(bad ? 1 : 0);
