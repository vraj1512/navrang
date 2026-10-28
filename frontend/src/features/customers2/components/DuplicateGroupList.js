import React from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw, ScanSearch, Users } from 'lucide-react';
import EmptyState from './EmptyState';
import TagChips from './TagChips';
import { cityLabel, fmtPhone, initials, isValidPhone } from '../lib/format';
import { BTN_SECONDARY } from '../theme';

function reasonLabel(reason) {
  const text = String(reason || '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Member({ member }) {
  return (
    <div className="min-w-0 rounded-xl border border-[#E7DCC6] bg-[#FFFDF8] p-2.5">
      <div className="flex items-start gap-2">
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F0E8D6] text-[11px] font-semibold text-[#5C0E1B]">
          {initials(member.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] font-semibold text-[#1F1612]">{member.name}</div>
          <div className="truncate text-[11px] text-[#7E6C5C]">
            {[member.phone_valid ? fmtPhone(member.contact) : 'No number', cityLabel(member)].join(', ')}
          </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <TagChips autoTags={member.auto_tags} tags={[]} max={3} size="xs" />
      </div>
      <div className="mt-2 space-y-1 text-[11px] text-[#7E6C5C]">
        <div>{member.father_name ? `S/o ${member.father_name}` : 'Father not recorded'}</div>
        <div className="line-clamp-2">{member.address || 'Address not recorded'}</div>
        <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[11px]">
          <span>{member.legacy_invoice_count || 0} old {member.legacy_invoice_count === 1 ? 'bill' : 'bills'}</span>
        </div>
      </div>
    </div>
  );
}

export default function DuplicateGroupList({ groups = [], loading, error, people, onReview, onRefresh, onExit, query = '', onClearQuery, totalGroups = 0 }) {
  const filtering = Boolean(query.trim());
  const summary = filtering
    ? `${groups.length} of ${totalGroups} candidate ${totalGroups === 1 ? 'group' : 'groups'} match “${query.trim()}”.`
    : `${groups.length ? `${groups.length} candidate ${groups.length === 1 ? 'group' : 'groups'}, ${people || 0} people.` : ''}`;

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7DCC6] px-4 py-3.5">
        <div>
          <button type="button" onClick={onExit} className="mb-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#7E6C5C] hover:text-[#5C0E1B]">
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            Back to all customers
          </button>
          <h2 className="font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">Review duplicates</h2>
          <p className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
            Nothing is merged until you choose a keeper and confirm. {summary}
          </p>
        </div>
        <button type="button" onClick={onRefresh} disabled={loading} className={BTN_SECONDARY}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Scan again
        </button>
      </div>

      {error ? (
        <EmptyState
          title="Could not load duplicate suggestions"
          body={error}
          icon="warning"
          tone="danger"
          actionLabel="Try again"
          onAction={onRefresh}
        />
      ) : loading && groups.length === 0 ? (
        <div className="space-y-2 p-3">
          {Array.from({ length: 2 }).map((_, index) => (
            <div key={index} className="rounded-[14px] border border-[#E7DCC6] bg-white p-3">
              <div className="h-4 w-44 animate-pulse rounded bg-[#F1E9D9]" />
              <div className="mt-2 h-3 w-64 animate-pulse rounded bg-[#F1E9D9]" />
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        filtering && totalGroups > 0 ? (
          <EmptyState
            title="No suggestions match this search"
            body={`None of the ${totalGroups} candidate groups mention “${query.trim()}”. The full review list is still there.`}
            icon="search"
            actionLabel="Clear search"
            onAction={onClearQuery}
          />
        ) : (
          <EmptyState
            title="No duplicate candidates"
            body="No pair has enough matching evidence to review. Siblings and same-surname neighbours are left alone."
            icon="users"
            actionLabel="Back to all customers"
            onAction={onExit}
          />
        )
      ) : (
        <div className={`space-y-2 p-3 ${loading ? 'opacity-60 transition-opacity duration-150' : ''}`}>
          {groups.map((group, index) => {
            const phones = (group.members || [])
              .map((member) => String(member.contact || '').replace(/\D/g, '').slice(-10))
              .filter(isValidPhone);
            const phoneConflict = new Set(phones).size > 1;
            return (
            <article key={group.members?.map((member) => member.id).join('-') || index} className="rounded-[14px] border border-[#E7DCC6] bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] ${
                      group.confidence === 'high'
                        ? 'border-[#DCC3C3] bg-[#F4E9E9] text-[#5C0E1B]'
                        : 'border-[#D9BC79] bg-[#FBF3E2] text-[#7A5A12]'
                    }`}>
                      {group.confidence || 'review'} confidence
                    </span>
                    {group.already_family && (
                      <span className="rounded-full border border-[#E7DCC6] bg-[#FBF8F1] px-2 py-0.5 text-[11px] font-semibold text-[#7E6C5C]">
                        Already a household
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 font-['Space_Grotesk'] text-[15px] font-semibold tracking-[-0.01em] text-[#1F1612]">
                    {group.members?.map((member) => member.name).join(' / ')}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(group.reasons || []).map((reason) => (
                      <span key={reason} className="rounded-full border border-[#E7DCC6] bg-[#FFFDF8] px-2 py-0.5 text-[11px] text-[#5B4A3E]">
                        {reasonLabel(reason)}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onReview(group)}
                  disabled={group.already_family}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-[#5C0E1B] px-3 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-[#7A1F2E] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  Review and merge
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(group.members || []).map((member) => <Member key={member.id} member={member} />)}
              </div>

              {group.already_family && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#7A5A12]">
                  <Users className="h-3 w-3" aria-hidden="true" />
                  These people already share a household. Use the Families page if the link is wrong.
                </div>
              )}
              {phoneConflict && !group.already_family && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#7E6C5C]">
                  <AlertTriangle className="h-3 w-3 text-[#B58A3A]" aria-hidden="true" />
                  Different phone numbers. Check both before confirming.
                </div>
              )}
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
