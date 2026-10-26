import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { SUGGESTED_TAGS, tagTitle, validateTag } from '../lib/tags';

export default function TagEditor({ tags = [], onAdd, onRemove, busy }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const availableSuggestions = SUGGESTED_TAGS.filter((tag) => !tags.includes(tag));

  const submit = (raw) => {
    const result = validateTag(raw);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (tags.includes(result.tag)) {
      setError('That tag is already on this customer');
      return;
    }
    setError('');
    setValue('');
    onAdd(result.tag);
  };

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {tags.length === 0 ? (
          <span className="text-[11px] text-[#7E6C5C]">No manual tags on this profile.</span>
        ) : tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full border border-[#E7DCC6] bg-[#FBF8F1] py-0.5 pl-2 pr-1 text-[11px] font-semibold text-[#5B4A3E]"
          >
            {tagTitle(tag)}
            <button
              type="button"
              onClick={() => onRemove(tag)}
              disabled={busy}
              aria-label={`Remove tag ${tag}`}
              className="grid h-4 w-4 place-items-center rounded-full text-[#7E6C5C] transition-colors hover:bg-[#F0E8D6] hover:text-[#8A1414] disabled:opacity-40"
            >
              <X className="h-2.5 w-2.5" aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>

      <div className="mt-2 flex gap-1.5">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Add a manual tag</span>
          <input
            value={value}
            onChange={(event) => { setValue(event.target.value); setError(''); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submit(value);
              }
            }}
            placeholder="Add a tag"
            maxLength={24}
            className="h-8 w-full rounded-lg border border-[#E0D4BF] bg-[#FFFDF8] px-2.5 text-[11px] text-[#1F1612] placeholder:text-[#7E6C5C] focus:border-[#B58A3A] focus:outline-none focus:ring-2 focus:ring-[#B58A3A]/25"
          />
        </label>
        <button
          type="button"
          onClick={() => submit(value)}
          disabled={busy || !value.trim()}
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#5C0E1B] px-2.5 text-[11px] font-semibold text-[#FFFDF8] transition-colors hover:bg-[#7A1F2E] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-3 w-3" aria-hidden="true" />
          Add
        </button>
      </div>
      {error && <div className="mt-1 text-[11px] font-medium text-[#8A1414]">{error}</div>}

      {availableSuggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {availableSuggestions.slice(0, 5).map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => submit(tag)}
              disabled={busy}
              className="rounded-full border border-[#E7DCC6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#7E6C5C] transition-colors hover:border-[#B58A3A] hover:text-[#5C0E1B] disabled:opacity-40"
            >
              + {tagTitle(tag)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
