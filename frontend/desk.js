// 图册入口的点击编排：沿线分片 profile.js 仅在点击时动态导入。
// 取证能力由 desk.html 先加载的 ./load-check-bus.js 挂在 window.__LC_BUS__ 上，
// 这里只负责把「点击在途 / 完成实测」的阶段信号交给取证总线。
const button = document.querySelector('#open');
button.addEventListener('click', async () => {
  const bus = window.__LC_BUS__;
  // 先同步落「沿线点击已发出、分片在途」信号（等待中，不是 0 B）。
  const ctx = bus?.clickBegin?.() ?? null;
  try {
    const { renderProfile } = await import('./profile.js');
    renderProfile(document.querySelector('#profile'));
    // 动态分片完成后，从 Resource Timing 采集本次点击的真实传输字节并回报核查单。
    if (bus?.clickComplete) await bus.clickComplete(ctx);
  } catch (error) {
    bus?.clickError?.(ctx, error);
    throw error;
  }
});
