import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import {
  Box,
  Typography,
  TextField,
  Stack,
  Chip,
  Tooltip,
  IconButton,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup
} from '@mui/material'
import { ZoomIn as ZoomInIcon, ZoomOut as ZoomOutIcon, Warning as WarningIcon } from '@mui/icons-material'

/** K线数据点 */
export interface KLineData {
  date: string
  open: number
  high: number
  low: number
  close: number
  volume: number
  amount?: number
  /** 是否为缺失数据（自动补全的占位点） */
  isMissing?: boolean
}

/** 周期类型 */
type Period = 'day' | 'week' | 'month'

/** 成对买卖（一次完整的买入→卖出闭环），用于在 K 线上连线并标注盈亏 */
export interface TradePair {
  /** 买入日期 */
  buyDate: string
  /** 卖出日期 */
  sellDate: string
  /** 买入价 */
  buyPrice: number
  /** 卖出价 */
  sellPrice: number
  /** 本次配对的股数 */
  quantity: number
  /** 盈亏金额（含数量，正为盈利） */
  profit: number
  /** 盈亏百分比（基于买入价） */
  profitPct: number
  /** 买入时占总权益的仓位比例（百分比，可选） */
  positionPct?: number
}

interface KLineChartProps {
  data: KLineData[]
  missingDates: string[]
  symbol: string
  name: string
  /** 日期范围筛选 */
  startDate?: string
  endDate?: string
  onDateRangeChange?: (start: string, end: string) => void
  height?: number
  /** 是否正在加载更多历史数据 */
  loadingMore?: boolean
  /** 当滚动到数据开头时触发，用于加载更早的数据 */
  onScrollToStart?: () => void
  /** 初始定位日期：打开时自动滚动到该日期附近（约 60% 处） */
  initialDate?: string
  /** 买卖信号标记，用于回测 K 线图叠加显示买卖点 */
  tradeSignals?: { date: string; action: 'buy' | 'sell'; price: number }[]
  /** 成对买卖连线，用于回测 K 线图叠加显示盈亏闭环 */
  tradePairs?: TradePair[]
  /** 跳转定位日期：配合 focusNonce 使用，nonce 变化时强制将视图居中到该日期 */
  focusDate?: string
  /** 跳转触发计数：每次变化（即使 focusDate 相同）都会重新定位 */
  focusNonce?: number
}

/** 中国股市配色：涨红跌绿 */
const COLORS = {
  up: '#ef5350',
  upFill: '#ef5350',
  down: '#26a69a',
  downFill: '#26a69a',
  missing: '#ff9800',
  missingBg: 'rgba(255,152,0,0.15)',
  grid: 'rgba(0,0,0,0.06)',
  gridText: '#999',
  crosshair: 'rgba(0,0,0,0.25)',
  volumeUp: 'rgba(239,83,80,0.4)',
  volumeDown: 'rgba(38,166,154,0.4)',
  bg: '#fff',
  ma5: '#2196f3',
  ma10: '#ff9800',
  ma20: '#9c27b0',
  // 迷你图
  miniLine: 'rgba(33,150,243,0.65)',
  miniFill: 'rgba(33,150,243,0.12)',
  miniBg: '#fafafa',
  miniWindowFill: 'rgba(33,150,243,0.38)',
  miniWindowBorder: '#1565c0',
  miniMaskFill: 'rgba(0,0,0,0.10)'
}

/** 计算移动平均线 */
function calcMA(data: KLineData[], period: number): (number | null)[] {
  return data.map((_, i) => {
    if (i < period - 1) return null
    let sum = 0
    for (let j = i - period + 1; j <= i; j++) {
      sum += data[j].close
    }
    return sum / period
  })
}

