import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Info, Plus, Search, X } from 'lucide-react';
import { grams, rupees } from './format';

const SORT_LABEL = {
  desc: 'Newest first',
  asc: 'Oldest first',
  manual: 'Manual order',
};

/**
 * Column shell: heading, totals, search, type chips, sort control and the
 * empty state. The rows themselves are passed in as children.
 */
const LedgerColumn = ({
  id,
  title,
  subtitle,
  count,
  fineTotal,
  cashTotal,
  addLabel,
  onAdd,
  menuItems,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  chips,
  activeChip,
  onChipChange,
  sortMode,
  onSortModeChange,
  onResetOrder,
  loading,
  emptyTitle,
  emptyText,
  notice,
  children,
  active,
  hideFine,
}) => {
  const [sortOpen, setSortOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const sortRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!sortOpen) return undefined;
    const onDown = (event) => {
      if (sortRef.current && !sortRef.current.contains(event.target)) setSortOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [sortOpen]);

  return (
    <section className={`led-col${active ? ' active' : ''}`} aria-labelledby={`led-h-${id}`}>
      <div className="led-colhead">
        <div className="led-colhead-top">
          <div className="led-colhead-main">
            <h3 id={`led-h-${id}`}>{title}</h3>
            <div className="led-colsub">{subtitle}</div>
            <div className="led-colmeta">
              <span>{count} {count === 1 ? 'row' : 'rows'}</span>
              {!hideFine && (
                <>
                  <span className="sep" />
                  <span className="mono">{grams(fineTotal)} g</span>
                </>
              )}
              <span className="sep" />
              <span className="mono">₹{rupees(cashTotal)}</span>
            </div>
          </div>

          <div className="led-colaction">
            {menuItems?.length ? (
              <div className="led-dd" ref={menuRef}>
                <button
                  type="button"
                  className="led-addbtn"
                  aria-label={addLabel}
                  title={addLabel}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((prev) => !prev)}
                >
                  <Plus className="led-ic" />
                  Record
                  <ChevronDown className="led-ic led-ic-sm" />
                </button>
                {menuOpen && (
                  <div className="led-dd-menu" role="menu">
                    {menuItems.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        className="led-dd-item"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          item.onClick();
                        }}
                      >
                        {item.icon}
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : onAdd ? (
              <button
                type="button"
                className="led-addbtn"
                aria-label={addLabel}
                title={addLabel}
                onClick={onAdd}
              >
                <Plus className="led-ic" />
                Add entry
              </button>
            ) : null}
          </div>
        </div>

        <div className="led-filters">
          <div className="led-searchwrap">
            <Search className="led-ic" />
            <input
              type="search"
              value={searchValue}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onChange={(event) => onSearchChange(event.target.value)}
            />
            {searchValue && (
              <button
                type="button"
                className="led-searchclear"
                aria-label="Clear search"
                onClick={() => onSearchChange('')}
              >
                <X className="led-ic" />
              </button>
            )}
          </div>

          <div className="led-sortctl led-dd" ref={sortRef}>
            <button
              type="button"
              className="led-sortbtn"
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((prev) => !prev)}
            >
              {SORT_LABEL[sortMode]}
              <ChevronDown className="led-ic" style={{ width: 12, height: 12 }} />
            </button>
            {sortOpen && (
              <div className="led-dd-menu" role="listbox">
                {['desc', 'asc', 'manual'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className="led-dd-item"
                    role="option"
                    aria-selected={sortMode === mode}
                    onClick={() => {
                      onSortModeChange(mode);
                      setSortOpen(false);
                    }}
                  >
                    {SORT_LABEL[mode]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {chips.length > 0 && (
          <div className="led-chiprow" role="group" aria-label={`${title} type filter`}>
            {chips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={`led-chip${activeChip === chip.id ? ' on' : ''}`}
                aria-pressed={activeChip === chip.id}
                onClick={() => onChipChange(chip.id)}
              >
                {chip.label}
                {chip.count !== undefined && <span className="n">{chip.count}</span>}
              </button>
            ))}
          </div>
        )}

        <div className={`led-manualbar${sortMode === 'manual' ? ' on' : ''}`}>
          <Info className="led-ic" style={{ width: 12, height: 12 }} />
          Manual order active
          <button type="button" onClick={onResetOrder}>
            Reset to date order
          </button>
        </div>

        {notice && (
          <div className="led-noteline">
            <Info className="led-ic" style={{ width: 12, height: 12 }} />
            {notice}
          </div>
        )}
      </div>

      <div className="led-colscroll" id={`led-rows-${id}`}>
        {loading && (
          <>
            <div className="led-skel" />
            <div className="led-skel" />
            <div className="led-skel" />
          </>
        )}

        {!loading && count === 0 && (
          <div className="led-empty">
            <h4>{emptyTitle}</h4>
            <p>{emptyText}</p>
          </div>
        )}

        {!loading && children}
      </div>
    </section>
  );
};

export default LedgerColumn;
