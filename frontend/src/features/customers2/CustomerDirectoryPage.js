import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import { get, post } from '../../utils/api';
import useDirectory from './hooks/useDirectory';
import useDuplicates from './hooks/useDuplicates';
import { downloadCsv, sourceLabelList, todaySlug } from './lib/format';
import { groupHouseholds } from './lib/households';
import { buildRosterHtml, openRoster } from './lib/roster';
import DirectoryMasthead from './components/DirectoryMasthead';
import DirectorySummary from './components/DirectorySummary';
import CustomerQualityScorecard from './components/CustomerQualityScorecard';
import SavedSegments from './components/SavedSegments';
import CustomerCelebrations from '../../components/CustomerCelebrations';
import DirectoryIndexRail from './components/DirectoryIndexRail';
import DirectoryFilters from './components/DirectoryFilters';
import DirectoryTable from './components/DirectoryTable';
import DirectoryMobileCards from './components/DirectoryMobileCards';
import DirectoryPagination from './components/DirectoryPagination';
import DirectoryBulkBar from './components/DirectoryBulkBar';
import DirectoryDetailDrawer from './components/DirectoryDetailDrawer';
import CustomerEditorDialog from './components/CustomerEditorDialog';
import TagPickerDialog from './components/TagPickerDialog';
import HouseholdDialog from './components/HouseholdDialog';
import DuplicateGroupList from './components/DuplicateGroupList';
import DuplicateReviewDialog from './components/DuplicateReviewDialog';
import EmptyState from './components/EmptyState';
import './customers2.css';

const SERVER_VIEWS = new Set(['all', 'old', 'new', 'family', 'no_phone']);

const VIEW_LABEL = {
  all: 'All customers',
  old: 'Omunim only',
  new: 'Navrang only',
  family: 'Households only',
  no_phone: 'No phone number',
};

