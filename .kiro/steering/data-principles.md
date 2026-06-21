---
inclusion: manual
---

# FutureMon 数据处理原则

本文档记录历史行情数据的下载、存储、更新策略，以及与 JoinQuant 等平台对齐的注意事项。
修改 `update_history.py`、`marketdb.py` 或回测相关代码前，请先查阅本文件。

---

## 1. 数据格式

### 股票代码
- **本地格式**：`000001.SZ` / `600000.SH`（系统内部统一使用）
- **聚宽格式**：`000001.XSHE` / `600000.XSHG`（策略文件使用，入库前转换）
- **Tushare 格式**：`000001.SZ` / `600000.SH`（与本地格式相同，无需转换）
- 转换函数：`fmdata.utils.jq_code_to_local()` / `local_code_to_jq()`

### 日期格式
- **DB 存储**：`YYYY-MM-DD`（字符串，例如 `2025-10-09`）
- **Tushare API**：`YYYYMMDD`（例如 `20251009`）
- **转换**：`normalize_date()` 负责 `YYYY-MM-DD → YYYYMMDD`

### 价格字段
| 字段 | 含义 | 备注 |
|------|------|------|
| open | 开盘价 | qfq 前复权 |
| high | 最高价 | qfq 前复权 |
| low | 最低价 | qfq 前复权 |
| close | 收盘价 | qfq 前复权 |
| volume | 成交量（手） | |
| amount | 成交额（元） | Tushare 字段名为 `amount`，聚宽为 `money` |

---

## 2. 复权方式：前复权（qfq）

### 什么是前复权
前复权（qfq，前向复权）将历史价格向下调整，使价格曲线在除权日不出现跳空。
每次股票**分红派息**或**送转股**，除权日之前的所有历史价格都会乘以一个小于 1 的因子。

### qfq 数据的核心特性
> **前复权价格是"活数据"——下载时间不同，同一历史日期的价格可能不同。**

- 2025 年 10 月下载的 000600 在 2025-10-27 的 open = **9.51**
- 2026 年 6 月下载的 000600 在 2025-10-27 的 open = **9.22**（股票在 2026 年初分红，历史价格被下调约 3%）

### 与 JoinQuant 回测价格存在偏差的根因
JoinQuant 在运行回测时使用的是**当时**的 qfq 因子，而本地数据是**现在**下载的，
应用了更多次分红调整，导致历史价格系统性偏低（通常 0.1%~3%）。

**重新下载不能解决此问题**，因为再次下载仍然使用最新的 qfq 因子。

---

## 3. 数据更新策略

### 判断"追加"还是"全量重新下载"

每次更新某只股票时，执行以下检测（见 `_detect_adj_change()`）：

```
1. 从 DB 取该股最近 10 个交易日的收盘价（保留2位小数）
2. 用 Tushare qfq 重新拉取同一日期窗口的数据
3. 逐条对比 close（round 到2位小数）
        任意一天不同 → 说明期间有分红/除权 → 全量重新下载
        全部相同     → 无复权变化 → 只追加 DB 末尾之后的新数据
```

### 为什么用2位小数对比
Tushare 返回的价格精度为2位小数，直接比较 float 有浮点误差风险
（如 `9.51 != 9.510000000001`），`round(x, 2)` 后比较是可靠的。

### 全量重新下载的执行步骤
1. `marketdb.delete_symbol_daily(conn, symbol)` — 清空该股日线数据
2. 从 `start_date`（默认 2020-01-01）重新下载全部历史（qfq）
3. 写入 DB（upsert）

### 增量追加的执行步骤
1. 取 DB 中该股最后日期 `existing_end_date`
2. 下载 `existing_end_date ~ today`（qfq）
3. 同时修补中间的 gap（节假日之外的缺失日期）

---

## 4. 数据一致性限制

### 无法完全对齐 JoinQuant 历史回测的情况
- **原因**：JoinQuant 回测时使用的 qfq 因子已是历史快照，本地无法复原
- **影响**：个别股票（发生过分红的）在回测期内价格偏差 1%~3%，导致：
  - 买入股数计算结果略有不同（取整后差 100 股左右）
  - 极少数处于信号边界的股票买/不买结论不同
  - 可用现金级联差异（前面的偏差累积到后续订单）
- **可接受程度**：主体信号和持仓方向一致，偏差在正常回测误差范围内

### 不受 qfq 影响的场景
- **当前时刻开始的实盘运行**：每次都使用最新 qfq，数据一致
- **近期下载 + 近期回测**：分红事件少，偏差极小

---

## 5. marketdb 关键接口速查

| 函数 | 说明 |
|------|------|
| `connect(data_dir)` | 打开数据库（自动初始化 schema） |
| `upsert_daily(conn, symbol, rows)` | 写入/更新日线数据（主键：symbol+date） |
| `delete_symbol_daily(conn, symbol)` | 删除某股全部日线数据 |
| `get_daily_bounds(conn, symbol)` | 返回 `(start, end, count)` |
| `get_daily_dates(conn, symbol)` | 返回全部日期列表 |
| `query_daily(conn, symbol, limit=N, tail=True)` | 取最近 N 条日线记录 |
| `read_daily_df(history_dir, symbol)` | 读取为 DataFrame（含日期索引） |

---

## 6. 相关文件

| 文件 | 职责 |
|------|------|
| `python/update_history.py` | 数据下载入口，包含更新策略逻辑 |
| `python/marketdb.py` | SQLite 读写封装，schema 定义 |
| `python/fmdata/utils.py` | 代码格式转换 |
| `python/fmdata/data.py` | 策略层数据查询 API（含回测截断） |
| `data/history/market.db` | 主数据库文件 |
