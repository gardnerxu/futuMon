import React from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Typography,
  Chip,
  Box
} from '@mui/material'
import type { Position } from '../types'

interface PositionTableProps {
  positions: Position[]
  loading?: boolean
}

/** 持仓表格组件 */
const PositionTable: React.FC<PositionTableProps> = ({ positions, loading }) => {
  if (loading) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">加载中...</Typography>
      </Paper>
    )
  }

  if (positions.length === 0) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">暂无持仓</Typography>
      </Paper>
    )
  }

  return (
    <TableContainer component={Paper}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>代码</TableCell>
            <TableCell>名称</TableCell>
            <TableCell align="right">持仓数量</TableCell>
            <TableCell align="right">成本价</TableCell>
            <TableCell align="right">现价</TableCell>
            <TableCell align="right">市值</TableCell>
            <TableCell align="right">盈亏</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {positions.map((pos) => {
            const profitPercent = pos.avgCost > 0
              ? ((pos.currentPrice - pos.avgCost) / pos.avgCost * 100)
              : 0
            const isProfit = pos.profitLoss >= 0

            return (
              <TableRow key={pos.symbol} hover>
                <TableCell>
                  <Typography variant="body2" className="font-mono-num" sx={{ fontWeight: 600 }}>
                    {pos.symbol}
                  </Typography>
                </TableCell>
                <TableCell>{pos.name}</TableCell>
                <TableCell align="right" className="font-mono-num">{pos.quantity}</TableCell>
                <TableCell align="right" className="font-mono-num">{pos.avgCost.toFixed(2)}</TableCell>
                <TableCell align="right" className="font-mono-num">
                  <Typography
                    component="span"
                    className={isProfit ? 'price-up' : 'price-down'}
                    sx={{ fontWeight: 600 }}
                  >
                    {pos.currentPrice.toFixed(2)}
                  </Typography>
                </TableCell>
                <TableCell align="right" className="font-mono-num">
                  {pos.marketValue.toFixed(2)}
                </TableCell>
                <TableCell align="right">
                  <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                    <Typography
                      variant="body2"
                      className={`font-mono-num ${isProfit ? 'price-up' : 'price-down'}`}
                      sx={{ fontWeight: 600 }}
                    >
                      {isProfit ? '+' : ''}{pos.profitLoss.toFixed(2)}
                    </Typography>
                    <Chip
                      label={`${isProfit ? '+' : ''}${profitPercent.toFixed(2)}%`}
                      size="small"
                      color={isProfit ? 'error' : 'success'}
                      sx={{ height: 20, fontSize: '0.7rem' }}
                    />
                  </Box>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

export default PositionTable
