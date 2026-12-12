// Small parsers for query and path parameters. They throw a 400 error on bad input.
const { badRequest } = require('./errorHandler');

function parseIntParam(raw, name, { min, max, defaultValue } = {}) {
  if (raw === undefined || raw === '') {
    if (defaultValue !== undefined) return defaultValue;
    throw badRequest(`${name} is required`);
  }
  if (Array.isArray(raw) || !/^-?\d+$/.test(String(raw))) {
    throw badRequest(`${name} must be an integer`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw badRequest(`${name} must be an integer`);
  if (min !== undefined && value < min) throw badRequest(`${name} must be >= ${min}`);
  if (max !== undefined && value > max) throw badRequest(`${name} must be <= ${max}`);
  return value;
}

function parseOptionalInt(raw, name, opts = {}) {
  if (raw === undefined || raw === '') return undefined;
  return parseIntParam(raw, name, opts);
}

function parseString(raw, name, { maxLength = 200 } = {}) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw badRequest(`${name} must be a single value`);
  const value = raw.trim();
  if (value === '') return undefined;
  if (value.length > maxLength) throw badRequest(`${name} is too long (max ${maxLength})`);
  return value;
}

function parseEnum(raw, name, allowed, defaultValue) {
  if (raw === undefined || raw === '') return defaultValue;
  if (typeof raw !== 'string' || !allowed.includes(raw)) {
    throw badRequest(`${name} must be one of: ${allowed.join(', ')}`);
  }
  return raw;
}

// MovieLens ids are positive Int32 values.
const parseMovieId = (raw) => parseIntParam(raw, 'id', { min: 1, max: 2147483647 });

module.exports = { parseIntParam, parseOptionalInt, parseString, parseEnum, parseMovieId };
