# FutureMon 系统架构设计

## 1. 实现方案 + 框架选型

### 整体架构

```
┌──────────────────────────────────────────────┐
│              Electron 主进程                   │
│  ┌──────────┐ ┌──────────┐ ┌──────────────┐  │
│  │ IPC Handler│ │Scheduler │ │Python Bridge │  │
│  └──────────┘ └──────────┘ └──────────────┘  │
└──────────┬───────────────────────┬────────────┘
           │ IPC                   │ child_process
┌──────────┴──────────┐  ┌────────┴──────────────┐
│   React 渲染进程     │  │   Python 子进程        │
│  ┌────────────────┐ │  │  ┌────────────────┐   │
│  │ DataPage       │ │  │  │ 公共脚本        │   │
│  │ StrategyPage   │ │  │  │ 策略 update()  │   │
│  │ BacktestPage   │ │  │  └────────────────┘   │
│  │ LivePage       │ │  └───────────────────────┘
│  │ AccountPage    │ │
│  │ SettingsPage   │ │
│  └────────────────┘ │
└─────────────────────┘
```

### 关键技术决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 前端框架 | React 18 + Vite | 快速热重载，生态丰富 |
| UI 组件库 | MUI 5 + Tailwind CSS | PRD 要求，专业外观 |
| 构建工具 | electron-vite | Electron 专用 Vite 插件，开箱即用 |
| 进程通信 | Electron IPC (contextBridge) | 安全，标准做法 |
| Python 调用 | child_process.spawn | 简单直接，支持流式输出 |
| 实时数据缓存 | JSON 文件 + 内存双缓存 | 进程间共享，避免重复请求 |
| 调度器 | 主进程 setInterval | 轻量，1 分钟粒度足够 |
| 路由 | React Router v6 | 标准选择 |

## 2. 文件列表及相对路径

```
FutureMon/
├── package.json
├── electron.vite.config.ts
├── tsconfig.json
├── tsconfig.node.json
├── tsconfig.web.json
├── tailwind.config.js
├── postcss.config.js
├── index.html
├── electron/
│   ├── main/
│   │   ├── index.ts              # Electron 主进程入口
│   │   ├── ipc-handlers.ts       # IPC 通信处理器
│   │   ├── scheduler.ts          # 策略调度器（每分钟调用策略）
│   │   ├── python-bridge.ts      # Python 子进程管理
│   │   ├── data-manager.ts       # 数据管理（CSV/JSON 读写）
│   │   ├── realtime-cache.ts     # 实时数据缓存管理
│   │   └── store.ts              # 配置持久化（electron-store）
│   └── preload/
│       └── index.ts              # contextBridge 暴露 API
├── src/
│   ├── main.tsx                  # React 入口
│   ├── App.tsx                   # 根组件 + 路由
│   ├── theme.ts                  # MUI 主题
│   ├── types/
│   │   └── index.ts              # TypeScript 类型定义
│   ├── hooks/
│   │   └── useIpc.ts             # IPC 通信 Hook
│   ├── pages/
│   │   ├── DataPage.tsx          # 数据维护页
│   │   ├── StrategyPage.tsx      # 策略管理页
│   │   ├── StrategyDetailPage.tsx # 策略详情页
│   │   ├── BacktestPage.tsx      # 回测页
│   │   ├── LivePage.tsx          # 实时运行页
│   │   ├── AccountPage.tsx       # 账户页
│   │   └── SettingsPage.tsx      # 设置页
│   └── components/
│       ├── Layout.tsx            # 侧边栏+主内容布局
│       ├── DataOverview.tsx      # 数据概况面板
│       ├── StockTable.tsx        # 股票列表
│       ├── StrategyCard.tsx      # 策略卡片
│       ├── SignalLog.tsx         # 信号日志
│       ├── PositionTable.tsx     # 持仓表格
│       └── RealtimePanel.tsx     # 实时行情面板
├── python/
│   ├── requirements.txt
│   ├── check_data.py             # 数据完整性检查
│   ├── update_history.py         # 历史数据更新
│   ├── fetch_realtime.py         # 实时数据获取（东方财富）
│   ├── strategy_runner.py        # 策略执行器（调用策略 update）
│   └── strategy_template.py      # 策略模板
├── data/
│   ├── history/                  # 历史CSV数据
│   ├── realtime/                 # 实时缓存
│   └── account/                  # 账户数据
├── strategies/                   # 策略文件夹
└── docs/
    ├── PRD.md
    └── ARCHITECTURE.md
```

