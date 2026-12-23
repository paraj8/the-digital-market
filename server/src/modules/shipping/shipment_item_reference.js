const idString = (value) => {
  const reference = value?._id ?? value;
  return reference == null ? null : String(reference);
};

const normalizeItemIndex = (value) => {
  if (Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) {
    return Number(value);
  }
  return null;
};

const resolveOrderItemReference = (order, snapshot) => {
  const productId = idString(snapshot?.productId ?? snapshot?.product);
  if (productId == null) {
    return null;
  }

  const variantId = idString(snapshot?.variantId);
  const items = Array.isArray(order?.items) ? order.items : [];
  const matches = (item) =>
    idString(item?.product) === productId &&
    idString(item?.variantId) === variantId;
  const requestedIndex = normalizeItemIndex(snapshot?.orderItemIndex);

  if (
    requestedIndex !== null &&
    requestedIndex < items.length &&
    matches(items[requestedIndex])
  ) {
    return {
      orderItemIndex: requestedIndex,
      item: items[requestedIndex],
    };
  }

  const candidates = items
    .map((item, orderItemIndex) => ({ item, orderItemIndex }))
    .filter(({ item }) => matches(item));
  return candidates.length === 1 ? candidates[0] : null;
};

module.exports = { resolveOrderItemReference };
