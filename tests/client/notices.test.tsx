import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { Notices } from '../../src/client/Notices'
import { GroceryDb } from '../../src/client/db/db'

let db: GroceryDb
beforeEach(() => { db = new GroceryDb(`notices-${Math.random()}`) })

it('shows nothing when there is nothing to say', () => {
  const { container } = render(<Notices db={db} householdId="h1" />)
  expect(container.textContent).toBe('')
})

it('tells the person in plain words about a refused change, and lets them dismiss it', async () => {
  await db.meta.put({ key: 'notices', value: [
    { id: 'a', householdId: 'h1', message: 'This change pointed at something that no longer exists, so it was skipped.', at: 1 },
    { id: 'b', householdId: 'h2', message: 'Another household\'s message', at: 1 },
  ] })
  render(<Notices db={db} householdId="h1" />)
  expect(await screen.findByText(/no longer exists/)).toBeTruthy()
  expect(screen.queryByText(/another household/i)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
  await waitFor(() => expect(screen.queryByText(/no longer exists/)).toBeNull())
  expect(((await db.meta.get('notices'))!.value as unknown[]).length).toBe(1)
})
