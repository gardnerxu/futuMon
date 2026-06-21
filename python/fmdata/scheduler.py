"""fmdata 定时调度模块

提供 JoinQuant 风格的定时回调注册 API：
    - run_daily: 注册每日回调
    - run_weekly: 注册每周回调
    - run_monthly: 注册每月回调
    - clear_schedules: 清空所有调度
    - get_schedules: 获取当前所有调度项
    - save_schedules: 将调度元数据持久化到 JSON 文件
    - load_schedules: 从 JSON 文件恢复调度项
    - should_trigger_live: 实时模式时间匹配判断

策略在 initialize() 中调用注册函数，BacktestEngine 在回测时
遍历交易日，在匹配的时间点触发回调。实时模式下通过
save_schedules/load_schedules 在 tick 之间持久化调度元数据，
通过 should_trigger_live 进行精确的时间匹配判断。
"""

import json
import os
from dataclasses import dataclass, field
from datetime import datetime
from typing import Callable, List, Optional


@dataclass
class ScheduleItem:
    """调度项数据结构。

    Attributes:
        func: 回调函数，签名为 func(context)
        freq: 频率，'daily' | 'weekly' | 'monthly'
        time: 触发时间，格式 'HH:MM'（如 '14:50'）
        weekday: 周几（weekly 时有效），0=周一, 4=周五（Python datetime.weekday()）
        tradingday: 第几个交易日（monthly 时有效），1=第一个, -1=最后一个
        reference_security: 参考标的（保留接口，暂不实现）
    """
    func: Callable = None
    freq: str = 'daily'
    time: str = '09:30'
    weekday: Optional[int] = None
    tradingday: Optional[int] = None
    reference_security: Optional[str] = None


# 模块级调度列表
_schedules: List[ScheduleItem] = []


def run_daily(func: Callable, time: str = '09:30', reference_security: Optional[str] = None) -> None:
    """注册每日回调。

    Args:
        func: 回调函数，签名为 func(context)
        time: 触发时间，'HH:MM' 或 'open'/'close'/'after_close'/'every_bar'
        reference_security: 参考标的
    """
    time_map = {'open': '09:30', 'close': '14:55', 'after_close': '15:05', 'every_bar': '09:30'}
    actual_time = time_map.get(time, time)

    item = ScheduleItem(
        func=func,
        freq='daily',
        time=actual_time,
        reference_security=reference_security,
    )
    _schedules.append(item)


def run_weekly(func: Callable, weekday: int, time: str = '09:30', reference_security: Optional[str] = None) -> None:
    """注册每周回调。

    兼容聚宽: weekday 表示每周第 N 个交易日（不是周几！）
        weekday=1: 每周第1个交易日（通常周一，遇节假日顺延）
        weekday=5: 每周最后一个交易日（通常周五）

    Args:
        func: 回调函数，签名为 func(context)
        weekday: 每周第几个交易日，1-5
        time: 触发时间，'HH:MM' 或 'open'/'close'/'after_close'/'every_bar'
        reference_security: 参考标的
    """
    # 聚宽时间别名转换
    time_map = {'open': '09:30', 'close': '14:55', 'after_close': '15:05', 'every_bar': '09:30'}
    actual_time = time_map.get(time, time)

    item = ScheduleItem(
        func=func,
        freq='weekly',
        time=actual_time,
        weekday=weekday,  # 存原始值：每周第N个交易日
        reference_security=reference_security,
    )
    _schedules.append(item)


def run_monthly(func: Callable, tradingday: int, time: str = '09:30', reference_security: Optional[str] = None) -> None:
    """注册每月回调。

    回测时，在每月第 N 个交易日到达指定时间时触发。

    Args:
        func: 回调函数，签名为 func(context)
        tradingday: 第几个交易日，1=第一个，-1=最后一个
        time: 触发时间，格式 'HH:MM'
        reference_security: 参考标的（暂不实现，保留接口）
    """
    item = ScheduleItem(
        func=func,
        freq='monthly',
        time=time,
        tradingday=tradingday,
        reference_security=reference_security,
    )
    _schedules.append(item)


def clear_schedules() -> None:
    """清空所有调度项。

    每次 initialize() 调用前由引擎调用，避免重复注册。
    """
    _schedules.clear()


def get_schedules() -> List[ScheduleItem]:
    """获取当前所有调度项。

    Returns:
        调度项列表
    """
    return list(_schedules)


def save_schedules(filepath: str) -> None:
    """将调度元数据序列化到 JSON 文件。

    函数引用无法序列化，只存储函数名。后续通过 load_schedules
    用 getattr(module, func_name) 重新查找函数并注册。

    Args:
        filepath: JSON 文件路径（如策略目录下的 schedules.json）
    """
    items = []
    for s in _schedules:
        items.append({
            'func_name': s.func.__name__ if s.func else '',
            'freq': s.freq,
            'time': s.time,
            'weekday': s.weekday,
            'tradingday': s.tradingday,
            'reference_security': s.reference_security,
        })
    try:
        with open(filepath, 'w', encoding='utf-8') as f:
            json.dump(items, f, ensure_ascii=False, indent=2)
    except Exception as e:
        import warnings
        warnings.warn(f"保存调度元数据失败: {e}")


