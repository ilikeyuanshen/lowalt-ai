import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { sha256File } from "../lib/hash";
import type { ImageMeta, Scene } from "../lib/types";

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export default function UploadPage() {
  const nav = useNavigate();
  const [zoneName, setZoneName] = useState("外卖订单A区");
  const [scene, setScene] = useState<Scene>("delivery");
  const [files, setFiles] = useState<File[]>([]);
  const [computing, setComputing] = useState(false);
  const [images, setImages] = useState<ImageMeta[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const totalSize = useMemo(() => files.reduce((s, f) => s + f.size, 0), [files]);

  async function buildImageMeta() {
    setErr(null);
    setComputing(true);
    try {
      const metas: ImageMeta[] = [];
      for (const f of files) {
        const sha = await sha256File(f);
        metas.push({ name: f.name, size: f.size, sha256: sha });
      }
      setImages(metas);
      localStorage.setItem("sg_zoneName", zoneName);
      localStorage.setItem("sg_scene", scene);
      localStorage.setItem("sg_images", JSON.stringify(metas));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setComputing(false);
    }
  }

  return (
    <div className="card">
      <div className="cardHeader">
        <div className="cardTitle">步骤 1：导入无人机航拍多图（建模输入）</div>
        <div className="cardDesc">
          这里先上传多张图片生成摘要（hash/元信息）。正式接入时：图片可存边缘存储（KV/对象存储/私有桶），
          hash 用作缓存 key，避免重复规划浪费算力。
        </div>
      </div>

      <div className="cardBody">
        <div className="grid2">
          <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
            <div className="cardBody">
              <div className="field">
                <div className="labelRow">
                  <div className="label">区域名称</div>
                  <div className="hint">用于后续报告与调度域</div>
                </div>
                <input value={zoneName} onChange={(e) => setZoneName(e.target.value)} />
              </div>

              <div className="field">
                <div className="labelRow">
                  <div className="label">业务场景</div>
                  <div className="hint">外卖/巡检/应急，影响 AI 规划侧重点</div>
                </div>
                <select value={scene} onChange={(e) => setScene(e.target.value as Scene)}>
                  <option value="delivery">外卖配送（动态订单/时窗）</option>
                  <option value="inspection">电力/工地巡检（风险点/禁飞区）</option>
                  <option value="emergency">应急救援（优先级/快速覆盖）</option>
                </select>
              </div>

              <div className="field">
                <div className="labelRow">
                  <div className="label">航拍图片（可多选）</div>
                  <div className="hint">建议 3–12 张：不同角度/高度</div>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
                />
                <div className="pill">
                  已选 {files.length} 张 / 总大小 {formatBytes(totalSize)}
                </div>
              </div>

              <div className="row">
                <button className="btn btnPrimary" disabled={files.length === 0 || computing} onClick={buildImageMeta}>
                  {computing ? "计算中..." : "生成图片摘要（hash）"}
                </button>
                <button
                  className="btn"
                  disabled={files.length === 0 || computing}
                  onClick={async () => {
                    try {
                      // 若还未生成摘要，则先自动生成一次
                      if (images.length === 0) {
                        await buildImageMeta();
                      }
                      nav("/planner");
                    } catch {
                      // 计算失败时保留错误提示，不跳转
                    }
                  }}
                >
                  下一步：进入调度规划
                </button>
              </div>

              {err && (
                <div style={{ marginTop: 10, color: "var(--bad)", fontSize: 12 }}>
                  {err}
                </div>
              )}
            </div>
          </div>

          <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
            <div className="cardBody">
              <div className="cardTitle" style={{ fontSize: 13 }}>输入概览</div>
              <div className="cardDesc">
                你现在做的是：先把“多图输入 + 结构化调度要素”打通。
                AI 会在边缘函数里根据多图摘要 + 订单/无人机/时窗生成规划报告。
              </div>

              <div style={{ marginTop: 12 }}>
                <div className="kpi">
                  <div className="kpiLabel">当前区域</div>
                  <div className="kpiValue" style={{ fontSize: 18 }}>{zoneName}</div>
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <div className="kpi">
                  <div className="kpiLabel">场景</div>
                  <div className="kpiValue" style={{ fontSize: 18 }}>{scene}</div>
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <div className="kpi">
                  <div className="kpiLabel">图片摘要（生成后可见）</div>
                  <div className="kpiValue" style={{ fontSize: 14, fontWeight: 700 }}>
                    {images.length === 0 ? "未生成" : `已生成 ${images.length} 条`}
                  </div>
                  {images.length > 0 && (
                    <div style={{ marginTop: 10, color: "var(--muted)", fontSize: 12, lineHeight: 1.5 }}>
                      {images.slice(0, 6).map((m) => (
                        <div key={m.sha256}>
                          {m.name} · {formatBytes(m.size)} · {m.sha256.slice(0, 10)}…
                        </div>
                      ))}
                      {images.length > 6 && <div>…</div>}
                    </div>
                  )}
                </div>
              </div>

              <div style={{ marginTop: 12 }} className="pill">
                提示：后续可把图片上传到边缘存储；这里用 hash 作为缓存 key（避免重复 AI 规划）。
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
