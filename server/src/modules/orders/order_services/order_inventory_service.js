const Product = require("../../products/products_model");
const Cart = require("../../carts/cart_model");
const inventoryService = require("../../inventory/inventory_service");

const resolveVariant = (product, item) =>
  item.variant ||
  (item.variantId
    ? product.variants.id(item.variantId)
    : null);

const checkAvailableStock = async (
  product,
  variant,
  quantity,
  itemTitle,
  session = null
) => {
  const stock =
    product.inventoryMode === "warehouse"
      ? await inventoryService.getAvailableStock(
          product._id,
          variant?._id ?? null,
          session
        )
      : variant
        ? variant.stock
        : product.stock;
  if (
    (product.inventoryMode === "warehouse" ||
      (product.trackInventory && !product.allowBackorder)) &&
    (stock <= 0 || quantity > stock)
  ) {
    const error = new Error(
      stock > 0
        ? `Only ${stock} units available for ${itemTitle}`
        : `${itemTitle} is out of stock`
    );
    error.statusCode = 409;
    error.code = "ORDER_STOCK_UNAVAILABLE";
    throw error;
  }
};

const validateCheckoutInventory = async (checkoutItems, session = null) => {
  for (const item of checkoutItems) {
    const product = item.product;
    if (!product) {
      throw new Error("Product no longer exists");
    }
    if (!product.isActive) {
      throw new Error(`${product.title} is not available`);
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error("Invalid product quantity");
    }

    const variant = resolveVariant(product, item);
    if (item.variantId && !variant) {
      throw new Error(`${product.title} variant is no longer available`);
    }
    if (product.hasVariants && !variant) {
      throw new Error(`Select a variant for ${product.title}`);
    }
    if (variant && (!product.hasVariants || !variant.isActive)) {
      throw new Error(`${product.title} variant is not available`);
    }

    await checkAvailableStock(
      product,
      variant,
      item.quantity,
      product.title,
      session
    );
  }
};

const validateOrderInventory = async (order, session = null) => {
  for (const item of order.items) {
    let productQuery = Product.findById(item.product);
    if (session) {
      productQuery = productQuery.session(session);
    }
    const product = await productQuery;
    if (!product || !product.isActive) {
      throw new Error(`${item.title} is no longer available`);
    }

    const variant = item.variantId
      ? product.variants.id(item.variantId)
      : null;
    if (product.hasVariants && !variant) {
      throw new Error(`Select a valid variant for ${item.title}`);
    }
    if (item.variantId && (!variant || !variant.isActive)) {
      throw new Error(`${item.title} variant is no longer available`);
    }
    if (!order.reservationRequired || item.inventoryMode !== "warehouse") {
      await checkAvailableStock(
        product,
        variant,
        item.quantity,
        item.title,
        session
      );
    }
  }
};

