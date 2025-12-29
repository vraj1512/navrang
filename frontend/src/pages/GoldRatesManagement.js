import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  Calendar,
  Save,
  History,
  ArrowLeft,
  IndianRupee
} from 'lucide-react';
import { Badge } from '../components/ui/badge';

/**
 * 💰 Gold Rates Management
 *
 * Daily gold rate entry and management:
 * - Enter today's rates (24K, 22K, 18K, 14K, Silver)
 * - View historical rates
 * - Track rate trends
 */
const GoldRatesManagement = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [todayRate, setTodayRate] = useState(null);
  const [rateHistory, setRateHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [formData, setFormData] = useState({
    rate_date: new Date().toISOString().split('T')[0],
    rate_24k: '',
    rate_22k: '',
    rate_20k: '',
    rate_18k: '',
    rate_14k: '',
    silver_rate: '',
    market_name: 'Ahmedabad',
    source: 'manual'
  });

  useEffect(() => {
    fetchTodayRate();
    if (showHistory) {
      fetchRateHistory();
    }
  }, [showHistory]);

  const fetchTodayRate = async () => {
    try {
      const response = await fetch('/api/gold-rates/today', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setTodayRate(data);
        // Pre-fill form with today's rate if it exists
        setFormData({
          rate_date: data.date,
          rate_24k: data.rate_24k,
          rate_22k: data.rate_22k,
          rate_20k: data.rate_20k || '',
          rate_18k: data.rate_18k,
          rate_14k: data.rate_14k,
          silver_rate: data.silver_rate,
          market_name: data.market_name || 'Ahmedabad',
          source: 'manual'
        });
      }
    } catch (error) {
      console.error('Error fetching today rate:', error);
    }
  };

  const fetchRateHistory = async () => {
    try {
      const response = await fetch('/api/gold-rates/history?days=30', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setRateHistory(data.history || []);
      }
    } catch (error) {
      console.error('Error fetching rate history:', error);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.rate_22k || !formData.rate_24k) {
      toast.error('Please enter at least 22K and 24K rates');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/gold-rates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          ...formData,
          rate_24k: parseFloat(formData.rate_24k),
          rate_22k: parseFloat(formData.rate_22k),
          rate_20k: parseFloat(formData.rate_20k) || null,
          rate_18k: parseFloat(formData.rate_18k) || 0,
          rate_14k: parseFloat(formData.rate_14k) || 0,
          silver_rate: parseFloat(formData.silver_rate) || 0
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Gold rates updated successfully!');
        fetchTodayRate();
      } else {
        toast.error(data.detail || 'Failed to update rates');
      }
    } catch (error) {
      console.error('Error updating rates:', error);
      toast.error('Failed to update rates');
    } finally {
      setLoading(false);
    }
  };

  const getTrendIcon = (trend) => {
    if (trend === 'up') return <TrendingUp className="h-4 w-4 text-red-500" />;
    if (trend === 'down') return <TrendingDown className="h-4 w-4 text-green-500" />;
    return <Minus className="h-4 w-4 text-gray-500" />;
  };

  const getTrendColor = (trend) => {
    if (trend === 'up') return 'text-red-600';
    if (trend === 'down') return 'text-green-600';
    return 'text-gray-600';
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 p-6">
      {/* Header */}
      <div className="max-w-4xl mx-auto mb-6">
        <div className="flex items-center gap-4 mb-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/')}
            className="hover:bg-white/60"
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex-1">
            <h1 className="text-3xl font-bold text-slate-800 flex items-center gap-3">
              💰 Gold Rates Management
            </h1>
            <p className="text-slate-600 mt-1">
              Update daily gold and silver rates
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => setShowHistory(!showHistory)}
            className="border-yellow-600 text-yellow-700 hover:bg-yellow-50"
          >
            <History className="h-4 w-4 mr-2" />
            {showHistory ? 'Hide' : 'Show'} History
          </Button>
        </div>
      </div>

      {/* Today's Rate Card */}
      {todayRate && (
        <div className="max-w-4xl mx-auto mb-6">
          <Card className="p-6 bg-gradient-to-br from-yellow-500 to-orange-500 border-0 text-white">
            <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Today's Rate - {new Date(todayRate.date).toLocaleDateString('en-IN')}
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                <p className="text-xs text-yellow-100 mb-1">24K Gold</p>
                <p className="text-xl md:text-2xl font-bold flex items-center gap-1">
                  ₹{todayRate.rate_24k}
                </p>
                <p className="text-[10px] text-yellow-200">per gram</p>
              </div>
              <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                <p className="text-xs text-yellow-100 mb-1">22K Gold</p>
                <p className="text-xl md:text-2xl font-bold flex items-center gap-1">
                  ₹{todayRate.rate_22k}
                  {todayRate.trend && getTrendIcon(todayRate.trend)}
                </p>
                <p className="text-[10px] text-yellow-200">per gram</p>
                {todayRate.change_from_yesterday && (
                  <p className={`text-xs ${getTrendColor(todayRate.trend)}`}>
                    {todayRate.change_from_yesterday > 0 ? '+' : ''}
                    ₹{todayRate.change_from_yesterday}
                  </p>
                )}
              </div>
              {todayRate.rate_20k && (
                <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                  <p className="text-xs text-yellow-100 mb-1">20K Gold</p>
                  <p className="text-xl md:text-2xl font-bold">₹{todayRate.rate_20k}</p>
                  <p className="text-[10px] text-yellow-200">per gram</p>
                </div>
              )}
              <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                <p className="text-xs text-yellow-100 mb-1">18K Gold</p>
                <p className="text-xl md:text-2xl font-bold">₹{todayRate.rate_18k}</p>
                <p className="text-[10px] text-yellow-200">per gram</p>
              </div>
              <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                <p className="text-xs text-yellow-100 mb-1">14K Gold</p>
                <p className="text-xl md:text-2xl font-bold">₹{todayRate.rate_14k}</p>
                <p className="text-[10px] text-yellow-200">per gram</p>
              </div>
              <div className="bg-white/20 backdrop-blur-sm rounded-lg p-3">
                <p className="text-xs text-yellow-100 mb-1">Silver</p>
                <p className="text-xl md:text-2xl font-bold">₹{todayRate.silver_rate}</p>
                <p className="text-[10px] text-yellow-200">per kg</p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Rate Entry Form */}
      <div className="max-w-4xl mx-auto mb-6">
        <Card className="p-6">
          <h2 className="text-xl font-bold text-slate-800 mb-4">
            Update Rates
          </h2>
          <form onSubmit={handleSubmit}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <Label htmlFor="rate_date">Date</Label>
                <Input
                  id="rate_date"
                  type="date"
                  value={formData.rate_date}
                  onChange={(e) => setFormData({ ...formData, rate_date: e.target.value })}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="market_name">Market</Label>
                <Input
                  id="market_name"
                  type="text"
                  value={formData.market_name}
                  onChange={(e) => setFormData({ ...formData, market_name: e.target.value })}
                  className="mt-1"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
              <div>
                <Label htmlFor="rate_24k" className="font-semibold">24K Gold Rate (₹/gram) *</Label>
                <Input
                  id="rate_24k"
                  type="number"
                  step="0.01"
                  value={formData.rate_24k}
                  onChange={(e) => setFormData({ ...formData, rate_24k: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="7800.00"
                  required
                />
              </div>
              <div>
                <Label htmlFor="rate_22k" className="font-semibold">22K Gold Rate (₹/gram) *</Label>
                <Input
                  id="rate_22k"
                  type="number"
                  step="0.01"
                  value={formData.rate_22k}
                  onChange={(e) => setFormData({ ...formData, rate_22k: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="7200.00"
                  required
                />
              </div>
              <div>
                <Label htmlFor="rate_20k" className="font-semibold">20K Gold Rate (₹/gram)</Label>
                <Input
                  id="rate_20k"
                  type="number"
                  step="0.01"
                  value={formData.rate_20k}
                  onChange={(e) => setFormData({ ...formData, rate_20k: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="6700.00"
                />
              </div>
              <div>
                <Label htmlFor="rate_18k" className="font-semibold">18K Gold Rate (₹/gram)</Label>
                <Input
                  id="rate_18k"
                  type="number"
                  step="0.01"
                  value={formData.rate_18k}
                  onChange={(e) => setFormData({ ...formData, rate_18k: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="6200.00"
                />
              </div>
              <div>
                <Label htmlFor="rate_14k" className="font-semibold">14K Gold Rate (₹/gram)</Label>
                <Input
                  id="rate_14k"
                  type="number"
                  step="0.01"
                  value={formData.rate_14k}
                  onChange={(e) => setFormData({ ...formData, rate_14k: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="5500.00"
                />
              </div>
              <div>
                <Label htmlFor="silver_rate" className="font-semibold flex items-center gap-2">
                  <span className="text-gray-400">⚪</span> Silver Rate (₹/kg)
                </Label>
                <Input
                  id="silver_rate"
                  type="number"
                  step="0.01"
                  value={formData.silver_rate}
                  onChange={(e) => setFormData({ ...formData, silver_rate: e.target.value })}
                  className="mt-1 text-lg font-mono"
                  placeholder="92000.00"
                />
                <p className="text-xs text-slate-500 mt-1">Enter rate per kilogram</p>
              </div>
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-yellow-500 to-orange-500 hover:from-yellow-600 hover:to-orange-600 text-white"
            >
              {loading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Update Rates
                </>
              )}
            </Button>
          </form>
        </Card>
      </div>

      {/* Rate History */}
      {showHistory && rateHistory.length > 0 && (
        <div className="max-w-4xl mx-auto">
          <Card className="p-6">
            <h2 className="text-xl font-bold text-slate-800 mb-4">
              Rate History (Last 30 Days)
            </h2>
            <div className="space-y-2">
              {rateHistory.map((rate, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between p-3 bg-slate-50 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <Calendar className="h-4 w-4 text-slate-500" />
                    <span className="font-medium text-slate-700">
                      {new Date(rate.rate_date).toLocaleDateString('en-IN')}
                    </span>
                  </div>
                  <div className="flex gap-6 text-sm">
                    <div>
                      <span className="text-slate-500">24K:</span>
                      <span className="font-semibold text-slate-800 ml-1">₹{rate.rate_24k}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">22K:</span>
                      <span className="font-semibold text-slate-800 ml-1">₹{rate.rate_22k}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">18K:</span>
                      <span className="font-semibold text-slate-800 ml-1">₹{rate.rate_18k}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default GoldRatesManagement;
