import type { Product } from "../../../../../shared/types/product";

export type AdminPackingPolicy = NonNullable<Product["packingPolicy"]> & {
  maxStackLoadGrams?: number;
  measurementBasisConfirmed?: boolean;
  verifyPackingRules?: boolean;
};

export type AdminProductVariant = NonNullable<Product["variants"]>[number] & {
  packingPolicy?: AdminPackingPolicy;
};

export type AdminProduct = Partial<
  Omit<
    Product,
    | "_id"
    | "slug"
    | "images"
    | "views"
    | "salesCount"
    | "ratingsAverage"
    | "ratingsCount"
    | "createdAt"
    | "updatedAt"
  > & {
    hasVariants?: boolean;
    variantAttributes?: Product["variantAttributes"];
    packingPolicy?: AdminPackingPolicy;
    variants?: AdminProductVariant[];
  }
>;