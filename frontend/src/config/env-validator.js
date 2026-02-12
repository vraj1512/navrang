/**
 * Environment Variable Validator
 *
 * SECURITY FIX: Validates required environment variables at build/start time
 * Prevents runtime crashes due to missing configuration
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

  if (missing.length > 0) {
    console.error('CRITICAL: Missing required environment variables:');
    console.error(missing.map(v => '  - ' + v).join('\n'));
    throw new Error('Missing required environment variables: ' + missing.join(', '));
  }

  if (invalid.length > 0) {
    console.error('CRITICAL: Invalid environment values:');
    const invalidMessages = invalid.map(i => '  - ' + i.var + '=' + i.value + ' (not in ' + allowed.join(', ') + ')').join('\n');
    console.error(invalidMessages);
    throw new Error('Invalid environment values: ' + invalid.map(i => i.var).join(', '));
  }

  console.log('Environment validation passed');
  console.log('Backend URL: ' + (process.env.REACT_APP_BACKEND_URL || 'not set'));
  console.log('Environment: ' + (process.env.REACT_APP_ENVIRONMENT || 'unknown'));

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
