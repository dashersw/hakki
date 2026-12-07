const BaseModel = require('./base')
const RoleParentsModel = require('./role-parents')

class RoleUser extends BaseModel {
  static list = []

  static getUsersWithRole (roles) {
    const users = this.list.filter(r => roles.includes(r.name)).map(r => r.userId)

    if (!users.length) return []

    return [{ users }]
  }

  static async getUsersWithParentRole (roles) {
    const parentRoles = await RoleParentsModel.getAllParentRolesOfRole(roles)

    const allRoles = (parentRoles[0]?.allParentRoles[0] || []).concat(roles)

    return this.getUsersWithRole(allRoles)
  }
}

module.exports = RoleUser
