import React, { useEffect, useState, useMemo, useCallback } from 'react'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Grid,
  TextField,
  MenuItem,
  Select,
  InputLabel,
  FormControl,
  CircularProgress,
  LinearProgress,
  Snackbar,
  Alert,
  Divider,
  Tabs,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  Paper,
  Chip,
  Switch,
  FormControlLabel,
  IconButton,
  Collapse,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
} from '@mui/material'
import {
  PlayArrow as RunIcon,
  TrendingUp as ChartIcon,
  Warning as WarningIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  Close as CloseIcon,
  CandlestickChart as CandlestickChartIcon,
} from '@mui/icons-material'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
  ReferenceLine,
} from 'recharts'
import { useBacktest, useStrategy } from '../hooks/useIpc'
import type { BacktestResult, BacktestTrade } from '../types'
import type { BacktestHistoryItem } from '../hooks/useIpc'
import KLineChart from '../components/KLineChart'
import type { KLineData, TradePair } from '../components/KLineChart'

/** 回测中心页面 — 聚宽风格 */
const BacktestPage: React.FC = () => {
  const { strategies, fetchList, getSourcePath } = useStrategy()
  const { result, running, progress, logs, history, run, fetchHistory, loadHistoryResult, deleteHistory } = useBacktest()

  const [strategyId, setStrategyId] = useState('')
  const [startDate, setStartDate] = useState('2024-01-01')
  const [endDate, setEndDate] = useState('2024-12-31')
  const [initialCash, setInitialCash] = useState('1000000')
  const [benchmark, setBenchmark] = useState('000300.XSHG')
  // 滑点
  const [slippageType, setSlippageType] = useState<'fixed' | 'price_related'>('price_related')
  const [slippageFixed, setSlippageFixed] = useState('0.02')
  const [slippagePercent, setSlippagePercent] = useState('0.246')
  // 佣金
  const [openCommission, setOpenCommission] = useState('0.03')
  const [closeCommission, setCloseCommission] = useState('0.03')
  const [closeTax, setCloseTax] = useState('0.1')
  const [minCommission, setMinCommission] = useState('5')
  // 显示设置面板
  const [showAdvanced, setShowAdvanced] = useState(false)
  // 策略源码提示
  const [sourceWarning, setSourceWarning] = useState<string | null>(null)
  // 交易明细 tab
  const [resultTab, setResultTab] = useState(0)

  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')
  // 日志面板折叠状态：运行中展开，完成后自动收起
  const [logExpanded, setLogExpanded] = useState(false)
  const prevRunning = React.useRef(false)
  useEffect(() => {
    if (running && !prevRunning.current) {
      // 开始运行时展开
      setLogExpanded(true)
    } else if (!running && prevRunning.current) {
      // 运行结束时收起
      setLogExpanded(false)
    }
    prevRunning.current = running
  }, [running])

  useEffect(() => {
    fetchList()
    fetchHistory()
  }, [fetchList, fetchHistory])

  // 选中策略时检查源码
  useEffect(() => {
    if (!strategyId) {
      setSourceWarning(null)
      return
    }
    getSourcePath(strategyId).then((info) => {
      if (info && !info.exists) {
        setSourceWarning('⚠️ 未找到策略源码文件，回测可能无法运行')
      } else if (info && info.sourceFile) {
        setSourceWarning(null)
      }
    })
  }, [strategyId, getSourcePath])

  /** 运行回测 */
  const handleRun = async () => {
    if (!strategyId) {
      setSnackMsg('请选择策略')
      setSnackOpen(true)
      return
    }

    try {
      await run({
        strategyId,
        startDate,
        endDate,
        initialCash: Number(initialCash) || 1000000,
        benchmark,
        slippageType,
        slippageFixed: Number(slippageFixed) / 100 || 0,
        slippagePercent: Number(slippagePercent) / 100 || 0.00246,
        openCommission: Number(openCommission) / 100 || 0,
        closeCommission: Number(closeCommission) / 100 || 0,
        closeTax: Number(closeTax) / 100 || 0,
        minCommission: Number(minCommission) || 5,
        params: {}
      })
    } catch (err) {
      setSnackMsg('回测运行失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  const selectedStrategy = strategies.find((s) => s.id === strategyId)

  return (
    <Box>
      {/* 顶部 */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            回测中心
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            使用历史数据验证策略表现 — 聚宽兼容模式
          </Typography>
        </Box>
      </Box>

      <Grid container spacing={3}>
        {/* 左侧：回测参数配置 */}
        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>回测参数</Typography>
              <Divider sx={{ mb: 2 }} />

              {/* 策略选择 */}
              <TextField
                select
                label="选择策略"
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                helperText={selectedStrategy?.name || '策略中的标的和逻辑由策略代码自行指定'}
              >
                <MenuItem value="">请选择</MenuItem>
                {strategies.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
                ))}
              </TextField>

              {sourceWarning && (
                <Alert severity="warning" sx={{ mb: 2 }} icon={<WarningIcon />}>
                  {sourceWarning}
                </Alert>
              )}

              {/* 日期范围 */}
              <TextField
                label="开始日期"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                fullWidth
                size="small"
                InputLabelProps={{ shrink: true }}
                sx={{ mb: 2 }}
              />

              <TextField
                label="结束日期"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                fullWidth
                size="small"
                InputLabelProps={{ shrink: true }}
                sx={{ mb: 2 }}
              />

              {/* 初始资金 */}
              <TextField
                label="初始资金（元）"
                type="number"
                value={initialCash}
                onChange={(e) => setInitialCash(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                InputProps={{
                  startAdornment: <Typography sx={{ mr: 1, color: 'text.secondary' }}>¥</Typography>
                }}
              />

              {/* 基准指数 */}
              <TextField
                label="基准指数"
                value={benchmark}
                onChange={(e) => setBenchmark(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                helperText="如 000300.XSHG（沪深300）"
              />

              {/* 展开/收起高级设置 */}
              <FormControlLabel
                control={
                  <Switch
                    checked={showAdvanced}
                    onChange={(e) => setShowAdvanced(e.target.checked)}
                    size="small"
                  />
                }
                label={<Typography variant="body2">滑点与佣金设置</Typography>}
                sx={{ mb: 1 }}
              />

              {showAdvanced && (
                <Box sx={{ pl: 1, borderLeft: '2px solid', borderColor: 'primary.main' }}>
                  {/* 滑点设置 */}
                  <Typography variant="subtitle2" sx={{ mb: 1, mt: 1 }}>滑点模型</Typography>
                  <FormControl fullWidth size="small" sx={{ mb: 1 }}>
                    <InputLabel>滑点类型</InputLabel>
                    <Select
                      label="滑点类型"
                      value={slippageType}
                      onChange={(e) => setSlippageType(e.target.value as 'fixed' | 'price_related')}
                    >
                      <MenuItem value="price_related">PriceRelatedSlippage（百分比滑点）</MenuItem>
                      <MenuItem value="fixed">FixedSlippage（固定滑点）</MenuItem>
                    </Select>
                  </FormControl>

                  {slippageType === 'fixed' ? (
                    <TextField
                      label="固定滑点（元/股）"
                      type="number"
                      value={slippageFixed}
                      onChange={(e) => setSlippageFixed(e.target.value)}
                      fullWidth
                      size="small"
                      sx={{ mb: 2 }}
                      helperText="如 0.02 表示每股滑点 0.02 元"
                      inputProps={{ step: 0.01 }}
                    />
                  ) : (
                    <TextField
                      label="百分比滑点（%）"
                      type="number"
                      value={slippagePercent}
                      onChange={(e) => setSlippagePercent(e.target.value)}
                      fullWidth
                      size="small"
                      sx={{ mb: 2 }}
                      helperText="聚宽默认 0.246%，即千分之2.46"
                      inputProps={{ step: 0.001 }}
                    />
                  )}

                  {/* 佣金设置 */}
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>佣金模型 (OrderCost)</Typography>
                  <TextField
                    label="买入佣金率（%）"
                    type="number"
                    value={openCommission}
                    onChange={(e) => setOpenCommission(e.target.value)}
                    fullWidth
                    size="small"
                    sx={{ mb: 1 }}
                    inputProps={{ step: 0.01 }}
                  />
                  <TextField
                    label="卖出佣金率（%）"
                    type="number"
                    value={closeCommission}
                    onChange={(e) => setCloseCommission(e.target.value)}
                    fullWidth
                    size="small"
                    sx={{ mb: 1 }}
                    inputProps={{ step: 0.01 }}
                  />
                  <TextField
                    label="卖出印花税（%）"
                    type="number"
                    value={closeTax}
                    onChange={(e) => setCloseTax(e.target.value)}
                    fullWidth
                    size="small"
                    sx={{ mb: 1 }}
                    helperText="A股卖出印花税为 0.1%（千分之一）"
                    inputProps={{ step: 0.01 }}
                  />
                  <TextField
                    label="最低佣金（元）"
                    type="number"
                    value={minCommission}
                    onChange={(e) => setMinCommission(e.target.value)}
                    fullWidth
                    size="small"
                    sx={{ mb: 2 }}
                    helperText="每笔交易最低佣金，默认5元"
                  />
                </Box>
              )}

              <Button
                variant="contained"
                fullWidth
                startIcon={running ? <CircularProgress size={16} color="inherit" /> : <RunIcon />}
                onClick={handleRun}
                disabled={running}
                size="large"
                sx={{ mt: 1 }}
              >
                {running ? '运行中...' : '运行回测'}
              </Button>
            </CardContent>
          </Card>

          {/* 回测历史 */}
          <Card sx={{ mt: 2 }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 1 }}>回测历史</Typography>
              <Divider sx={{ mb: 1 }} />
              {history.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                  暂无历史记录
                </Typography>
              ) : (
                <Box sx={{ maxHeight: 300, overflow: 'auto' }}>
                  {history.map((item: BacktestHistoryItem) => (
                    <Box
                      key={item.id}
                      sx={{
                        p: 1, mb: 0.5, borderRadius: 1, cursor: 'pointer',
                        bgcolor: 'action.hover',
                        '&:hover': { bgcolor: 'action.selected' },
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                      }}
                      onClick={() => {
                        loadHistoryResult(item.id)
                        // 将历史记录的参数填充到表单
                        setStrategyId(item.strategyId || '')
                        if (item.params) {
                          setStartDate(item.params.startDate || startDate)
                          setEndDate(item.params.endDate || endDate)
                          setInitialCash(String(item.params.initialCash || 1000000))
                          setBenchmark(item.params.benchmark || benchmark)
                        }
                      }}
                    >
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                          {item.strategyName}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {item.params.startDate} ~ {item.params.endDate}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right', ml: 1 }}>
                        <Typography
                          variant="body2"
                          sx={{
                            fontFamily: 'monospace', fontWeight: 700,
                            color: (item.summary?.totalReturn || 0) >= 0 ? 'success.main' : 'error.main'
                          }}
                        >
                          {((item.summary?.totalReturn || 0) * 100).toFixed(1)}%
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {new Date(item.timestamp).toLocaleDateString('zh-CN')}
                        </Typography>
                      </Box>
                      <IconButton
                        size="small"
                        onClick={(e) => { e.stopPropagation(); deleteHistory(item.id) }}
                        sx={{ ml: 0.5, opacity: 0.5, '&:hover': { opacity: 1 } }}
                      >
                        <Typography variant="caption" color="error">×</Typography>
                      </IconButton>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* 右侧：回测结果 */}
        <Grid item xs={12} md={8}>
          {result ? (
            <BacktestResultView result={result} tab={resultTab} onTabChange={setResultTab} />
          ) : (
            <Card>
              <CardContent sx={{ textAlign: 'center', py: running ? 4 : 8 }}>
                {running ? (
                  <>
                    <CircularProgress sx={{ mb: 2 }} />
                    <Typography variant="h6" color="text.secondary">回测运行中...</Typography>
                    {progress && (
                      <Box sx={{ mt: 2, px: 4 }}>
                        <LinearProgress
                          variant="determinate"
                          value={progress.total > 0 ? (progress.current / progress.total) * 100 : 0}
                          sx={{ height: 8, borderRadius: 4, mb: 1 }}
                        />
                        <Typography variant="body2" color="text.secondary">
                          {progress.message}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {progress.current} / {progress.total} 交易日
                        </Typography>
                      </Box>
                    )}
                  </>
                ) : (
                  <>
                    <ChartIcon sx={{ fontSize: 64, color: 'grey.700', mb: 2 }} />
                    <Typography variant="h6" color="text.secondary">选择策略并运行回测</Typography>
                    <Typography variant="body2" color="text.secondary">
                      策略代码中指定的标的和交易逻辑将自动生效
                    </Typography>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          {/* 运行日志面板 */}
          {logs.length > 0 && (
            <Card sx={{ mt: 2 }}>
              <CardContent sx={{ pb: logExpanded ? undefined : '8px !important' }}>
                <Box
                  sx={{ display: 'flex', alignItems: 'center', cursor: 'pointer', userSelect: 'none' }}
                  onClick={() => setLogExpanded(v => !v)}
                >
                  <Typography variant="subtitle2" sx={{ flex: 1 }}>
                    运行日志
                    <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                      ({logs.length} 行)
                    </Typography>
                  </Typography>
                  <Tooltip title={logExpanded ? '收起' : '展开'}>
                    <IconButton size="small">
                      {logExpanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                    </IconButton>
                  </Tooltip>
                </Box>
                <Collapse in={logExpanded}>
                  <Box
                    sx={{
                      mt: 1,
                      bgcolor: 'grey.900', color: 'grey.300', p: 1.5, borderRadius: 1,
                      fontFamily: 'monospace', fontSize: '11px', lineHeight: 1.4,
                      maxHeight: 300, overflow: 'auto', whiteSpace: 'pre-wrap',
                    }}
                    ref={(el: HTMLDivElement | null) => { if (el && running) el.scrollTop = el.scrollHeight }}
                  >
                    {logs.map((line, i) => {
                      const isError = line.includes('[ERROR]') || line.includes('Error') || line.includes('Traceback')
                      return (
                        <div key={i} style={{ color: isError ? '#f44336' : undefined }}>
                          {line}
                        </div>
                      )
                    })}
                  </Box>
                </Collapse>
              </CardContent>
            </Card>
          )}
        </Grid>
      </Grid>

      <Snackbar
        open={snackOpen}
        autoHideDuration={3000}
        onClose={() => setSnackOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackOpen(false)} severity="warning" sx={{ width: '100%' }}>
          {snackMsg}
        </Alert>
      </Snackbar>
    </Box>
  )
}

/** 回测 K 线弹窗：显示某只股票在回测期内的 K 线及所有买卖点 */
const BacktestKLineDialog: React.FC<{
  open: boolean
  symbol: string
  /** 点击时对应的日期，用于初始定位 */
  clickedDate: string
  /** 全部回测交易记录（会按 symbol 过滤） */
  trades: BacktestTrade[]
  /** 权益曲线，用于推断回测时间范围 */
  equityCurve: { date: string; equity: number }[]
  onClose: () => void
}> = ({ open, symbol, clickedDate, trades, equityCurve, onClose }) => {
  const [kLineData, setKLineData] = useState<KLineData[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [allDataLoaded, setAllDataLoaded] = useState(false)
  /** 点击交易列表跳转定位：每次点击都更新 nonce 以强制 K 线重新居中 */
  const [focus, setFocus] = useState<{ date: string; nonce: number } | null>(null)

  /** 仅该股票的交易记录（按日期升序） */
  const symbolTrades = useMemo(
    () =>
      trades
        .filter(t => t.symbol === symbol)
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date)),
    [trades, symbol]
  )

  /** 仅该股票的交易记录 → 信号标记 */
  const tradeSignals = useMemo(
    () => symbolTrades.map(t => ({ date: t.date, action: t.action, price: t.price })),
    [symbolTrades]
  )

  /** 该日期或之前最近的权益值（用于计算仓位占比） */
  const equityAt = useCallback(
    (date: string): number => {
      let eq = equityCurve[0]?.equity ?? 0
      for (const e of equityCurve) {
        if (e.date <= date) eq = e.equity
        else break
      }
      return eq
    },
    [equityCurve]
  )

  /** FIFO 配对买卖，生成盈亏闭环 */
  const tradePairs = useMemo<TradePair[]>(
    () => buildTradePairs(symbolTrades, equityAt),
    [symbolTrades, equityAt]
  )

  /** 卖出日期 → 该日实现盈亏汇总（用于交易列表展示） */
  const sellPnLByDate = useMemo(() => {
    const map = new Map<string, { profit: number; cost: number }>()
    for (const p of tradePairs) {
      const cur = map.get(p.sellDate) ?? { profit: 0, cost: 0 }
      cur.profit += p.profit
      cur.cost += p.buyPrice * p.quantity
      map.set(p.sellDate, cur)
    }
    return map
  }, [tradePairs])

  /** 弹窗打开时加载该股票的 K 线数据（覆盖回测时间段） */
  useEffect(() => {
    if (!open || !symbol) {
      setKLineData([])
      setAllDataLoaded(false)
      setFocus(null)
      return
    }
    setLoading(true)
    setAllDataLoaded(false)
    setFocus(null)

    const startDate = equityCurve[0]?.date
    const endDate = equityCurve[equityCurve.length - 1]?.date

    window.api.dataGetDailyData(symbol, { startDate, endDate, limit: 1000 })
      .then((result) => {
        const rows = (result as { rows?: Record<string, unknown>[] }).rows ?? []
        const data: KLineData[] = rows
          .filter(r => r.open != null && r.close != null && r.high != null && r.low != null)
          .map(r => ({
            date: String(r.date ?? ''),
            open: Number(r.open) || 0,
            high: Number(r.high) || 0,
            low: Number(r.low) || 0,
            close: Number(r.close) || 0,
            volume: Number(r.volume) || 0,
            amount: r.amount != null ? Number(r.amount) : undefined,
          }))
        setKLineData(data)
        setLoading(false)
      })
      .catch(() => {
        setKLineData([])
        setLoading(false)
      })
  }, [open, symbol, equityCurve])

  /** 向前追溯更早历史数据 */
  const handleLoadMore = useCallback(() => {
    if (loadingMore || allDataLoaded || kLineData.length === 0) return
    setLoadingMore(true)
    const earliest = kLineData[0]?.date
    if (!earliest) { setLoadingMore(false); return }
    const d = new Date(earliest)
    const prevStart = new Date(d.getFullYear(), d.getMonth() - 6, d.getDate())
    const prevEnd = new Date(d.getTime() - 86400000)
    const startDateStr = prevStart.toISOString().split('T')[0]
    const endDateStr = prevEnd.toISOString().split('T')[0]
    window.api.dataGetDailyData(symbol, { startDate: startDateStr, endDate: endDateStr, limit: 200 })
      .then((result) => {
        const rows = (result as { rows?: Record<string, unknown>[] }).rows ?? []
        if (rows.length === 0) { setAllDataLoaded(true); setLoadingMore(false); return }
        const newData: KLineData[] = rows
          .filter(r => r.open != null && r.close != null && r.high != null && r.low != null)
          .map(r => ({
            date: String(r.date ?? ''),
            open: Number(r.open) || 0,
            high: Number(r.high) || 0,
            low: Number(r.low) || 0,
            close: Number(r.close) || 0,
            volume: Number(r.volume) || 0,
            amount: r.amount != null ? Number(r.amount) : undefined,
          }))
        setKLineData(prev => [...newData, ...prev])
        setLoadingMore(false)
      })
      .catch(() => setLoadingMore(false))
  }, [loadingMore, allDataLoaded, kLineData, symbol])

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xl" fullWidth>
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CandlestickChartIcon color="primary" fontSize="small" />
          <Typography variant="h6" className="font-mono-num">{symbol}</Typography>
          <Typography variant="body2" color="text.secondary">
            — 回测 K 线&nbsp;·&nbsp;
            {tradeSignals.filter(s => s.action === 'buy').length} 买&nbsp;
            {tradeSignals.filter(s => s.action === 'sell').length} 卖
          </Typography>
        </Box>
        <IconButton onClick={onClose} size="small">
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        <Box sx={{ display: 'flex', height: 600 }}>
          {/* 左侧：交易时间列表，点击定位到 K 线 */}
          <Box
            sx={{
              width: 248,
              flexShrink: 0,
              borderRight: 1,
              borderColor: 'divider',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <Box sx={{ px: 1.5, py: 1, borderBottom: 1, borderColor: 'divider' }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                交易时间（{symbolTrades.length}）
              </Typography>
              <Typography variant="caption" color="text.secondary">
                点击任意一笔可定位 K 线
              </Typography>
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto' }}>
              {symbolTrades.length === 0 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', p: 2 }}>
                  无交易记录
                </Typography>
              ) : (
                symbolTrades.map((t, i) => {
                  const isBuy = t.action === 'buy'
                  const pnl = !isBuy ? sellPnLByDate.get(t.date) : undefined
                  const pnlPct = pnl && pnl.cost > 0 ? (pnl.profit / pnl.cost) * 100 : null
                  const selected = focus?.date === t.date
                  return (
                    <Box
                      key={i}
                      onClick={() => setFocus({ date: t.date, nonce: Date.now() })}
                      sx={{
                        px: 1.5,
                        py: 0.75,
                        cursor: 'pointer',
                        borderBottom: '1px solid',
                        borderColor: 'divider',
                        bgcolor: selected ? 'action.selected' : 'transparent',
                        borderLeft: '3px solid',
                        borderLeftColor: isBuy ? 'error.main' : 'success.main',
                        '&:hover': { bgcolor: 'action.hover' },
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <Chip
                          label={isBuy ? '买' : '卖'}
                          color={isBuy ? 'error' : 'success'}
                          size="small"
                          variant="outlined"
                          sx={{ height: 18, '& .MuiChip-label': { px: 0.75, fontSize: 11 } }}
                        />
                        <Typography variant="caption" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>
                          {t.date}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.25 }}>
                        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                          {(t.price ?? 0).toFixed(2)} × {t.quantity ?? 0}
                        </Typography>
                        {pnlPct != null && (
                          <Typography
                            variant="caption"
                            sx={{
                              fontFamily: 'monospace',
                              fontWeight: 700,
                              color: pnl!.profit >= 0 ? 'error.main' : 'success.main',
                            }}
                          >
                            {pnl!.profit >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  )
                })
              )}
            </Box>
          </Box>

          {/* 右侧：图例 + K 线图 */}
          <Box sx={{ flex: 1, minWidth: 0, p: 2, display: 'flex', flexDirection: 'column' }}>
            {/* 图例说明 */}
            <Box sx={{ display: 'flex', gap: 2, mb: 1.5, fontSize: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box component="span" sx={{
                  display: 'inline-block', width: 0, height: 0,
                  borderLeft: '5px solid transparent', borderRight: '5px solid transparent',
                  borderBottom: '8px solid #ef5350',
                }} />
                <Typography variant="caption">买入点</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box component="span" sx={{
                  display: 'inline-block', width: 0, height: 0,
                  borderLeft: '5px solid transparent', borderRight: '5px solid transparent',
                  borderTop: '8px solid #26a69a',
                }} />
                <Typography variant="caption">卖出点</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box component="span" sx={{ display: 'inline-block', width: 18, borderTop: '2.5px dashed #e53935' }} />
                <Typography variant="caption">盈利连线</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box component="span" sx={{ display: 'inline-block', width: 18, borderTop: '2.5px dashed #2e9e7b' }} />
                <Typography variant="caption">亏损连线</Typography>
              </Box>
              <Typography variant="caption" color="text.secondary">
                · 连线标注盈亏% / 金额 / 仓位占比 · 滚轮平移 · Ctrl+滚轮缩放
              </Typography>
            </Box>

            {loading ? (
              <Box sx={{ textAlign: 'center', py: 6, flex: 1 }}>
                <CircularProgress />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  加载 K 线数据...
                </Typography>
              </Box>
            ) : kLineData.length > 0 ? (
              <KLineChart
                data={kLineData}
                missingDates={[]}
                symbol={symbol}
                name=""
                height={520}
                loadingMore={loadingMore}
                onScrollToStart={handleLoadMore}
                initialDate={clickedDate}
                tradeSignals={tradeSignals}
                tradePairs={tradePairs}
                focusDate={focus?.date}
                focusNonce={focus?.nonce}
              />
            ) : (
              <Alert severity="info">
                暂无该股票的本地历史数据，请先在数据维护页面下载
              </Alert>
            )}
          </Box>
        </Box>
      </DialogContent>
    </Dialog>
  )
}

/** FIFO 配对单只股票的买卖记录，生成盈亏闭环（每段配对一条连线）。
 *  trades 必须已按日期升序，且只包含同一支股票。
 *  equityAt(date) 返回该日期的总权益，用于计算买入时的仓位占比。 */
function buildTradePairs(
  trades: BacktestTrade[],
  equityAt: (date: string) => number
): TradePair[] {
  const buyQueue: { date: string; price: number; qtyLeft: number }[] = []
  const pairs: TradePair[] = []
  for (const t of trades) {
    const qty = t.quantity || 0
    if (t.action === 'buy') {
      if (qty > 0) buyQueue.push({ date: t.date, price: t.price, qtyLeft: qty })
      continue
    }
    // 卖出：与最早的买入逐笔配对
    let sellQty = qty
    while (sellQty > 0 && buyQueue.length > 0) {
      const b = buyQueue[0]
      const matched = Math.min(sellQty, b.qtyLeft)
      const profit = (t.price - b.price) * matched
      const profitPct = b.price > 0 ? ((t.price - b.price) / b.price) * 100 : 0
      const eq = equityAt(b.date)
      const positionPct = eq > 0 ? (b.price * matched) / eq * 100 : undefined
      pairs.push({
        buyDate: b.date,
        sellDate: t.date,
        buyPrice: b.price,
        sellPrice: t.price,
        quantity: matched,
        profit,
        profitPct,
        positionPct,
      })
      b.qtyLeft -= matched
      sellQty -= matched
      if (b.qtyLeft <= 0) buyQueue.shift()
    }
  }
  return pairs
}

/** 从交易记录推导每个日期的持仓列表 */
function _buildHoldingsMap(
  trades: BacktestTrade[],
  equityCurve: { date: string; equity: number }[]
): Map<string, string[]> {
  const map = new Map<string, string[]>()
  const positions = new Map<string, number>()
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date))
  let ti = 0
  for (const { date } of equityCurve) {
    while (ti < sorted.length && sorted[ti].date <= date) {
      const t = sorted[ti]
      const prev = positions.get(t.symbol) || 0
      if (t.action === 'buy') {
        positions.set(t.symbol, prev + (t.quantity || 0))
      } else {
        const next = prev - (t.quantity || 0)
        if (next <= 0) positions.delete(t.symbol)
        else positions.set(t.symbol, next)
      }
      ti++
    }
    map.set(date, [...positions.keys()])
  }
  return map
}

/** 自定义 tooltip */
const EquityTooltip: React.FC<{
  active?: boolean
  payload?: Array<{ dataKey: string; value: number; color: string }>
  label?: string
  holdingsMap: Map<string, string[]>
  hasBenchmark: boolean
}> = ({ active, payload, label, holdingsMap, hasBenchmark }) => {
  if (!active || !payload || !label) return null
  // values are already normalized return percentages
  const stratRet = payload.find(p => p.dataKey === 'strategyReturn')?.value
  const benchRet = payload.find(p => p.dataKey === 'benchmarkReturn')?.value
  const holdings = holdingsMap.get(label) || []
  return (
    <Box sx={{
      bgcolor: 'background.paper', p: 1.5,
      border: '1px solid', borderColor: 'divider',
      borderRadius: 1, minWidth: 190, maxWidth: 240,
      boxShadow: 3, fontSize: 12
    }}>
      <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
        {label}
      </Typography>
      {stratRet != null && (
        <Typography variant="caption" sx={{
          display: 'block',
          color: stratRet >= 0 ? 'success.main' : 'error.main'
        }}>
          策略收益：{stratRet >= 0 ? '+' : ''}{stratRet.toFixed(2)}%
        </Typography>
      )}
      {hasBenchmark && benchRet != null && (
        <Typography variant="caption" sx={{ display: 'block', color: '#ff7043' }}>
          基准收益：{benchRet >= 0 ? '+' : ''}{benchRet.toFixed(2)}%
        </Typography>
      )}
      {holdings.length > 0 && (
        <>
          <Divider sx={{ my: 0.5 }} />
          <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mb: 0.25 }}>
            持仓（{holdings.length} 支）：
          </Typography>
          {holdings.slice(0, 6).map(s => (
            <Typography key={s} variant="caption" sx={{ display: 'block', fontFamily: 'monospace', lineHeight: 1.6 }}>
              {s}
            </Typography>
          ))}
          {holdings.length > 6 && (
            <Typography variant="caption" color="text.secondary">
              +{holdings.length - 6} 支未显示
            </Typography>
          )}
        </>
      )}
    </Box>
  )
}

/** 合并策略曲线和基准曲线，归一化为相对收益率（均从 0% 出发）*/
function _mergeCurves(
  equity: { date: string; equity: number }[],
  benchmark?: { date: string; equity: number }[]
): { date: string; strategyReturn: number; benchmarkReturn?: number }[] {
  const initEquity = equity[0]?.equity ?? 0
  const initBenchmark = benchmark?.[0]?.equity ?? 0

  if (!benchmark || benchmark.length === 0) {
    return equity.map(e => ({
      date: e.date,
      strategyReturn: initEquity > 0
        ? +((e.equity - initEquity) / initEquity * 100).toFixed(4)
        : 0,
    }))
  }

  const benchMap = new Map(benchmark.map(b => [b.date, b.equity]))
  return equity.map(e => {
    const bv = benchMap.get(e.date)
    return {
      date: e.date,
      strategyReturn: initEquity > 0
        ? +((e.equity - initEquity) / initEquity * 100).toFixed(4)
        : 0,
      benchmarkReturn: bv != null && initBenchmark > 0
        ? +((bv - initBenchmark) / initBenchmark * 100).toFixed(4)
        : undefined,
    }
  })
}

/** 回测结果展示组件 */
const BacktestResultView: React.FC<{
  result: BacktestResult
  tab: number
  onTabChange: (tab: number) => void
}> = ({ result, tab, onTabChange }) => {
  // 安全取值，防止字段缺失导致白屏
  const totalReturn = result.totalReturn ?? 0
  const annualizedReturn = result.annualizedReturn ?? 0
  const maxDrawdown = result.maxDrawdown ?? 0
  const sharpeRatio = result.sharpeRatio ?? 0
  const winRate = result.winRate ?? 0
  const totalTrades = result.totalTrades ?? 0
  const benchmarkReturn = result.benchmarkReturn ?? 0
  const alpha = result.alpha ?? 0
  const trades = result.trades ?? []
  const equityCurve = result.equityCurve ?? []
  const benchmarkCurve = result.benchmarkCurve ?? []

  // 推导每日持仓（用于 tooltip 显示）
  const holdingsMap = useMemo(
    () => _buildHoldingsMap(trades, equityCurve),
    [trades, equityCurve]
  )
  const initialEquity = equityCurve[0]?.equity ?? 0

  // K 线弹窗状态
  const [klineDialog, setKlineDialog] = useState<{ symbol: string; date: string } | null>(null)

  // 按日期分组交易记录（保持原有先后顺序）
  const tradesByDate = useMemo(() => {
    const map = new Map<string, BacktestTrade[]>()
    for (const t of trades) {
      const list = map.get(t.date) ?? []
      list.push(t)
      map.set(t.date, list)
    }
    return [...map.entries()]
  }, [trades])

  return (
    <>
      {/* 指标概览 */}
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid item xs={6} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">总收益率</Typography>
              <Typography
                variant="h5"
                className={`font-mono-num ${totalReturn >= 0 ? 'price-up' : 'price-down'}`}
                sx={{ fontWeight: 700 }}
              >
                {(totalReturn * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">年化收益率</Typography>
              <Typography
                variant="h5"
                className={`font-mono-num ${annualizedReturn >= 0 ? 'price-up' : 'price-down'}`}
                sx={{ fontWeight: 700 }}
              >
                {(annualizedReturn * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">最大回撤</Typography>
              <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700, color: 'warning.main' }}>
                -{(maxDrawdown * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
              <Typography variant="caption" color="text.secondary">夏普比率</Typography>
              <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700 }}>
                {sharpeRatio.toFixed(2)}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* 次级指标 */}
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid item xs={4}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
              <Typography variant="caption" color="text.secondary">胜率</Typography>
              <Typography variant="h6" className="font-mono-num">
                {(winRate * 100).toFixed(1)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={4}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
              <Typography variant="caption" color="text.secondary">总交易次数</Typography>
              <Typography variant="h6" className="font-mono-num">
                {totalTrades}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={4}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
              <Typography variant="caption" color="text.secondary">基准收益</Typography>
              <Typography variant="h6" className="font-mono-num">
                {(benchmarkReturn * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Alpha */}
      <Grid container spacing={2} sx={{ mb: 2 }}>
        <Grid item xs={6}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
              <Typography variant="caption" color="text.secondary">超额收益 (Alpha)</Typography>
              <Typography variant="h6" className={`font-mono-num ${alpha >= 0 ? 'price-up' : 'price-down'}`}>
                {(alpha * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6}>
          <Card>
            <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
              <Typography variant="caption" color="text.secondary">基准收益率</Typography>
              <Typography variant="h6" className={`font-mono-num ${benchmarkReturn >= 0 ? 'price-up' : 'price-down'}`}>
                {(benchmarkReturn * 100).toFixed(2)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Tab 切换：权益曲线 / 交易明细 */}
      <Card>
        <Tabs value={tab} onChange={(_, v) => onTabChange(v)} sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tab label="权益曲线" icon={<ChartIcon />} iconPosition="start" />
          <Tab label="交易明细" />
        </Tabs>

        {tab === 0 && (
          <CardContent>
            <ResponsiveContainer width="100%" height={350}>
              <LineChart data={_mergeCurves(equityCurve, benchmarkCurve)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: string) => v.slice(5)}
                />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`}
                />
                <RechartsTooltip
                  content={
                    <EquityTooltip
                      holdingsMap={holdingsMap}
                      hasBenchmark={benchmarkCurve.length > 0}
                    />
                  }
                />
                <Legend />
                <ReferenceLine y={0} stroke="#666" strokeDasharray="4 4" />
                <Line
                  type="monotone"
                  dataKey="strategyReturn"
                  stroke="#5c6bc0"
                  strokeWidth={2}
                  dot={false}
                  name="策略收益"
                />
                {benchmarkCurve.length > 0 && (
                  <Line
                    type="monotone"
                    dataKey="benchmarkReturn"
                    stroke="#ff7043"
                    strokeWidth={1.5}
                    dot={false}
                    name="基准收益"
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        )}

        {tab === 1 && (
          <>
            <TableContainer sx={{ maxHeight: 500, overflow: 'auto' }}>
              <Table stickyHeader size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ width: 72 }}>方向</TableCell>
                    <TableCell>标的</TableCell>
                    <TableCell align="right">价格</TableCell>
                    <TableCell align="right">数量</TableCell>
                    <TableCell>原因</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {tradesByDate.map(([date, dayTrades], groupIdx) => (
                    <React.Fragment key={date}>
                      {/* 组间空隙行 */}
                      {groupIdx > 0 && (
                        <TableRow sx={{ height: 10 }}>
                          <TableCell
                            colSpan={5}
                            sx={{ py: 0, bgcolor: 'background.default', border: 'none' }}
                          />
                        </TableRow>
                      )}
                      {/* 日期组标题行 */}
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          sx={{
                            py: 0.5, px: 2,
                            bgcolor: 'action.hover',
                            borderTop: '1px solid',
                            borderTopColor: 'divider',
                          }}
                        >
                          <Typography
                            component="span"
                            variant="caption"
                            sx={{ fontWeight: 700, fontFamily: 'monospace', color: 'text.primary' }}
                          >
                            {date}
                          </Typography>
                          <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1.5 }}>
                            {dayTrades.length} 笔
                            {dayTrades.filter(t => t.action === 'buy').length > 0 &&
                              ` · ${dayTrades.filter(t => t.action === 'buy').length} 买`}
                            {dayTrades.filter(t => t.action === 'sell').length > 0 &&
                              ` · ${dayTrades.filter(t => t.action === 'sell').length} 卖`}
                          </Typography>
                        </TableCell>
                      </TableRow>
                      {/* 当天各笔交易 */}
                      {dayTrades.map((trade: BacktestTrade, idx: number) => (
                        <TableRow key={idx} hover>
                          <TableCell>
                            <Chip
                              label={trade.action === 'buy' ? '买入' : '卖出'}
                              color={trade.action === 'buy' ? 'error' : 'success'}
                              size="small"
                              variant="outlined"
                            />
                          </TableCell>
                          <TableCell
                            sx={{
                              cursor: 'pointer',
                              color: 'primary.main',
                              fontFamily: 'monospace',
                              fontWeight: 600,
                              '&:hover': { textDecoration: 'underline' },
                            }}
                            onClick={() => setKlineDialog({ symbol: trade.symbol, date: trade.date })}
                          >
                            {trade.symbol}
                          </TableCell>
                          <TableCell align="right" className="font-mono-num">
                            {(trade.price ?? 0).toFixed(2)}
                          </TableCell>
                          <TableCell align="right" className="font-mono-num">
                            {trade.quantity ?? 0}
                          </TableCell>
                          <TableCell sx={{ color: 'text.secondary', fontSize: 12 }}>
                            {trade.reason ?? ''}
                          </TableCell>
                        </TableRow>
                      ))}
                    </React.Fragment>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>

            {/* K 线弹窗 */}
            {klineDialog && (
              <BacktestKLineDialog
                open
                symbol={klineDialog.symbol}
                clickedDate={klineDialog.date}
                trades={trades}
                equityCurve={equityCurve}
                onClose={() => setKlineDialog(null)}
              />
            )}
          </>
        )}
      </Card>
    </>
  )
}

export default BacktestPage
