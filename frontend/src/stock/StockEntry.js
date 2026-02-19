/**
 * Stock Entry Form - KARAT ERP
 * Form for adding new jewellery stock items with barcode generation
 * Design: Rich & Traditional (Gold/Maroon theme)
 */

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Paper,
  Typography,
  TextField,
  Button,
  Grid,
  MenuItem,
  FormControl,
  InputLabel,
  Select,
  Chip,
  Alert,
  Divider,
  Card,
  CardContent,
  IconButton,
  InputAdornment,
  Snackbar,
  LinearProgress
} from '@mui/material';
import {
  Add as AddIcon,
  PhotoCamera as PhotoCameraIcon,
  Print as PrintIcon,
  Save as SaveIcon,
  ArrowBack as ArrowBackIcon,
  QrCode as QrCodeIcon
} from '@mui/icons-material';

const API_BASE = process.env.REACT_APP_API_URL || '';

// Categories from design doc
const CATEGORIES = [
  'Necklace Set', 'Necklace', 'Ring', 'Bangles',
  'Earrings', 'Pendant', 'Pendant Set', 'Mangalsutra',
  'Bridal Set', 'Anklet/Payal', 'Maang Tikka', 'Chain', 'Other'
];

const PURITY_OPTIONS = [
  { value: '24K', touch: '999' },
  { value: '22K', touch: '916' },
  { value: '21K', touch: '875' },
  { value: '20K', touch: '833' },
  { value: '18K', touch: '750' },
  { value: '14K', touch: '585' }
];

const STATUS_OPTIONS = ['in_stock', 'reserved', 'on_approval'];
const LOCATION_OPTIONS = ['showroom', 'vault', 'karigar', 'other'];

const initialFormState = {
  item_name: '',
  category: '',
  subcategory: '',
  purity: '22K',
  touch: '916',
  gross_weight_grams: '',
  net_weight_grams: '',
  stone_weight_grams: 0,
  melting_ghat_grams: 0,
  gold_rate_per_gram: '',
  making_code: '',
  making_charges: 0,
  diamond_charges: 0,
  rhodium_charges: 0,
  hallmark_charges: 350,
  other_charges: 0,
  other_charges_desc: '',
  huid: '',
  has_bis_hallmark: false,
  size: '',
  status: 'in_stock',
  location: 'showroom',
  shelf: '',
  supplier_id: '',
  supplier_batch: '',
  notes: ''
};

