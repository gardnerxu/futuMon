import Store from 'electron-store'
import type { AppConfig } from '../../src/types'

/** 默认应用配置 */
const defaults: AppConfig = {
  tushareToken: '',
  dataPath: '',
  pythonPath: 'python3',
  schedulerInterval: 60,
  realtimeSource: 'eastmoney',
  logDir: '',
  dataStartDate: '2010-01-01',
  dataMaintenance: {
    enabled: false,
    dailyTime: '18:00',
    weeklyBasicRefresh: true,
    weeklyFinancialRefresh: true
  },
  fridayRealtime: {
    enabled: true,
    startTime: '14:00',
    interval: 10
  },
  notification: {
    enabled: false,
    type: 'webhook',
    url: '',
    barkKey: '',
    serverChanKey: ''
  }
}

/** electron-store 实例（懒初始化，避免在 app ready 之前访问 app.getPath） */
let _store: Store<AppConfig> | null = null

function getStore(): Store<AppConfig> {
  if (!_store) {
    _store = new Store<AppConfig>({ defaults })
    // ── 存量配置迁移 ──────────────────────────────────────────────────────────
    // 旧版默认值为 2015-01-01，该日期与回测起始日重合，策略 lookback 无法回溯。
    // 升级时自动将其更新为 2010-01-01，以确保策略有足够的预热历史数据。
    const stored = _store.get('dataStartDate', defaults.dataStartDate)
    if (stored === '2015-01-01') {
      _store.set('dataStartDate', '2010-01-01')
    }
  }
  return _store
}

/** 获取完整配置 */
export function getConfig(): AppConfig {
  const store = getStore()
  return {
    tushareToken: store.get('tushareToken', defaults.tushareToken),
    dataPath: store.get('dataPath', defaults.dataPath),
    pythonPath: store.get('pythonPath', defaults.pythonPath),
    schedulerInterval: store.get('schedulerInterval', defaults.schedulerInterval),
    realtimeSource: store.get('realtimeSource', defaults.realtimeSource),
    logDir: store.get('logDir', defaults.logDir),
    dataStartDate: store.get('dataStartDate', defaults.dataStartDate),
    dataMaintenance: store.get('dataMaintenance', defaults.dataMaintenance),
    fridayRealtime: store.get('fridayRealtime', defaults.fridayRealtime),
    notification: store.get('notification', defaults.notification)
  }
}

/** 更新部分配置 */
export function setConfig(partial: Partial<AppConfig>): void {
  const store = getStore()
  for (const [key, value] of Object.entries(partial)) {
    if (value !== undefined) {
      store.set(key as keyof AppConfig, value)
    }
  }
}

/** 获取单个配置项 */
export function getConfigItem<K extends keyof AppConfig>(key: K): AppConfig[K] {
  return getStore().get(key, defaults[key])
}

/** 设置单个配置项 */
export function setConfigItem<K extends keyof AppConfig>(key: K, value: AppConfig[K]): void {
  getStore().set(key, value)
}

export default getStore
