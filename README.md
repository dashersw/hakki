# hakki

**An opinionated, modern, and scalable alternative to node_acl.**

## Features

- Provides the same functionality with [node_acl](https://github.com/OptimalBits/node_acl) except for `middleware`
- Works with promises and async/await out of the box instead of callbacks
- Requires and works with mongoose
- Built specifically for MongoDB with aggregation features
- Scalable architecture to support millions of operations
- Supports wildcard resources (`posts/*`, where each `*` matches one or more characters) for a lighter database

## Breaking changes in v4

v4 is a security release. Upgrade from any earlier version.

- **Input validation.** User ids, roles, resources and permissions must be strings, finite numbers, bigints or ObjectIds. Anything else (objects such as `{ $ne: null }`, `null`, `NaN`) throws a `TypeError`, where earlier versions passed it straight into MongoDB queries. User ids are stored and returned as strings in both backends.
- **`isAllowed` requires every requested permission.** Earlier versions counted matching grant rows, so two roles granting `read` satisfied a request for `['read', 'delete']`. Requesting an empty list of permissions now returns `false`.
- **Wildcard resources are glob patterns, not regular expressions.** Each `*` matches one or more characters, and every other character is literal (`v1.admin/*` no longer matches `v1Xadmin/x`). Wildcard grants also require every requested permission and combine with exact grants. A `*` permission on a wildcard resource grants every permission on matching resources.
- **Wildcard grants are flagged.** Grants whose resource contains `*` are stored with `wildcard: true` (and every other grant with `wildcard: false`), indexed by role, so wildcard checks only read wildcard rows. Grants written by v3 are read too and flagged on first use; the migration (see below) flags them all at once.
- **`isRole` and `roleUsersIncludingInheritedRoles` no longer include sibling roles.** Earlier versions on the mongoose backend also counted roles that only shared another parent with a child role.
- **`areAnyRolesAllowed`** no longer treats duplicate grant rows as distinct permissions.
- **Unique indexes** on `acl_allows` (`role`, `resource`, `permission`), `acl_role_users` (`name`, `userId`) and `acl_role_parents` (`role`) stop concurrent writes from creating duplicate rows.
- **In-memory backend:** role parent cycles no longer recurse forever, and returned documents are copies that cannot change the stored ACL.

## Migrating from v3 to v4

Follow these steps in order. Steps 1 and 2 are code changes. Step 3 is a one-time database migration and applies only to the mongoose backend: in-memory users can stop after step 2.

### Step 1: Pass plain values

Everything you pass as a user id, role, resource or permission must be a string or a number (bigints and ObjectIds work too). If you pass request input straight through, such as `req.query.userId`, make sure it is a string and not an object.

If you use numeric user ids with the in-memory backend, note that functions such as `roleUsers` now return them as strings, as the mongoose backend always did.

### Step 2: Check your wildcard resources

If any of your grants use regular expression syntax in the resource (`.`, `+`, `(...)` and so on), rewrite them with `*`. In v4 each `*` matches one or more characters and every other character is literal.

### Step 3: Migrate the database (mongoose backend only)

The migration does the following:

- removes duplicate rows that v3 could create under concurrent writes (duplicate role-parent documents are merged, so no inheritance is lost);
- drops the v3 indexes;
- marks which grants are wildcard grants;
- builds the v4 indexes, including the unique ones.

There are three ways to run it, and all three do exactly the same thing. Pick whichever fits how you deploy. Each one is safe to run as many times as you like, including from several machines at once: once the database is migrated, running it again changes nothing.

**Option A: from your code, with `hakki.migrate()`**

Call it once after connecting, for example in a startup or release script:

```js
const mongoose = require('mongoose')
const hakki = require('hakki')({ backend: 'mongoose' })

await mongoose.connect('mongodb://localhost:27017/acl')
await hakki.migrate()
```

**Option B: from a CI/CD pipeline, with the `hakki-migrate` command**

hakki ships a command that connects, migrates and exits. It exits with a non-zero code on failure, so a failed migration fails the pipeline step. Run it from your project, where `mongoose` is installed:

```bash
npx hakki-migrate "mongodb://user:pass@host:27017/acl"

# or take the connection string from the environment
MONGODB_URI="mongodb://user:pass@host:27017/acl" npx hakki-migrate
```

**Option C: by hand, with the mongosh script**

For running the migration directly against the database, without Node.js:

```bash
mongosh "mongodb://user:pass@host:27017/acl" node_modules/hakki/scripts/migrate-v3-to-v4.mongosh.js
```

If hakki is not installed where you run `mongosh`, copy [`scripts/migrate-v3-to-v4.mongosh.js`](scripts/migrate-v3-to-v4.mongosh.js) from this repository.

Each option prints `hakki: database is on the v4 layout` when it is done.

### Rolling deploys

v3 and v4 instances can share the same database while you roll out, so you do not need downtime:

1. Deploy v4 to your instances as usual. v4 gives correct answers on an unmigrated database: it ignores duplicate rows when checking permissions, and it reads wildcard grants written by v3 instances and marks them as it goes.
2. Run the migration (step 3) once the last v3 instance is gone. You can also run it during the rollout: if a v3 instance writes a duplicate in the meantime, the migration cleans up again and retries.

Until the migration has run, the old v3 indexes stay in place alongside the new ones. If the database still has duplicate rows, Mongoose cannot build the new unique indexes and reports this through the model's `index` event. Neither affects access checks, and the migration clears both.

## Breaking changes in v3

- Minimum Node.js version is now `20.19.0`
- Supported mongoose peer versions are now `^7`, `^8`, and `^9`
- `mongoose` versions `^5` and `^6` are no longer supported
- Deletion responses now align with modern mongoose driver semantics (`acknowledged`, `deletedCount`)

## Migrating from v2 to v3

- Upgrade Node.js runtime to `>=20.19.0`
- Upgrade mongoose to `^7.0.0` or newer (`^8`/`^9` are also supported)
- If your code checks deletion responses from `removeAllow` or one-argument `removeRoleParents`, update checks from `n`/`ok` to `acknowledged`/`deletedCount`

## Migrating from v1 to v2

As of version 2 hakki runs with an in-memory backend by default. This means mongoose is an optional dependency, and one can use hakki in projects that don't use MongoDB. This is particularly useful for unit testing purposes where hakki is required but running MongoDB isn't feasible.

In-memory backend is now the default and users are required to import and then call hakki with an options object. Check out [Providing mongoose](#providing-mongoose) for instructions on how to use the mongoose backend. Simply requiring hakki without calling it with an options object will result in the default behavior of using in-memory backend.

## Motivation

[node_acl](https://github.com/OptimalBits/node_acl) is great until you need to scale it with MongoDB. It's originally built for redis, and MongoDB backend is problematic at scale where you modify the same document that holds 200,000 properties in it. The fact that it works on a MongoDB connection makes it hard to operate it with clusters, as well.

hakki addresses these concerns, respects your MongoDB connection logic with [mongoose](http://mongoosejs.com), and offers a modern, scalable experience both during development and for your infrastructure.

## Usage

### Installation

```bash
npm install hakki
```

### Providing mongoose

Since mongoose and MongoDB in general has a lot of connection options, and hakki only wants to focus on ACL, it expects you to have a working mongoose connection. It will create four collections in the database of your connection: `acl_allows`, `acl_role_parents`, `acl_role_users` and `acl_users`.

Just require mongoose and connect to database however you wish:

```js
const mongoose = require('mongoose')
const hakki = require('hakki')({ backend: 'mongoose' })

mongoose.connect('mongodb://localhost:27017/acl')
```

After this point, hakki is ready to use.

### Example

```js
await hakki.allow(['developer', 'guest'], ['branches', 'tags'], ['list', 'fetch'])
await hakki.allow('master', ['branches', 'tags'], 'push')
await hakki.addRoleParents('master', ['developer', 'guest'])
await hakki.addUserRoles('user1', 'master')

let perms = await hakki.allowedPermissions('user1', ['branches', 'tags'])
console.log(perms)
/*
{
tags: [ 'fetch', 'push', 'list' ],
branches: [ 'fetch', 'push', 'list' ]
}
*/
```

## API

Hakki supports the same API footprint as [node_acl](https://github.com/OptimalBits/node_acl) with the following functions:

- addUserRoles
- removeUserRoles
- userRoles
- roleUsers
- hasRole
- removeRole
- allow
- removeAllow
- allowedPermissions
- isAllowed
- areAnyRolesAllowed
- whatResources
- removeResource
- addRoleParents
- removeRoleParents
- isRole
- getDistinctRoles
- getDistinctPermissions

  isRole is a new API that mimicks the behavior of a hasRole call for a user for parent roles as well. Technically when one uses `addRoleParents`, a child role attains an `is-a` relationship with the parent. However, this isn't reflected in `userRoles` or `hasRole`, but in `isAllowed` or `allowedPermissions`. `isRole` is introduced to at least partially cover for this.

  getDistinctRoles & getDistinctPermissions are added as helper functions to be able to check the possible options before creating new roles and permissions.

All the functions use promises and no callbacks. So if you rely on callbacks with node_acl, then you will have to refactor your code to use promises, and better yet, async / await.

Also, currently there's no Express middleware support.

Please refer to [node_acl](https://github.com/OptimalBits/node_acl)'s [README](https://github.com/OptimalBits/node_acl/blob/master/README.md#documentation) for detailed documentation.

## MIT License

Copyright (c) 2018 Armagan Amcalar

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
