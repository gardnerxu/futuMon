# fmdata 策略框架 PRD

## 1. 项目信息

- **Language**: 中文
- **Programming Language**: Python 3.x（包框架），Electron + TypeScript（调度侧改动）
- **Project Name**: fmdata
- **项目目录**: `python/fmdata/`
- **原始需求复述**: 创建一个类似聚宽的 Python 框架包 `fmdata`，策略通过 `from fmdata import *` 访问数据、账户、下单等功能，解决现有策略接口数据被动传入、无历史数据访问、无状态持久化、聚宽策略迁移困难等问题。

---

## 2. 产品定义

### 产品目标

1. **按需取数**：策略不再被动接收数据，而是通过 fmdata API 按需获取任意股票的历史行情、实时行情和基本面数据
2. **聚宽兼容**：核心 API 与聚宽对齐，使现有聚宽策略能以最小改动迁移到 FutureMon 运行
3. **状态持久化**：通过 `g` 对象实现跨 tick 状态保持，策略无需自行管理状态文件

### 用户故事

1. **As a** 聚宽策略迁移者, **I want** 在策略中通过 `from fmdata import *` 使用 `get_price()`、`get_all_securities()`、`order_target_value()` 等函数, **so that** 我的聚宽策略只需改 import 就能在 FutureMon 上运行
2. **As a** 策略开发者, **I want** 通过 `g.xxx` 在策略的多次 tick 之间保持状态（如持仓记录、历史信号）, **so that** 我不需要自己管理状态文件，策略逻辑更简洁
3. **As a** 策略开发者, **I want** 策略元数据（名称、描述、参数）用 Python 模块级变量定义在 `main.py` 中, **so that** 我不需要维护单独的 `config.json`，一切在代码中自包含

---

## 3. 技术规范

### 需求池

#### P0 — Must Have

| ID | 需求 | 说明 |
|----|------|------|
| F-01 | fmdata 包骨架 | `python/fmdata/` 包结构，`__init__.py` 暴露所有公共 API，策略可 `from fmdata import *` |
| F-02 | `get_price()` | 获取单只股票历史行情数据，支持指定字段、起止日期、数量，返回 pandas DataFrame |
| F-03 | `get_all_securities()` | 获取全市场股票列表，支持按类型过滤（stock/fund/index），返回 DataFrame |
| F-04 | `get_extras()` | 获取 ST 状态等额外信息，对齐聚宽 `get_extras('is_st', ...)` 接口 |
| F-05 | `history()` | 批量获取最近 N 期行情数据，对齐聚宽 `history(count, unit, field, security_list)` |
| F-06 | 账户访问 API | `context.portfolio.total_value`、`context.portfolio.available_cash`、`context.portfolio.positions` 等 |
| F-07 | `context.current_dt` | 获取当前策略运行时间 |
| F-08 | `order_target_value()` | 按目标市值下单，对齐聚宽下单接口 |
| F-09 | `g` 全局状态对象 | 跨 tick 持久化的全局状态，通过 JSON 文件读写实现 |
| F-10 | `log.info()` / `log.warn()` | 策略日志输出，通过 stdout JSON 传回 Electron 主进程 |
| F-11 | 新策略接口 `initialize()` + `handle_data()` | 替代旧 `update(realtime_data, account_info)`，对齐聚宽策略结构 |
| F-12 | 策略元数据模块级变量 | 用 `STRATEGY_NAME`、`STRATEGY_DESC`、`STRATEGY_PARAMS` 等 Python 变量替代 `config.json` |
| F-13 | strategy_runner.py 适配 | 修改策略执行器，支持新接口：加载 fmdata 上下文 → `initialize()` → `handle_data()` 循环 |

#### P1 — Should Have

| ID | 需求 | 说明 |
|----|------|------|
| F-14 | `get_fundamentals()` | 获取基本面数据（PE/PB/市值等），需对接 tushare fundamental 接口 |
| F-15 | 实时行情查询 | 策略内可主动查询实时行情，而非仅在参数中被动接收 |
| F-16 | 多信号返回 | `handle_data()` 支持返回多个信号（列表），替代单信号 dict |
| F-17 | 旧接口兼容层 | 提供兼容模式，支持旧 `update(realtime_data, account_info)` 策略继续运行 |

#### P2 — Nice to Have

| ID | 需求 | 说明 |
|----|------|------|
| F-18 | `get_index_stocks()` | 获取指数成分股列表 |
| F-19 | `get_current_data()` | 获取当前快照数据，对齐聚宽接口 |
| F-20 | 策略调试模式 | 支持 `python main.py --debug` 单独运行策略进行调试 |
| F-21 | `g` 对象版本化 | 保存 g 状态的历史版本，支持回滚 |

---

## 4. 接口设计概要

### 4.1 fmdata 包 API 列表（对照聚宽）

