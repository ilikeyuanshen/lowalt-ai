import { useEffect, useMemo, useState } from "react";
import { createPlan } from "../lib/api";
import type {
  Customer,
  Drone,
  Merchant,
  Order,
  PlanInput,
  PlanResponse,
  Scene,
  ImageMeta,
  GeoPoint,
} from "../lib/types";

function randId(prefix: string) {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

function toNum(v: string, d: number) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function geo(name: string, lat: number, lng: number): GeoPoint {
  return { name, lat, lng };
}

function loadJSON<T>(key: string, fallback: T): T {
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function PlannerPage() {
  const [zoneName, setZoneName] = useState<string>(() => localStorage.getItem("sg_zoneName") ?? "外卖订单A区");
  const [scene, setScene] = useState<Scene>(() => (localStorage.getItem("sg_scene") as Scene) ?? "delivery");
  const [images] = useState<ImageMeta[]>(() => loadJSON<ImageMeta[]>("sg_images", []));

  // 动态实体：无人机/商家/客户/订单
  const [drones, setDrones] = useState<Drone[]>(() => loadJSON<Drone[]>(
    "sg_drones",
    [
      {
        id: "dr_001",
        name: "D-01",
        payloadKg: 2.0,
        speedMps: 14,
        batteryMin: 28,
        availableFrom: "11:00",
        availableTo: "14:00",
        home: geo("集散点", 30.67, 104.06),
      },
    ],
  ));

  const [merchants, setMerchants] = useState<Merchant[]>(() => loadJSON<Merchant[]>(
    "sg_merchants",
    [
      { id: "m_001", name: "商家-汉堡店", prepMin: 8, location: geo("汉堡店", 30.671, 104.062) },
    ],
  ));

  const [customers, setCustomers] = useState<Customer[]>(() => loadJSON<Customer[]>(
    "sg_customers",
    [
      { id: "c_001", name: "客户-小区A", windowFrom: "11:30", windowTo: "12:10", location: geo("小区A", 30.673, 104.055) },
    ],
  ));

  const [orders, setOrders] = useState<Order[]>(() => loadJSON<Order[]>(
    "sg_orders",
    [
      { id: "o_001", merchantId: "m_001", customerId: "c_001", weightKg: 1.2, promisedBy: "12:00" },
    ],
  ));

  // 约束（把“可同时起飞无人机数、禁飞备注”作为输入约束，而不是结果字段）
  const [maxActiveDrones, setMaxActiveDrones] = useState<number>(() => toNum(localStorage.getItem("sg_maxActive") ?? "4", 4));
  const [noFlyNotes, setNoFlyNotes] = useState<string>(
    () => localStorage.getItem("sg_noFly") ?? "例如：学校上空/机场方向限高；主干道上空需预留安全走廊。",
  );

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const digestHint = useMemo(() => {
    // 只是前端展示用；真正 digest 在边缘函数里会更严谨（含输入字段）
    const h = images.map((x) => x.sha256.slice(0, 8)).join("-");
    return h ? `img:${h}` : "img:none";
  }, [images]);

  useEffect(() => {
    localStorage.setItem("sg_zoneName", zoneName);
    localStorage.setItem("sg_scene", scene);
    localStorage.setItem("sg_images", JSON.stringify(images));
    localStorage.setItem("sg_drones", JSON.stringify(drones));
    localStorage.setItem("sg_merchants", JSON.stringify(merchants));
    localStorage.setItem("sg_customers", JSON.stringify(customers));
    localStorage.setItem("sg_orders", JSON.stringify(orders));
    localStorage.setItem("sg_maxActive", String(maxActiveDrones));
    localStorage.setItem("sg_noFly", noFlyNotes);
  }, [zoneName, scene, images, drones, merchants, customers, orders, maxActiveDrones, noFlyNotes]);

  function addDrone() {
    setDrones((xs) => xs.concat({
      id: randId("dr"),
      name: `D-${String(xs.length + 1).padStart(2, "0")}`,
      payloadKg: 2.0,
      speedMps: 14,
      batteryMin: 28,
      availableFrom: "11:00",
      availableTo: "14:00",
      home: geo("集散点", 30.67, 104.06),
    }));
  }

  function addMerchant() {
    setMerchants((xs) => xs.concat({
      id: randId("m"),
      name: `商家-${xs.length + 1}`,
      prepMin: 10,
      location: geo("商家点位", 30.67 + Math.random() * 0.01, 104.06 + Math.random() * 0.01),
    }));
  }

  function addCustomer() {
    setCustomers((xs) => xs.concat({
      id: randId("c"),
      name: `客户-${xs.length + 1}`,
      windowFrom: "11:30",
      windowTo: "12:30",
      location: geo("客户点位", 30.67 + Math.random() * 0.01, 104.06 + Math.random() * 0.01),
    }));
  }

  function addOrder() {
    const m = merchants[0];
    const c = customers[0];
    if (!m || !c) return;
    setOrders((xs) => xs.concat({
      id: randId("o"),
      merchantId: m.id,
      customerId: c.id,
      weightKg: 1.0,
      promisedBy: "12:10",
    }));
  }

  async function runPlan() {
    setErr(null);
    setLoading(true);
    try {
      const input: PlanInput = {
        zoneName,
        scene,
        images,
        drones: drones.map((d) => ({
          ...d,
          payloadKg: clamp(d.payloadKg, 0.1, 30),
          speedMps: clamp(d.speedMps, 1, 50),
          batteryMin: clamp(d.batteryMin, 5, 180),
        })),
        merchants,
        customers,
        orders,
        constraints: {
          maxActiveDrones: clamp(maxActiveDrones, 1, 200),
          noFlyNotes: noFlyNotes.trim() ? noFlyNotes.trim() : undefined,
        },
      };

      const resp: PlanResponse = await createPlan(input);
      localStorage.setItem("sg_lastPlan", JSON.stringify(resp));
      // 报告页直接从本地拿，也可从 /api/report/:id 拉
      window.location.href = "/report";
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card">
      <div className="cardHeader">
        <div className="cardTitle">步骤 2：动态调度要素建模（增删即重算）</div>
        <div className="cardDesc">
          这里是“低空经济 + AI”的核心：你可以不断增删无人机/订单/客户/商家，点击“生成 AI 规划报告”，
          由边缘函数调用 LLM 输出：风险评估、运力规模、路线与时间窗安排、以及可执行的调度建议。
          <span className="pill" style={{ marginLeft: 10 }}>输入摘要 {digestHint}</span>
        </div>
      </div>

      <div className="cardBody">
        <div className="grid2">
          <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
            <div className="cardBody">
              <div className="field">
                <div className="labelRow">
                  <div className="label">区域名称</div>
                  <div className="hint">例如：外卖订单A区/电网巡检-XX走廊</div>
                </div>
                <input value={zoneName} onChange={(e) => setZoneName(e.target.value)} />
              </div>

              <div className="field">
                <div className="labelRow">
                  <div className="label">业务场景</div>
                  <div className="hint">影响 AI 生成的重点结构</div>
                </div>
                <select value={scene} onChange={(e) => setScene(e.target.value as Scene)}>
                  <option value="delivery">外卖配送</option>
                  <option value="inspection">巡检</option>
                  <option value="emergency">应急</option>
                </select>
              </div>

              <div className="grid2">
                <div className="field">
                  <div className="labelRow">
                    <div className="label">最大同时起飞无人机数</div>
                    <div className="hint">约束，不决定输出</div>
                  </div>
                  <input
                    type="number"
                    value={maxActiveDrones}
                    onChange={(e) => setMaxActiveDrones(toNum(e.target.value, 4))}
                  />
                </div>

                <div className="field">
                  <div className="labelRow">
                    <div className="label">多图摘要数量</div>
                    <div className="hint">来自上传页</div>
                  </div>
                  <input value={String(images.length)} readOnly />
                </div>
              </div>

              <div className="field">
                <div className="labelRow">
                  <div className="label">禁飞/限飞/限高备注（可选）</div>
                  <div className="hint">自然语言输入给 AI</div>
                </div>
                <textarea value={noFlyNotes} onChange={(e) => setNoFlyNotes(e.target.value)} />
              </div>

              <div className="row">
                <button className="btn btnPrimary" onClick={runPlan} disabled={loading}>
                  {loading ? "边缘规划中..." : "生成 AI 规划报告"}
                </button>
                <button className="btn" onClick={() => (window.location.href = "/")} disabled={loading}>
                  返回上传页
                </button>
              </div>

              {err && (
                <div style={{ marginTop: 12, color: "var(--bad)", fontSize: 12 }}>
                  {err}
                </div>
              )}
            </div>
          </div>

          <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
            <div className="cardBody">
              <div className="grid3">
                <div className="kpi">
                  <div className="kpiLabel">无人机</div>
                  <div className="kpiValue">{drones.length}</div>
                  <button className="btn" style={{ marginTop: 10 }} onClick={addDrone}>+ 添加无人机</button>
                </div>
                <div className="kpi">
                  <div className="kpiLabel">商家</div>
                  <div className="kpiValue">{merchants.length}</div>
                  <button className="btn" style={{ marginTop: 10 }} onClick={addMerchant}>+ 添加商家</button>
                </div>
                <div className="kpi">
                  <div className="kpiLabel">客户</div>
                  <div className="kpiValue">{customers.length}</div>
                  <button className="btn" style={{ marginTop: 10 }} onClick={addCustomer}>+ 添加客户</button>
                </div>
              </div>

              <div style={{ marginTop: 14 }} className="kpi">
                <div className="kpiLabel">订单</div>
                <div className="kpiValue">{orders.length}</div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn" onClick={addOrder} disabled={merchants.length === 0 || customers.length === 0}>
                    + 添加订单（示例）
                  </button>
                </div>
              </div>

              <div style={{ marginTop: 12, color: "var(--muted)", fontSize: 12, lineHeight: 1.6 }}>
                <div>提示：</div>
                <div>1）你增删任何实体后，直接再次点击“生成 AI 规划报告”。</div>
                <div>2）正式版可以做“自动重算”：每次变更触发 /api/plan（边缘侧做缓存 + 去重）。</div>
              </div>
            </div>
          </div>
        </div>

        {/* 明细列表（可删除） */}
        <div className="hr" />

        <div className="grid2">
          <EntityList
            title="无人机列表"
            items={drones}
            render={(d) => (
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 10 }}>
                <div><b>{d.name}</b> <span style={{ color: "var(--muted)" }}>({d.id})</span></div>
                <div style={{ color: "var(--muted)" }}>载重 {d.payloadKg}kg · 续航 {d.batteryMin}min</div>
                <div style={{ color: "var(--muted)" }}>可用 {d.availableFrom}-{d.availableTo}</div>
              </div>
            )}
            onDelete={(id) => setDrones((xs) => xs.filter((x) => x.id !== id))}
          />

          <EntityList
            title="订单列表"
            items={orders}
            render={(o) => (
              <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1fr", gap: 10 }}>
                <div><b>{o.id}</b></div>
                <div style={{ color: "var(--muted)" }}>重量 {o.weightKg}kg · 承诺 {o.promisedBy}</div>
                <div style={{ color: "var(--muted)" }}>m={o.merchantId} → c={o.customerId}</div>
              </div>
            )}
            onDelete={(id) => setOrders((xs) => xs.filter((x) => x.id !== id))}
          />
        </div>
      </div>
    </div>
  );
}

function EntityList<T extends { id: string }>(props: {
  title: string;
  items: T[];
  render: (x: T) => React.ReactNode;
  onDelete: (id: string) => void;
}) {
  const { title, items, render, onDelete } = props;

  return (
    <div className="card" style={{ background: "rgba(0,0,0,0.16)" }}>
      <div className="cardHeader">
        <div className="cardTitle">{title}</div>
        <div className="cardDesc">支持删除；增删后重新生成报告即可看到规划变化。</div>
      </div>
      <div className="cardBody">
        {items.length === 0 ? (
          <div style={{ color: "var(--muted)" }}>暂无数据</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {items.map((x) => (
              <div key={x.id} className="kpi" style={{ padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <div style={{ flex: 1 }}>{render(x)}</div>
                  <button className="btn btnDanger" onClick={() => onDelete(x.id)}>删除</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
