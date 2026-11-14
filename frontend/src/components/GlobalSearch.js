import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Search, X, ArrowRight, Receipt, Users } from 'lucide-react';
import { get } from '../utils/api';
import { useSecondFirm } from '../contexts/SecondFirmContext';

/**
 * 🔍 GLOBAL SEARCH COMPONENT
 *
 * Instant search across:
 * - Modules
 * - Orders (future: when backend ready)
 * - Suppliers (future: when backend ready)
 * - Customers (future: when backend ready)
 *
 * Features:
 * - Ctrl+K shortcut
 * - Instant filtering
 * - Keyboard navigation
 * - Click outside to close
 */
const GlobalSearch = ({ modules = [], hasRole = () => true }) => {
  const navigate = useNavigate();
  const { currentFirmId } = useSecondFirm();
  const [searchQuery, setSearchQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0, width: 0 });
  const [invoiceResults, setInvoiceResults] = useState([]);
  const [customerResults, setCustomerResults] = useState([]);
  const [apiLoading, setApiLoading] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const apiTimerRef = useRef(null);
  const apiAbortRef = useRef(null); // 🔒 cancel previous in-flight search
  const mobileTriggerRef = useRef(null); // restore focus when the overlay closes

  // Single close path so Escape, Cancel and result taps behave identically.
  const closeMobileSearch = () => {
    setIsMobileSearchOpen(false);
    setSearchQuery('');
    setShowResults(false);
    setTimeout(() => mobileTriggerRef.current?.focus?.(), 0);
  };

  // Filter modules based on search query with null/undefined safety
  const filteredModules = searchQuery.trim() && Array.isArray(modules)
    ? modules
        .flatMap(category => {
          // Handle both categorized modules structure and flat modules array
          if (category.modules && Array.isArray(category.modules)) {
            // Categorized structure: { title, modules: [...] }
            return category.modules
              .filter(m => hasRole && hasRole(m.roles))
              .filter(m =>
                m.title && m.title.toLowerCase().includes(searchQuery.toLowerCase())
              )
              .map(m => ({ ...m, category: category.title }));
          } else if (category.title && category.path) {
            // Flat structure: { title, path, icon, ... }
            return (hasRole && hasRole(category.roles)) || !category.roles
              ? [{ ...category, category: 'Modules' }]
              : [];
          }
          return [];
        })
        .slice(0, 8) // Limit to 8 results
    : [];

  // Keyboard shortcut (Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
      }

      // Escape to close
      if (e.key === 'Escape') {
        if (isMobileSearchOpen) {
          e.preventDefault();
          closeMobileSearch();
          return;
        }
        setShowResults(false);
        setSearchQuery('');
        document.getElementById('global-search')?.blur();
      }

      // Arrow navigation
      if (showResults && filteredModules.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex(prev =>
            prev < filteredModules.length - 1 ? prev + 1 : 0
          );
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex(prev =>
            prev > 0 ? prev - 1 : filteredModules.length - 1
          );
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (filteredModules[selectedIndex]) {
            navigate(filteredModules[selectedIndex].path);
            setShowResults(false);
            setSearchQuery('');
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showResults, filteredModules, selectedIndex, navigate, isMobileSearchOpen]);

  // Click outside to close (desktop only)
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setShowResults(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset selected index when results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [searchQuery]);

  // Search invoices + customers from API (debounced 300ms, cancellable)
  useEffect(() => {
    if (apiTimerRef.current) clearTimeout(apiTimerRef.current);
    // Abort any previous in-flight request so stale results don't overwrite
    if (apiAbortRef.current) apiAbortRef.current.abort();
    if (!searchQuery || searchQuery.trim().length < 2) {
      setInvoiceResults([]);
      setCustomerResults([]);
      return;
    }
    const controller = new AbortController();
    apiAbortRef.current = controller;
    apiTimerRef.current = setTimeout(async () => {
      setApiLoading(true);
      try {
        const q = searchQuery.trim();
        const [invRes, custRes] = await Promise.all([
          get('/invoices/search', { params: { q, firm_id: currentFirmId }, signal: controller.signal }).catch(() => []),
          get('/customers', { params: { search: q, page_size: 5 }, signal: controller.signal }).catch(() => ({ customers: [] })),
        ]);
        if (controller.signal.aborted) return;
        const rawInvoices = (Array.isArray(invRes) ? invRes : invRes?.data || []);
        const safeInvoices = rawInvoices.filter(inv => inv && inv.id);
        setInvoiceResults(safeInvoices.slice(0, 5));
        const custs = custRes?.customers || custRes?.data?.customers || [];
        const safeCustomers = (Array.isArray(custs) ? custs : []).filter(c => c && c.id);
        setCustomerResults(safeCustomers.slice(0, 5));
      } catch {
        if (!controller.signal.aborted) {
          setInvoiceResults([]);
          setCustomerResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setApiLoading(false);
      }
    }, 300);
    return () => {
      if (apiTimerRef.current) clearTimeout(apiTimerRef.current);
      controller.abort();
    };
  }, [searchQuery]);

  // Calculate dropdown position based on input position
  const updateDropdownPosition = () => {
    if (inputRef.current) {
      const rect = inputRef.current.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + window.scrollY + 8, // 8px gap (mt-2)
        left: rect.left + window.scrollX,
        width: rect.width
      });
    }
  };

  // Show results when typing
  useEffect(() => {
    if (searchQuery.trim()) {
      updateDropdownPosition();
      setShowResults(true);
    } else {
      setShowResults(false);
    }
  }, [searchQuery]);

  // Update position on window resize or scroll
  useEffect(() => {
    if (showResults) {
      const handleUpdate = () => updateDropdownPosition();
      window.addEventListener('resize', handleUpdate);
      window.addEventListener('scroll', handleUpdate, true);
      return () => {
        window.removeEventListener('resize', handleUpdate);
        window.removeEventListener('scroll', handleUpdate, true);
      };
    }
  }, [showResults]);

  const handleModuleClick = (module) => {
    navigate(module.path);
    setShowResults(false);
    setSearchQuery('');
  };

  const clearSearch = () => {
    setSearchQuery('');
    setShowResults(false);
    document.getElementById('global-search')?.focus();
  };

  return (
    <>
      {/* Mobile: Search Icon Button | Desktop: Full Search Bar */}
      <div className="relative">
        {/* Mobile Search Icon Button */}
        <button
          ref={mobileTriggerRef}
          aria-label="Open search"
          onClick={() => {
            setIsMobileSearchOpen(true);
            setTimeout(() => inputRef.current?.focus(), 100);
          }}
          className="lg:hidden p-2 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors relative"
          title="Search (Ctrl+K)"
        >
          <Search className="w-5 h-5 text-stone-600 dark:text-stone-300" />
        </button>

        {/* Desktop Search Input */}
        <div className="hidden lg:block relative" ref={searchRef}>
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-stone-500 dark:text-stone-400" />
          <input
            ref={inputRef}
            id="global-search"
            type="text"
            placeholder="Search invoices, customers, modules... (Ctrl+K)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => {
              if (searchQuery.trim()) {
                updateDropdownPosition();
                setShowResults(true);
              }
            }}
            className="w-80 pl-12 pr-24 py-3 bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 rounded-card text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-[border-color,box-shadow] [transition-duration:var(--motion-dur-fast)] [transition-timing-function:var(--motion-ease-out)] text-base shadow-card"
          />
          <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
            {searchQuery && (
              <button
                onClick={clearSearch}
                className="p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                title="Clear search"
              >
                <X className="h-4 w-4 text-stone-500 dark:text-stone-400" />
              </button>
            )}
            <kbd className="px-2 py-1 text-xs font-semibold text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-700 border border-stone-300 dark:border-stone-600 rounded">
              Ctrl+K
            </kbd>
          </div>
        </div>
      </div>

      {/* Mobile Full-Screen Search Overlay */}
      {isMobileSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search invoices, customers and modules"
          className="fixed inset-0 z-[10000] bg-card dark:bg-stone-900/95 backdrop-blur-xl lg:hidden"
        >
          <div className="flex flex-col h-full p-4">
            {/* Mobile Search Header */}
            <div className="flex items-center gap-3 mb-4">
              <div className="flex-1 relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-stone-500 dark:text-stone-400" />
                <input
                  ref={inputRef}
                  type="text"
                  placeholder="Search invoices, customers, modules..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-12 pr-10 py-4 bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-white placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-[border-color,box-shadow] [transition-duration:var(--motion-dur-fast)] [transition-timing-function:var(--motion-ease-out)] text-base"
                />
                {searchQuery && (
                  <button
                    onClick={clearSearch}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors"
                  >
                    <X className="h-5 w-5 text-stone-500 dark:text-stone-400" />
                  </button>
                )}
              </div>
              <button
                onClick={closeMobileSearch}
                className="p-3 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-medium"
              >
                Cancel
              </button>
            </div>

            {/* Mobile Search Results */}
            <div className="flex-1 overflow-y-auto">
              {(filteredModules.length > 0 || invoiceResults.length > 0 || customerResults.length > 0) ? (
                <div className="space-y-2">
                  {filteredModules.length > 0 && (
                    <>
                      <div className="px-3 py-2 text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                        Modules ({filteredModules.length})
                      </div>
                      {filteredModules.map((module, index) => {
                        const Icon = module.icon;
                        return (
                          <button
                            key={`${module.category}-${module.title}`}
                            onClick={() => {
                              handleModuleClick(module);
                              setIsMobileSearchOpen(false);
                            }}
                            className="w-full flex items-center gap-3 px-4 py-4 bg-white dark:bg-stone-800 rounded-xl border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-700 transition-[background-color,border-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]"
                          >
                            <div className="bg-[hsl(var(--success))] p-3 rounded-xl">
                              <Icon className="h-5 w-5 text-white" />
                            </div>
                            <div className="flex-1 text-left">
                              <p className="text-base font-semibold text-stone-800 dark:text-white">
                                {module.title}
                              </p>
                              <p className="text-sm text-stone-500 dark:text-stone-400">
                                {module.category}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </>
                  )}

                  {/* Invoice Results (Mobile) */}
                  {invoiceResults.length > 0 && (
                    <div className="px-2 pt-2">
                      <div className="px-2 py-1 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">Invoices</div>
                      {invoiceResults.map((inv) => (
                        <button
                          key={inv.id}
                          onClick={() => { navigate('/invoices'); setSearchQuery(''); setShowResults(false); setIsMobileSearchOpen(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[hsl(var(--success)/0.08)] text-left transition-[background-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]"
                        >
                          <div className="w-8 h-8 rounded-lg bg-[hsl(var(--success)/0.08)] flex items-center justify-center flex-shrink-0">
                            <Receipt size={14} className="text-[hsl(var(--success))]" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">{inv?.invoice_number || 'Draft'}</div>
                            <div className="text-xs text-stone-500 dark:text-stone-400 truncate">{inv?.customer_name || 'Unknown'} · ₹{(inv?.grand_total || 0).toLocaleString('en-IN')}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Customer Results (Mobile) */}
                  {customerResults.length > 0 && (
                    <div className="px-2 pt-2">
                      <div className="px-2 py-1 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">Customers</div>
                      {customerResults.map((c) => (
                        <button
                          key={c.id}
                          onClick={() => { navigate(`/customer/${c.id}`); setSearchQuery(''); setShowResults(false); setIsMobileSearchOpen(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-left transition-[background-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]"
                        >
                          <div className="w-8 h-8 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0">
                            <Users size={14} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">{c.name}</div>
                            <div className="text-xs text-stone-500 dark:text-stone-400 truncate">{c.contact || ''} {c.city ? `· ${c.city}` : ''}</div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : searchQuery.trim() ? (
                apiLoading ? (
                  <div className="flex flex-col items-center justify-center h-full text-center">
                    <p className="text-sm text-stone-500 dark:text-stone-400">Searching...</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-center">
                    <div className="text-6xl mb-4">🔍</div>
                    <p className="text-lg font-semibold text-stone-800 dark:text-white">No results found</p>
                    <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">Try a different search term</p>
                  </div>
                )
              ) : (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <div className="text-6xl mb-4">🔍</div>
                  <p className="text-lg font-semibold text-stone-800 dark:text-white">Search Modules</p>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-2">Type to search across all modules</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Search Results Dropdown - Rendered via Portal */}
      {showResults && ReactDOM.createPortal(
        <div
          style={{
            position: 'fixed',
            top: `${dropdownPosition.top}px`,
            left: `${dropdownPosition.left}px`,
            width: `${dropdownPosition.width}px`,
            zIndex: 9999,
            transformOrigin: 'top center'
          }}
          className="m-pop bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 rounded-card shadow-card-lg max-h-[400px] overflow-y-auto"
        >
          {(filteredModules.length > 0 || invoiceResults.length > 0 || customerResults.length > 0) ? (
            <div className="p-2">
              {/* Module Results */}
              {filteredModules.length > 0 && (
                <>
                  <div className="px-3 py-2 text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wide">
                    Modules ({filteredModules.length})
                  </div>

                  {filteredModules.map((module, index) => {
                    const Icon = module.icon;
                    const isSelected = index === selectedIndex;
                    return (
                      <button
                        key={`${module.category}-${module.title}`}
                        onClick={() => handleModuleClick(module)}
                        className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl transition-[background-color,border-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)] ${
                          isSelected
                            ? 'bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] border-2 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)]'
                            : 'hover:bg-stone-50 dark:hover:bg-stone-700/50 border-2 border-transparent'
                        }`}
                      >
                        <div className="bg-[hsl(var(--success))] p-2 rounded-lg">
                          <Icon className="h-4 w-4 text-white" />
                        </div>
                        <div className="flex-1 text-left">
                          <p className="text-sm font-semibold text-stone-800 dark:text-white">
                            {module.title}
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400">
                            {module.category}
                          </p>
                        </div>
                        {module.badge && (
                          <span className="text-xs bg-primary text-white px-2 py-0.5 rounded-full">
                            {module.badge}
                          </span>
                        )}
                        {isSelected && (
                          <ArrowRight className="h-4 w-4 text-[hsl(var(--success))]" />
                        )}
                      </button>
                    );
                  })}
                </>
              )}

              {/* Invoice Results (Desktop) */}
              {invoiceResults.length > 0 && (
                <div className="px-2 pt-2">
                  <div className="px-2 py-1 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">Invoices</div>
                  {invoiceResults.map((inv) => (
                    <button
                      key={inv.id}
                      onClick={() => { navigate('/invoices'); setShowResults(false); setSearchQuery(''); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[hsl(var(--success)/0.08)] text-left transition-[background-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[hsl(var(--success)/0.08)] flex items-center justify-center flex-shrink-0">
                        <Receipt size={14} className="text-[hsl(var(--success))]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">{inv.invoice_number || 'Draft'}</div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 truncate">{inv.customer_name} · ₹{(inv.grand_total || 0).toLocaleString('en-IN')}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Customer Results (Desktop) */}
              {customerResults.length > 0 && (
                <div className="px-2 pt-2">
                  <div className="px-2 py-1 text-[10px] font-bold text-stone-500 dark:text-stone-400 uppercase tracking-wider">Customers</div>
                  {customerResults.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => { navigate(`/customer/${c.id}`); setShowResults(false); setSearchQuery(''); }}
                      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-left transition-[background-color] [transition-duration:var(--motion-dur-press)] [transition-timing-function:var(--motion-ease-out)]"
                    >
                      <div className="w-8 h-8 rounded-lg bg-[#F1ECE3] dark:bg-[#2A231D] flex items-center justify-center flex-shrink-0">
                        <Users size={14} className="text-[#5C4A3F] dark:text-[#CBBBA9]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">{c.name}</div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 truncate">{c.contact || ''} {c.city ? `· ${c.city}` : ''}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Search Tip */}
              <div className="px-3 py-2 mt-2 border-t border-stone-200 dark:border-stone-700">
                <p className="text-[10px] md:text-xs text-stone-500 dark:text-stone-400">
                  Use arrow keys to navigate, Enter to select, Esc to close
                </p>
              </div>
            </div>
          ) : apiLoading ? (
            <div className="p-8 text-center text-stone-500 dark:text-stone-400">
              <p className="text-sm font-semibold">Searching...</p>
            </div>
          ) : (
            <div className="p-8 text-center text-stone-500 dark:text-stone-400">
              <div className="text-4xl mb-2">🔍</div>
              <p className="text-sm font-semibold">No results found</p>
              <p className="text-xs mt-1">Try a different search term</p>
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
};

export default GlobalSearch;