/** 按周/月聚合 K 线数据 */
function aggregateByPeriod(data: KLineData[], period: Period): KLineData[] {
  if (period === 'day' || data.length === 0) return data

  const getKey = (dateStr: string): string => {
    // 兼容形如 'YYYY-MM-DD' 或 'YYYY/MM/DD'
    const ymd = dateStr.replace(/\//g, '-').slice(0, 10)
    const [y, m, d] = ymd.split('-').map(Number)
    if (!y || !m || !d) return dateStr
    if (period === 'month') {
      return `${y}-${String(m).padStart(2, '0')}`
    }
    // ISO 周
    const dt = new Date(Date.UTC(y, m - 1, d))
    const dayNum = (dt.getUTCDay() + 6) % 7 // 周一=0
    dt.setUTCDate(dt.getUTCDate() - dayNum + 3) // 移动到本周四
    const firstThursday = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4))
    const weekNo =
      1 +
      Math.round(
        ((dt.getTime() - firstThursday.getTime()) / 86400000 -
          3 +
          ((firstThursday.getUTCDay() + 6) % 7)) /
          7
      )
    return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`
  }

  const result: KLineData[] = []
  let bucket: KLineData[] = []
  let bucketKey = ''

  const flush = () => {
    if (bucket.length === 0) return
    const open = bucket[0].open
    const close = bucket[bucket.length - 1].close
    let high = -Infinity
    let low = Infinity
    let volume = 0
    let amount = 0
    let missingAny = false
    for (const k of bucket) {
      if (k.high > high) high = k.high
      if (k.low < low) low = k.low
      volume += k.volume
      amount += k.amount || 0
      if (k.isMissing) missingAny = true
    }
    result.push({
      date: bucket[bucket.length - 1].date,
      open,
      high,
      low,
      close,
      volume,
      amount,
      isMissing: missingAny
    })
  }

  for (const k of data) {
    const key = getKey(k.date)
    if (key !== bucketKey) {
      flush()
      bucket = []
      bucketKey = key
    }
    bucket.push(k)
  }
  flush()
  return result
}

/** K线图组件（纯 Canvas 渲染） */
const KLineChart: React.FC<KLineChartProps> = ({
  data,
  missingDates,
  symbol,
  name,
  startDate,
  endDate,
  height = 520,
  loadingMore = false,
  onScrollToStart,
  initialDate,
  tradeSignals,
  tradePairs,
  focusDate,
  focusNonce,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const miniRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [canvasWidth, setCanvasWidth] = useState(800)
  const [visibleCount, setVisibleCount] = useState(120)
  const [scrollOffset, setScrollOffset] = useState(0)
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const [localStart, setLocalStart] = useState(startDate || '')
  const [localEnd, setLocalEnd] = useState(endDate || '')
  const [period, setPeriod] = useState<Period>('day')

  // 迷你图交互状态
  const dragStateRef = useRef<{
    mode: 'none' | 'drag' | 'resize-left' | 'resize-right'
    startX: number
    startOffset: number
    startCount: number
  }>({ mode: 'none', startX: 0, startOffset: 0, startCount: 0 })
  /** 记录已完成初始定位的 initialDate，避免每次 periodData 变化都重新滚动 */
  const lastInitialDateRef = useRef<string | undefined>(undefined)

  // 当外部 prop 变化时同步到 local 状态
  useEffect(() => {
    if (startDate !== undefined) setLocalStart(startDate)
  }, [startDate])
  useEffect(() => {
    if (endDate !== undefined) setLocalEnd(endDate)
  }, [endDate])

  // 排序去重：CSV 原始数据或多批次拼接可能乱序/重复，
  // 必须先按日期升序并按日期去重，否则 K 线顺序错乱、周/月聚合会重复分桶
  const sortedData = useMemo(() => {
    if (data.length === 0) return data
    const map = new Map<string, KLineData>()
    for (const d of data) {
      // 后出现的覆盖先出现的（同日去重）
      map.set(d.date, d)
    }
    return Array.from(map.values()).sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0
    )
  }, [data])

  // 筛选日期范围
  const filteredData = useMemo(() => {
    let d = sortedData
    if (localStart) d = d.filter((item) => item.date >= localStart)
    if (localEnd) d = d.filter((item) => item.date <= localEnd)
    return d
  }, [sortedData, localStart, localEnd])

  // 标记缺失数据
  const enrichedData = useMemo(() => {
    const missingSet = new Set(missingDates)
    return filteredData.map((item) => ({
      ...item,
      isMissing: missingSet.has(item.date)
    }))
  }, [filteredData, missingDates])

  // 按周期聚合
  const periodData = useMemo(() => aggregateByPeriod(enrichedData, period), [enrichedData, period])

  // 切换周期时重置视图为最新窗口
  useEffect(() => {
    setScrollOffset(Math.max(0, periodData.length - visibleCount))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period])

  // 可见数据窗口
  const visibleData = useMemo(() => {
    const total = periodData.length
    if (total <= visibleCount) return periodData
    const start = Math.max(0, Math.min(scrollOffset, total - visibleCount))
    return periodData.slice(start, start + visibleCount)
  }, [periodData, visibleCount, scrollOffset])

  // MA 线
  const ma5 = useMemo(() => calcMA(visibleData, 5), [visibleData])
  const ma10 = useMemo(() => calcMA(visibleData, 10), [visibleData])
  const ma20 = useMemo(() => calcMA(visibleData, 20), [visibleData])

  // 数据增长后默认贴到右侧（最新）
  useEffect(() => {
    if (periodData.length > visibleCount) {
      setScrollOffset((prev) => {
        // 如果之前已贴到右侧，则继续贴右侧
        const prevTotal = prev + visibleCount
        const isAtRight = prevTotal >= periodData.length - 1
        return isAtRight ? periodData.length - visibleCount : prev
      })
    }
  }, [periodData.length, visibleCount])

  // 初始定位到指定日期（优先级高于"贴右侧"，在其之后执行）
  useEffect(() => {
    if (!initialDate || periodData.length === 0) return
    // initialDate 未变时不重复定位
    if (lastInitialDateRef.current === initialDate) return
    const idx = periodData.findIndex(d => d.date >= initialDate)
    const targetIdx = idx >= 0 ? idx : periodData.length - 1
    // 让目标日期出现在视窗约 60% 处，给前后都留足背景
    const targetOffset = Math.max(
      0,
      Math.min(periodData.length - visibleCount, targetIdx - Math.floor(visibleCount * 0.6))
    )
    setScrollOffset(targetOffset)
    lastInitialDateRef.current = initialDate
  }, [initialDate, periodData.length, visibleCount])

  // 外部点击交易列表触发的"跳转定位"：focusNonce 变化时，将目标日期居中到视窗
  useEffect(() => {
    if (!focusDate || periodData.length === 0) return
    const idx = periodData.findIndex(d => d.date >= focusDate)
    const targetIdx = idx >= 0 ? idx : periodData.length - 1
    const targetOffset = Math.max(
      0,
      Math.min(periodData.length - visibleCount, targetIdx - Math.floor(visibleCount * 0.5))
    )
    setScrollOffset(targetOffset)
    // 仅在 focusNonce 变化时触发，故意不依赖其他值
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce])

  // 阻止滚轮事件冒泡 + 滚动加载更多
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handler = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        setVisibleCount((prev) => {
          const delta = e.deltaY > 0 ? 20 : -20
          return Math.max(20, Math.min(500, prev + delta))
        })
      } else {
        setScrollOffset((prev) => {
          const delta = e.deltaY > 0 ? 10 : -10
          const total = periodData.length
          const newOffset = Math.max(0, Math.min(total - visibleCount, prev + delta))
          if (newOffset <= 0 && onScrollToStart && !loadingMore) {
            setTimeout(() => onScrollToStart(), 0)
          }
          return newOffset
        })
      }
    }
    el.addEventListener('wheel', handler, { passive: false })
    return () => el.removeEventListener('wheel', handler)
  }, [periodData.length, visibleCount, onScrollToStart, loadingMore])

  // 监听容器宽度
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasWidth(Math.floor(entry.contentRect.width))
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // 主图高度（扣除底部迷你图 60px + 间距）
  const MINI_HEIGHT = 64
  const MAIN_GAP = 6
  const mainHeight = Math.max(220, height - MINI_HEIGHT - MAIN_GAP)

  // 绘制主K线图
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || visibleData.length === 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const w = canvasWidth
    const h = mainHeight
    canvas.width = w * dpr
    canvas.height = h * dpr
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(dpr, dpr)

    const padding = { top: 10, right: 70, bottom: 22, left: 10 }
    const volumeHeight = 60
    const chartTop = padding.top
    const chartBottom = h - padding.bottom - volumeHeight - 10
    const chartHeight = chartBottom - chartTop
    const volumeTop = chartBottom + 10
    const volumeBottom = h - padding.bottom
    const chartWidth = w - padding.left - padding.right
    const barWidth = Math.max(1, chartWidth / visibleData.length)
    const bodyWidth = Math.max(1, barWidth * 0.7)

    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, w, h)

    let priceMin = Infinity
    let priceMax = -Infinity
    let volMax = 0
    for (const d of visibleData) {
      if (d.low < priceMin) priceMin = d.low
      if (d.high > priceMax) priceMax = d.high
      if (d.volume > volMax) volMax = d.volume
    }
    const priceRange = priceMax - priceMin || 1
    priceMin -= priceRange * 0.05
    priceMax += priceRange * 0.05
    const totalPriceRange = priceMax - priceMin

    const priceToY = (price: number) =>
      chartTop + (1 - (price - priceMin) / totalPriceRange) * chartHeight
    const volumeToY = (vol: number) => volumeBottom - (vol / (volMax || 1)) * volumeHeight

    // 网格
    ctx.strokeStyle = COLORS.grid
    ctx.lineWidth = 0.5
    const gridLines = 5
    for (let i = 0; i <= gridLines; i++) {
      const y = chartTop + (chartHeight / gridLines) * i
      ctx.beginPath()
      ctx.moveTo(padding.left, y)
      ctx.lineTo(w - padding.right, y)
      ctx.stroke()
      const price = priceMax - (totalPriceRange / gridLines) * i
      ctx.fillStyle = COLORS.gridText
      ctx.font = '11px monospace'
      ctx.textAlign = 'left'
      ctx.fillText(price.toFixed(2), w - padding.right + 5, y + 4)
    }

    // MA 线
    const drawMALine = (maData: (number | null)[], color: string) => {
      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      let started = false
      for (let i = 0; i < maData.length; i++) {
        const val = maData[i]
        if (val === null) continue
        const x = padding.left + i * barWidth + barWidth / 2
        const y = priceToY(val)
        if (!started) {
          ctx.moveTo(x, y)
          started = true
        } else {
          ctx.lineTo(x, y)
        }
      }
      ctx.stroke()
    }
    drawMALine(ma5, COLORS.ma5)
    drawMALine(ma10, COLORS.ma10)
    drawMALine(ma20, COLORS.ma20)

    // K 线 + 成交量
    for (let i = 0; i < visibleData.length; i++) {
      const d = visibleData[i]
      const x = padding.left + i * barWidth + barWidth / 2
      const isUp = d.close >= d.open
      const color = isUp ? COLORS.up : COLORS.down

      if (d.isMissing) {
        ctx.fillStyle = COLORS.missingBg
        ctx.fillRect(padding.left + i * barWidth, chartTop, barWidth, chartHeight)
      }

      ctx.strokeStyle = color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, priceToY(d.high))
      ctx.lineTo(x, priceToY(d.low))
      ctx.stroke()

      const bodyTop = priceToY(Math.max(d.open, d.close))
      const bodyBottom = priceToY(Math.min(d.open, d.close))
      const bodyHeight = Math.max(1, bodyBottom - bodyTop)
      ctx.fillStyle = isUp ? COLORS.upFill : COLORS.downFill
      ctx.fillRect(x - bodyWidth / 2, bodyTop, bodyWidth, bodyHeight)

      if (d.isMissing) {
        ctx.fillStyle = COLORS.missing
        ctx.beginPath()
        ctx.moveTo(x, chartTop)
        ctx.lineTo(x - 4, chartTop + 8)
        ctx.lineTo(x + 4, chartTop + 8)
        ctx.closePath()
        ctx.fill()
      }

      if (d.volume > 0) {
        const volY = volumeToY(d.volume)
        ctx.fillStyle = isUp ? COLORS.volumeUp : COLORS.volumeDown
        ctx.fillRect(x - bodyWidth / 2, volY, bodyWidth, volumeBottom - volY)
      }
    }

    // X 轴日期标签
    ctx.fillStyle = COLORS.gridText
    ctx.font = '10px monospace'
    ctx.textAlign = 'center'
    const labelInterval = Math.max(1, Math.floor(visibleData.length / 8))
    for (let i = 0; i < visibleData.length; i += labelInterval) {
      const x = padding.left + i * barWidth + barWidth / 2
      const dateLabel = period === 'month' ? visibleData[i].date.slice(0, 7) : visibleData[i].date.slice(5)
      ctx.fillText(dateLabel, x, h - padding.bottom + 14)
    }

    // 买卖信号标记（回测叠加）
    if (tradeSignals && tradeSignals.length > 0) {
      // 建立 date→visibleIndex 快速查找表
      const dateToIdx = new Map<string, number>()
      for (let i = 0; i < visibleData.length; i++) {
        dateToIdx.set(visibleData[i].date, i)
      }
      for (const sig of tradeSignals) {
        const idx = dateToIdx.get(sig.date)
        if (idx == null) continue
        const d = visibleData[idx]
        const x = padding.left + idx * barWidth + barWidth / 2
        // 三角尺寸跟随 barWidth 自适应
        const sz = Math.max(4, Math.min(9, barWidth * 0.55))
        const gap = 3
        if (sig.action === 'buy') {
          // 买入：红色向上三角 ▲，绘制在 K 线低点下方
          const tipY = priceToY(d.low) + gap
          ctx.fillStyle = COLORS.up
          ctx.beginPath()
          ctx.moveTo(x, tipY)
          ctx.lineTo(x - sz, tipY + sz * 1.6)
          ctx.lineTo(x + sz, tipY + sz * 1.6)
          ctx.closePath()
          ctx.fill()
        } else {
          // 卖出：绿色向下三角 ▽，绘制在 K 线高点上方
          const tipY = priceToY(d.high) - gap
          ctx.fillStyle = COLORS.down
          ctx.beginPath()
          ctx.moveTo(x, tipY)
          ctx.lineTo(x - sz, tipY - sz * 1.6)
          ctx.lineTo(x + sz, tipY - sz * 1.6)
          ctx.closePath()
          ctx.fill()
        }
      }
    }

    // 成对买卖连线（盈亏闭环）— 绘制在买卖点之上，比较显眼
    if (tradePairs && tradePairs.length > 0 && visibleData.length > 0) {
      const dateToIdx = new Map<string, number>()
      for (let i = 0; i < visibleData.length; i++) {
        dateToIdx.set(visibleData[i].date, i)
      }
      const firstDate = visibleData[0].date
      const lastDate = visibleData[visibleData.length - 1].date
      const leftX = padding.left
      const rightX = w - padding.right
      const clampY = (y: number) => Math.max(chartTop + 2, Math.min(chartBottom - 2, y))
      const xForDate = (date: string): number => {
        const idx = dateToIdx.get(date)
        if (idx != null) return padding.left + idx * barWidth + barWidth / 2
        return date < firstDate ? leftX : rightX
      }

      // 圆角矩形辅助
      const roundRect = (x: number, y: number, rw: number, rh: number, r: number) => {
        ctx.beginPath()
        ctx.moveTo(x + r, y)
        ctx.arcTo(x + rw, y, x + rw, y + rh, r)
        ctx.arcTo(x + rw, y + rh, x, y + rh, r)
        ctx.arcTo(x, y + rh, x, y, r)
        ctx.arcTo(x, y, x + rw, y, r)
        ctx.closePath()
      }

      const GAIN = '#e53935'   // 盈利：红
      const LOSS = '#2e9e7b'   // 亏损：绿

      for (const p of tradePairs) {
        // 整段都在可视窗口左侧或右侧之外则跳过
        if (p.sellDate < firstDate) continue
        if (p.buyDate > lastDate) continue

        const xBuy = xForDate(p.buyDate)
        const xSell = xForDate(p.sellDate)
        const yBuy = clampY(priceToY(p.buyPrice))
        const ySell = clampY(priceToY(p.sellPrice))
        const win = p.profit >= 0
        const color = win ? GAIN : LOSS

        // 半透明光晕（增强显眼度）
        ctx.strokeStyle = win ? 'rgba(229,57,53,0.22)' : 'rgba(46,158,123,0.22)'
        ctx.lineWidth = 7
        ctx.setLineDash([])
        ctx.beginPath()
        ctx.moveTo(xBuy, yBuy)
        ctx.lineTo(xSell, ySell)
        ctx.stroke()

        // 主连线（虚线）
        ctx.strokeStyle = color
        ctx.lineWidth = 2.5
        ctx.setLineDash([7, 4])
        ctx.beginPath()
        ctx.moveTo(xBuy, yBuy)
        ctx.lineTo(xSell, ySell)
        ctx.stroke()
        ctx.setLineDash([])

        // 端点圆圈
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(xBuy, yBuy, 3, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(xSell, ySell, 3, 0, Math.PI * 2)
        ctx.fill()

        // 卖出端箭头
        const ang = Math.atan2(ySell - yBuy, xSell - xBuy)
        const ah = 7
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.moveTo(xSell, ySell)
        ctx.lineTo(xSell - ah * Math.cos(ang - 0.4), ySell - ah * Math.sin(ang - 0.4))
        ctx.lineTo(xSell - ah * Math.cos(ang + 0.4), ySell - ah * Math.sin(ang + 0.4))
        ctx.closePath()
        ctx.fill()

        // 中点盈亏标签
        const sign = p.profit >= 0 ? '+' : ''
        const pctText = `${sign}${p.profitPct.toFixed(1)}%`
        const profitText = `${sign}${Math.round(p.profit).toLocaleString()}`
        const posText = p.positionPct != null ? ` · 仓${p.positionPct.toFixed(0)}%` : ''
        const label = `${pctText}  ¥${profitText}${posText}`
        ctx.font = 'bold 11px monospace'
        const tw = ctx.measureText(label).width
        const padX = 6
        const boxW = tw + padX * 2
        const boxH = 18
        let mx = (xBuy + xSell) / 2 - boxW / 2
        let my = (yBuy + ySell) / 2 - boxH / 2
        // 保持在图表区域内
        mx = Math.max(padding.left + 2, Math.min(w - padding.right - boxW - 2, mx))
        my = Math.max(chartTop + 2, Math.min(chartBottom - boxH - 2, my))
        ctx.fillStyle = color
        roundRect(mx, my, boxW, boxH, 4)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, mx + padX, my + boxH / 2 + 0.5)
        ctx.textBaseline = 'alphabetic'
      }
    }

    // 十字光标
    if (hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < visibleData.length) {
      const d = visibleData[hoveredIndex]
      const x = padding.left + hoveredIndex * barWidth + barWidth / 2
      ctx.strokeStyle = COLORS.crosshair
      ctx.lineWidth = 0.5
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(x, chartTop)
      ctx.lineTo(x, volumeBottom)
      ctx.stroke()

      const y = priceToY(d.close)
      ctx.beginPath()
      ctx.moveTo(padding.left, y)
      ctx.lineTo(w - padding.right, y)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.fillStyle = '#333'
      ctx.fillRect(w - padding.right + 2, y - 10, 65, 20)
      ctx.fillStyle = '#fff'
      ctx.font = 'bold 11px monospace'
      ctx.textAlign = 'left'
      ctx.fillText(d.close.toFixed(2), w - padding.right + 5, y + 4)
    }
  }, [visibleData, canvasWidth, mainHeight, hoveredIndex, ma5, ma10, ma20, period, tradeSignals, tradePairs])

  useEffect(() => {
    draw()
  }, [draw])

  // 迷你图：纯时间轴滑块（不显示价格折线，只展示日期范围与可见窗口）
  const drawMini = useCallback(() => {
    const canvas = miniRef.current
    if (!canvas || periodData.length === 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    const w = canvasWidth
    const h = MINI_HEIGHT
    canvas.width = w * dpr
    canvas.height = h * dpr
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.scale(dpr, dpr)

    const padLeft = 10, padRight = 70
    const innerW = w - padLeft - padRight

    // DB 全量日期范围（用于轨道坐标系）
    const dbS = startDate || periodData[0]?.date || ''
    const dbE = endDate   || periodData[periodData.length - 1]?.date || ''
    const dbStartMs = dbS ? new Date(dbS).getTime() : 0
    const dbEndMs   = dbE ? new Date(dbE).getTime() : Date.now()
    const dbRange   = Math.max(1, dbEndMs - dbStartMs)
    const dateToX   = (d: string) =>
      padLeft + ((new Date(d).getTime() - dbStartMs) / dbRange) * innerW

    // 轨道布局
    const trackTop = 22   // 轨道顶部 y（上方留空给日期标签）
    const trackH   = 20   // 轨道高度（加高以提升可见性）

    // 背景
    ctx.fillStyle = COLORS.miniBg
    ctx.fillRect(0, 0, w, h)

    // 轨道背景（圆角矩形）
    ctx.fillStyle = 'rgba(0,0,0,0.07)'
    ctx.beginPath()
    const [tx, ty, tw, th, r] = [padLeft, trackTop, innerW, trackH, 4]
    ctx.moveTo(tx + r, ty)
    ctx.arcTo(tx + tw, ty,      tx + tw, ty + th, r)
    ctx.arcTo(tx + tw, ty + th, tx,      ty + th, r)
    ctx.arcTo(tx,      ty + th, tx,      ty,      r)
    ctx.arcTo(tx,      ty,      tx + tw, ty,      r)
    ctx.closePath()
    ctx.fill()

    // 年份刻度（只在轨道上画竖线 + 底部标签）
    if (dbS && dbE) {
      const startYear = new Date(dbStartMs).getFullYear()
      const endYear   = new Date(dbEndMs).getFullYear()
      const span      = endYear - startYear
      // 间隔：<10年每年，<20年每2年，<40年每5年，否则每10年
      const step = span <= 10 ? 1 : span <= 20 ? 2 : span <= 40 ? 5 : 10
      ctx.font = '9px monospace'
      ctx.textAlign = 'center'
      for (let yr = startYear + 1; yr <= endYear; yr++) {
        const x = dateToX(`${yr}-01-01`)
        if (x < padLeft + 1 || x > padLeft + innerW - 1) continue
        // 刻度线
        ctx.fillStyle = 'rgba(0,0,0,0.18)'
        ctx.fillRect(x, trackTop, 1, trackH)
        // 年份标签
        if (yr % step === 0) {
          ctx.fillStyle = COLORS.gridText
          ctx.fillText(String(yr), x, trackTop + trackH + 11)
        }
      }
    }

    // 可见窗口位置（基于日期坐标）
    const vFirst = visibleData[0]?.date
    const vLast  = visibleData[visibleData.length - 1]?.date
    let winLeft  = vFirst ? dateToX(vFirst) : padLeft
    let winRight = vLast  ? dateToX(vLast)  : padLeft + innerW

    // 强制最小可见宽度（窗口占比极小时仍能看清，并保持居中于真实位置）
    const MIN_WIN_PX = 16
    if (winRight - winLeft < MIN_WIN_PX) {
      const center = (winLeft + winRight) / 2
      winLeft  = Math.max(padLeft, center - MIN_WIN_PX / 2)
      winRight = Math.min(padLeft + innerW, winLeft + MIN_WIN_PX)
      winLeft  = winRight - MIN_WIN_PX
    }
    const winW = winRight - winLeft

    // 遮罩（窗口外侧半透明蒙板）
    ctx.fillStyle = COLORS.miniMaskFill
    ctx.fillRect(padLeft,  trackTop, Math.max(0, winLeft - padLeft),           trackH)
    ctx.fillRect(winRight, trackTop, Math.max(0, padLeft + innerW - winRight), trackH)

    // 窗口填充 + 边框
    ctx.fillStyle = COLORS.miniWindowFill
    ctx.fillRect(winLeft, trackTop, winW, trackH)
    ctx.strokeStyle = COLORS.miniWindowBorder
    ctx.lineWidth = 2
    ctx.strokeRect(winLeft + 1, trackTop + 1, Math.max(2, winW - 2), trackH - 2)

    // 边缘拖动把手（竖条 + 中间凹槽感）
    const handleH = trackH - 6
    const handleY = trackTop + 3
    ctx.fillStyle = COLORS.miniWindowBorder
    ctx.fillRect(winLeft  - 3, handleY, 5, handleH)
    ctx.fillRect(winRight - 2, handleY, 5, handleH)
    // 把手中间白色细纹，增强"可拖动"的视觉提示
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.fillRect(winLeft  - 1, handleY + 2, 1, handleH - 4)
    ctx.fillRect(winRight + 0.5, handleY + 2, 1, handleH - 4)

    // DB 起止日期标签（轨道上方左右两端）
    ctx.fillStyle = COLORS.gridText
    ctx.font = '10px monospace'
    ctx.textAlign = 'left'
    ctx.fillText(dbS.slice(0, 10), padLeft, trackTop - 5)
    ctx.textAlign = 'right'
    ctx.fillText(dbE.slice(0, 10), padLeft + innerW, trackTop - 5)

    // 当前窗口对应的日期区间（显示在窗口上方中央，看不清时也能读出范围）
    if (vFirst && vLast) {
      const label = `${vFirst.slice(0, 10)} ~ ${vLast.slice(0, 10)}`
      ctx.fillStyle = COLORS.miniWindowBorder
      ctx.font = 'bold 10px monospace'
      ctx.textAlign = 'center'
      const cx = Math.max(padLeft + 70, Math.min(padLeft + innerW - 70, (winLeft + winRight) / 2))
      ctx.fillText(label, cx, h - 2)
    }
  }, [canvasWidth, periodData, visibleData, startDate, endDate])

  useEffect(() => {
    drawMini()
  }, [drawMini])

  // 迷你图鼠标交互
  const miniGeometry = useCallback(() => {
    const padding = { left: 10, right: 70 }
    const innerW = canvasWidth - padding.left - padding.right

    // DB 全量日期范围（startDate/endDate 来自父组件传入的数据库起止日期）
    const dbS = startDate || periodData[0]?.date || ''
    const dbE = endDate   || periodData[periodData.length - 1]?.date || ''
    const dbStartMs = dbS ? new Date(dbS).getTime() : 0
    const dbEndMs   = dbE ? new Date(dbE).getTime() : Date.now()
    const dbRange   = Math.max(1, dbEndMs - dbStartMs)

    /** 日期字符串 → canvas X 坐标 */
    const dateToX = (d: string): number =>
      padding.left + ((new Date(d).getTime() - dbStartMs) / dbRange) * innerW

    /** canvas X → 日期字符串 YYYY-MM-DD */
    const xToDate = (x: number): string => {
      const ratio = Math.max(0, Math.min(1, (x - padding.left) / innerW))
      return new Date(dbStartMs + ratio * dbRange).toISOString().split('T')[0]
    }

    /** 日期 → periodData 最近索引（二分查找，取第一个 ≥ dateStr 的位置） */
    const dateToIdx = (dateStr: string): number => {
      const n = periodData.length
      if (!n) return 0
      let lo = 0, hi = n - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (periodData[mid].date < dateStr) lo = mid + 1
        else hi = mid
      }
      return lo
    }

    // 当前可见窗口的左右 X（供 hit-test 使用）
    const vFirst = visibleData[0]?.date
    const vLast  = visibleData[visibleData.length - 1]?.date
    let winLeft  = vFirst ? dateToX(vFirst) : padding.left
    let winRight = vLast  ? dateToX(vLast)  : padding.left + innerW

    // 与 drawMini 保持一致：窗口占比过小时强制最小可点击宽度
    const MIN_WIN_PX = 16
    if (winRight - winLeft < MIN_WIN_PX) {
      const center = (winLeft + winRight) / 2
      winLeft  = Math.max(padding.left, center - MIN_WIN_PX / 2)
      winRight = Math.min(padding.left + innerW, winLeft + MIN_WIN_PX)
      winLeft  = winRight - MIN_WIN_PX
    }

    return { padding, innerW, dateToX, xToDate, dateToIdx, winLeft, winRight }
  }, [canvasWidth, periodData, visibleData, startDate, endDate])

  const handleMiniMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = miniRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const { winLeft, winRight, xToDate, dateToIdx } = miniGeometry()
    const HANDLE = 8

    if (Math.abs(x - winLeft) < HANDLE) {
      dragStateRef.current = { mode: 'resize-left',  startX: x, startOffset: scrollOffset, startCount: visibleCount }
    } else if (Math.abs(x - winRight) < HANDLE) {
      dragStateRef.current = { mode: 'resize-right', startX: x, startOffset: scrollOffset, startCount: visibleCount }
    } else if (x >= winLeft && x <= winRight) {
      dragStateRef.current = { mode: 'drag', startX: x, startOffset: scrollOffset, startCount: visibleCount }
    } else {
      // 点击空白处：以点击日期对应的 periodData 索引为窗口中心
      const clickIdx = dateToIdx(xToDate(x))
      const newOffset = Math.max(0, Math.min(periodData.length - visibleCount, clickIdx - Math.floor(visibleCount / 2)))
      setScrollOffset(newOffset)
      dragStateRef.current = { mode: 'drag', startX: x, startOffset: newOffset, startCount: visibleCount }
    }
  }

  const handleMiniMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = miniRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const { mode, startX, startOffset, startCount } = dragStateRef.current
    const { winLeft, winRight, xToDate, dateToIdx } = miniGeometry()

    if (mode === 'none') {
      // 更新鼠标样式
      const HANDLE = 8
      if (Math.abs(x - winLeft) < HANDLE || Math.abs(x - winRight) < HANDLE)
        canvas.style.cursor = 'ew-resize'
      else if (x >= winLeft && x <= winRight)
        canvas.style.cursor = 'grab'
      else
        canvas.style.cursor = 'pointer'
      return
    }

    // 将起始点和当前点都转换为 periodData 索引，取差值
    const startIdx   = dateToIdx(xToDate(startX))
    const currentIdx = dateToIdx(xToDate(x))
    const deltaIdx   = currentIdx - startIdx
    const total      = periodData.length

    if (mode === 'drag') {
      const newOffset = Math.max(0, Math.min(total - startCount, startOffset + deltaIdx))
      setScrollOffset(newOffset)
      if (newOffset <= 0 && onScrollToStart && !loadingMore) onScrollToStart()
    } else if (mode === 'resize-left') {
      // 左把手：拖动改变窗口左边界，右边界固定
      const newOffset = Math.max(0, Math.min(startOffset + startCount - 20, startOffset + deltaIdx))
      const newCount  = Math.max(20, startOffset + startCount - newOffset)
      setScrollOffset(newOffset)
      setVisibleCount(Math.min(500, newCount))
    } else if (mode === 'resize-right') {
      // 右把手：拖动改变窗口右边界，左边界固定
      const newCount = Math.max(20, Math.min(500, startCount + deltaIdx))
      setVisibleCount(Math.min(total - startOffset, newCount))
    }
  }

  const handleMiniMouseUp = () => {
    dragStateRef.current.mode = 'none'
    const canvas = miniRef.current
    if (canvas) canvas.style.cursor = 'pointer'
  }

  // 主图鼠标移动
  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const padding = { left: 10, right: 70 }
    const chartWidth = canvasWidth - padding.left - padding.right
    const barWidth = chartWidth / visibleData.length
    const idx = Math.floor((x - padding.left) / barWidth)
    setHoveredIndex(idx >= 0 && idx < visibleData.length ? idx : null)
  }

  const handleZoomIn = () => setVisibleCount((prev) => Math.max(20, prev - 30))
  const handleZoomOut = () => setVisibleCount((prev) => Math.min(500, prev + 30))

  // 信息栏数据：hover 优先，否则用最新一条
  const infoData =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < visibleData.length
      ? visibleData[hoveredIndex]
      : visibleData[visibleData.length - 1] || null

  // 涨跌：与上一根比较
  const prevClose = (() => {
    if (!infoData) return null
    if (hoveredIndex !== null && hoveredIndex > 0) return visibleData[hoveredIndex - 1].close
    if (visibleData.length >= 2) return visibleData[visibleData.length - 2].close
    return null
  })()
  const change = infoData && prevClose !== null ? infoData.close - prevClose : null
  const changePct = change !== null && prevClose ? (change / prevClose) * 100 : null

  const missingCount = visibleData.filter((d) => d.isMissing).length

  return (
    <Box>
      {/* 工具栏 */}
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
        <ToggleButtonGroup
          value={period}
          exclusive
          size="small"
          onChange={(_, v) => v && setPeriod(v as Period)}
        >
          <ToggleButton value="day" sx={{ px: 1.5, py: 0.25 }}>日</ToggleButton>
          <ToggleButton value="week" sx={{ px: 1.5, py: 0.25 }}>周</ToggleButton>
          <ToggleButton value="month" sx={{ px: 1.5, py: 0.25 }}>月</ToggleButton>
        </ToggleButtonGroup>

        <TextField
          label="起始日期"
          type="date"
          value={localStart}
          onChange={(e) => setLocalStart(e.target.value)}
          size="small"
          InputLabelProps={{ shrink: true }}
          sx={{ width: 160 }}
        />
        <Typography variant="body2" color="text.secondary">
          至
        </Typography>
        <TextField
          label="截至日期"
          type="date"
          value={localEnd}
          onChange={(e) => setLocalEnd(e.target.value)}
          size="small"
          InputLabelProps={{ shrink: true }}
          sx={{ width: 160 }}
        />
        <IconButton size="small" onClick={handleZoomIn} title="放大">
          <ZoomInIcon />
        </IconButton>
        <IconButton size="small" onClick={handleZoomOut} title="缩小">
          <ZoomOutIcon />
        </IconButton>
        {missingCount > 0 && (
          <Tooltip title={`缺失 ${missingCount} 个交易日的数据，已在K线图上用橙色三角标记`}>
            <Chip
              icon={<WarningIcon />}
              label={`缺失${missingCount}日`}
              size="small"
              color="warning"
              variant="outlined"
            />
          </Tooltip>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
          滚轮平移 · Ctrl+滚轮缩放 · 拖拽下方区间
        </Typography>
        {loadingMore && (
          <Chip
            icon={<CircularProgress size={14} />}
            label="加载更早数据..."
            size="small"
            color="primary"
            variant="outlined"
          />
        )}
      </Stack>

      {/* 信息栏：始终显示 */}
      <Box
        sx={{
          mb: 0.5,
          px: 1,
          py: 0.75,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 2,
          fontSize: '12px',
          fontFamily: 'monospace',
          backgroundColor: 'action.hover',
          borderRadius: 1,
          minHeight: 28
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 700, fontSize: 13 }}>
          {symbol} {name}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <span style={{ color: COLORS.ma5 }}>MA5</span>
          <span style={{ color: COLORS.ma10 }}>MA10</span>
          <span style={{ color: COLORS.ma20 }}>MA20</span>
        </Box>
        <Box sx={{ flex: 1 }} />
        {infoData ? (
          <>
            <span style={{ color: '#666' }}>{infoData.date}</span>
            <span>开 {infoData.open.toFixed(2)}</span>
            <span>高 {infoData.high.toFixed(2)}</span>
            <span>低 {infoData.low.toFixed(2)}</span>
            <span>收 {infoData.close.toFixed(2)}</span>
            <span>量 {(infoData.volume / 10000).toFixed(0)}万</span>
            {change !== null && changePct !== null && (
              <span
                style={{
                  fontWeight: 600,
                  color: change >= 0 ? COLORS.up : COLORS.down
                }}
              >
                {change >= 0 ? '+' : ''}
                {change.toFixed(2)} ({change >= 0 ? '+' : ''}
                {changePct.toFixed(2)}%)
              </span>
            )}
            {infoData.isMissing && (
              <span style={{ color: COLORS.missing, fontWeight: 600 }}>⚠ 数据缺失</span>
            )}
          </>
        ) : (
          <span style={{ color: '#999' }}>—</span>
        )}
      </Box>

      {/* K线图 + 迷你图 */}
      <Box
        ref={containerRef}
        sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}
      >
        <canvas
          ref={canvasRef}
          style={{ display: 'block', cursor: 'crosshair' }}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoveredIndex(null)}
        />
        <Box sx={{ height: `${MAIN_GAP}px`, backgroundColor: 'background.paper' }} />
        <canvas
          ref={miniRef}
          style={{ display: 'block', cursor: 'pointer', borderTop: '1px solid rgba(0,0,0,0.08)' }}
          onMouseDown={handleMiniMouseDown}
          onMouseMove={handleMiniMouseMove}
          onMouseUp={handleMiniMouseUp}
          onMouseLeave={handleMiniMouseUp}
        />
      </Box>
    </Box>
  )
}

export default KLineChart