## 3. 数据结构和接口

### 3.1 TypeScript 类型定义

```typescript
// 股票数据概况
interface StockOverview {
  symbol: string;
  name: string;
  startDate: string;
  endDate: string;
  totalRows: number;
  missingDates: string[];
  lastUpdate: string;
}

// 数据概况汇总
interface DataOverview {
  totalStocks: number;
  dateRange: { start: string; end: string };
  missingStats: { symbol: string; count: number }[];
  updateFrequency: string;
}

// 策略信息
interface Strategy {
  id: string;
  name: string;
  folder: string;
  status: 'running' | 'paused' | 'stopped' | 'error';
  lastRun: string | null;
  lastSignal: Signal | null;
  config: StrategyConfig;
}

// 策略配置
interface StrategyConfig {
  enabled: boolean;
  symbols: string[];
  params: Record<string, any>;
}

// 买卖信号
interface Signal {
  action: 'buy' | 'sell';
  symbol: string;
  price: number;
  quantity: number;
  reason: string;
  timestamp: string;
  strategyId: string;
}

// 账户持仓
interface Position {
  symbol: string;
  name: string;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  profitLoss: number;
}

// 账户余额
interface Balance {
  totalAssets: number;
  availableCash: number;
  marketValue: number;
  profitLoss: number;
  lastUpdate: string;
}

// 实时行情
interface RealtimeQuote {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  amount: number;
  high: number;
  low: number;
  open: number;
  prevClose: number;
  timestamp: string;
}

// 应用配置
interface AppConfig {
  tushareToken: string;
  dataPath: string;
  pythonPath: string;
  schedulerInterval: number;
  realtimeSource: string;
}
```

### 3.2 IPC 接口定义

```typescript
// 渲染进程 → 主进程
const ipcAPI = {
  // 数据相关
  'data:get-overview': () => DataOverview;
  'data:get-stocks': () => StockOverview[];
  'data:refresh': (symbols?: string[]) => void;
  'data:check-integrity': () => { missing: Record<string, string[]> };
  'data:update-history': (symbols?: string[]) => ProgressInfo;

  // 策略相关
  'strategy:list': () => Strategy[];
  'strategy:get': (id: string) => Strategy;
  'strategy:create': (name: string, folder: string) => Strategy;
  'strategy:toggle': (id: string, enabled: boolean) => void;
  'strategy:get-signals': (id: string, limit?: number) => Signal[];
  'strategy:get-log': (id: string) => string;

  // 调度器
  'scheduler:start': () => void;
  'scheduler:stop': () => void;
  'scheduler:status': () => { running: boolean; nextRun: string };

  // 实时行情
  'realtime:get': (symbols: string[]) => RealtimeQuote[];
  'realtime:refresh': () => void;

  // 账户
  'account:get-positions': () => Position[];
  'account:get-balance': () => Balance;
  'account:update-position': (position: Position) => void;
  'account:update-balance': (balance: Balance) => void;

  // 配置
  'config:get': () => AppConfig;
  'config:set': (config: Partial<AppConfig>) => void;

  // 回测
  'backtest:run': (params: BacktestParams) => BacktestResult;
};

// 主进程 → 渲染进程（事件推送）
const ipcEvents = {
  'data:refresh-progress': (progress: ProgressInfo) => void;
  'strategy:signal': (signal: Signal) => void;
  'scheduler:tick': (timestamp: string) => void;
  'realtime:update': (quotes: RealtimeQuote[]) => void;
  'python:log': (log: { source: string; message: string }) => void;
};
```

### 3.3 Python 脚本接口

