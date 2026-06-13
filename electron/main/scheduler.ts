import { EventEmitter } from 'events'
import { join } from 'path'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { pythonBridge } from './python-bridge'
import { getStrategiesDir, getRealtimeDir, getAccountDir, readJsonFile, writeJsonFile } from './data-manager'
import { loadRealtimeCache, getAllRealtimeQuotes, readCacheFile } from './realtime-cache'
import { getConfigItem } from './store'
import { getMainWindow } from './index'
import type { Strategy, StrategyConfig, Signal, StrategyMeta } from '../../src/types'

/** 策略调度器 - 每分钟执行所有启用策略 */
export class Scheduler extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private running: boolean = false
  private lastTick: string | null = null
  private nextRun: string = ''

  /** 启动调度器 */
  start(): void {
    if (this.running) return

    const interval = getConfigItem('schedulerInterval') || 60
    this.running = true
    this.lastTick = new Date().toISOString()

    // 立即执行一次
    this.tick()

    // 设置定时器
    this.timer = setInterval(() => {
      this.tick()
    }, interval * 1000)

    this.emit('started')
  }

  /** 停止调度器 */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.running = false
    this.emit('stopped')
  }

  /** 获取调度器状态 */
  getStatus(): { running: boolean; nextRun: string } {
    if (this.running && this.timer) {
      const interval = getConfigItem('schedulerInterval') || 60
      const next = new Date(Date.now() + interval * 1000)
      this.nextRun = next.toISOString()
    }
    return { running: this.running, nextRun: this.nextRun }
  }

  /** 执行一次调度 */
  private async tick(): Promise<void> {
    this.lastTick = new Date().toISOString()

    // 1. 刷新实时数据
    try {
      await pythonBridge.execute('fetch_realtime.py', [
        '--output', join(getRealtimeDir(), 'realtime_cache.json')
      ])
      loadRealtimeCache()
    } catch (err) {
      console.error('刷新实时数据失败:', err)
    }

    // 向渲染进程推送实时数据
    const quotes = getAllRealtimeQuotes()
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('realtime:update', quotes)
    }

    // 2. 遍历所有启用的策略并执行
    const strategies = listStrategies()
    for (const strategy of strategies) {
      if (strategy.status !== 'running') continue

      try {
        // 传递 --data-path 参数，让 strategy_runner 知道数据根目录
        const dataPath = getConfigItem('dataPath') || ''
        const result = await pythonBridge.execute('strategy_runner.py', [
          '--strategy-dir', strategy.folder,
          '--data-path', dataPath,
          '--realtime-file', join(getRealtimeDir(), 'realtime_cache.json'),
          '--account-file', getAccountDir()
        ])

        if (result && result.type === 'result' && result.data) {
          const signalData = result.data as Record<string, unknown>

          // 检测是否为新策略的多信号格式（数组）
          if (Array.isArray(signalData)) {
            // 新策略：data 是信号数组
            for (const sig of signalData as Record<string, unknown>[]) {
              if (sig.action) {
                const signal: Signal = {
                  action: sig.action as 'buy' | 'sell',
                  symbol: (sig.symbol as string) || '',
                  price: Number(sig.price || sig.target_value || 0),
                  quantity: Number(sig.quantity || 0),
                  reason: (sig.reason as string) || '',
                  timestamp: new Date().toISOString(),
                  strategyId: strategy.id
                }
                saveSignal(strategy.id, signal)
                updateStrategyAfterRun(strategy.id, signal)
                if (win && !win.isDestroyed()) {
                  win.webContents.send('strategy:signal', signal)
                }
              }
            }
            // 如果有信号则最后一个作为 lastSignal，否则仅更新 lastRun
            if ((signalData as Record<string, unknown>[]).length === 0) {
              updateStrategyAfterRun(strategy.id, null)
            }
          } else if (signalData.action) {
            // 旧策略：data 是单个信号字典
            const signal: Signal = {
              action: signalData.action as 'buy' | 'sell',
              symbol: signalData.symbol as string,
              price: Number(signalData.price),
              quantity: Number(signalData.quantity),
              reason: (signalData.reason as string) || '',
              timestamp: new Date().toISOString(),
              strategyId: strategy.id
            }

            // 保存信号到文件
            saveSignal(strategy.id, signal)

            // 更新策略的 lastRun 和 lastSignal
            updateStrategyAfterRun(strategy.id, signal)

            // 向渲染进程推送信号
            if (win && !win.isDestroyed()) {
              win.webContents.send('strategy:signal', signal)
            }
          } else if (signalData.error) {
            // 策略执行错误
            console.error(`策略 ${strategy.id} 返回错误:`, signalData.error)
            updateStrategyStatus(strategy.id, 'error')
          } else {
            // 无信号，仅更新 lastRun
            updateStrategyAfterRun(strategy.id, null)
          }
        }
      } catch (err) {
        console.error(`策略 ${strategy.id} 执行失败:`, err)
        updateStrategyStatus(strategy.id, 'error')
      }
    }

    // 3. 推送调度器 tick 事件
    if (win && !win.isDestroyed()) {
      win.webContents.send('scheduler:tick', this.lastTick)
    }
  }
}

