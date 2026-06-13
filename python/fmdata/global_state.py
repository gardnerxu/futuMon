"""fmdata 全局状态模块

提供 g 对象，支持属性式访问和 JSON 文件持久化。
策略通过 g.xxx 在多次 tick 之间保持状态。

使用约定：
    - g 属性值必须是 JSON 可序列化类型（int, float, str, list, dict, bool, None）
    - 不要存储函数、DataFrame 等不可序列化对象
    - g._initialized 标记是否已调用 initialize()，首次运行时为 False
"""

import json
import os
from typing import Any


class _GlobalState:
    """全局状态对象，支持属性访问和 JSON 持久化。

    用 object.__setattr__ / object.__getattribute__ 避免属性访问递归。
    用户级属性存储在 _data 字典中，通过 __getattr__/__setattr__ 代理。

    Examples:
        g.trade_count = 0          # 写入 _data
        print(g.trade_count)       # 从 _data 读取
        g.save()                   # 持久化到 state.json
        g.load()                   # 从 state.json 恢复
    """

    def __init__(self) -> None:
        # 使用 object.__setattr__ 避免触发自定义 __setattr__ 递归
        object.__setattr__(self, '_data', {})
        object.__setattr__(self, '_state_file', '')
        object.__setattr__(self, '_initialized', False)

    def __getattr__(self, name: str) -> Any:
        """读取用户级属性，从 _data 字典中获取。"""
        if name.startswith('_'):
            return object.__getattribute__(self, name)
        return self._data.get(name)

    def __setattr__(self, name: str, value: Any) -> None:
        """写入用户级属性到 _data 字典。内部属性直接写入实例。"""
        if name.startswith('_'):
            object.__setattr__(self, name, value)
        else:
            self._data[name] = value

    def __contains__(self, name: str) -> bool:
        """支持 `name in g` 语法检查属性是否存在。"""
        return name in self._data

    def load(self) -> None:
        """从 state.json 文件读取状态。

        若 state_file 未设置或文件不存在，静默跳过。
        """
        state_file = object.__getattribute__(self, '_state_file')
        if not state_file or not os.path.exists(state_file):
            return

        try:
            with open(state_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
            object.__setattr__(self, '_data', data.get('state', {}))
            object.__setattr__(self, '_initialized', data.get('initialized', False))
        except (json.JSONDecodeError, OSError):
            # 文件损坏或读取失败，保持默认空状态
            pass

    def save(self) -> None:
        """将当前状态写入 state.json 文件。

        若 state_file 未设置，静默跳过。
        """
        state_file = object.__getattribute__(self, '_state_file')
        if not state_file:
            return

        state_dir = os.path.dirname(state_file)
        if state_dir:
            os.makedirs(state_dir, exist_ok=True)

        data = {
            'state': object.__getattribute__(self, '_data'),
            'initialized': object.__getattribute__(self, '_initialized'),
        }
        with open(state_file, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

    def set_state_file(self, path: str) -> None:
        """设置 state.json 持久化文件路径。

        Args:
            path: state.json 文件绝对路径
        """
        object.__setattr__(self, '_state_file', path)

    def is_initialized(self) -> bool:
        """检查是否已执行过 initialize()。"""
        return object.__getattribute__(self, '_initialized')

    def set_initialized(self, val: bool) -> None:
        """设置初始化标记。"""
        object.__setattr__(self, '_initialized', val)

    def to_dict(self) -> dict:
        """导出 _data 为普通字典。"""
        return dict(object.__getattribute__(self, '_data'))


# 模块级单例
g = _GlobalState()
