import Store from 'electron-store'
import type { AppConfig } from '../../src/types'

/** 默认应用配置 */
const defaults: AppConfig = {
  tushareToken: '',
  dataPath: '',
  pythonPath: 'python',
  schedulerInterval: 60,
  realtimeSource: 'eastmoney',
  dataMaintenance: {
    enabled: false,
    dailyTime: '18:00',
    weeklyBasicRefresh: true,
    weeklyFinancialRefresh: true
  }
}

/** electron-store 实例（懒初始化，避免在 app ready 之前访问 app.getPath） */
let _store: Store<AppConfig> | null = null

function getStore(): Store<AppConfig> {
  if (!_store) {
    _store = new Store<AppConfig>({ defaults })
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
    dataMaintenance: store.get('dataMaintenance', defaults.dataMaintenance)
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
