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
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 w-5 h-5" />
        <Input
          type="text"
          placeholder="Search entries, notes, amounts..."
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-10 pr-4 h-12 text-base border-2 border-stone-200 focus:border-[hsl(var(--success)/0.3)] rounded-xl"
        />
        {searchTerm && (
          <button
            onClick={() => onSearchChange('')}
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-stone-500 dark:text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
          >
            ✕
          </button>
        )}
      </div>

      {/* Quick filter buttons */}
      <div className="flex flex-wrap gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-stone-700 dark:text-stone-300 mr-2">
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
              transition-colors duration-200
              ${selectedFilter === filter.id
                ? 'bg-[hsl(var(--success))] text-white shadow-lg scale-105'
                : 'bg-white hover:bg-[hsl(var(--success)/0.08)] text-stone-700 dark:text-stone-300 border-2 border-stone-200 hover:border-[hsl(var(--success)/0.3)]'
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
          <div className="flex items-center gap-2 text-sm font-medium text-stone-700 dark:text-stone-300 mr-2">
            <span>Entry Type:</span>
          </div>
          {entryTypes.map(type => (
            <Button
              key={type.id}
              size="sm"
              variant={entryTypeFilter === type.id ? 'default' : 'outline'}
              onClick={() => onEntryTypeChange(type.id)}
              className={`
                transition-colors duration-200
                ${entryTypeFilter === type.id
                  ? 'bg-primary text-white shadow-lg scale-105'
                  : 'bg-white hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-stone-700 dark:text-stone-300 border-2 border-stone-200 hover:border-border'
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
        <div className="flex items-center gap-2 p-3 bg-[#F1ECE3] dark:bg-[#2A231D] border border-border rounded-lg">
          <span className="text-sm font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">
            Active Filters:
          </span>
          <div className="flex flex-wrap gap-2">
            {searchTerm && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full text-xs font-semibold">
                Search: "{searchTerm}"
                <button
                  onClick={() => onSearchChange('')}
                  className="hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] rounded-full p-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            {selectedFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full text-xs font-semibold">
                {quickFilters.find(f => f.id === selectedFilter)?.label}
                <button
                  onClick={() => onFilterChange('all')}
                  className="hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] rounded-full p-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            {entryTypeFilter !== 'all' && onEntryTypeChange && (
              <span className="inline-flex items-center gap-1 px-2 py-1 bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] rounded-full text-xs font-semibold">
                {entryTypes.find(t => t.id === entryTypeFilter)?.label}
                <button
                  onClick={() => onEntryTypeChange('all')}
                  className="hover:bg-[#E9D9B4] dark:hover:bg-[#3A2F1D] rounded-full p-0.5"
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
            className="ml-auto text-[#5C4A3F] dark:text-[#CBBBA9] hover:text-[#5C4A3F] dark:hover:text-[#CBBBA9] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-xs"
          >
            Clear All
          </Button>
        </div>
      )}
    </div>
  );
};

export default SmartFilters;
