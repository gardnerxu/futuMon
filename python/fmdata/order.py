"""fmdata 下单模块

提供完全兼容聚宽的下单 API：
    - order(security, amount): 按数量下单
    - order_value(security, value): 按金额下单
    - order_target(security, amount): 目标数量下单
    - order_target_value(security, value): 目标市值下单
    - cancel_order(order): 撤单
    - get_open_orders(): 获取未成交订单
    - get_orders(): 获取所有订单

聚宽用法示例:
    order('000001.XSHE', 100)         # 买入100股
    order('000001.XSHE', -100)        # 卖出100股
    order_value('000001.XSHE', 10000) # 买入1万元
    order_target('000001.XSHE', 500)  # 调仓到500股
    order_target_value('000001.XSHE', 50000)  # 调仓到5万市值

两种运行模式：
    1. 实盘模式：记录信号供前端展示
    2. 回测模式：记录信号 + 通知引擎模拟成交
"""

import json
import os
from typing import List, Optional

from fmdata.config import get_account_dir
from fmdata.utils import safe_float, jq_code_to_local


# ── 模块级状态 ──────────────────────────────────────────────

_signals: List[dict] = []
_orders: List[dict] = []  # 所有已提交订单
_open_orders: dict = {}   # 未成交订单 {order_id: order_dict}
_order_counter: int = 0

# 回测模式
_backtest_mode: bool = False
_backtest_engine = None
_backtest_orders: List[dict] = []


# ── 聚宽兼容下单 API ──────────────────────────────────────────

def order(security: str, amount: int, style=None, side: str = 'long',
          pindex: int = 0, close_today: bool = False,
          reason: str = '') -> Optional[dict]:
    """按数量下单 — 兼容聚宽 order。

    聚宽用法:
        order('000001.XSHE', 100)   # 买入100股
        order('000001.XSHE', -100)  # 卖出100股

    Args:
        security: 股票代码（支持聚宽和本地格式）
        amount: 下单数量，正数买入，负数卖出
        style: 订单类型（MarketOrderStyle/LimitOrderStyle，暂只支持市价）
        side: 多空方向
        pindex: 子账户索引
        close_today: 是否平今

    Returns:
        Order 对象（dict），失败返回 None
    """
    local_code = jq_code_to_local(security)

    if amount == 0:
        return None

    action = 'buy' if amount > 0 else 'sell'
    abs_amount = abs(amount)

    order_info = _create_order(local_code, action, quantity=abs_amount)
    _signals.append(order_info)

    if _backtest_mode:
        _backtest_orders.append({
            'action': action,
            'symbol': local_code,
            'quantity': abs_amount,
            'target_value': None,
            'reason': reason,
        })

    return order_info


def order_value(security: str, value: float, style=None, side: str = 'long',
                pindex: int = 0, close_today: bool = False,
                reason: str = '') -> Optional[dict]:
    """按金额下单 — 兼容聚宽 order_value。

    聚宽用法:
        order_value('000001.XSHE', 10000)   # 买入1万元
        order_value('000001.XSHE', -10000)  # 卖出1万元

    Args:
        security: 股票代码
        value: 金额（元），正数买入，负数卖出

    Returns:
        Order 对象（dict）
    """
    local_code = jq_code_to_local(security)

    if abs(value) < 0.01:
        return None

    action = 'buy' if value > 0 else 'sell'

    order_info = _create_order(local_code, action, value=abs(value))
    _signals.append(order_info)

    if _backtest_mode:
        _backtest_orders.append({
            'action': action,
            'symbol': local_code,
            'quantity': None,
            'target_value': abs(value),
            'reason': reason,
        })

    return order_info


def order_target(security: str, amount: int, style=None, side: str = 'long',
                 pindex: int = 0, close_today: bool = False,
                 reason: str = '') -> Optional[dict]:
    """目标持仓数量下单 — 兼容聚宽 order_target。

    聚宽用法:
        order_target('000001.XSHE', 500)  # 调仓到500股
        order_target('000001.XSHE', 0)    # 清仓

    Args:
        security: 股票代码
        amount: 目标持仓数量

    Returns:
        Order 对象（dict）
    """
    local_code = jq_code_to_local(security)

    if _backtest_mode:
        current_qty = _get_backtest_position_qty(local_code)
    else:
        current_qty = _get_current_position_qty(local_code)

    delta = amount - current_qty
    if delta == 0:
        return None

    action = 'buy' if delta > 0 else 'sell'
    abs_delta = abs(delta)

    order_info = _create_order(local_code, action, quantity=abs_delta)
    _signals.append(order_info)

    if _backtest_mode:
        # 使用 target 模式，让引擎直接按目标数量处理
        _backtest_orders.append({
            'action': action,
            'symbol': local_code,
            'quantity': amount,  # 这里传目标数量
            'target_value': None,
            'reason': reason,
            'is_target': True,  # 标记为目标数量模式
        })

    return order_info


