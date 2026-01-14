import { useEffect, useState } from "react";
import { getReport } from "../lib/api";
import type { DroneSchedule, PlanReport, PlanResponse, RiskItem, RouteLeg } from "../lib/types";

type LocalPlan = PlanResponse | null;

function loadLocalPlan(): LocalPlan {
  const raw = localStorage.getItem("sg_lastPlan");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlanResponse;
  } catch {
    return null;
  }
}

export default function ReportPage() {
  const [plan, setPlan] = useState<LocalPlan>(() => loadLocalPlan());
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // 若本地没有任何数据，给出友好提示
    if (!plan) {
      setErr("尚未找到规划结果，请先在「调度规划」页生成一份 AI 规划报告。");
    }
  }, [plan]);

  async function refreshFromServer() {
    if (!plan) return;
    setErr(null);
    setLoading(true);
    try {
      const fresh = await getReport(plan.reportId);
      setPlan(fresh);
      localStorage.setItem("sg_lastPlan", JSON.stringify(fresh));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const report: PlanReport | null = plan?.report ?? null;

  return (
    <div className="card">
      <div className="cardHeader">
        <div className="cardTitle">步骤 3：AI 规划报告与无人机调度时间线</div>
        <div className="cardDesc">
          这里聚焦“结果可视化”：基于边缘函数返回的规划结果，展示风险评估、运力建议与每架无人机的任务时间线。
          {report && (
            <span className="pill" style={{ marginLeft: 10 }}>
              缓存 {report.cache === "HIT" ? "HIT（复用边缘缓存）" : "MISS（重新计算）"} · 耗时 {report.latencyMs} ms
            </span>
          )}
        </div>
      </div>

      <div className="cardBody">
        {!report && (
          <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
            <div className="cardBody">
              <div className="cardTitle">暂无报告</div>
              <div className="cardDesc">
                {err ?? "请先在「调度规划」页完成一次规划，系统会将结果缓存在本地与边缘函数中。"}
              </div>
              <div className="row" style={{ marginTop: 16 }}>
                <button className="btn btnPrimary" onClick={() => (window.location.href = "/planner")}>
                  前往调度规划
                </button>
              </div>
            </div>
          </div>
        )}

        {report && plan && (
          <div className="grid2">
            {/* 左侧：文本报告与风险/运力 */}
            <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
              <div className="cardBody">
                <div className="cardTitle">{report.title}</div>
                <div className="cardDesc" style={{ marginBottom: 12 }}>
                  创建时间：{new Date(plan.createdAt).toLocaleString()} · 报告ID：{plan.reportId}
                  {report.llmModel && <span style={{ marginLeft: 8 }}> · 模型：{report.llmModel}</span>}
                </div>

                <section style={{ marginBottom: 16 }}>
                  <h3 style={{ fontSize: 14, margin: "8px 0" }}>总体摘要</h3>
                  <p style={{ fontSize: 13, lineHeight: 1.6 }}>{report.summary}</p>
                </section>

                <section style={{ marginBottom: 16 }}>
                  <h3 style={{ fontSize: 14, margin: "8px 0" }}>前提假设</h3>
                  <ul className="bulletList">
                    {report.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </section>

                <section style={{ marginBottom: 16 }}>
                  <h3 style={{ fontSize: 14, margin: "8px 0" }}>风险评估</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {report.risks.map((r: RiskItem, i: number) => (
                      <div key={i} className="kpi" style={{ padding: 10 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div>
                            <b>{r.label}</b>
                            <span style={{ marginLeft: 8, fontSize: 12, color: "var(--muted)" }}>
                              置信度 {Math.round(r.confidence * 100)}% · 影响 {r.impact}
                            </span>
                          </div>
                        </div>
                        <div style={{ marginTop: 6, fontSize: 12, color: "var(--muted)" }}>{r.suggestion}</div>
                      </div>
                    ))}
                  </div>
                </section>

                <section>
                  <h3 style={{ fontSize: 14, margin: "8px 0" }}>运力与瓶颈建议</h3>
                  <div className="grid2">
                    <div className="kpi">
                      <div className="kpiLabel">建议机队规模</div>
                      <div className="kpiValue">{report.capacity.suggestedFleetSize}</div>
                    </div>
                    <div className="kpi">
                      <div className="kpiLabel">估计吞吐（单/小时）</div>
                      <div className="kpiValue">{report.capacity.estimatedOrdersPerHour}</div>
                    </div>
                  </div>
                  <ul className="bulletList" style={{ marginTop: 8 }}>
                    {report.capacity.peakBottlenecks.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </section>

                <section style={{ marginTop: 16 }}>
                  <h3 style={{ fontSize: 14, margin: "8px 0" }}>下一步行动建议</h3>
                  <ul className="bulletList">
                    {report.nextActions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </section>

                <div className="row" style={{ marginTop: 16 }}>
                  <button className="btn" onClick={() => (window.location.href = "/planner")}>
                    返回调度配置，修改参数后重新规划
                  </button>
                  <button className="btn btnPrimary" onClick={refreshFromServer} disabled={loading}>
                    {loading ? "从边缘函数刷新中..." : "从边缘函数重新获取（按 reportId）"}
                  </button>
                </div>

                {err && (
                  <div style={{ marginTop: 8, color: "var(--bad)", fontSize: 12 }}>
                    {err}
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：无人机任务时间线/路线概览 */}
            <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
              <div className="cardBody">
                <div className="cardTitle">无人机任务时间线（示意）</div>
                <div className="cardDesc">
                  每一行代表一架无人机的一组任务片段，可视作简化的“时间-任务条形图”。正式接入真实无人机信号后，
                  可将这里替换为实时轨迹/地图可视化。
                </div>

                {report.schedules.length === 0 ? (
                  <div style={{ marginTop: 16, color: "var(--muted)", fontSize: 13 }}>当前报告未包含任何调度任务。</div>
                ) : (
                  <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
                    {report.schedules.map((sch: DroneSchedule) => (
                      <div key={sch.droneId} className="kpi" style={{ padding: 12 }}>
                        <div style={{ fontWeight: 700, marginBottom: 6 }}>无人机 {sch.droneId}</div>
                        {sch.tasks.length === 0 ? (
                          <div style={{ fontSize: 12, color: "var(--muted)" }}>暂无任务（可能为预留弹性运力）。</div>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {sch.tasks.map((t) => (
                              <TaskRow key={t.taskId} route={t.route} start={t.start} end={t.end} orderId={t.orderId} notes={t.notes} />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TaskRow(props: {
  route: RouteLeg[];
  start: string;
  end: string;
  orderId?: string;
  notes: string;
}) {
  const { route, start, end, orderId, notes } = props;
  const label = orderId ? `订单 ${orderId}` : "空载/预调度段";

  return (
    <div className="kpi" style={{ padding: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <b>{label}</b>
          <span style={{ marginLeft: 8, fontSize: 12, color: "var(--muted)" }}>
            {start} → {end}
          </span>
        </div>
      </div>
      <div style={{ marginTop: 4, fontSize: 12, color: "var(--muted)" }}>
        {route.map((leg, idx) => (
          <span key={idx}>
            {idx > 0 && " · "}
            {leg.from}→{leg.to}（{leg.etaMin}min）
          </span>
        ))}
      </div>
      <div style={{ marginTop: 4, fontSize: 12, color: "var(--muted)" }}>{notes}</div>
    </div>
  );
}
