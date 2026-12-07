const mongoose = require('mongoose')
const Schema = mongoose.Schema

const allowSchema = new Schema({
  role: String,
  resource: String,
  permission: String,
  // true when the resource contains `*`, false otherwise; missing on grants written by v3
  wildcard: Boolean
})

allowSchema.index({ role: 1, resource: 1, permission: 1 }, { unique: true, name: 'role_resource_permission_unique' })
allowSchema.index({ resource: 1, role: 1, permission: 1 })
allowSchema.index({ permission: 1 })
allowSchema.index({ role: 1, wildcard: 1 }, { name: 'role_wildcard' })

allowSchema.statics.getAllowedPermissionsOfRoles = function (role, permissions) {
  let allow = this.aggregate()
    .match({ role: { $in: role } })
    .group({ _id: { resource: '$resource' }, permissions: { $addToSet: '$permission' } })
    .project({ _id: 0, resource: '$_id.resource', permissions: '$permissions' })

  if (permissions) {
    allow = allow.match({ permissions: { $all: permissions } })
  }

  allow
    .group({ _id: null, resourceAndPermissions: { $push: '$$ROOT' } })
    .project({
      results: {
        $arrayToObject: {
          $map: {
            input: '$resourceAndPermissions',
            as: 'pair',
            in: ['$$pair.resource', '$$pair.permissions']
          }
        }
      }
    })
    .replaceRoot('$results')

  return allow
}

allowSchema.statics.areAnyRolesAllowed = function (roles, resource, permissions) {
  return this.aggregate()
    .match({ role: { $in: roles }, resource, permission: { $in: permissions } })
    .group({ _id: { role: '$role', resource: '$resource' }, permissions: { $addToSet: '$permission' } })
    .match({ permissions: { $size: permissions.length } })
    .count('matches')
}

const grantProjection = { _id: 0, resource: 1, permission: 1 }

allowSchema.statics.getGrantsForResources = function (roleNames, resources) {
  return this.find({ role: { $in: roleNames }, resource: { $in: resources } }, grantProjection, { lean: true })
}

/**
 * Wildcard grants of the given roles. Reads rows flagged as wildcards plus rows with no
 * flag yet (written by v3, for example during a rolling deploy), decides those by their
 * resource and flags them, so later lookups skip them.
 */
allowSchema.statics.getWildcardGrants = async function (roleNames) {
  const rows = await this.find(
    { role: { $in: roleNames }, wildcard: { $in: [true, null] } },
    { resource: 1, permission: 1, wildcard: 1 },
    { lean: true }
  )

  const unflagged = rows.filter(row => row.wildcard == null)

  if (unflagged.length) {
    await this.bulkWrite(
      unflagged.map(row => ({
        updateOne: { filter: { _id: row._id, wildcard: null }, update: { $set: { wildcard: row.resource.includes('*') } } }
      })),
      { ordered: false }
    )
  }

  return rows
    .filter(row => row.resource.includes('*'))
    .map(row => ({ resource: row.resource, permission: row.permission }))
}

const Allow = mongoose.model('ACL_Allow', allowSchema)

module.exports = Allow
