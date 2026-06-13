# fmdata 策略框架 — 系统架构设计

## 1. 实现方案

### 1.1 核心技术挑战

| 挑战 | 分析 | 方案 |
|------|------|------|
| 进程模型限制 | 每个 tick 启动新 Python 进程，无法在内存中保持状态 | g 对象通过 JSON 文件（state.json）在进程间持久化，进程启动时读取、结束时写入 |
| 聚宽 API 兼容 | 聚宽 API 大量依赖全局函数 + 隐式 context/g 对象 | fmdata 模块内部维护单例 context/g/log，通过 `from fmdata import *` 暴露函数级 API |
| 数据源异构 | 历史 CSV + 实时 JSON + 账户 JSON，格式不统一 | 统一由 data.py 封装，对外只返回标准 pandas DataFrame |
| 旧策略兼容 | 现有 update() 策略不能直接废弃 | strategy_runner.py 自动检测策略类型（有 handle_data → 新接口；有 update → 旧接口） |
| 配置注入 | fmdata 是库包，需要从外部获取数据路径等运行时配置 | strategy_runner.py 启动时调用 `fmdata.config.init()` 注入配置，fmdata 内部模块通过 config 模块读取 |

### 1.2 框架选型

| 组件 | 选择 | 理由 |
|------|------|------|
| 数据处理 | pandas | 项目已依赖（requirements.txt），CSV 读取天然支持 |
| 日志输出 | stdout JSON 行 | 兼容现有 python-bridge.ts 的 JSON 行协议，log.info/warn 输出 JSON 到 stdout |
| 状态持久化 | JSON 文件 | 简单可靠，g 对象预期较小（<1MB），读写开销可忽略 |
| 股票列表 | tushare 缓存 + CSV 扫描兜底 | tushare 获取完整股票列表并缓存到本地 JSON；若缓存不存在则扫描 history/ 目录 CSV 文件名 |
| ST 状态 | 扫描股票名称 | 从股票列表中 name 包含 "ST" 的标记为 ST 状态 |

### 1.3 架构模式

采用**模块化单例 + 函数式 API** 模式：

- fmdata 各子模块（config, context, data, order, global_state, logger）各自维护内部单例状态
- `__init__.py` 汇总暴露所有公共函数和对象（g, log, context），实现 `from fmdata import *` 的聚宽兼容体验
- strategy_runner.py 作为编排层，负责：配置注入 → 加载 g → 构建 context → 加载策略 → 调用接口 → 持久化 g → 收集信号

### 1.4 数据流设计

```
scheduler.ts (Electron)
  │
  ▼ python-bridge.execute('strategy_runner.py', args)
  │
strategy_runner.py
  │
  ├── 1. fmdata.config.init(data_path, strategy_dir)
  │       └── 注入数据路径到 fmdata 内部配置
  │
  ├── 2. fmdata.global_state.load()
  │       └── 从 state.json 读取 g 对象
  │
  ├── 3. fmdata.context.build(account_data, realtime_data)
  │       └── 构建 context（portfolio, current_dt）
  │
  ├── 4. 加载策略 main.py（importlib）
  │
  ├── 5a. 新策略: initialize(context) → handle_data(context, data)
  ├── 5b. 旧策略: update(realtime_data, account_info)  [兼容模式]
  │
  ├── 6. fmdata.global_state.save()
  │       └── 将 g 对象写回 state.json
  │
  ├── 7. 收集 order_target_value 产生的信号
  │
  └── 8. stdout JSON 输出结果
          └── python-bridge.ts 解析 JSON 行
```

### 1.5 g 对象持久化机制

```python
# global_state.py 内部实现
class _GlobalState:
    """全局状态对象，支持属性式访问和 JSON 持久化"""
    _data: dict          # 实际存储
    _state_file: str     # 持久化文件路径

    def __getattr__(self, name):  → 从 _data 读取
    def __setattr__(self, name, value):  → 写入 _data
    
    def load(self):  → 从 state.json 反序列化到 _data
    def save(self):  → 将 _data 序列化写入 state.json
```

关键规则：
- `g._initialized` 标记是否已调用 initialize()，首次运行时为 False
- 每次 strategy_runner 执行结束时调用 `g.save()`
- g 对象值必须是 JSON 可序列化类型（int, float, str, list, dict, bool, None）

### 1.6 与 Electron 调度器的集成方案

**scheduler.ts 改动点**：
1. `pythonBridge.execute` 调用参数增加 `--data-path` 传递数据根目录
2. 解析 strategy_runner.py 的 stdout 输出时，兼容 `type: "log"` 类型的 JSON 行（fmdata log 输出）
3. 策略元数据读取：优先从 main.py 中提取模块级变量（STRATEGY_NAME 等），回退到 config.json

