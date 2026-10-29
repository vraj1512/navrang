import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, Tag } from 'lucide-react';
import AppLayout from '../../components/AppLayout';
import { get, post } from '../../utils/api';
import { useAuth } from '../../contexts/AuthContext';
import useDirectory from './hooks/useDirectory';
import useDuplicates from './hooks/useDuplicates';
import { downloadCsv, sourceLabelList, todaySlug } from './lib/format';
import { groupHouseholds } from './lib/households';
import { buildRosterHtml, openRoster } from './lib/roster';
import { tagTitle } from './lib/tags';
import { filterDuplicateGroups } from './lib/duplicates';
import DirectoryMasthead from './components/DirectoryMasthead';
import DirectorySummary from './components/DirectorySummary';
import CustomerQualityScorecard from './components/CustomerQualityScorecard';
import SavedSegments from './components/SavedSegments';
import CustomerCelebrations from '../../components/CustomerCelebrations';
import Disclosure from './components/Disclosure';
import TagFilterPanel from './components/TagFilterPanel';
import DirectoryIndexRail from './components/DirectoryIndexRail';
import DirectoryFilters from './components/DirectoryFilters';
import DirectoryTable from './components/DirectoryTable';
import DirectoryMobileCards from './components/DirectoryMobileCards';
import DirectoryPagination from './components/DirectoryPagination';
import DirectoryBulkBar from './components/DirectoryBulkBar';
import DirectoryDisplaySettings from './components/DirectoryDisplaySettings';
import BulkEditDrawer from './components/BulkEditDrawer';
import MergeHistoryDialog from './components/MergeHistoryDialog';
import MailingExportDialog from './components/MailingExportDialog';
import useDirectoryDisplay from './hooks/useDirectoryDisplay';
import DirectoryDetailDrawer from './components/DirectoryDetailDrawer';
import CustomerEditorDialog from './components/CustomerEditorDialog';
import TagPickerDialog from './components/TagPickerDialog';
import HouseholdDialog from './components/HouseholdDialog';
import DuplicateGroupList from './components/DuplicateGroupList';
import DuplicateReviewDialog from './components/DuplicateReviewDialog';
import EmptyState from './components/EmptyState';
import './customers2.css';

const SERVER_VIEWS = new Set([
  'all', 'old', 'new', 'family', 'no_phone',
  'no_address', 'no_pincode', 'no_religion', 'no_caste', 'no_group',
  'family_no_address',
]);

const VIEW_LABEL = {
  all: 'All customers',
  old: 'Omunim only',
  new: 'Navrang only',
  family: 'Households only',
  no_phone: 'No phone number',
  no_address: 'No address',
  no_pincode: 'No PIN code',
  no_religion: 'No religion',
  no_caste: 'No caste',
  no_group: 'No religion or caste',
  family_no_address: 'Household has no address',
};

