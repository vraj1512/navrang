import {
  groupHouseholds,
  nameKey,
  normalizePhone,
  parseRelation,
  REASON_LABEL,
} from './households';

const person = (id, name, extra = {}) => ({ id, name, ...extra });

describe('normalizePhone', () => {
  it('keeps only usable Indian mobiles', () => {
    expect(normalizePhone('9876543210')).toBe('9876543210');
    expect(normalizePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalizePhone('09876543210')).toBe('9876543210');
    expect(normalizePhone('1234567890')).toBe('');
    expect(normalizePhone('98765')).toBe('');
    expect(normalizePhone(null)).toBe('');
  });
});

describe('parseRelation', () => {
  it('reads the Munim relation prefix', () => {
    expect(parseRelation('W/o Ramesh Patel')).toEqual({ code: 'W/o', name: 'ramesh patel' });
    expect(parseRelation('S/o Suresh')).toEqual({ code: 'S/o', name: 'suresh' });
    expect(parseRelation('H/o Meena')).toEqual({ code: 'H/o', name: 'meena' });
  });

  it('does not mistake a plain name for a relation', () => {
    // "Suresh" must not lose its S to the S/o prefix.
    expect(parseRelation('Suresh')).toEqual({ code: '', name: 'suresh' });
    expect(parseRelation('')).toEqual({ code: '', name: '' });
  });
});

describe('nameKey', () => {
  it('drops middle names and honorific suffixes', () => {
    expect(nameKey('Ramesh Patel')).toBe('ramesh patel');
    expect(nameKey('Ramesh B Patel')).toBe('ramesh patel');
    expect(nameKey('Rameshbhai Patel')).toBe('ramesh patel');
    expect(nameKey('Mr Ramesh Patel')).toBe('ramesh patel');
  });
});

describe('groupHouseholds', () => {
  it('keeps an already linked family together, even past the suggestion cap', () => {
    const members = Array.from({ length: 8 }, (_, i) => person(`id${i}`, `Member ${i} Patel`, { family_id: 'F1' }));
    const { groups, stats } = groupHouseholds(members);
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe('linked');
    expect(groups[0].code).toBe('L-1');
    expect(groups[0].members).toHaveLength(8);
    expect(stats.groups).toBe(1);
    expect(stats.singletons).toBe(0);
  });

  it('groups a shared phone number', () => {
    const { groups } = groupHouseholds([
      person('a', 'Kishan Patel', { contact: '9876543210' }),
      person('b', 'Nita Patel', { contact: '+91 98765 43210' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe('phone');
    expect(groups[0].members.map((m) => m.id).sort()).toEqual(['a', 'b']);
  });

  it('pairs a wife with the husband named in W/o', () => {
    const { groups } = groupHouseholds([
      person('h', 'Ramesh Patel'),
      person('w', 'Savitriben Patel', { father_name: 'W/o Ramesh Patel' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].reason).toBe('spouse');
    expect(groups[0].members.map((m) => m.id).sort()).toEqual(['h', 'w']);
  });

  it('pairs a husband with the wife named in H/o', () => {
    const { groups } = groupHouseholds([
      person('w', 'Meena Patel'),
      person('h', 'Bharat Patel', { father_name: 'H/o Meena Patel' }),
    ]);
    expect(groups[0].reason).toBe('spouse');
  });

  it('refuses to guess when two people share the spouse name', () => {
    const { groups } = groupHouseholds([
      person('h1', 'Ramesh Patel'),
      person('h2', 'Ramesh Patel'),
      person('w', 'Savitriben Patel', { father_name: 'W/o Ramesh Patel' }),
    ]);
    expect(groups.some((group) => group.reason === 'spouse')).toBe(false);
  });

  it('never puts one person in two groups', () => {
    const { groups } = groupHouseholds([
      person('a', 'Ramesh Patel', { family_id: 'F1', contact: '9876543210' }),
      person('b', 'Savitri Patel', { family_id: 'F1', contact: '9876543210' }),
      person('c', 'Kishan Patel', { contact: '9876543210' }),
    ]);
    const seen = groups.flatMap((group) => group.members.map((member) => member.id));
    expect(seen.sort()).toEqual(['a', 'b', 'c']);
    expect(new Set(seen).size).toBe(seen.length);
    // b and c share a phone, but b is already claimed by the family.
    const phoneGroup = groups.find((group) => group.reason === 'phone');
    expect(phoneGroup).toBeUndefined();
  });

  it('groups siblings under the same father and surname', () => {
    const { groups } = groupHouseholds([
      person('a', 'Kiran Patel', { father_name: 'S/o Suresh Patel' }),
      person('b', 'Nirav Patel', { father_name: 'S/o Suresh Patel' }),
    ]);
    expect(groups[0].reason).toBe('father');
  });

  it('leaves everyone else as an individual with a stable code', () => {
    const { groups, stats } = groupHouseholds([
      person('a', 'Zara Shah'),
      person('b', 'Amit Vora'),
    ]);
    expect(groups.map((group) => group.reason)).toEqual(['single', 'single']);
    expect(groups.map((group) => group.members[0].name)).toEqual(['Amit Vora', 'Zara Shah']);
    expect(groups.every((group) => group.code.startsWith('P-'))).toBe(true);
    expect(stats).toEqual({ total: 2, people: 0, groups: 0, singletons: 2 });
  });

  it('tolerates empty input', () => {
    expect(groupHouseholds(undefined)).toEqual({
      groups: [],
      stats: { total: 0, people: 0, groups: 0, singletons: 0 },
    });
  });

  it('has a label for every reason it can emit', () => {
    const reasons = ['linked', 'phone', 'spouse', 'father', 'address', 'single'];
    reasons.forEach((reason) => expect(REASON_LABEL[reason]).toBeTruthy());
  });
});