```python
# 策略 update 接口（策略必须实现）
def update(realtime_data: dict, account_info: dict) -> dict | None:
    """
    Args:
        realtime_data: {symbol: {price, volume, change, ...}}
        account_info: {positions: [...], balance: {...}}
    Returns:
        None or {"action": "buy"|"sell", "symbol": str, "price": float,
                 "quantity": int, "reason": str}
    """

# 公共脚本 CLI 接口
# python check_data.py --data-dir ./data/history [--symbol 000001.SZ]
# python update_history.py --data-dir ./data/history --token XXX [--symbols 000001.SZ,600000.SH]
# python fetch_realtime.py --output ./data/realtime/realtime_cache.json [--symbols 000001.SZ,600000.SH]
# python strategy_runner.py --strategy-dir ./strategies/my_strategy --realtime-file ./data/realtime/realtime_cache.json --account-file ./data/account/
```

## 4. 程序调用流程

### 4.1 数据刷新流程

```mermaid
sequenceDiagram
    participant User as 用户
    participant Renderer as 渲染进程
    participant Main as 主进程
    participant Python as Python子进程
    participant Tushare as Tushare API

    User->>Renderer: 点击"刷新数据"
    Renderer->>Main: IPC data:refresh
    Main->>Python: spawn update_history.py --token XXX
    Python->>Tushare: API请求历史数据
    Tushare-->>Python: 返回数据
    Python->>Python: 写入CSV文件
    Python-->>Main: stdout 输出进度
    Main-->>Renderer: 事件 data:refresh-progress
    Renderer-->>User: 显示进度条
    Python-->>Main: 进程结束(exit code)
    Main->>Main: 重新扫描data/history
    Main-->>Renderer: 返回最新概况
    Renderer-->>User: 更新数据概况
```

### 4.2 策略调度流程

```mermaid
sequenceDiagram
    participant Scheduler as 调度器(主进程)
    participant Cache as 实时缓存
    participant Runner as strategy_runner.py
    participant Strategy as 策略update()
    participant Renderer as 渲染进程

    Note over Scheduler: 每分钟触发
    Scheduler->>Cache: 读取实时数据缓存
    Scheduler->>Cache: 读取账户数据
    loop 每个注册策略
        Scheduler->>Runner: spawn strategy_runner.py --strategy-dir X
        Runner->>Strategy: update(realtime_data, account_info)
        Strategy-->>Runner: 返回信号或None
        Runner-->>Scheduler: stdout 输出结果
        alt 有信号
            Scheduler->>Scheduler: 记录信号到文件
            Scheduler-->>Renderer: 事件 strategy:signal
        end
    end
    Scheduler-->>Renderer: 事件 scheduler:tick
```

### 4.3 实时数据获取流程

```mermaid
sequenceDiagram
    participant Scheduler as 调度器
    participant Python as fetch_realtime.py
    participant EMAPI as 东方财富API
    participant Cache as 实时缓存文件

    Scheduler->>Python: spawn fetch_realtime.py
    Python->>EMAPI: 批量请求实时行情
    EMAPI-->>Python: 返回行情数据
    Python->>Cache: 写入 realtime_cache.json
    Python-->>Scheduler: 进程结束
    Note over Cache: 策略共享读取此文件
    Note over Scheduler: 多重备份：内存缓存+文件缓存
```

## 5. 任务列表