const reduceOrderStock = async (order, session = null) => {
  const warehouseProducts = new Set();
  for (const item of order.items) {
    let productQuery = Product.findById(item.product);
    if (session) {
      productQuery = productQuery.session(session);
    }
    const product = await productQuery;
    if (!product) {
      throw new Error(`${item.title} is no longer available`);
    }

    const variant = item.variantId
      ? product.variants.id(item.variantId)
      : null;
    if (product.hasVariants && !variant) {
      throw new Error(`Select a valid variant for ${item.title}`);
    }
    if (item.variantId && (!variant || !variant.isActive)) {
      throw new Error(`${item.title} variant is no longer available`);
    }

    const quantity = item.quantity;
    if (
      order.reservationRequired &&
      item.inventoryMode !== "warehouse" &&
      product.inventoryMode === "warehouse"
    ) {
      const error = new Error(
        `Warehouse reservation is missing for ${item.title}.`
      );
      error.statusCode = 409;
      error.code = "RESERVATION_ORDER_CONFLICT";
      throw error;
    }
    if (order.reservationRequired && item.inventoryMode === "warehouse") {
      item.stockDeductedQuantity = quantity;
      warehouseProducts.add(String(product._id));
      const result = await Product.updateOne(
        {
          _id: item.product,
          isActive: true,
          ...(variant
            ? {
                variants: {
                  $elemMatch: {
                    _id: variant._id,
                    isActive: true,
                  },
                },
              }
            : {}),
        },
        { $inc: { salesCount: quantity } },
        { session }
      );
      if (!result.matchedCount) {
        throw new Error(`${item.title} is no longer available`);
      }
      continue;
    }

    if (product.inventoryMode === "warehouse") {
      const allocations = await inventoryService.deductWarehouseItem({
        product,
        variantId: variant?._id ?? null,
        quantity,
        order,
        session,
      });
      item.inventoryMode = "warehouse";
      item.allocations = allocations;
      item.stockDeductedQuantity = quantity;
      warehouseProducts.add(String(product._id));
      const result = await Product.updateOne(
        {
          _id: item.product,
          isActive: true,
          ...(variant
            ? {
                variants: {
                  $elemMatch: {
                    _id: variant._id,
                    isActive: true,
                  },
                },
              }
            : {}),
        },
        { $inc: { salesCount: quantity } },
        { session }
      );
      if (!result.matchedCount) {
        throw new Error(`${item.title} is no longer available`);
      }
      continue;
    }

    item.allocations = [];
    const filter = {
      _id: item.product,
      isActive: true,
    };
    let update;

    if (!product.trackInventory) {
      item.inventoryMode = "untracked";
      item.stockDeductedQuantity = 0;
      const result = await Product.updateOne(
        {
          _id: item.product,
          isActive: true,
          ...(variant
            ? {
                variants: {
                  $elemMatch: {
                    _id: variant._id,
                    isActive: true,
                  },
                },
              }
            : {}),
        },
        { $inc: { salesCount: quantity } },
        { session }
      );
      if (!result.matchedCount) {
        throw new Error(`${item.title} is no longer available`);
      }
      continue;
    }

    if (!product.allowBackorder) {
      item.inventoryMode = "legacy";
      item.stockDeductedQuantity = quantity;
      if (variant) {
        filter.variants = {
          $elemMatch: {
            _id: variant._id,
            isActive: true,
            stock: { $gte: quantity },
          },
        };
        update = {
          $inc: {
            "variants.$.stock": -quantity,
            salesCount: quantity,
          },
        };
      } else {
        filter.stock = { $gte: quantity };
        update = {
          $inc: {
            stock: -quantity,
            salesCount: quantity,
          },
        };
      }

      const result = await Product.updateOne(filter, update, { session });
      if (!result.matchedCount) {
        throw new Error(`Insufficient stock for ${item.title}`);
      }
      continue;
    }

    if (product.allowBackorder) {
      const stock = variant ? variant.stock : product.stock;
      item.inventoryMode = "legacy";
      item.stockDeductedQuantity = Math.min(stock, quantity);
      if (variant) {
        filter.variants = {
          $elemMatch: {
            _id: variant._id,
            isActive: true,
          },
        };
        update = [
          {
            $set: {
              variants: {
                $map: {
                  input: "$variants",
                  as: "variant",
                  in: {
                    $cond: [
                      { $eq: ["$$variant._id", variant._id] },
                      {
                        $mergeObjects: [
                          "$$variant",
                          {
                            stock: {
                              $max: [
                                0,
                                {
                                  $subtract: [
                                    { $ifNull: ["$$variant.stock", 0] },
                                    quantity,
                                  ],
                                },
                              ],
                            },
                          },
                        ],
                      },
                      "$$variant",
                    ],
                  },
                },
              },
              salesCount: {
                $add: [{ $ifNull: ["$salesCount", 0] }, quantity],
              },
            },
          },
        ];
      } else {
        update = [
          {
            $set: {
              stock: {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $ifNull: ["$stock", 0] },
                      quantity,
                    ],
                  },
                ],
              },
              salesCount: {
                $add: [{ $ifNull: ["$salesCount", 0] }, quantity],
              },
            },
          },
        ];
      }

      const result = await Product.updateOne(filter, update, { session });
      if (!result.matchedCount) {
        throw new Error(`${item.title} is no longer available`);
      }
      continue;
    }

    const result = await Product.updateOne(
      {
        _id: item.product,
        isActive: true,
        ...(variant
          ? {
              variants: {
                $elemMatch: {
                  _id: variant._id,
                  isActive: true,
                },
              },
            }
          : {}),
      },
      { $inc: { salesCount: quantity } },
      { session }
    );
    if (!result.matchedCount) {
      throw new Error(`${item.title} is no longer available`);
    }
  }

  for (const productId of warehouseProducts) {
    await inventoryService.refreshProductStockSummary(
      productId,
      session
    );
  }
};

const restoreOrderStock = async (order, session) => {
  const warehouseProducts = new Set();
  for (const item of order.items) {
    const quantity = item.stockDeductedQuantity ?? 0;
    if (item.inventoryMode === "untracked" || quantity === 0) {
      continue;
    }

    const product = await Product.findById(item.product).session(session);
    if (!product) {
      throw new Error(
        `Cannot restore stock: product for ${item.title} no longer exists`
      );
    }
    const variant = item.variantId
      ? product.variants.id(item.variantId)
      : null;
    if (item.variantId && !variant) {
      throw new Error(
        `Cannot restore stock: variant for ${item.title} no longer exists`
      );
    }

    if (item.inventoryMode === "warehouse") {
      if (!Array.isArray(item.allocations) || item.allocations.length === 0) {
        throw new Error(
          `Cannot restore stock: ${item.title} has no saved warehouse allocation`
        );
      }
      await inventoryService.restoreWarehouseItem({
        product,
        variantId: variant?._id ?? null,
        allocations: item.allocations,
        order,
        session,
      });
      warehouseProducts.add(String(product._id));
      continue;
    }

    const target = variant ?? product;
    if (product.inventoryMode === "warehouse") {
      const error = new Error(
        `Cannot restore historical product-level stock for ${item.title}: the product now uses warehouse inventory.`
      );
      error.statusCode = 409;
      error.code = "ORDER_INVENTORY_SOURCE_CHANGED";
      throw error;
    }
    target.stock = (target.stock ?? 0) + quantity;
    await product.save({ session });
  }

  for (const productId of warehouseProducts) {
    await inventoryService.refreshProductStockSummary(productId, session);
  }
};

const cleanupCartAfterOrder = async (order, session = null) => {
  if (order.checkoutMode === "cart") {
    await Cart.deleteMany(
      { user: order.user },
      session ? { session } : undefined
    );
    return;
  }

  if (order.checkoutMode === "buyNow") {
    for (const item of order.items) {
      await Cart.deleteOne(
        {
          user: order.user,
          product: item.product,
          variantId: item.variantId ?? null,
        },
        session ? { session } : undefined
      );
    }
  }
};

module.exports = {
  validateCheckoutInventory,
  validateOrderInventory,
  reduceOrderStock,
  restoreOrderStock,
  cleanupCartAfterOrder,
};
