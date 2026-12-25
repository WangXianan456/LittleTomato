/**
 * 提醒提示音：两段很轻的正弦音，仓库内原创、无外部素材。
 * 播放失败（自动播放限制/没有音频设备）时静默忽略，不影响提醒本身。
 */
export function playReminderChime() {
  try {
    const context = new AudioContext();
    if (context.state === "suspended") {
      // 自动播放限制可能让 resume() 异步拒绝：吞掉失败，提示音静默降级。
      void context.resume().catch(() => {});
    }
    const now = context.currentTime;
    const notes = [660, 880];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const start = now + index * 0.16;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.5);
    });
    window.setTimeout(() => {
      try {
        void context.close().catch(() => {});
      } catch {
        // 上下文已失效时 close() 可能同步抛错，同样静默降级。
      }
    }, 1200);
  } catch {
    // 没有音频设备或上下文被限制：提示音是锦上添花，不能影响提醒。
  }
}
