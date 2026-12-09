import { parentPort } from 'node:worker_threads';

// Run the actual browser worker protocol in a Node worker for transfer tests.
globalThis.self = {
  onmessage: null,
  postMessage: (message, options) => parentPort.postMessage(message, options?.transfer ?? []),
};
await import('../../src/lib/editor.worker.ts');
parentPort.on('message', data => globalThis.self.onmessage({ data }));
parentPort.postMessage({ ready: true });
