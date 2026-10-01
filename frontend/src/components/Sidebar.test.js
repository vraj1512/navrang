import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'Sidebar.js'), 'utf8');

describe('workflow sidebar configuration', () => {
  test('uses the approved workflow order without linking legacy dashboards', () => {
    const labels = [
      'Dashboard',
      'Billing',
      'Orders',
      'Customers & Credit',
      'Stock & Inventory',
      'Suppliers & Accounts',
      'Reports',
      'Operations',
      'Admin & System',
    ];
    let previous = -1;
    labels.forEach(label => {
      const position = source.indexOf(`label: '${label}'`);
      expect(position).toBeGreaterThan(previous);
      previous = position;
    });
    expect(source).not.toContain("path: '/dashboard'");
  });

  test('matches action-level billing route permissions', () => {
    expect(source).toContain("path: '/pos', module: 'billing.create'");
    expect(source).toContain("path: '/invoices', module: 'billing.view'");
    expect(source).toContain("path: '/gst-queue', module: 'billing.manage_estimates'");
  });

  test('does not expose protected tools through weaker sidebar gates', () => {
    expect(source).toContain("path: '/supplier-master', module: 'suppliers'");
    expect(source).toContain("path: '/supplier-returns', module: 'settlements'");
    expect(source).toContain("path: '/parcel-delivery', roles: ['admin', 'staff']");
    expect(source).toContain("path: '/trash', adminOnly: true");
  });
});
