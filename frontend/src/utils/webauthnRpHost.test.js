// The ESM-only @simplewebauthn/browser bundle can't load under CRA jest;
// the RP-host guard is pure, so stub the browser dependency.
jest.mock('@simplewebauthn/browser', () => ({
  startRegistration: jest.fn(),
  startAuthentication: jest.fn(),
  browserSupportsWebAuthn: () => true,
}));

import { isWebAuthnRpHost } from './webauthn';

describe('isWebAuthnRpHost (passkeys only where the RP ID is valid)', () => {
  test.each([
    ['nj.zexus.co', true],
    ['www.nj.zexus.co', true],
    ['api.nj.zexus.co', true],
    ['NJ.ZEXUS.CO', true],
    ['localhost', true],
    ['127.0.0.1', true],
    // trade.zexus.co is a SIBLING of the RP ID, not a subdomain: WebAuthn
    // would reject every assertion, so the UI must not offer passkeys here.
    ['trade.zexus.co', false],
    ['zexus.co', false],
    ['evilnj.zexus.co', false],
    ['nj.zexus.co.evil.com', false],
    ['', false],
    [null, false],
  ])('%s => %s', (host, expected) => {
    expect(isWebAuthnRpHost(host)).toBe(expected);
  });
});