const { toId, toList, wildcardMatch } = require('./lib/util')

let AllowModel
let RoleUserModel
let RoleParentsModel
let UserModel
let migrateBackend

const upsertOpts = { upsert: true, returnDocument: 'after', lean: true }
const upsert = model => doc => model.findOneAndUpdate(doc, doc, upsertOpts)

async function addUserRoles (userId, roles) {
  userId = toId(userId, 'userId')
  roles = toList(roles, 'role')

  await Promise.all(roles.map(name => upsert(RoleUserModel)({ name, userId })))

  return upsert(UserModel)({ userId })
}

async function removeUserRoles (userId, roles) {
  userId = toId(userId, 'userId')
  roles = toList(roles, 'role')

  await RoleUserModel.deleteMany({ userId, name: { $in: roles } })
}

async function userRoles (userId) {
  userId = toId(userId, 'userId')

  const roles = await RoleUserModel.find({ userId }, null, { lean: true })
  return roles.map(r => r.name)
}

async function roleUsers (role) {
  const roles = await RoleUserModel.getUsersWithRole(toList(role, 'role'))

  return (roles && roles[0] && roles[0].users) || []
}

async function roleUsersWithParentRoles (role) {
  const result = await RoleUserModel.getUsersWithParentRole(toList(role, 'role'))

  return (result && result[0] && result[0].users) || []
}

async function roleUsersIncludingInheritedRoles (role) {
  const roles = toList(role, 'role')

  const children = await getAllChildrenRoles(roles)

  return RoleUserModel.distinct('userId', { name: { $in: [...new Set([...roles, ...children])] } })
}

async function hasRole (userId, role) {
  userId = toId(userId, 'userId')
  const roles = toList(role, 'role')

  if (!roles.length) return false

  const found = await RoleUserModel.findOne({ userId, name: { $in: roles } }, null, { lean: true })

  return !!found
}

async function getAllParentRoles (roles) {
  if (!roles.length) return []

  const graph = await RoleParentsModel.getAllParentRolesOfRole(roles)

  if (!graph[0]) return []

  return graph[0].allParentRoles.flat()
}

async function getAllChildrenRoles (roles) {
  if (!roles.length) return []

  const graph = await RoleParentsModel.getAllChildrenRolesOfRole(roles)

  if (!graph[0]) return []

  return graph[0].allChildrenRoles
}

async function isRole (userId, role) {
  userId = toId(userId, 'userId')
  if (role === undefined || role === null) return false

  const roles = toList(role, 'role')

  if (await hasRole(userId, roles)) return true

  const childRoles = await getAllChildrenRoles(roles)

  return hasRole(userId, childRoles)
}

async function addRoleParents (role, parents = []) {
  role = toId(role, 'role')
  parents = toList(parents, 'parent role')

  return RoleParentsModel.findOneAndUpdate({ role }, { $addToSet: { parents: { $each: parents } } }, upsertOpts)
}

async function removeRoleParents (role, parents) {
  role = toId(role, 'role')

  if (arguments.length == 1) {
    return RoleParentsModel.deleteMany({ role })
  }

  parents = toList(parents, 'parent role')

  return RoleParentsModel.findOneAndUpdate({ role }, { $pullAll: { parents } }, upsertOpts)
}

async function removeRole (role) {
  role = toId(role, 'role')

  await RoleUserModel.deleteMany({ name: role })
  await AllowModel.deleteMany({ role })
}

async function removeResource (resource) {
  resource = toId(resource, 'resource')

  await AllowModel.deleteMany({ resource })
}