| 聚宽 API | fmdata API | 说明 | 优先级 |
|----------|-----------|------|--------|
| `get_all_securities(types, date)` | `get_all_securities(types=['stock'], date=None)` | 返回 DataFrame(code/display_name/start_date/end_date/type) | P0 |
| `get_extras(info, securities, start, end)` | `get_extras(info, securities, start_date=None, end_date=None)` | info 支持 `'is_st'` | P0 |
| `get_price(security, count, end_date, fields, panel)` | `get_price(security, count=None, start_date=None, end_date=None, fields=None)` | 读取本地 CSV，返回 DataFrame | P0 |
| `history(count, unit, field, security_list, df)` | `history(count, unit='1d', field='close', security_list=None, df=True)` | 批量获取最近N期数据 | P0 |
| `get_fundamentals(query, date)` | `get_fundamentals(table, date=None)` | 简化版基本面查询 | P1 |
| `order_target_value(stock, value)` | `order_target_value(security, value)` | 按目标市值下单 | P0 |
| `context.portfolio.total_value` | `context.portfolio.total_value` | 总资产 | P0 |
| `context.portfolio.available_cash` | `context.portfolio.available_cash` | 可用现金 | P0 |
| `context.portfolio.positions` | `context.portfolio.positions` | 持仓字典 | P0 |
| `context.current_dt` | `context.current_dt` | 当前时间 | P0 |
| `g.xxx` | `g.xxx` | 全局状态对象 | P0 |
| `log.info(msg)` / `log.warn(msg)` | `log.info(msg)` / `log.warn(msg)` | 日志 | P0 |

### 4.2 策略新接口（替代 `update()`）

```python
# 策略元数据（替代 config.json）
STRATEGY_NAME = "我的策略"
STRATEGY_DESC = "策略描述"
STRATEGY_PARAMS = {
    "param1": {"default": 10, "type": "int", "desc": "参数1说明"},
}

from fmdata import *

def initialize(context):
    """策略初始化，仅在首次运行时调用一次。
    
    Args:
        context: 策略上下文，包含 portfolio、current_dt 等
    """
    g.stock_list = get_all_securities(['stock'])
    g.trade_count = 0

def handle_data(context, data):
    """每个 tick 调用一次。
    
    Args:
        context: 策略上下文
        data: 当前数据快照（可选，主要数据通过 fmdata API 按需获取）
    
    Returns:
        None: 无信号
        dict: 单个信号 {"action": "buy"/"sell", "symbol": "...", ...}
        list[dict]: 多个信号
    """
    stocks = g.stock_list
    prices = history(20, '1d', 'close', stocks.index.tolist()[:50])
    # ... 策略逻辑 ...
    if should_buy:
        order_target_value("000001.SZ", 10000)
    g.trade_count += 1
```

### 4.3 fmdata 包内部结构

```
python/fmdata/
├── __init__.py          # 暴露所有公共 API
├── context.py           # context 对象（portfolio, current_dt 等）
├── data.py              # get_price, get_all_securities, get_extras, history
├── order.py             # order_target_value 等下单函数
├── global_state.py      # g 对象，JSON 文件持久化
├── logger.py            # log.info / log.warn
├── config.py            # 内部配置（数据路径等，由 strategy_runner 注入）
└── utils.py             # CSV 读取等工具函数
```

### 4.4 策略目录结构变化

```
# 旧结构
strategies/my_strategy/
├── main.py          # 含 update(realtime_data, account_info)
└── config.json      # 策略元数据

# 新结构
strategies/my_strategy/
├── main.py          # 含 STRATEGY_NAME 等元数据变量 + initialize() + handle_data()
└── state.json       # g 对象持久化（自动生成，非用户手动维护）
```

### 4.5 strategy_runner.py 调用流程变化

```
# 旧流程
load_strategy() → update(realtime_data, account_info) → 返回信号

# 新流程
1. 注入配置到 fmdata.config（data_path, strategy_dir 等）
2. 加载 g 对象（从 state.json 读取）
3. 构建 context 对象
4. 加载策略 main.py
5. 若 g 未初始化 → 调用 initialize(context)
6. 调用 handle_data(context, data)
7. 持久化 g 对象（写入 state.json）
8. 收集信号，输出 JSON 到 stdout
```

---

## 5. 关键设计决策（已确认）

| 决策 | 选择 | 说明 |
|------|------|------|
| 策略元数据 | Python 模块级变量 | 去掉 config.json，元数据在 main.py 顶层定义 |
| fmdata 包位置 | `python/fmdata/` | 与现有 python/ 目录同级 |
| 进程模型 | 每次 tick 新 Python 进程 | 不改为长驻进程，g 对象通过 JSON 持久化解决状态问题 |
| g 持久化 | JSON 文件（state.json） | 每次进程结束时写入，下次启动时读取 |
| 数据源 | 本地 CSV + 实时缓存 JSON | get_price 读 CSV，实时行情读 realtime_cache.json |

---

## 6. 待确认问题

| # | 问题 | 影响 | 建议 |
|---|------|------|------|
| 1 | `get_fundamentals()` 需要哪些表和字段？| 数据获取和存储范围 | P1 阶段再确认，先支持 PE/PB/总市值 |
| 2 | 旧策略是否需要兼容运行？| strategy_runner.py 是否保留双接口 | 建议保留兼容层（F-17），检测策略是否定义了 `update` 还是 `handle_data` |
| 3 | `order_target_value()` 是真实下单还是模拟？| 下单模块实现复杂度 | 先做模拟下单（记录信号），真实下单需券商接口 |
| 4 | `history()` 的 `unit` 参数支持哪些周期？| 数据存储和读取逻辑 | 先支持 `'1d'`（日线），分钟线后续扩展 |
| 5 | `g` 对象 JSON 持久化的性能影响？| 大状态对象的读写开销 | 预期 g 对象较小（< 1MB），JSON 读写耗时可忽略；若超出需考虑其他方案 |
| 6 | `get_all_securities()` 的股票列表从哪来？| 需要一份全市场股票基础信息 | 从 tushare 获取并缓存为本地文件，或扫描 history/ 目录下的 CSV 文件名 |
| 7 | 多信号返回格式——`handle_data()` 返回 list 时，strategy_runner 如何处理？| 信号保存逻辑 | 建议统一处理：dict 包装为 [dict]，list 逐个保存 |