| # | 任务 | 依赖 | 涉及文件 | 预估复杂度 |
|---|------|------|----------|-----------|
| T1 | 项目初始化：electron-vite + React + MUI + Tailwind | 无 | package.json, electron.vite.config.ts, tsconfig*.json, tailwind.config.js, postcss.config.js, index.html | 中 |
| T2 | 主进程框架：入口 + preload + IPC 骨架 | T1 | electron/main/index.ts, electron/preload/index.ts, electron/main/store.ts | 中 |
| T3 | 类型定义 + IPC Hook | T1 | src/types/index.ts, src/hooks/useIpc.ts | 低 |
| T4 | 布局组件 + 路由 + 主题 | T2, T3 | src/App.tsx, src/theme.ts, src/components/Layout.tsx | 中 |
| T5 | 数据管理模块（主进程） | T2 | electron/main/data-manager.ts, electron/main/realtime-cache.ts | 高 |
| T6 | Python 桥接模块 | T2 | electron/main/python-bridge.ts | 中 |
| T7 | 公共 Python 脚本 | T6 | python/check_data.py, python/update_history.py, python/fetch_realtime.py, python/strategy_runner.py, python/strategy_template.py, python/requirements.txt | 高 |
| T8 | 调度器模块 | T5, T6 | electron/main/scheduler.ts | 高 |
| T9 | IPC 处理器 | T5, T6, T8 | electron/main/ipc-handlers.ts | 高 |
| T10 | 数据维护页面 | T4, T9 | src/pages/DataPage.tsx, src/components/DataOverview.tsx, src/components/StockTable.tsx | 中 |
| T11 | 策略管理页面 | T4, T9 | src/pages/StrategyPage.tsx, src/pages/StrategyDetailPage.tsx, src/components/StrategyCard.tsx, src/components/SignalLog.tsx | 中 |
| T12 | 实时运行页面 | T4, T9 | src/pages/LivePage.tsx, src/components/RealtimePanel.tsx | 中 |
| T13 | 账户页面 | T4, T9 | src/pages/AccountPage.tsx, src/components/PositionTable.tsx | 低 |
| T14 | 设置页面 | T4, T9 | src/pages/SettingsPage.tsx | 低 |
| T15 | 回测页面（P1） | T4, T9, T7 | src/pages/BacktestPage.tsx | 中 |
| T16 | 集成测试 + 修复 | T1-T15 | 全部 | 中 |

## 6. 依赖包列表

### npm 依赖

```json
{
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "react-router-dom": "^6.23.0",
    "@mui/material": "^5.15.0",
    "@mui/icons-material": "^5.15.0",
    "@emotion/react": "^11.11.0",
    "@emotion/styled": "^11.11.0",
    "electron-store": "^8.2.0",
    "dayjs": "^1.11.0",
    "recharts": "^2.12.0"
  },
  "devDependencies": {
    "electron": "^31.0.0",
    "electron-vite": "^2.3.0",
    "vite": "^5.4.0",
    "typescript": "^5.5.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.3.0",
    "tailwindcss": "^3.4.0",
    "postcss": "^8.4.0",
    "autoprefixer": "^10.4.0"
  }
}
```

### pip 依赖

```
tushare>=1.4.0
requests>=2.31.0
pandas>=2.0.0
```

## 7. 共享知识（跨文件约定）

### 文件路径约定
- `app.getPath('userData')` 作为数据根目录的默认父目录
- 历史数据路径：`{dataPath}/history/{symbol}.csv`
- 实时缓存路径：`{dataPath}/realtime/realtime_cache.json`
- 账户数据路径：`{dataPath}/account/positions.json` 和 `{dataPath}/account/balance.json`
- 策略根目录：`{dataPath}/strategies/{strategyId}/`

### CSV 格式约定
- 文件名：`{symbol}.csv`，如 `000001.SZ.csv`
- 列：`date,open,high,low,close,volume,amount`
- 日期格式：`YYYY-MM-DD`
- 按日期升序排列

### Python 子进程通信约定
- 所有 Python 脚本通过 stdout 输出 JSON 格式的结果
- 错误信息通过 stderr 输出
- 进度信息通过 stdout 输出，格式：`{"type":"progress","current":10,"total":100,"message":"..."}`
- 最终结果通过 stdout 输出，格式：`{"type":"result","data":{...}}`

### 策略接口约定
- 策略必须实现 `update(realtime_data, account_info)` 函数
- 策略文件夹必须包含 `config.json`（元信息）
- 策略脚本文件名固定为 `main.py`
- 信号记录保存在策略文件夹的 `signals/` 子目录

### IPC 命名约定
- 格式：`模块:动作`，如 `data:get-overview`
- 渲染→主进程：使用 `invoke`（Promise 模式）
- 主进程→渲染进程：使用 `send`（事件模式）

## 8. 待明确事项

1. 东方财富实时数据 API 的具体请求格式和限频策略
2. Python 环境是使用系统 Python 还是内嵌 Python
3. 回测模块的详细指标需求
4. 多策略信号冲突处理策略
