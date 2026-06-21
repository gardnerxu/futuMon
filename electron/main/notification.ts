import { getConfigItem } from './store'
import { logNotification } from './logger'
import type { Signal } from '../../src/types'
import type { NotificationConfig } from '../../src/types'

/** 通知类型 */
type NotifyType = 'webhook' | 'bark' | 'serverchan'

/** 发送策略信号通知 */
export async function notifySignal(signal: Signal): Promise<void> {
  const config = getConfigItem('notification')
  if (!config.enabled) return

  const title = `策略信号: ${signal.action === 'buy' ? '买入' : '卖出'} ${signal.symbol}`
  const body = [
    `动作: ${signal.action === 'buy' ? '买入' : '卖出'}`,
    `股票: ${signal.symbol}`,
    `价格: ${signal.price}`,
    `数量: ${signal.quantity}`,
    `原因: ${signal.reason || '无'}`,
    `时间: ${signal.timestamp}`,
    `策略: ${signal.strategyId}`
  ].join('\n')

  try {
    switch (config.type as NotifyType) {
      case 'webhook':
        await notifyWebhook(config.url, { title, body, signal })
        break
      case 'bark':
        await notifyBark(config.barkKey, title, body)
        break
      case 'serverchan':
        await notifyServerChan(config.serverChanKey, title, body)
        break
      default:
        logNotification.warn(`未知通知类型: ${config.type}`)
    }
  } catch (err) {
    logNotification.error(`通知发送失败: ${(err as Error).message}`)
  }
}

/** Webhook 通知 */
async function notifyWebhook(url: string, payload: { title: string; body: string; signal: Signal }): Promise<void> {
  if (!url) {
    logNotification.warn('Webhook URL 未配置')
    return
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })

  if (!response.ok) {
    throw new Error(`Webhook 返回 HTTP ${response.status}`)
  }

  logNotification.info(`Webhook 通知已发送: ${payload.title}`)
}

/** Bark 通知（iOS 推送） */
async function notifyBark(key: string, title: string, body: string): Promise<void> {
  if (!key) {
    logNotification.warn('Bark Key 未配置')
    return
  }

  const url = `https://api.day.app/${encodeURIComponent(key)}/${encodeURIComponent(title)}/${encodeURIComponent(body)}`
  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Bark 返回 HTTP ${response.status}`)
  }

  logNotification.info(`Bark 通知已发送: ${title}`)
}

/** Server酱 通知 */
async function notifyServerChan(sendKey: string, title: string, body: string): Promise<void> {
  if (!sendKey) {
    logNotification.warn('Server酱 SendKey 未配置')
    return
  }

  const url = `https://sctapi.ftqq.com/${encodeURIComponent(sendKey)}.send`
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `title=${encodeURIComponent(title)}&desp=${encodeURIComponent(body)}`
  })

  if (!response.ok) {
    throw new Error(`Server酱返回 HTTP ${response.status}`)
  }

  logNotification.info(`Server酱通知已发送: ${title}`)
}