def order_target_value(security: str, value: float, style=None, side: str = 'long',
                       pindex: int = 0, close_today: bool = False,
                       reason: str = '') -> Optional[dict]:
    """目标市值下单 — 兼容聚宽 order_target_value。

    聚宽用法:
        order_target_value('000001.XSHE', 50000)  # 调仓到5万市值
        order_target_value('000001.XSHE', 0)      # 清仓

    Args:
        security: 股票代码
        value: 目标持仓市值（元）

    Returns:
        Order 对象（dict）
    """
    local_code = jq_code_to_local(security)

    if _backtest_mode and _backtest_engine is not None:
        current_value = _get_backtest_position_value(local_code)
    else:
        current_value = _get_current_position_value(local_code)

    delta = value - current_value
    if abs(delta) < 0.01:
        return None

    action = 'buy' if delta > 0 else 'sell'

    order_info = _create_order(local_code, action, target_value=value)
    order_info['target_value'] = round(value, 2)
    order_info['current_value'] = round(current_value, 2)
    order_info['delta_value'] = round(abs(delta), 2)
    _signals.append(order_info)

    if _backtest_mode:
        _backtest_orders.append({
            'action': action,
            'symbol': local_code,
            'quantity': None,
            'target_value': value,
            'current_value': current_value,
            'delta_value': abs(delta),
            'reason': reason,
        })

    return order_info


def cancel_order(order_or_id) -> None:
    """撤单 — 兼容聚宽 cancel_order。

    聚宽用法:
        cancel_order(order)

    Args:
        order_or_id: Order 对象或订单 ID
    """
    if isinstance(order_or_id, dict):
        order_id = order_or_id.get('order_id', '')
    else:
        order_id = str(order_or_id)

    if order_id in _open_orders:
        del _open_orders[order_id]


def get_open_orders() -> dict:
    """获取未成交订单 — 兼容聚宽 get_open_orders。

    Returns:
        {order_id: order_dict}
    """
    return dict(_open_orders)


def get_orders(order_id: Optional[str] = None, security: Optional[str] = None) -> dict:
    """获取所有订单 — 兼容聚宽 get_orders。

    Args:
        order_id: 按订单 ID 过滤
        security: 按证券代码过滤

    Returns:
        {order_id: order_dict}
    """
    result = {}
    for o in _orders:
        oid = o.get('order_id', '')
        if order_id and oid != order_id:
            continue
        if security:
            local = jq_code_to_local(security)
            if o.get('symbol') != local:
                continue
        result[oid] = o
    return result


# ── 信号/订单管理 ──────────────────────────────────────────

def get_signals() -> List[dict]:
    """获取所有已记录的信号列表。"""
    return list(_signals)


def clear_signals() -> None:
    """清空信号列表。"""
    _signals.clear()


# ── 回测模式管理 ──────────────────────────────────────────

def set_backtest_mode(engine) -> None:
    """设置回测模式。"""
    global _backtest_mode, _backtest_engine
    _backtest_mode = True
    _backtest_engine = engine


def clear_backtest_mode() -> None:
    """清除回测模式。"""
    global _backtest_mode, _backtest_engine
    _backtest_mode = False
    _backtest_engine = None


def is_backtest_mode() -> bool:
    """检查是否处于回测模式。"""
    return _backtest_mode


def get_backtest_orders() -> List[dict]:
    """获取回测待处理订单。"""
    return list(_backtest_orders)


def clear_backtest_orders() -> None:
    """清空回测待处理订单。"""
    _backtest_orders.clear()


# ── 内部辅助 ──────────────────────────────────────────────

def _create_order(security: str, action: str, quantity: int = 0,
                  value: float = 0.0, target_value: float = 0.0) -> dict:
    """创建订单对象。"""
    global _order_counter
    _order_counter += 1
    order_id = f'order_{_order_counter}'

    order_info = {
        'order_id': order_id,
        'action': action,
        'symbol': security,
        'quantity': quantity,
        'value': round(value, 2),
        'status': 'open',
    }

    _orders.append(order_info)
    return order_info


def _get_backtest_position_qty(security: str) -> int:
    """获取回测持仓数量。"""
    if _backtest_engine is None or _backtest_engine._context is None:
        return 0
    pos = _backtest_engine._context.portfolio.positions.get(security)
    return pos.total_amount if pos else 0


def _get_backtest_position_value(security: str) -> float:
    """获取回测持仓市值。"""
    if _backtest_engine is None or _backtest_engine._context is None:
        return 0.0
    pos = _backtest_engine._context.portfolio.positions.get(security)
    if pos is None or pos.total_amount == 0:
        return 0.0
    return pos.total_amount * pos.price


def _get_current_position_qty(security: str) -> int:
    """获取实盘持仓数量。"""
    try:
        account_dir = get_account_dir()
        positions_file = os.path.join(account_dir, 'positions.json')
        if not os.path.exists(positions_file):
            return 0
        with open(positions_file, 'r', encoding='utf-8') as f:
            positions = json.load(f)
        if not isinstance(positions, list):
            return 0
        for pos in positions:
            if pos.get('symbol') == security:
                return int(pos.get('quantity', 0))
    except (json.JSONDecodeError, OSError):
        pass
    return 0


def _get_current_position_value(security: str) -> float:
    """获取实盘持仓市值。"""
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
                market_value = safe_float(pos.get('marketValue', 0))
                if market_value > 0:
                    return market_value
                quantity = int(pos.get('quantity', 0))
                price = safe_float(pos.get('currentPrice', 0))
                return quantity * price
    except (json.JSONDecodeError, OSError):
        pass
    return 0.0
