const test = require('ava')
const mongoose = require('mongoose')
const hakki = require('../')
const randomstring = require('randomstring')
const { execFile } = require('child_process')
const execFileAsync = require('util').promisify(execFile)

const models = require('../lib/models')

test.before(async t => {
  await mongoose.connect('mongodb://localhost:27017/hakki_tests')
  await mongoose.connection.db.dropDatabase()
})

hakki()
runTests('memory')

test.serial('switch to mongoose', t => {
  hakki({ backend: 'mongoose' })
  t.pass()
})

runTests('mongoose')

test.serial('Only allow in memory and mongoose backends', async t => {
  t.deepEqual(models('unsupported backend'), {})
})

function runTests (type) {
  test.serial(`${type}: Own tests`, async t => {
    await hakki.addUserRoles('user1', ['role1', 'role2', 'role3'])
    let roles = await hakki.userRoles('user1')

    t.deepEqual(roles.sort(), ['role1', 'role2', 'role3'])

    await hakki.removeUserRoles('user1', ['role1', 'role3'])
    roles = await hakki.userRoles('user1')

    t.deepEqual(roles, ['role2'])

    await hakki.addUserRoles('user2', ['role2'])
    const roleUsers = await hakki.roleUsers('role2')

    t.deepEqual(roleUsers, ['user1', 'user2'])

    const undefinedRoleUsers = await hakki.roleUsers('role3')

    t.deepEqual(undefinedRoleUsers, [])

    t.true(await hakki.hasRole('user1', 'role2'))
    t.false(await hakki.hasRole('user1', 'role1'))

    await hakki.removeRole('role2')

    t.false(await hakki.hasRole('user1', 'role2'))

    await hakki.allow(['role1', 'role2'], ['res1', 'res2'], ['perm1', 'perm2'])
    await hakki.allow(['role3'], ['res3'], ['perm3'])
    await hakki.addUserRoles('user1', ['role1', 'role2', 'role3'])

    const perms = await hakki.allowedPermissions('user1', ['res1', 'res2'])
    perms.res1.sort()
    perms.res2.sort()

    t.deepEqual(perms, {
      res1: ['perm1', 'perm2'],
      res2: ['perm1', 'perm2']
    })

    const perm = await hakki.allowedPermissions('user1', ['res3'])
    t.deepEqual(perm, { res3: ['perm3'] })

    t.true(await hakki.isAllowed('user1', 'res1', ['perm1']))
    t.true(await hakki.isAllowed('user1', 'res1', ['perm1', 'perm2']))
    t.false(await hakki.isAllowed('user1', 'res3', ['perm1', 'perm2']))

    t.true(await hakki.areAnyRolesAllowed(['role1', 'role2'], 'res1', ['perm2']))
    t.true(await hakki.areAnyRolesAllowed(['role1', 'role3'], 'res1', ['perm2']))
    t.true(await hakki.areAnyRolesAllowed(['role1', 'role3'], 'res3', ['perm3']))
    t.false(await hakki.areAnyRolesAllowed(['role1', 'role2'], 'res3', ['perm3']))

    const res = await hakki.whatResources('role1')
    t.true(res.res1.indexOf('perm1') > -1 && res.res1.indexOf('perm2') > -1)
    t.true(res.res2.indexOf('perm1') > -1 && res.res2.indexOf('perm2') > -1)

    t.deepEqual(await hakki.whatResources('role3'), { res3: ['perm3'] })

    await hakki.allow(['role1'], ['res4'], ['perm1', 'perm2', 'perm3'])
    const res2 = await hakki.whatResources('role1', ['perm1', 'perm2', 'perm3'])
    t.deepEqual(res2, ['res4'])

    await hakki.removeAllow(['role1', 'role2'], ['res1', 'res2'], ['perm1', 'perm2'])

    const res3 = await hakki.addRoleParents('unknown role')
    t.like(res3, { role: 'unknown role', parents: [] })

    const res4 = await models(type).RoleParentsModel.findOneAndUpdate(
      {},
      {},
      { upsert: true, returnDocument: 'after', lean: true }
    )
    t.like(res4, { role: 'unknown role', parents: [] })

    const res5 = await models(type).RoleParentsModel.findOneAndUpdate(
      { role: 'unknown role 2' },
      { $addToSet: { parents: { $each: ['unknown role 3'] } } },
      { upsert: true, returnDocument: 'after', lean: true }
    )
    t.like(res5, { role: 'unknown role 2', parents: ['unknown role 3'] })

    const res6 = await models(type).RoleParentsModel.findOneAndUpdate(
      { role: 'unknown role 2' },
      { $addToSet: { parents: { $each: ['unknown role 4'] } } },
      { upsert: true, returnDocument: 'after', lean: true }
    )
    t.like(res6, { role: 'unknown role 2', parents: ['unknown role 3', 'unknown role 4'] })
  })

  /*
   * These tests are adapted from https://github.com/OptimalBits/node_acl/blob/master/test/tests.js
   * and cover all unit tests from node_acl.
   */
  test.serial(`${type}: node_acl tests`, async t => {
    await hakki.allow('guest', 'blogs', 'view')
    await hakki.allow('guest', 'forums', 'view')
    await hakki.allow('member', 'blogs', ['edit', 'view', 'delete'])
    await hakki.addUserRoles('joed', 'guest')
    await hakki.addUserRoles('jsmith', 'member')
    await hakki.addUserRoles('harry', 'admin')
    await hakki.addUserRoles('test@test.com', 'member')
    await hakki.addUserRoles(0, 'guest')
    await hakki.addUserRoles(1, 'member')
    await hakki.addUserRoles(2, 'admin')

    t.deepEqual(await hakki.userRoles('harry'), ['admin'])
    t.true(await hakki.hasRole('harry', 'admin'))
    t.false(await hakki.hasRole('harry', 'no role'))
    t.true((await hakki.roleUsers('admin')).includes('harry'))
    t.false((await hakki.roleUsers('admin')).includes('invalid User'))

    await hakki.allow('admin', 'users', ['add', 'edit', 'view', 'delete'])
    await hakki.allow('foo', 'blogs', ['edit', 'view'])
    await hakki.allow('bar', 'blogs', ['view', 'delete'])
    await hakki.addRoleParents('baz', ['foo', 'bar'])
    await hakki.addUserRoles('james', 'baz')
    await hakki.addUserRoles(3, 'baz')

    await hakki.allow('admin', ['blogs', 'forums'], '*')
    await hakki.allow([
      {
        roles: 'fumanchu',
        allows: [
          { resources: 'blogs', permissions: 'get' },
          { resources: ['forums', 'news'], permissions: ['get', 'put', 'delete'] },
          { resources: ['/path/file/file1.txt', '/path/file/file2.txt'], permissions: ['get', 'put', 'delete'] }
        ]
      }
    ])

    await hakki.addUserRoles('suzanne', 'fumanchu')
    await hakki.addUserRoles(4, 'fumanchu')

    const isAllowedChecks = [
      [['joed', 'blogs', 'view'], true],
      [[0, 'blogs', 'view'], true],
      [['joed', 'forums', 'view'], true],
      [[0, 'forums', 'view'], true],
      [['joed', 'forums', 'edit'], false],
      [[0, 'forums', 'edit'], false],
      [['jsmith', 'forums', 'edit'], false],
      [['jsmith', 'blogs', 'edit'], true],
      [['test@test.com', 'forums', 'edit'], false],
      [['test@test.com', 'forums', 'edit'], false],
      [['test@test.com', 'blogs', 'edit'], true],
      [[1, 'blogs', 'edit'], true],
      [['jsmith', 'blogs', ['edit', 'view', 'clone']], false],
      [['test@test.com', 'blogs', ['edit', 'view', 'clone']], false],
      [[1, 'blogs', ['edit', 'view', 'clone']], false],
      [['jsmith', 'blogs', ['edit', 'clone']], false],
      [['test@test.com', 'blogs', ['edit', 'clone']], false],
      [[1, 'blogs', ['edit', 'clone']], false],
      [['james', 'blogs', 'add'], false],
      [[3, 'blogs', 'add'], false],
      [['suzanne', 'blogs', 'add'], false],
      [[4, 'blogs', 'add'], false],
      [['suzanne', 'blogs', 'get'], true],
      [[4, 'blogs', 'get'], true],
      [['suzanne', 'news', ['delete', 'put']], true],
      [[4, 'news', ['delete', 'put']], true],
      [['suzanne', 'forums', ['delete', 'put']], true],
      [[4, 'forums', ['delete', 'put']], true],
      [['nobody', 'blogs', 'view'], false],
      [['nobody', 'nothing', 'view'], false]
    ]

    const promises = isAllowedChecks.map(c => hakki.isAllowed(...c[0]))
    const results = await Promise.all(promises)
    t.deepEqual(
      results,
      isAllowedChecks.map(c => c[1])
    )

    let perms = await hakki.allowedPermissions('james', ['blogs', 'forums'])
    t.true('blogs' in perms)
    t.true('forums' in perms)
    t.true(perms.blogs.includes('edit'))
    t.true(perms.blogs.includes('delete'))
    t.true(perms.blogs.includes('view'))
    t.is(perms.forums.length, 0)

    perms = await hakki.allowedPermissions(3, ['blogs', 'forums'])
    t.true('blogs' in perms)
    t.true('forums' in perms)
    t.true(perms.blogs.includes('edit'))
    t.true(perms.blogs.includes('delete'))
    t.true(perms.blogs.includes('view'))
    t.is(perms.forums.length, 0)

    let res = await hakki.whatResources('bar')
    t.true(res.blogs.includes('view'))
    t.true(res.blogs.includes('delete'))

    res = await hakki.whatResources('bar', 'view')
    t.true(res.includes('blogs'))

    res = await hakki.whatResources('fumanchu')
    t.true(res.blogs.includes('get'))
    t.true(res.forums.includes('delete'))
    t.true(res.forums.includes('get'))
    t.true(res.forums.includes('put'))
    t.true(res.news.includes('delete'))
    t.true(res.news.includes('get'))
    t.true(res.news.includes('put'))
    t.true(res['/path/file/file1.txt'].includes('delete'))
    t.true(res['/path/file/file1.txt'].includes('get'))
    t.true(res['/path/file/file1.txt'].includes('put'))
    t.true(res['/path/file/file2.txt'].includes('delete'))
    t.true(res['/path/file/file2.txt'].includes('get'))
    t.true(res['/path/file/file2.txt'].includes('put'))

    res = await hakki.whatResources('baz')

    t.true(res.blogs.includes('view'))
    t.true(res.blogs.includes('delete'))
    t.true(res.blogs.includes('edit'))

    await hakki.removeAllow('fumanchu', ['blogs', 'forums'], 'get')
    await hakki.removeAllow('fumanchu', 'news', 'delete')
    await hakki.removeAllow('bar', 'blogs', 'view')

    res = await hakki.whatResources(['fumanchu'])

    t.false('blogs' in res)
    t.true('news' in res)
    t.true(res.news.includes('get'))
    t.true(res.news.includes('put'))
    t.false(res.news.includes('delete'))
    t.true('forums' in res)
    t.true(res.forums.includes('delete'))
    t.true(res.forums.includes('put'))

    await hakki.removeRole('fumanchu')
    await hakki.removeRole('member')
    await hakki.removeRole('foo')

    res = await hakki.whatResources('fumanchu')
    t.is(res.length, 0)

    res = await hakki.whatResources('member')
    t.is(res.length, 0)

    perms = await hakki.allowedPermissions('jsmith', ['blogs', 'forums'])
    t.is(perms.blogs.length, 0)
    t.is(perms.forums.length, 0)

    perms = await hakki.allowedPermissions('test@test.com', ['blogs', 'forums'])
    t.is(perms.blogs.length, 0)
    t.is(perms.forums.length, 0)

    perms = await hakki.allowedPermissions('james', 'blogs')
    t.true('blogs' in perms)
    t.true(perms.blogs.includes('delete'))

    await hakki.allow('parent1', 'x', 'read1')
    await hakki.allow('parent2', 'x', 'read2')
    await hakki.allow('parent3', 'x', 'read3')
    await hakki.allow('parent4', 'x', 'read4')
    await hakki.allow('parent5', 'x', 'read5')
    await hakki.addRoleParents('child', ['parent1', 'parent2', 'parent3', 'parent4', 'parent5'])

    res = await hakki.whatResources('child')
    t.is(res.x.length, 5)

    await hakki.removeRoleParents('child', 'parentX')
    await hakki.removeRoleParents('child', ['parentX', 'parentY'])

    await hakki.removeRoleParents('child', 'parentX')
    t.is(res.x.length, 5)
    t.true(res.x.includes('read1'))
    t.true(res.x.includes('read2'))
    t.true(res.x.includes('read3'))
    t.true(res.x.includes('read4'))
    t.true(res.x.includes('read5'))

    await hakki.removeRoleParents('child', 'parent1')
    res = await hakki.whatResources('child')
    t.is(res.x.length, 4)
    t.true(res.x.includes('read2'))
    t.true(res.x.includes('read3'))
    t.true(res.x.includes('read4'))
    t.true(res.x.includes('read5'))

    await hakki.removeRoleParents('child', ['parent2', 'parent3'])
    res = await hakki.whatResources('child')
    t.is(res.x.length, 2)
    t.true(res.x.includes('read4'))
    t.true(res.x.includes('read5'))

    await hakki.removeRoleParents('child')
    res = await hakki.whatResources('child')
    t.false('x' in res)

    await hakki.removeRoleParents('child')
    res = await hakki.whatResources('child')
    t.false('x' in res)

    await hakki.removeRoleParents('child', 'parent1')
    res = await hakki.whatResources('child')
    t.false('x' in res)

    await hakki.removeRoleParents('child')

    await hakki.removeResource('blogs')
    await hakki.removeResource('users')

    perms = await hakki.allowedPermissions('james', 'blogs')
    t.true('blogs' in perms)
    t.is(perms.blogs.length, 0)

    perms = await hakki.allowedPermissions(4, 'blogs')
    t.true('blogs' in perms)
    t.is(perms.blogs.length, 0)

    res = await hakki.whatResources('baz')
    t.is(Object.keys(res).length, 0)

    res = await hakki.whatResources('admin')
    t.false('users' in res)
    t.false('blogs' in res)

    await hakki.removeUserRoles('joed', 'guest')
    await hakki.removeUserRoles(0, 'guest')
    await hakki.removeUserRoles('harry', 'admin')
    await hakki.removeUserRoles(2, 'admin')

    perms = await hakki.allowedPermissions('harry', ['forums', 'blogs'])
    t.is(perms.forums.length, 0)

    perms = await hakki.allowedPermissions(2, ['forums', 'blogs'])
    t.is(perms.forums.length, 0)

    await hakki.addUserRoles('jannette', 'member')
    await hakki.allow('member', 'blogs', ['view', 'update'])
    t.true(await hakki.isAllowed('jannette', 'blogs', 'view'))

    await hakki.removeAllow('member', 'blogs', 'update')
    t.true(await hakki.isAllowed('jannette', 'blogs', 'view'))
    t.false(await hakki.isAllowed('jannette', 'blogs', 'update'))

    await hakki.removeAllow('member', 'blogs', 'view')
    t.false(await hakki.isAllowed('jannette', 'blogs', 'view'))

    await hakki.allow(['role1', 'role2', 'role3'], ['res1', 'res2', 'res3'], ['perm1', 'perm2', 'perm3'])

    await hakki.addUserRoles('user1', 'role1')
    await hakki.addRoleParents('role1', 'parentRole1')

    res = await hakki.whatResources('role1')
    t.deepEqual(res.res1.sort(), ['perm1', 'perm2', 'perm3'])

    res = await hakki.whatResources('role2')
    t.deepEqual(res.res1.sort(), ['perm1', 'perm2', 'perm3'])

    await hakki.removeRole('role1')

    await hakki.removeRole('role1')
    res = await hakki.whatResources('role1')
    t.is(Object.keys(res).length, 0)

    res = await hakki.whatResources('role2')
    t.deepEqual(res.res1.sort(), ['perm1', 'perm2', 'perm3'])
  })

  test.serial(`${type}: Wildcard permissions`, async t => {
    await hakki.allow('admin', 'blogs', '*')
    await hakki.allow('editor', 'blogs', 'edit')
    await hakki.addUserRoles('user1', 'admin')
    await hakki.addUserRoles('user2', 'editor')

    t.true(await hakki.isAllowed('user1', 'blogs', ['edit', 'delete']))
    t.true(await hakki.isAllowed('user2', 'blogs', 'edit'))
    t.false(await hakki.isAllowed('user2', 'blogs', 'delete'))
  })

  test.serial(`${type}: Wildcard resources`, async t => {
    await hakki.allow('admin', 'resource:*', 'edit')
    await hakki.allow('admin', 'resource:*:*', 'delete')
    await hakki.addUserRoles('user1', 'admin')

    t.true(await hakki.isAllowed('user1', 'resource:1', 'edit'))
    t.true(await hakki.isAllowed('user1', 'resource:1:1', 'edit'))
    t.true(await hakki.isAllowed('user1', 'resource:1:1', 'delete'))
    t.false(await hakki.isAllowed('user1', 'resource:1', 'delete'))
    t.false(await hakki.isAllowed('user1', 'resource:', 'edit'))
    t.false(await hakki.isAllowed('user1', 'resource1', 'edit'))
  })

  test.serial(`${type}: isRole should return true for directly assigned roles`, async t => {
    const id = randomstring.generate()

    await hakki.addRoleParents(`admin${id}`, `user${id}`)
    await hakki.addUserRoles(`person${id}`, `user${id}`)

    await hakki.allow(`admin${id}`, `resource${id}`, `manage${id}`)
    await hakki.allow(`user${id}`, `resource${id}`, `use${id}`)

    t.true(
      await hakki.isAllowed(`person${id}`, `resource${id}`, `use${id}`),
      'Person is not allowed to use the resource'
    )

    t.true(await hakki.isRole(`person${id}`, `user${id}`), 'Person has not inherited the user role')
  })

  test.serial(`${type}: isRole should return true for inherited roles`, async t => {
    const id = randomstring.generate()

    await hakki.addRoleParents(`admin${id}`, `user${id}`)
    await hakki.addUserRoles(`person${id}`, `admin${id}`)

    await hakki.allow(`admin${id}`, `resource${id}`, `manage${id}`)
    await hakki.allow(`user${id}`, `resource${id}`, `use${id}`)

    t.true(
      await hakki.isAllowed(`person${id}`, `resource${id}`, `use${id}`),
      'Person is not allowed to use the resource'
    )

    t.true(await hakki.isRole(`person${id}`, `user${id}`), 'Person has not inherited the user role')
  })

  test.serial(`${type}: isRole on an empty role returns false`, async t => {
    const id = randomstring.generate()

    t.false(await hakki.isRole(`person${id}`, `guest${id}`))

    t.false(await hakki.isRole(`person${id}`))
  })

  test.serial(`${type}: isRole should return true for several layers of inherited roles`, async t => {
    const id = randomstring.generate()

    await hakki.addRoleParents(`user${id}`, `guest${id}`)
    await hakki.addRoleParents(`admin${id}`, `user${id}`)
    await hakki.addUserRoles(`person${id}`, `admin${id}`)

    await hakki.allow(`admin${id}`, `resource${id}`, `manage${id}`)
    await hakki.allow(`user${id}`, `resource${id}`, `use${id}`)
    await hakki.allow(`guest${id}`, `resource${id}`, `view${id}`)

    t.true(
      await hakki.isAllowed(`person${id}`, `resource${id}`, `view${id}`),
      'Person is not allowed to view the resource'
    )

    t.true(await hakki.isRole(`person${id}`, `guest${id}`), 'Person has not inherited the guest role')

    t.true(
      await hakki.isRole(`person${id}`, [`guest${id}`, `visitor${id}`]),
      'Person has not inherited either the guest role or does not have a visitor role'
    )
  })

  test.serial(`${type}: get parent roles`, async t => {
    const id = randomstring.generate()

    await hakki.addRoleParents(`user${id}`, `guest${id}`)
    await hakki.addRoleParents(`admin${id}`, `user${id}`)
    await hakki.addUserRoles(`person${id}`, `admin${id}`)

    await hakki.allow(`admin${id}`, `resource${id}`, `manage${id}`)
    await hakki.allow(`user${id}`, `resource${id}`, `use${id}`)
    await hakki.allow(`guest${id}`, `resource${id}`, `view${id}`)

    t.deepEqual(
      (await hakki.allowedPermissions(`person${id}`, `resource${id}`))[`resource${id}`].sort(),
      [`view${id}`, `use${id}`, `manage${id}`].sort(),
      'Person is not allowed to view the resource'
    )
    t.deepEqual(
      await hakki.whatResources(`admin${id}`, `view${id}`, `resource${id}`),
      [`resource${id}`],
      'Admin is not allowed to view the resource'
    )

    await hakki.addUserRoles(`person${id}`, [`user${id}`])
    t.deepEqual(
      (await hakki.allowedPermissions(`person${id}`, `resource${id}`))[`resource${id}`].sort(),
      [`view${id}`, `use${id}`, `manage${id}`].sort(),
      'Person is not allowed to view the resource'
    )
    t.deepEqual(
      await hakki.whatResources(`admin${id}`, `view${id}`, `resource${id}`),
      [`resource${id}`],
      'Admin is not allowed to view the resource'
    )
  })

  test.serial(`${type}: get distinct roles & permissions`, async t => {
    await hakki.allow(['distinctrole1', 'distinctrole2'], ['res1', 'res2'], ['distinctperm1', 'distinctperm2'])
    await hakki.allow(['distinctrole1', 'distinctrole3'], ['res3', 'res4'], ['distinctperm1', 'distinctperm3'])

    let distinctRoles = await hakki.getDistinctRoles()

    const includesArray = (containerArray, subArray) => {
      return subArray.every(elem => containerArray.includes(elem))
    }

    // check whether new roles are included in the distinct roles
    t.true(includesArray(distinctRoles, ['distinctrole1', 'distinctrole2', 'distinctrole3']))

    await hakki.removeRole('distinctrole1')

    distinctRoles = await hakki.getDistinctRoles()

    t.true(includesArray(distinctRoles, ['distinctrole2', 'distinctrole3']))
    t.false(includesArray(distinctRoles, ['distinctrole1']))

    let distinctPermissions = await hakki.getDistinctPermissions()

    // check whether new permissions are included in the distinct permissions
    t.true(includesArray(distinctPermissions, ['distinctperm1', 'distinctperm2', 'distinctperm3']))

    await hakki.removeAllow(['distinctrole2'], ['res1', 'res2'], ['distinctperm1'])
    await hakki.removeAllow(['distinctrole3'], ['res3', 'res4'], ['distinctperm1'])

    distinctPermissions = await hakki.getDistinctPermissions()

    t.true(includesArray(distinctPermissions, ['distinctperm2', 'distinctperm3']))
    t.false(includesArray(distinctPermissions, ['distinctperm1']))
  })

  test.serial(`${type} get users of a role and its parents`, async t => {
    await hakki.allow(['parent1', 'parent2'], ['resource1', 'resource2'], ['permission1', 'permission2'])
    await hakki.allow(['randomRole'], ['randomResource'], ['randomPermission'])

    await hakki.addRoleParents('child1', ['parent1'])
    await hakki.addRoleParents('child2', ['parent1'])
    await hakki.addRoleParents('child3', ['parent2'])

    await hakki.addUserRoles('user1', 'child1')
    await hakki.addUserRoles('user2', 'parent1')
    await hakki.addUserRoles('user3', 'parent1')
    await hakki.addUserRoles('randomUser', 'randomRole')

    const users = await hakki.roleUsersWithParentRoles('child1')
    const users2 = await hakki.roleUsersWithParentRoles(['parent1'])
    const users3 = await hakki.roleUsersWithParentRoles('notExistingRole')

    t.deepEqual(users.sort(), ['user1', 'user2', 'user3'])
    t.deepEqual(users2.sort(), ['user2', 'user3'])
    t.false(users.includes('randomUser'))
    t.is(users3.length, 0)
  })

  test.serial(`${type}: isAllowed requires every requested permission even when roles overlap`, async t => {
    await hakki.allow('editor', 'posts', 'read')
    await hakki.allow('viewer', 'posts', 'read')
    await hakki.addUserRoles('overlap', ['editor', 'viewer'])

    t.true(await hakki.isAllowed('overlap', 'posts', 'read'))
    t.false(await hakki.isAllowed('overlap', 'posts', ['read', 'delete']))
    t.true(await hakki.isAllowed('overlap', 'posts', ['read', 'read']))
    t.false(await hakki.isAllowed('overlap', 'posts', []))

    await hakki.allow('member', 'docs', 'read')
    await hakki.allow('staff', 'docs', 'read')
    await hakki.addRoleParents('staff', 'member')
    await hakki.addUserRoles('inherits', 'staff')

    t.false(await hakki.isAllowed('inherits', 'docs', ['read', 'write']))
    t.true(await hakki.isAllowed('inherits', 'docs', 'read'))
  })

  test.serial(`${type}: wildcard resources require every requested permission`, async t => {
    await hakki.allow('reader', 'files/*', 'read')
    await hakki.allow('reader', 'files/x', 'write')
    await hakki.addUserRoles('wild', 'reader')

    t.false(await hakki.isAllowed('wild', 'files/y', ['read', 'delete']))
    t.true(await hakki.isAllowed('wild', 'files/y', 'read'))
    t.true(await hakki.isAllowed('wild', 'files/x', ['read', 'write']))
    t.false(await hakki.isAllowed('wild', 'files/y', ['read', 'write']))

    await hakki.allow('owner', 'files/*', '*')
    await hakki.addUserRoles('wild-owner', 'owner')
    t.true(await hakki.isAllowed('wild-owner', 'files/y', ['read', 'delete']))
    t.false(await hakki.isAllowed('wild-owner', 'other/y', 'read'))
  })

  test.serial(`${type}: wildcard resources treat every other character literally`, async t => {
    await hakki.allow('api', 'v1.admin/*', 'get')
    await hakki.allow('api', 'a(*', 'get')
    await hakki.allow('api', '*a*a*a*a*a*a*a', 'get')
    await hakki.addUserRoles('literal', 'api')

    t.true(await hakki.isAllowed('literal', 'v1.admin/x', 'get'))
    t.false(await hakki.isAllowed('literal', 'v1Xadmin/x', 'get'))
    t.true(await hakki.isAllowed('literal', 'a(b', 'get'))
    t.false(await hakki.isAllowed('literal', 'zzz', 'get'))

    const start = Date.now()
    t.false(await hakki.isAllowed('literal', 'a'.repeat(2000) + 'b', 'get'))
    t.true(Date.now() - start < 2000)
  })

  test.serial(`${type}: wildcard grants written by v3 are honoured, even mid-deploy`, async t => {
    const { AllowModel } = models(type)
    // a v3 write: no wildcard flag
    const v3Allow = (role, resource, permission) =>
      AllowModel.findOneAndUpdate({ role, resource, permission }, { role, resource, permission }, { upsert: true })

    await v3Allow('legacy', 'legacy:*', 'read')
    await v3Allow('legacy', 'plain', 'read')
    await hakki.addUserRoles('legacy-user', 'legacy')

    t.true(await hakki.isAllowed('legacy-user', 'legacy:1', 'read'))
    t.false(await hakki.isAllowed('legacy-user', 'legacy:1', 'write'))

    // a v3 instance writes another wildcard grant after v4 has already looked up wildcards
    await v3Allow('legacy', 'late:*', 'write')
    t.true(await hakki.isAllowed('legacy-user', 'late:1', 'write'))

    if (type === 'mongoose') {
      const flags = await AllowModel.find({ role: 'legacy' }, null, { lean: true })
      t.deepEqual(
        Object.fromEntries(flags.map(f => [f.resource, f.wildcard])),
        { 'legacy:*': true, plain: false, 'late:*': true }
      )
    }
  })

  test.serial(`${type}: migrate prepares a v3 database`, async t => {
    if (type === 'memory') {
      await hakki.migrate()
      t.pass()
      return
    }

    const { AllowModel, RoleUserModel, RoleParentsModel } = models(type)
    for (const model of [AllowModel, RoleUserModel, RoleParentsModel]) await model.collection.drop().catch(() => {})

    // v3 layout: non-unique indexes, duplicate rows, no wildcard flags
    await AllowModel.collection.createIndex({ role: 1, resource: 1, permission: 1 })
    await RoleUserModel.collection.createIndex({ name: 1, userId: 1 })
    await RoleParentsModel.collection.createIndex({ role: 1 })
    await AllowModel.collection.insertMany([
      { role: 'm', resource: 'r', permission: 'read' },
      { role: 'm', resource: 'r', permission: 'read' },
      { role: 'm', resource: 'w:*', permission: 'read' }
    ])
    await RoleUserModel.collection.insertMany([{ name: 'm', userId: 'mu' }, { name: 'm', userId: 'mu' }])
    await RoleParentsModel.collection.insertMany([{ role: 'mc', parents: ['x'] }, { role: 'mc', parents: ['y', 'x'] }])

    await hakki.migrate()
    await hakki.migrate()

    t.is(await AllowModel.countDocuments({ role: 'm' }), 2)
    t.is(await RoleUserModel.countDocuments({ name: 'm' }), 1)
    t.deepEqual((await RoleParentsModel.find({ role: 'mc' }, null, { lean: true })).map(d => d.parents.sort()), [['x', 'y']])
    t.deepEqual(
      (await AllowModel.find({ role: 'm' }, null, { lean: true })).map(d => [d.resource, d.wildcard]).sort(),
      [['r', false], ['w:*', true]]
    )

    const names = async model => (await model.collection.indexes()).filter(i => i.unique).map(i => i.name)
    t.deepEqual(await names(AllowModel), ['role_resource_permission_unique'])
    t.deepEqual(await names(RoleUserModel), ['name_userId_unique'])
    t.deepEqual(await names(RoleParentsModel), ['role_unique'])

    await t.throwsAsync(AllowModel.collection.insertOne({ role: 'm', resource: 'r', permission: 'read' }), { code: 11000 })
  })

  test.serial(`${type}: concurrent migrate runs agree and lose nothing`, async t => {
    if (type === 'memory') return t.pass()

    const { AllowModel, RoleUserModel, RoleParentsModel } = models(type)
    for (const model of [AllowModel, RoleUserModel, RoleParentsModel]) await model.collection.drop().catch(() => {})

    await AllowModel.collection.createIndex({ role: 1, resource: 1, permission: 1 })
    await RoleParentsModel.collection.createIndex({ role: 1 })
    await AllowModel.collection.insertMany(Array.from({ length: 4 }, () => ({ role: 'c', resource: 'r', permission: 'read' })))
    await RoleParentsModel.collection.insertMany([
      { role: 'cc', parents: ['a'] },
      { role: 'cc', parents: ['b'] },
      { role: 'cc', parents: ['c', 'a'] }
    ])

    await Promise.all(Array.from({ length: 4 }, () => hakki.migrate()))

    t.is(await AllowModel.countDocuments({ role: 'c' }), 1)
    t.deepEqual((await RoleParentsModel.find({ role: 'cc' }, null, { lean: true })).map(d => d.parents.sort()), [['a', 'b', 'c']])
  })

  test.serial(`${type}: migrate rethrows unexpected errors while dropping indexes`, async t => {
    if (type === 'memory') return t.pass()

    const { AllowModel } = models(type)
    const original = AllowModel.collection.dropIndex
    AllowModel.collection.dropIndex = () => Promise.reject(Object.assign(new Error('unauthorized'), { code: 13 }))

    try {
      await t.throwsAsync(hakki.migrate(), { message: 'unauthorized' })
    } finally {
      AllowModel.collection.dropIndex = original
    }
  })

  test.serial(`${type}: hakki-migrate command`, async t => {
    if (type === 'memory') return t.pass()

    const { RoleUserModel } = models(type)
    await RoleUserModel.collection.drop().catch(() => {})
    await RoleUserModel.collection.createIndex({ name: 1, userId: 1 })
    await RoleUserModel.collection.insertMany([{ name: 'cli', userId: 'u' }, { name: 'cli', userId: 'u' }])

    const run = (args, env = {}) => execFileAsync(process.execPath, [require.resolve('../bin/hakki-migrate.js'), ...args], { env: { ...process.env, MONGODB_URI: '', ...env } })

    const ok = await run(['mongodb://localhost:27017/hakki_tests'])
    t.regex(ok.stdout, /v4 layout/)
    t.is(await RoleUserModel.countDocuments({ name: 'cli' }), 1)

    const viaEnv = await run([], { MONGODB_URI: 'mongodb://localhost:27017/hakki_tests' })
    t.regex(viaEnv.stdout, /v4 layout/)

    const usage = await t.throwsAsync(run([]))
    t.regex(usage.stderr, /usage: hakki-migrate/)

    const failed = await t.throwsAsync(run(['not-a-mongodb-uri']))
    t.regex(failed.stderr, /migration failed/)
  })

  test.serial(`${type}: migrate retries when a duplicate lands before the indexes are built`, async t => {
    if (type === 'memory') return t.pass()

    const { AllowModel } = models(type)
    const original = AllowModel.createIndexes
    let calls = 0

    try {
      AllowModel.createIndexes = function () {
        calls++
        if (calls === 1) return Promise.reject(Object.assign(new Error('E11000'), { code: 11000 }))
        return original.apply(this, arguments)
      }
      await hakki.migrate()
      t.is(calls, 2)

      AllowModel.createIndexes = () => Promise.reject(Object.assign(new Error('E11000'), { code: 11000 }))
      await t.throwsAsync(hakki.migrate({ attempts: 2 }), { message: 'E11000' })

      AllowModel.createIndexes = () => Promise.reject(new Error('boom'))
      await t.throwsAsync(hakki.migrate(), { message: 'boom' })
    } finally {
      AllowModel.createIndexes = original
    }
  })

  test.serial(`${type}: query operators are rejected`, async t => {
    await hakki.allow('admin', 'users', ['read', 'delete'])
    await hakki.addUserRoles('alice', 'admin')

    const operator = { $ne: null }
    const calls = [
      () => hakki.isAllowed(operator, 'users', 'delete'),
      () => hakki.isAllowed('alice', operator, 'read'),
      () => hakki.isAllowed('alice', 'users', [operator]),
      () => hakki.hasRole({ $gt: '' }, 'admin'),
      () => hakki.hasRole('alice', operator),
      () => hakki.isRole(operator, 'admin'),
      () => hakki.userRoles(operator),
      () => hakki.roleUsers(operator),
      () => hakki.roleUsersWithParentRoles(operator),
      () => hakki.roleUsersIncludingInheritedRoles(operator),
      () => hakki.addUserRoles(operator, 'admin'),
      () => hakki.removeUserRoles(operator, 'admin'),
      () => hakki.removeRole(operator),
      () => hakki.removeResource(operator),
      () => hakki.allow('admin', operator, 'read'),
      () => hakki.allow({ roles: 'admin', allows: 'nope' }),
      () => hakki.removeAllow(operator, 'users', 'read'),
      () => hakki.allowedPermissions(operator, 'users'),
      () => hakki.areAnyRolesAllowed([operator], 'users', ['read']),
      () => hakki.whatResources(operator),
      () => hakki.whatResources('admin', [operator]),
      () => hakki.addRoleParents(operator, 'admin'),
      () => hakki.removeRoleParents(operator),
      () => hakki.removeRoleParents('admin', [operator]),
      () => hakki.isAllowed(null, 'users', 'read'),
      () => hakki.isAllowed(NaN, 'users', 'read')
    ]

    for (const call of calls) await t.throwsAsync(call, { instanceOf: TypeError })

    t.true(await hakki.isAllowed('alice', 'users', 'delete'))
    t.deepEqual(await hakki.whatResources('admin', 'read'), ['users'])
  })

  test.serial(`${type}: identifiers may be numbers, bigints or ObjectIds`, async t => {
    const id = new mongoose.Types.ObjectId()

    await hakki.allow('numeric', 'res', 'read')
    await hakki.addUserRoles(id, 'numeric')
    await hakki.addUserRoles(10n, 'numeric')

    t.true(await hakki.isAllowed(id, 'res', 'read'))
    t.true(await hakki.isAllowed(id.toHexString(), 'res', 'read'))
    t.true(await hakki.isAllowed('10', 'res', 'read'))
    t.false(await hakki.areAnyRolesAllowed([], 'res', 'read'))
    t.true(await hakki.areAnyRolesAllowed('numeric', 'res', 'read'))
    t.false(await hakki.hasRole(id, []))
  })

  test.serial(`${type}: allow accepts a single bulk request object`, async t => {
    await hakki.allow({ roles: 'bulk', allows: [{ resources: 'res', permissions: ['a', 'b'] }] })
    await hakki.addUserRoles('bulk-user', 'bulk')

    t.true(await hakki.isAllowed('bulk-user', 'res', ['a', 'b']))
  })

  test.serial(`${type}: duplicate grants cannot widen permissions`, async t => {
    await Promise.all(Array.from({ length: 20 }, () => hakki.allow('dup', 'res', 'read')))
    await Promise.all(Array.from({ length: 20 }, () => hakki.addUserRoles('dup-user', 'dup')))
    await models(type).AllowModel.findOneAndUpdate(
      { role: 'dup', resource: 'res', permission: 'read' },
      { role: 'dup', resource: 'res', permission: 'read' },
      { upsert: true }
    )

    t.false(await hakki.isAllowed('dup-user', 'res', ['read', 'write']))
    t.false(await hakki.areAnyRolesAllowed(['dup'], 'res', ['read', 'write']))
    t.true(await hakki.areAnyRolesAllowed(['dup'], 'res', ['read']))
    t.deepEqual(await hakki.userRoles('dup-user'), ['dup'])
  })

  test.serial(`${type}: inherited role lookups do not leak to sibling roles`, async t => {
    await hakki.addRoleParents('c1', ['root', 'p2'])
    await hakki.addRoleParents('c3', 'p2')
    await hakki.addUserRoles('eve', 'c3')
    await hakki.addUserRoles('carol', 'c1')

    t.false(await hakki.isRole('eve', 'root'))
    t.true(await hakki.isRole('eve', 'p2'))
    t.true(await hakki.isRole('carol', 'root'))

    await hakki.addRoleParents('r', 'gp')
    await hakki.addRoleParents('sib', 'gp')
    await hakki.addUserRoles('frank', 'sib')

    t.deepEqual(await hakki.roleUsersIncludingInheritedRoles('r'), [])
    t.deepEqual(await hakki.roleUsersIncludingInheritedRoles('gp'), ['frank'])
  })

  test.serial(`${type}: role parent cycles terminate`, async t => {
    await hakki.allow('cycle-a', 'res', 'a')
    await hakki.allow('cycle-b', 'res', 'b')
    await hakki.addRoleParents('cycle-a', 'cycle-b')
    await hakki.addRoleParents('cycle-b', 'cycle-a')
    await hakki.addUserRoles('cyclist', 'cycle-a')

    t.true(await hakki.isAllowed('cyclist', 'res', ['a', 'b']))
    t.true(await hakki.isRole('cyclist', 'cycle-b'))
    t.deepEqual((await hakki.roleUsersIncludingInheritedRoles('cycle-b')), ['cyclist'])
  })

  test.serial(`${type}: allowedPermissions handles special resource names`, async t => {
    await hakki.allow('special', '__proto__', 'read')
    await hakki.addUserRoles('special-user', 'special')

    const perms = await hakki.allowedPermissions('special-user', ['__proto__', 'constructor'])

    t.is(Object.getPrototypeOf(perms), Object.prototype)
    t.deepEqual(Object.getOwnPropertyDescriptor(perms, '__proto__').value, ['read'])
    t.deepEqual(perms.constructor, [])
    t.is({}.read, undefined)
  })

  test.serial(`${type}: returned documents cannot mutate stored state`, async t => {
    const doc = await hakki.addRoleParents('frozen', 'base')
    doc.parents.push('admin')

    await hakki.allow('admin', 'res', 'secret')
    await hakki.addUserRoles('mutator', 'frozen')

    t.false(await hakki.isAllowed('mutator', 'res', 'secret'))
  })

  test.serial(`${type} roleUsersIncludingInheritedRoles`, async t => {
    await hakki.allow(['grandparent1'], ['resource1'], ['permission1'])
    await hakki.allow(['parent1'], ['resource2'], ['permission2'])
    await hakki.allow(['child1'], ['resource3'], ['permission3'])

    await hakki.addRoleParents('parent1', ['grandparent1'])
    await hakki.addRoleParents('child1', ['parent1'])

    await hakki.addUserRoles('user-parent1', 'parent1')
    await hakki.addUserRoles('user-grandparent1', 'grandparent1')
    await hakki.addUserRoles('user-child1', 'child1')
    await hakki.addUserRoles('randomUser', 'randomRole')

    const usersOfChildRole = await hakki.roleUsersIncludingInheritedRoles('child1')
    const usersOfParentRole = await hakki.roleUsersIncludingInheritedRoles('parent1')
    const usersOfGrandParentRole = await hakki.roleUsersIncludingInheritedRoles('grandparent1')
    const usersOfChildRoleArrayUsage = await hakki.roleUsersIncludingInheritedRoles(['child1'])
    const empty = await hakki.roleUsersIncludingInheritedRoles('notExistingRole')

    t.deepEqual(usersOfChildRole.sort(), ['user-child1'])
    t.deepEqual(usersOfParentRole.sort(), ['user-child1', 'user-parent1'])
    t.deepEqual(usersOfGrandParentRole.sort(), ['user-child1', 'user-grandparent1', 'user-parent1'])
    t.deepEqual(usersOfChildRoleArrayUsage, ['user-child1'])
    t.is(empty.length, 0)
  })
}

test.afterEach(async t => {
  for (const type of ['memory', 'mongoose']) {
    const typeModels = models(type)

    await typeModels.AllowModel.deleteMany({})
    await typeModels.RoleUserModel.deleteMany({})
    await typeModels.RoleParentsModel.deleteMany({})
    await typeModels.UserModel.deleteMany({})
  }
})
