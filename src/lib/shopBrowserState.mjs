export function reconcileCart(cart, previousCatalog, freshCatalog) {
  if (!freshCatalog || !Array.isArray(freshCatalog.products) || !freshCatalog.settings) {
    throw new TypeError("Invalid live shop catalogue");
  }
  const productsById = new Map(freshCatalog.products.map((product) => [Number(product.id), product]));
  const nextCart = [];
  const changes = { removed: 0, quantityReduced: 0, priceChanged: 0, stockChanged: 0, deliveryChanged: false };

  for (const line of cart) {
    const oldProduct = line?.product;
    const quantity = Number(line?.quantity);
    if (!oldProduct || !Number.isSafeInteger(quantity) || quantity <= 0) {
      changes.removed += 1;
      continue;
    }
    const liveProduct = productsById.get(Number(oldProduct.id));
    if (!liveProduct) {
      changes.removed += 1;
      continue;
    }
    const liveStock = Math.max(0, Math.trunc(Number(liveProduct.stock) || 0));
    if (Number(oldProduct.stock) !== liveStock) changes.stockChanged += 1;
    if (Number(oldProduct.price) !== Number(liveProduct.price)) changes.priceChanged += 1;
    const maxPerLine = Math.max(1, Math.trunc(Number(freshCatalog.settings.max_quantity_per_line) || 200));
    const adjustedQuantity = Math.min(quantity, liveStock, maxPerLine);
    if (adjustedQuantity < quantity) changes.quantityReduced += 1;
    if (adjustedQuantity > 0) nextCart.push({ product: liveProduct, quantity: adjustedQuantity });
    else changes.removed += 1;
  }

  if (previousCatalog?.settings) {
    const oldSettings = previousCatalog.settings;
    const newSettings = freshCatalog.settings;
    changes.deliveryChanged = ["delivery_fee", "free_delivery_from", "pickup_enabled"]
      .some((key) => Number(oldSettings[key]) !== Number(newSettings[key]));
  }
  const changed = Object.values(changes).some((value) => typeof value === "number" ? value > 0 : value);
  return { cart: nextCart, changes, changed };
}

export function readStoredValue(key, storages) {
  for (const storage of storages) {
    try {
      const value = storage.getItem(key);
      if (value !== null) return value;
    } catch {
      // Try the next available storage; browser privacy modes can disable either store.
    }
  }
  return null;
}

export function writeStoredValue(key, value, storages) {
  let saved = false;
  for (const storage of storages) {
    try {
      storage.setItem(key, value);
      saved = true;
    } catch {
      // Continue so session storage can serve as a fallback for blocked local storage.
    }
  }
  return saved;
}

export function removeStoredValue(key, storages) {
  let removed = false;
  for (const storage of storages) {
    try {
      storage.removeItem(key);
      removed = true;
    } catch {
      // The caller can still continue; storage is only a retry aid.
    }
  }
  return removed;
}
