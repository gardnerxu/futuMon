import { ipcMain, app, dialog, shell } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { getConfig, setConfig, getConfigItem, setConfigItem } from './store'
import { getDataOverview, getAllStockOverviews, checkDataIntegrity, getStockDetail, getStockDailyData, invalidateOverviewCache } from './data-manager'
import { loadRealtimeCache, getRealtimeQuotes, getAllRealtimeQuotes, updateCache, readCacheFile } from './realtime-cache'
import { pythonBridge } from './python-bridge'
import { getMainWindow } from './index'
import {
  scheduler,
  listStrategies,
  getStrategy,
  createStrategy,
  toggleStrategy,
  deleteStrategy,
  getStrategySignals,
  getStrategyLog
} from './scheduler'
import { dataScheduler } from './data-scheduler'
import { getHistoryDir, getRealtimeDir, getAccountDir, getStrategiesDir, readJsonFile, writeJsonFile } from './data-manager'
import type { Position, Balance, BacktestParams, BacktestResult, BacktestTrade, ProgressInfo, RealtimeQuote, DataMaintenanceConfig } from '../../src/types'

/** 注册所有 IPC 处理器 */
export function registerIpcHandlers(): void {

  /** 向渲染进程推送数据下载进度 */
  function sendDataProgress(info: ProgressInfo): void {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('data:refresh-progress', {
        current: info.current,
        total: info.total,
        message: info.message
      })
    }
  }

  /** 通知渲染进程下载任务已结束（成功或失败） */
  function sendDownloadCompleted(success: boolean, error?: string): void {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('data:download-completed', { success, error })
    }
  }

  // ===== 目录操作 =====
  ipcMain.handle('dialog:open-directory', async (_event, title?: string, defaultPath?: string) => {
    const result = await dialog.showOpenDialog({
      title: title || '选择目录',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return result.filePaths[0]
  })

  ipcMain.handle('shell:open-path', async (_event, path: string) => {
    try {
      await shell.openPath(path)
      return true
    } catch {
      return false
    }
  })

  // ===== 数据相关 =====
  ipcMain.handle('data:get-overview', async () => {
    return getDataOverview()
  })

  ipcMain.handle('data:get-stocks', async () => {
    return getAllStockOverviews()
  })

  // ===== 刷新 =====
  // 新语义：仅同步股票列表（securities.json）+ 失效本地概况缓存。
  // 不下载行情/财务数据；前端拿到结果后会重新读取概况，从而获得最新的完整性信息。
  ipcMain.handle('data:refresh', async () => {
    const config = getConfig()
    const basicArgs = ['--data-dir', getHistoryDir(), '--token', config.tushareToken, '--refresh-basic']

    // 推送一个进度提示，让前端 UI 反馈
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('data:refresh-progress', {
        current: 0, total: 1, message: '正在同步股票列表...'
      })
    }

    try {
      await pythonBridge.execute('update_history.py', basicArgs)
    } catch (err) {
      console.error('同步股票列表失败:', err)
    }

    // 失效缓存，下一次 get-overview / get-stocks 会重新扫描
    invalidateOverviewCache()

    if (win && !win.isDestroyed()) {
      win.webContents.send('data:refresh-progress', {
        current: 1, total: 1, message: '股票列表已同步'
      })
    }
    return { ok: true }
  })

  // ===== 兼容旧接口（不再被前端调用） =====
  ipcMain.handle('data:refresh-securities', async () => {
    const config = getConfig()
    const basicArgs = ['--data-dir', getHistoryDir(), '--token', config.tushareToken, '--refresh-basic']
    await pythonBridge.execute('update_history.py', basicArgs)
    invalidateOverviewCache()
    return true
  })

  ipcMain.handle('data:check-integrity', async () => {
    return checkDataIntegrity()
  })

  ipcMain.handle('data:get-stock-detail', async (_event, symbol: string) => {
    return getStockDetail(symbol)
  })

  ipcMain.handle('data:get-daily-data', async (_event, symbol: string, options?: { offset?: number; limit?: number; startDate?: string; endDate?: string }) => {
    return getStockDailyData(symbol, options)
  })

  // ===== 下载 =====
  // 仅针对本地已有股票（data/history 下已存在的 CSV）做下载。
  // - forceRedownload=false（默认）：增量补齐 + 中间 gap 修复
  // - forceRedownload=true：先记录本地股票，删除现有 CSV，再按配置起始日期重下
  ipcMain.handle('data:update-history', async (_event, options?: { forceRedownload?: boolean }) => {
    const forceRedownload = options?.forceRedownload === true
    const config = getConfig()
    const historyDir = getHistoryDir()
    const startDate = config.dataStartDate || '20150101'

    // 基础参数
    const baseArgs: string[] = ['--data-dir', historyDir, '--token', config.tushareToken, '--start-date', startDate]

    // force 模式：交给 Python 自行清空数据库中本地股票的日线后重下
    if (forceRedownload) {
      baseArgs.push('--local-only', '--force-redownload')
    } else {
      baseArgs.push('--local-only')
    }

    const progressInfo: ProgressInfo = {
      current: 0, total: 0,
      message: forceRedownload ? '开始重新下载日线数据...' : '开始增量下载日线数据...'
    }

    // ── 第一步：确保交易日历最新（下载前必须完成，供精确缺口检测使用）──
    const calArgs = ['--data-dir', historyDir, '--token', config.tushareToken, '--refresh-calendar']
    pythonBridge.execute('update_history.py', calArgs, {
      onData: (msg) => {
        progressInfo.message = msg.message || '正在检查交易日历...'
        sendDataProgress(progressInfo)
      }
    }).catch((err) => console.error('交易日历更新失败（非致命，继续下载）:', err))
    .then(() => {
      // ── 第二步：日线数据下载 ──────────────────────────────
      return pythonBridge.execute('update_history.py', baseArgs, {
        onData: (msg) => {
          progressInfo.current = msg.current || 0
          progressInfo.total = msg.total || 0
          progressInfo.message = msg.message || ''
          sendDataProgress(progressInfo)
        }
      })
    }).then(async () => {
      // ── 第三步：财务数据下载 ─────────────────────────────
      progressInfo.message = '开始下载财务数据...'
      sendDataProgress(progressInfo)
      const finArgs = [...baseArgs, '--refresh-financial']
      await pythonBridge.execute('update_history.py', finArgs, {
        onData: (msg) => {
          progressInfo.current = msg.current || 0
          progressInfo.total = msg.total || 0
          progressInfo.message = msg.message || ''
          sendDataProgress(progressInfo)
        }
      }).catch((err) => console.error('下载财务数据失败:', err))
      invalidateOverviewCache()
      sendDownloadCompleted(true)
    }).catch((err) => {
      console.error('下载历史数据失败:', err)
      sendDownloadCompleted(false, (err as Error).message)
    })

    return progressInfo
  })

  // ===== 按日期范围下载（仅针对本地已有股票） =====
  ipcMain.handle('data:download-range', async (_event, startDate: string, endDate: string) => {
    const config = getConfig()
    const historyDir = getHistoryDir()
    const progressInfo: ProgressInfo = { current: 0, total: 0, message: '开始检查交易日历...' }

    // ── 第一步：确保交易日历最新 ──────────────────────────
    const calArgs = ['--data-dir', historyDir, '--token', config.tushareToken, '--refresh-calendar']

    // ── 第二步：日线数据 ──────────────────────────────────
    const dailyArgs = [
      '--data-dir', historyDir,
      '--token', config.tushareToken,
      '--start-date', startDate,
      '--end-date', endDate,
      '--local-only'
    ]

    // ── 第三步：财务数据 ──────────────────────────────────
    const finArgs = [
      '--data-dir', historyDir,
      '--token', config.tushareToken,
      '--start-date', startDate,
      '--end-date', endDate,
      '--refresh-financial',
      '--local-only'
    ]

    pythonBridge.execute('update_history.py', calArgs, {
      onData: (msg) => {
        progressInfo.message = msg.message || '正在检查交易日历...'
        sendDataProgress(progressInfo)
      }
    }).catch((err) => console.error('交易日历更新失败（非致命，继续下载）:', err))
    .then(() => {
      return pythonBridge.execute('update_history.py', dailyArgs, {
        onData: (msg) => {
          progressInfo.current = msg.current || 0
          progressInfo.total = msg.total || 0
          progressInfo.message = msg.message || ''
          sendDataProgress(progressInfo)
        }
      })
    }).then(async () => {
      progressInfo.message = '开始下载财务数据...'
      sendDataProgress(progressInfo)
      await pythonBridge.execute('update_history.py', finArgs, {
        onData: (msg) => {
          progressInfo.current = msg.current || 0
          progressInfo.total = msg.total || 0
          progressInfo.message = msg.message || ''
          sendDataProgress(progressInfo)
        }
      }).catch((err) => console.error('下载财务数据失败:', err))
      invalidateOverviewCache()
      sendDownloadCompleted(true)
    }).catch((err) => {
      console.error('按日期下载失败:', err)
      sendDownloadCompleted(false, (err as Error).message)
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

  ipcMain.handle('strategy:delete', async (_event, id: string) => {
    return deleteStrategy(id)
  })

  ipcMain.handle('strategy:open-folder', async (_event, id: string) => {
    const strategy = getStrategy(id)
    if (!strategy) {
      return { success: false, error: `策略 ${id} 不存在` }
    }
    const folder = strategy.folder
    if (!folder || !existsSync(folder)) {
      return { success: false, error: '策略目录不存在' }
    }
    await shell.openPath(folder)
    return { success: true }
  })

  ipcMain.handle('strategy:get-source-path', async (_event, id: string) => {
    const strategy = getStrategy(id)
    if (!strategy) {
      return null
    }
    const folder = strategy.folder
    if (!folder || !existsSync(folder)) {
      return null
    }
    // 查找策略源码文件
    const possibleFiles = ['main.py', 'strategy.py', '__init__.py']
    const { readdirSync } = await import('fs')
    const files = readdirSync(folder)
    const sourceFile = possibleFiles.find(f => files.includes(f))
    if (sourceFile) {
      return { folder, sourceFile: join(folder, sourceFile), exists: true }
    }
    // 没找到常见源码文件，查找所有 .py 文件
    const pyFiles = files.filter((f: string) => f.endsWith('.py'))
    if (pyFiles.length > 0) {
      return { folder, sourceFile: join(folder, pyFiles[0]), exists: true }
    }
    return { folder, sourceFile: null, exists: false }
  })

  ipcMain.handle('strategy:get-signals', async (_event, id: string, limit?: number) => {
    return getStrategySignals(id, limit)
  })

  ipcMain.handle('strategy:get-log', async (_event, id: string) => {
    return getStrategyLog(id)
  })

  // ===== 策略源码编辑 =====
  ipcMain.handle('strategy:read-source', async (_event, id: string) => {
    const strategiesDir = getStrategiesDir()
    const mainPy = join(strategiesDir, id, 'main.py')
    if (!existsSync(mainPy)) {
      return { content: '', exists: false }
    }
    const { readFileSync } = await import('fs')
    return { content: readFileSync(mainPy, 'utf-8'), exists: true }
  })

  ipcMain.handle('strategy:write-source', async (_event, id: string, content: string) => {
    const strategiesDir = getStrategiesDir()
    const mainPy = join(strategiesDir, id, 'main.py')
    const { writeFileSync } = await import('fs')
    writeFileSync(mainPy, content, 'utf-8')
    return { success: true }
  })

  // ===== 策略版本管理 =====
  ipcMain.handle('strategy:version-list', async (_event, id: string) => {
    const strategiesDir = getStrategiesDir()
    const versionsDir = join(strategiesDir, id, 'versions')
    if (!existsSync(versionsDir)) {
      return []
    }
    const { readdirSync, readFileSync } = await import('fs')
    const files = readdirSync(versionsDir).filter(f => f.endsWith('.json')).sort().reverse()
    const versions: Array<{ id: string; label: string; timestamp: string; date: string }> = []
    for (const f of files) {
      try {
        const meta = JSON.parse(readFileSync(join(versionsDir, f), 'utf-8'))
        versions.push(meta)
      } catch { /* skip corrupt files */ }
    }
    return versions
  })

  ipcMain.handle('strategy:version-create', async (_event, id: string, label: string) => {
    const { readFileSync, writeFileSync, mkdirSync: mkdirSyncFs } = await import('fs')
    const strategiesDir = getStrategiesDir()
    const mainPy = join(strategiesDir, id, 'main.py')
    const versionsDir = join(strategiesDir, id, 'versions')

    if (!existsSync(mainPy)) {
      return { success: false, error: 'main.py 不存在' }
    }

    mkdirSyncFs(versionsDir, { recursive: true })

    const timestamp = new Date().toISOString()
    const versionId = `v_${Date.now()}`
    const content = readFileSync(mainPy, 'utf-8')

    // 保存源码快照
    writeFileSync(join(versionsDir, `${versionId}.py`), content, 'utf-8')

    // 保存版本元数据
    const meta = { id: versionId, label, timestamp, date: timestamp.split('T')[0] }
    writeFileSync(join(versionsDir, `${versionId}.json`), JSON.stringify(meta, null, 2), 'utf-8')

    return { success: true, version: meta }
  })

  ipcMain.handle('strategy:version-restore', async (_event, id: string, versionId: string) => {
    const { readFileSync, writeFileSync, existsSync: existsSyncFs } = await import('fs')
    const strategiesDir = getStrategiesDir()
    const versionsDir = join(strategiesDir, id, 'versions')
    const snapshotFile = join(versionsDir, `${versionId}.py`)

    if (!existsSyncFs(snapshotFile)) {
      return { success: false, error: '版本快照不存在' }
    }

    const content = readFileSync(snapshotFile, 'utf-8')
    const mainPy = join(strategiesDir, id, 'main.py')
    writeFileSync(mainPy, content, 'utf-8')

    return { success: true, content }
  })

  ipcMain.handle('strategy:version-get-content', async (_event, id: string, versionId: string) => {
    const { readFileSync, existsSync: existsSyncFs } = await import('fs')
    const strategiesDir = getStrategiesDir()
    const snapshotFile = join(strategiesDir, id, 'versions', `${versionId}.py`)

    if (!existsSyncFs(snapshotFile)) {
      return { content: '', exists: false }
    }

    return { content: readFileSync(snapshotFile, 'utf-8'), exists: true }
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

    // 确定数据根目录：优先用配置的 dataPath，如果里面没有 history 目录则回退到项目的 ./data
    let dataPath = getConfigItem('dataPath')
    if (!existsSync(join(dataPath, 'history'))) {
      const fallback = join(process.cwd(), 'data')
      if (existsSync(join(fallback, 'history'))) {
        dataPath = fallback
      }
    }

    const args: string[] = [
      '--strategy-dir', strategy.folder,
      '--data-path', dataPath,
      '--start-date', params.startDate,
      '--end-date', params.endDate,
      '--initial-cash', String(params.initialCash),
      '--mode', 'backtest',
      '--benchmark', params.benchmark || '000300.XSHG',
      '--slippage-type', params.slippageType || 'price_related',
      '--slippage-percent', String(params.slippagePercent || 0.00246),
      '--slippage-fixed', String(params.slippageFixed || 0),
      '--open-commission', String(params.openCommission || 0.0003),
      '--close-commission', String(params.closeCommission || 0.0003),
      '--close-tax', String(params.closeTax || 0.001),
      '--min-commission', String(params.minCommission || 5),
    ]

    // symbols 可选（策略内部自行指定标的时不需要传）
    if (Array.isArray(params.symbols) && params.symbols.length > 0) {
      args.push('--symbols', params.symbols.join(','))
    }

    // 收集所有运行日志
    const backtestLogs: string[] = []

    const result = await pythonBridge.execute('strategy_runner.py', args, {
      timeout: 1800000, // 30 分钟，全市场扫描类策略需要较长时间
      onData: (msg) => {
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('backtest:progress', {
            current: msg.current || 0,
            total: msg.total || 0,
            message: msg.message || ''
          })
        }
      },
      onLog: (line) => {
        backtestLogs.push(line)
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('backtest:log', line)
        }
      },
      onError: (errMsg) => {
        backtestLogs.push('[ERROR] ' + errMsg)
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('backtest:log', '[ERROR] ' + errMsg)
        }
      }
    })

    if (result && result.data) {
      const data = result.data as Record<string, unknown>

      // 自动保存回测结果到历史记录（保存完整数据）
      const historyDir = join(getHistoryDir(), '..', 'backtest_history')
      if (!existsSync(historyDir)) {
        mkdirSync(historyDir, { recursive: true })
      }
      const historyId = `bt_${Date.now()}`
      const historyEntry = {
        id: historyId,
        strategyId: params.strategyId,
        strategyName: strategy.name,
        params: { startDate: params.startDate, endDate: params.endDate, initialCash: params.initialCash, benchmark: params.benchmark },
        summary: {
          totalReturn: (result.data as Record<string, unknown>).totalReturn,
          annualizedReturn: (result.data as Record<string, unknown>).annualizedReturn,
          maxDrawdown: (result.data as Record<string, unknown>).maxDrawdown,
          sharpeRatio: (result.data as Record<string, unknown>).sharpeRatio,
          totalTrades: (result.data as Record<string, unknown>).totalTrades,
          alpha: (result.data as Record<string, unknown>).alpha,
        },
        timestamp: new Date().toISOString(),
        logs: backtestLogs,
        result: result.data,
      }
      const { writeFileSync: wfs } = await import('fs')
      wfs(join(historyDir, `${historyId}.json`), JSON.stringify(historyEntry), 'utf-8')

      // 返回给前端前做采样，防止大数据量白屏
      // 完整数据已保存在历史文件中
      if (Array.isArray(data.trades) && data.trades.length > 500) {
        (data as Record<string, unknown>).totalTradesCount = data.trades.length
        data.trades = data.trades.slice(0, 500)
      }
      if (Array.isArray(data.equityCurve) && data.equityCurve.length > 1000) {
        const curve = data.equityCurve as Array<Record<string, unknown>>
        const step = Math.ceil(curve.length / 500)
        data.equityCurve = curve.filter((_: unknown, i: number) => i % step === 0 || i === curve.length - 1)
      }
      if (Array.isArray(data.benchmarkCurve) && data.benchmarkCurve.length > 1000) {
        const curve = data.benchmarkCurve as Array<Record<string, unknown>>
        const step = Math.ceil(curve.length / 500)
        data.benchmarkCurve = curve.filter((_: unknown, i: number) => i % step === 0 || i === curve.length - 1)
      }

      return data as BacktestResult
    }

    throw new Error('回测未返回有效结果')
  })

  // ===== 回测历史 =====
  ipcMain.handle('backtest:history-list', async () => {
    const historyDir = join(getHistoryDir(), '..', 'backtest_history')
    if (!existsSync(historyDir)) return []
    const { readdirSync, readFileSync: rfs } = await import('fs')
    const files = readdirSync(historyDir).filter(f => f.endsWith('.json')).sort().reverse()
    const items: Array<Record<string, unknown>> = []
    for (const f of files.slice(0, 50)) { // 最多返回50条
      try {
        const raw = JSON.parse(rfs(join(historyDir, f), 'utf-8'))
        // 不返回完整 result，只返回摘要
        items.push({
          id: raw.id,
          strategyId: raw.strategyId,
          strategyName: raw.strategyName,
          params: raw.params,
          summary: raw.summary,
          timestamp: raw.timestamp,
        })
      } catch { /* skip */ }
    }
    return items
  })

  ipcMain.handle('backtest:history-get', async (_event, historyId: string) => {
    const historyDir = join(getHistoryDir(), '..', 'backtest_history')
    const filePath = join(historyDir, `${historyId}.json`)
    if (!existsSync(filePath)) return null
    const { readFileSync: rfs } = await import('fs')
    try {
      const raw = JSON.parse(rfs(filePath, 'utf-8'))
      const data = raw.result
      if (!data) return null

      // 采样防止前端白屏
      if (Array.isArray(data.trades) && data.trades.length > 500) {
        data.totalTradesCount = data.trades.length
        data.trades = data.trades.slice(0, 500)
      }
      if (Array.isArray(data.equityCurve) && data.equityCurve.length > 1000) {
        const step = Math.ceil(data.equityCurve.length / 500)
        data.equityCurve = data.equityCurve.filter((_: unknown, i: number) => i % step === 0 || i === data.equityCurve.length - 1)
      }
      if (Array.isArray(data.benchmarkCurve) && data.benchmarkCurve.length > 1000) {
        const step = Math.ceil(data.benchmarkCurve.length / 500)
        data.benchmarkCurve = data.benchmarkCurve.filter((_: unknown, i: number) => i % step === 0 || i === data.benchmarkCurve.length - 1)
      }

      // 附带日志
      data.logs = raw.logs || []

      return data
    } catch { return null }
  })

  ipcMain.handle('backtest:history-delete', async (_event, historyId: string) => {
    const historyDir = join(getHistoryDir(), '..', 'backtest_history')
    const filePath = join(historyDir, `${historyId}.json`)
    if (existsSync(filePath)) {
      const { unlinkSync } = await import('fs')
      unlinkSync(filePath)
      return true
    }
    return false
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
