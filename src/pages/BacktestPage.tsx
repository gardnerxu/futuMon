import React, { useEffect, useState } from 'react'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Grid,
  TextField,
  MenuItem,
  CircularProgress,
  Snackbar,
  Alert,
  Divider
} from '@mui/material'
import {
  PlayArrow as RunIcon,
  TrendingUp as ChartIcon
} from '@mui/icons-material'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend
} from 'recharts'
import { useBacktest, useStrategy } from '../hooks/useIpc'
import type { BacktestResult } from '../types'

/** 回测中心页面 */
const BacktestPage: React.FC = () => {
  const { strategies, fetchList } = useStrategy()
  const { result, running, run } = useBacktest()

  const [strategyId, setStrategyId] = useState('')
  const [symbols, setSymbols] = useState('000001.SZ')
  const [startDate, setStartDate] = useState('2024-01-01')
  const [endDate, setEndDate] = useState('2024-12-31')
  const [initialCash, setInitialCash] = useState('1000000')
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')

  useEffect(() => {
    fetchList()
  }, [fetchList])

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
        symbols: symbols.split(/[,，\s]+/).filter(Boolean),
        startDate,
        endDate,
        initialCash: Number(initialCash) || 1000000,
        params: {}
      })
    } catch (err) {
      setSnackMsg('回测运行失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  return (
    <Box>
      {/* 顶部 */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            回测中心
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            使用历史数据验证策略表现
          </Typography>
        </Box>
      </Box>

      <Grid container spacing={3}>
        {/* 回测参数配置 */}
        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>回测参数</Typography>
              <Divider sx={{ mb: 2 }} />

              <TextField
                select
                label="选择策略"
                value={strategyId}
                onChange={(e) => setStrategyId(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
              >
                <MenuItem value="">请选择</MenuItem>
                {strategies.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>
                ))}
              </TextField>

              <TextField
                label="股票代码"
                placeholder="000001.SZ,600000.SH"
                value={symbols}
                onChange={(e) => setSymbols(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
              />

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

              <TextField
                label="初始资金"
                type="number"
                value={initialCash}
                onChange={(e) => setInitialCash(e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
              />

              <Button
                variant="contained"
                fullWidth
                startIcon={running ? <CircularProgress size={16} color="inherit" /> : <RunIcon />}
                onClick={handleRun}
                disabled={running}
              >
                {running ? '运行中...' : '运行回测'}
              </Button>
            </CardContent>
          </Card>
        </Grid>

        {/* 回测结果 */}
        <Grid item xs={12} md={8}>
          {result ? (
            <>
              {/* 指标概览 */}
              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={6} sm={3}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
                      <Typography variant="caption" color="text.secondary">总收益率</Typography>
                      <Typography
                        variant="h5"
                        className={`font-mono-num ${result.totalReturn >= 0 ? 'price-up' : 'price-down'}`}
                        sx={{ fontWeight: 700 }}
                      >
                        {(result.totalReturn * 100).toFixed(2)}%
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
                        className={`font-mono-num ${result.annualizedReturn >= 0 ? 'price-up' : 'price-down'}`}
                        sx={{ fontWeight: 700 }}
                      >
                        {(result.annualizedReturn * 100).toFixed(2)}%
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
                      <Typography variant="caption" color="text.secondary">最大回撤</Typography>
                      <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700, color: 'warning.main' }}>
                        -{(result.maxDrawdown * 100).toFixed(2)}%
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1.5, '&:last-child': { pb: 1.5 } }}>
                      <Typography variant="caption" color="text.secondary">夏普比率</Typography>
                      <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700 }}>
                        {result.sharpeRatio.toFixed(2)}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>

              {/* 额外指标 */}
              <Grid container spacing={2} sx={{ mb: 2 }}>
                <Grid item xs={4}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
                      <Typography variant="caption" color="text.secondary">胜率</Typography>
                      <Typography variant="h6" className="font-mono-num">
                        {(result.winRate * 100).toFixed(1)}%
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={4}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
                      <Typography variant="caption" color="text.secondary">总交易次数</Typography>
                      <Typography variant="h6" className="font-mono-num">
                        {result.totalTrades}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={4}>
                  <Card>
                    <CardContent sx={{ textAlign: 'center', py: 1, '&:last-child': { pb: 1 } }}>
                      <Typography variant="caption" color="text.secondary">交易对数</Typography>
                      <Typography variant="h6" className="font-mono-num">
                        {result.trades.length}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>

              {/* 权益曲线 */}
              <Card>
                <CardContent>
                  <Typography variant="h6" sx={{ mb: 2 }}>
                    <ChartIcon sx={{ mr: 1, verticalAlign: 'middle' }} />
                    权益曲线
                  </Typography>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={result.equityCurve}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 11 }}
                        tickFormatter={(v: string) => v.slice(5)}
                      />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        tickFormatter={(v: number) => `${(v / 10000).toFixed(0)}万`}
                      />
                      <RechartsTooltip
                        formatter={(value: number) => [`${value.toFixed(2)}`, '权益']}
                        labelFormatter={(label: string) => `日期: ${label}`}
                      />
                      <Legend />
                      <Line
                        type="monotone"
                        dataKey="equity"
                        stroke="#5c6bc0"
                        strokeWidth={2}
                        dot={false}
                        name="权益"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </>
          ) : (
            <Card>
              <CardContent sx={{ textAlign: 'center', py: 8 }}>
                {running ? (
                  <>
                    <CircularProgress sx={{ mb: 2 }} />
                    <Typography variant="h6" color="text.secondary">回测运行中...</Typography>
                    <Typography variant="body2" color="text.secondary">请稍候</Typography>
                  </>
                ) : (
                  <>
                    <ChartIcon sx={{ fontSize: 64, color: 'grey.700', mb: 2 }} />
                    <Typography variant="h6" color="text.secondary">选择策略并运行回测</Typography>
                    <Typography variant="body2" color="text.secondary">
                      配置回测参数后点击"运行回测"按钮
                    </Typography>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </Grid>
      </Grid>

      {/* 提示消息 */}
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

export default BacktestPage