/** 从 main.py 文件中提取策略元数据模块级变量 */
function extractStrategyMetaFromPy(mainPyPath: string): {
  name?: string
  description?: string
  version?: string
  params?: Record<string, unknown>
} | null {
  if (!existsSync(mainPyPath)) {
    return null
  }

  try {
    const content = readFileSync(mainPyPath, 'utf-8')
    const meta: { name?: string; description?: string; version?: string; params?: Record<string, unknown> } = {}

    // 使用正则提取模块级变量
    const nameMatch = content.match(/^STRATEGY_NAME\s*=\s*["'](.+?)["']/m)
    if (nameMatch) meta.name = nameMatch[1]

    const descMatch = content.match(/^STRATEGY_DESC\s*=\s*["'](.+?)["']/m)
    if (descMatch) meta.description = descMatch[1]

    const versionMatch = content.match(/^STRATEGY_VERSION\s*=\s*["'](.+?)["']/m)
    if (versionMatch) meta.version = versionMatch[1]

    // STRATEGY_PARAMS 是 dict，简化提取：只提取变量存在性
    const paramsMatch = content.match(/^STRATEGY_PARAMS\s*=\s*\{/m)
    if (paramsMatch) {
      meta.params = {} // 实际参数值由 Python 端解析
    }

    // 至少找到一个元数据变量才算有效
    if (meta.name || meta.description || meta.version) {
      return meta
    }

    return null
  } catch {
    return null
  }
}

/** 列出所有策略 */
export function listStrategies(): Strategy[] {
  const strategiesDir = getStrategiesDir()
  if (!existsSync(strategiesDir)) {
    return []
  }

  const strategies: Strategy[] = []
  const dirs = readdirSync(strategiesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())

  for (const dir of dirs) {
    const strategyDir = join(strategiesDir, dir.name)
    const mainPyPath = join(strategyDir, 'main.py')
    const configPath = join(strategyDir, 'config.json')

    // 新策略可能没有 config.json，但有 main.py
    // 优先从 main.py 提取元数据，回退到 config.json
    const pyMeta = extractStrategyMetaFromPy(mainPyPath)

    let meta: StrategyMeta | null = null

    if (pyMeta) {
      // 从 main.py 提取到的元数据
      meta = {
        id: dir.name,
        name: pyMeta.name || dir.name,
        description: pyMeta.description || '',
        version: pyMeta.version || '1.0.0',
        symbols: [],
        params: (pyMeta.params as Record<string, { type: string; default: unknown; description: string }>) || {}
      }
    } else if (existsSync(configPath)) {
      // 回退到 config.json
      try {
        meta = readJsonFile(configPath, {} as StrategyMeta)
      } catch {
        meta = null
      }
    }

    // 既没有 pyMeta 也没有 config.json，跳过
    if (!meta) {
      // 但如果有 main.py 且没有 config.json，仍然识别为新策略
      if (existsSync(mainPyPath)) {
        meta = {
          id: dir.name,
          name: dir.name,
          description: '',
          version: '1.0.0',
          symbols: [],
          params: {}
        }
      } else {
        continue
      }
    }

    try {
      const statusFilePath = join(strategyDir, 'status.json')
      const statusData = readJsonFile(statusFilePath, {
        status: 'stopped',
        lastRun: null,
        lastSignal: null
      }) as { status: Strategy['status']; lastRun: string | null; lastSignal: Signal | null }

      const strategy: Strategy = {
        id: meta.id || dir.name,
        name: meta.name || dir.name,
        folder: strategyDir,
        status: statusData.status,
        lastRun: statusData.lastRun,
        lastSignal: statusData.lastSignal,
        config: {
          enabled: statusData.status === 'running',
          symbols: meta.symbols || [],
          params: (meta.params as Record<string, unknown>) || {}
        }
      }

      strategies.push(strategy)
    } catch (err) {
      console.error(`读取策略 ${dir.name} 配置失败:`, err)
    }
  }

  return strategies
}

/** 获取单个策略 */
export function getStrategy(id: string): Strategy | null {
  const strategies = listStrategies()
  return strategies.find((s) => s.id === id) || null
}

/** 创建新策略 */
export function createStrategy(name: string, folder: string): Strategy {
  const strategiesDir = getStrategiesDir()
  const id = `strategy_${Date.now()}`
  const strategyDir = join(strategiesDir, id)

  if (!existsSync(strategyDir)) {
    mkdirSync(strategyDir, { recursive: true })
  }

  // 新策略使用 strategy_template_new.py 模板
  const newTemplatePath = join(process.cwd(), 'python', 'strategy_template_new.py')
  const oldTemplatePath = join(process.cwd(), 'python', 'strategy_template.py')
  let templateContent = ''

  if (existsSync(newTemplatePath)) {
    templateContent = readFileSync(newTemplatePath, 'utf-8')
    // 替换模板中的策略名称
    templateContent = templateContent.replace(
      /^STRATEGY_NAME\s*=\s*["'].*?["']/m,
      `STRATEGY_NAME = "${name}"`
    )
    templateContent = templateContent.replace(
      /^STRATEGY_DESC\s*=\s*["'].*?["']/m,
      `STRATEGY_DESC = "${name} 策略"`
    )
  } else if (existsSync(oldTemplatePath)) {
    templateContent = readFileSync(oldTemplatePath, 'utf-8')
  } else {
    templateContent = getDefaultStrategyTemplate()
  }
  writeFileSync(join(strategyDir, 'main.py'), templateContent, 'utf-8')

  // 新策略不再强制创建 config.json（元数据在 main.py 中定义）
  // 但为了向后兼容，仍然创建 status.json
  mkdirSync(join(strategyDir, 'signals'), { recursive: true })

  writeJsonFile(join(strategyDir, 'status.json'), {
    status: 'stopped',
    lastRun: null,
    lastSignal: null
  })

  return {
    id,
    name,
    folder: strategyDir,
    status: 'stopped',
    lastRun: null,
    lastSignal: null,
    config: {
      enabled: false,
      symbols: [],
      params: {}
    }
  }
}

/** 切换策略启停 */
export function toggleStrategy(id: string, enabled: boolean): void {
  const strategyDir = join(getStrategiesDir(), id)
  const statusPath = join(strategyDir, 'status.json')
  const statusData = readJsonFile(statusPath, {
    status: 'stopped',
    lastRun: null,
    lastSignal: null
  }) as { status: Strategy['status']; lastRun: string | null; lastSignal: Signal | null }

  statusData.status = enabled ? 'running' : 'stopped'
  writeJsonFile(statusPath, statusData)
}

/** 更新策略运行后状态 */
function updateStrategyAfterRun(id: string, signal: Signal | null): void {
  const strategyDir = join(getStrategiesDir(), id)
  const statusPath = join(strategyDir, 'status.json')
  const statusData = readJsonFile(statusPath, {
    status: 'stopped',
    lastRun: null,
    lastSignal: null
  }) as { status: Strategy['status']; lastRun: string | null; lastSignal: Signal | null }

  statusData.lastRun = new Date().toISOString()
  if (signal) {
    statusData.lastSignal = signal
  }

  writeJsonFile(statusPath, statusData)
}

/** 更新策略状态 */
function updateStrategyStatus(id: string, status: Strategy['status']): void {
  const strategyDir = join(getStrategiesDir(), id)
  const statusPath = join(strategyDir, 'status.json')
  const statusData = readJsonFile(statusPath, {
    status: 'stopped',
    lastRun: null,
    lastSignal: null
  }) as { status: Strategy['status']; lastRun: string | null; lastSignal: Signal | null }

  statusData.status = status
  writeJsonFile(statusPath, statusData)
}

/** 保存信号到策略文件夹 */
function saveSignal(strategyId: string, signal: Signal): void {
  const signalsDir = join(getStrategiesDir(), strategyId, 'signals')
  if (!existsSync(signalsDir)) {
    mkdirSync(signalsDir, { recursive: true })
  }

  const dateStr = new Date().toISOString().split('T')[0]
  const signalFile = join(signalsDir, `${dateStr}.json`)
  const existing: Signal[] = readJsonFile(signalFile, [])
  existing.push(signal)
  writeJsonFile(signalFile, existing)
}

/** 获取策略信号列表 */
export function getStrategySignals(id: string, limit: number = 50): Signal[] {
  const signalsDir = join(getStrategiesDir(), id, 'signals')
  if (!existsSync(signalsDir)) {
    return []
  }

  const allSignals: Signal[] = []
  const files = readdirSync(signalsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()

  for (const file of files) {
    const filePath = join(signalsDir, file)
    const signals: Signal[] = readJsonFile(filePath, [])
    allSignals.push(...signals)
    if (allSignals.length >= limit) break
  }

  return allSignals.slice(0, limit)
}

/** 获取策略日志 */
export function getStrategyLog(id: string): string {
  const strategyDir = join(getStrategiesDir(), id)
  const logPath = join(strategyDir, 'run.log')
  if (!existsSync(logPath)) {
    return '暂无日志'
  }
  return readFileSync(logPath, 'utf-8')
}

/** 默认策略模板内容 */
function getDefaultStrategyTemplate(): string {
  return `# FutureMon 策略模板
# 策略必须实现 update() 函数

def update(realtime_data: dict, account_info: dict) -> dict | None:
    """
    策略更新函数，由调度器每分钟调用

    Args:
        realtime_data: {symbol: {price, volume, change, ...}}
        account_info: {positions: [...], balance: {...}}

    Returns:
        None 或 {"action": "buy"|"sell", "symbol": str, "price": float,
                 "quantity": int, "reason": str}
    """
    # 在此编写策略逻辑
    return None
`
}

/** 全局调度器实例 */
export const scheduler = new Scheduler()
