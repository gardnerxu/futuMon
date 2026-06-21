#!/usr/bin/env python3
"""策略执行器

支持三种策略接口：
1. 新策略（fmdata 接口）：initialize(context) + handle_data(context, data)
2. 旧策略（兼容接口）：update(realtime_data, account_info)
3. 聚宽风格策略：initialize(context) + run_daily/run_weekly 注册回调

支持两种运行模式：
1. live（实盘模式）：单次执行，记录信号
2. backtest（回测模式）：使用 BacktestEngine 遍历交易日

执行流程（live 模式）：
    解析参数 → fmdata.config.init() → g.load() → context.build()
    → 加载策略 → 检测类型 → 新/旧接口调用
    → g.save() → 收集信号 → stdout 输出

执行流程（backtest 模式）：
    解析参数 → BacktestEngine.run()
    → 加载策略 → initialize() 注册回调
    → 遍历交易日触发回调 → 模拟成交 → 输出回测结果

用法:
    # 实盘模式
    python strategy_runner.py --strategy-dir ./strategies/my_strategy \\
        --data-path ./data

    # 回测模式
    python strategy_runner.py --mode backtest \\
        --strategy-dir ./strategies/my_strategy \\
        --data-path ./data \\
        --start-date 2024-01-01 --end-date 2024-12-31 \\
        --initial-cash 1000000
"""

import argparse
import importlib.util
import json
import os
import sys
from datetime import datetime


def load_realtime_data(filepath: str) -> dict:
    """从 JSON 文件加载实时行情数据。

    Args:
        filepath: realtime_cache.json 文件路径

    Returns:
        {symbol: {price, volume, ...}} 格式的实时行情字典
    """
    if not os.path.exists(filepath):
        return {}

    try:
        with open(filepath, "r", encoding="utf-8") as f:
            quotes = json.load(f)

        # 转换为 {symbol: {price, volume, ...}} 格式
        result = {}
        for quote in quotes:
            symbol = quote.get("symbol", "")
            if symbol:
                result[symbol] = {
                    "price": quote.get("price", 0),
                    "volume": quote.get("volume", 0),
                    "amount": quote.get("amount", 0),
                    "change": quote.get("change", 0),
                    "changePercent": quote.get("changePercent", 0),
                    "high": quote.get("high", 0),
                    "low": quote.get("low", 0),
                    "open": quote.get("open", 0),
                    "prevClose": quote.get("prevClose", 0),
                }
        return result
    except Exception as e:
        print(json.dumps({
            "type": "log",
            "level": "warn",
            "message": f"加载实时数据失败: {str(e)}",
            "timestamp": datetime.now().isoformat(),
        }, ensure_ascii=False), flush=True)
        return {}


def load_account_data(account_dir: str) -> dict:
    """从账户目录加载持仓和余额数据。

    Args:
        account_dir: 账户数据目录路径

    Returns:
        {positions: [...], balance: {...}} 格式的账户信息字典
    """
    account_info = {
        "positions": [],
        "balance": {
            "totalAssets": 0,
            "availableCash": 0,
            "marketValue": 0,
            "profitLoss": 0
        }
    }

    # 加载持仓
    positions_file = os.path.join(account_dir, "positions.json")
    if os.path.exists(positions_file):
        try:
            with open(positions_file, "r", encoding="utf-8") as f:
                account_info["positions"] = json.load(f)
        except Exception:
            pass

    # 加载余额
    balance_file = os.path.join(account_dir, "balance.json")
    if os.path.exists(balance_file):
        try:
            with open(balance_file, "r", encoding="utf-8") as f:
                account_info["balance"] = json.load(f)
        except Exception:
            pass

    return account_info


