import React from 'react'
import { Card, CardContent, Typography, Grid, Box, Chip } from '@mui/material'
import {
  Storage as StorageIcon,
  DateRange as DateRangeIcon,
  Warning as WarningIcon
} from '@mui/icons-material'
import type { DataOverview } from '../types'

interface DataOverviewProps {
  overview: DataOverview | null
  loading?: boolean
}

/** 数据概况面板组件 */
const DataOverviewPanel: React.FC<DataOverviewProps> = ({ overview, loading }) => {
  if (loading) {
    return (
      <Grid container spacing={2}>
        {[1, 2, 3].map((i) => (
          <Grid item xs={12} md={4} key={i}>
            <Card>
              <CardContent>
                <Box sx={{ height: 100, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Typography color="text.secondary">加载中...</Typography>
                </Box>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    )
  }

  if (!overview) {
    return (
      <Card>
        <CardContent>
          <Typography color="text.secondary" align="center">
            暂无数据，请先更新历史数据
          </Typography>
        </CardContent>
      </Card>
    )
  }

  return (
    <Grid container spacing={2}>
      {/* 股票总数 */}
      <Grid item xs={12} md={4}>
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
              <StorageIcon sx={{ mr: 1, color: 'primary.main' }} />
              <Typography variant="body2" color="text.secondary">
                股票总数
              </Typography>
            </Box>
            <Typography variant="h4" sx={{ fontWeight: 700 }} className="font-mono-num">
              {overview.totalStocks}
            </Typography>
          </CardContent>
        </Card>
      </Grid>

      {/* 数据日期范围 */}
      <Grid item xs={12} md={4}>
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
              <DateRangeIcon sx={{ mr: 1, color: 'success.main' }} />
              <Typography variant="body2" color="text.secondary">
                数据日期范围
              </Typography>
            </Box>
            <Typography variant="h6" className="font-mono-num">
              {overview.dateRange.start || '---'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              至 {overview.dateRange.end || '---'}
            </Typography>
          </CardContent>
        </Card>
      </Grid>

      {/* 缺失数据统计 */}
      <Grid item xs={12} md={4}>
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
              <WarningIcon sx={{ mr: 1, color: 'warning.main' }} />
              <Typography variant="body2" color="text.secondary">
                数据缺失
              </Typography>
            </Box>
            <Typography variant="h4" sx={{ fontWeight: 700 }} className="font-mono-num">
              {overview.missingStats.length}
            </Typography>
            <Box sx={{ mt: 1, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
              {overview.missingStats.slice(0, 3).map((m) => (
                <Chip
                  key={m.symbol}
                  label={`${m.symbol}: ${m.count}`}
                  size="small"
                  color="warning"
                  variant="outlined"
                />
              ))}
              {overview.missingStats.length > 3 && (
                <Chip
                  label={`+${overview.missingStats.length - 3}`}
                  size="small"
                  variant="outlined"
                />
              )}
            </Box>
          </CardContent>
        </Card>
      </Grid>
    </Grid>
  )
}

export default DataOverviewPanel
