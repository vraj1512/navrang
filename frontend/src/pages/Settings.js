import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Button } from '../components/ui/button';
import { Settings as SettingsIcon, Save, TrendingUp, DollarSign, AlertCircle } from 'lucide-react';
import Header from '../components/Header';

/**
 * ⚙️ SETTINGS PAGE - System Configuration
 *
 * Features:
 * - Gold rates management (22K, 20K, 24K, 18K)
 * - Silver rate configuration
 * - USD/INR rate
 * - Custom announcements
 * - Real-time ticker updates
 */

const Settings = () => {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [rates, setRates] = useState({
    gold_22k: 7200,
    gold_20k: 6700,
    gold_24k: 7800,
    gold_18k: 6200,
    silver: 92000,
    usd_inr: 83.40,
    announcement: 'BOOKING RATES LOCKED FOR DEC ORDERS'
  });

  const [changes, setChanges] = useState({
    gold_22k: 0,
    gold_20k: 0,
    gold_24k: 0,
    gold_18k: 0,
    silver: -500,
    usd_inr: 0
  });

  // Load saved rates from localStorage
  useEffect(() => {
    const savedRates = localStorage.getItem('navrang_rates');
    if (savedRates) {
      try {
        const parsed = JSON.parse(savedRates);
        setRates(prev => ({ ...prev, ...parsed }));
      } catch (e) {
        console.error('Error loading rates:', e);
      }
    }

    const savedChanges = localStorage.getItem('navrang_rate_changes');
    if (savedChanges) {
      try {
        const parsed = JSON.parse(savedChanges);
        setChanges(prev => ({ ...prev, ...parsed }));
      } catch (e) {
        console.error('Error loading changes:', e);
      }
    }
  }, []);

  const handleInputChange = (field, value) => {
    setRates(prev => ({
      ...prev,
      [field]: field === 'announcement' ? value : parseFloat(value) || 0
    }));
  };

  const handleChangeUpdate = (field, value) => {
    setChanges(prev => ({
      ...prev,
      [field]: parseFloat(value) || 0
    }));
  };

  const handleSave = () => {
    setSaving(true);

    try {
      // Save to localStorage
      localStorage.setItem('navrang_rates', JSON.stringify(rates));
      localStorage.setItem('navrang_rate_changes', JSON.stringify(changes));

      // Dispatch event to update ticker
      window.dispatchEvent(new CustomEvent('ratesUpdated', { detail: rates }));

      toast.success('Settings saved successfully!');

      // Auto-navigate back to dashboard after 1 second
      setTimeout(() => {
        navigate('/dashboard');
      }, 1000);
    } catch (error) {
      console.error('Error saving settings:', error);
      toast.error('Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const defaultRates = {
      gold_22k: 7200,
      gold_20k: 6700,
      gold_24k: 7800,
      gold_18k: 6200,
      silver: 92000,
      usd_inr: 83.40,
      announcement: 'BOOKING RATES LOCKED FOR DEC ORDERS'
    };
    const defaultChanges = {
      gold_22k: 0,
      gold_20k: 0,
      gold_24k: 0,
      gold_18k: 0,
      silver: 0,
      usd_inr: 0
    };
    setRates(defaultRates);
    setChanges(defaultChanges);
    toast.info('Reset to default values');
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <Header title="Settings" subtitle="Configure rates & announcements" />

      <div className="px-4 py-6 max-w-4xl mx-auto">
        {/* Header */}
        <Card className="p-6 bg-gradient-to-br from-emerald-500 to-emerald-600 border-0 shadow-lg mb-6">
          <div className="flex items-center space-x-4">
            <div className="w-14 h-14 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center">
              <SettingsIcon className="h-8 w-8 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">System Settings</h1>
              <p className="text-emerald-100">Manage gold/silver rates and announcements</p>
            </div>
          </div>
        </Card>

        {/* Important Notice */}
        <Card className="p-4 bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-700 mb-6">
          <div className="flex items-start space-x-3">
            <AlertCircle className="h-5 w-5 text-blue-600 dark:text-blue-400 mt-0.5" />
            <div>
              <h3 className="font-semibold text-blue-900 dark:text-blue-100 mb-1">Production Rates</h3>
              <p className="text-sm text-blue-700 dark:text-blue-300">
                These rates are displayed on the scrolling ticker at the top of all pages.
                Update carefully as they affect customer visibility.
              </p>
            </div>
          </div>
        </Card>

        {/* Gold Rates - Primary (22K & 20K) */}
        <Card className="p-6 mb-6 bg-gradient-to-br from-yellow-50 to-amber-50 dark:from-gray-800 dark:to-gray-900 border-2 border-yellow-200 dark:border-yellow-700">
          <div className="flex items-center space-x-3 mb-4">
            <TrendingUp className="h-6 w-6 text-yellow-600" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Primary Gold Rates (90-95% Sales)</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 22K Gold */}
            <div>
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2 flex items-center">
                <span className="text-yellow-600 mr-2">⭐</span> 22K Gold Rate (₹/gram)
              </Label>
              <Input
                type="number"
                value={rates.gold_22k}
                onChange={(e) => handleInputChange('gold_22k', e.target.value)}
                className="text-lg font-mono bg-white dark:bg-gray-800 border-2 border-yellow-300 dark:border-yellow-600 focus:border-yellow-500"
                placeholder="7200"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  value={changes.gold_22k}
                  onChange={(e) => handleChangeUpdate('gold_22k', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="0"
                />
              </div>
            </div>

            {/* 20K Gold */}
            <div>
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2 flex items-center">
                <span className="text-yellow-500 mr-2">⭐</span> 20K Gold Rate (₹/gram)
              </Label>
              <Input
                type="number"
                value={rates.gold_20k}
                onChange={(e) => handleInputChange('gold_20k', e.target.value)}
                className="text-lg font-mono bg-white dark:bg-gray-800 border-2 border-yellow-300 dark:border-yellow-600 focus:border-yellow-500"
                placeholder="6700"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  value={changes.gold_20k}
                  onChange={(e) => handleChangeUpdate('gold_20k', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="0"
                />
              </div>
            </div>
          </div>
        </Card>

        {/* Gold Rates - Secondary (24K & 18K) */}
        <Card className="p-6 mb-6 bg-white dark:bg-gray-800 border-2 border-gray-200 dark:border-gray-700">
          <div className="flex items-center space-x-3 mb-4">
            <TrendingUp className="h-6 w-6 text-gray-600 dark:text-gray-400" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Secondary Gold Rates (5-10% Sales)</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 24K Gold */}
            <div>
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
                24K Gold Rate (₹/gram)
              </Label>
              <Input
                type="number"
                value={rates.gold_24k}
                onChange={(e) => handleInputChange('gold_24k', e.target.value)}
                className="text-lg font-mono"
                placeholder="7800"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  value={changes.gold_24k}
                  onChange={(e) => handleChangeUpdate('gold_24k', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="0"
                />
              </div>
            </div>

            {/* 18K Gold */}
            <div className="opacity-75">
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
                18K Gold Rate (₹/gram) - Optional
              </Label>
              <Input
                type="number"
                value={rates.gold_18k}
                onChange={(e) => handleInputChange('gold_18k', e.target.value)}
                className="text-lg font-mono"
                placeholder="6200"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  value={changes.gold_18k}
                  onChange={(e) => handleChangeUpdate('gold_18k', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="0"
                />
              </div>
            </div>
          </div>
        </Card>

        {/* Silver & USD/INR */}
        <Card className="p-6 mb-6">
          <div className="flex items-center space-x-3 mb-4">
            <DollarSign className="h-6 w-6 text-emerald-600" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Other Rates</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Silver */}
            <div>
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
                Silver Rate (₹/kg)
              </Label>
              <Input
                type="number"
                value={rates.silver}
                onChange={(e) => handleInputChange('silver', e.target.value)}
                className="text-lg font-mono"
                placeholder="92000"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  value={changes.silver}
                  onChange={(e) => handleChangeUpdate('silver', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="-500"
                />
              </div>
            </div>

            {/* USD/INR */}
            <div>
              <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
                USD/INR Rate
              </Label>
              <Input
                type="number"
                step="0.01"
                value={rates.usd_inr}
                onChange={(e) => handleInputChange('usd_inr', e.target.value)}
                className="text-lg font-mono"
                placeholder="83.40"
              />
              <div className="mt-2">
                <Label className="text-xs text-gray-600 dark:text-gray-400">Daily Change</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={changes.usd_inr}
                  onChange={(e) => handleChangeUpdate('usd_inr', e.target.value)}
                  className="text-sm font-mono"
                  placeholder="0"
                />
              </div>
            </div>
          </div>
        </Card>

        {/* Announcement */}
        <Card className="p-6 mb-6 bg-emerald-50 dark:bg-emerald-900/20 border-2 border-emerald-200 dark:border-emerald-700">
          <div className="flex items-center space-x-3 mb-4">
            <AlertCircle className="h-6 w-6 text-emerald-600" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">Announcement Banner</h2>
          </div>
          <Label className="text-sm font-semibold text-gray-900 dark:text-white mb-2">
            Custom Message (shown on ticker)
          </Label>
          <Input
            type="text"
            value={rates.announcement}
            onChange={(e) => handleInputChange('announcement', e.target.value)}
            className="text-lg"
            placeholder="BOOKING RATES LOCKED FOR DEC ORDERS"
          />
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">
            This message will scroll on the top ticker banner visible to all users
          </p>
        </Card>

        {/* Action Buttons */}
        <div className="flex gap-4">
          <Button
            onClick={handleSave}
            disabled={saving}
            className="flex-1 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white py-6 text-lg shadow-lg"
          >
            <Save className="h-5 w-5 mr-2" />
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
          <Button
            onClick={handleReset}
            className="px-8 bg-gray-500 hover:bg-gray-600 text-white py-6"
          >
            Reset to Default
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Settings;
