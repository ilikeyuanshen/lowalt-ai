import type { PlanInput, PlanReport, PlanResponse } from "./types";

const API_BASE = ""; // 同域（Pages + 边缘函数）最省事；本地开发也是同域代理

async function http<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(`${API_BASE}${url}`, init);
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`API ${resp.status}: ${t}`);
  }
  return resp.json() as Promise<T>;
}

// ---- 本地开发 fallback：当 /api/plan 或 /api/report 在本地返回 404 时，使用前端内置 demo 逻辑 ----

function randId(prefix: string) {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

function hhmmToMin(t: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

function minToHHMM(x: number): string {
  const h = Math.floor(x / 60);
  const m = x % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function buildDemoReport(input: PlanInput, cache: "HIT" | "MISS", latencyMs: number): PlanReport {
  const { zoneName, scene, drones, orders, constraints, images } = input;

  const maxActive = clamp(constraints.maxActiveDrones || 1, 1, 999);
  const fleet = drones.length;
  const orderN = orders.length;

  const promised = orders.map((o) => hhmmToMin(o.promisedBy)).filter((x) => x > 0);
  promised.sort((a, b) => a - b);
  const p50 = promised.length ? promised[Math.floor(promised.length * 0.5)] : 12 * 60;
  const p90 = promised.length ? promised[Math.floor(promised.length * 0.9)] : 13 * 60;

  const pressure = clamp(
    0.35 * (orderN / Math.max(1, fleet)) +
      0.35 * (orderN / Math.max(1, maxActive)) +
      0.30 * (images.length >= 6 ? 0.7 : 0.9),
    0,
    2,
  );

  const suggestedFleetSize = clamp(Math.ceil(orderN / 3) + (pressure > 1 ? 1 : 0), 1, 200);
  const estOPH = clamp(Math.floor((fleet * 6) / (pressure + 0.6)), 1, 300);

  const risks: PlanReport["risks"] = [];
  if (scene === "delivery") {
    risks.push({
      label: "时窗违约风险",
      confidence: clamp(0.55 + 0.2 * pressure, 0, 0.95),
      impact: pressure > 1.1 ? "HIGH" : pressure > 0.7 ? "MEDIUM" : "LOW",
      suggestion: "将订单按承诺时间分层（SLA分组），优先调度近到期订单；为高峰时段预留 10–20% 机队作为弹性运力。",
    });
    risks.push({
      label: "起降点拥塞与交接效率",
      confidence: 0.72,
      impact: orderN > 8 ? "MEDIUM" : "LOW",
      suggestion: "对商家侧设置预制/打包节拍，采用批次发运（batch dispatch），降低单订单起飞开销；规划至少 2 个临时缓冲起降位。",
    });
  } else if (scene === "inspection") {
    risks.push({
      label: "限高/禁飞合规风险",
      confidence: 0.78,
      impact: "HIGH",
      suggestion: "将禁飞/限高约束结构化（多边形/航线走廊），并在规划中加入强约束检查；对疑似敏感区域设置自动绕飞。",
    });
  } else {
    risks.push({
      label: "应急优先级冲突",
      confidence: 0.74,
      impact: "HIGH",
      suggestion: "对任务设置优先级与抢占策略：高优先级可中断低优先级任务；为应急留出独立机队或独立时段窗口。",
    });
  }

  risks.push({
    label: "通信/定位不确定性",
    confidence: 0.66,
    impact: "MEDIUM",
    suggestion: "将无人机信号接入后，把实时位置/电量回填到边缘侧，再触发增量再规划；对失联设置返航/悬停策略。",
  });

  const schedules: PlanReport["schedules"] = [];
  const startBase = scene === "delivery" ? 11 * 60 : 9 * 60;
  let cursor = startBase;

  for (const d of drones.slice(0, Math.min(maxActive, drones.length))) {
    const tasks: PlanReport["schedules"][number]["tasks"] = [];
    const perDrone = Math.max(1, Math.ceil(orderN / Math.max(1, Math.min(maxActive, drones.length))));
    const localOrders = orders.slice(0, perDrone);

    for (let i = 0; i < localOrders.length; i += 1) {
      const o = localOrders[i];
      const start = clamp(
        cursor,
        hhmmToMin((d as { availableFrom?: string }).availableFrom ?? "11:00"),
        hhmmToMin((d as { availableTo?: string }).availableTo ?? "14:00") - 5,
      );
      const eta = 6 + Math.floor(6 * pressure);
      const end = start + eta + 4;

      tasks.push({
        taskId: randId("task"),
        orderId: o.id,
        start: minToHHMM(start),
        end: minToHHMM(end),
        route: [
          {
            from: (d as { home?: { name?: string } }).home?.name ?? "集散点",
            to: "商家点",
            etaMin: Math.max(2, Math.floor(eta * 0.35)),
          },
          { from: "商家点", to: "客户点", etaMin: Math.max(2, Math.floor(eta * 0.45)) },
          {
            from: "客户点",
            to: (d as { home?: { name?: string } }).home?.name ?? "集散点",
            etaMin: Math.max(2, Math.floor(eta * 0.20)),
          },
        ],
        notes: "示例任务段：正式接入地图/禁飞约束与实时信号后，可生成更准确路线与 ETA。",
      });

      cursor = end + 3;
    }

    schedules.push({ droneId: d.id, tasks });
  }

  const title =
    scene === "delivery"
      ? `外卖无人机调度规划报告（${zoneName}）`
      : scene === "inspection"
      ? `低空巡检风险与航线规划报告（${zoneName}）`
      : `应急救援空域与调度规划报告（${zoneName}）`;

  return {
    title,
    summary:
      `已接收 ${images.length} 张航拍摘要、${fleet} 架无人机、${orderN} 个订单与约束（maxActive=${maxActive}）。` +
      `系统给出建议机队规模 ${suggestedFleetSize}，估计吞吐 ${estOPH} 单/小时。` +
      `规划结果随“订单/无人机/时窗/禁飞备注”等动态变化，并可在接入实时信号后增量再规划。`,
    assumptions: [
      "当前为边缘侧快速规划：未接入真实地图与高精禁飞多边形，禁飞信息以文本约束体现（可迭代升级）。",
      "ETA 为示例估计：正式接入时可融合地图/风速/限高/信号质量与历史飞行数据。",
      "AI 输出为规划建议，不替代实际飞行安全与监管合规校验。",
    ],
    risks,
    capacity: {
      suggestedFleetSize,
      estimatedOrdersPerHour: estOPH,
      peakBottlenecks: [
        scene === "delivery"
          ? `承诺时间集中于 ${minToHHMM(p50)}–${minToHHMM(p90)}，建议分层调度并预留弹性运力`
          : "禁飞/限高约束对航线可行性影响较大，建议结构化空域后再优化",
      ],
    },
    schedules,
    nextActions: [
      "部署到阿里云 ESA Pages 后，可将规划结果持久化到边缘存储，形成可分享的报告 URL。",
      "接入无人机实时信号（位置/电量/载荷/健康状态），触发增量再规划。",
      "引入真实地图/禁飞区（多边形）与航线走廊约束，替换示例 ETA/route。",
    ],
    llmModel: undefined,
    cache,
    latencyMs,
  };
}

function buildLocalDemoPlan(input: PlanInput): PlanResponse {
  const t0 = Date.now();
  const report = buildDemoReport(input, "MISS", 0);
  const latency = Date.now() - t0;
  const finalReport: PlanReport = { ...report, cache: "MISS", latencyMs: latency };

  return {
    reportId: randId("rpt_local"),
    createdAt: new Date().toISOString(),
    inputDigest: `local_${Date.now().toString(16)}`,
    report: finalReport,
  };
}

export async function createPlan(input: PlanInput): Promise<PlanResponse> {
  try {
    return await http<PlanResponse>("/api/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch (e) {
    // 本地开发时如果 /api/plan 404，就使用内置 demo 规划器，方便你在本地完整走通流程
    if (import.meta.env.DEV && e instanceof Error && /API 404/.test(e.message)) {
      console.warn("[SkyGuard] /api/plan 返回 404，本地环境改用内置 demo 规划结果，仅用于开发调试。");
      const demo = buildLocalDemoPlan(input);
      // 也写入本地，方便报告页直接读取
      try {
        localStorage.setItem("sg_lastPlan", JSON.stringify(demo));
      } catch {
        // ignore
      }
      return demo;
    }
    throw e;
  }
}

export async function getReport(id: string): Promise<PlanResponse> {
  try {
    return await http<PlanResponse>(`/api/report/${encodeURIComponent(id)}`, {
      method: "GET",
    });
  } catch (e) {
    if (import.meta.env.DEV) {
      // 本地没有 /api/report 时，退回到最近一次本地规划结果
      const raw = localStorage.getItem("sg_lastPlan");
      if (raw) {
        return JSON.parse(raw) as PlanResponse;
      }
    }
    throw e;
  }
}
