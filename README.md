# QuantPulse Terminal · 暗黑量化金融行情工作站

基于 **Vibe Coding** 范式快速构建的 **React 18 (Vite) + Node.js (Express)** 前后端分离金融 Web 系统，完整打通 **“前端输入股票代码 → 后端接收并计算/返回行情数据 → 前端暗黑金融看板可视化展示”** 全链路，支持 **Vercel / Render 一键免费部署**。

---

## 一、功能亮点

1. **完整前后端分离通信闭环**：
   - 前端输入美股（`NVDA`, `AAPL`, `TSLA`, `MSFT`）、A股（`600519`, `300750`, `000001`）、港股（`00700`）或**任意自定义股票代码**（如 `BABA`, `AMD`, `601318`），经 RESTful 接口 `GET /api/stock/:symbol` 请求后端并实时渲染。
   - 右下角内置 **API Telemetry 链路监控台**，实时展示 HTTP 状态码、后端计算耗时、端到端 RTT 延迟及原始 JSON 响应报文。
2. **暗黑量化金融终端 UI**：
   - 黑曜石毛玻璃视觉体系 + 等宽对齐金融数字（`tabular-nums`）。
   - 原生零依赖 **交互式 SVG 30日蜡烛图（K线 + MA5/MA10/MA20 均线 + 成交量副图 + 十字准星悬停明细）**。
   - **五档买卖盘口（Order Book）** 深度条、**RSI-14 / MACD 量化因子雷达**、**红涨绿跌 / 绿涨红跌** 一键切换、**3秒模拟盘口轮询**。
   - 所有行情均为 Mock 仿真数据，不接入真实证券行情源；页面顶部标有“模拟行情”。
3. **云原生一键部署适配**：
   - 内置 [`vercel.json`](./vercel.json) 与 [`api/index.js`](./api/index.js) Serverless 适配层，同一代码仓即可完成前端静态产物 + 后端 API 无缝托管。
   - 内置 [`render.yaml`](./render.yaml)，同样支持 Render 或 Docker/云主机单实例全栈运行。

---

## 二、目录结构

```text
stock/
├── api/
│   └── index.js                 # Vercel Serverless API 适配入口
├── backend/                     # 独立后端工程 (Express)
│   ├── package.json
│   └── src/
│       ├── app.js               # RESTful API 路由与中间件
│       ├── server.js            # 本地开发 / 云服务器独立启动入口 (:3001)
│       └── stockEngine.js       # 混合预设与确定性量化行情仿真引擎
├── frontend/                    # 独立前端工程 (React + Vite)
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js           # 开发环境 /api 反向代理配置 (:5173 -> :3001)
│   └── src/
│       ├── App.jsx              # 暗黑金融主工作站视图
│       ├── main.jsx
│       ├── styles.css           # 暗黑量化视觉样式表
│       └── components/
│           └── CandlestickChart.jsx # 交互式 SVG K线+均线+成交量组件
├── report/
│   └── report.tex               # 1页纸学术论文范式 LaTeX 源码 (引言/方法/实验/结论)
├── scripts/
│   ├── dev.js                   # 前后端并行一键启动脚本
│   └── verify-e2e.js            # 后端API契约测试与100次并发测试（不含浏览器交互）
├── vercel.json                  # Vercel 全栈一键部署配置
├── render.yaml                  # Render 免费云平台一键部署配置
└── package.json                 # Monorepo 工作区根配置
```

---

## 三、本地快速启动

环境要求：**Node.js >= 18**（已验证 Node.js v24）。

```bash
# 1. 安装前后端全部依赖
npm install

# 2. 一键并行启动 Express 后端 (:3001) 与 Vite 前端 (:5173)
npm run dev
```

启动后在浏览器访问：**http://localhost:5173**
- 后端健康检查：`http://localhost:3001/api/health`
- 后端 API 契约和 100 次并发验证：`npm run verify`（不包含浏览器输入、渲染或视觉验收）。
- `npm run dev` 固定使用后端 3001、前端 5173；任一端口被占用会明确报错退出，不会自动更换地址或终止已有服务。子服务异常退出时会停止本次联调的另一服务。

---

## 四、一键部署指南（Vercel / Render）

### 方案 A：Vercel 一键部署（推荐，前后端同域零跨域）
1. 将本项目推送至 GitHub 仓库后，打开 [Vercel New Project](https://vercel.com/new) 导入该仓库，直接点击 **Deploy**（`vercel.json` 已自动配置构建与 `/api/*` 路由）。
2. 或在终端直接执行 CLI 部署：
   ```bash
   npx vercel --prod
   ```

### 方案 B：Render 一键部署
1. 登录 [Render Dashboard](https://dashboard.render.com/) → **New Blueprint Instance** → 关联本 GitHub 仓库。
2. Render 将自动读取根目录 `render.yaml` 完成构建与上线。


---

## 五、Phase 2：A 股真实场外信息源接入、清洗与去重流水线

系统已内置完整的 **「多源真实抓取 → 正则/HTML 去噪清洗 → SHA-256 幂等去重 → SQLite 结构化存储 → 前端原始/清洗双栏对比展示」** 闭环：

1. **三路免密钥真实 A 股场外数据源（多源信息聚合）**：
   - `eastmoney_news`：东方财富个股/关键词财经新闻（支持 6 位代码与任意中文简称/行业关键词）
   - `cn_announcement`：A 股上市公司法定监管公告（董事会决议、利润分配、定期报告等）
   - `broker_report`：券商研究所评级研报摘要（评级、研究员、年度 EPS/PE 预测）
2. **双层清洗与 SQLite 幂等去重**：
   - `backend/src/intel/cleaner.js`：剥离 HTML 标签与实体、剔除来源/免责声明套话、折叠全角与连续空白、统一 `YYYY-MM-DD HH:mm` 时间与 6 位股票代码。
   - `backend/src/intel/db.js`：基于 Node 原生 `node:sqlite` 持久化存储至 `backend/data/stock_intel.db`（删除 `.db` 后重启自动重建表；低版本 Node 自动平滑回退），通过 `content_hash UNIQUE` + `INSERT OR IGNORE` 天然保证连续重复抓取 `inserted = 0`。
3. **定时自动轮询 + 相关性热度排序**：
   - `backend/src/intel/service.js`：后端默认开启每 5 分钟自动抓取自选池任务，并计算 `0~99` 综合相关热度分（支持 `?sort=time` 与 `?sort=hot`）。
4. **命令行独立验收命令**：
   ```bash
   npm run intel:cli -- 600519
   ```
5. **RESTful 接口契约**：
   - `POST /api/intel/fetch`（Body: `{ "query": "600519" }`）
   - `GET /api/intel?query=600519&source=all&sort=time`
   - `POST /api/intel/scheduler/toggle`
