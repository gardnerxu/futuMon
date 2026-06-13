import React from 'react'
import {
  Card,
  CardContent,
  Typography,
  Grid,
  Box,
  Chip,
  Divider
} from '@mui/material'
import {
  TrendingUp as UpIcon,
  TrendingDown as DownIcon
} from '@mui/icons-material'
import type { RealtimeQuote } from '../types'

interface RealtimePanelProps {
  quotes: RealtimeQuote[]
  loading?: boolean
}

/** 实时行情面板组件 */
const RealtimePanel: React.FC<RealtimePanelProps> = ({ quotes, loading }) => {
  if (loading && quotes.length === 0) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">加载行情数据...</Typography>
      </Box>
    )
  }

  if (quotes.length === 0) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">暂无实时行情数据</Typography>
      </Box>
    )
  }

  return (
    <Grid container spacing={1.5}>
      {quotes.map((quote) => {
        const isUp = quote.change >= 0

        return (
          <Grid item xs={12} sm={6} md={4} lg={3} key={quote.symbol}>
            <Card
              sx={{
                borderLeft: 3,
                borderColor: isUp ? 'error.main' : 'success.main'
              }}
            >
              <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                {/* 股票名称和代码 */}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {quote.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" className="font-mono-num">
                    {quote.symbol}
                  </Typography>
                </Box>

                {/* 当前价格 */}
                <Typography
                  variant="h5"
                  className={`font-mono-num ${isUp ? 'price-up' : 'price-down'}`}
                  sx={{ fontWeight: 700 }}
                >
                  {quote.price.toFixed(2)}
                </Typography>

                {/* 涨跌信息 */}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
                  {isUp ? (
                    <UpIcon sx={{ fontSize: 16, color: 'error.main' }} />
                  ) : (
                    <DownIcon sx={{ fontSize: 16, color: 'success.main' }} />
                  )}
                  <Typography
                    variant="body2"
                    className={`font-mono-num ${isUp ? 'price-up' : 'price-down'}`}
                  >
                    {isUp ? '+' : ''}{quote.change.toFixed(2)}
                    ({isUp ? '+' : ''}{quote.changePercent.toFixed(2)}%)
                  </Typography>
                </Box>

                <Divider sx={{ my: 0.5 }} />

                {/* 详细数据 */}
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.25 }}>
                  <Typography variant="caption" color="text.secondary">开: <span className="font-mono-num">{quote.open.toFixed(2)}</span></Typography>
                  <Typography variant="caption" color="text.secondary">高: <span className="font-mono-num">{quote.high.toFixed(2)}</span></Typography>
                  <Typography variant="caption" color="text.secondary">低: <span className="font-mono-num">{quote.low.toFixed(2)}</span></Typography>
                  <Typography variant="caption" color="text.secondary">量: <span className="font-mono-num">{(quote.volume / 10000).toFixed(0)}万</span></Typography>
                </Box>

                {quote.timestamp && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, textAlign: 'right' }}>
                    {new Date(quote.timestamp).toLocaleTimeString('zh-CN')}
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid>
        )
      })}
    </Grid>
  )
}

export default RealtimePanel
