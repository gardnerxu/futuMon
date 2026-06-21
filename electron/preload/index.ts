import { contextBridge, ipcRenderer } from 'electron'
import type {
  DataOverview,
  StockOverview,
  Strategy,
  Signal,
  RealtimeQuote,
  Position,
  Balance,
  AppConfig,
  BacktestParams,
  BacktestResult,
  ProgressInfo,
  DataMaintenanceConfig
} from '../../src/types'

/** 通过 contextBridge 暴露给渲染进程的 API */
const api = {
  // 目录操作
  /** 弹出系统目录选择对话框 */
  dialogOpenDirectory: (title?: string, defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:open-directory', title, defaultPath),

  /** 在系统文件管理器中打开目录 */
  shellOpenPath: (path: string): Promise<boolean> =>
    ipcRenderer.invoke('shell:open-path', path),

  // 数据相关
  dataGetOverview: (): Promise<DataOverview> =>
    ipcRenderer.invoke('data:get-overview'),

  dataGetStocks: (): Promise<StockOverview[]> =>
    ipcRenderer.invoke('data:get-stocks'),

  dataRefresh: (): Promise<void> =>
    ipcRenderer.invoke('data:refresh'),

  /** 仅刷新股票列表（securities.json） */
  dataRefreshSecurities: (): Promise<boolean> =>
    ipcRenderer.invoke('data:refresh-securities'),

  dataCheckIntegrity: (): Promise<{ missing: Record<string, string[]> }> =>
    ipcRenderer.invoke('data:check-integrity'),

  /** 获取单只股票的详细数据（摘要信息+财务预览，不含全量日线） */
  dataGetStockDetail: (symbol: string): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('data:get-stock-detail', symbol),

  /** 按需加载日线K线数据（支持偏移/数量/日期范围） */
  dataGetDailyData: (symbol: string, options?: { offset?: number; limit?: number; startDate?: string; endDate?: string }): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('data:get-daily-data', symbol, options),

  /** 增量下载 / 强制重新下载（仅针对本地已有股票） */
  dataUpdateHistory: (options?: { forceRedownload?: boolean }): Promise<ProgressInfo> =>
    ipcRenderer.invoke('data:update-history', options),

  /** 指定日期范围下载历史数据 */
  dataDownloadRange: (startDate: string, endDate: string): Promise<ProgressInfo> =>
    ipcRenderer.invoke('data:download-range', startDate, endDate),

  /** 获取数据维护调度配置 */
  dataMaintenanceConfigGet: (): Promise<DataMaintenanceConfig> =>
    ipcRenderer.invoke('data:maintenance-config:get'),

  /** 设置数据维护调度配置 */
  dataMaintenanceConfigSet: (config: DataMaintenanceConfig): Promise<void> =>
    ipcRenderer.invoke('data:maintenance-config:set', config),

  /** 手动触发一次数据维护 */
  dataMaintenanceTrigger: (): Promise<void> =>
    ipcRenderer.invoke('data:maintenance:trigger'),

  // 策略相关
  strategyList: (): Promise<Strategy[]> =>
    ipcRenderer.invoke('strategy:list'),

  strategyGet: (id: string): Promise<Strategy> =>
    ipcRenderer.invoke('strategy:get', id),

  strategyCreate: (name: string, folder: string): Promise<Strategy> =>
    ipcRenderer.invoke('strategy:create', name, folder),

  strategyToggle: (id: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('strategy:toggle', id, enabled),

  strategyDelete: (id: string): Promise<boolean> =>
    ipcRenderer.invoke('strategy:delete', id),

  /** 打开策略源码目录 */
  strategyOpenFolder: (id: string): Promise<{ success: boolean; error?: string }> =>
    ipcRenderer.invoke('strategy:open-folder', id),

  /** 获取策略源码文件路径 */
  strategyGetSourcePath: (id: string): Promise<{ folder: string; sourceFile: string | null; exists: boolean } | null> =>
    ipcRenderer.invoke('strategy:get-source-path', id),

  strategyGetSignals: (id: string, limit?: number): Promise<Signal[]> =>
    ipcRenderer.invoke('strategy:get-signals', id, limit),

  strategyGetLog: (id: string): Promise<string> =>
    ipcRenderer.invoke('strategy:get-log', id),

  /** 读取策略源码 */
  strategyReadSource: (id: string): Promise<{ content: string; exists: boolean }> =>
    ipcRenderer.invoke('strategy:read-source', id),

  /** 保存策略源码 */
  strategyWriteSource: (id: string, content: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('strategy:write-source', id, content),

  /** 获取版本列表 */
  strategyVersionList: (id: string): Promise<Array<{ id: string; label: string; timestamp: string; date: string }>> =>
    ipcRenderer.invoke('strategy:version-list', id),

  /** 创建版本标签 */
  strategyVersionCreate: (id: string, label: string): Promise<{ success: boolean; version?: { id: string; label: string; timestamp: string; date: string }; error?: string }> =>
    ipcRenderer.invoke('strategy:version-create', id, label),

  /** 恢复到指定版本 */
  strategyVersionRestore: (id: string, versionId: string): Promise<{ success: boolean; content?: string; error?: string }> =>
    ipcRenderer.invoke('strategy:version-restore', id, versionId),

  /** 查看指定版本的内容 */
  strategyVersionGetContent: (id: string, versionId: string): Promise<{ content: string; exists: boolean }> =>
    ipcRenderer.invoke('strategy:version-get-content', id, versionId),

  // 调度器
  schedulerStart: (): Promise<void> =>
    ipcRenderer.invoke('scheduler:start'),

  schedulerStop: (): Promise<void> =>
    ipcRenderer.invoke('scheduler:stop'),

  schedulerStatus: (): Promise<{ running: boolean; nextRun: string }> =>
    ipcRenderer.invoke('scheduler:status'),

  // 实时行情
  realtimeGet: (symbols: string[]): Promise<RealtimeQuote[]> =>
    ipcRenderer.invoke('realtime:get', symbols),

  realtimeRefresh: (): Promise<void> =>
    ipcRenderer.invoke('realtime:refresh'),

  // 账户
  accountGetPositions: (): Promise<Position[]> =>
    ipcRenderer.invoke('account:get-positions'),

  accountGetBalance: (): Promise<Balance> =>
    ipcRenderer.invoke('account:get-balance'),

  accountUpdatePosition: (position: Position): Promise<void> =>
    ipcRenderer.invoke('account:update-position', position),

  accountUpdateBalance: (balance: Balance): Promise<void> =>
    ipcRenderer.invoke('account:update-balance', balance),

  // 配置
  configGet: (): Promise<AppConfig> =>
    ipcRenderer.invoke('config:get'),

  configSet: (config: Partial<AppConfig>): Promise<void> =>
    ipcRenderer.invoke('config:set', config),

  // 回测
  backtestRun: (params: BacktestParams): Promise<BacktestResult> =>
    ipcRenderer.invoke('backtest:run', params),

  backtestHistoryList: (): Promise<Array<{ id: string; strategyId: string; strategyName: string; params: Record<string, unknown>; summary: Record<string, unknown>; timestamp: string }>> =>
    ipcRenderer.invoke('backtest:history-list'),

  backtestHistoryGet: (historyId: string): Promise<BacktestResult | null> =>
    ipcRenderer.invoke('backtest:history-get', historyId),

  backtestHistoryDelete: (historyId: string): Promise<boolean> =>
    ipcRenderer.invoke('backtest:history-delete', historyId),

  // 事件监听（主进程 → 渲染进程）
  onDataRefreshProgress: (callback: (progress: ProgressInfo) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ProgressInfo) => callback(data)
    ipcRenderer.on('data:refresh-progress', handler)
    return () => ipcRenderer.removeListener('data:refresh-progress', handler)
  },

  onBacktestProgress: (callback: (progress: ProgressInfo) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ProgressInfo) => callback(data)
    ipcRenderer.on('backtest:progress', handler)
    return () => ipcRenderer.removeListener('backtest:progress', handler)
  },

  onBacktestLog: (callback: (line: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: string) => callback(data)
    ipcRenderer.on('backtest:log', handler)
    return () => ipcRenderer.removeListener('backtest:log', handler)
  },

  onStrategySignal: (callback: (signal: Signal) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: Signal) => callback(data)
    ipcRenderer.on('strategy:signal', handler)
    return () => ipcRenderer.removeListener('strategy:signal', handler)
  },

  onSchedulerTick: (callback: (timestamp: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: string) => callback(data)
    ipcRenderer.on('scheduler:tick', handler)
    return () => ipcRenderer.removeListener('scheduler:tick', handler)
  },

  onRealtimeUpdate: (callback: (quotes: RealtimeQuote[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: RealtimeQuote[]) => callback(data)
    ipcRenderer.on('realtime:update', handler)
    return () => ipcRenderer.removeListener('realtime:update', handler)
  },

  onPythonLog: (callback: (log: { source: string; message: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { source: string; message: string }) => callback(data)
    ipcRenderer.on('python:log', handler)
    return () => ipcRenderer.removeListener('python:log', handler)
  },

  /** 数据维护任务开始事件 */
  onDataMaintenanceStarted: (callback: (data: { time: string; type: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; type: string }) => callback(data)
    ipcRenderer.on('data:maintenance-started', handler)
    return () => ipcRenderer.removeListener('data:maintenance-started', handler)
  },

  /** 数据维护任务完成事件 */
  onDataMaintenanceCompleted: (callback: (data: { time: string; type: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; type: string }) => callback(data)
    ipcRenderer.on('data:maintenance-completed', handler)
    return () => ipcRenderer.removeListener('data:maintenance-completed', handler)
  },

  /** 数据维护任务错误事件 */
  onDataMaintenanceError: (callback: (data: { time: string; error: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; error: string }) => callback(data)
    ipcRenderer.on('data:maintenance-error', handler)
    return () => ipcRenderer.removeListener('data:maintenance-error', handler)
  },

  /** 手动下载任务完成事件（成功或失败） */
  onDataDownloadCompleted: (callback: (data: { success: boolean; error?: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { success: boolean; error?: string }) => callback(data)
    ipcRenderer.on('data:download-completed', handler)
    return () => ipcRenderer.removeListener('data:download-completed', handler)
  }
}

export type ElectronAPI = typeof api

contextBridge.exposeInMainWorld('api', api)
