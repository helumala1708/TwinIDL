import { randomBytes } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { app, safeStorage } from 'electron';

/**
 * The local server and the session. Only this process knows the launch secret and the session token: pages never see either.
 * The server ends itself when the pipe to it closes, so it can never be left behind.
 */
export interface Reply { status: number; data: unknown }
const secret = randomBytes(32).toString('base64url');
let child: ChildProcess | null = null, port = 0, starting: Promise<void> | null = null, token: string | null = null, restarts = 0;

const sessionFile = () => path.join(app.getPath('userData'), 'session.bin');
function loadToken() { try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(readFileSync(sessionFile())) : null; } catch { return null; } }
function keepToken(t: string | null) {
  token = t;
  try {
    if (!t || !safeStorage.isEncryptionAvailable()) { rmSync(sessionFile(), { force: true }); return; }      // without Windows protection it is simply not remembered
    mkdirSync(path.dirname(sessionFile()), { recursive: true });
    writeFileSync(sessionFile() + '.tmp', safeStorage.encryptString(t));
    renameSync(sessionFile() + '.tmp', sessionFile());
  } catch (e) { console.error('[session] not remembered:', (e as Error).message); }
}
export function startBackend(root: string): Promise<void> {
  return starting ??= new Promise<void>((resolve, reject) => {
    const py = path.join(root, '.venv', 'Scripts', 'python.exe');
    if (!existsSync(py)) { reject(new Error('The local server is not installed (see README).')); return; }
    const p = spawn(py, ['-B', '-m', 'backend.server.app', path.join(app.getPath('userData'), 'data', 'kannamma.db')], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, KANNAMMA_SECRET: secret, PYTHONUTF8: '1' } });
    child = p;
    console.log(`local server PID ${p.pid}`);
    let out = '';
    const timer = setTimeout(() => { p.stdin?.end(); reject(new Error('The local server did not start in time.')); }, 30000);
    p.stdout!.setEncoding('utf8').on('data', (d: string) => { out += d; const m = /@@READY@@ (\d+)/.exec(out); if (m && !port) { port = Number(m[1]); clearTimeout(timer); token ??= loadToken(); resolve(); } });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('exit', () => { clearTimeout(timer); if (child === p) { child = null; port = 0; starting = null; } reject(new Error('The local server stopped.')); });
  }).catch((e) => { starting = null; throw e; });
}
/** Closing the pipe asks the server to finish; it leaves by itself. */
export function stopBackend() { child?.stdin?.end(); child = null; port = 0; starting = null; token = null; }
export const backendPid = () => child?.pid ?? null;

export async function request(root: string, method: string, p: string, body?: unknown): Promise<Reply> {
  try { await startBackend(root); } catch (e) {
    if (restarts++ < 2) return request(root, method, p, body);
    return { status: 503, data: { error: (e as Error).message } };
  }
  restarts = 0;
  const raw = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, timeout: p === '/v1/chat' ? 70000 : 20000, headers: { 'x-kannamma-secret': secret, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(raw ? { 'content-type': 'application/json', 'content-length': raw.length } : {}) } }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (d: Buffer) => parts.push(d));
      res.on('end', () => { let data: unknown = null; try { data = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { /* not JSON */ } resolve({ status: res.statusCode ?? 500, data }); });
    });
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.on('error', () => resolve({ status: 503, data: { error: 'The local server is not answering.' } }));
    r.end(raw);
  });
}
/** A conversation: lines as they come. The last one is the whole answer. */
export async function stream(root: string, p: string, body: unknown, line: (x: Record<string, unknown>) => void): Promise<number> {
  try { await startBackend(root); } catch { return 503; }
  const raw = Buffer.from(JSON.stringify(body));
  return new Promise((resolve) => {
    let buf = '';
    const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, timeout: 70000, headers: { 'x-kannamma-secret': secret, ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', 'content-length': raw.length } }, (res) => {
      res.setEncoding('utf8').on('data', (d: string) => { buf += d; for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { line(JSON.parse(l) as Record<string, unknown>); } catch { /* not a line */ } } });
      res.on('end', () => { if (buf.trim()) try { line(JSON.parse(buf) as Record<string, unknown>); } catch { /* not a line */ } resolve(res.statusCode ?? 500); });
    });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', () => resolve(503));
    r.end(raw);
  });
}
/** Calls that open or close a session: the token stays here. */
export async function authCall(root: string, p: string, body: unknown): Promise<Reply> {
  const r = await request(root, 'POST', p, body);
  const d = r.data as { token?: string; user?: unknown } | null;
  if (r.status === 200 && d?.token) { keepToken(d.token); return { status: 200, data: { user: d.user } }; }
  return r;
}
export async function logout(root: string) { if (token) await request(root, 'POST', '/v1/auth/logout', {}); keepToken(null); }
export const forgetSession = () => keepToken(null);
export const hasSession = () => !!token;
