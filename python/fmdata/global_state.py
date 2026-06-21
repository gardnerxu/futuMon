"""fmdata 全局状态模块

提供 g 对象 — 完全兼容聚宽 g 对象。
策略通过 g.xxx 在多次 tick/交易日之间保持状态。

聚宽行为：
    - g 对象在策略运行期间全局可用
    - 属性可以直接赋值和读取
    - 未赋值的属性返回 None（不报错）
    - 属性值在每次 handle_data/回调调用之间保持
    - 仅支持 JSON 可序列化类型

聚宽用法:
    def initialize(context):
        g.security = '000001.XSHE'
        g.trade_count = 0
        g.ma_list = []

    def handle_data(context, data):
        g.trade_count += 1
        log.info(f'第 {g.trade_count} 天')
"""

import json
import os
from typing import Any


class _GlobalState:
    """全局状态对象 — 兼容聚宽 g 对象。

    特性：
    - 支持属性式访问 (g.xxx = value / g.xxx)
    - 未赋值属性返回 None（聚宽行为）
    - JSON 持久化到 state.json
    - 支持 hasattr(g, 'xxx') 检查

    注意：g 的属性名不能以下划线开头（下划线前缀为内部属性）。
    """

    def __init__(self) -> None:
        object.__setattr__(self, '_data', {})
        object.__setattr__(self, '_state_file', '')
        object.__setattr__(self, '_initialized', False)

    def __getattr__(self, name: str) -> Any:
        """读取属性。未赋值返回 None（聚宽行为）。"""
        if name.startswith('_'):
            return object.__getattribute__(self, name)
        data = object.__getattribute__(self, '_data')
        return data.get(name, None)

    def __setattr__(self, name: str, value: Any) -> None:
        """写入属性。"""
        if name.startswith('_'):
            object.__setattr__(self, name, value)
        else:
            data = object.__getattribute__(self, '_data')
            data[name] = value

    def __contains__(self, name: str) -> bool:
        """支持 `name in g` 语法。"""
        data = object.__getattribute__(self, '_data')
        return name in data

    def __delattr__(self, name: str) -> None:
        """支持 del g.xxx。"""
        if name.startswith('_'):
            object.__delattr__(self, name)
        else:
            data = object.__getattribute__(self, '_data')
            if name in data:
                del data[name]

    def __repr__(self) -> str:
        data = object.__getattribute__(self, '_data')
        return f'<GlobalState: {data}>'

    def load(self) -> None:
        """从 state.json 恢复状态。"""
        state_file = object.__getattribute__(self, '_state_file')
        if not state_file or not os.path.exists(state_file):
            return

        try:
            with open(state_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
            object.__setattr__(self, '_data', data.get('state', {}))
            object.__setattr__(self, '_initialized', data.get('initialized', False))
        except (json.JSONDecodeError, OSError):
            pass

    def save(self) -> None:
        """持久化状态到 state.json。"""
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
        """设置 state.json 文件路径。"""
        object.__setattr__(self, '_state_file', path)

    def is_initialized(self) -> bool:
        """检查是否已调用 initialize()。"""
        return object.__getattribute__(self, '_initialized')

    def set_initialized(self, val: bool) -> None:
        """设置初始化标记。"""
        object.__setattr__(self, '_initialized', val)

    def reset(self) -> None:
        """重置所有状态（回测时使用）。"""
        object.__setattr__(self, '_data', {})
        object.__setattr__(self, '_initialized', False)

    def to_dict(self) -> dict:
        """导出状态为字典。"""
        return dict(object.__getattribute__(self, '_data'))


# 模块级单例
g = _GlobalState()