def load_strategy(strategy_dir: str):
    """动态加载策略模块。

    Args:
        strategy_dir: 策略文件夹路径（包含 main.py）

    Returns:
        加载后的策略模块对象

    Raises:
        FileNotFoundError: main.py 不存在
        ImportError: 无法加载模块
    """
    main_py = os.path.join(strategy_dir, "main.py")

    if not os.path.exists(main_py):
        raise FileNotFoundError(f"策略文件不存在: {main_py}")

    spec = importlib.util.spec_from_file_location("strategy", main_py)
    if spec is None or spec.loader is None:
        raise ImportError(f"无法加载策略模块: {main_py}")

    module = importlib.util.module_from_spec(spec)

    # 将 fmdata 包路径加入 sys.path
    python_dir = os.path.dirname(os.path.abspath(__file__))
    if python_dir not in sys.path:
        sys.path.insert(0, python_dir)

    # 自动注入 fmdata 全部 API 到策略模块全局命名空间
    # 聚宽平台行为：策略无需 import 即可使用所有 API
    import fmdata
    for name in fmdata.__all__:
        module.__dict__[name] = getattr(fmdata, name)

    # 注入聚宽平台自动提供的标准库
    from datetime import datetime, timedelta, date, time as dtime
    import numpy as np
    import pandas as pd
    import math
    module.__dict__['datetime'] = datetime
    module.__dict__['timedelta'] = timedelta
    module.__dict__['date'] = date
    module.__dict__['time'] = dtime
    module.__dict__['np'] = np
    module.__dict__['numpy'] = np
    module.__dict__['pd'] = pd
    module.__dict__['pandas'] = pd
    module.__dict__['math'] = math

    # 也注入 jqdata 模块引用（聚宽策略常 import jqdata）
    try:
        import jqdata
        module.__dict__['jqdata'] = jqdata
    except ImportError:
        pass
    try:
        import jqlib
        module.__dict__['jqlib'] = jqlib
    except ImportError:
        pass

    spec.loader.exec_module(module)
    return module


def detect_strategy_type(module) -> str:
    """检测策略类型。

    Args:
        module: 已加载的策略模块

    Returns:
        "scheduler" - 聚宽风格策略（有 initialize，可能有 handle_data）
        "old" - 旧策略（有 update）
        "unknown" - 无法识别
    """
    has_handle_data = hasattr(module, 'handle_data') and callable(module.handle_data)
    has_initialize = hasattr(module, 'initialize') and callable(module.initialize)
    has_update = hasattr(module, 'update') and callable(module.update)

    # 聚宽风格：有 initialize（无论是否有 handle_data）
    if has_initialize:
        return "scheduler"

    if has_update:
        return "old"

    return "unknown"


def run_old_strategy(module, realtime_data: dict, account_info: dict):
    """执行旧策略接口（兼容模式）。"""
    return module.update(realtime_data, account_info)


def run_backtest(args) -> None:
    """执行回测模式。

    Args:
        args: 命令行参数对象
    """
    from fmdata.backtest import BacktestEngine

    # 确保数据库就绪：旧 CSV 用户首次回测时自动迁移
    import marketdb
    if args.data_path:
        marketdb.ensure_db_ready(os.path.join(args.data_path, 'history'))

    engine = BacktestEngine(
        data_path=args.data_path,
        strategy_dir=args.strategy_dir,
        start_date=args.start_date,
        end_date=args.end_date,
        initial_cash=args.initial_cash,
        benchmark=args.benchmark,
        slippage_type=args.slippage_type,
        slippage_fixed=args.slippage_fixed,
        slippage_percent=args.slippage_percent,
        open_commission=args.open_commission,
        close_commission=args.close_commission,
        close_tax=args.close_tax,
        min_commission=args.min_commission,
    )

    try:
        result = engine.run()

        # 计算 winRate：盈利的卖出交易数 / 总卖出交易数
        sell_trades = [t for t in result.trades if t.get('action', '') == 'sell']
        win_trades = [t for t in sell_trades if t.get('profit', 0) > 0]
        win_rate = len(win_trades) / len(sell_trades) if sell_trades else 0.0

        # 将 daily_values 转换为 equityCurve 格式 [{date, equity}]
        equity_curve = [
            {"date": dv['date'], "equity": dv['value']}
            for dv in result.daily_values
        ] if result.daily_values else []

        # 基准曲线
        benchmark_curve = [
            {"date": bv['date'], "equity": bv['value']}
            for bv in result.benchmark_values
        ] if result.benchmark_values else []

        # 输出回测结果到 stdout（JSON 格式），字段名对齐 TypeScript BacktestResult 接口
        output = {
            "type": "result",
            "data": {
                "totalReturn": result.total_return,
                "annualizedReturn": result.annual_return,
                "maxDrawdown": result.max_drawdown,
                "sharpeRatio": result.sharpe_ratio,
                "winRate": win_rate,
                "totalTrades": result.trade_count,
                "trades": result.trades,
                "equityCurve": equity_curve,
                "benchmarkReturn": result.benchmark_return,
                "alpha": result.alpha,
                "benchmarkCurve": benchmark_curve,
            }
        }
        print(json.dumps(output, ensure_ascii=False, default=str))
    except Exception as e:
        error_result = {
            "type": "result",
            "data": {"error": f"回测执行错误: {str(e)}"}
        }
        print(json.dumps(error_result, ensure_ascii=False))


