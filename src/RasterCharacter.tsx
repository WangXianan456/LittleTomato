import { artSources } from "./artSources";

/** 整张立绘渲染：新原创伙伴没有分层纸偶，用整体轻量动作代替手臂/眨眼绑定。 */
export default function RasterCharacter({ character }: { character: string }) {
  const src = artSources[character];
  if (!src) return null;
  return <span className="reference-character art-character" aria-hidden="true">
    <img className="art-image" src={src} alt="" draggable={false} />
  </span>;
}
