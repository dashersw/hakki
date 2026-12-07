declare module 'hakki'

import { Document } from 'mongoose'

type AccessRule = {
  role: string
  resource: string
  permission: string
  wildcard?: boolean
}

type RoleParents = {
  role: string
  parents: string[]
}

type User = {
  userId: string
}

/** User ids may be strings, finite numbers, bigints or ObjectIds; they are stored as strings. */
type Id = string | number | bigint | { toHexString(): string }

type DeletionResponse = {
  acknowledged: boolean
  deletedCount: number
}

type BulkAccessRuleRequest = {
  roles: string | string[]
  allows: {
    resources: string | string[]
    permissions: string | string[]
  }[]
}

interface RoleParentsDocument extends RoleParents, Document {}
interface AccessRuleDocument extends AccessRule, Document {}
interface UserDocument extends User, Document {}

type hakki = {
  addUserRoles(userId: Id, roles: string | string[]): Promise<UserDocument>

  removeUserRoles(userId: Id, roles: string | string[]): Promise<void>

  userRoles(userId: Id): Promise<string[]>

  roleUsers(role: string | string[]): Promise<string[]>

  hasRole(userId: Id, role: string | string[]): Promise<boolean>

  addRoleParents(role: string, parents: string | string[]): Promise<RoleParentsDocument>

  removeRoleParents(role: string): Promise<DeletionResponse>

  removeRoleParents(role: string, parents?: string | string[]): Promise<RoleParentsDocument>

  removeRole(role: string): Promise<void>

  removeResource(resource: string): Promise<void>

  allow(bulkAccessRuleRequest: BulkAccessRuleRequest | BulkAccessRuleRequest[]): Promise<AccessRuleDocument[]>

  allow(
    roles: string | string[],
    resources: string | string[],
    permissions: string | string[]
  ): Promise<AccessRuleDocument[]>

  removeAllow(
    roles: string | string[],
    resources: string | string[],
    permissions: string | string[]
  ): Promise<DeletionResponse[]>

  allowedPermissions<T extends string, U = { [K in T]: string[] }>(userId: Id, resources: T | T[]): Promise<U>

  isAllowed(userId: Id, resource: string, permissions: string | string[]): Promise<boolean>

  areAnyRolesAllowed(roles: string | string[], resource: string, permissions: string | string[]): Promise<boolean>

  whatResources(role: string | string[], permissions?: string | string[]): Promise<string[] | Record<string, string[]>>

  isRole(userId: Id, role: string | string[]): Promise<boolean>

  getDistinctRoles(): Promise<string[]>

  getDistinctPermissions(): Promise<string[]>

  /** Prepares a v3 database for v4 on the mongoose backend; a no-op in memory. */
  migrate(opts?: { attempts?: number }): Promise<void>

  roleUsersWithParentRoles(role: string | string[]): Promise<string[]>

  roleUsersIncludingInheritedRoles(role: string | string[]): Promise<string[]>
}

declare const module: hakki & ((opts) => hakki)

export default module
