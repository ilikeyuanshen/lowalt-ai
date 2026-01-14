export type Scene = "delivery" | "inspection" | "emergency";

export type GeoPoint = {
  name: string;
  lat: number;
  lng: number;
};

export type Drone = {
  id: string;
  name: string;
  payloadKg: number;      // 载重
  speedMps: number;       // 平均速度
  batteryMin: number;     // 续航分钟
  availableFrom: string;  // "HH:MM"
  availableTo: string;    // "HH:MM"
  home: GeoPoint;
};

export type Merchant = {
  id: string;
  name: string;
  location: GeoPoint;
  prepMin: number;
};

export type Customer = {
  id: string;
  name: string;
  location: GeoPoint;
  windowFrom: string; // "HH:MM"
  windowTo: string;   // "HH:MM"
};

export type Order = {
  id: string;
  merchantId: string;
  customerId: string;
  weightKg: number;
  promisedBy: string; // "HH:MM"
};

export type ImageMeta = {
  name: string;
  size: number;
  sha256: string;
};

export type Constraints = {
  maxActiveDrones: number;
  noFlyNotes?: string; // 文本描述禁飞/限飞信息
};

export type PlanInput = {
  zoneName: string;
  scene: Scene;
  images: ImageMeta[];
  drones: Drone[];
  merchants: Merchant[];
  customers: Customer[];
  orders: Order[];
  constraints: Constraints;
};

export type RiskItem = {
  label: string;
  confidence: number; // 0-1
  impact: "LOW" | "MEDIUM" | "HIGH";
  suggestion: string;
};

export type RouteLeg = {
  from: string;
  to: string;
  etaMin: number;
};

export type DroneSchedule = {
  droneId: string;
  tasks: Array<{
    taskId: string;
    orderId?: string;
    start: string; // "HH:MM"
    end: string;   // "HH:MM"
    route: RouteLeg[];
    notes: string;
  }>;
};

export type PlanReport = {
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

export type PlanResponse = {
  reportId: string;
  createdAt: string;
  inputDigest: string; // 用于对比/缓存key
  report: PlanReport;
};
