'use strict';

self.onmessage = ({ data }) => {
  if (data.type === 'start') {
    self.postMessage({ type: 'request', requestId: 1, method: 'sample.read' });
  } else if (data.type === 'response' && data.requestId === 1) {
    if (data.error) {
      self.postMessage({ type: 'error', message: '读取测试数据的权限已拒绝。' });
      return;
    }
    self.postMessage({
      type: 'result',
      title: '合成数据汇总',
      rows: data.value.map(row => `${row.name} · ${row.count} 条`),
    });
  }
};
