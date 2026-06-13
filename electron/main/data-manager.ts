import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'fs'
import { parse } from 'csv-parse/sync'
import type { StockOverview, DataOverview } from '../../src/types'
import { getConfigItem } from './store'

/** 确保数据目录存在 */
function ensureDataDir(subdir: string): string {
  const dataPath = getConfigItem('dataPath')
  const dir = join(dataPath, subdir)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  return dir
}

/** 获取历史数据目录 */
export function getHistoryDir(): string {
  return ensureDataDir('history')
}

/** 获取实时数据目录 */
export function getRealtimeDir(): string {
  return ensureDataDir('realtime')
}

/** 获取账户数据目录 */
export function getAccountDir(): string {
  return ensureDataDir('account')
}

/** 获取策略根目录 */
export function getStrategiesDir(): string {
  return ensureDataDir('strategies')
}

/** 解析单个 CSV 文件，返回 StockOverview */
export function parseStockCsv(filePath: string): StockOverview | null {
  if (!existsSync(filePath)) {
    return null
  }

  try {
    const content = readFileSync(filePath, 'utf-8')
    const records: string[][] = parse(content, {
      columns: false,
      skip_empty_lines: true,
      trim: true
    })

    if (records.length < 2) {
      return null
    }

    // 第一行是标题行，跳过
    const dataRows = records.slice(1)
    const totalRows = dataRows.length

    if (totalRows === 0) {
      return null
    }

    const symbol = filePath.split(/[/\\]/).pop()?.replace('.csv', '') || ''
    const startDate = dataRows[0][0] || ''
    const endDate = dataRows[totalRows - 1][0] || ''

    // 检查缺失日期
    const missingDates = findMissingDates(dataRows.map((r) => r[0]))

    const stat = statSync(filePath)
    const lastUpdate = stat.mtime.toISOString()

    return {
      symbol,
      name: symbol,
      startDate,
      endDate,
      totalRows,
      missingDates,
      lastUpdate
    }
  } catch (err) {
    console.error(`解析 CSV 文件失败: ${filePath}`, err)
    return null
  }
}

/** 查找缺失的交易日日期 */
function findMissingDates(dates: string[]): string[] {
  if (dates.length < 2) return []

  const missing: string[] = []
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1])
    const curr = new Date(dates[i])
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24))

    // 如果间隔超过 3 天（考虑周末），检查中间是否有缺失
    if (diffDays > 3) {
      let d = new Date(prev)
      d.setDate(d.getDate() + 1)
      while (d < curr) {
        const dayOfWeek = d.getDay()
        // 跳过周末
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          const dateStr = d.toISOString().split('T')[0]
          if (!dates.includes(dateStr)) {
            missing.push(dateStr)
          }
        }
        d.setDate(d.getDate() + 1)
      }
    }
  }

  return missing
}

/** 获取所有股票的概况信息 */
export function getAllStockOverviews(): StockOverview[] {
  const historyDir = getHistoryDir()
  if (!existsSync(historyDir)) {
    return []
  }

  const files = readdirSync(historyDir).filter((f) => f.endsWith('.csv'))
  const overviews: StockOverview[] = []

  for (const file of files) {
    const overview = parseStockCsv(join(historyDir, file))
    if (overview) {
      overviews.push(overview)
    }
  }

  return overviews
}

/** 获取数据概况汇总 */
export function getDataOverview(): DataOverview {
  const stocks = getAllStockOverviews()

  if (stocks.length === 0) {
    return {
      totalStocks: 0,
      dateRange: { start: '', end: '' },
      missingStats: [],
      updateFrequency: '未更新'
    }
  }

  const startDates = stocks.map((s) => s.startDate).filter(Boolean).sort()
  const endDates = stocks.map((s) => s.endDate).filter(Boolean).sort()

  const missingStats = stocks
    .filter((s) => s.missingDates.length > 0)
    .map((s) => ({ symbol: s.symbol, count: s.missingDates.length }))
    .sort((a, b) => b.count - a.count)

  return {
    totalStocks: stocks.length,
    dateRange: {
      start: startDates[0] || '',
      end: endDates[endDates.length - 1] || ''
    },
    missingStats,
    updateFrequency: '每日更新'
  }
}

/** 读取 JSON 文件 */
export function readJsonFile<T>(filePath: string, defaultValue: T): T {
  if (!existsSync(filePath)) {
    return defaultValue
  }
  try {
    const content = readFileSync(filePath, 'utf-8')
    return JSON.parse(content) as T
  } catch {
    return defaultValue
  }
}

/** 写入 JSON 文件 */
export function writeJsonFile<T>(filePath: string, data: T): void {
  const dir = join(filePath, '..')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
}

/** 检查数据完整性 */
export function checkDataIntegrity(): { missing: Record<string, string[]> } {
  const stocks = getAllStockOverviews()
  const missing: Record<string, string[]> = {}

  for (const stock of stocks) {
    if (stock.missingDates.length > 0) {
      missing[stock.symbol] = stock.missingDates
    }
  }

  return { missing }
}