**strategy_runner.py 改动点**：
1. 新增 `--data-path` 参数，传递给 fmdata.config
2. 支持新策略接口：检测 initialize/handle_data vs update
3. 调用 fmdata.config.init() 注入配置
4. 管理生命周期：init → load g → build context → run strategy → save g → output

---

## 2. 文件列表

### 新建文件

| 相对路径 | 说明 |
|----------|------|
| `python/fmdata/__init__.py` | 包入口，暴露所有公共 API（g, log, get_price, get_all_securities, get_extras, history, order_target_value, context） |
| `python/fmdata/config.py` | 内部配置模块，存储数据路径等运行时配置，由 strategy_runner 注入 |
| `python/fmdata/context.py` | context 对象定义，包含 portfolio、current_dt 等属性 |
| `python/fmdata/data.py` | 数据查询 API：get_price, get_all_securities, get_extras, history |
| `python/fmdata/order.py` | 下单 API：order_target_value，模拟下单并记录信号 |
| `python/fmdata/global_state.py` | g 全局状态对象，JSON 持久化读写 |
| `python/fmdata/logger.py` | log 对象，log.info() / log.warn()，输出 JSON 到 stdout |
| `python/fmdata/utils.py` | 工具函数：CSV 读取、日期处理、路径拼接等 |
| `python/strategy_template_new.py` | 新策略模板（含 STRATEGY_NAME + initialize + handle_data） |

### 修改文件

| 相对路径 | 说明 |
|----------|------|
| `python/strategy_runner.py` | 重构：支持新接口、注入 fmdata 配置、管理 g 持久化、兼容旧策略 |
| `python/requirements.txt` | 新增依赖 |
| `electron/main/scheduler.ts` | 适配：传递 --data-path 参数、解析 log 类型消息、策略元数据提取兼容 |

---

## 3. 数据结构和接口（类图）

```mermaid
classDiagram
    class Config {
        -_data_path: str
        -_strategy_dir: str
        -_history_dir: str
        -_realtime_file: str
        -_account_dir: str
        +init(data_path: str, strategy_dir: str) void
        +get_data_path() str
        +get_strategy_dir() str
        +get_history_dir() str
        +get_realtime_file() str
        +get_account_dir() str
    }

    class Context {
        +portfolio: Portfolio
        +current_dt: datetime
        +universe: list~str~
    }

    class Portfolio {
        +total_value: float
        +available_cash: float
        +market_value: float
        +positions: dict~str, Position~
        +positions_value: float
    }

    class Position {
        +security: str
        +quantity: int
        +avg_cost: float
        +price: float
        +value: float
    }

    class GlobalState {
        -_data: dict
        -_state_file: str
        -_initialized: bool
        +__getattr__(name: str) Any
        +__setattr__(name: str, value: Any) void
        +__contains__(name: str) bool
        +load() void
        +save() void
        +is_initialized() bool
        +set_initialized(val: bool) void
        +to_dict() dict
    }

    class Logger {
        +info(msg: str) void
        +warn(msg: str) void
        -_output(level: str, msg: str) void
    }

    class DataAPI {
        +get_price(security: str, count: int, start_date: str, end_date: str, fields: list~str~) DataFrame
        +get_all_securities(types: list~str~, date: str) DataFrame
        +get_extras(info: str, securities: list~str~, start_date: str, end_date: str) DataFrame
        +history(count: int, unit: str, field: str, security_list: list~str~, df: bool) DataFrame
        -_read_csv(symbol: str) DataFrame
        -_load_securities_cache() DataFrame
        -_scan_history_dir() list~str~
    }

    class OrderAPI {
        -_signals: list~dict~
        +order_target_value(security: str, value: float) dict
        +get_signals() list~dict~
        +clear_signals() void
    }

    Context --> Portfolio : contains
    Portfolio --> Position : contains dict of
    Config --> DataAPI : provides paths to
    Config --> GlobalState : provides state_file to
    Config --> Context : provides account data to
    OrderAPI --> Config : reads account info from
```

### 3.1 context 对象结构详解

```python
# context 是策略函数的参数，包含运行时上下文
context.portfolio.total_value    # float - 总资产
context.portfolio.available_cash # float - 可用现金
context.portfolio.market_value   # float - 持仓市值
context.portfolio.positions      # dict - {symbol: Position} 持仓
context.portfolio.positions_value # float - 持仓总市值（同 market_value）
context.current_dt              # datetime - 当前运行时间
context.universe                # list[str] - 当前关注的股票池（暂为空，P2）
```

