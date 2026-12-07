const mongoose = require('mongoose')
const RoleParentsModel = require('./role-parents')
const Schema = mongoose.Schema

const roleUserSchema = new Schema({
  name: String,
  userId: String
})

roleUserSchema.statics.getUsersWithRole = function (roles) {
  return this.aggregate().match({ name: { $in: roles } }).group({
    _id: null,
    users: { $push: '$userId' }
  }).allowDiskUse()
}

roleUserSchema.statics.getUsersWithParentRole = async function (roles) {
  const parentRoles = await RoleParentsModel.getAllParentRolesOfRole(roles)

  const allRoles = (parentRoles[0]?.allParentRoles || []).concat(roles)

  return this.getUsersWithRole(allRoles)
}

roleUserSchema.index({ name: 1, userId: 1 }, { unique: true, name: 'name_userId_unique' })
roleUserSchema.index({ userId: 1 })

const Role = mongoose.model('ACL_Role_User', roleUserSchema)

module.exports = Role
