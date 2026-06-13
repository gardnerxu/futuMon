import React from 'react'
import {
  Card,
  CardContent,
  CardActions,
  Typography,
  Chip,
  Box,
  IconButton,
  Tooltip
} from '@mui/material'
import {
  PlayArrow as PlayIcon,
  Pause as PauseIcon,
  Error as ErrorIcon,
  Stop as StopIcon
} from '@mui/icons-material'
import type { Strategy } from '../types'

interface StrategyCardProps {
  strategy: Strategy
  onToggle?: (id: string, enabled: boolean) => void
  onClick?: (id: string) => void
}

/** 策略状态颜色映射 */
const statusColorMap: Record<Strategy['status'], 'success' | 'warning' | 'error' | 'default'> = {
  running: 'success',
  paused: 'warning',
  stopped: 'default',
  error: 'error'
}

/** 策略状态文本映射 */
const statusLabelMap: Record<Strategy['status'], string> = {
  running: '运行中',
  paused: '已暂停',
  stopped: '已停止',
  error: '错误'
}

/** 策略卡片组件 */
const StrategyCard: React.FC<StrategyCardProps> = ({ strategy, onToggle, onClick }) => {
  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation()
    onToggle?.(strategy.id, strategy.status !== 'running')
  }

  return (
    <Card
      sx={{
        cursor: 'pointer',
        transition: 'transform 0.2s, box-shadow 0.2s',
        '&:hover': {
          transform: 'translateY(-2px)',
          boxShadow: 4
        }
      }}
      onClick={() => onClick?.(strategy.id)}
    >
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {strategy.name}
          </Typography>
          <Chip
            label={statusLabelMap[strategy.status]}
            color={statusColorMap[strategy.status]}
            size="small"
            icon={strategy.status === 'error' ? <ErrorIcon /> : undefined}
          />
        </Box>

        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          ID: {strategy.id}
        </Typography>

        {/* 策略关联股票 */}
        {strategy.config.symbols.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
            {strategy.config.symbols.slice(0, 5).map((s) => (
              <Chip key={s} label={s} size="small" variant="outlined" />
            ))}
            {strategy.config.symbols.length > 5 && (
              <Chip label={`+${strategy.config.symbols.length - 5}`} size="small" variant="outlined" />
            )}
          </Box>
        )}

        {/* 最近运行信息 */}
        {strategy.lastRun && (
          <Typography variant="caption" color="text.secondary">
            最近运行: {new Date(strategy.lastRun).toLocaleString('zh-CN')}
          </Typography>
        )}

        {/* 最近信号 */}
        {strategy.lastSignal && (
          <Box sx={{ mt: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Chip
              label={strategy.lastSignal.action === 'buy' ? '买入' : '卖出'}
              color={strategy.lastSignal.action === 'buy' ? 'error' : 'success'}
              size="small"
            />
            <Typography variant="caption" className="font-mono-num">
              {strategy.lastSignal.symbol} @ {strategy.lastSignal.price.toFixed(2)}
            </Typography>
          </Box>
        )}
      </CardContent>

      <CardActions sx={{ justifyContent: 'flex-end' }}>
        <Tooltip title={strategy.status === 'running' ? '暂停' : '启动'}>
          <IconButton
            size="small"
            onClick={handleToggle}
            color={strategy.status === 'running' ? 'warning' : 'success'}
          >
            {strategy.status === 'running' ? <PauseIcon /> : <PlayIcon />}
          </IconButton>
        </Tooltip>
      </CardActions>
    </Card>
  )
}

export default StrategyCard
