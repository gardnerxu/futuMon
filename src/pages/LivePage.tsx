import React, { useEffect, useState } from 'react'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Grid,
  Chip,
  Snackbar,
  Alert,
  Divider
} from '@mui/material'
import {
  PlayArrow as StartIcon,
  Stop as StopIcon,
  Refresh as RefreshIcon,
  Schedule as ScheduleIcon
} from '@mui/icons-material'
import RealtimePanel from '../components/RealtimePanel'
import SignalLog from '../components/SignalLog'
import { useRealtime, useScheduler, useStrategy, usePythonLog } from '../hooks/useIpc'

/** 实时运行页面 */
const LivePage: React.FC = () => {
  const { quotes, loading: quotesLoading, fetchQuotes, refresh: refreshRealtime } = useRealtime()
  const { status, start, stop, fetchStatus } = useScheduler()
  const { strategies, fetchList } = useStrategy()
  const { logs } = usePythonLog()

  const [allSignals, setAllSignals] = useState<import('../types').Signal[]>([])
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')

  useEffect(() => {
    fetchStatus()
    fetchList()
  }, [fetchStatus, fetchList])

  /** 启动调度器 */
  const handleStart = async () => {
    try {
      await start()
      setSnackMsg('调度器已启动')
      setSnackOpen(true)
      fetchStatus()
    } catch (err) {
      setSnackMsg('启动失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 停止调度器 */
  const handleStop = async () => {
    try {
      await stop()
      setSnackMsg('调度器已停止')
      setSnackOpen(true)
      fetchStatus()
    } catch (err) {
      setSnackMsg('停止失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 手动刷新行情 */
  const handleRefresh = async () => {
    try {
      await refreshRealtime()
      // 收集所有策略关联的股票代码
      const allSymbols = strategies
        .filter((s) => s.status === 'running')
        .flatMap((s) => s.config.symbols)
      const uniqueSymbols = [...new Set(allSymbols)]
      if (uniqueSymbols.length > 0) {
        await fetchQuotes(uniqueSymbols)
      }
      setSnackMsg('行情数据已刷新')
      setSnackOpen(true)
    } catch (err) {
      setSnackMsg('刷新失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  // 运行中策略数量
  const runningCount = strategies.filter((s) => s.status === 'running').length

  return (
    <Box>
      {/* 顶部操作栏 */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            实时运行
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            监控实时行情和策略信号
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <Chip
            icon={<ScheduleIcon />}
            label={status.running ? '调度器运行中' : '调度器已停止'}
            color={status.running ? 'success' : 'default'}
            variant="outlined"
          />
          {status.running ? (
            <Button
              variant="outlined"
              color="warning"
              startIcon={<StopIcon />}
              onClick={handleStop}
              size="small"
            >
              停止调度
            </Button>
          ) : (
            <Button
              variant="contained"
              color="success"
              startIcon={<StartIcon />}
              onClick={handleStart}
              size="small"
            >
              启动调度
            </Button>
          )}
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={handleRefresh}
            size="small"
          >
            刷新行情
          </Button>
        </Box>
      </Box>

      <Grid container spacing={3}>
        {/* 调度器状态卡片 */}
        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>调度状态</Typography>
              <Divider sx={{ mb: 2 }} />

              <Box sx={{ display: 'grid', gap: 1.5 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">调度器</Typography>
                  <Chip
                    label={status.running ? '运行中' : '已停止'}
                    color={status.running ? 'success' : 'default'}
                    size="small"
                  />
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">运行策略数</Typography>
                  <Typography variant="body2" className="font-mono-num">{runningCount}</Typography>
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">策略总数</Typography>
                  <Typography variant="body2" className="font-mono-num">{strategies.length}</Typography>
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">下次运行</Typography>
                  <Typography variant="body2" className="font-mono-num">
                    {status.nextRun ? new Date(status.nextRun).toLocaleTimeString('zh-CN') : '-'}
                  </Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>

        {/* 运行策略列表 */}
        <Grid item xs={12} md={8}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>策略状态</Typography>
              <Divider sx={{ mb: 2 }} />

              {strategies.length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                  暂无策略
                </Typography>
              ) : (
                <Box sx={{ display: 'grid', gap: 1 }}>
                  {strategies.map((s) => (
                    <Box
                      key={s.id}
                      sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        p: 1,
                        borderRadius: 1,
                        bgcolor: 'grey.900'
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Chip
                          label={s.status === 'running' ? '运行' : '停止'}
                          color={s.status === 'running' ? 'success' : 'default'}
                          size="small"
                        />
                        <Typography variant="body2">{s.name}</Typography>
                      </Box>
                      <Typography variant="caption" color="text.secondary">
                        {s.lastRun ? `上次: ${new Date(s.lastRun).toLocaleTimeString('zh-CN')}` : '未运行'}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* 实时行情 */}
        <Grid item xs={12}>
          <Typography variant="h6" sx={{ mb: 2 }}>实时行情</Typography>
          <RealtimePanel quotes={quotes} loading={quotesLoading} />
        </Grid>

        {/* 信号日志 */}
        <Grid item xs={12} md={6}>
          <Typography variant="h6" sx={{ mb: 2 }}>信号日志</Typography>
          <SignalLog signals={allSignals} maxHeight={300} />
        </Grid>

        {/* Python 日志 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>Python 日志</Typography>
              <Divider sx={{ mb: 2 }} />
              <Box
                sx={{
                  bgcolor: 'grey.900',
                  borderRadius: 1,
                  p: 2,
                  fontFamily: 'monospace',
                  fontSize: '0.75rem',
                  maxHeight: 300,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  color: 'grey.300'
                }}
              >
                {logs.length > 0
                  ? logs.map((l, i) => `[${l.source}] ${l.message}`).join('\n')
                  : '暂无日志'}
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* 提示消息 */}
      <Snackbar
        open={snackOpen}
        autoHideDuration={3000}
        onClose={() => setSnackOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackOpen(false)} severity="info" sx={{ width: '100%' }}>
          {snackMsg}
        </Alert>
      </Snackbar>
    </Box>
  )
}

export default LivePage