export default function CustomerDirectoryPage() {
  const [query, setQuery] = useState('');
  const [view, setView] = useState('all');
  const [city, setCity] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('name');
  const [direction, setDirection] = useState('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [reviewMode, setReviewMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [selected, setSelected] = useState(null);
  const [editor, setEditor] = useState({ open: false, customer: null });
  const [tagDialog, setTagDialog] = useState({ open: false, customers: [] });
  const [household, setHousehold] = useState({ open: false, customers: [], anchor: null });
  const [reviewGroup, setReviewGroup] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [tagBusy, setTagBusy] = useState(false);

  const directory = useDirectory({
    q: query,
    view,
    city,
    tag,
    sort,
    direction,
    page,
    pageSize,
  });
  const duplicates = useDuplicates({ enabled: true });

  const data = directory.data;
  const items = data?.items || [];
  const facets = data?.facets || {};
  const tagFacets = data?.tag_facets || [];
  const cityFacets = data?.city_facets || [];
  const totalCount = facets[view] ?? data?.total ?? 0;
  const dirty = Boolean(query.trim() || city || tag || view !== 'all' || sort !== 'name' || direction !== 'asc' || reviewMode);

  useEffect(() => {
    setPage(1);
  }, [query, view, city, tag, sort, direction, pageSize]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [page, view, city, tag, sort, direction, pageSize]);

  const resetFilters = () => {
    setQuery('');
    setView('all');
    setCity('');
    setTag('');
    setSort('name');
    setDirection('asc');
    setPage(1);
    setReviewMode(false);
  };

  const selectView = (nextView) => {
    if (nextView === 'duplicates') {
      setReviewMode(true);
      duplicates.reload();
      return;
    }
    setReviewMode(false);
    setView(SERVER_VIEWS.has(nextView) ? nextView : 'all');
    setPage(1);
  };

  const refresh = () => {
    directory.reload();
    duplicates.reload();
  };

  const toggle = (id) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds((current) => {
      const allSelected = items.length > 0 && items.every((item) => current.has(item.id));
      if (allSelected) {
        const next = new Set(current);
        items.forEach((item) => next.delete(item.id));
        return next;
      }
      return new Set(items.map((item) => item.id));
    });
  };

  const openCustomer = (item) => setSelected(item);

  const closeCustomer = () => {
    const id = selected?.id;
    setSelected(null);
    if (id) {
      window.setTimeout(() => {
        document.querySelector(`[data-row-id="${id}"]`)?.focus();
      }, 0);
    }
  };

  const selectedCustomers = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds],
  );

  const openNew = () => setEditor({ open: true, customer: null });
  const openEdit = (customer) => setEditor({ open: true, customer });

  const saved = () => {
    setSelected(null);
    directory.reload();
    duplicates.reload();
  };

  const reviewFromDrawer = (group) => {
    closeCustomer();
    if (group) {
      setReviewGroup(group);
      setReviewOpen(true);
    } else {
      setReviewMode(true);
      duplicates.reload();
    }
  };

  const openTagDialog = () => {
    if (!selectedCustomers.length) return;
    setTagDialog({ open: true, customers: selectedCustomers });
  };

  const applyBulkTag = async ({ tag: nextTag, mode }) => {
    setTagBusy(true);
    try {
      const ids = tagDialog.customers.map((customer) => customer.id);
      const response = await post('/customers/tags', {
        customer_ids: ids,
        add: mode === 'add' ? [nextTag] : [],
        remove: mode === 'remove' ? [nextTag] : [],
      });
      toast.success(`${response.data?.updated || 0} customers updated`);
      setTagDialog({ open: false, customers: [] });
      setSelectedIds(new Set());
      directory.reload();
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not update tags');
    } finally {
      setTagBusy(false);
    }
  };

  const openHousehold = (anchor = null) => {
    if (anchor) {
      setHousehold({ open: true, customers: [], anchor });
      return;
    }
    if (selectedCustomers.length < 2) return;
    setHousehold({ open: true, customers: selectedCustomers, anchor: null });
  };

  const householdLinked = () => {
    setHousehold({ open: false, customers: [], anchor: null });
    setSelected(null);
    setSelectedIds(new Set());
    refresh();
  };

  // Every export walks the same server-side filters the screen is showing, so
  // "export" can never mean "all customers" while the list shows a filtered view.
  const fetchAllFiltered = async () => {
    const items = [];
    let exportPage = 1;
    let totalPages = 1;
    while (exportPage <= totalPages && items.length < 5001) {
      const response = await get('/customers/directory', {
        params: {
          q: query || undefined,
          view,
          city: city || undefined,
          tag: tag || undefined,
          sort,
          direction,
          page: exportPage,
          page_size: 100,
          firm_id: 'NJ',
        },
      });
      const payload = response.data || {};
      totalPages = payload.total_pages || 1;
      items.push(...(payload.items || []));
      exportPage += 1;
    }
    return items;
  };

  const filterTitle = () => {
    const parts = [];
    if (query.trim()) parts.push(`search \u201c${query.trim()}\u201d`);
    if (view !== 'all') parts.push(VIEW_LABEL[view] || view);
    if (city) parts.push(city);
    if (tag) parts.push(`tag ${tag}`);
    return parts.length ? parts.join(' \u00b7 ') : VIEW_LABEL.all;
  };

  const exportExcel = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const items = await fetchAllFiltered();
      const { groups } = groupHouseholds(items);
      const rows = [[
        'Household', 'Group reason', 'Name', 'Father', 'Phone', 'City', 'Village',
        'Address', 'Source', 'Omunim ID', 'Household size', 'Omunim spend',
        'Old bills', 'Last old bill', 'Tags', 'Created',
      ]];
      groups.forEach((group) => {
        group.members.forEach((item) => {
          rows.push([
            group.code,
            group.reason,
            item.name,
            item.father_name || '',
            item.contact || '',
            item.city || '',
            item.village || '',
            item.address || '',
            sourceLabelList(item).join(' + '),
            item.munim_user_id || '',
            item.family_size || 0,
            item.legacy_total_spend || 0,
            item.legacy_invoice_count || 0,
            item.legacy_last_invoice_date || '',
            (item.tags || []).join(' '),
            item.created_at || '',
          ]);
        });
      });
      // CSV with a UTF-8 BOM: opens in Excel with names and the rupee sign intact.
      downloadCsv(`customers-${view}-${todaySlug()}.csv`, rows);
      toast.success(`Exported ${items.length} customers in ${groups.length} groups`);
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not export this view');
    } finally {
      setExporting(false);
    }
  };

  const printRoster = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      const items = await fetchAllFiltered();
      if (!items.length) {
        toast.error('Nothing to print for this view');
        return;
      }
      const { groups, stats } = groupHouseholds(items);
      openRoster(buildRosterHtml({ groups, stats, title: filterTitle() }));
      toast.success(`Roster ready: ${groups.length} groups, ${items.length} customers`);
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not build the roster');
    } finally {
      setPrinting(false);
    }
  };

  const repairMissing = async () => {
    if (repairing) return;
    if (!window.confirm('Scan every finalized bill and add any missing customers to the directory?\n\nExisting customers are never changed or duplicated. Only missing ones are created.')) return;
    setRepairing(true);
    try {
      const response = await post('/invoices/backfill-customers');
      const result = response.data || {};
      const parts = [];
      if (result.customers_created) parts.push(`${result.customers_created} customer(s) added`);
      if (result.invoices_linked_to_existing) parts.push(`${result.invoices_linked_to_existing} bill(s) re-linked`);
      if (result.dangling_ids_fixed) parts.push(`${result.dangling_ids_fixed} broken link(s) fixed`);
      toast.success(parts.length ? `Done: ${parts.join(', ')}` : 'All billing customers are already linked');
      refresh();
    } catch (error) {
      toast.error(error?.sanitizedMessage || 'Could not run the repair');
    } finally {
      setRepairing(false);
    }
  };

  const showError = directory.error && !data;
  const showEmpty = !directory.loading && !items.length && !showError;
  const emptyTitle = dirty ? 'No customers match this view' : 'No customers yet';
  const emptyBody = dirty
    ? 'Try another search, place, or tag. The source view and filters work together.'
    : 'Customers appear here when you bill them, add them from a bill, or create a profile.';

  return (
    <AppLayout>
      <div data-directory-top className="min-h-[100dvh] bg-[#F7F4EF]">
        <DirectoryMasthead
          total={facets.all || 0}
          oldCount={facets.old || 0}
          familyCount={facets.family || 0}
          query={query}
          onQuery={setQuery}
          onNew={openNew}
          onExport={exportExcel}
          onPrint={printRoster}
          onRefresh={refresh}
          onRepair={repairMissing}
          repairing={repairing}
          exporting={exporting}
          printing={printing}
        />

        <div className="mx-auto max-w-[1440px] px-4 pb-28 pt-4 md:px-8 md:pb-10 md:pt-5">
          <DirectorySummary
            facets={facets}
            duplicateCount={duplicates.count}
            duplicatesLoading={duplicates.loading && !duplicates.count}
            onSelectView={selectView}
            onReviewDuplicates={() => selectView('duplicates')}
          />

          <CustomerQualityScorecard
            facets={facets}
            directoryLoading={directory.loading}
            directoryError={directory.error}
            duplicateCount={duplicates.count}
            duplicatesLoading={duplicates.loading}
            duplicatesError={duplicates.error}
            onMissingPhone={() => { resetFilters(); selectView('no_phone'); }}
            onDuplicates={() => { resetFilters(); selectView('duplicates'); }}
          />

          <details className="mt-4 rounded-[18px] border border-[#E7DCC6] bg-white p-4">
            <summary className="cursor-pointer font-semibold">Saved segments</summary>
            <SavedSegments filters={{ q: query, view, city, tag, sort, direction }} onApply={(filters) => {
              setQuery(filters.q || ''); setView(filters.view || 'all'); setCity(filters.city || '');
              setTag(filters.tag || ''); setSort(filters.sort || 'name'); setDirection(filters.direction || 'asc');
              setReviewMode(false); setPage(1);
            }} />
          </details>

          <CelebrationsPanel />

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <DirectoryIndexRail
              facets={facets}
              tagFacets={tagFacets}
              activeView={reviewMode ? 'duplicates' : view}
              activeTag={tag}
              duplicateCount={duplicates.count}
              onView={selectView}
              onTag={(nextTag) => {
                setReviewMode(false);
                setTag(nextTag);
                setPage(1);
              }}
              onReviewDuplicates={() => selectView('duplicates')}
            />

            <div className="min-w-0">
              <div className="overflow-hidden rounded-[18px] border border-[#E7DCC6] bg-white shadow-[0_6px_20px_rgba(60,40,20,0.06)]">
                {reviewMode ? (
                  <DuplicateGroupList
                    groups={duplicates.groups}
                    loading={duplicates.loading}
                    error={duplicates.error}
                    people={duplicates.people}
                    onReview={(group) => { setReviewGroup(group); setReviewOpen(true); }}
                    onRefresh={duplicates.reload}
                    onExit={resetFilters}
                  />
                ) : (
                  <>
                    <DirectoryFilters
                      view={view}
                      onView={(nextView) => selectView(nextView)}
                      city={city}
                      onCity={(nextCity) => { setCity(nextCity); setPage(1); }}
                      cities={cityFacets}
                      tag={tag}
                      onTag={(nextTag) => { setTag(nextTag); setPage(1); }}
                      tags={tagFacets}
                      sort={sort}
                      direction={direction}
                      onSort={(nextSort, nextDirection) => {
                        setSort(nextSort);
                        setDirection(nextDirection);
                        setPage(1);
                      }}
                      dirty={dirty}
                      onClear={resetFilters}
                      resultCount={data?.total || 0}
                      totalCount={totalCount}
                    />

                    {directory.error && data && (
                      <div role="alert" className="border-b border-[#DCC3C3] bg-[#FBF1F1] px-4 py-2 text-[11px] font-medium text-[#8A1414]">
                        {directory.error}. Showing the last loaded page.
                      </div>
                    )}

                    {showError ? (
                      <EmptyState
                        title="Could not load the customer directory"
                        body={directory.error}
                        icon="warning"
                        tone="danger"
                        actionLabel="Try again"
                        onAction={directory.reload}
                      />
                    ) : showEmpty ? (
                      <EmptyState
                        title={emptyTitle}
                        body={emptyBody}
                        icon={dirty ? 'search' : 'users'}
                        actionLabel={dirty ? 'Clear filters' : 'New customer'}
                        onAction={dirty ? resetFilters : openNew}
                      />
                    ) : (
                      <>
                        <DirectoryTable
                          items={items}
                          loading={directory.loading}
                          selectedId={selected?.id}
                          selectedIds={selectedIds}
                          onOpen={openCustomer}
                          onToggle={toggle}
                          onToggleAll={toggleAll}
                          onTagClick={(nextTag) => {
                            setTag(nextTag);
                            setPage(1);
                          }}
                          sort={sort}
                          direction={direction}
                          onSort={(nextSort, nextDirection) => {
                            setSort(nextSort);
                            setDirection(nextDirection);
                            setPage(1);
                          }}
                        />
                        <DirectoryMobileCards
                          items={items}
                          loading={directory.loading}
                          selectedId={selected?.id}
                          selectedIds={selectedIds}
                          onOpen={openCustomer}
                          onToggle={toggle}
                          onTagClick={(nextTag) => {
                            setTag(nextTag);
                            setPage(1);
                          }}
                        />
                        {!directory.loading && items.length > 0 && (
                          <DirectoryPagination
                            page={data?.page || page}
                            pageSize={data?.page_size || pageSize}
                            total={data?.total || 0}
                            totalPages={data?.total_pages || 1}
                            onPage={(nextPage) => setPage(nextPage)}
                            onPageSize={(nextSize) => {
                              setPageSize(nextSize);
                              setPage(1);
                            }}
                            loading={directory.loading}
                          />
                        )}
                      </>
                    )}
                  </>
                )}
              </div>

              {!reviewMode && (
                <p className="mt-2 px-1 text-[11px] text-[#7E6C5C]">
                  Click a row to open the profile, review a legacy mapping, or add a household link.
                </p>
              )}
            </div>
          </div>
        </div>

        {!reviewMode && (
          <DirectoryBulkBar
            count={selectedCustomers.length}
            onClear={() => setSelectedIds(new Set())}
            onTag={openTagDialog}
            onHousehold={() => openHousehold()}
            onExport={exportExcel}
            busy={tagBusy}
          />
        )}

        <DirectoryDetailDrawer
          open={Boolean(selected)}
          customer={selected}
          duplicateGroups={duplicates.groups}
          onOpenChange={(nextOpen) => { if (!nextOpen) closeCustomer(); }}
          onEdit={openEdit}
          onAddHousehold={(anchor) => openHousehold(anchor)}
          onReviewDuplicates={reviewFromDrawer}
          onTagsChanged={() => directory.reload()}
          onRefresh={refresh}
        />

        <CustomerEditorDialog
          open={editor.open}
          onOpenChange={(nextOpen) => setEditor((current) => ({ ...current, open: nextOpen }))}
          customer={editor.customer}
          onSaved={saved}
        />

        <TagPickerDialog
          open={tagDialog.open}
          onOpenChange={(nextOpen) => setTagDialog((current) => ({ ...current, open: nextOpen }))}
          count={tagDialog.customers.length}
          busy={tagBusy}
          onConfirm={applyBulkTag}
        />

        <HouseholdDialog
          open={household.open}
          onOpenChange={(nextOpen) => setHousehold((current) => ({ ...current, open: nextOpen }))}
          customers={household.customers}
          anchor={household.anchor}
          onLinked={householdLinked}
        />

        <DuplicateReviewDialog
          open={reviewOpen}
          onOpenChange={setReviewOpen}
          group={reviewGroup}
          onMerged={(result) => {
            setReviewOpen(false);
            setReviewGroup(null);
            duplicates.discard([result?.keeper?.id]);
            directory.reload();
            duplicates.reload();
          }}
        />
      </div>
    </AppLayout>
  );
}

function CelebrationsPanel() {
  const [open, setOpen] = useState(false);
  return <details className="mt-4 rounded-[18px] border border-[#E7DCC6] bg-white p-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Birthdays and anniversaries</summary>
    {open && <CustomerCelebrations />}
  </details>;
}
