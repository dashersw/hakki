const AllowModel = require('./allow')
const RoleUserModel = require('./role-user')
const RoleParentsModel = require('./role-parents')
const UserModel = require('./user')

// indexes created by v3 (and by unreleased v4 builds) that conflict with the v4 ones
const legacyIndexes = [
  [AllowModel, 'role_1_resource_1_permission_1'],
  [AllowModel, 'role_1_wildcard_1'],
  [RoleUserModel, 'name_1_userId_1'],
  [RoleParentsModel, 'role_1']
]

// codes MongoDB returns when the collection or the index is already gone
const ALREADY_GONE = [26, 27]

/**
 * Groups of duplicate documents. Every run keeps the document with the lowest _id, so
 * concurrent runs agree on which one survives.
 */
function duplicateGroups (model, keys, extra = {}) {
  return model
    .aggregate()
    .group({ _id: Object.fromEntries(keys.map(k => [k, '$' + k])), keep: { $min: '$_id' }, ids: { $push: '$_id' }, n: { $sum: 1 }, ...extra })
    .match({ n: { $gt: 1 } })
    .allowDiskUse(true)
}

const removeOthers = (model, group) =>
  model.deleteMany({ $and: [{ _id: { $in: group.ids } }, { _id: { $ne: group.keep } }] })

async function dedupe (model, keys) {
  for (const group of await duplicateGroups(model, keys)) await removeOthers(model, group)
}

async function mergeRoleParents () {
  for (const group of await duplicateGroups(RoleParentsModel, ['role'], { parents: { $push: '$parents' } })) {
    const parents = [...new Set(group.parents.flat())]
    await RoleParentsModel.updateOne({ _id: group.keep }, { $addToSet: { parents: { $each: parents } } })
    await removeOthers(RoleParentsModel, group)
  }
}

async function cleanUp () {
  await dedupe(AllowModel, ['role', 'resource', 'permission'])
  await dedupe(RoleUserModel, ['name', 'userId'])
  await dedupe(UserModel, ['userId'])
  await mergeRoleParents()

  for (const [model, name] of legacyIndexes) {
    await model.collection.dropIndex(name).catch(err => {
      if (!ALREADY_GONE.includes(err.code)) throw err
    })
  }

  // filters are exact so a v3 write landing in between is never mislabelled
  await AllowModel.updateMany({ wildcard: null, resource: /\*/ }, { $set: { wildcard: true } })
  await AllowModel.updateMany({ wildcard: null, resource: { $not: /\*/ } }, { $set: { wildcard: false } })
}

/**
 * Brings a v3 database to the v4 layout. Idempotent: running it again, or from several
 * processes at once, changes nothing further.
 */
module.exports = async function migrate ({ attempts = 5 } = {}) {
  for (let attempt = 1; ; attempt++) {
    await cleanUp()

    try {
      for (const model of [AllowModel, RoleUserModel, RoleParentsModel, UserModel]) await model.createIndexes()
      return
    } catch (err) {
      // a duplicate written by a v3 instance since the clean-up: clean up again
      if (err.code !== 11000 || attempt >= attempts) throw err
    }
  }
}
