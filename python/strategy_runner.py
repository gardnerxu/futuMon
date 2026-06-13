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

    # 将 fmdata 包路径加入 sys.path，确保策略可以 from fmdata import *
    python_dir = os.path.dirname(os.path.abspath(__file__))
    if python_dir not in sys.path:
        sys.path.insert(0, python_dir)

    spec.loader.exec_module(module)
    return module


def detect_strategy_type(module) -> str:
    """检测策略类型。

    Args:
        module: 已加载的策略模块

    Returns:
        "scheduler" - 聚宽风格策略（有 initialize 且使用了 run_daily/run_weekly）
        "new" - 新策略（有 handle_data）
        "old" - 旧策略（有 update）
        "unknown" - 无法识别
    """
    has_handle_data = hasattr(module, 'handle_data') and callable(module.handle_data)
    has_initialize = hasattr(module, 'initialize') and callable(module.initialize)
    has_update = hasattr(module, 'update') and callable(module.update)

    # 聚宽风格：有 initialize 且没有 handle_data
    # （回测模式下 scheduler 策略不需要 handle_data）
    if has_initialize and not has_handle_data:
        return "scheduler"

    if has_handle_data:
        return "new"
    elif has_update:
        return "old"
    else:
        return "unknown"


def run_new_strategy(module, ctx, g) -> None:
    """执行新策略接口（fmdata 接口）。

    流程：若 g 未初始化 → 调用 initialize(context) → 调用 handle_data(context, data)

    Args:
        module: 策略模块
        ctx: fmdata.context.Context 对象
        g: fmdata.global_state.g 对象
    """
    from fmdata.order import clear_signals
    from fmdata.data import get_price, get_all_securities, get_extras, history

    # 首次运行时调用 initialize
    if not g.is_initialized() and hasattr(module, 'initialize') and callable(module.initialize):
        module.initialize(ctx)
        g.set_initialized(True)

    # 清空上一次的信号
    clear_signals()

    # 调用 handle_data，传入 context 和 data 模块引用
    # data 参数为 fmdata.data 模块本身，策略可通过 data.get_price() 等方式调用
    # 但通常策略通过 from fmdata import * 直接使用全局函数
    import fmdata.data as data_module
    module.handle_data(ctx, data_module)


def run_old_strategy(module, realtime_data: dict, account_info: dict):
    """执行旧策略接口（兼容模式）。

    直接调用 update(realtime_data, account_info)，返回信号。

    Args:
        module: 策略模块
        realtime_data: 实时行情数据
        account_info: 账户信息

    Returns:
        旧策略返回的信号（dict 或 None）
    """
    return module.update(realtime_data, account_info)


