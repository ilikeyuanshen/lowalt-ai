/* edge/index.ts
 * 边缘函数：/api/plan 生成规划；/api/report/:id 查询报告
 *
 * 你可以用 DashScope(Qwen)：
 *   设置环境变量 DASHSCOPE_API_KEY
 *   可按你账号实际模型名调整（例如 qwen-plus / qwen-turbo）
 *
 * 本文件的“存储/缓存”用内存 Map 演示；部署到 ESA 后，把 Map 替换为边缘 KV/存储即可。
 */

type Scene = "delivery" | "inspection" | "emergency";

type ImageMeta = { name: string; size: number; sha256: string };

type GeoPoint = { name: string; lat: number; lng: number };

type Drone = {
  id: string;
  name: string;
  payloadKg: number;
  speedMps: number;
  batteryMin: number;
  availableFrom: string;
  availableTo: string;
  home: GeoPoint;
};

type Merchant = { id: string; name: string; location: GeoPoint; prepMin: number };
type Customer = { id: string; name: string; location: GeoPoint; windowFrom: string; windowTo: string };
type Order = { id: string; merchantId: string; customerId: string; weightKg: number; promisedBy: string };

type Constraints = { maxActiveDrones: number; noFlyNotes?: string };

type PlanInput = {
  zoneName: string;
  scene: Scene;
  images: ImageMeta[];
  drones: Drone[];
  merchants: Merchant[];
  customers: Customer[];
  orders: Order[];
  constraints: Constraints;
};

type RiskItem = {
  label: string;
  confidence: number;
  impact: "LOW" | "MEDIUM" | "HIGH";
  suggestion: string;
};

type RouteLeg = { from: string; to: string; etaMin: number };

type DroneSchedule = {
  droneId: string;
  tasks: Array<{
    taskId: string;
    orderId?: string;
    start: string;
    end: string;
    route: RouteLeg[];
    notes: string;
  }>;
};

type PlanReport = {
  title: string;
  summary: string;
  assumptions: string[];
  risks: RiskItem[];
  capacity: {
    suggestedFleetSize: number;
    estimatedOrdersPerHour: number;
    peakBottlenecks: string[];
  };
  schedules: DroneSchedule[];
  nextActions: string[];
  llmModel?: string;
  cache: "HIT" | "MISS";
  latencyMs: number;
};

type PlanResponse = {
  reportId: string;
  createdAt: string;
  inputDigest: string;
  report: PlanReport;
};

const CACHE = new Map<string, PlanResponse>();     // digest -> response
const STORE = new Map<string, PlanResponse>();     // reportId -> response

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8" },
    ...init,
  });
}

function notFound() {
  return json({ error: "Not Found" }, { status: 404 });
}

function badRequest(msg: string) {
  return json({ error: msg }, { status: 400 });
}

function nowISO() {
  return new Date().toISOString();
}

