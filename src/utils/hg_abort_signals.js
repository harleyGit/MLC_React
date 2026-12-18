/**
 * 合并本次异步任务的取消来源；Safari 16 无 AbortSignal.any 时按任务释放监听。
 * @template T
 * @param {AbortSignal[]} signals 由调用方持有的取消来源。
 * @param {(signal: AbortSignal) => T|Promise<T>} task 本次任务，结束后不再使用组合信号。
 * @returns {Promise<T>} 透传任务结果或错误。
 */
export async function hgWithAbortSignals(signals, task) {
  const signalType = /** @type {typeof AbortSignal & {any?: (signals: AbortSignal[]) => AbortSignal}} */ (AbortSignal);
  if (typeof signalType.any === "function") return task(signalType.any(signals));
  const controller = new AbortController(); // 只影响此次操作，不取消输入信号的其他消费者。
  const listeners = new Map(); // 任务完成或失败后必须解除仍然活跃的监听。
  for (const signal of new Set(signals)) {
    if (signal.aborted) {
      controller.abort(signal.reason);
      break;
    }
    const onAbort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    listeners.set(signal, onAbort);
  }
  try {
    return await task(controller.signal);
  } finally {
    for (const [signal, onAbort] of listeners) signal.removeEventListener("abort", onAbort);
  }
}
