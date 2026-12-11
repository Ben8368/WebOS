'use strict';

function runAutoOaiApp(main) {
  const pending = new Map();
  let requests = 0;
  let started = false;

  function call(method, args) {
    if (requests === 8) return Promise.reject(new Error('已达到本次运行的宿主请求上限。'));
    const requestId = ++requests;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      self.postMessage({ type: 'request', requestId, method, args });
    });
  }

  self.onmessage = async ({ data }) => {
    if (data?.type === 'response') {
      const request = pending.get(data.requestId);
      if (!request) return;
      pending.delete(data.requestId);
      if (data.error) request.reject(new Error('应用没有权限访问该宿主方法或资源。'));
      else request.resolve(data.value);
    } else if (data?.type === 'start' && !started) {
      started = true;
      const host = {
        features: () => call('host.capabilities'),
        async withSampleRecords(read) {
          const handle = await call('sample.open');
          try {
            return await read(await call('sample.get', handle));
          } finally {
            await call('sample.close', handle);
          }
        },
      };
      try {
        const { title, rows } = await main(host);
        self.postMessage({ type: 'result', title, rows });
      } catch (error) {
        self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    }
  };
}
