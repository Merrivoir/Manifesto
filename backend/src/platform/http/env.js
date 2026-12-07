function validateEnv(application, names, { strict = process.env.NODE_ENV === 'production' } = {}) {
  const missing = names.filter(name => !process.env[name]);
  if (missing.length && strict) {
    throw new Error(`${application} is missing required environment variables: ${missing.join(', ')}`);
  }
  if (missing.length) {
    console.warn(`[${application}] missing optional development configuration: ${missing.join(', ')}`);
  }
  return { application, missing };
}

module.exports = { validateEnv };