### 3.2 Position 对象结构

```python
position.security   # str - 股票代码
position.quantity   # int - 持仓数量
position.avg_cost   # float - 持仓成本
position.price      # float - 当前价格（从实时行情获取）
position.value      # float - 持仓市值 = quantity * price
```

### 3.3 g 对象使用约定

```python
# g 对象支持任意属性设置和读取
g.my_list = [1, 2, 3]
g.trade_count = 0
g.stock_pool = ["000001.SZ", "600000.SH"]

# 属性值必须是 JSON 可序列化类型
# ❌ g.func = lambda x: x   # 不可序列化
# ❌ g.df = pd.DataFrame()  # 不可序列化
# ✅ g.data = {"key": "val"}  # 可序列化
```

### 3.4 信号格式

```python
# order_target_value 产生的信号
{
    "action": "buy" | "sell",
    "symbol": "000001.SZ",
    "target_value": 10000.0,
    "current_value": 0.0,      # 当前持仓市值
    "delta_value": 10000.0,    # 需要调整的金额
    "reason": ""               # 可选备注
}
```

---

## 4. 程序调用流程

### 4.1 strategy_runner.py 执行流程（新策略）

```mermaid
sequenceDiagram
    participant SR as strategy_runner.py
    participant CFG as fmdata.config
    participant GS as fmdata.global_state (g)
    participant CTX as fmdata.context
    participant LOG as fmdata.logger
    participant DATA as fmdata.data
    participant ORD as fmdata.order
    participant STRAT as 策略 main.py

    SR->>CFG: init(data_path, strategy_dir)
    Note over CFG: 设置 _data_path, _history_dir 等

    SR->>GS: load()
    Note over GS: 从 state.json 读取 g._data

    SR->>CTX: build(account_data, realtime_data)
    Note over CTX: 构建 Portfolio + Position 对象<br/>设置 current_dt

    SR->>SR: 加载策略模块 (importlib)
    SR->>SR: 检测策略类型<br/>(handle_data → 新接口, update → 旧接口)

    alt g 未初始化 (新策略)
        SR->>STRAT: initialize(context)
        STRAT->>GS: g.xxx = ... (设置初始状态)
        STRAT->>DATA: get_all_securities() 等
        SR->>GS: set_initialized(True)
    end

    SR->>ORD: clear_signals()
    SR->>STRAT: handle_data(context, data)

    STRAT->>DATA: get_price("000001.SZ", count=20)
    DATA->>CFG: get_history_dir()
    DATA-->>STRAT: DataFrame

    STRAT->>DATA: history(20, '1d', 'close', [...])
    DATA-->>STRAT: DataFrame

    STRAT->>ORD: order_target_value("000001.SZ", 10000)
    Note over ORD: 记录信号到 _signals 列表

    STRAT->>GS: g.trade_count += 1
    STRAT->>LOG: log.info("买入信号触发")

    SR->>GS: save()
    Note over GS: 将 g._data 写入 state.json

    SR->>ORD: get_signals()
    ORD-->>SR: signals 列表

    SR->>SR: 输出 JSON 结果到 stdout
    Note over SR: {"type": "result", "data": [...signals]}<br/>{"type": "log", "level": "info", "message": "..."}
```

### 4.2 strategy_runner.py 执行流程（旧策略兼容）

```mermaid
sequenceDiagram
    participant SR as strategy_runner.py
    participant STRAT as 策略 main.py (旧接口)

    SR->>SR: 加载策略模块
    SR->>SR: 检测到 update() 函数（无 handle_data）
    SR->>STRAT: update(realtime_data, account_info)
    STRAT-->>SR: signal dict 或 None
    SR->>SR: 输出 JSON 结果（兼容旧格式）
```

### 4.3 scheduler.ts 适配流程

```mermaid
sequenceDiagram
    participant SCH as scheduler.ts
    participant PB as python-bridge
    participant SR as strategy_runner.py

    SCH->>PB: execute('strategy_runner.py', [..., '--data-path', dataPath])
    PB->>SR: 启动 Python 子进程

    SR-->>PB: stdout: {"type":"log","level":"info","message":"..."}
    PB->>PB: 解析 JSON 行，type=log → 推送到渲染进程

    SR-->>PB: stdout: {"type":"result","data":[...signals]}
    PB->>PB: 解析 JSON 行，type=result → resolve Promise

    PB-->>SCH: result (PythonMessage)
    SCH->>SCH: 处理信号（保存 + 推送）
```

---

## 5. 任务列表

### 5.1 依赖包列表

