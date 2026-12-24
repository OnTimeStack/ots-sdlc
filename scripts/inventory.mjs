export function reconcile(inventory, ids) {
  const expected = inventory.cases;
  return (
    inventory.version === 1 &&
    Array.isArray(expected) &&
    expected.length > 0 &&
    new Set(expected).size === expected.length &&
    new Set(ids).size === ids.length &&
    expected.length === ids.length &&
    expected.every((id) => ids.includes(id))
  );
}
