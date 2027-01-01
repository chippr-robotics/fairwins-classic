/** A seed's public name (seedId.js), short enough to compare by eye. */
export const keyName = (id) => (id ? `Key ${id.slice(0, 4)} ${id.slice(4, 8)}` : 'Key without a name')
