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
import type { StockOverview } from '../types'

interface StockTableProps {
  stocks: StockOverview[]
  loading?: boolean
}

/** 股票列表表格组件 */
const StockTable: React.FC<StockTableProps> = ({ stocks, loading }) => {
  if (loading) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">加载中...</Typography>
      </Paper>
    )
  }

  if (stocks.length === 0) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography color="text.secondary">暂无股票数据</Typography>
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
            <TableCell align="right">起始日期</TableCell>
            <TableCell align="right">结束日期</TableCell>
            <TableCell align="right">数据行数</TableCell>
            <TableCell align="right">缺失天数</TableCell>
            <TableCell align="right">最后更新</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {stocks.map((stock) => (
            <TableRow key={stock.symbol} hover>
              <TableCell>
                <Typography variant="body2" className="font-mono-num" sx={{ fontWeight: 600 }}>
                  {stock.symbol}
                </Typography>
              </TableCell>
              <TableCell>{stock.name}</TableCell>
              <TableCell align="right" className="font-mono-num">{stock.startDate}</TableCell>
              <TableCell align="right" className="font-mono-num">{stock.endDate}</TableCell>
              <TableCell align="right" className="font-mono-num">{stock.totalRows}</TableCell>
              <TableCell align="right">
                {stock.missingDates.length > 0 ? (
                  <Chip
                    label={stock.missingDates.length}
                    size="small"
                    color="warning"
                  />
                ) : (
                  <Chip label="0" size="small" color="success" />
                )}
              </TableCell>
              <TableCell align="right" className="font-mono-num">
                {stock.lastUpdate ? new Date(stock.lastUpdate).toLocaleDateString('zh-CN') : '-'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}

export default StockTable
