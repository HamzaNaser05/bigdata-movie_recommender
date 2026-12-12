const { parseIntParam } = require('../middleware/validate');

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
// Deep pages make MongoDB skip many documents; nobody pages this far in a UI.
const MAX_PAGE = 1000;

function parsePagination(query) {
  const page = parseIntParam(query.page, 'page', { min: 1, max: MAX_PAGE, defaultValue: 1 });
  const limit = parseIntParam(query.limit, 'limit', { min: 1, max: MAX_LIMIT, defaultValue: DEFAULT_LIMIT });
  return { page, limit, skip: (page - 1) * limit };
}

function paginationMeta({ page, limit }, total) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

module.exports = { parsePagination, paginationMeta, DEFAULT_LIMIT, MAX_LIMIT };