```
- pandas>=2.0.0       # 数据处理（已有）
- tushare>=1.4.0      # 获取股票列表缓存（已有）
- requests>=2.31.0    # HTTP 请求（已有）
```

> 无需新增第三方依赖，fmdata 包基于现有依赖即可实现。

### 5.2 任务分解

#### T01: 项目基础设施 + fmdata 包骨架

- **任务名**: 项目基础设施 + fmdata 包骨架
- **源文件**: 
  - `python/fmdata/__init__.py` — 包入口，暴露所有公共 API 符号
  - `python/fmdata/config.py` — 内部配置模块
  - `python/fmdata/utils.py` — 工具函数
  - `python/fmdata/logger.py` — log 对象
  - `python/requirements.txt` — 更新依赖（如需）
- **依赖**: 无
- **优先级**: P0
- **说明**: 建立 fmdata 包的骨架结构，config.py 实现 init() 和路径访问，logger.py 实现 log.info/warn，utils.py 实现 CSV 读取和日期工具，__init__.py 定义 `__all__` 暴露所有公共 API 名字（函数体可先为 raise NotImplementedError 占位）

#### T02: 数据层（data.py + global_state.py）

- **任务名**: 数据层 — 数据查询 API + g 全局状态
- **源文件**:
  - `python/fmdata/data.py` — get_price, get_all_securities, get_extras, history
  - `python/fmdata/global_state.py` — g 对象，JSON 持久化
- **依赖**: T01（需要 config.py 提供路径、utils.py 提供 CSV 读取）
- **优先级**: P0
- **说明**: 
  - data.py 实现全部 4 个数据查询函数，从 config 获取路径，使用 utils 读取 CSV
  - global_state.py 实现 _GlobalState 类，支持属性访问 + JSON load/save
  - __init__.py 中的占位函数替换为真实实现

#### T03: 交易层（context.py + order.py）

- **任务名**: 交易层 — context 对象 + 下单 API
- **源文件**:
  - `python/fmdata/context.py` — Context, Portfolio, Position 类
  - `python/fmdata/order.py` — order_target_value 模拟下单
- **依赖**: T01（需要 config.py 提供账户路径、logger 输出日志）
- **优先级**: P0
- **说明**:
  - context.py 实现 Context/Portfolio/Position 数据类，从 config 读取账户 JSON 构建对象
  - order.py 实现 order_target_value，计算目标市值与当前持仓差额，记录信号到内部列表
  - __init__.py 中的 context 和 order_target_value 占位替换为真实实现

#### T04: 策略运行器重构 + 新策略模板

- **任务名**: strategy_runner.py 重构 + 新策略模板
- **源文件**:
  - `python/strategy_runner.py` — 重构：支持新接口、注入 fmdata、g 持久化、兼容旧策略
  - `python/strategy_template_new.py` — 新策略模板文件
  - `python/strategy_template.py` — 保留（旧模板，不删除）
- **依赖**: T02 + T03（需要 fmdata 包完整功能）
- **优先级**: P0
- **说明**:
  - strategy_runner.py 重写主流程：参数解析 → config.init() → g.load() → context.build() → 策略类型检测 → 新/旧接口调用 → g.save() → 信号输出
  - 新增 --data-path 参数
  - 旧策略兼容：检测到 update() 函数走旧路径
  - 新策略模板包含 STRATEGY_NAME/DESC/PARAMS + initialize + handle_data 示例

#### T05: Electron 调度器适配 + 集成调试

- **任务名**: Electron 调度器适配 + 集成调试
- **源文件**:
  - `electron/main/scheduler.ts` — 传递 --data-path、解析 log 消息、策略元数据兼容
  - `python/fmdata/__init__.py` — 最终集成调试，确保 `from fmdata import *` 完整可用
- **依赖**: T04（需要 strategy_runner.py 改动完成）
- **优先级**: P0
- **说明**:
  - scheduler.ts 修改 pythonBridge.execute 调用参数，增加 --data-path
  - 解析 stdout 时识别 type="log" 的 JSON 行
  - 策略元数据读取：新增从 main.py 模块级变量提取 STRATEGY_NAME 等的逻辑（回退到 config.json）
  - 最终集成测试：确保完整流程跑通

### 5.3 任务依赖图

```mermaid
graph LR
    T01[T01: 包骨架+基础设施] --> T02[T02: 数据层]
    T01 --> T03[T03: 交易层]
    T02 --> T04[T04: 运行器重构+模板]
    T03 --> T04
    T04 --> T05[T05: 调度器适配+集成]
```

---

## 6. 共享知识（跨文件约定）

### 6.1 配置注入方式

