import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  ArrowLeft, Archive, Plus, TrendingUp, TrendingDown, RefreshCw
} from 'lucide-react';
import { toast } from 'sonner';

/**
 * 🏦 Gold Inventory Management - Phase 17
 *
 * Features:
 * - Current stock balance by purity
 * - Purchase & allocation records
 * - Transaction history
 * - Sync values from current gold rates
 */
const GoldInventory = () => {
  const navigate = useNavigate();
  const [balances, setBalances] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [formData, setFormData] = useState({
    purity: '22K',
    transaction_type: 'purchase',
    weight_grams: '',
    rate_per_gram: '',
    supplier_name: '',
    notes: ''
  });

  useEffect(() => {
    fetchBalances();
    fetchTransactions();
  }, []);

  const fetchBalances = async () => {
    try {
      const response = await fetch('/api/inventory/balance', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setBalances(data.balances || []);
      }
    } catch (error) {
      console.error('Fetch balances error:', error);
    }
  };

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/inventory/transactions?page_size=50', {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        setTransactions(data.transactions || []);
      } else {
        toast.error('Failed to load transactions');
      }
    } catch (error) {
      console.error('Fetch transactions error:', error);
      toast.error('Failed to load transactions');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTransaction = async (e) => {
    e.preventDefault();

    try {
      const response = await fetch('/api/inventory/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          ...formData,
          weight_grams: parseFloat(formData.weight_grams),
          rate_per_gram: parseFloat(formData.rate_per_gram)
        })
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Transaction recorded successfully');
        setShowCreateForm(false);
        setFormData({
          purity: '22K',
          transaction_type: 'purchase',
          weight_grams: '',
          rate_per_gram: '',
          supplier_name: '',
          notes: ''
        });
        fetchBalances();
        fetchTransactions();
      } else {
        toast.error(data.detail || 'Failed to create transaction');
      }
    } catch (error) {
      console.error('Create transaction error:', error);
      toast.error('Failed to create transaction');
    }
  };

  const handleSyncRates = async () => {
    try {
      const response = await fetch('/api/inventory/sync-rates', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Rates synced successfully');
        fetchBalances();
      } else {
        toast.error(data.detail || 'Failed to sync rates');
      }
    } catch (error) {
      console.error('Sync rates error:', error);
      toast.error('Failed to sync rates');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-amber-50 to-orange-50 p-6">
      {/* Header */}
      <div className="max-w-6xl mx-auto mb-6">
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
              🏦 Gold Inventory
            </h1>
            <p className="text-slate-600 mt-1">
              Track gold stock by purity and manage purchases
            </p>
          </div>
          <Button
            onClick={handleSyncRates}
            variant="outline"
            className="border-yellow-600 text-yellow-700"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Sync Rates
          </Button>
          <Button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="bg-gradient-to-r from-yellow-600 to-orange-600 hover:from-yellow-700 hover:to-orange-700 text-white"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Transaction
          </Button>
        </div>
      </div>

      {/* Stock Balances */}
      <div className="max-w-6xl mx-auto mb-6">
        <h2 className="text-xl font-bold mb-4">Current Stock Balance</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {['24K', '22K', '18K', '14K'].map((purity) => {
            const balance = balances.find(b => b.purity === purity);
            return (
              <Card key={purity} className="p-6 bg-gradient-to-br from-yellow-500 to-orange-500 text-white">
                <h3 className="text-lg font-bold mb-2">{purity} Gold</h3>
                <p className="text-3xl font-bold mb-1">
                  {balance?.total_weight_grams?.toFixed(2) || '0.00'}g
                </p>
                <p className="text-sm text-white/80">
                  ₹{balance?.total_value?.toLocaleString('en-IN') || '0'}
                </p>
                <p className="text-xs text-white/70 mt-2">
                  Available: {balance?.available_weight_grams?.toFixed(2) || '0.00'}g
                </p>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Create Form */}
      {showCreateForm && (
        <div className="max-w-6xl mx-auto mb-6">
          <Card className="p-6 bg-white/80 backdrop-blur-sm">
            <h2 className="text-xl font-bold mb-4">Record New Transaction</h2>
            <form onSubmit={handleCreateTransaction}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <Label htmlFor="purity">Purity *</Label>
                  <select
                    id="purity"
                    value={formData.purity}
                    onChange={(e) => setFormData({ ...formData, purity: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                    required
                  >
                    <option value="24K">24K</option>
                    <option value="22K">22K</option>
                    <option value="18K">18K</option>
                    <option value="14K">14K</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="transaction_type">Type *</Label>
                  <select
                    id="transaction_type"
                    value={formData.transaction_type}
                    onChange={(e) => setFormData({ ...formData, transaction_type: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-md"
                    required
                  >
                    <option value="purchase">Purchase</option>
                    <option value="sale">Sale</option>
                    <option value="adjustment">Adjustment</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="weight_grams">Weight (grams) *</Label>
                  <Input
                    id="weight_grams"
                    type="number"
                    step="0.01"
                    value={formData.weight_grams}
                    onChange={(e) => setFormData({ ...formData, weight_grams: e.target.value })}
                    required
                    placeholder="100.00"
                  />
                </div>
                <div>
                  <Label htmlFor="rate_per_gram">Rate per gram (₹) *</Label>
                  <Input
                    id="rate_per_gram"
                    type="number"
                    step="0.01"
                    value={formData.rate_per_gram}
                    onChange={(e) => setFormData({ ...formData, rate_per_gram: e.target.value })}
                    required
                    placeholder="7200.00"
                  />
                </div>
                <div>
                  <Label htmlFor="supplier_name">Supplier Name</Label>
                  <Input
                    id="supplier_name"
                    value={formData.supplier_name}
                    onChange={(e) => setFormData({ ...formData, supplier_name: e.target.value })}
                    placeholder="Supplier name (optional)"
                  />
                </div>
                <div>
                  <Label htmlFor="notes">Notes</Label>
                  <Input
                    id="notes"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Optional notes"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="submit" className="bg-yellow-600 hover:bg-yellow-700">
                  <Archive className="h-4 w-4 mr-2" />
                  Record Transaction
                </Button>
                <Button type="button" variant="outline" onClick={() => setShowCreateForm(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Transactions History */}
      <div className="max-w-6xl mx-auto">
        <h2 className="text-xl font-bold mb-4">Transaction History</h2>
        {loading ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <p className="text-gray-500">Loading transactions...</p>
          </Card>
        ) : transactions.length === 0 ? (
          <Card className="p-12 bg-white/80 backdrop-blur-sm text-center">
            <Archive className="h-16 w-16 mx-auto mb-4 text-gray-300" />
            <p className="text-gray-500 text-lg">No transactions found</p>
            <Button
              onClick={() => setShowCreateForm(true)}
              className="mt-4"
            >
              Record First Transaction
            </Button>
          </Card>
        ) : (
          <div className="space-y-4">
            {transactions.map((txn) => (
              <Card key={txn.id} className="p-4 md:p-6 bg-white/80 backdrop-blur-sm">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      {txn.transaction_type === 'purchase' ? (
                        <TrendingUp className="h-5 w-5 text-green-600" />
                      ) : (
                        <TrendingDown className="h-5 w-5 text-red-600" />
                      )}
                      <h3 className="text-lg font-bold">
                        {txn.purity} - {txn.transaction_type}
                      </h3>
                      <Badge className="bg-yellow-600 text-white">
                        {txn.weight_grams}g
                      </Badge>
                    </div>
                    <div className="text-sm text-gray-600 space-y-1">
                      <p>
                        <strong>Rate:</strong> ₹{parseFloat(txn.rate_per_gram).toLocaleString('en-IN')}/g
                      </p>
                      <p>
                        <strong>Total Value:</strong> ₹{parseFloat(txn.total_value).toLocaleString('en-IN')}
                      </p>
                      {txn.supplier_name && (
                        <p><strong>Supplier:</strong> {txn.supplier_name}</p>
                      )}
                      {txn.notes && (
                        <p className="text-gray-500"><em>{txn.notes}</em></p>
                      )}
                      <p className="text-xs text-gray-400">
                        {new Date(txn.created_at).toLocaleString('en-IN')} by {txn.created_by}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default GoldInventory;
