import { buildRosterHtml, escapeHtml } from './roster';

const group = (code, reason, members) => ({ code, reason, members });

describe('escapeHtml', () => {
  it('neutralises every HTML metacharacter', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(`O'Brien & Sons "Jewellers"`)).toBe('O&#39;Brien &amp; Sons &quot;Jewellers&quot;');
    expect(escapeHtml(null)).toBe('');
  });
});

describe('buildRosterHtml', () => {
  const groups = [
    group('G-1', 'spouse', [
      { id: 'h', name: 'Ramesh Patel', contact: '9876543210', village: 'Junagadh' },
      { id: 'w', name: 'Savitriben Patel', father_name: 'W/o Ramesh Patel' },
    ]),
    group('P-2', 'single', [{ id: 's', name: 'Zara Shah' }]),
  ];
  const stats = { total: 3, people: 2, groups: 1, singletons: 1 };

  it('renders both sections with the group reason spelled out', () => {
    const html = buildRosterHtml({ groups, stats, title: 'Junagadh', generatedAt: new Date('2026-01-02T03:04:00') });
    expect(html).toContain('Household candidates');
    expect(html).toContain('Individuals');
    expect(html).toContain('Husband / wife');
    expect(html).toContain('G-1');
    expect(html).toContain('Ramesh Patel');
    expect(html).toContain('Junagadh');
    expect(html).toContain('@page { size: A4');
  });

  it('escapes customer data so a name cannot break the document', () => {
    const html = buildRosterHtml({
      groups: [group('G-1', 'spouse', [
        { id: 'a', name: '<script>alert(1)</script>' },
        { id: 'b', name: 'Safe Name' },
      ])],
      stats,
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('counts people correctly in the header', () => {
    const html = buildRosterHtml({ groups, stats });
    expect(html).toMatch(/3 customers/);
    expect(html).toMatch(/1 groups/);
    expect(html).toMatch(/1 to review/);
    expect(html).toMatch(/1 individuals/);
  });

  it('does not crash on an empty view', () => {
    const html = buildRosterHtml({ groups: [], stats: { total: 0 }, title: 'All customers' });
    expect(html).toContain('Customer roster');
    expect(html).not.toContain('Household candidates');
  });
});