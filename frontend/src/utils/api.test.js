import { getApiErrorMessage } from './api';

test('keeps FastAPI validation arrays out of React and toast content', () => {
  const error = {
    response: {
      status: 422,
      data: {
        detail: [{
          loc: ['body'],
          msg: 'Value error, Net weight must be greater than zero after deductions',
          type: 'value_error',
        }],
      },
    },
    sanitizedMessage: 'Invalid input. Please check the form fields and try again.',
  };

  const message = getApiErrorMessage(error, 'Save failed');

  expect(typeof message).toBe('string');
  expect(message).toBe('Invalid input. Please check the form fields and try again.');
});

test('uses a string API detail when it is safe to display', () => {
  expect(getApiErrorMessage({
    response: { data: { detail: 'That HUID is already assigned' } },
  }, 'Save failed')).toBe('That HUID is already assigned');
});