def run_backtest(args) -> None:
    """执行回测模式。

    Args:
        args: 命令行参数对象
    """
    from fmdata.backtest import BacktestEngine

    engine = BacktestEngine(
        data_path=args.data_path,
        strategy_dir=args.strategy_dir,
        start_date=args.start_date,
        end_date=args.end_date,
        initial_cash=args.initial_cash,
    )

    try:
        result = engine.run()
        # 输出回测结果到 stdout（JSON 格式）
        output = {
            "type": "backtest_result",
            "data": {
                "start_date": result.start_date,
                "end_date": result.end_date,
                "initial_cash": result.initial_cash,
                "final_value": result.final_value,
                "total_return": result.total_return,
                "annual_return": result.annual_return,
                "max_drawdown": result.max_drawdown,
                "sharpe_ratio": result.sharpe_ratio,
                "trade_count": result.trade_count,
                "trades": result.trades,
                "daily_values": result.daily_values,
            }
        }
        print(json.dumps(output, ensure_ascii=False, default=str))
    except Exception as e:
        error_result = {
            "type": "backtest_result",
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
    all_dates = set()
    for filename in os.listdir(history_dir):
        if not filename.endswith('.csv'):
            continue
        try:
            import pandas as pd
            df = pd.read_csv(
                os.path.join(history_dir, filename),
                usecols=['date'],
                encoding='utf-8',
            )
            for date_val in df['date'].dropna().unique():
                all_dates.add(str(date_val).split(' ')[0])
        except Exception:
            continue
    return sorted(all_dates)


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
    args = parser.parse_args()

    # ===== 回测模式 =====
    if args.mode == "backtest":
        if not args.start_date or not args.end_date:
            error_result = {
                "type": "backtest_result",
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

    try:
        if strategy_type == "scheduler":
            # ---- 聚宽风格策略（有 initialize，无 handle_data） ----
            # 实时模式下：通过 save_schedules/load_schedules 在 tick 间持久化调度元数据，
            # 用 should_trigger_live 做精确时间匹配，防止同一回调同一天重复触发
            from fmdata.scheduler import (
                get_schedules, clear_schedules,
                save_schedules, load_schedules,
                should_trigger_live,
            )
            from fmdata.order import clear_signals

            schedules_file = os.path.join(strategy_dir, 'schedules.json')

            if not g.is_initialized():
                # 首次运行：调用 initialize 注册回调
                clear_schedules()
                if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
                    strategy_module.initialize(ctx)
                g.set_initialized(True)
                # 持久化调度元数据
                save_schedules(schedules_file)
                g.save()
            else:
                # 后续运行：从 JSON 恢复调度
                clear_schedules()
                if not load_schedules(schedules_file, strategy_module):
                    # 回退：重新调用 initialize
                    if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
                        strategy_module.initialize(ctx)
                    save_schedules(schedules_file)

            clear_signals()

            # 获取交易日历（用于 monthly 匹配）
            trading_days = _get_trading_days(data_path) if data_path else None

            # 时间匹配：只触发当前时间匹配的回调
            now = datetime.now()
            triggered_any = False
            for schedule in get_schedules():
                if should_trigger_live(schedule, now, trading_days):
                    # 防止同一天同一回调重复触发
                    last_trigger_key = f'_last_trigger_{schedule.func.__name__}_{schedule.time}'
                    last_trigger = getattr(g, last_trigger_key, '')
                    today_time_key = now.strftime('%Y-%m-%d_%H:%M')
                    if last_trigger == today_time_key:
                        continue  # 今天这个时间已经触发过
                    try:
                        schedule.func(ctx)
                        triggered_any = True
                        setattr(g, last_trigger_key, today_time_key)
                    except Exception as e:
                        append_log(strategy_dir, f"回调 {schedule.func.__name__} 执行错误: {e}")

            if triggered_any:
                g.save()

            # 收集信号
            from fmdata.order import get_signals
            signals = get_signals()

            for signal in signals:
                save_signal(strategy_dir, signal)

            if signals:
                append_log(strategy_dir, f"策略产生 {len(signals)} 个信号")
                result = {
                    "type": "result",
                    "data": signals
                }
            else:
                append_log(strategy_dir, "策略执行完成，无信号")
                result = {
                    "type": "result",
                    "data": None
                }
            print(json.dumps(result, ensure_ascii=False))

        elif strategy_type == "new":
            # ---- 新策略（fmdata 接口） ----
            run_new_strategy(strategy_module, ctx, g)

            # 收集 order_target_value 产生的信号
            from fmdata.order import get_signals
            signals = get_signals()

            # 持久化 g 对象
            g.save()

            # 保存信号到文件
            for signal in signals:
                save_signal(strategy_dir, signal)

            # 输出结果
            if signals:
                append_log(strategy_dir, f"新策略产生 {len(signals)} 个信号")
                result = {
                    "type": "result",
                    "data": signals
                }
            else:
                append_log(strategy_dir, "新策略执行完成，无信号")
                result = {
                    "type": "result",
                    "data": None
                }
            print(json.dumps(result, ensure_ascii=False))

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
                result = {
                    "type": "result",
                    "data": signal_data
                }
                print(json.dumps(result, ensure_ascii=False))
            else:
                append_log(strategy_dir, "策略执行完成，无信号")
                result = {
                    "type": "result",
                    "data": None
                }
                print(json.dumps(result, ensure_ascii=False))

        else:
            # ---- 无法识别策略类型 ----
            error_msg = f"策略既没有 handle_data() 也没有 update() 函数: {strategy_dir}"
            append_log(strategy_dir, error_msg)
            result = {
                "type": "result",
                "data": {"error": error_msg}
            }
            print(json.dumps(result, ensure_ascii=False))

    except Exception as e:
        error_msg = f"策略执行错误: {str(e)}"
        append_log(strategy_dir, error_msg)

        # 尝试保存 g 对象（即使出错也保存，防止状态丢失）
        try:
            g.save()
        except Exception:
            pass

        error_result = {
            "type": "result",
            "data": {"error": error_msg}
        }
        print(json.dumps(error_result, ensure_ascii=False))


if __name__ == "__main__":
    main()
