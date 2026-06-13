"""fmdata 下单模块

提供 order_target_value() 模拟下单函数，
策略调用后信号记录在内部列表，由 strategy_runner 收集输出。

支持两种模式：
1. 实盘模式（默认）：仅记录信号
2. 回测模式：记录信号 + 通知 BacktestEngine 执行模拟成交

信号格式：
    {
        "action": "buy" | "sell",
        "symbol": "000001.SZ",
        "target_value": 10000.0,
        "current_value": 5000.0,
        "delta_value": 5000.0,
        "reason": ""
    }
"""

import json
import os
from typing import Dict, List, Optional

from fmdata.config import get_account_dir
from fmdata.utils import safe_float


# 模块级信号列表
_signals: List[dict] = []

# 回测模式状态
_backtest_mode: bool = False
_backtest_engine = None  # BacktestEngine 引用
_backtest_orders: List[dict] = []  # 回测模式下的待处理订单


def order_target_value(security: str, value: float, reason: str = '') -> dict:
    """按目标市值下单（模拟）。

    计算目标市值与当前持仓市值的差额，记录买入或卖出信号。
    - 实盘模式：信号仅记录到内部列表，不执行真实交易
    - 回测模式：信号记录到内部列表，同时添加到回测订单列表

    Args:
        security: 股票代码，如 "000001.SZ"
        value: 目标持仓市值（元）
        reason: 可选备注信息

    Returns:
        信号字典，包含 action, symbol, target_value, current_value, delta_value
    """
    # 获取当前持仓市值
    if _backtest_mode and _backtest_engine is not None:
        current_value = _get_backtest_position_value(security)
    else:
        current_value = _get_current_position_value(security)

    # 计算差额
    delta = value - current_value

    # 判断买卖方向
    action = 'buy' if value > current_value else 'sell'

    # 当目标值等于当前值时，不产生信号
    if abs(delta) < 0.01:
        return {
            'action': 'hold',
            'symbol': security,
            'target_value': value,
            'current_value': current_value,
            'delta_value': 0.0,
            'reason': reason or '目标市值与当前持仓一致',
        }

    signal = {
        'action': action,
        'symbol': security,
        'target_value': round(value, 2),
        'current_value': round(current_value, 2),
        'delta_value': round(abs(delta), 2),
        'reason': reason,
    }

    _signals.append(signal)

    # 回测模式下，添加到回测订单列表
    if _backtest_mode:
        _backtest_orders.append({
            'action': action,
            'symbol': security,
            'target_value': value,
            'current_value': current_value,
            'delta_value': abs(delta),
            'reason': reason,
        })

    return signal


def get_signals() -> List[dict]:
    """获取所有已记录的信号列表。

    Returns:
        信号字典列表
    """
    return list(_signals)


def clear_signals() -> None:
    """清空已记录的信号列表。每次策略执行前调用。"""
    _signals.clear()


def set_backtest_mode(engine) -> None:
    """设置回测模式。

    Args:
        engine: BacktestEngine 实例引用
    """
    global _backtest_mode, _backtest_engine
    _backtest_mode = True
    _backtest_engine = engine


def clear_backtest_mode() -> None:
    """清除回测模式。"""
    global _backtest_mode, _backtest_engine
    _backtest_mode = False
    _backtest_engine = None


def is_backtest_mode() -> bool:
    """检查是否处于回测模式。

    Returns:
        是否回测模式
    """
    return _backtest_mode


def get_backtest_orders() -> List[dict]:
    """获取回测模式下的待处理订单列表。

    Returns:
        订单字典列表
    """
    return list(_backtest_orders)


def clear_backtest_orders() -> None:
    """清空回测模式下的待处理订单列表。"""
    _backtest_orders.clear()


def _get_backtest_position_value(security: str) -> float:
    """获取回测模式下指定股票的持仓市值。

    从 BacktestEngine 的虚拟账户中读取持仓信息。

    Args:
        security: 股票代码

    Returns:
        当前持仓市值（元），未持仓时返回 0.0
    """
    if _backtest_engine is None or _backtest_engine._context is None:
        return 0.0

    positions = _backtest_engine._context.portfolio.positions
    pos = positions.get(security)
    if pos is None or pos.quantity == 0:
        return 0.0

    return pos.quantity * pos.price


def _get_current_position_value(security: str) -> float:
    """获取指定股票的当前持仓市值（实盘模式）。

    从账户 positions.json 读取持仓信息，结合实时行情计算市值。

    Args:
        security: 股票代码

    Returns:
        当前持仓市值（元），未持仓时返回 0.0
    """
    try:
        account_dir = get_account_dir()
        positions_file = os.path.join(account_dir, 'positions.json')

        if not os.path.exists(positions_file):
            return 0.0

        with open(positions_file, 'r', encoding='utf-8') as f:
            positions = json.load(f)

        if not isinstance(positions, list):
            return 0.0

        for pos in positions:
            if pos.get('symbol') == security:
                # 优先使用 marketValue
                market_value = safe_float(pos.get('marketValue', 0))
                if market_value > 0:
                    return market_value

                # 回退：quantity * currentPrice
                quantity = int(pos.get('quantity', 0))
                current_price = safe_float(pos.get('currentPrice', 0))
                return quantity * current_price

    except (json.JSONDecodeError, OSError):
        pass

    return 0.0
