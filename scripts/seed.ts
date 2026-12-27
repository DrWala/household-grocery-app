import { seedAccounts } from '../src/server/seed.ts'
import { openLocalDb } from './local-db.ts'

const { db, dispose } = await openLocalDb()
await seedAccounts(db)
console.log('Seeded 2 households and 4 invented people into the LOCAL database.')
await dispose()
