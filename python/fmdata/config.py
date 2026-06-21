"""fmdata 内部配置模块

由 strategy_runner 调用 init() 注入运行时配置，
fmdata 内部模块通过 get_xxx() 函数读取路径。

注意：init() 必须在所有 fmdata API 调用之前执行。
"""

import os

# 进程级单例状态
_data_path: str = ''
_strategy_dir: str = ''


def init(data_path: str, strategy_dir: str) -> None:
    """注入运行时配置，由 strategy_runner 启动时调用。

    Args:
        data_path: 数据根目录（包含 history/, realtime/, account/ 等子目录）
        strategy_dir: 当前策略文件夹路径
    """
    global _data_path, _strategy_dir
    _data_path = data_path
    _strategy_dir = strategy_dir


def get_data_path() -> str:
    """获取数据根目录路径。

    Returns:
        数据根目录绝对路径

    Raises:
        RuntimeError: fmdata 未初始化时调用
    """
    if not _data_path:
        raise RuntimeError("fmdata 未初始化，请先调用 config.init()")
    return _data_path


def get_history_dir() -> str:
    """获取历史行情 CSV 目录路径。"""
    return os.path.join(get_data_path(), 'history')


def get_realtime_file() -> str:
    """获取实时行情缓存 JSON 文件路径。"""
    return os.path.join(get_data_path(), 'realtime', 'realtime_cache.json')


def get_account_dir() -> str:
    """获取账户数据目录路径。"""
    return os.path.join(get_data_path(), 'account')


def get_strategy_dir() -> str:
    """获取当前策略文件夹路径。"""
    return _strategy_dir


def get_securities_cache_file() -> str:
    """获取股票列表缓存文件路径。"""
    return os.path.join(get_data_path(), 'cache', 'securities.json')


def get_financial_dir() -> str:
    """获取财务数据 CSV 目录路径。

    财务数据文件命名格式：{symbol}_financial.csv
    默认与 history/ 同级，即 data_path 目录下。

    Returns:
        财务数据目录路径
    """
    return os.path.join(get_data_path(), 'history')
