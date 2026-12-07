const _ = require('lodash')
const BaseModel = require('./base')

class Role extends BaseModel {
  static list = []

  /**
   * Breadth-first walk of the role graph. `next` returns the neighbours of a set of roles.
   * Every role is visited at most once, so cycles terminate.
   */
  static walk (roles, next) {
    const seen = new Set()
    let frontier = roles

    while (frontier.length) {
      const found = next(frontier).filter(r => !seen.has(r))
      found.forEach(r => seen.add(r))
      frontier = found
    }

    return [...seen]
  }

  static async getAllChildrenRolesOfRole (roles) {
    const rv = this.walk(roles, current =>
      this.list.filter(item => item.parents.some(p => current.includes(p))).map(item => item.role)
    )

    if (!rv.length) return []

    return [{ allChildrenRoles: rv }]
  }

  static async getAllParentRolesOfRole (roles) {
    const rv = this.walk(roles, current =>
      this.list.filter(item => current.includes(item.role)).flatMap(item => item.parents)
    )

    if (!rv.length) return []

    return [{ allParentRoles: [rv] }]
  }

  static async findOneAndUpdate (where, update, options) {
    if (update.$addToSet || update.$pullAll) {
      let item = this.list.find(item => item.role == where.role)

      if (!item) {
        item = { role: where.role, parents: [] }
        this.list.push(item)
      }

      if (update.$addToSet) {
        item.parents = _.uniq([...item.parents, ...update.$addToSet.parents.$each])
      } else {
        item.parents = item.parents.filter(p => !update.$pullAll.parents.includes(p))
      }

      return BaseModel.copy(item)
    }

    return BaseModel.findOneAndUpdate.call(this, where, update, options)
  }
}

module.exports = Role