def save_signal(strategy_dir: str, signal: dict) -> None:
    """保存信号到策略文件夹的 signals/ 子目录。

    Args:
        strategy_dir: 策略文件夹路径
        signal: 信号字典
    """
    signals_dir = os.path.join(strategy_dir, "signals")
    os.makedirs(signals_dir, exist_ok=True)

    date_str = datetime.now().strftime("%Y-%m-%d")
    signal_file = os.path.join(signals_dir, f"{date_str}.json")

    # 读取已有信号
    existing = []
    if os.path.exists(signal_file):
        try:
            with open(signal_file, "r", encoding="utf-8") as f:
                existing = json.load(f)
        except Exception:
            existing = []

    # 添加新信号
    signal["timestamp"] = datetime.now().isoformat()
    existing.append(signal)

    # 保存
    with open(signal_file, "w", encoding="utf-8") as f:
        json.dump(existing, f, ensure_ascii=False, indent=2)


def append_log(strategy_dir: str, message: str) -> None:
    """追加日志到策略运行日志文件。

    Args:
        strategy_dir: 策略文件夹路径
        message: 日志消息
    """
    log_file = os.path.join(strategy_dir, "run.log")
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{timestamp}] {message}\n"

    with open(log_file, "a", encoding="utf-8") as f:
        f.write(line)


def _get_trading_days(data_path: str) -> list:
    """从历史数据中提取交易日历。

    扫描 data_path/history/ 目录下的 CSV 文件，提取所有交易日期。
    仅加载 date 列以减少内存占用。

    Args:
        data_path: 数据根目录路径（含 history/ 子目录）

    Returns:
        排序后的交易日列表，格式 ['YYYY-MM-DD', ...]。
        data_path 无效时返回空列表。
    """
    if not data_path:
        return []
    history_dir = os.path.join(data_path, 'history')
    if not os.path.exists(history_dir):
        return []

    import marketdb
    db_path = marketdb.get_db_path(history_dir)
    if not os.path.exists(db_path):
        return []
    conn = marketdb.connect(db_path, init=False)
    try:
        return marketdb.get_all_trade_days(conn)
    finally:
        conn.close()


