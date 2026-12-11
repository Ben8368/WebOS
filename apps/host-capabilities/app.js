runAutoOaiApp(async host => {
  const features = await host.features();
  const labels = {
    tabs: '标签页',
    scripting: '脚本注入',
    hostPermissions: '主机权限检查',
    cpu: 'CPU 信息',
    memory: '内存信息',
  };
  const rows = Object.entries(labels).map(([key, label]) => `${label} · ${features[key] ? '支持' : '不可用'}`);
  const count = await host.withSampleRecords(records => records.reduce((total, record) => total + record.count, 0));
  return { title: '浏览器能力', rows: [...rows, `合成测试数据 · ${count} 条`] };
});