function StockEntry() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initialFormState);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [goldRate, setGoldRate] = useState(0);
  const [previewBarcode, setPreviewBarcode] = useState(null);

  // Fetch today's gold rate on mount
  useEffect(() => {
    const fetchGoldRate = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/gold-rates/today`, {
          credentials: 'include'
        });
        if (response.ok) {
          const data = await response.json();
          setGoldRate(data.rate_24k || 0);
          // Set 22K rate as default (approx 91.6% of 24K)
          const rate22k = Math.round((data.rate_24k || 0) * 0.916);
          setForm(prev => ({ ...prev, gold_rate_per_gram: rate22k }));
        }
      } catch (err) {
        console.error('Failed to fetch gold rate:', err);
      }
    };
    fetchGoldRate();
  }, []);

  // Calculate preview pricing
  const calculatePreview = () => {
    const netWeight = parseFloat(form.net_weight_grams) || 0;
    const goldRate = parseFloat(form.gold_rate_per_gram) || 0;
    const making = parseFloat(form.making_charges) || 0;
    const diamond = parseFloat(form.diamond_charges) || 0;
    const rhodium = parseFloat(form.rhodium_charges) || 0;
    const hallmark = parseFloat(form.hallmark_charges) || 0;
    const other = parseFloat(form.other_charges) || 0;

    const goldValue = netWeight * goldRate;
    const total = goldValue + making + diamond + rhodium + hallmark + other;
    const gst = total * 0.03;
    const customerPrice = total + gst;

    return {
      goldValue: goldValue.toFixed(2),
      totalAmount: total.toFixed(2),
      gstAmount: gst.toFixed(2),
      customerPrice: customerPrice.toFixed(2)
    };
  };

  const preview = calculatePreview();

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));

    // Auto-set touch when purity changes
    if (name === 'purity') {
      const purityObj = PURITY_OPTIONS.find(p => p.value === value);
      if (purityObj) {
        setForm(prev => ({ ...prev, purity: value, touch: purityObj.touch }));
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE}/api/stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...form,
          gross_weight_grams: parseFloat(form.gross_weight_grams) || 0,
          net_weight_grams: parseFloat(form.net_weight_grams) || 0,
          stone_weight_grams: parseFloat(form.stone_weight_grams) || 0,
          melting_ghat_grams: parseFloat(form.melting_ghat_grams) || 0,
          gold_rate_per_gram: parseFloat(form.gold_rate_per_gram) || 0,
          making_charges: parseFloat(form.making_charges) || 0,
          diamond_charges: parseFloat(form.diamond_charges) || 0,
          rhodium_charges: parseFloat(form.rhodium_charges) || 0,
          hallmark_charges: parseFloat(form.hallmark_charges) || 0,
          other_charges: parseFloat(form.other_charges) || 0
        })
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.detail || 'Failed to create stock item');
      }

      const newItem = await response.json();
      setSuccess(`Stock item created: ${newItem.barcode}`);
      setPreviewBarcode(newItem.barcode);

      // Reset form after short delay
      setTimeout(() => {
        setForm(initialFormState);
        setForm(prev => ({ ...prev, gold_rate_per_gram: goldRate * 0.916 }));
      }, 2000);

    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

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
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
        <IconButton onClick={() => navigate(-1)} sx={{ mr: 2 }}>
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold', flexGrow: 1 }}>
          Add New Stock Item
        </Typography>
        {previewBarcode && (
          <Chip
            icon={<QrCodeIcon />}
            label={previewBarcode}
            color="success"
            sx={{ fontWeight: 'bold' }}
          />
        )}
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <form onSubmit={handleSubmit}>
        <Grid container spacing={3}>
          {/* Main Form */}
          <Grid item xs={12} lg={8}>
            <Paper sx={{ p: 3, border: `2px solid ${colors.gold}` }}>
              <Typography variant="h6" sx={{ color: colors.maroon, mb: 2 }}>
                Product Details
              </Typography>

              <Grid container spacing={2}>
                {/* Basic Info */}
                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    label="Product Name *"
                    name="item_name"
                    value={form.item_name}
                    onChange={handleChange}
                    placeholder="e.g., 22K Necklace Set with Ruby"
                    required
                  />
                </Grid>

                <Grid item xs={12} sm={6}>
                  <FormControl fullWidth required>
                    <InputLabel>Category</InputLabel>
                    <Select
                      name="category"
                      value={form.category}
                      onChange={handleChange}
                      label="Category"
                    >
                      {CATEGORIES.map(cat => (
                        <MenuItem key={cat} value={cat}>{cat}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={12} sm={6}>
                  <TextField
                    fullWidth
                    label="Subcategory"
                    name="subcategory"
                    value={form.subcategory}
                    onChange={handleChange}
                    placeholder="e.g., Wedding Collection"
                  />
                </Grid>

                {/* Gold Details */}
                <Grid item xs={12}>
                  <Divider sx={{ my: 1 }}>Gold Details</Divider>
                </Grid>

                <Grid item xs={6} sm={3}>
                  <FormControl fullWidth>
                    <InputLabel>Purity</InputLabel>
                    <Select
                      name="purity"
                      value={form.purity}
                      onChange={handleChange}
                      label="Purity"
                    >
                      {PURITY_OPTIONS.map(p => (
                        <MenuItem key={p.value} value={p.value}>{p.value}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={6} sm={3}>
                  <TextField
                    fullWidth
                    label="Touch"
                    name="touch"
                    value={form.touch}
                    onChange={handleChange}
                    disabled
                  />
                </Grid>

                <Grid item xs={6} sm={3}>
                  <TextField
                    fullWidth
                    label="Gross Weight (g) *"
                    name="gross_weight_grams"
                    value={form.gross_weight_grams}
                    onChange={handleChange}
                    type="number"
                    step="0.001"
                    required
                    InputProps={{
                      endAdornment: <InputAdornment position="end">g</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={6} sm={3}>
                  <TextField
                    fullWidth
                    label="Net Weight (g) *"
                    name="net_weight_grams"
                    value={form.net_weight_grams}
                    onChange={handleChange}
                    type="number"
                    step="0.001"
                    required
                    InputProps={{
                      endAdornment: <InputAdornment position="end">g</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={6} sm={3}>
                  <TextField
                    fullWidth
                    label="Stone Weight (g)"
                    name="stone_weight_grams"
                    value={form.stone_weight_grams}
                    onChange={handleChange}
                    type="number"
                    step="0.001"
                    InputProps={{
                      endAdornment: <InputAdornment position="end">g</InputAdornment>
                    }}
                  />
                </Grid>

                {/* Pricing */}
                <Grid item xs={12}>
                  <Divider sx={{ my: 1 }}>Pricing</Divider>
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="Gold Rate (₹/g) *"
                    name="gold_rate_per_gram"
                    value={form.gold_rate_per_gram}
                    onChange={handleChange}
                    type="number"
                    required
                    InputProps={{
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="Making Code"
                    name="making_code"
                    value={form.making_code}
                    onChange={handleChange}
                    placeholder="e.g., AJ9.5"
                  />
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="Making Charges"
                    name="making_charges"
                    value={form.making_charges}
                    onChange={handleChange}
                    type="number"
                    InputProps={{
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={4}>
                  <TextField
                    fullWidth
                    label="Diamond Charges"
                    name="diamond_charges"
                    value={form.diamond_charges}
                    onChange={handleChange}
                    type="number"
                    InputProps={{
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={4}>
                  <TextField
                    fullWidth
                    label="Rhodium Charges"
                    name="rhodium_charges"
                    value={form.rhodium_charges}
                    onChange={handleChange}
                    type="number"
                    InputProps={{
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>
                    }}
                  />
                </Grid>

                <Grid item xs={4}>
                  <TextField
                    fullWidth
                    label="Hallmark Charges"
                    name="hallmark_charges"
                    value={form.hallmark_charges}
                    onChange={handleChange}
                    type="number"
                    InputProps={{
                      startAdornment: <InputAdornment position="start">₹</InputAdornment>
                    }}
                  />
                </Grid>

                {/* Hallmark & Size */}
                <Grid item xs={12}>
                  <Divider sx={{ my: 1 }}>Hallmark & Size</Divider>
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="HUID"
                    name="huid"
                    value={form.huid}
                    onChange={handleChange}
                    placeholder="ABC123"
                    inputProps={{ maxLength: 10 }}
                  />
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="Size"
                    name="size"
                    value={form.size}
                    onChange={handleChange}
                    placeholder="e.g., 16, S, M, L"
                  />
                </Grid>

                <Grid item xs={6} sm={4}>
                  <FormControl fullWidth>
                    <InputLabel>Status</InputLabel>
                    <Select
                      name="status"
                      value={form.status}
                      onChange={handleChange}
                      label="Status"
                    >
                      {STATUS_OPTIONS.map(s => (
                        <MenuItem key={s} value={s}>{s.replace('_', ' ')}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={6} sm={4}>
                  <FormControl fullWidth>
                    <InputLabel>Location</InputLabel>
                    <Select
                      name="location"
                      value={form.location}
                      onChange={handleChange}
                      label="Location"
                    >
                      {LOCATION_OPTIONS.map(l => (
                        <MenuItem key={l} value={l}>{l}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>

                <Grid item xs={6} sm={4}>
                  <TextField
                    fullWidth
                    label="Shelf/Location Code"
                    name="shelf"
                    value={form.shelf}
                    onChange={handleChange}
                    placeholder="e.g., A-15"
                  />
                </Grid>

                {/* Notes */}
                <Grid item xs={12}>
                  <TextField
                    fullWidth
                    multiline
                    rows={2}
                    label="Notes"
                    name="notes"
                    value={form.notes}
                    onChange={handleChange}
                  />
                </Grid>
              </Grid>

              {/* Submit Buttons */}
              <Box sx={{ mt: 3, display: 'flex', gap: 2 }}>
                <Button
                  type="submit"
                  variant="contained"
                  size="large"
                  disabled={loading}
                  startIcon={loading ? <LinearProgress sx={{ width: 20 }} /> : <SaveIcon />}
                  sx={{
                    backgroundColor: colors.gold,
                    color: colors.dark,
                    '&:hover': { backgroundColor: '#C4A030' },
                    fontWeight: 'bold'
                  }}
                >
                  {loading ? 'Saving...' : 'Save Stock Item'}
                </Button>
                <Button
                  variant="outlined"
                  size="large"
                  onClick={() => setForm(initialFormState)}
                  sx={{ borderColor: colors.maroon, color: colors.maroon }}
                >
                  Clear Form
                </Button>
              </Box>
            </Paper>
          </Grid>

          {/* Pricing Preview Sidebar */}
          <Grid item xs={12} lg={4}>
            <Card sx={{ border: `2px solid ${colors.gold}`, position: 'sticky', top: 20 }}>
              <CardContent>
                <Typography variant="h6" sx={{ color: colors.maroon, mb: 2 }}>
                  Price Preview
                </Typography>

                <Box sx={{ mb: 2 }}>
                  <Typography variant="body2" color="text.secondary">
                    Gold Value (Net × Rate)
                  </Typography>
                  <Typography variant="h6">₹{parseFloat(preview.goldValue).toLocaleString()}</Typography>
                </Box>

                <Divider sx={{ my: 1 }} />

                <Box sx={{ my: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    Making + Other Charges
                  </Typography>
                  <Typography>
                    ₹{(
                      (parseFloat(form.making_charges) || 0) +
                      (parseFloat(form.diamond_charges) || 0) +
                      (parseFloat(form.rhodium_charges) || 0) +
                      (parseFloat(form.hallmark_charges) || 0) +
                      (parseFloat(form.other_charges) || 0)
                    ).toLocaleString()}
                  </Typography>
                </Box>

                <Divider sx={{ my: 1 }} />

                <Box sx={{ my: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    Total Before GST
                  </Typography>
                  <Typography variant="h6">₹{parseFloat(preview.totalAmount).toLocaleString()}</Typography>
                </Box>

                <Box sx={{ my: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    GST (3%)
                  </Typography>
                  <Typography>₹{parseFloat(preview.gstAmount).toLocaleString()}</Typography>
                </Box>

                <Divider sx={{ my: 1 }} />

                <Box sx={{ mt: 2, p: 2, backgroundColor: colors.cream, borderRadius: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    Customer Price
                  </Typography>
                  <Typography variant="h4" sx={{ color: colors.maroon, fontWeight: 'bold' }}>
                    ₹{parseFloat(preview.customerPrice).toLocaleString()}
                  </Typography>
                </Box>

                {/* Quick Stats */}
                <Box sx={{ mt: 3 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>Today's Rates</Typography>
                  <Typography variant="body2">
                    24K: ₹{goldRate.toLocaleString()}/g
                  </Typography>
                  <Typography variant="body2">
                    22K: ₹{Math.round(goldRate * 0.916).toLocaleString()}/g
                  </Typography>
                </Box>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      </form>

      {/* Success Snackbar */}
      <Snackbar
        open={!!success}
        autoHideDuration={6000}
        onClose={() => setSuccess(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      </Snackbar>
    </Box>
  );
}

export default StockEntry;