def main():
    """策略执行器主函数。"""
    parser = argparse.ArgumentParser(description="策略执行器")
    parser.add_argument("--strategy-dir", required=True, help="策略文件夹路径")
    parser.add_argument("--data-path", default="", help="数据根目录路径（含 history/, realtime/, account/）")
    parser.add_argument("--realtime-file", default="", help="实时数据 JSON 文件路径（兼容旧参数）")
    parser.add_argument("--account-file", default="", help="账户数据目录路径（兼容旧参数）")
    parser.add_argument("--mode", default="live", choices=["live", "backtest"], help="运行模式: live=实盘, backtest=回测")
    parser.add_argument("--start-date", default="", help="回测起始日期 YYYY-MM-DD")
    parser.add_argument("--end-date", default="", help="回测结束日期 YYYY-MM-DD")
    parser.add_argument("--initial-cash", type=float, default=1000000.0, help="回测初始资金（默认100万）")
    parser.add_argument("--benchmark", default="", help="基准指数代码")
    parser.add_argument("--slippage-type", default="price_related", help="滑点类型: fixed | price_related")
    parser.add_argument("--slippage-percent", type=float, default=0.00246, help="百分比滑点")
    parser.add_argument("--slippage-fixed", type=float, default=0.0, help="固定滑点")
    parser.add_argument("--open-commission", type=float, default=0.0003, help="买入佣金率")
    parser.add_argument("--close-commission", type=float, default=0.0003, help="卖出佣金率")
    parser.add_argument("--close-tax", type=float, default=0.001, help="卖出印花税率")
    parser.add_argument("--min-commission", type=float, default=5.0, help="最低佣金")
    args = parser.parse_args()

    # ===== 回测模式 =====
    if args.mode == "backtest":
        if not args.start_date or not args.end_date:
            error_result = {
                "type": "result",
                "data": {"error": "回测模式需要指定 --start-date 和 --end-date"}
            }
            print(json.dumps(error_result, ensure_ascii=False))
            return

        # 确定数据路径
        if not args.data_path:
            args.data_path = os.path.join(os.path.dirname(args.strategy_dir), '..', 'data')

        run_backtest(args)
        return

    # ===== 实盘模式 =====
    strategy_dir = args.strategy_dir

    # ===== 1. 确定数据路径 =====
    data_path = args.data_path
    if not data_path:
        # 从 account-file 回退推断 data_path
        if args.account_file:
            data_path = os.path.dirname(os.path.dirname(args.account_file))
        else:
            data_path = os.path.join(os.path.dirname(strategy_dir), '..', 'data')

    # ===== 2. 确定实时数据文件路径 =====
    realtime_file = args.realtime_file
    if not realtime_file:
        realtime_file = os.path.join(data_path, 'realtime', 'realtime_cache.json')

    # ===== 3. 确定账户目录路径 =====
    account_dir = args.account_file
    if not account_dir:
        account_dir = os.path.join(data_path, 'account')

    # ===== 4. 注入 fmdata 配置 =====
    import fmdata
    fmdata._init(data_path=data_path, strategy_dir=strategy_dir)

    # ===== 5. 设置 g 对象持久化路径并加载 =====
    from fmdata.global_state import g
    state_file = os.path.join(strategy_dir, 'state.json')
    g.set_state_file(state_file)
    g.load()

    # ===== 6. 加载数据 =====
    realtime_data = load_realtime_data(realtime_file)
    account_info = load_account_data(account_dir)

    # ===== 7. 构建 Context =====
    from fmdata.context import build
    ctx = build(account_dir=account_dir, realtime_data=realtime_data)

    # ===== 8. 加载策略 =====
    try:
        strategy_module = load_strategy(strategy_dir)
    except Exception as e:
        error_result = {
            "type": "result",
            "data": {"error": f"加载策略失败: {str(e)}"}
        }
        print(json.dumps(error_result, ensure_ascii=False))
        return

    # ===== 9. 检测策略类型并执行 =====
    strategy_type = detect_strategy_type(strategy_module)

    # 记录执行开始时间
    import time as _time
    exec_start = _time.monotonic()

    def _make_result(data, strategy_type_info: str = "") -> dict:
        """构建包含执行元信息的结果输出。"""
        elapsed_ms = round((_time.monotonic() - exec_start) * 1000, 1)
        return {
            "type": "result",
            "data": data,
            "meta": {
                "strategy_type": strategy_type_info or strategy_type,
                "elapsed_ms": elapsed_ms,
                "timestamp": datetime.now().isoformat(),
                "data_path": data_path,
            }
        }

    try:
        if strategy_type == "scheduler":
            # ---- 聚宽风格策略 ----
            from fmdata.scheduler import (
                get_schedules, clear_schedules,
                save_schedules, load_schedules,
                should_trigger_live,
            )
            from fmdata.order import clear_signals

            schedules_file = os.path.join(strategy_dir, 'schedules.json')

            if not g.is_initialized():
                clear_schedules()
                if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
                    strategy_module.initialize(ctx)
                g.set_initialized(True)
                save_schedules(schedules_file)
                g.save()
            else:
                clear_schedules()
                if not load_schedules(schedules_file, strategy_module):
                    if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
                        strategy_module.initialize(ctx)
                    save_schedules(schedules_file)

            clear_signals()

            # 获取交易日历
            trading_days = _get_trading_days(data_path) if data_path else None

            # 时间匹配触发回调
            now = datetime.now()
            triggered_any = False
            for schedule in get_schedules():
                if should_trigger_live(schedule, now, trading_days):
                    last_trigger_key = f'_last_trigger_{schedule.func.__name__}_{schedule.time}'
                    last_trigger = getattr(g, last_trigger_key, '')
                    today_time_key = now.strftime('%Y-%m-%d_%H:%M')
                    if last_trigger == today_time_key:
                        continue
                    try:
                        schedule.func(ctx)
                        triggered_any = True
                        setattr(g, last_trigger_key, today_time_key)
                    except Exception as e:
                        append_log(strategy_dir, f"回调 {schedule.func.__name__} 执行错误: {e}")

            # 调用 handle_data（如果策略实现了）
            if hasattr(strategy_module, 'handle_data') and callable(strategy_module.handle_data):
                try:
                    import fmdata.data as _data_module
                    strategy_module.handle_data(ctx, _data_module)
                    triggered_any = True
                except Exception as e:
                    append_log(strategy_dir, f"handle_data 执行错误: {e}")

            if triggered_any:
                g.save()

            # 收集信号
            from fmdata.order import get_signals
            signals = get_signals()

            for signal in signals:
                save_signal(strategy_dir, signal)

            if signals:
                append_log(strategy_dir, f"策略产生 {len(signals)} 个信号")
                result = _make_result(signals, "scheduler")
            else:
                append_log(strategy_dir, "策略执行完成，无信号")
                result = _make_result(None, "scheduler")
            print(json.dumps(result, ensure_ascii=False, default=str))

        elif strategy_type == "old":
            # ---- 旧策略（兼容接口） ----
            signal = run_old_strategy(strategy_module, realtime_data, account_info)

            # 持久化 g 对象（旧策略也可能通过 fmdata import 使用了 g）
            g.save()

            if signal is not None and isinstance(signal, dict):
                # 旧策略返回单个信号，包装为列表格式
                signal_data = {
                    "action": signal.get("action", ""),
                    "symbol": signal.get("symbol", ""),
                    "price": float(signal.get("price", 0)),
                    "quantity": int(signal.get("quantity", 0)),
                    "reason": signal.get("reason", ""),
                }

                # 保存信号
                save_signal(strategy_dir, signal_data)

                # 追加日志
                append_log(strategy_dir, f"信号: {signal_data['action']} {signal_data['symbol']} @ {signal_data['price']} x{signal_data['quantity']}")

                # 输出结果（兼容旧格式，同时支持新的多信号格式）
                result = _make_result(signal_data, "old")
                print(json.dumps(result, ensure_ascii=False, default=str))
            else:
                append_log(strategy_dir, "策略执行完成，无信号")
                result = _make_result(None, "old")
                print(json.dumps(result, ensure_ascii=False, default=str))

        else:
            # ---- 无法识别策略类型 ----
            error_msg = f"策略既没有 handle_data() 也没有 update() 函数: {strategy_dir}"
            append_log(strategy_dir, error_msg)
            result = _make_result({"error": error_msg}, "unknown")
            print(json.dumps(result, ensure_ascii=False, default=str))

    except Exception as e:
        error_msg = f"策略执行错误: {str(e)}"
        append_log(strategy_dir, error_msg)

        # 尝试保存 g 对象（即使出错也保存，防止状态丢失）
        try:
            g.save()
        except Exception:
            pass

        error_result = _make_result({"error": error_msg}, strategy_type)
        print(json.dumps(error_result, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
