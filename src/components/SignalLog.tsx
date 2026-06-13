import React from 'react'
import {
  Paper,
  Typography,
  List,
  ListItem,
  ListItemText,
  Chip,
  Box,
  Divider
} from '@mui/material'
import type { Signal } from '../types'

interface SignalLogProps {
  signals: Signal[]
  maxHeight?: number
}

/** 信号日志组件 */
const SignalLog: React.FC<SignalLogProps> = ({ signals, maxHeight = 400 }) => {
  if (signals.length === 0) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">暂无信号记录</Typography>
      </Paper>
    )
  }

  return (
    <Paper sx={{ maxHeight, overflow: 'auto' }}>
      <List disablePadding>
        {signals.map((signal, index) => (
          <React.Fragment key={`${signal.timestamp}-${index}`}>
            <ListItem sx={{ py: 1.5 }}>
              <ListItemText
                primary={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Chip
                      label={signal.action === 'buy' ? '买入' : '卖出'}
                      color={signal.action === 'buy' ? 'error' : 'success'}
                      size="small"
                    />
                    <Typography variant="body2" className="font-mono-num" sx={{ fontWeight: 600 }}>
                      {signal.symbol}
                    </Typography>
                    <Typography variant="body2" className="font-mono-num">
                      @ {signal.price.toFixed(2)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" className="font-mono-num">
                      x{signal.quantity}
                    </Typography>
                  </Box>
                }
                secondary={
                  <Box component="span" sx={{ display: 'block' }}>
                    <Typography variant="caption" color="text.secondary">
                      {signal.reason}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                      {new Date(signal.timestamp).toLocaleString('zh-CN')}
                      {signal.strategyId && ` | 策略: ${signal.strategyId}`}
                    </Typography>
                  </Box>
                }
              />
            </ListItem>
            {index < signals.length - 1 && <Divider component="li" />}
          </React.Fragment>
        ))}
      </List>
    </Paper>
  )
}

export default SignalLog
