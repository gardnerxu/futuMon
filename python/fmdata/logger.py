"""fmdata 日志模块

策略通过 log.info() / log.warn() / log.debug() / log.error() 输出日志。
兼容聚宽 log 对象接口。

聚宽用法:
    log.info('买入信号触发')
    log.warn('余额不足')
    log.debug('调试信息')
    log.error('执行错误')
"""

import json
from datetime import datetime


class Logger:
    """fmdata 日志器 — 兼容聚宽 log 对象。

    输出 JSON 格式日志到 stdout，由 python-bridge.ts 解析。

    日志格式：
        {"type": "log", "level": "info", "message": "...", "timestamp": "..."}
    """

    def info(self, *args) -> None:
        """输出 info 级别日志。"""
        msg = ' '.join(str(a) for a in args)
        self._output("info", msg)

    def warn(self, *args) -> None:
        """输出 warn 级别日志。"""
        msg = ' '.join(str(a) for a in args)
        self._output("warn", msg)

    def warning(self, *args) -> None:
        """输出 warning 级别日志（同 warn）。"""
        self.warn(*args)

    def debug(self, *args) -> None:
        """输出 debug 级别日志。"""
        msg = ' '.join(str(a) for a in args)
        self._output("debug", msg)

    def error(self, *args) -> None:
        """输出 error 级别日志。"""
        msg = ' '.join(str(a) for a in args)
        self._output("error", msg)

    def _output(self, level: str, msg: str) -> None:
        """格式化并输出日志到 stdout。"""
        # 回测模式下使用 context.current_dt 作为时间戳
        try:
            from fmdata.context import context as _ctx
            if _ctx and _ctx.current_dt:
                ts = _ctx.current_dt.isoformat()
            else:
                ts = datetime.now().isoformat()
        except Exception:
            ts = datetime.now().isoformat()

        line = json.dumps(
            {
                "type": "log",
                "level": level,
                "message": msg,
                "timestamp": ts,
            },
            ensure_ascii=False,
        )
        print(line, flush=True)


# 模块级单例
log = Logger()
