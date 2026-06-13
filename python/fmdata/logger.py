"""fmdata 日志模块

策略通过 log.info() / log.warn() 输出日志，
每条日志以 JSON 行格式输出到 stdout，由 python-bridge.ts 解析并推送到渲染进程。
"""

import json
from datetime import datetime


class Logger:
    """fmdata 日志器，输出 JSON 格式日志到 stdout。

    日志格式：
        {"type": "log", "level": "info", "message": "...", "timestamp": "..."}

    用法：
        from fmdata import log
        log.info("买入信号触发")
        log.warn("余额不足")
    """

    def info(self, msg: str) -> None:
        """输出 info 级别日志。

        Args:
            msg: 日志消息
        """
        self._output("info", msg)

    def warn(self, msg: str) -> None:
        """输出 warn 级别日志。

        Args:
            msg: 日志消息
        """
        self._output("warn", msg)

    def _output(self, level: str, msg: str) -> None:
        """格式化并输出日志到 stdout。

        Args:
            level: 日志级别 ("info" 或 "warn")
            msg: 日志消息
        """
        line = json.dumps(
            {
                "type": "log",
                "level": level,
                "message": msg,
                "timestamp": datetime.now().isoformat(),
            },
            ensure_ascii=False,
        )
        print(line, flush=True)


# 模块级单例
log = Logger()
