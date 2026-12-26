import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { aboutUiLines } from "./lines";

/** 版本号最多等这么久；超时就用占位符，绝不让设置页的挂载依赖它。 */
const VERSION_TIMEOUT_MS = 1500;

/**
 * 设置窗口“通用”页底部的「关于小番茄」卡：只读展示版本、本地优先说明与更新入口。
 *
 * 不联网、不打开浏览器、不抢焦点：版本号来自 Tauri 的本地包信息（`getVersion()`
 * 只读，不发请求），读不到或超时就回退 `aboutUiLines.unknownVersion`；更新入口只是
 * 纯文本地址（不带协议头、不是链接）。文案全部取自 lines.ts 的 `aboutUiLines`，
 * 样式与设置页共用 SettingsPanel.css，因为这张卡只会出现在设置窗口里。
 */
export default function AboutCard() {
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    const timeout = new Promise<string>(resolve => {
      timer = window.setTimeout(() => resolve(aboutUiLines.unknownVersion), VERSION_TIMEOUT_MS);
    });
    // 失败与超时都回退占位符；渲染不等待读取结果。
    const reading = getVersion().catch(() => aboutUiLines.unknownVersion);
    void Promise.race([reading, timeout])
      .then(value => { if (!disposed) setVersion(value === "" ? aboutUiLines.unknownVersion : value); })
      .finally(() => { if (timer !== undefined) window.clearTimeout(timer); });
    return () => {
      disposed = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  return <div className="about-card">
    <div className="about-heading">
      <span className="about-mark" aria-hidden="true">●</span>
      <div>
        <h3>{aboutUiLines.title}</h3>
        <p className="about-version">{aboutUiLines.versionLabel(version ?? aboutUiLines.unknownVersion)}</p>
      </div>
    </div>
    <ul className="about-points">
      {aboutUiLines.localFirst.map(line => <li key={line}>{line}</li>)}
    </ul>
    <div className="about-update">
      <p className="about-update-note">{aboutUiLines.updateNote}</p>
      <p className="about-release">
        <span className="about-release-label">{aboutUiLines.releaseLabel}</span>
        <span className="about-release-address">{aboutUiLines.releaseAddress}</span>
      </p>
      <p className="about-release-hint">{aboutUiLines.releaseHint}</p>
    </div>
  </div>;
}
