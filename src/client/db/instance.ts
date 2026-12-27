import { GroceryDb } from './db'

/** The one database the running app uses. Tests make their own with other names. */
export const db = new GroceryDb()
