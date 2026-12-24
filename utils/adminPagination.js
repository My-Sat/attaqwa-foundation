function listOptions(query = {}) {
  const integer = (value, fallback, max) => /^\d+$/.test(String(value))
    ? Math.min(max, Math.max(1, Number(value))) : fallback;
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';
  return {
    enabled: query.page !== undefined,
    page: integer(query.page, 1, 100000),
    limit: integer(query.limit, 20, 100),
    q,
    regex: q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null,
  };
}

function pageInfo(total, options) {
  const pages = Math.max(1, Math.ceil(total / options.limit));
  return { total, pages, page: Math.min(options.page, pages), limit: options.limit };
}

async function readPage(Model, query, filter, options) {
  if (!options.enabled) return { rows: await query };
  const pagination = pageInfo(await Model.countDocuments(filter), options);
  return { rows: await query.skip((pagination.page - 1) * pagination.limit).limit(pagination.limit), pagination };
}

module.exports = { listOptions, pageInfo, readPage };