function isBulkRequest (value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function allow (roles, resources, permissions) {
  if (arguments.length == 1 && (isBulkRequest(roles) || (Array.isArray(roles) && roles.every(isBulkRequest)))) {
    const requests = Array.isArray(roles) ? roles : [roles]

    const calls = requests.map(request => {
      if (!Array.isArray(request.allows)) throw new TypeError('hakki: allows must be an array')

      return request.allows.map(allowDoc => allow(request.roles, allowDoc.resources, allowDoc.permissions))
    })

    return Promise.all(calls.flat())
  }

  roles = toList(roles, 'role')
  resources = toList(resources, 'resource')
  permissions = toList(permissions, 'permission')

  const updates = roles.flatMap(role =>
    resources.flatMap(resource =>
      permissions.map(permission => {
        const doc = { role, resource, permission }

        return AllowModel.findOneAndUpdate(doc, { ...doc, wildcard: resource.includes('*') }, upsertOpts)
      })
    )
  )

  return Promise.all(updates)
}

async function removeAllow (roles, resources, permissions) {
  roles = toList(roles, 'role')
  resources = toList(resources, 'resource')
  permissions = toList(permissions, 'permission')

  const updates = roles.flatMap(role =>
    resources.flatMap(resource => permissions.map(permission => AllowModel.deleteMany({ role, resource, permission })))
  )

  return Promise.all(updates)
}

/**
 * Every role the user holds, directly or through role parents.
 */
async function effectiveRolesOfUser (userId) {
  const roles = await RoleUserModel.find({ userId }, 'name', { lean: true })
  const roleNames = roles.map(r => r.name)
  const parents = await getAllParentRoles(roleNames)

  return [...new Set([...roleNames, ...parents])]
}

async function allowedPermissions (userId, resources) {
  userId = toId(userId, 'userId')
  resources = toList(resources, 'resource')

  const roleNames = await effectiveRolesOfUser(userId)

  const granted = new Map(resources.map(r => [r, new Set()]))

  if (roleNames.length) {
    const grants = await AllowModel.getGrantsForResources(roleNames, resources)
    grants.forEach(g => granted.get(g.resource)?.add(g.permission))
  }

  return Object.fromEntries([...granted].map(([resource, perms]) => [resource, [...perms]]))
}

async function isAllowed (userId, resource, permissions) {
  userId = toId(userId, 'userId')
  resource = toId(resource, 'resource')
  permissions = toList(permissions, 'permission')

  if (!permissions.length) return false

  const roleNames = await effectiveRolesOfUser(userId)

  if (!roleNames.length) return false

  const granted = new Set()

  // Exact grants answer almost every check with one indexed lookup; wildcard grants are
  // fetched only when the exact ones fall short.
  const exact = await AllowModel.getGrantsForResources(roleNames, [resource])

  for (const grant of exact) {
    if (grant.permission === '*') return true
    granted.add(grant.permission)
  }

  if (permissions.every(p => granted.has(p))) return true

  const wildcards = await AllowModel.getWildcardGrants(roleNames)

  for (const grant of wildcards) {
    if (!wildcardMatch(grant.resource, resource)) continue
    if (grant.permission === '*') return true

    granted.add(grant.permission)
  }

  return permissions.every(p => granted.has(p))
}

async function areAnyRolesAllowed (roles, resource, permissions) {
  roles = toList(roles, 'role')
  resource = toId(resource, 'resource')
  permissions = toList(permissions, 'permission')

  if (!roles.length || !permissions.length) return false

  const allowed = await AllowModel.areAnyRolesAllowed(roles, resource, permissions)

  return !!allowed.length
}

async function whatResources (role, permissions) {
  let roles = toList(role, 'role')
  if (permissions !== undefined && permissions !== null) permissions = toList(permissions, 'permission')

  const parents = await getAllParentRoles(roles)
  roles = [...new Set([...roles, ...parents])]

  const allow = await AllowModel.getAllowedPermissionsOfRoles(roles, permissions)

  if (allow.length == 0) return allow

  return permissions ? Object.keys(allow[0]) : allow[0]
}

/**
 * Returns all the unique roles
 */
/**
 * Prepares a v3 database for v4 (mongoose backend; a no-op in memory). Removes duplicate
 * rows, drops the v3 indexes, flags wildcard grants and builds the v4 indexes, cleaning up
 * again and retrying if a v3 instance writes a duplicate in the meantime. Safe to run
 * repeatedly.
 */
async function migrate (opts) {
  return migrateBackend(opts)
}

async function getDistinctRoles () {
  return AllowModel.distinct('role')
}

/**
 * Returns all the unique permissions
 */
async function getDistinctPermissions () {
  return AllowModel.distinct('permission')
}

const methods = {
  addUserRoles,
  removeUserRoles,
  userRoles,
  roleUsers,
  roleUsersWithParentRoles,
  roleUsersIncludingInheritedRoles,
  hasRole,
  addRoleParents,
  removeRoleParents,
  removeRole,
  removeResource,
  allow,
  removeAllow,
  allowedPermissions,
  isAllowed,
  areAnyRolesAllowed,
  whatResources,
  isRole,
  getDistinctRoles,
  getDistinctPermissions,
  migrate
}

function init (opts = { backend: 'memory' }) {
  const models = require('./lib/models')(opts.backend)

  AllowModel = models.AllowModel
  RoleUserModel = models.RoleUserModel
  RoleParentsModel = models.RoleParentsModel
  UserModel = models.UserModel
  migrateBackend = models.migrate

  return init
}

Object.assign(init, methods)

module.exports = init({ backend: 'memory' })
