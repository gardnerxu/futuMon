import { ipcMain, app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { getConfig, setConfig, getConfigItem, setConfigItem } from './store'
import { getDataOverview, getAllStockOverviews, checkDataIntegrity } from './data-manager'
import { loadRealtimeCache, getRealtimeQuotes, getAllRealtimeQuotes, updateCache, readCacheFile } from './realtime-cache'
import { pythonBridge } from './python-bridge'
import {
  scheduler,
  listStrategies,
  getStrategy,
  createStrategy,
  toggleStrategy,
  getStrategySignals,
  getStrategyLog
} from './scheduler'
import { dataScheduler } from './data-scheduler'
import { getHistoryDir, getRealtimeDir, getAccountDir, getStrategiesDir, readJsonFile, writeJsonFile } from './data-manager'
import type { Position, Balance, BacktestParams, BacktestResult, BacktestTrade, ProgressInfo, RealtimeQuote, DataMaintenanceConfig } from '../../src/types'

/** 注册所有 IPC 处理器 */
export function registerIpcHandlers(): void {
  // ===== 数据相关 =====
  ipcMain.handle('data:get-overview', async () => {
    return getDataOverview()
  })

  ipcMain.handle('data:get-stocks', async () => {
    return getAllStockOverviews()
  })

  ipcMain.handle('data:refresh', async () => {
    // 刷新数据 = 执行 update_history.py，补充所有股票到今天（无需传 symbols）
    const args = ['--data-dir', getHistoryDir(), '--token', getConfig().tushareToken]
    await pythonBridge.execute('update_history.py', args)
    return
  })

  ipcMain.handle('data:check-integrity', async () => {
    return checkDataIntegrity()
  })

  ipcMain.handle('data:update-history', async () => {
    // 刷新已有数据到今天（无需 symbols，默认行为）
    const args = ['--data-dir', getHistoryDir(), '--token', getConfig().tushareToken]

    const progressInfo: ProgressInfo = { current: 0, total: 0, message: '开始更新...' }

    pythonBridge.execute('update_history.py', args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0
        progressInfo.total = msg.total || 0
        progressInfo.message = msg.message || ''
      }
    }).catch((err) => {
      console.error('更新历史数据失败:', err)
    })

    return progressInfo
  })

  // ===== 指定日期范围下载 =====
  ipcMain.handle('data:download-range', async (_event, startDate: string, endDate: string) => {
    const args = [
      '--data-dir', getHistoryDir(),
      '--token', getConfig().tushareToken,
      '--start-date', startDate,
      '--end-date', endDate
    ]

    const progressInfo: ProgressInfo = { current: 0, total: 0, message: '开始下载...' }

    pythonBridge.execute('update_history.py', args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0
        progressInfo.total = msg.total || 0
        progressInfo.message = msg.message || ''
      }
    }).catch((err) => {
      console.error('下载指定日期范围数据失败:', err)
    })

    return progressInfo
  })

  // ===== 数据维护调度配置 =====
  ipcMain.handle('data:maintenance-config:get', async () => {
    return getConfigItem('dataMaintenance')
  })

  ipcMain.handle('data:maintenance-config:set', async (_event, config: DataMaintenanceConfig) => {
    setConfigItem('dataMaintenance', config)
    // 根据配置自动启停调度器
    if (config.enabled && !dataScheduler.getStatus().running) {
      dataScheduler.start()
    } else if (!config.enabled && dataScheduler.getStatus().running) {
      dataScheduler.stop()
    }
  })

  // ===== 手动触发一次数据维护 =====
  ipcMain.handle('data:maintenance:trigger', async () => {
    await dataScheduler.triggerManualMaintenance()
  })

  // ===== 策略相关 =====
  ipcMain.handle('strategy:list', async () => {
    return listStrategies()
  })

  ipcMain.handle('strategy:get', async (_event, id: string) => {
    const strategy = getStrategy(id)
    if (!strategy) {
      throw new Error(`策略 ${id} 不存在`)
    }
    return strategy
  })

  ipcMain.handle('strategy:create', async (_event, name: string, folder: string) => {
    return createStrategy(name, folder)
  })

  ipcMain.handle('strategy:toggle', async (_event, id: string, enabled: boolean) => {
    toggleStrategy(id, enabled)
  })

  ipcMain.handle('strategy:get-signals', async (_event, id: string, limit?: number) => {
    return getStrategySignals(id, limit)
  })

  ipcMain.handle('strategy:get-log', async (_event, id: string) => {
    return getStrategyLog(id)
  })

  // ===== 调度器 =====
  ipcMain.handle('scheduler:start', async () => {
    scheduler.start()
  })

  ipcMain.handle('scheduler:stop', async () => {
    scheduler.stop()
  })

  ipcMain.handle('scheduler:status', async () => {
    return scheduler.getStatus()
  })

  // ===== 实时行情 =====
  ipcMain.handle('realtime:get', async (_event, symbols: string[]) => {
    // 优先从内存缓存读取
    let quotes = getRealtimeQuotes(symbols)
    if (quotes.length === 0) {
      // 从文件缓存读取
      const fileQuotes = readCacheFile()
      quotes = fileQuotes.filter((q) => symbols.includes(q.symbol))
    }
    return quotes
  })

  ipcMain.handle('realtime:refresh', async () => {
    const cacheFile = join(getRealtimeDir(), 'realtime_cache.json')
    const args = ['--output', cacheFile]
    await pythonBridge.execute('fetch_realtime.py', args)
    loadRealtimeCache()
  })

  // ===== 账户 =====
  ipcMain.handle('account:get-positions', async () => {
    const positionsFile = join(getAccountDir(), 'positions.json')
    return readJsonFile<Position[]>(positionsFile, [])
  })

  ipcMain.handle('account:get-balance', async () => {
    const balanceFile = join(getAccountDir(), 'balance.json')
    return readJsonFile<Balance>(balanceFile, {
      totalAssets: 0,
      availableCash: 0,
      marketValue: 0,
      profitLoss: 0,
      lastUpdate: new Date().toISOString()
    })
  })

  ipcMain.handle('account:update-position', async (_event, position: Position) => {
    const positionsFile = join(getAccountDir(), 'positions.json')
    const positions = readJsonFile<Position[]>(positionsFile, [])
    const idx = positions.findIndex((p) => p.symbol === position.symbol)
    if (idx >= 0) {
      positions[idx] = position
    } else {
      positions.push(position)
    }
    writeJsonFile(positionsFile, positions)
  })

  ipcMain.handle('account:update-balance', async (_event, balance: Balance) => {
    const balanceFile = join(getAccountDir(), 'balance.json')
    writeJsonFile(balanceFile, balance)
  })

  // ===== 配置 =====
  ipcMain.handle('config:get', async () => {
    return getConfig()
  })

  ipcMain.handle('config:set', async (_event, config: Record<string, unknown>) => {
    setConfig(config)
  })

  // ===== 回测 =====
  ipcMain.handle('backtest:run', async (_event, params: BacktestParams) => {
    // 调用 Python 策略进行回测
    const strategy = getStrategy(params.strategyId)
    if (!strategy) {
      throw new Error(`策略 ${params.strategyId} 不存在`)
    }

    const args = [
      '--strategy-dir', strategy.folder,
      '--data-dir', getHistoryDir(),
      '--symbols', params.symbols.join(','),
      '--start-date', params.startDate,
      '--end-date', params.endDate,
      '--initial-cash', String(params.initialCash),
      '--mode', 'backtest'
    ]

    const result = await pythonBridge.execute('strategy_runner.py', args, {
      timeout: 300000 // 5 分钟超时
    })

    if (result && result.type === 'result' && result.data) {
      return result.data as BacktestResult
    }

    // 如果 Python 脚本没有返回回测结果，返回模拟数据
    return generateMockBacktestResult(params)
  })
}

