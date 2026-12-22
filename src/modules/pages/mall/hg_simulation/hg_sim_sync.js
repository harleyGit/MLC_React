/** 复用 IAM 已认证的通知广播；可见页按 2–15 秒退避，从权威接口补读。 */
export function hgSimSync(refresh, category = "trade") {
  let timer; // 当前唯一的下一次补读定时器。
  let delay = 2_000; // 初次超时，随后指数退避。
  let running = false; // 不并发重拉同一页面的权威状态。
  let stopped = false; // 离开路由后不重启定时器。
  let dirty = false; // 在途期间收到了新的同步提示。

  async function run(force = false) {
    if (stopped || document.hidden) return;
    if (running) {
      dirty ||= force;
      return;
    }
    clearTimeout(timer);
    running = true;
    let again = false; // 只对待确定的对象退避轮询。
    try {
      again = await refresh(force);
    } finally {
      running = false;
      if (!stopped && !document.hidden) {
        if (dirty) {
          dirty = false;
          timer = setTimeout(() => { void run(true); }, 150);
        } else if (again) {
          const jittered = Math.min(15_000, Math.round(delay * (1 + Math.random() * .18)));
          timer = setTimeout(() => { void run(); }, jittered);
          delay = Math.min(15_000, delay * 2);
        }
      }
    }
  }

  function recheck() {
    clearTimeout(timer);
    delay = 2_000;
    if (!document.hidden) void run(true);
  }

  function notice(event) {
    if (!event.detail?.category || event.detail.category === category) recheck();
  }

  document.addEventListener("visibilitychange", recheck);
  window.addEventListener("online", recheck);
  window.addEventListener("focus", recheck);
  window.addEventListener("hg:notification-changed", notice);
  void run(true);
  function stop() {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", recheck);
    window.removeEventListener("online", recheck);
    window.removeEventListener("focus", recheck);
    window.removeEventListener("hg:notification-changed", notice);
  }
  return { recheck, stop }; // 本页提交命令后可重启退避轮询；卸载时释放监听。
}
