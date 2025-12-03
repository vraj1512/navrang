import React, { useState } from 'react';
import { Card } from '../ui/card';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

/**
 * Sales Variance Chart - LuxeLoom Inspired
 * Shows trends in gold (grams) and cash (rupees) over time
 */
const SalesChart = ({ salesData, loading }) => {
  const [chartType, setChartType] = useState('line'); // 'line' or 'bar'
  const [period, setPeriod] = useState('week'); // 'week', 'month', 'year'

  if (loading) {
    return (
      <Card className="p-6 mb-8">
        <div className="h-80 animate-pulse bg-muted rounded-lg"></div>
      </Card>
    );
  }

  const data = salesData?.data || [];

  // Custom tooltip
  const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-card border border-border rounded-lg shadow-lg p-4">
          <p className="font-semibold text-foreground mb-2">{label}</p>
          <p className="text-sm text-emerald-600 dark:text-emerald-400">
            Gold: <span className="font-bold">{payload[0].value.toFixed(3)}g</span>
          </p>
          <p className="text-sm text-amber-600 dark:text-amber-400">
            Cash: <span className="font-bold">₹{payload[1].value.toLocaleString('en-IN')}</span>
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {payload[2].value} {payload[2].value === 1 ? 'entry' : 'entries'}
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <Card className="p-6 mb-8 bg-gradient-to-br from-white to-slate-50 dark:from-gray-800 dark:to-gray-900 border-2">
      {/* Header with Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <div>
          <h3 className="text-2xl font-bold text-foreground font-heading flex items-center gap-2">
            📊 Sales Trend Analysis
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            Gold (grams) & Cash (rupees) over time
          </p>
        </div>

        <div className="flex gap-2">
          {/* Chart Type Toggle */}
          <div className="flex bg-muted rounded-lg p-1">
            <button
              onClick={() => setChartType('line')}
              className={`px-3 py-1 rounded-md text-sm font-medium transition-colors ${
                chartType === 'line'
                  ? 'bg-primary text-primary-foreground shadow'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Line
            </button>
            <button
              onClick={() => setChartType('bar')}
              className={`px-3 py-1 rounded-md text-sm font-medium transition-colors ${
                chartType === 'bar'
                  ? 'bg-primary text-primary-foreground shadow'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Bar
            </button>
          </div>

          {/* Period Selector */}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="px-3 py-1 rounded-lg bg-muted text-foreground text-sm font-medium border border-border focus:ring-2 focus:ring-primary focus:outline-none"
          >
            <option value="week">Last 7 Days</option>
            <option value="month">Last 30 Days</option>
            <option value="year">Last Year</option>
          </select>
        </div>
      </div>

      {/* Chart */}
      {data.length > 0 ? (
        <ResponsiveContainer width="100%" height={350}>
          {chartType === 'line' ? (
            <LineChart data={data} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
              <XAxis
                dataKey="date"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                tickFormatter={(value) => {
                  const date = new Date(value);
                  return `${date.getDate()}/${date.getMonth() + 1}`;
                }}
              />
              <YAxis
                yAxisId="left"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                label={{ value: 'Gold (g)', angle: -90, position: 'insideLeft', fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                label={{ value: 'Cash (₹)', angle: 90, position: 'insideRight', fill: 'hsl(var(--muted-foreground))' }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="fine_grams"
                name="Gold (grams)"
                stroke="hsl(160 84% 39%)"
                strokeWidth={3}
                dot={{ fill: 'hsl(160 84% 39%)', r: 5 }}
                activeDot={{ r: 7 }}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="cash_rupees"
                name="Cash (₹)"
                stroke="hsl(45 93% 47%)"
                strokeWidth={3}
                dot={{ fill: 'hsl(45 93% 47%)', r: 5 }}
                activeDot={{ r: 7 }}
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="entries_count"
                name="Entries"
                stroke="hsl(217 91% 60%)"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={{ fill: 'hsl(217 91% 60%)', r: 3 }}
              />
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
              <XAxis
                dataKey="date"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                tickFormatter={(value) => {
                  const date = new Date(value);
                  return `${date.getDate()}/${date.getMonth() + 1}`;
                }}
              />
              <YAxis
                yAxisId="left"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                label={{ value: 'Gold (g)', angle: -90, position: 'insideLeft', fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                label={{ value: 'Cash (₹)', angle: 90, position: 'insideRight', fill: 'hsl(var(--muted-foreground))' }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend />
              <Bar yAxisId="left" dataKey="fine_grams" name="Gold (grams)" fill="hsl(160 84% 39%)" radius={[8, 8, 0, 0]} />
              <Bar yAxisId="right" dataKey="cash_rupees" name="Cash (₹)" fill="hsl(45 93% 47%)" radius={[8, 8, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      ) : (
        <div className="h-80 flex items-center justify-center text-muted-foreground">
          <div className="text-center">
            <div className="text-6xl mb-4">📈</div>
            <p className="text-lg font-semibold">No sales data available</p>
            <p className="text-sm">Start adding entries to see trends</p>
          </div>
        </div>
      )}
    </Card>
  );
};

export default SalesChart;
