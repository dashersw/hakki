const _ = require('lodash')

/**
 * A tiny filter matcher for the in-memory backend. Supports plain equality and `$in`,
 * which is all hakki ever sends. Equality-only filters go through `_.matches`, which V8
 * optimises better than a generic closure shared by every collection.
 */
function matcher (where = {}) {
  const keys = Object.keys(where)
  const inKeys = keys.filter(key => where[key] && typeof where[key] === 'object' && Array.isArray(where[key].$in))

  if (!inKeys.length) return _.matches(where)

  const equal = _.matches(_.omit(where, inKeys))
  const sets = inKeys.map(key => [key, new Set(where[key].$in)])

  return doc => {
    for (const [key, set] of sets) if (!set.has(doc[key])) return false
    return equal(doc)
  }
}

// hakki documents are flat apart from role parents, so a shallow copy with copied arrays is enough
const copy = doc => {
  if (!doc) return doc
  const rv = { ...doc }
  if (Array.isArray(rv.parents)) rv.parents = [...rv.parents]
  return rv
}

class BaseModel {
  static list = []

  static async findOneAndUpdate (where, update, options) {
    let doc = this.list.find(matcher(where))
    if (doc) Object.assign(doc, update)
    else {
      // update is always a fresh object built by hakki, so it can be stored as is
      doc = update
      this.list.push(doc)
    }
    return copy(doc)
  }

  static async deleteMany (where) {
    _.remove(this.list, matcher(where))
  }

  // find and findOne return stored documents: hakki only reads them internally and never hands them out.
  static find (where) {
    return _.filter(this.list, matcher(where))
  }

  static findOne (where) {
    return _.find(this.list, matcher(where))
  }

  static distinct (property, where) {
    return _.uniq(this.list.filter(matcher(where)).map(a => a[property]))
  }
}

BaseModel.copy = copy

module.exports = BaseModel
