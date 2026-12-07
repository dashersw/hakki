function describe (value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/**
 * Normalises a single identifier (user id, role, resource or permission) to a string.
 * Anything that is not a string, a finite number, a bigint or an ObjectId is rejected,
 * so that objects such as `{ $ne: null }` can never reach a MongoDB query.
 */
function toId (value, name) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'bigint') return String(value)
  if (value && typeof value === 'object' && typeof value.toHexString === 'function') return value.toHexString()

  throw new TypeError(`hakki: ${name} must be a string or a number, got ${describe(value)}`)
}

function toList (value, name) {
  const list = Array.isArray(value) ? value : [value]
  return [...new Set(list.map(v => toId(v, name)))]
}

/**
 * Matches a resource against a wildcard pattern where every `*` stands for one or more
 * characters. Every other character is literal. Walks both strings without allocating,
 * in O(pattern * resource) time at worst, and never backtracks exponentially.
 */
function wildcardMatch (pattern, resource) {
  let p = 0
  let s = 0
  let starP = -1
  let starS = 0

  while (s < resource.length) {
    if (pattern[p] === '*') {
      // the star takes one character now and can grow on backtracking
      starP = p++
      starS = ++s
    } else if (p < pattern.length && pattern[p] === resource[s]) {
      p++
      s++
    } else if (starP !== -1) {
      p = starP + 1
      s = ++starS
    } else {
      return false
    }
  }

  return p === pattern.length
}

module.exports = { toId, toList, wildcardMatch }