```python
# strategy_runner.py 调用
import fmdata
fmdata.config.init(data_path=args.data_path, strategy_dir=args.strategy_dir)

# fmdata 内部模块通过 config 获取路径
from fmdata.config import get_history_dir, get_realtime_file, get_account_dir
```

- config.init() 必须在所有 fmdata API 调用之前执行
- config 模块是进程级单例，init() 只能调用一次

### 6.2 数据路径约定

```
<dataPath>/
├── history/
│   ├── 000001.SZ.csv    # 列: date,open,high,low,close,volume,amount
│   ├── 600000.SH.csv
│   └── ...
├── realtime/
│   └── realtime_cache.json   # 格式: [{symbol, price, volume, ...}, ...]
├── account/
│   ├── balance.json     # {totalAssets, availableCash, marketValue, profitLoss}
│   └── positions.json   # [{symbol, name, quantity, avgCost, currentPrice, marketValue, profitLoss}, ...]
└── strategies/
    └── <strategy_id>/
        ├── main.py
        ├── state.json       # g 对象持久化（自动生成）
        ├── config.json      # 旧策略元数据（新策略可选）
        ├── signals/
        │   └── 2025-01-01.json
        └── run.log
```

### 6.3 信号格式约定

```json
// order_target_value 产生的信号
{
    "action": "buy",
    "symbol": "000001.SZ",
    "target_value": 10000.0,
    "current_value": 5000.0,
    "delta_value": 5000.0,
    "reason": ""
}

// strategy_runner.py 输出到 stdout 的完整结果
{
    "type": "result",
    "data": [
        {"action": "buy", "symbol": "000001.SZ", "target_value": 10000.0, ...}
    ]
}
```

- 多信号：handle_data 中可多次调用 order_target_value，所有信号收集到列表
- 无信号：`{"type": "result", "data": null}`
- 兼容旧格式：旧策略返回单个信号 dict 时，包装为 `[signal]` 列表

### 6.4 日志输出约定

```json
// log.info("买入信号触发")
{"type": "log", "level": "info", "message": "买入信号触发", "timestamp": "2025-01-01T10:00:00"}

// log.warn("余额不足")
{"type": "log", "level": "warn", "message": "余额不足", "timestamp": "2025-01-01T10:00:00"}
```

- 每条日志输出为一行 JSON，写到 stdout
- python-bridge.ts 逐行解析，识别 type="log" 推送到渲染进程
- 非日志的 stdout 输出（如 print）由 python-bridge.ts 作为普通日志处理

### 6.5 错误处理约定

- fmdata 内部异常不吞掉，抛出 `FmdataError`（自定义异常基类）
- strategy_runner.py 捕获策略执行异常，输出 `{"type": "result", "data": {"error": "..."}}`
- 文件不存在时：get_price 返回空 DataFrame，get_all_securities 返回空 DataFrame
- config 未初始化时调用 API 抛出 `RuntimeError("fmdata 未初始化，请先调用 config.init()")`

### 6.6 策略类型检测约定

```python
# strategy_runner.py 中
has_initialize = hasattr(module, 'initialize')
has_handle_data = hasattr(module, 'handle_data')
has_update = hasattr(module, 'update')

if has_handle_data:
    # 新策略接口
    if not g.is_initialized() and has_initialize:
        module.initialize(context)
        g.set_initialized(True)
    module.handle_data(context, data)
elif has_update:
    # 旧策略接口（兼容）
    signal = module.update(realtime_data, account_info)
```

---

## 7. 待明确事项

| # | 事项 | 当前假设 | 影响范围 |
|---|------|---------|---------|
| 1 | `get_all_securities()` 的 tushare 缓存文件路径和格式 | 缓存到 `<dataPath>/cache/securities.json`，DataFrame 序列化为 JSON | data.py |
| 2 | `get_extras('is_st')` 的数据来源 | 从 securities 缓存中 name 字段匹配 "ST" 关键字 | data.py |
| 3 | 策略元数据从 main.py 提取的方式 | 使用 importlib 加载后读取模块属性 `STRATEGY_NAME` 等 | scheduler.ts |
| 4 | `order_target_value` 在持仓不足时的行为 | 记录信号但标记 `executable: false`，由上层决策 | order.py |
| 5 | 旧策略 config.json 是否继续由 scheduler.ts 维护 | 是，scheduler.ts 创建策略时仍生成 config.json，新策略运行时从 main.py 读取元数据覆盖 | scheduler.ts |
| 6 | history() 的 DataFrame 格式 | 列索引为 security code，行索引为 date，值为 field 对应值 | data.py |
