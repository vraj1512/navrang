import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { get, post } from '../../utils/api';
import PiecesHuidSection from './PiecesHuidSection';
import { makeHuidSlot, slotFromHuidManagerEntry } from './stockBatchUtils';

jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  post: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => fallback),
}));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn(), message: jest.fn() },
}));

const FULL_ENTRY = {
  id: 'entry-one',
  huid: '5C4BZ2',
  purity: '916',
  weight_grams: 2.673,
  category: 'SET EARINGS',
  centre: 'VAB',
  issue_date: '2024-12-16',
};

function groupsPayload(entries) {
  return {
    data: {
      groups: [{
        key: '["set earings","916","VAB"]',
        category: 'SET EARINGS',
        purity: '916',
        centre: 'VAB',
        count: entries.length,
        min_weight: 2.673,
        max_weight: 2.673,
        entries,
      }],
      total: entries.length,
      total_groups: 1,
      total_pages: 1,
    },
  };
}

async function settle(ms = 240) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe('PiecesHuidSection HUID Manager import', () => {
  let container;
  let root;

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove());
  });

  test('import copies every HUID Manager detail into the piece', async () => {
    get.mockResolvedValue(groupsPayload([FULL_ENTRY]));
    const onChange = jest.fn();
    const huids = [makeHuidSlot(), makeHuidSlot(), makeHuidSlot()];

    await act(async () => {
      root.render(
        <PiecesHuidSection
          pieceCount={3}
          huids={huids}
          category="SET EARINGS"
          itemName="Set"
          grossWeightGrams={8.019}
          purity="916"
          enableHuidManagerImport
          huidManagerEntryIdsInUse={[]}
          onChange={onChange}
        />,
      );
    });

    const openButtons = [...document.body.querySelectorAll('button')]
      .filter((b) => b.textContent.includes('Find in HUID Manager'));
    expect(openButtons.length).toBe(3);

    await act(async () => { openButtons[0].click(); });
    await settle();

    const entryButton = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('5C4BZ2'));
    expect(entryButton).toBeTruthy();

    await act(async () => { entryButton.click(); });

    expect(onChange).toHaveBeenCalled();
    const patch = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    const slot = patch.huids[0];

    // Every detail the HUID Manager holds must land on the piece.
    expect(slot.huid).toBe('5C4BZ2');
    expect(Number(slot.weight_grams)).toBeCloseTo(2.673, 3);
    expect(slot.issue_date).toBe('2024-12-16');
    expect(slot.centre).toBe('VAB');
    expect(slot.category).toBe('SET EARINGS');
    expect(slot._huid_manager_entry_id).toBe('entry-one');
    // Pieces 2 and 3 must be untouched.
    expect(patch.huids[1].huid).toBe('');
    expect(patch.huids[2].huid).toBe('');
  });

  test('purity is locked to the stock item so an unclaimable HUID cannot be chosen', async () => {
    get.mockResolvedValue(groupsPayload([FULL_ENTRY]));

    await act(async () => {
      root.render(
        <PiecesHuidSection
          pieceCount={1}
          huids={[makeHuidSlot()]}
          category="SET EARINGS"
          itemName="Set"
          grossWeightGrams={2.673}
          purity="916"
          enableHuidManagerImport
          huidManagerEntryIdsInUse={[]}
          onChange={jest.fn()}
        />,
      );
    });

    const openButton = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('Find in HUID Manager'));
    await act(async () => { openButton.click(); });
    await settle();

    // The query must always carry the item's purity...
    expect(get).toHaveBeenCalledWith('/huid-entries/groups', expect.objectContaining({
      params: expect.objectContaining({ purity: '916' }),
    }));

    // ...and every purity chip except the locked one must be disabled.
    const purityChips = [...document.body.querySelectorAll('button')]
      .filter((b) => /22K|20K|18K/.test(b.textContent));
    expect(purityChips.length).toBe(3);
    purityChips.forEach((chip) => expect(chip.disabled).toBe(true));
    expect(document.body.textContent).toContain('Only 916 HUIDs are shown');
  });

  test('an already imported HUID is disabled for the other pieces', async () => {
    get.mockResolvedValue(groupsPayload([FULL_ENTRY]));
    const onChange = jest.fn();
    const imported = slotFromHuidManagerEntry(FULL_ENTRY);
    const huids = [imported, makeHuidSlot(), makeHuidSlot()];
    // This is what the parent must pass for the guard to work.
    const inUse = [imported._huid_manager_entry_id];

    await act(async () => {
      root.render(
        <PiecesHuidSection
          pieceCount={3}
          huids={huids}
          category="SET EARINGS"
          itemName="Set"
          grossWeightGrams={8.019}
          purity="916"
          enableHuidManagerImport
          huidManagerEntryIdsInUse={inUse}
          onChange={onChange}
        />,
      );
    });

    const openButtons = [...document.body.querySelectorAll('button')]
      .filter((b) => b.textContent.includes('Find in HUID Manager'));
    // Piece 1 is imported, so its button says "Change HUID Manager import".
    const changeButtons = [...document.body.querySelectorAll('button')]
      .filter((b) => b.textContent.includes('Change HUID Manager import'));
    expect(changeButtons.length).toBe(1);

    // Open the picker for piece 2 (the second "Find" button).
    await act(async () => { openButtons[0].click(); });
    await settle();

    const entryButton = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('5C4BZ2'));
    expect(entryButton).toBeTruthy();
    expect(entryButton.disabled).toBe(true);
    expect(document.body.textContent).toContain('Already selected in this batch');
  });

  test('without the in-use list the entry stays selectable (regression guard)', async () => {
    get.mockResolvedValue(groupsPayload([FULL_ENTRY]));
    const imported = slotFromHuidManagerEntry(FULL_ENTRY);

    await act(async () => {
      root.render(
        <PiecesHuidSection
          pieceCount={3}
          huids={[imported, makeHuidSlot(), makeHuidSlot()]}
          category="SET EARINGS"
          itemName="Set"
          grossWeightGrams={8.019}
          purity="916"
          enableHuidManagerImport
          onChange={jest.fn()}
        />,
      );
    });

    const openButtons = [...document.body.querySelectorAll('button')]
      .filter((b) => b.textContent.includes('Find in HUID Manager'));
    await act(async () => { openButtons[0].click(); });
    await settle();

    const entryButton = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('5C4BZ2'));
    // Documents today's bug: with no in-use list the same HUID is offered again.
    expect(entryButton.disabled).toBe(false);
  });
});
describe('PiecesHuidSection BIS auto-check', () => {
  let container;
  let root;

  const BIS_RECORD = {
    touch: '916',
    purity_raw: '22K916',
    product: 'Ladies Ring',
    weight_grams: 4.125,
    hallmark_date: '2025-03-14',
    centre: 'VAB',
  };

  function checkResponse(code, overrides = {}) {
    return {
      data: {
        results: {
          [code]: {
            ok: true,
            found: true,
            alert: false,
            bis_status: 'Active',
            has_images: true,
            mismatches: [],
            checked_at: '2026-11-22T09:00:00',
            bis: BIS_RECORD,
            ...overrides,
          },
        },
      },
    };
  }

  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    get.mockReset();
    post.mockReset();
    get.mockResolvedValue({ data: { groups: [], total: 0 } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[role="dialog"]').forEach((dialog) => dialog.remove());
  });

  function renderSection(props) {
    return act(async () => {
      root.render(
        <PiecesHuidSection
          pieceCount={1}
          category="RING"
          itemName="Ring"
          grossWeightGrams={4.125}
          purity="916"
          {...props}
        />,
      );
    });
  }

  // Mirrors the real parents: onChange patches flow back into huids.
  function ControlledSection({ initialHuids, onChangeSpy, ...rest }) {
    const [huids, setHuids] = useState(initialHuids);
    return (
      <PiecesHuidSection
        pieceCount={1}
        category="RING"
        itemName="Ring"
        grossWeightGrams={4.125}
        purity="916"
        huids={huids}
        onChange={(patch) => {
          onChangeSpy?.(patch);
          if (patch.huids) setHuids(patch.huids);
        }}
        {...rest}
      />
    );
  }

  function renderControlled(props) {
    return act(async () => {
      root.render(<ControlledSection {...props} />);
    });
  }

  test('a full 6-char HUID auto-fetches BIS and autofills the slot', async () => {
    post.mockResolvedValue(checkResponse('ABC123'));
    const onChange = jest.fn();
    const onBisVerified = jest.fn();

    await renderControlled({
      initialHuids: [makeHuidSlot({ huid: 'ABC123', centre: 'SHREEJI' })],
      onChangeSpy: onChange,
      onBisVerified,
    });
    // Short debounce: no immediate fetch, one after ~400ms.
    expect(post).not.toHaveBeenCalled();
    await settle(600);

    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/huid-entries/stock-entry/check');
    expect(body.pieces[0]).toMatchObject({ huid: 'ABC123', purity: '916' });

    const patch = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    const slot = patch.huids[0];
    expect(slot.weight_grams).toBe('4.125');
    expect(slot._weight_auto).toBe(false);
    expect(slot.issue_date).toBe('2025-03-14');
    expect(slot.centre).toBe('VAB');
    expect(slot.category).toBe('LADIES RING');
    expect(slot._category_auto).toBe(false);
    expect(slot._bis).toMatchObject({ huid: 'ABC123', found: true, alert: false });
    expect(slot._bis.summary).toMatchObject({ product: 'Ladies Ring', purity_raw: '22K916', weight_grams: 4.125 });

    expect(onBisVerified).toHaveBeenCalledTimes(1);
    expect(onBisVerified.mock.calls[0][0]).toBe(0);
    expect(onBisVerified.mock.calls[0][1]).toMatchObject({ touch: '916' });
    expect(document.body.textContent).toContain('BIS verified');
  });

  test('autofill does not re-trigger a fetch and restored drafts stay quiet', async () => {
    post.mockResolvedValue(checkResponse('ABC123'));
    let huids = [makeHuidSlot({ huid: 'ABC123' })];
    const onChange = jest.fn((patch) => {
      if (patch.huids) huids = patch.huids;
    });
    const props = { category: 'RING', itemName: 'Ring', grossWeightGrams: 4.125, purity: '916', onChange };

    await act(async () => {
      root.render(<PiecesHuidSection pieceCount={1} huids={huids} {...props} />);
    });
    await settle(600);
    expect(post).toHaveBeenCalledTimes(1);

    // Feed the autofilled slots back like the parents do.
    await act(async () => {
      root.render(<PiecesHuidSection pieceCount={1} huids={huids} {...props} />);
    });
    await settle(600);
    expect(post).toHaveBeenCalledTimes(1);

    // Fresh mount with the persisted _bis (draft restore) must not refetch.
    act(() => root.unmount());
    root = createRoot(container);
    await act(async () => {
      root.render(<PiecesHuidSection pieceCount={1} huids={huids} {...props} />);
    });
    await settle(600);
    expect(post).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('BIS verified');
  });

  test('a short HUID never fetches', async () => {
    post.mockResolvedValue(checkResponse('ABC12'));
    await renderSection({
      huids: [makeHuidSlot({ huid: 'ABC12' })],
      onChange: jest.fn(),
    });
    await settle(600);
    expect(post).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Verify BIS');
  });

  test('not-found warns without clearing fields and keeps editing open', async () => {
    post.mockResolvedValue(checkResponse('ABC123', { found: false, bis: null, bis_status: '' }));
    const onChange = jest.fn();
    const onBisVerified = jest.fn();
    const start = makeHuidSlot({ huid: 'ABC123', weight_grams: '2.5', category: 'RING' });

    await renderControlled({ initialHuids: [start], onChangeSpy: onChange, onBisVerified });
    await settle(600);

    expect(post).toHaveBeenCalledTimes(1);
    const patch = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    const slot = patch.huids[0];
    expect(slot.weight_grams).toBe('2.5');
    expect(slot.category).toBe('RING');
    expect(slot._bis.found).toBe(false);
    expect(onBisVerified).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('BIS has no record of ABC123');
    expect(document.body.textContent).toContain('Fresh codes can take a few days to appear in BIS');
    // Warn-only: fields stay editable.
    const inputs = [...container.querySelectorAll('input')];
    expect(inputs.every((input) => !input.disabled)).toBe(true);
  });

  test('manager-imported slots never auto-fetch', async () => {
    const imported = slotFromHuidManagerEntry(FULL_ENTRY);
    await renderSection({
      huids: [imported],
      enableHuidManagerImport: true,
      onChange: jest.fn(),
    });
    await settle(600);
    expect(post).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('HUID Manager');
  });

  test('manual badge recheck forces a fresh BIS lookup', async () => {
    post.mockResolvedValue(checkResponse('ABC123'));
    let huids = [makeHuidSlot({ huid: 'ABC123' })];
    const onChange = jest.fn((patch) => {
      if (patch.huids) huids = patch.huids;
    });
    const props = { category: 'RING', itemName: 'Ring', grossWeightGrams: 4.125, purity: '916', onChange };

    await act(async () => {
      root.render(<PiecesHuidSection pieceCount={1} huids={huids} {...props} />);
    });
    await settle(600);
    await act(async () => {
      root.render(<PiecesHuidSection pieceCount={1} huids={huids} {...props} />);
    });
    expect(post).toHaveBeenCalledTimes(1);

    const badge = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('BIS ✓'));
    expect(badge).toBeTruthy();
    await act(async () => { badge.click(); });
    await settle(100);

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][2]).toMatchObject({ params: { force: true } });
  });

  test('BIS alert (Sold) shows a warning without blocking the slot', async () => {
    post.mockResolvedValue(checkResponse('ABC123', { alert: true, bis_status: 'Sold' }));
    await renderControlled({ initialHuids: [makeHuidSlot({ huid: 'ABC123' })], onChangeSpy: jest.fn() });
    await settle(600);

    expect(document.body.textContent).toContain('BIS: Sold');
    expect(document.body.textContent).toContain('Double-check it before adding it to stock');
    const inputs = [...container.querySelectorAll('input')];
    expect(inputs.every((input) => !input.disabled)).toBe(true);
  });

  test('BIS fields that are missing or OTHER never overwrite local values', async () => {
    post.mockResolvedValue(checkResponse('ABC123', {
      bis: { touch: '916', purity_raw: '22K916', product: '', weight_grams: null, hallmark_date: null, centre: 'OTHER' },
    }));
    const onChange = jest.fn();
    const start = makeHuidSlot({
      huid: 'ABC123', weight_grams: '2.5', _weight_auto: false,
      issue_date: '2025-01-01', centre: 'SHREEJI', category: 'BANGLES', _category_auto: false,
    });
    await renderControlled({ initialHuids: [start], onChangeSpy: onChange });
    await settle(600);

    const patch = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    const slot = patch.huids[0];
    expect(slot.weight_grams).toBe('2.5');
    expect(slot.issue_date).toBe('2025-01-01');
    expect(slot.centre).toBe('SHREEJI');
    expect(slot.category).toBe('BANGLES');
    expect(slot._bis.found).toBe(true);
  });

  test('Details icon opens the stored BIS record without a new BIS check', async () => {
    post.mockResolvedValue(checkResponse('ABC123'));
    await renderControlled({ initialHuids: [makeHuidSlot({ huid: 'ABC123' })] });
    await settle(600);
    expect(post).toHaveBeenCalledTimes(1);

    get.mockImplementation((url, config) => {
      if (url === '/huid-entries/stock-entry/verifications') {
        expect(config.params.huids).toBe('ABC123');
        return Promise.resolve({ data: { verifications: { ABC123: {
          found: true, alert: false, bis_status: 'Active', has_images: false,
          mismatches: [], checked_at: '2026-11-22T09:00:00', cached: true,
          bis: { ...BIS_RECORD, jeweller_name: 'NAVRANG JEWELLERS', jeweller_regno: 'HM/C-9160098724', job_no: 'J-77' },
        } } } });
      }
      return Promise.resolve({ data: { groups: [], total: 0 } });
    });

    const detailsButton = [...container.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === 'View BIS details for ABC123');
    expect(detailsButton).toBeTruthy();
    await act(async () => { detailsButton.click(); });
    await settle(100);

    // Stored copy shown; no extra stock-entry check POST fired.
    expect(post).toHaveBeenCalledTimes(1);
    const dialogText = [...document.body.querySelectorAll('[role="dialog"]')].map((d) => d.textContent).join(' ');
    expect(dialogText).toContain('NAVRANG JEWELLERS');
    expect(dialogText).toContain('J-77');
    expect(dialogText).toContain('22K916');
  });

  test('Details modal recheck uses the stock-entry endpoint and applies results', async () => {
    post.mockResolvedValue(checkResponse('ABC123'));
    const onChange = jest.fn();
    await renderControlled({ initialHuids: [makeHuidSlot({ huid: 'ABC123' })], onChangeSpy: onChange });
    await settle(600);
    expect(post).toHaveBeenCalledTimes(1);

    get.mockImplementation((url) => {
      if (url === '/huid-entries/stock-entry/verifications') {
        return Promise.resolve({ data: { verifications: {} } });
      }
      return Promise.resolve({ data: { groups: [], total: 0 } });
    });
    const detailsButton = [...container.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-label') === 'View BIS details for ABC123');
    await act(async () => { detailsButton.click(); });
    await settle(100);
    // No stored copy: modal ran a live check through the stock endpoint.
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][0]).toBe('/huid-entries/stock-entry/check');

    const recheck = [...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.includes('Recheck with BIS now'));
    expect(recheck).toBeTruthy();
    await act(async () => { recheck.click(); });
    await settle(100);

    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][0]).toBe('/huid-entries/stock-entry/check');
    expect(post.mock.calls[2][2]).toMatchObject({ params: { force: true } });
    const patch = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(patch.huids[0]._bis.found).toBe(true);
    expect(patch.huids[0].weight_grams).toBe('4.125');
  });

  test('manager-imported slots offer Details but no badge', async () => {
    const imported = slotFromHuidManagerEntry(FULL_ENTRY);
    await renderSection({
      huids: [imported],
      enableHuidManagerImport: true,
      onChange: jest.fn(),
    });
    await settle(600);
    expect(post).not.toHaveBeenCalled();
    const detailsButton = [...container.querySelectorAll('button')]
      .find((b) => (b.getAttribute('aria-label') || '').startsWith('View BIS details for'));
    expect(detailsButton).toBeTruthy();
    expect([...container.querySelectorAll('button')].some((b) => b.textContent.includes('Verify BIS'))).toBe(false);
  });
});
