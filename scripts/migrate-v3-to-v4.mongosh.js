/* global db, print */
/*
 * hakki v3 -> v4 database migration for mongosh. Same steps as hakki.migrate() and
 * `npx hakki-migrate`; safe to run repeatedly and from several shells at once.
 *
 *   mongosh "mongodb://host:27017/db" node_modules/hakki/scripts/migrate-v3-to-v4.mongosh.js
 */
(function () {
  const ALREADY_GONE = [26, 27]

  // every run keeps the document with the lowest _id, so concurrent runs agree
  function duplicateGroups (coll, keys, extra) {
    return coll.aggregate([
      { $group: Object.assign({ _id: Object.fromEntries(keys.map(k => [k, '$' + k])), keep: { $min: '$_id' }, ids: { $push: '$_id' }, n: { $sum: 1 } }, extra || {}) },
      { $match: { n: { $gt: 1 } } }
    ], { allowDiskUse: true }).toArray()
  }

  function removeOthers (coll, group) {
    coll.deleteMany({ $and: [{ _id: { $in: group.ids } }, { _id: { $ne: group.keep } }] })
  }

  function cleanUp () {
    for (const [coll, keys] of [
      [db.acl_allows, ['role', 'resource', 'permission']],
      [db.acl_role_users, ['name', 'userId']],
      [db.acl_users, ['userId']]
    ]) {
      duplicateGroups(coll, keys).forEach(group => removeOthers(coll, group))
    }

    duplicateGroups(db.acl_role_parents, ['role'], { parents: { $push: '$parents' } }).forEach(group => {
      const parents = [...new Set(group.parents.flat())]
      db.acl_role_parents.updateOne({ _id: group.keep }, { $addToSet: { parents: { $each: parents } } })
      removeOthers(db.acl_role_parents, group)
    })

    for (const [coll, name] of [
      [db.acl_allows, 'role_1_resource_1_permission_1'],
      [db.acl_allows, 'role_1_wildcard_1'],
      [db.acl_role_users, 'name_1_userId_1'],
      [db.acl_role_parents, 'role_1']
    ]) {
      try {
        coll.dropIndex(name)
      } catch (err) {
        if (!ALREADY_GONE.includes(err.code)) throw err
      }
    }

    db.acl_allows.updateMany({ wildcard: null, resource: /\*/ }, { $set: { wildcard: true } })
    db.acl_allows.updateMany({ wildcard: null, resource: { $not: /\*/ } }, { $set: { wildcard: false } })
  }

  // the same indexes the v4 mongoose schemas declare
  function createIndexes () {
    db.acl_allows.createIndex({ role: 1, resource: 1, permission: 1 }, { unique: true, name: 'role_resource_permission_unique' })
    db.acl_allows.createIndex({ resource: 1, role: 1, permission: 1 })
    db.acl_allows.createIndex({ permission: 1 })
    db.acl_allows.createIndex({ role: 1, wildcard: 1 }, { name: 'role_wildcard' })
    db.acl_role_users.createIndex({ name: 1, userId: 1 }, { unique: true, name: 'name_userId_unique' })
    db.acl_role_users.createIndex({ userId: 1 })
    db.acl_role_parents.createIndex({ role: 1 }, { unique: true, name: 'role_unique' })
    db.acl_role_parents.createIndex({ parents: 1 })
    db.acl_users.createIndex({ userId: 1 }, { unique: true })
  }

  for (let attempt = 1; ; attempt++) {
    cleanUp()
    try {
      createIndexes()
      print('hakki: database is on the v4 layout')
      return
    } catch (err) {
      // a duplicate written by a v3 instance since the clean-up: clean up again
      if (err.code !== 11000 || attempt >= 5) throw err
    }
  }
})()
