// Heavy work in a worker, so that typing and scrolling never wait for it. One job after the other, otherwise several large files are in memory at once.
/** make() → Worker that answers { done } or { error, unreadable }; here(message) does the same on the spot where there are no workers. → run(message, first) */
export function lane(make, here) {
  const queue = []; let worker = null, broken = !globalThis.Worker, running = null;
  function next() {
    if (running || !queue.length) return;
    const job = running = queue.shift(), done = (fn, x) => { running = null; fn(x); next(); }, now = () => { Promise.resolve().then(() => here(job.message)).then(x => done(job.ok, x), e => done(job.no, e)); };
    if (!broken) try { worker ??= make(); } catch { broken = true; }
    if (broken) return now();
    worker.onmessage = ({ data }) => data.error ? done(job.no, Object.assign(new Error(data.error), data.unreadable && { unreadable: true })) : done(job.ok, data.done);
    worker.onerror = e => { e.preventDefault?.(); broken = true; worker.terminate(); worker = null; now(); };
    worker.postMessage(job.message);
  }
  /** first: someone is waiting for it right now */
  return (message, first = false) => new Promise((ok, no) => { queue[first ? 'unshift' : 'push']({ message, ok, no }); next(); });
}
/** The other end, inside the worker */
export const serve = fn => { globalThis.onmessage = async ({ data }) => { try { postMessage({ done: await fn(data) }); } catch (e) { postMessage({ error: e?.message || 'Failed', unreadable: !!e?.unreadable }); } }; };
