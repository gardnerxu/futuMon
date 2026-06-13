import React, { useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Grid,
  Chip,
  Divider,
  IconButton,
  Tooltip,
  Snackbar,
  Alert
} from '@mui/material'
import {
  ArrowBack as BackIcon,
  PlayArrow as PlayIcon,
  Pause as PauseIcon,
  Refresh as RefreshIcon
} from '@mui/icons-material'
import SignalLog from '../components/SignalLog'
import { useStrategy } from '../hooks/useIpc'
import type { Strategy } from '../types'

/** 策略详情页面 */
const StrategyDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { currentStrategy, signals, log, loading, fetchDetail, toggle, fetchSignals, fetchLog } = useStrategy()
  const [snackOpen, setSnackOpen] = React.useState(false)
  const [snackMsg, setSnackMsg] = React.useState('')

  useEffect(() => {
    if (id) {
      fetchDetail(id)
      fetchSignals(id)
      fetchLog(id)
    }
  }, [id, fetchDetail, fetchSignals, fetchLog])

  /** 切换策略启停 */
  const handleToggle = async () => {
    if (!id || !currentStrategy) return
    try {
      await toggle(id, currentStrategy.status !== 'running')
      fetchDetail(id)
      setSnackMsg(currentStrategy.status === 'running' ? '策略已暂停' : '策略已启动')
      setSnackOpen(true)
    } catch (err) {
      setSnackMsg('操作失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 刷新策略信息 */
  const handleRefresh = () => {
    if (id) {
      fetchDetail(id)
      fetchSignals(id)
      fetchLog(id)
    }
  }

  if (!currentStrategy && !loading) {
    return (
      <Box sx={{ textAlign: 'center', py: 8 }}>
        <Typography variant="h6" color="text.secondary">策略不存在</Typography>
        <Button sx={{ mt: 2 }} onClick={() => navigate('/strategy')}>返回策略列表</Button>
      </Box>
    )
  }

  const strategy: Strategy = currentStrategy || {
    id: id || '',
    name: '加载中...',
    folder: '',
    status: 'stopped',
    lastRun: null,
    lastSignal: null,
    config: { enabled: false, symbols: [], params: {} }
  }

  const statusLabelMap: Record<Strategy['status'], string> = {
    running: '运行中',
    paused: '已暂停',
    stopped: '已停止',
    error: '错误'
  }

  return (
    <Box>
      {/* 顶部导航 */}
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
        <IconButton onClick={() => navigate('/strategy')} sx={{ mr: 1 }}>
          <BackIcon />
        </IconButton>
        <Typography variant="h5" sx={{ fontWeight: 700, flexGrow: 1 }}>
          {strategy.name}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title="刷新">
            <IconButton onClick={handleRefresh}>
              <RefreshIcon />
            </IconButton>
          </Tooltip>
          <Button
            variant="contained"
            startIcon={strategy.status === 'running' ? <PauseIcon /> : <PlayIcon />}
            onClick={handleToggle}
            color={strategy.status === 'running' ? 'warning' : 'success'}
            size="small"
          >
            {strategy.status === 'running' ? '暂停' : '启动'}
          </Button>
        </Box>
      </Box>

      <Grid container spacing={3}>
        {/* 策略信息 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>策略信息</Typography>
              <Divider sx={{ mb: 2 }} />

              <Box sx={{ display: 'grid', gap: 1.5 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">状态</Typography>
                  <Chip
                    label={statusLabelMap[strategy.status]}
                    color={strategy.status === 'running' ? 'success' : strategy.status === 'error' ? 'error' : 'default'}
                    size="small"
                  />
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">策略 ID</Typography>
                  <Typography variant="body2" className="font-mono-num">{strategy.id}</Typography>
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">策略目录</Typography>
                  <Typography variant="body2" className="font-mono-num" sx={{ maxWidth: 250, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {strategy.folder}
                  </Typography>
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">最近运行</Typography>
                  <Typography variant="body2">
                    {strategy.lastRun ? new Date(strategy.lastRun).toLocaleString('zh-CN') : '未运行'}
                  </Typography>
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" color="text.secondary">关联股票</Typography>
                  <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    {strategy.config.symbols.length > 0 ? (
                      strategy.config.symbols.map((s) => (
                        <Chip key={s} label={s} size="small" variant="outlined" />
                      ))
                    ) : (
                      <Typography variant="body2" color="text.secondary">未设置</Typography>
                    )}
                  </Box>
                </Box>
              </Box>

              {/* 策略参数 */}
              {Object.keys(strategy.config.params).length > 0 && (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>策略参数</Typography>
                  {Object.entries(strategy.config.params).map(([key, value]) => (
                    <Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography variant="body2" color="text.secondary">{key}</Typography>
                      <Typography variant="body2" className="font-mono-num">{String(value)}</Typography>
                    </Box>
                  ))}
                </>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* 最近信号 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>信号记录</Typography>
              <Divider sx={{ mb: 2 }} />
              <SignalLog signals={signals} maxHeight={350} />
            </CardContent>
          </Card>
        </Grid>

        {/* 运行日志 */}
        <Grid item xs={12}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>运行日志</Typography>
              <Divider sx={{ mb: 2 }} />
              <Box
                sx={{
                  bgcolor: 'grey.900',
                  borderRadius: 1,
                  p: 2,
                  fontFamily: 'monospace',
                  fontSize: '0.8rem',
                  maxHeight: 300,
                  overflow: 'auto',
                  whiteSpace: 'pre-wrap',
                  color: 'grey.300'
                }}
              >
                {log || '暂无运行日志'}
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

export default StrategyDetailPage
