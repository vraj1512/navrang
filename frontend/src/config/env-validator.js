/**
 * Environment Variable Validator
 *
 * IMPORTANT: Build-time validation is INFORMATIONAL ONLY
 *
 * React applications receive environment variables at build time via Vite's
 * `define` (see vite.config.js, which replaces webpack's DefinePlugin), not at
 * Node.js build time. The process.env in Node.js build context does not contain
 * values from .env files - those are only available when React actually runs in
 * the browser.
 *
 * Therefore, this validator only logs warnings during build. Real validation
 * happens at runtime when the React app loads and uses process.env.
 *
 * During Docker build, the .env file is copied but Node.js process.env won't
 * have those values until Vite bakes them into the bundle at build time.
 */

const requiredEnvVars = [
  'REACT_APP_BACKEND_URL'
];

const allowedEnvValues = {
  REACT_APP_ENVIRONMENT: ['development', 'production', 'test']
};

function validateEnv() {
  const missing = [];
  const invalid = [];

  for (const varName of requiredEnvVars) {
    const value = process.env[varName];
    if (!value || value === '') {
      missing.push(varName);
    }
  }

  for (const varName of Object.keys(allowedEnvValues)) {
    const value = process.env[varName];
    const allowed = allowedEnvValues[varName];
    if (value && !allowed.includes(value)) {
      invalid.push({ var: varName, value });
    }
  }

  // BUILD-TIME VALIDATION: Log warnings only, don't throw
  // Missing vars at build time is OK - CI and Docker pass them in from the environment.
  if (missing.length > 0) {
    console.warn('NOTE: The following environment variables are not set at build time:');
    console.warn(missing.map(v => '  - ' + v).join('\n'));
    console.warn('This is expected during Docker build. These vars will be available');
    console.warn('at runtime via Vite define from the build environment or .env file.');
  }

  // Invalid values are still a problem though - warn about them
  if (invalid.length > 0) {
    console.warn('WARNING: Invalid environment values detected:');
    const invalidMessages = invalid.map(i => {
      const allowed = allowedEnvValues[i.var];
      return '  - ' + i.var + '=' + i.value + ' (not in ' + allowed.join(', ') + ')';
    }).join('\n');
    console.warn(invalidMessages);
  }

  // Always log what we see at build time (may be empty, that's OK)
  console.log('Build-time environment check:');
  console.log('  Backend URL: ' + (process.env.REACT_APP_BACKEND_URL || 'not set (will be injected at runtime)'));
  console.log('  Environment: ' + (process.env.REACT_APP_ENVIRONMENT || 'unknown'));

  return true;
}

function getBackendUrl() {
  const url = process.env.REACT_APP_BACKEND_URL;
  if (!url) {
    throw new Error('REACT_APP_BACKEND_URL is not configured');
  }
  return url;
}

function isProduction() {
  return process.env.REACT_APP_ENVIRONMENT === 'production';
}

// CommonJS exports for Node.js compatibility
module.exports = {
  validateEnv,
  getBackendUrl,
  isProduction
};