function shortId(prefix: string) {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}`;
}

async function sha256Text(s: string): Promise<string> {
  const enc = new TextEncoder().encode(s);
  const hash = await crypto.subtle.digest("SHA-256", enc);
  const bytes = Array.from(new Uint8Array(hash));
  return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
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

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

/** 非“阈值=输出”的 demo：根据订单数、时窗紧张程度、约束、无人机数量等生成动态风险与运力建议 */
function buildDemoReport(input: PlanInput, cache: "HIT" | "MISS", latencyMs: number): PlanReport {
  const { zoneName, scene, drones, orders, constraints, images } = input;

  const maxActive = clamp(constraints.maxActiveDrones || 1, 1, 999);
  const fleet = drones.length;
  const orderN = orders.length;

  // 简单“紧张度”：订单承诺时间与当前窗口的分布（用于动态结果，不是固定阈值）
  const promised = orders.map((o) => hhmmToMin(o.promisedBy)).filter((x) => x > 0);
  promised.sort((a, b) => a - b);
  const p50 = promised.length ? promised[Math.floor(promised.length * 0.5)] : 12 * 60;
  const p90 = promised.length ? promised[Math.floor(promised.length * 0.9)] : 13 * 60;

  const pressure = clamp(
    0.35 * (orderN / Math.max(1, fleet)) +
      0.35 * (orderN / Math.max(1, maxActive)) +
      0.30 * (images.length >= 6 ? 0.7 : 0.9),
    0,
    2
  );

  const suggestedFleetSize = clamp(Math.ceil(orderN / 3) + (pressure > 1 ? 1 : 0), 1, 200);
  const estOPH = clamp(Math.floor((fleet * 6) / (pressure + 0.6)), 1, 300);

  const risks: RiskItem[] = [];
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

  // 生成一个“可看的”调度计划（示例）
  const schedules: DroneSchedule[] = [];
  const startBase = scene === "delivery" ? 11 * 60 : 9 * 60;
  let cursor = startBase;

  for (const d of drones.slice(0, Math.min(maxActive, drones.length))) {
    const tasks: DroneSchedule["tasks"] = [];
    const perDrone = Math.max(1, Math.ceil(orderN / Math.max(1, Math.min(maxActive, drones.length))));
    const localOrders = orders.slice(0, perDrone);

    for (let i = 0; i < localOrders.length; i++) {
      const o = localOrders[i];
      const start = clamp(cursor, hhmmToMin(d.availableFrom), hhmmToMin(d.availableTo) - 5);
      const eta = 6 + Math.floor(6 * pressure);
      const end = start + eta + 4;

      tasks.push({
        taskId: shortId("task"),
        orderId: o.id,
        start: minToHHMM(start),
        end: minToHHMM(end),
        route: [
          { from: d.home.name, to: "商家点", etaMin: Math.max(2, Math.floor(eta * 0.35)) },
          { from: "商家点", to: "客户点", etaMin: Math.max(2, Math.floor(eta * 0.45)) },
          { from: "客户点", to: d.home.name, etaMin: Math.max(2, Math.floor(eta * 0.20)) },
        ],
        notes: "示例任务段：正式版将使用图像理解/地图/禁飞约束与实时信号生成更准确路线与ETA。",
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
      "接入边缘存储：保存 reportId → 规划结果，形成可分享/可复现的报告 URL。",
      "接入无人机实时信号（位置/电量/载荷/健康状态），触发增量再规划。",
      "引入真实地图/禁飞区（多边形）与航线走廊约束，替换示例 ETA/route。",
    ],
    llmModel: undefined,
    cache,
    latencyMs,
  };
}

async function tryDashScopeLLM(input: PlanInput): Promise<PlanReport | null> {
  const g = globalThis as {
    process?: { env?: { DASHSCOPE_API_KEY?: string } };
    DASHSCOPE_API_KEY?: string;
  };
  const apiKey = g.process?.env?.DASHSCOPE_API_KEY ?? g.DASHSCOPE_API_KEY;
  if (!apiKey) return null;

  // DashScope OpenAI-compat 通常是该路径；若你账号环境不同，改这里即可
  const url = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
  const model = "qwen-plus";

  const sys = `你是低空经济智能调度专家。请基于“多图航拍摘要 + 无人机/订单/商家/客户/约束”输出可执行规划。输出必须是严格JSON。`;
  const user = {
    task: "生成规划报告",
    input,
    output_schema: {
      title: "string",
      summary: "string",
      assumptions: ["string"],
      risks: [{ label: "string", confidence: "number(0-1)", impact: "LOW|MEDIUM|HIGH", suggestion: "string" }],
      capacity: { suggestedFleetSize: "number", estimatedOrdersPerHour: "number", peakBottlenecks: ["string"] },
      schedules: [
        {
          droneId: "string",
          tasks: [
            {
              taskId: "string",
              orderId: "string?",
              start: "HH:MM",
              end: "HH:MM",
              route: [{ from: "string", to: "string", etaMin: "number" }],
              notes: "string",
            },
          ],
        },
      ],
      nextActions: ["string"],
    },
    requirements: [
      "结果必须随订单数量、无人机数量、maxActiveDrones、时窗等动态变化，不能把输入参数直接当输出。",
      "给出可解释的风险点与缓解建议。",
      "调度计划至少覆盖一部分无人机与订单（若为空说明原因）。",
    ],
  };

  const resp = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: JSON.stringify(user) },
      ],
      temperature: 0.4,
    }),
  });

  if (!resp.ok) return null;
  const data = await resp.json();

  const content = data?.choices?.[0]?.message?.content;
  if (!content || typeof content !== "string") return null;

  try {
    const parsed = JSON.parse(content) as Omit<PlanReport, "cache" | "latencyMs" | "llmModel">;
    // 最小修补
    const report: PlanReport = {
      ...parsed,
      cache: "MISS",
      latencyMs: 0,
      llmModel: model,
    };
    return report;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    const u = new URL(request.url);
    const path = u.pathname;

    // CORS（如需要跨域，可放开；同域Pages一般不需要）
    if (request.method === "OPTIONS") {
      return new Response("", {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET,POST,OPTIONS",
          "access-control-allow-headers": "content-type,authorization",
        },
      });
    }

    if (path === "/api/plan") {
      if (request.method !== "POST") return badRequest("POST only");
      const t0 = Date.now();

      let input: PlanInput;
      try {
        input = (await request.json()) as PlanInput;
      } catch {
        return badRequest("invalid json");
      }

      // digest：用于缓存（把关键字段都纳入）
      const digest = await sha256Text(JSON.stringify({
        zoneName: input.zoneName,
        scene: input.scene,
        images: input.images,
        drones: input.drones,
        merchants: input.merchants,
        customers: input.customers,
        orders: input.orders,
        constraints: input.constraints,
      }));

      const hit = CACHE.get(digest);
      if (hit) {
        // 标记 HIT
        const out: PlanResponse = {
          ...hit,
          report: { ...hit.report, cache: "HIT", latencyMs: Date.now() - t0 },
        };
        STORE.set(out.reportId, out);
        return json(out);
      }

      // MISS：优先尝试 LLM，否则 demo
      let report: PlanReport | null = null;
      try {
        report = await tryDashScopeLLM(input);
      } catch {
        report = null;
      }

      const latency = Date.now() - t0;

      if (!report) {
        report = buildDemoReport(input, "MISS", latency);
      } else {
        report = { ...report, cache: "MISS", latencyMs: latency };
      }

      const resp: PlanResponse = {
        reportId: shortId("rpt"),
        createdAt: nowISO(),
        inputDigest: digest,
        report,
      };

      CACHE.set(digest, resp);
      STORE.set(resp.reportId, resp);
      return json(resp);
    }

    if (path.startsWith("/api/report/")) {
      if (request.method !== "GET") return badRequest("GET only");
      const id = decodeURIComponent(path.slice("/api/report/".length));
      const r = STORE.get(id);
      if (!r) return notFound();
      return json(r);
    }

    return notFound();
  },
};
