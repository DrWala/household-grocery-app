/** Whether the bottom tab bar shows. Screens with their own Done or Clear bar hide it, so small phones keep the room. */
export const showsTabs = (parts: string[]): boolean => parts[0] !== 'need' && !(parts[0] === 'place' && parts[2] === 'finish')
