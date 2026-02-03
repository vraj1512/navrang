import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { get, post, put } from '../utils/api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { ArrowLeft, TrendingUp, Plus, Calendar, IndianRupee, Edit, History } from 'lucide-react';

const GoldRatesPage = () => {
  const navigate = useNavigate();
  const [todayRate, setTodayRate] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [formData, setFormData] = useState({
    rate_24k: '',
    rate_22k: '',
    rate_18k: '',
    rate_date: new Date().toISOString().split('T')[0]
  });

  const fetchRates = async () => {
    try {
      setLoading(true);
      const [todayRes, historyRes] = await Promise.all([
        get('/gold-rates/today').catch(() => ({ data: null })),
        get('/gold-rates/history?days=30').catch(() => ({ data: [] }))
      ]);
      setTodayRate(todayRes.data);
      setHistory(historyRes.data || []);
    } catch (error) {
      console.error('Failed to fetch rates:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRates();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await post('/gold-rates', {
        rate_24k: parseFloat(formData.rate_24k),
        rate_22k: parseFloat(formData.rate_22k),
        rate_18k: parseFloat(formData.rate_18k),
        rate_date: formData.rate_date
      });
      toast.success('Gold rate saved');
      setShowAddModal(false);
      fetchRates();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to save rate');
    }
  };

  const formatCurrency = (value) => {
    if (!value) return '-';
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 to-yellow-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <TrendingUp className="h-8 w-8 text-amber-600" />
              Gold Rate Management
            </h1>
            <p className="text-slate-600 dark:text-gray-400">Manage daily gold rates</p>
          </div>
        </div>

        <Card className="p-6 mb-6 bg-gradient-to-r from-amber-500 to-yellow-500 text-white">
          <div className="flex justify-between items-start">
            <div>
              <h2 className="text-lg font-semibold mb-2 opacity-90">Today's Rate</h2>
              {loading ? (
                <div>Loading...</div>
              ) : todayRate ? (
                <div className="space-y-1">
                  <div className="text-3xl font-bold">{formatCurrency(todayRate.rate_24k)}/g (24K)</div>
                  <div className="text-xl opacity-90">{formatCurrency(todayRate.rate_22k)}/g (22K)</div>
                  <div className="text-lg opacity-80">{formatCurrency(todayRate.rate_18k)}/g (18K)</div>
                  <div className="text-sm opacity-70 mt-2">
                    <Calendar className="inline h-4 w-4 mr-1" />
                    {todayRate.rate_date}
                  </div>
                </div>
              ) : (
                <div className="text-lg">No rate set for today</div>
              )}
            </div>
            <Button onClick={() => setShowAddModal(true)} className="bg-white/20 hover:bg-white/30">
              <Plus className="h-5 w-5 mr-2" />
              Set Rate
            </Button>
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
            <History className="h-5 w-5" />
            Rate History (Last 30 Days)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-2">Date</th>
                  <th className="text-right py-2">24K</th>
                  <th className="text-right py-2">22K</th>
                  <th className="text-right py-2">18K</th>
                </tr>
              </thead>
              <tbody>
                {history.map((rate, idx) => (
                  <tr key={idx} className="border-b hover:bg-slate-50 dark:hover:bg-gray-800">
                    <td className="py-2">{rate.rate_date}</td>
                    <td className="text-right">{formatCurrency(rate.rate_24k)}</td>
                    <td className="text-right">{formatCurrency(rate.rate_22k)}</td>
                    <td className="text-right">{formatCurrency(rate.rate_18k)}</td>
                  </tr>
                ))}
                {history.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-8 text-slate-500">No rate history</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <Card className="w-full max-w-md p-6">
            <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
              <IndianRupee className="h-6 w-6" />
              Set Gold Rate
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Date</label>
                <Input
                  type="date"
                  value={formData.rate_date}
                  onChange={(e) => setFormData({ ...formData, rate_date: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">24K Rate (per gram) *</label>
                <Input
                  type="number"
                  step="0.01"
                  value={formData.rate_24k}
                  onChange={(e) => setFormData({ ...formData, rate_24k: e.target.value })}
                  placeholder="e.g. 6500.00"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">22K Rate (per gram) *</label>
                <Input
                  type="number"
                  step="0.01"
                  value={formData.rate_22k}
                  onChange={(e) => setFormData({ ...formData, rate_22k: e.target.value })}
                  placeholder="e.g. 5958.00"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">18K Rate (per gram) *</label>
                <Input
                  type="number"
                  step="0.01"
                  value={formData.rate_18k}
                  onChange={(e) => setFormData({ ...formData, rate_18k: e.target.value })}
                  placeholder="e.g. 4875.00"
                  required
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="flex-1 bg-amber-600 hover:bg-amber-700">Save Rate</Button>
                <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>Cancel</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};

export default GoldRatesPage;