export default function CustomerDirectoryPage() {
  const { isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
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
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [mergeHistoryOpen, setMergeHistoryOpen] = useState(false);
  const [mailingOpen, setMailingOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(148);

  const display = useDirectoryDisplay();

  useEffect(() => {
    const openMailing = () => setMailingOpen(true);
    window.addEventListener('navrang:mailing', openMailing);
    return () => window.removeEventListener('navrang:mailing', openMailing);
  }, [searchParams]);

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

  // Deep links from the command palette: /customers?view=duplicates opens the
  // duplicate review without a second click.
  useEffect(() => {
    if (searchParams.get('view') === 'duplicates') {
      setReviewMode(true);
      duplicates.reload();
    }
  }, []);

  const data = directory.data;
  const items = data?.items || [];
  const facets = data?.facets || {};
  const tagFacets = data?.tag_facets || [];
  const cityFacets = data?.city_facets || [];
  const totalCount = facets[view] ?? data?.total ?? 0;
  const dirty = Boolean(query.trim() || city || tag || view !== 'all' || sort !== 'name' || direction !== 'asc' || reviewMode);

  // A merge or delete on the last page can leave the page pointer past the end.
  // Clamp it instead of showing a false "no customers" empty state.
  useEffect(() => {
    const totalPages = Number(data?.total_pages);
    if (Number.isFinite(totalPages) && totalPages > 0 && page > totalPages) {
      setPage(totalPages);
    }
  }, [data?.total_pages, page]);

  // The search box stays visible while reviewing duplicates. Filter the review
  // list instead of letting typing do nothing.
  const duplicateGroups = useMemo(() => filterDuplicateGroups(duplicates.groups, query), [duplicates.groups, query]);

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
        // Both the desktop row and the mobile card use this attribute. Focus the
        // one that is actually visible, otherwise focus lands in a hidden table.
        const candidates = Array.from(document.querySelectorAll(`[data-row-id="${id}"]`));
        const visible = candidates.find((node) => node.offsetParent !== null) || candidates[0];
        visible?.focus?.();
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

  // Manual merge started from the profile drawer: keep the drawer open behind the
  // review dialog so the person can fall back to the profile if they cancel.
  const mergeFromDrawer = (group) => {
    if (!group) return;
    setReviewGroup(group);
    setReviewOpen(true);
  };

  const openTagDialog = () => {
    if (!selectedCustomers.length) return;
    setTagDialog({ open: true, customers: selectedCustomers });
  };

  const applyBulkEdit = async ({ set: values, mode }) => {
    if (!selectedCustomers.length) return;
    setBulkBusy(true);
    try {
      const response = await post('/customer-bulk-update', {
        customer_ids: selectedCustomers.map((customer) => customer.id),
        set: values,
        mode,
      });
      const updated = response.data?.updated ?? 0;
      toast.success(`${updated} ${updated === 1 ? 'customer' : 'customers'} updated`);
      setBulkEditOpen(false);
      setSelectedIds(new Set());
      directory.reload();
      duplicates.reload();
    } catch (err) {
      toast.error(err?.sanitizedMessage || 'Could not apply the bulk edit');
    } finally {
      setBulkBusy(false);
    }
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

  const openMergeSelected = () => {
    if (selectedCustomers.length !== 2) return;
    setReviewGroup({
      members: selectedCustomers,
      keeper_suggestion: selectedCustomers[0].id,
      manual: true,
      reasons: [],
    });
    setReviewOpen(true);
    setSelectedIds(new Set());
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
  const totalPagesKnown = Number(data?.total_pages) > 0;
  const pageOutOfRange = totalPagesKnown && page > Number(data.total_pages);
  const showEmpty = !directory.loading && !items.length && !showError && !pageOutOfRange;
  const emptyTitle = dirty ? 'No customers match this view' : 'No customers yet';
  const emptyBody = dirty
    ? 'Try another search, place, or tag. The source view and filters work together.'
    : 'Customers appear here when you bill them, add them from a bill, or create a profile.';

  return (
    <AppLayout>
      <div data-directory-top className="directory-surface min-h-[100dvh] bg-[#F7F4EF]">
        <DirectoryMasthead
          total={facets.all || 0}
          oldCount={facets.old || 0}
          familyCount={facets.family || 0}
          query={query}
          onQuery={setQuery}
          onNew={openNew}
          onExport={exportExcel}
          onPrint={printRoster}
          onMailing={() => setMailingOpen(true)}
          onRefresh={refresh}
          onRepair={repairMissing}
          repairing={repairing}
          exporting={exporting}
          printing={printing}
          onHeightChange={setHeaderHeight}
          searchPlaceholder={reviewMode ? 'Search these duplicate suggestions' : 'Search name, phone, father, city or tag'}
          reviewMode={reviewMode}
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

          <div className="mt-3 grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            <Disclosure
              title="Saved segments"
              summary="Reusable filter sets"
            >
              <SavedSegments framed={false} filters={{ q: query, view, city, tag, sort, direction }} onApply={(filters) => {
                setQuery(filters.q || ''); setView(filters.view || 'all'); setCity(filters.city || '');
                setTag(filters.tag || ''); setSort(filters.sort || 'name'); setDirection(filters.direction || 'asc');
                setReviewMode(false); setPage(1);
              }} />
            </Disclosure>

            <Disclosure title="Birthdays and anniversaries" summary="This month">
              <CustomerCelebrations />
            </Disclosure>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
            <DirectoryIndexRail
              facets={facets}
              tagFacets={tagFacets}
              activeView={reviewMode ? 'duplicates' : view}
              activeTag={tag}
              duplicateCount={duplicates.count}
              stickyOffset={headerHeight}
              onView={selectView}
              onTag={(nextTag) => {
                setReviewMode(false);
                setTag(nextTag);
                setPage(1);
              }}
              onReviewDuplicates={() => selectView('duplicates')}
              onMergeHistory={isAdmin() ? () => setMergeHistoryOpen(true) : undefined}
            />

            <div className="min-w-0">
              <div className="overflow-hidden rounded-[18px] border border-[#E7DCC6] bg-white shadow-[0_6px_20px_rgba(60,40,20,0.06)]">
                {reviewMode ? (
                  <DuplicateGroupList
                    groups={duplicateGroups}
                    totalGroups={duplicates.groups.length}
                    query={query}
                    onClearQuery={() => setQuery('')}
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
                      displaySettings={(
                        <DirectoryDisplaySettings
                          settings={display.settings}
                          onDensity={display.setDensity}
                          onToggle={display.toggleColumn}
                          onReset={display.reset}
                        />
                      )}
                    />

                    {tagFacets.length > 0 && (
                      <details className="group border-b border-[#E7DCC6] lg:hidden">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5B4A3E] transition-colors hover:bg-[#FBF8F1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A3A] md:px-4">
                          <span className="inline-flex items-center gap-1.5">
                            <Tag className="h-3.5 w-3.5 text-[#7E6C5C]" aria-hidden="true" />
                            Search tags
                          </span>
                          <span className="flex items-center gap-2 normal-case tracking-normal">
                            {tag ? (
                              <span className="rounded-full border border-[#DCC3C3] bg-[#F4E9E9] px-2 py-0.5 text-[11px] font-semibold text-[#5C0E1B]">{tagTitle(tag)}</span>
                            ) : (
                              <span className="text-[11px] font-normal text-[#7E6C5C]">{tagFacets.length} tags</span>
                            )}
                            <ChevronDown className="h-3.5 w-3.5 text-[#7E6C5C] transition-transform group-open:rotate-180" aria-hidden="true" />
                          </span>
                        </summary>
                        <div className="px-3 pb-3 md:px-4">
                          <TagFilterPanel
                            entries={tagFacets}
                            activeTag={tag}
                            onTag={(nextTag) => { setTag(nextTag); setPage(1); }}
                            idPrefix="mobile-tags"
                          />
                        </div>
                      </details>
                    )}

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
                          density={display.settings.density}
                          columns={display.settings.columns}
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
                  Click a row to open the profile, review a legacy mapping, or add a household link. Tick exactly two
                  customers to merge them.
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
            onMerge={openMergeSelected}
            onEdit={() => setBulkEditOpen(true)}
            busy={tagBusy || bulkBusy}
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
          onManualMerge={mergeFromDrawer}
          onTagsChanged={() => directory.reload()}
          onRefresh={refresh}
        />

        <MailingExportDialog open={mailingOpen} onOpenChange={setMailingOpen} />

        <MergeHistoryDialog
          open={mergeHistoryOpen}
          onOpenChange={setMergeHistoryOpen}
          onChanged={() => { directory.reload(); duplicates.reload(); }}
        />

        <BulkEditDrawer
          open={bulkEditOpen}
          onOpenChange={setBulkEditOpen}
          count={selectedCustomers.length}
          onApply={applyBulkEdit}
          busy={bulkBusy}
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
            setSelected(null);
            duplicates.discard([result?.keeper?.id]);
            directory.reload();
            duplicates.reload();
          }}
        />
      </div>
    </AppLayout>
  );
}
