export type ShopProduct = { id: number; price: number; stock: number };
export type ShopSettings = {
  delivery_fee: number;
  free_delivery_from: number;
  pickup_enabled: boolean;
  max_quantity_per_line: number;
};
export type ShopCatalog = { products: ShopProduct[]; settings: ShopSettings };
export type ShopCartLine = { product: ShopProduct; quantity: number };
export type CartReconciliation = {
  cart: ShopCartLine[];
  changed: boolean;
  changes: {
    removed: number;
    quantityReduced: number;
    priceChanged: number;
    stockChanged: number;
    deliveryChanged: boolean;
  };
};

export function reconcileCart(
  cart: ShopCartLine[],
  previousCatalog: ShopCatalog | null,
  freshCatalog: ShopCatalog,
): CartReconciliation;
export function readStoredValue(key: string, storages: Storage[]): string | null;
export function writeStoredValue(key: string, value: string, storages: Storage[]): boolean;
export function removeStoredValue(key: string, storages: Storage[]): boolean;
