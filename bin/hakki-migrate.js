#!/usr/bin/env node
/*
 * Brings a hakki v3 database to the v4 layout. Same steps as hakki.migrate(); safe to run
 * repeatedly and from several machines at once, so it fits a CI/CD step.
 *
 *   npx hakki-migrate mongodb://host:27017/db
 *   MONGODB_URI=mongodb://host:27017/db npx hakki-migrate
 */
const uri = process.argv[2] || process.env.MONGODB_URI

if (!uri) {
  console.error('usage: hakki-migrate <mongodb-uri>   (or set MONGODB_URI)')
  process.exit(1)
}

const mongoose = require('mongoose')
// migrate() builds the indexes itself, after removing what stands in their way
mongoose.set('autoIndex', false)

const hakki = require('..')({ backend: 'mongoose' })

async function main () {
  await mongoose.connect(uri)
  try {
    await hakki.migrate()
    console.log('hakki: database is on the v4 layout')
  } finally {
    await mongoose.disconnect()
  }
}

main().catch(err => {
  console.error(`hakki: migration failed: ${err.message}`)
  process.exit(1)
})
