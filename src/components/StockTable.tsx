import React, { useState, useMemo, useEffect, useCallback } from 'react'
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
  Box,
  TextField,
  TablePagination,
  Dialog,
  DialogTitle,
  DialogContent,
  IconButton,
  Alert,
  CircularProgress,
  Card,
  CardContent,
  Grid,
  Tabs,
  Tab
} from '@mui/material'
import {
  Close as CloseIcon,
  Search as SearchIcon,
  CheckCircle as CheckIcon,
  Warning as WarningIcon,
  Description as FileIcon,
  CandlestickChart as CandlestickChartIcon
} from '@mui/icons-material'
import type { StockOverview } from '../types'
import KLineChart from './KLineChart'
import type { KLineData } from './KLineChart'

interface StockTableProps {
  stocks: StockOverview[]
  loading?: boolean
  onStockClick?: (symbol: string) => void
}

const PAGE_SIZE_OPTIONS = [20, 50, 100]

/** 股票列表表格组件 — 分页+搜索 */
const StockTable: React.FC<StockTableProps> = ({ stocks, loading, onStockClick }) => {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [rowsPerPage, setRowsPerPage] = useState(PAGE_SIZE_OPTIONS[0])

  // 搜索过滤
  const filteredStocks = useMemo(() => {
    if (!search.trim()) return stocks
    const q = search.toLowerCase().trim()
    return stocks.filter(
      (s) =>
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q)
    )
  }, [stocks, search])

  // 分页
  const pagedStocks = useMemo(() => {
    const start = page * rowsPerPage
    return filteredStocks.slice(start, start + rowsPerPage)
  }, [filteredStocks, page, rowsPerPage])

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
        <Typography color="text.secondary">暂无股票数据，请先在设置中配置数据目录并下载数据</Typography>
      </Paper>
    )
  }

  return (
    <Paper>
      {/* 搜索栏 */}
      <Box sx={{ p: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
        <SearchIcon sx={{ color: 'text.secondary' }} />
        <TextField
          placeholder="搜索股票代码或名称..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(0)
          }}
          size="small"
          variant="standard"
          fullWidth
        />
        <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
          共 {filteredStocks.length} 只
        </Typography>
      </Box>

      <TableContainer sx={{ maxHeight: 600 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>代码</TableCell>
              <TableCell>名称</TableCell>
              <TableCell align="right">起始日期</TableCell>
              <TableCell align="right">结束日期</TableCell>
              <TableCell align="right">数据行数</TableCell>
              <TableCell align="center">数据状态</TableCell>
              <TableCell align="right">最后更新</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {pagedStocks.map((stock) => (
              <TableRow
                key={stock.symbol}
                hover
                onClick={() => onStockClick?.(stock.symbol)}
                sx={{ cursor: 'pointer', '&:hover': { backgroundColor: 'action.hover' } }}
              >
                <TableCell>
                  <Typography variant="body2" className="font-mono-num" sx={{ fontWeight: 600, color: 'primary.main' }}>
                    {stock.symbol}
                  </Typography>
                </TableCell>
                <TableCell>{stock.name}</TableCell>
                <TableCell align="right" className="font-mono-num">{stock.startDate || '-'}</TableCell>
                <TableCell align="right" className="font-mono-num">{stock.endDate || '-'}</TableCell>
                <TableCell align="right" className="font-mono-num">{stock.totalRows || 0}</TableCell>
                <TableCell align="center">
                  {stock.totalRows === 0 ? (
                    <Chip
                      label="未下载"
                      size="small"
                      color="default"
                      variant="outlined"
                    />
                  ) : (stock.missingCount ?? stock.missingDates.length) > 0 ? (
                    <Chip
                      label={`缺${stock.missingCount ?? stock.missingDates.length}天`}
                      size="small"
                      color="warning"
                      variant="outlined"
                    />
                  ) : (
                    <Chip label="完整" size="small" color="success" variant="outlined" />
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

      <TablePagination
        component="div"
        count={filteredStocks.length}
        page={page}
        onPageChange={(_, p) => setPage(p)}
        rowsPerPage={rowsPerPage}
        onRowsPerPageChange={(e) => {
          setRowsPerPage(parseInt(e.target.value, 10))
          setPage(0)
        }}
        rowsPerPageOptions={PAGE_SIZE_OPTIONS}
        labelRowsPerPage="每页行数"
        labelDisplayedRows={({ from, to, count }) => `${from}-${to} / ${count}`}
      />
    </Paper>
  )
}

export default StockTable

/** 单只股票详情数据类型（不再包含 dailyAllRows，K线数据按需加载） */
export interface StockDetailData {
  symbol: string
  name: string
  dailyComplete: boolean
  dailyRows: number
  dailyStartDate: string
  dailyEndDate: string
  financialRows: number
  financialStartDate: string
  financialEndDate: string
  missingDates: string[]
  financialPreview: { date: string; pe?: number; pe_ttm?: number; pb?: number; ps?: number; total_mv?: number; circ_mv?: number; dv_ratio?: number }[]
  error?: string
}

/** 单只股票详情弹窗 — 含K线图（K线数据按需加载） */
export const StockDetailDialog: React.FC<{
  open: boolean
  symbol: string
  stock: StockOverview | null
  detail: StockDetailData | null
  detailLoading: boolean
  onClose: () => void
}> = ({ open, symbol, stock, detail, detailLoading, onClose }) => {
  const [activeTab, setActiveTab] = useState(0)
  const [kLineData, setKLineData] = useState<KLineData[]>([])
  const [kLineLoading, setKLineLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [allDataLoaded, setAllDataLoaded] = useState(false)

  // 当详情加载完成且有日线数据时，一次性加载该股票的全部历史K线
  // （单只股票全history仅数千行，一次加载即可让底部滑块跨整个DB范围工作）
  useEffect(() => {
    if (!detail || detail.dailyRows === 0 || !open) {
      setKLineData([])
      setAllDataLoaded(false)
      return
    }

    let cancelled = false
    setKLineLoading(true)
    setAllDataLoaded(false)

    // 全量加载：用 DB 起始日期作为 startDate，limit 取足够大值覆盖全部交易日
    const startDateStr = detail.dailyStartDate || undefined
    window.api.dataGetDailyData(symbol, {
      startDate: startDateStr,
      offset: 0,
      limit: 100000,
    }).then((result) => {
      if (cancelled) return
      const rows = (result as { rows?: Record<string, unknown>[]; total?: number }).rows || []
      const data: KLineData[] = rows
        .filter(row => row.open != null && row.close != null && row.high != null && row.low != null)
        .map(row => ({
          date: String(row.date || ''),
          open: Number(row.open) || 0,
          high: Number(row.high) || 0,
          low: Number(row.low) || 0,
          close: Number(row.close) || 0,
          volume: Number(row.volume) || 0,
          amount: row.amount != null ? Number(row.amount) : undefined,
        }))
      setKLineData(data)
      setAllDataLoaded(true)   // 已全量加载，无需再分块拉取
      setKLineLoading(false)
    }).catch(() => {
      if (!cancelled) {
        setKLineData([])
        setKLineLoading(false)
      }
    })

    return () => { cancelled = true }
  }, [detail, symbol, open])

  // 已改为打开即全量加载，无需分块加载更早数据
  const handleLoadMore = useCallback(() => {
    // no-op：全部历史已在打开时加载完毕
  }, [])

  // 切换股票时重置 tab
  useEffect(() => {
    setActiveTab(0)
  }, [symbol])

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CandlestickChartIcon color="primary" />
          <Typography variant="h6" className="font-mono-num">{symbol}</Typography>
          {detail?.name && detail.name !== symbol && (
            <Typography variant="body1">— {detail.name}</Typography>
          )}
          {stock?.name && !detail?.name && (
            <Typography variant="body1">— {stock.name}</Typography>
          )}
        </Box>
        <IconButton onClick={onClose} size="small">
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {detailLoading ? (
          <Box sx={{ textAlign: 'center', py: 4 }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>加载数据中...</Typography>
          </Box>
        ) : detail ? (
          <Box>
            {/* 错误提示 */}
            {detail.error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                加载数据时出错: {detail.error}
              </Alert>
            )}

            {/* 数据完整性总结 */}
            <Card variant="outlined" sx={{ mb: 2 }}>
              <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                  {detail.dailyComplete ? (
                    <CheckIcon color="success" fontSize="small" />
                  ) : (
                    <WarningIcon color="warning" fontSize="small" />
                  )}
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    数据完整性
                  </Typography>
                  <Box sx={{ flex: 1 }} />
                  <Chip
                    label={detail.dailyRows > 0 ? `${detail.dailyRows} 条日线` : '无日线数据'}
                    size="small"
                    color={detail.dailyRows > 0 ? 'primary' : 'default'}
                    variant="outlined"
                  />
                  <Chip
                    label={detail.financialRows > 0 ? `${detail.financialRows} 条财务` : '无财务数据'}
                    size="small"
                    color={detail.financialRows > 0 ? 'primary' : 'default'}
                    variant="outlined"
                  />
                </Box>
                <Grid container spacing={2}>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary">日线范围</Typography>
                    <Typography variant="body2">
                      {detail.dailyRows > 0
                        ? `${detail.dailyStartDate} ~ ${detail.dailyEndDate}`
                        : '无数据'}
                    </Typography>
                  </Grid>
                  <Grid item xs={6}>
                    <Typography variant="caption" color="text.secondary">财务范围</Typography>
                    <Typography variant="body2">
                      {detail.financialRows > 0
                        ? `${detail.financialStartDate} ~ ${detail.financialEndDate}`
                        : '无数据'}
                    </Typography>
                  </Grid>
                </Grid>
                {detail.missingDates.length > 0 && (
                  <Alert severity="warning" sx={{ mt: 1, py: 0 }}>
                    缺失 {detail.missingDates.length} 个交易日（K线图中以橙色三角警示标识）
                  </Alert>
                )}
              </CardContent>
            </Card>

            {/* 标签页切换：K线图 / 财务数据 */}
            <Tabs
              value={activeTab}
              onChange={(_, v) => setActiveTab(v)}
              sx={{ mb: 1, minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0 } }}
            >
              <Tab label="K线图" icon={<CandlestickChartIcon />} iconPosition="start" />
              <Tab label="估值指标" icon={<FileIcon />} iconPosition="start" />
            </Tabs>

            {activeTab === 0 && (
              <Box>
                {kLineLoading ? (
                  <Box sx={{ textAlign: 'center', py: 4 }}>
                    <CircularProgress />
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>加载K线数据...</Typography>
                  </Box>
                ) : kLineData.length > 0 ? (
                  <KLineChart
                    data={kLineData}
                    missingDates={detail.missingDates}
                    symbol={symbol}
                    name={detail.name || stock?.name || ''}
                    startDate={detail.dailyStartDate}
                    endDate={detail.dailyEndDate}
                    height={480}
                    loadingMore={loadingMore}
                    onScrollToStart={handleLoadMore}
                  />
                ) : (
                  <Alert severity="info" sx={{ py: 4, textAlign: 'center' }}>
                    暂无日线数据，请先下载该股票的历史数据
                  </Alert>
                )}
              </Box>
            )}

            {activeTab === 1 && (
              <Box>
                {detail.financialPreview.length > 0 ? (
                  <TableContainer component={Paper} variant="outlined" sx={{ maxHeight: 400 }}>
                    <Table size="small" stickyHeader>
                      <TableHead>
                        <TableRow>
                          <TableCell>日期</TableCell>
                          <TableCell align="right">PE</TableCell>
                          <TableCell align="right">PE_TTM</TableCell>
                          <TableCell align="right">PB</TableCell>
                          <TableCell align="right">PS</TableCell>
                          <TableCell align="right">股息率(%)</TableCell>
                          <TableCell align="right">总市值(万)</TableCell>
                          <TableCell align="right">流通市值(万)</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {detail.financialPreview.map((row, idx) => (
                          <TableRow key={idx}>
                            <TableCell className="font-mono-num">{row.date}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.pe?.toFixed(2) ?? '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.pe_ttm?.toFixed(2) ?? '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.pb?.toFixed(2) ?? '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.ps?.toFixed(2) ?? '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.dv_ratio?.toFixed(2) ?? '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.total_mv ? (row.total_mv / 10000).toFixed(0) : '-'}</TableCell>
                            <TableCell align="right" className="font-mono-num">{row.circ_mv ? (row.circ_mv / 10000).toFixed(0) : '-'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                ) : (
                  <Alert severity="info">暂无财务数据</Alert>
                )}
              </Box>
            )}
          </Box>
        ) : (
          <Alert severity="error">无法加载数据，请检查数据目录配置是否正确</Alert>
        )}
      </DialogContent>
    </Dialog>
  )
}
