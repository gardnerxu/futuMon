import { createTheme } from '@mui/material/styles'

/** FutureMon MUI 主题 - 专业暗色风格 */
const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: '#5c6bc0',
      light: '#8e99f3',
      dark: '#26418f'
    },
    secondary: {
      main: '#ef5350',
      light: '#ff867c',
      dark: '#b61827'
    },
    success: {
      main: '#66bb6a',
      light: '#98ee99',
      dark: '#338a3e'
    },
    warning: {
      main: '#ffa726',
      light: '#ffd95b',
      dark: '#c77800'
    },
    error: {
      main: '#ef5350',
      light: '#ff867c',
      dark: '#b61827'
    },
    background: {
      default: '#121827',
      paper: '#1e2a3a'
    }
  },
  typography: {
    fontFamily: [
      '-apple-system',
      'BlinkMacSystemFont',
      '"Segoe UI"',
      'Roboto',
      '"PingFang SC"',
      '"Microsoft YaHei"',
      'sans-serif'
    ].join(','),
    h4: {
      fontWeight: 600
    },
    h5: {
      fontWeight: 600
    },
    h6: {
      fontWeight: 600
    }
  },
  shape: {
    borderRadius: 8
  },
  components: {
    MuiCard: {
      styleOverrides: {
        root: {
          backgroundImage: 'none'
        }
      }
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none'
        }
      }
    },
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 500
        }
      }
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 600
        }
      }
    }
  }
})

export default theme
