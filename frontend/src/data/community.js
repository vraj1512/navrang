/**
 * Religion and caste suggestions shared by every customer and family editor.
 *
 * Caste stays free text. These lists only give a head start, and the input
 * still accepts whatever a family calls itself. Suggestions lead with the
 * castes usually recorded under the selected religion, then keep the whole
 * list available, so switching religion never hides a value already in use.
 */

export const RELIGIONS = ['', 'Hindu', 'Muslim', 'Jain', 'Christian', 'Sikh', 'Buddhist', 'Parsi', 'Other'];

export const CASTES_BY_RELIGION = {
  Hindu: [
    'Patel', 'Patidar', 'Leuva Patel', 'Kadva Patel', 'Brahmin', 'Vania', 'Lohana',
    'Darbar', 'Rajput', 'Koli', 'Vaghela', 'Rathod', 'Solanki', 'Parmar', 'Chandela',
    'Mer', 'Soni', 'Suthar',
  ],
  Muslim: ['Momin', 'Sheikh', 'Saiyed'],
  Jain: ['Vora', 'Jain'],
  Other: ['Khoja'],
};

export const CASTE_SUGGESTIONS = [
  ...new Set([...Object.values(CASTES_BY_RELIGION).flat(), 'Other']),
];

// Religion-specific castes first, then everyone else. Unknown religions and a
// blank selection simply get the full list.
export function casteSuggestions(religion) {
  const preferred = CASTES_BY_RELIGION[religion] || [];
  return [...new Set([...preferred, ...CASTE_SUGGESTIONS])];
}