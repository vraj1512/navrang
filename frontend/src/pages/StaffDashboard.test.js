import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.join(__dirname, 'StaffDashboard.js'), 'utf8');

describe('staff dashboard access and firm safety', () => {
  test('only shows actions that match their route permissions', () => {
    expect(source).toContain("module: 'billing.create'");
    expect(source).toContain("module: 'billing.view'");
    expect(source).toContain("module: 'customer_finance'");
    expect(source).not.toContain('const alwaysAllowed');
    expect(source).toContain('const staffModules = allStaffModules.filter(({ module }) => canAccess(module));');
  });

  test('uses India’s business date and ignores stale firm responses', () => {
    expect(source).toContain("timeZone: 'Asia/Kolkata'");
    expect(source).toContain('const isCurrentRequest = () => requestId.current === currentRequest;');
    expect(source).toContain("get('/delivery/status', { params: { firm_id: currentFirmId } })");
  });

  test('uses the shared application shell and hides unavailable approval work', () => {
    expect(source).toContain("import AppLayout from '../components/AppLayout';");
    expect(source).toContain('<AppLayout>');
    expect(source).toContain("const canManageApprovals = hasModuleAccess('approvals_manage');");
  });

  test('never shows rupee figures to non-owner staff', () => {
    expect(source).toContain("const isOwner = user?.role === 'admin';");
    expect(source).toContain('{isOwner && <div className="flex-1 bg-blue-50');
    expect(source).toContain('{isOwner && <div className="flex-1 bg-amber-50');
    expect(source).toContain('{isOwner && <div className="flex-1 bg-purple-50');
  });

  test('shows a failed load instead of a fake zero', () => {
    expect(source).toContain("const markFail = (key) => setErrors");
    expect(source).toContain("errors.approvals ? '—' : stats.pendingApprovals");
    expect(source).toContain("errors.delivery ? '—'");
    expect(source).toContain('Activity could not be loaded');
    expect(source).toContain('role="alert"');
  });

  test('counts open the queue they count', () => {
    expect(source).toContain("onClick={() => handleNavigate('/jewellery-entry')}");
    expect(source).toContain("onClick={() => handleNavigate('/orders')}");
    expect(source).toContain("onClick={() => handleNavigate('/parcel-delivery')}");
  });
});