def load_schedules(filepath: str, module) -> bool:
    """从 JSON 文件恢复调度项。

    读取 save_schedules 保存的调度元数据，用 getattr(module, func_name, None)
    查找函数引用并重新注册到 _schedules。

    Args:
        filepath: JSON 文件路径
        module: 策略模块对象，用于查找回调函数

    Returns:
        True 表示成功恢复至少一个调度项，False 表示文件不存在、解析失败或无有效调度
    """
    if not os.path.exists(filepath):
        return False

    try:
        with open(filepath, 'r', encoding='utf-8') as f:
            items = json.load(f)
    except Exception:
        return False

    if not isinstance(items, list) or len(items) == 0:
        return False

    restored_count = 0
    for item in items:
        func_name = item.get('func_name', '')
        func = getattr(module, func_name, None) if func_name else None
        if func is None or not callable(func):
            continue

        schedule = ScheduleItem(
            func=func,
            freq=item.get('freq', 'daily'),
            time=item.get('time', '09:30'),
            weekday=item.get('weekday'),
            tradingday=item.get('tradingday'),
            reference_security=item.get('reference_security'),
        )
        _schedules.append(schedule)
        restored_count += 1

    return restored_count > 0


def should_trigger_live(schedule: ScheduleItem, now: datetime, trading_days: Optional[list] = None) -> bool:
    """实时模式时间匹配判断。

    根据 schedule 的频率和时间配置，判断当前时刻是否应该触发回调。
    时间匹配允许 ±1 分钟容差（因为 Electron 调度器每60秒调用一次）。

    Args:
        schedule: 调度项
        now: 当前时间（datetime 对象）
        trading_days: 交易日列表，格式 ['YYYY-MM-DD', ...]，用于 monthly 匹配。
            为 None 时回退到简单的工作日计算。

    Returns:
        True 表示当前时刻应触发该调度回调
    """
    # ---- 时间匹配 ----
    # 解析 schedule.time，允许 ±1 分钟容差
    try:
        parts = schedule.time.split(':')
        target_hour = int(parts[0])
        target_minute = int(parts[1])
    except (ValueError, IndexError):
        return False

    now_hour = now.hour
    now_minute = now.minute

    # 计算当前时间与目标时间的分钟差
    now_total = now_hour * 60 + now_minute
    target_total = target_hour * 60 + target_minute
    minute_diff = abs(now_total - target_total)

    # 允许 ±1 分钟容差
    if minute_diff > 1:
        return False

    # ---- 频率匹配 ----
    if schedule.freq == 'daily':
        # daily: 只检查时间匹配
        return True

    elif schedule.freq == 'weekly':
        # weekly: 时间匹配 + 星期匹配
        if schedule.weekday is None:
            return True
        return now.weekday() == schedule.weekday

    elif schedule.freq == 'monthly':
        # monthly: 时间匹配 + 交易日匹配
        if schedule.tradingday is None:
            return True

        today_str = now.strftime('%Y-%m-%d')

        if trading_days is not None and len(trading_days) > 0:
            # 筛选当月的交易日
            current_month_prefix = now.strftime('%Y-%m')
            month_trading_days = [d for d in trading_days if d.startswith(current_month_prefix)]

            if today_str not in month_trading_days:
                return False

            sorted_days = sorted(month_trading_days)
            tradingday = schedule.tradingday

            if tradingday > 0:
                # 正数：第 N 个交易日
                if tradingday > len(sorted_days):
                    return False
                return sorted_days[tradingday - 1] == today_str
            else:
                # 负数：倒数第 N 个交易日
                abs_day = abs(tradingday)
                if abs_day > len(sorted_days):
                    return False
                return sorted_days[-abs_day] == today_str
        else:
            # 回退：使用简单工作日计算
            # 统计当月至今天的工作日数
            import calendar
            first_day = now.replace(day=1)
            workday_count = 0
            is_workday = False
            for day in range(1, now.day + 1):
                check_date = now.replace(day=day)
                if check_date.weekday() < 5:  # 周一到周五
                    workday_count += 1
                    if day == now.day:
                        is_workday = True

            tradingday = schedule.tradingday
            if tradingday > 0:
                return is_workday and workday_count == tradingday
            else:
                # 倒数工作日：需要知道当月总工作日数
                last_day = calendar.monthrange(now.year, now.month)[1]
                total_workdays = 0
                for day in range(1, last_day + 1):
                    check_date = now.replace(day=day)
                    if check_date.weekday() < 5:
                        total_workdays += 1
                target_from_end = abs(tradingday)
                return is_workday and workday_count == total_workdays - target_from_end + 1

    return False
