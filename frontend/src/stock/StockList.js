/**
 * Stock List - KARAT ERP
 * Displays all stock items with search, filter, and quick actions
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Paper,
  Typography,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  Chip,
  IconButton,
  InputAdornment,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Card,
  CardContent,
  Grid,
  Button,
  CircularProgress
} from '@mui/material';
import {
  Search as SearchIcon,
  Add as AddIcon,
  Visibility as ViewIcon,
  Print as PrintIcon,
  QrCodeScanner as ScanIcon
} from '@mui/icons-material';

const API_BASE = process.env.REACT_APP_API_URL || '';

const STATUS_COLORS = {
  in_stock: 'success',
  sold: 'default',
  reserved: 'warning',
  on_approval: 'info',
  returned: 'error',
  damaged: 'error'
};

const LOCATION_LABELS = {
  showroom: 'Showroom',
  vault: 'Vault',
  karigar: 'With Karigar',
  other: 'Other'
};

function StockList() {
  const navigate = useNavigate();
  const [stock, setStock] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stats, setStats] = useState(null);

  // Fetch stock items
  const fetchStock = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: page + 1,
        page_size: rowsPerPage
      });
      if (search) params.append('search', search);
      if (statusFilter) params.append('status', statusFilter);
      if (categoryFilter) params.append('category', categoryFilter);

      const response = await fetch(`${API_BASE}/api/stock?${params}`, {
        credentials: 'include'
      });

      if (!response.ok) throw new Error('Failed to fetch stock');

      const data = await response.json();
      setStock(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Fetch stats
  const fetchStats = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/stock/stats/summary`, {
        credentials: 'include'
      });
      if (response.ok) {
        const data = await response.json();
        setStats(data);
      }
    } catch (err) {
      console.error('Failed to fetch stats:', err);
    }
  };

  useEffect(() => {
    fetchStock();
    fetchStats();
  }, [page, rowsPerPage, statusFilter, categoryFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search !== undefined) fetchStock();
    }, 500);
    return () => clearTimeout(timer);
  }, [search]);

  // Brand colors
  const colors = {
    gold: '#D4AF37',
    maroon: '#800020',
    cream: '#FFFDD0',
    dark: '#2C1810'
  };

  return (
    <Box sx={{ p: 3, backgroundColor: colors.cream, minHeight: '100vh' }}>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
          Stock Management
        </Typography>
        <Box sx={{ display: 'flex', gap: 2 }}>
          <Button
            variant="outlined"
            startIcon={<ScanIcon />}
            sx={{ borderColor: colors.gold, color: colors.dark }}
            onClick={() => navigate('/stock/scan')}
          >
            Scan
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => navigate('/stock/new')}
            sx={{
              backgroundColor: colors.gold,
              color: colors.dark,
              '&:hover': { backgroundColor: '#C4A030' }
            }}
          >
            Add Stock
          </Button>
        </Box>
      </Box>

      {/* Stats Cards */}
      {stats && (
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={6} sm={3}>
            <Card sx={{ border: `1px solid ${colors.gold}` }}>
              <CardContent sx={{ textAlign: 'center' }}>
                <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
                  {stats.total_items_in_stock || 0}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Items in Stock
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={6} sm={3}>
            <Card sx={{ border: `1px solid ${colors.gold}` }}>
              <CardContent sx={{ textAlign: 'center' }}>
                <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
                  {stats.total_weight_grams ? `${stats.total_weight_grams.toFixed(2)}g` : '0g'}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Total Weight
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={6} sm={3}>
            <Card sx={{ border: `1px solid ${colors.gold}` }}>
              <CardContent sx={{ textAlign: 'center' }}>
                <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
                  {stats.by_status?.length || 0}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Status Types
                </Typography>
              </CardContent>
            </Card>
          </Grid>
          <Grid item xs={6} sm={3}>
            <Card sx={{ border: `1px solid ${colors.gold}` }}>
              <CardContent sx={{ textAlign: 'center' }}>
                <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
                  {stats.by_category?.length || 0}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Categories
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}

      {/* Filters */}
      <Paper sx={{ p: 2, mb: 2, border: `1px solid ${colors.gold}` }}>
        <Grid container spacing={2} alignItems="center">
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              placeholder="Search by name, barcode, HUID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                )
              }}
              size="small"
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <FormControl fullWidth size="small">
              <InputLabel>Status</InputLabel>
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                label="Status"
              >
                <MenuItem value="">All</MenuItem>
                <MenuItem value="in_stock">In Stock</MenuItem>
                <MenuItem value="reserved">Reserved</MenuItem>
                <MenuItem value="on_approval">On Approval</MenuItem>
                <MenuItem value="sold">Sold</MenuItem>
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={6} sm={3}>
            <FormControl fullWidth size="small">
              <InputLabel>Category</InputLabel>
              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                label="Category"
              >
                <MenuItem value="">All</MenuItem>
                <MenuItem value="Necklace Set">Necklace Set</MenuItem>
                <MenuItem value="Necklace">Necklace</MenuItem>
                <MenuItem value="Ring">Ring</MenuItem>
                <MenuItem value="Bangles">Bangles</MenuItem>
                <MenuItem value="Earrings">Earrings</MenuItem>
                <MenuItem value="Pendant">Pendant</MenuItem>
              </Select>
            </FormControl>
          </Grid>
        </Grid>
      </Paper>

      {/* Stock Table */}
      <Paper sx={{ border: `2px solid ${colors.gold}` }}>
        <TableContainer>
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress sx={{ color: colors.gold }} />
            </Box>
          ) : error ? (
            <Box sx={{ p: 4, textAlign: 'center', color: 'error.main' }}>
              {error}
            </Box>
          ) : (
            <Table>
              <TableHead sx={{ backgroundColor: colors.maroon }}>
                <TableRow>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Barcode</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Item Name</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Category</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Purity</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Weight (g)</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Price</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Status</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Location</TableCell>
                  <TableCell sx={{ color: colors.cream, fontWeight: 'bold' }}>Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {stock.map((item) => (
                  <TableRow
                    key={item.id}
                    hover
                    sx={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/stock/${item.barcode}`)}
                  >
                    <TableCell>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                        {item.barcode_short}
                      </Typography>
                    </TableCell>
                    <TableCell>{item.item_name}</TableCell>
                    <TableCell>{item.category}</TableCell>
                    <TableCell>{item.purity}</TableCell>
                    <TableCell>
                      {item.gross_weight_grams}g / {item.net_weight_grams}g
                    </TableCell>
                    <TableCell sx={{ fontWeight: 'bold' }}>
                      ₹{item.customer_price?.toLocaleString()}
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={item.status?.replace('_', ' ')}
                        color={STATUS_COLORS[item.status] || 'default'}
                        size="small"
                      />
                    </TableCell>
                    <TableCell>{LOCATION_LABELS[item.location] || item.location}</TableCell>
                    <TableCell>
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Print label
                          window.open(`/stock/${item.barcode}/print`, '_blank');
                        }}
                      >
                        <PrintIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
                {stock.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9} sx={{ textAlign: 'center', py: 4 }}>
                      No stock items found
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </TableContainer>
        <TablePagination
          rowsPerPageOptions={[10, 20, 50, 100]}
          component="div"
          count={total}
          rowsPerPage={rowsPerPage}
          page={page}
          onPageChange={(e, newPage) => setPage(newPage)}
          onRowsPerPageChange={(e) => {
            setRowsPerPage(parseInt(e.target.value, 10));
            setPage(0);
          }}
        />
      </Paper>
    </Box>
  );
}

export default StockList;
