import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { get } from '../../utils/api';
import PiecesHuidSection from './PiecesHuidSection';
import { makeHuidSlot, slotFromHuidManagerEntry } from './stockBatchUtils';

jest.mock('../../utils/api', () => ({
  get: jest.fn(),
  getApiErrorMessage: jest.fn((error, fallback) => fallback),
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

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 240));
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