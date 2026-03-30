import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import {
  ArrowLeft, Download, FileText, FileSpreadsheet, File,
  Users, HandCoins, BarChart3, Calendar
} from 'lucide-react';

import { getApiBase } from '../utils/api';

const ExportCenterPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState({});
  const [dateRange, setDateRange] = useState({
    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0]
  });

  const downloadFile = async (endpoint, filename, type) => {
    setLoading({ ...loading, [type]: true });
    try {
      // File downloads need raw fetch for blob response (api.js returns JSON)
      const response = await fetch(`${getApiBase()}${endpoint}`, {
        method: 'GET',
        credentials: 'include'
      });

      if (!response.ok) {
        throw new Error('Download failed');
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      toast.success(`${filename} downloaded`);
    } catch (error) {
      toast.error('Download failed');
    } finally {
      setLoading({ ...loading, [type]: false });
    }
  };

  const exportOptions = [
    {
      id: 'ledger-csv',
      title: 'Ledger Report (CSV)',
      description: 'Export supplier ledger balances',
      icon: BarChart3,
      color: 'bg-blue-500',
      onClick: () => downloadFile('/exports/ledger/csv', 'ledger_report.csv', 'ledger-csv')
    },
    {
      id: 'ledger-excel',
      title: 'Ledger Report (Excel)',
      description: 'Export supplier ledger with formatting',
      icon: FileSpreadsheet,
      color: 'bg-green-500',
      onClick: () => downloadFile('/exports/ledger/excel', 'ledger_report.xlsx', 'ledger-excel')
    },
    {
      id: 'customers-csv',
      title: 'Customers (CSV)',
      description: 'Export all customers with balances',
      icon: Users,
      color: 'bg-purple-500',
      onClick: () => downloadFile('/exports/customers/csv', 'customers.csv', 'customers-csv')
    },
    {
      id: 'settlements-csv',
      title: 'Settlements (CSV)',
      description: 'Export settlement history',
      icon: HandCoins,
      color: 'bg-emerald-500',
      onClick: () => downloadFile(
        `/exports/settlements/csv?start_date=${dateRange.startDate}&end_date=${dateRange.endDate}`,
        'settlements.csv',
        'settlements-csv'
      )
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-indigo-50 dark:from-gray-900 dark:to-gray-900 p-4 md:p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center gap-4 mb-6">
          <Button variant="ghost" onClick={() => navigate('/')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-800 dark:text-white flex items-center gap-3">
              <Download className="h-8 w-8 text-indigo-600" />
              Export Center
            </h1>
            <p className="text-slate-600 dark:text-gray-400">Download reports in various formats</p>
          </div>
        </div>

        <Card className="p-4 mb-6">
          <h3 className="font-semibold mb-3 flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Date Range (for time-based exports)
          </h3>
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">Start Date</label>
              <Input
                type="date"
                value={dateRange.startDate}
                onChange={(e) => setDateRange({ ...dateRange, startDate: e.target.value })}
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium mb-1">End Date</label>
              <Input
                type="date"
                value={dateRange.endDate}
                onChange={(e) => setDateRange({ ...dateRange, endDate: e.target.value })}
              />
            </div>
          </div>
        </Card>

        <div className="grid md:grid-cols-2 gap-4">
          {exportOptions.map((option) => {
            const Icon = option.icon;
            return (
              <Card
                key={option.id}
                className="p-6 hover:shadow-lg transition-shadow cursor-pointer"
                onClick={option.onClick}
              >
                <div className="flex items-start gap-4">
                  <div className={`${option.color} p-3 rounded-xl`}>
                    <Icon className="h-6 w-6 text-white" />
                  </div>
                  <div className="flex-1">
                    <h3 className="font-bold text-lg">{option.title}</h3>
                    <p className="text-slate-600 dark:text-gray-400 text-sm">{option.description}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loading[option.id]}
                  >
                    {loading[option.id] ? 'Downloading...' : <Download className="h-4 w-4" />}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>

        <Card className="p-6 mt-6 border-amber-200 bg-amber-50 dark:bg-amber-900/20">
          <h3 className="font-bold text-amber-800 dark:text-amber-200 mb-2">Settlement PDF Vouchers</h3>
          <p className="text-amber-700 dark:text-amber-300 text-sm">
            PDF vouchers for individual settlements can be downloaded from the settlement detail page.
            Go to Ledger → Click on a supplier → View settlement history → Download PDF.
          </p>
        </Card>
      </div>
    </div>
  );
};

export default ExportCenterPage;
