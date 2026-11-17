import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { post } from '../../utils/api';
import InvoiceSplitModal from './InvoiceSplitModal';


jest.mock('../../utils/api', () => ({ post: jest.fn() }));
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}), { virtual: true });


describe('InvoiceSplitModal', () => {
  let container;
  let root;
  let confirmSpy;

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
    confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
    post.mockResolvedValue({
      data: {
        source_invoice: { invoice_number: '82' },
        new_invoice: { invoice_number: '83' },
      },
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    confirmSpy.mockRestore();
    post.mockReset();
  });

  test('auto-balances rounded payment capacity and submits the safe allocation', async () => {
    const invoice = {
      id: 'invoice-82',
      invoice_number: '82',
      status: 'Finalized',
      firm_id: 'IE1',
      updated_at: '2026-08-11T10:00:00+05:30',
      grand_total: 201,
      discount_amount: 0,
      advance_amount: 0,
      payments: [{ method: 'Cash', amount: 201 }],
      items: [
        { description: 'Item 1', purity: '22K', gross_weight: 1, less_weight: 0, net_weight: 1, metal_rate: 100.4, making_charge_type: 'Fixed', making_charge_rate: 0 },
        { description: 'Item 2', purity: '22K', gross_weight: 1, less_weight: 0, net_weight: 1, metal_rate: 100.4, making_charge_type: 'Fixed', making_charge_rate: 0 },
      ],
    };

    await act(async () => {
      root.render(<InvoiceSplitModal invoice={invoice} onClose={jest.fn()} onSplit={jest.fn()} />);
      await Promise.resolve();
    });

    // Modal renders through a portal into document.body, so the split sheet
    // is a sibling of `container`, not a child.
    const dialog = document.querySelector('[role="dialog"]');
    const itemCheckboxes = dialog.querySelectorAll('input[type="checkbox"]');
    await act(async () => {
      itemCheckboxes[1].click();
      await Promise.resolve();
    });

    const moneyInputs = dialog.querySelectorAll('input[type="number"]');
    expect(moneyInputs[2].value).toBe('100.00');
    expect(dialog.textContent).not.toContain('Overpaid');

    const submit = Array.from(dialog.querySelectorAll('button'))
      .find(button => button.textContent.includes('Create split invoice'));
    await act(async () => {
      submit.click();
      await Promise.resolve();
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe('/invoices/invoice-82/split');
    expect(post.mock.calls[0][1]).toEqual(expect.objectContaining({
      expected_updated_at: invoice.updated_at,
      item_indexes: [1],
      new_invoice_advance_amount: 0,
      payment_allocations: [{ payment_index: 0, amount: 100 }],
    }));
  });
});
