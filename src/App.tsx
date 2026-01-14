import { NavLink, Route, Routes } from "react-router-dom";
import UploadPage from "./pages/UploadPage";
import PlannerPage from "./pages/PlannerPage";
import ReportPage from "./pages/ReportPage";
import "./App.css";

export default function App() {
  return (
    <div className="container">
      <div className="topbar">
        <div className="brand">
          <div className="brandTitle">SkyGuard AI · 低空经济智能调度与风险规划</div>
          <div className="brandSub">
            多图航拍输入 → 边缘函数调用 AI 生成“风险评估 + 运力/时间/路线规划”报告；支持动态增删无人机/商家/客户/订单后实时再规划。
            （适配 ESA：Pages + 边缘函数 + 边缘存储/缓存）
          </div>
        </div>

        <div className="nav">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "active" : "")}>
            上传与建模
          </NavLink>
          <NavLink to="/planner" className={({ isActive }) => (isActive ? "active" : "")}>
            调度规划
          </NavLink>
          <NavLink to="/report" className={({ isActive }) => (isActive ? "active" : "")}>
            报告中心
          </NavLink>
        </div>
      </div>

      <div className="hr" />

      <Routes>
        <Route path="/" element={<UploadPage />} />
        <Route path="/planner" element={<PlannerPage />} />
        <Route path="/report" element={<ReportPage />} />
      </Routes>

      <div className="footer">
        README 需声明：“本项目由阿里云 ESA 提供加速、计算和保护”（比赛要求）。本页面仅为 Demo 前端；AI 与缓存/存储逻辑在边缘函数中实现。
      </div>
    </div>
  );
}
