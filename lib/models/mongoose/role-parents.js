const mongoose = require('mongoose')
const Schema = mongoose.Schema

const roleParentsSchema = new Schema({
  role: String,
  parents: [String]
})

roleParentsSchema.statics.getAllParentRolesOfRole = function (role) {
  return this.aggregate()
    .match({ role: { $in: role } })
    .graphLookup({
      from: this.collection.collectionName,
      startWith: '$role',
      connectFromField: 'parents',
      connectToField: 'role',
      as: 'parents'
    })
    .unwind('$parents')
    .replaceRoot('$parents')
    .addFields({ joint: { $concatArrays: ['$parents', ['$role']] } })
    .replaceRoot({ parents: '$joint' })
    .unwind('$parents')
    .group({ _id: null, allParentRoles: { $addToSet: '$parents' } })
}

/**
 * Every role that inherits, directly or transitively, from one of the given roles.
 * The walk starts at the direct children, so siblings that merely share another parent
 * with a child are never included.
 */
roleParentsSchema.statics.getAllChildrenRolesOfRole = function (role) {
  return this.aggregate()
    .match({ parents: { $in: role } })
    .graphLookup({
      from: this.collection.collectionName,
      startWith: '$role',
      connectFromField: 'role',
      connectToField: 'parents',
      as: 'descendants'
    })
    .project({ roles: { $concatArrays: [['$role'], '$descendants.role'] } })
    .unwind('$roles')
    .group({ _id: null, allChildrenRoles: { $addToSet: '$roles' } })
}

roleParentsSchema.index({ role: 1 }, { unique: true, name: 'role_unique' })
roleParentsSchema.index({ parents: 1 })

const Role = mongoose.model('ACL_Role_Parents', roleParentsSchema)

module.exports = Role