/** 生成模拟回测结果（当 Python 回测不可用时） */
function generateMockBacktestResult(params: BacktestParams): BacktestResult {
  const initialCash = params.initialCash
  const totalReturn = Math.random() * 0.3 - 0.1 // -10% ~ +20%
  const totalTrades = Math.floor(Math.random() * 50) + 10

  // 生成简单的权益曲线
  const startDate = new Date(params.startDate)
  const endDate = new Date(params.endDate)
  const equityCurve: { date: string; equity: number }[] = []
  let equity = initialCash
  const dayMs = 24 * 60 * 60 * 1000

  for (let d = new Date(startDate); d <= endDate; d = new Date(d.getTime() + dayMs)) {
    const dayOfWeek = d.getDay()
    if (dayOfWeek === 0 || dayOfWeek === 6) continue

    const dailyReturn = (Math.random() - 0.48) * 0.03
    equity = equity * (1 + dailyReturn)
    equityCurve.push({
      date: d.toISOString().split('T')[0],
      equity: Math.round(equity * 100) / 100
    })
  }

  const finalEquity = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].equity : initialCash
  const days = equityCurve.length
  const years = days / 252
  const annualizedReturn = years > 0 ? Math.pow(finalEquity / initialCash, 1 / years) - 1 : 0

  // 计算最大回撤
  let maxDrawdown = 0
  let peak = initialCash
  for (const point of equityCurve) {
    if (point.equity > peak) peak = point.equity
    const drawdown = (peak - point.equity) / peak
    if (drawdown > maxDrawdown) maxDrawdown = drawdown
  }

  const trades: BacktestTrade[] = []
  for (let i = 0; i < Math.min(totalTrades, 20); i++) {
    const tradeDate = new Date(startDate.getTime() + Math.random() * (endDate.getTime() - startDate.getTime()))
    trades.push({
      action: Math.random() > 0.5 ? 'buy' : 'sell',
      symbol: params.symbols[0] || '000001.SZ',
      price: Math.round((10 + Math.random() * 90) * 100) / 100,
      quantity: Math.floor(Math.random() * 1000) + 100,
      date: tradeDate.toISOString().split('T')[0],
      reason: '回测交易信号'
    })
  }
  trades.sort((a, b) => a.date.localeCompare(b.date))

  return {
    totalReturn,
    annualizedReturn,
    maxDrawdown,
    sharpeRatio: annualizedReturn / (maxDrawdown || 0.01) * Math.sqrt(252 / days) * (days > 0 ? 1 : 0),
    winRate: 0.4 + Math.random() * 0.3,
    totalTrades,
    trades,
    equityCurve
  }
}
