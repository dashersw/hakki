const BaseModel = require('./base')
const _ = require('lodash')

const toGrant = doc => ({ resource: doc.resource, permission: doc.permission })

class Allow extends BaseModel {
  static list = []

  static async getGrantsForResources (roleNames, resources) {
    const roles = new Set(roleNames)

    if (resources.length === 1) {
      const [resource] = resources
      return this.list.filter(doc => doc.resource === resource && roles.has(doc.role)).map(toGrant)
    }

    const wanted = new Set(resources)
    return this.list.filter(doc => wanted.has(doc.resource) && roles.has(doc.role)).map(toGrant)
  }

  // wildcard grants are few, so they are kept apart and rebuilt after any write
  static wildcards = null

  static async findOneAndUpdate (where, update, options) {
    this.wildcards = null
    return super.findOneAndUpdate(where, update, options)
  }

  static async deleteMany (where) {
    this.wildcards = null
    return super.deleteMany(where)
  }

  static async getWildcardGrants (roleNames) {
    this.wildcards ??= this.list.filter(doc => doc.resource.includes('*'))

    const roles = new Set(roleNames)
    return this.wildcards.filter(doc => roles.has(doc.role)).map(toGrant)
  }

  static async areAnyRolesAllowed (roles, resource, permissions) {
    const rv = _.chain(this.list)
      .filter(doc => roles.includes(doc.role) && doc.resource == resource && permissions.includes(doc.permission))
      .groupBy(doc => doc.role)
      .mapValues((obj, key) => ({ key, permissions: _.uniq(obj.map(o => o.permission)) }))
      .filter(obj => obj.permissions.length == permissions.length)
      .value()

    return rv
  }

  static getAllowedPermissionsOfRoles (role, permissions) {
    let rv = _.chain(this.list)
      .filter(doc => role.includes(doc.role))

    if (!rv.value().length) return []

    rv = rv.groupBy(doc => doc.resource)
      .mapValues((obj, key) => ({ resource: key, permissions: _.uniq(obj.map(o => o.permission)) }))
      .map(o => o)
      .value()

    if (permissions) {
      rv = rv.filter(o => permissions.every(p => o.permissions.includes(p)))
    }

    rv = _.chain(rv)
      .keyBy('resource')
      .mapValues(o => o.permissions)
      .value()

    return [rv]
  }
}

module.exports = Allow
