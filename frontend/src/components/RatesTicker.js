import React, { useState, useEffect } from 'react';
import { TrendingDown, TrendingUp, Minus } from 'lucide-react';

/**
 * 💰 BSC-STYLE RATES TICKER - Scrolling gold/silver rates
 *
 * Features:
 * - Auto-scrolling animation
 * - Live rate updates
 * - 22K, 20K, 24K, 18K gold rates
 * - Silver & USD/INR rates
 * - Custom announcements
 */

const RatesTicker = () => {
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

  // Fetch rates from Gold Rates API
  useEffect(() => {
    const fetchRates = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) return;

        const response = await fetch('/api/gold-rates/today', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (response.ok) {
          const data = await response.json();
          setRates({
            gold_24k: data.rate_24k,
            gold_22k: data.rate_22k,
            gold_20k: data.rate_22k * 0.93, // Approximate 20K from 22K
            gold_18k: data.rate_18k,
            silver: data.silver_rate,
            usd_inr: 83.40, // Default USD/INR
            announcement: 'LIVE RATES UPDATED'
          });

          // Update changes if trend data available
          if (data.change_from_yesterday !== undefined && data.change_from_yesterday !== null) {
            setChanges(prev => ({
              ...prev,
              gold_22k: data.change_from_yesterday
            }));
          }
        }
      } catch (error) {
        console.error('Error fetching gold rates:', error);
      }
    };

    fetchRates();
    // Refresh rates every 5 minutes
    const interval = setInterval(fetchRates, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const getTrendIcon = (value) => {
    if (value > 0) return <TrendingUp className="h-3 w-3 text-green-500" />;
    if (value < 0) return <TrendingDown className="h-3 w-3 text-red-500" />;
    return <Minus className="h-3 w-3 text-gray-400" />;
  };

  const getTrendColor = (value) => {
    if (value > 0) return 'text-green-600 dark:text-green-400';
    if (value < 0) return 'text-red-600 dark:text-red-400';
    return 'text-gray-600 dark:text-gray-400';
  };

  return (
    <div className="bg-gray-900 dark:bg-black text-white overflow-hidden border-b border-gray-700 relative">
      {/* Scrolling Container */}
      <div className="ticker-wrapper py-1.5">
        <div className="ticker-content flex items-center space-x-8 animate-scroll">
          {/* 22K Gold - Primary */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-400">22K GOLD:</span>
            <span className="font-mono">₹{rates.gold_22k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_22k)}
            {changes.gold_22k !== 0 && (
              <span className={`text-xs font-mono ${getTrendColor(changes.gold_22k)}`}>
                {changes.gold_22k > 0 ? '+' : ''}{changes.gold_22k}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* 20K Gold - Secondary */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-300">20K GOLD:</span>
            <span className="font-mono">₹{rates.gold_20k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_20k)}
            {changes.gold_20k !== 0 && (
              <span className={`text-xs font-mono ${getTrendColor(changes.gold_20k)}`}>
                {changes.gold_20k > 0 ? '+' : ''}{changes.gold_20k}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* 24K Gold */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-200">24K GOLD:</span>
            <span className="font-mono">₹{rates.gold_24k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_24k)}
            {changes.gold_24k !== 0 && (
              <span className={`text-xs font-mono ${getTrendColor(changes.gold_24k)}`}>
                {changes.gold_24k > 0 ? '+' : ''}{changes.gold_24k}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* 18K Gold - Optional */}
          <div className="flex items-center space-x-2 whitespace-nowrap opacity-75">
            <span className="font-bold text-yellow-100">18K GOLD:</span>
            <span className="font-mono">₹{rates.gold_18k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_18k)}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* Silver */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-gray-300">SILVER:</span>
            <span className="font-mono">₹{rates.silver.toLocaleString()}/kg</span>
            {getTrendIcon(changes.silver)}
            {changes.silver !== 0 && (
              <span className={`text-xs font-mono ${getTrendColor(changes.silver)}`}>
                {changes.silver > 0 ? '+' : ''}{changes.silver}
              </span>
            )}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* USD/INR */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-blue-300">USD/INR:</span>
            <span className="font-mono">₹{rates.usd_inr}</span>
            {getTrendIcon(changes.usd_inr)}
          </div>

          <div className="h-4 w-px bg-gray-700" />

          {/* Announcement */}
          {rates.announcement && (
            <div className="flex items-center space-x-2 whitespace-nowrap">
              <span className="font-bold text-emerald-400">⚠️ REMINDER:</span>
              <span className="text-emerald-300">{rates.announcement}</span>
            </div>
          )}

          {/* Duplicate for seamless loop */}
          <div className="h-4 w-px bg-gray-700 ml-8" />

          {/* Repeat all items for seamless scrolling */}
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-400">22K GOLD:</span>
            <span className="font-mono">₹{rates.gold_22k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_22k)}
          </div>
          <div className="h-4 w-px bg-gray-700" />
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-300">20K GOLD:</span>
            <span className="font-mono">₹{rates.gold_20k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_20k)}
          </div>
          <div className="h-4 w-px bg-gray-700" />
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-yellow-200">24K GOLD:</span>
            <span className="font-mono">₹{rates.gold_24k.toLocaleString()}/g</span>
            {getTrendIcon(changes.gold_24k)}
          </div>
          <div className="h-4 w-px bg-gray-700" />
          <div className="flex items-center space-x-2 whitespace-nowrap opacity-75">
            <span className="font-bold text-yellow-100">18K GOLD:</span>
            <span className="font-mono">₹{rates.gold_18k.toLocaleString()}/g</span>
          </div>
          <div className="h-4 w-px bg-gray-700" />
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-gray-300">SILVER:</span>
            <span className="font-mono">₹{rates.silver.toLocaleString()}/kg</span>
            {getTrendIcon(changes.silver)}
          </div>
          <div className="h-4 w-px bg-gray-700" />
          <div className="flex items-center space-x-2 whitespace-nowrap">
            <span className="font-bold text-blue-300">USD/INR:</span>
            <span className="font-mono">₹{rates.usd_inr}</span>
          </div>
        </div>
      </div>

      {/* CSS Animation */}
      <style>{`
        @keyframes scroll {
          0% {
            transform: translateX(0);
          }
          100% {
            transform: translateX(-50%);
          }
        }

        .ticker-wrapper {
          display: flex;
          overflow: hidden;
        }

        .ticker-content {
          display: flex;
          animation: scroll 40s linear infinite;
        }

        .ticker-content:hover {
          animation-play-state: paused;
        }
      `}</style>
    </div>
  );
};

export default RatesTicker;
