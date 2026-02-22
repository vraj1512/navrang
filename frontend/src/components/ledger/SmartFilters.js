import React from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Search, Calendar, Filter } from 'lucide-react';

/**
 * Smart Filters Component - Intelligent Data Filtering
 *
 * User-Centric Features:
 * - Preset date ranges (one click filtering)
 * - Live search (instant results)
 * - Filter chips (visual feedback)
 * - Clear all (quick reset)
 */
const SmartFilters = ({
  searchTerm,
  onSearchChange,
  selectedFilter,
  onFilterChange,
  entryTypeFilter = 'all',
  onEntryTypeChange,
  className = ''
}) => {
  const quickFilters = [
    { id: 'all', label: 'All Time', icon: '🕐', days: null },
    { id: 'today', label: 'Today', icon: '📅', days: 0 },
    { id: 'week', label: 'Last 7 Days', icon: '📆', days: 7 },
    { id: 'month', label: 'This Month', icon: '🗓️', days: 30 },
    { id: 'quarter', label: 'Last 90 Days', icon: '📊', days: 90 },
  ];

  const entryTypes = [
    { id: 'all', label: 'All Types', icon: '📋' },
    { id: 'entry', label: 'Jewellery Entry', icon: '💍' },
    { id: 'settlement', label: 'Settlement', icon: '💰' },
    { id: 'return', label: 'Return', icon: '↩️' },
  ];

  return (
    <div className={`space-y-4 ${className}`}>
      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
        <Input
          type="text"
          placeholder="Search entries, notes, amounts..."
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-10 pr-4 h-12 text-base border-2 border-gray-200 focus:border-green-500 rounded-xl"
        />
        {searchTerm && (
          <button
            onClick={() => onSearchChange('')}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
          >
            ✕
          </button>
        )}
      </div>

      {/* Quick filter buttons */}
      <div className="flex flex-wrap gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-700 mr-2">
          <Filter className="w-4 h-4" />
          <span>Quick Filters:</span>
        </div>
        {quickFilters.map(filter => (
          <Button
            key={filter.id}
            size="sm"
            variant={selectedFilter === filter.id ? 'default' : 'outline'}
            onClick={() => onFilterChange(filter.id)}
            className={`
              transition-all duration-200
              ${selectedFilter === filter.id
                ? 'bg-gradient-to-r from-green-600 to-green-700 text-white shadow-lg scale-105'
                : 'bg-white hover:bg-green-50 text-gray-700 border-2 border-gray-200 hover:border-green-300'
              }
            `}
          >
            <span className="mr-1.5">{filter.icon}</span>
            {filter.label}
          </Button>
        ))}
      </div>

      {/* Entry Type filter buttons */}
      {onEntryTypeChange && (
        <div className="flex flex-wrap gap-2">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-700 mr-2">
            <span>Entry Type:</span>
          </div>
          {entryTypes.map(type => (
            <Button
              key={type.id}
              size="sm"
              variant={entryTypeFilter === type.id ? 'default' : 'outline'}
              onClick={() => onEntryTypeChange(type.id)}
              className={`
                transition-all duration-200
                ${entryTypeFilter === type.id
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-lg scale-105'
                  : 'bg-white hover:bg-purple-50 text-gray-700 border-2 border-gray-200 hover:border-purple-300'
                }
              `}
            >
              <span className="mr-1.5">{type.icon}</span>
              {type.label}
            </Button>
          ))}
        </div>
      )}

      {/* Active filters indicator */}
      {(searchTerm || selectedFilter !== 'all' || entryTypeFilter !== 'all') && (
        <div className="flex items-center gap-2 p-3 bg-blue-50 border border-blue-200 rounded-lg">
          <span className="text-sm font-medium text-blue-800">
            Active Filters:
          </span>
          <div className="flex flex-wrap gap-2">
            {searchTerm && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-semibold">
                Search: "{searchTerm}"
                <button
                  onClick={() => onSearchChange('')}
                  className="hover:bg-blue-200 rounded-full p-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            {selectedFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-semibold">
                {quickFilters.find(f => f.id === selectedFilter)?.label}
                <button
                  onClick={() => onFilterChange('all')}
                  className="hover:bg-blue-200 rounded-full p-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            {entryTypeFilter !== 'all' && onEntryTypeChange && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-purple-100 text-purple-800 rounded-full text-xs font-semibold">
                {entryTypes.find(t => t.id === entryTypeFilter)?.label}
                <button
                  onClick={() => onEntryTypeChange('all')}
                  className="hover:bg-purple-200 rounded-full p-0.5"
                >
                  ✕
                </button>
              </span>
            )}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onSearchChange('');
              onFilterChange('all');
              if (onEntryTypeChange) onEntryTypeChange('all');
            }}
            className="ml-auto text-blue-700 hover:text-blue-900 hover:bg-blue-100 text-xs"
          >
            Clear All
          </Button>
        </div>
      )}
    </div>
  );
};

export default SmartFilters;
