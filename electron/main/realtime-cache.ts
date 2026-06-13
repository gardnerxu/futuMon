import { join } from 'path'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import type { RealtimeQuote } from '../../src/types'
import { getRealtimeDir } from './data-manager'

/** 内存中的实时行情缓存 */
let memoryCache: Map<string, RealtimeQuote> = new Map()

/** 缓存文件路径 */
function getCacheFilePath(): string {
  return join(getRealtimeDir(), 'realtime_cache.json')
}

/** 从缓存文件加载实时数据到内存 */
export function loadRealtimeCache(): void {
  const cacheFile = getCacheFilePath()
  if (!existsSync(cacheFile)) {
    memoryCache.clear()
    return
  }

  try {
    const content = readFileSync(cacheFile, 'utf-8')
    const data = JSON.parse(content) as RealtimeQuote[]
    memoryCache.clear()
    for (const quote of data) {
      memoryCache.set(quote.symbol, quote)
    }
  } catch (err) {
    console.error('加载实时缓存失败:', err)
  }
}

/** 将内存缓存写入文件 */
export function saveRealtimeCache(): void {
  const cacheFile = getCacheFilePath()
  const dir = getRealtimeDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }

  const data = Array.from(memoryCache.values())
  writeFileSync(cacheFile, JSON.stringify(data, null, 2), 'utf-8')
}

/** 更新内存缓存 */
export function updateCache(quotes: RealtimeQuote[]): void {
  for (const quote of quotes) {
    memoryCache.set(quote.symbol, quote)
  }
  saveRealtimeCache()
}

/** 获取指定股票的实时行情 */
export function getRealtimeQuotes(symbols: string[]): RealtimeQuote[] {
  const result: RealtimeQuote[] = []
  for (const symbol of symbols) {
    const quote = memoryCache.get(symbol)
    if (quote) {
      result.push(quote)
    }
  }
  return result
}

/** 获取所有缓存的实时行情 */
export function getAllRealtimeQuotes(): RealtimeQuote[] {
  return Array.from(memoryCache.values())
}

/** 读取缓存文件中的数据（不更新内存缓存） */
export function readCacheFile(): RealtimeQuote[] {
  const cacheFile = getCacheFilePath()
  if (!existsSync(cacheFile)) {
    return []
  }

  try {
    const content = readFileSync(cacheFile, 'utf-8')
    return JSON.parse(content) as RealtimeQuote[]
  } catch {
    return []
  }
}
