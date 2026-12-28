const mongoose = require("mongoose");
const Product = require("./products_model");
const Category = require("../categories/categories_model");
const ProductArrangement = require("./product_arrangement_model");
const ProductArrangementEntry = require("./product_arrangement_entry_model");

const toPublicProduct = (product) => {
  const result =
    typeof product?.toObject === "function"
      ? product.toObject({ flattenMaps: true })
      : { ...product };
  delete result.inventoryMode;
  delete result.legacyStock;
  delete result.warehouseInventory;
  if (Array.isArray(result.variants)) {
    result.variants = result.variants.map((variant) => {
      const publicVariant = { ...variant };
      delete publicVariant.legacyStock;
      return publicVariant;
    });
  }
  return result;
};

const parseCategoryIds = (category) => {
  if (
    category === undefined ||
    category === null ||
    category === ""
  ) {
    return [];
  }

  const rawIds = (Array.isArray(category) ? category : [category])
    .flatMap((value) => String(value).split(","))
    .map((value) => value.trim());

  const nonEmptyIds = rawIds.filter(Boolean);

  if (nonEmptyIds.some((id) => !/^[a-f\d]{24}$/i.test(id))) {
    const error = new Error("Invalid category ID.");
    error.statusCode = 400;
    throw error;
  }

  return [
    ...new Set(nonEmptyIds.map((id) => id.toLowerCase())),
  ].map((id) => new mongoose.Types.ObjectId(id));
};

const parseStringFilterValues = (value) => {
  const values = (Array.isArray(value) ? value : [value])
    .flatMap((item) =>
      typeof item === "string" ? item.split(",") : []
    )
    .map((item) => item.trim())
    .filter(Boolean);

  return [...new Set(values)];
};

const parseNumberFilterValue = (value) => {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return undefined;
  }

  const parsedValue = Number(value);
  return Number.isFinite(parsedValue) ? parsedValue : undefined;
};

const buildProductFilters = (query = {}) => {
  const {
    search,
    category,
    brand,
    featured,
    deals,
    inStock,
    returnable,
    cod,
    digital,
    rating,
    minPrice,
    maxPrice,
  } = query;
  const filters = {
    isActive: true,
    isDeleted: { $ne: true },
  };

  if (typeof search === "string" && search.trim()) {
    filters.$text = {
      $search: search.trim(),
    };
  }

  const categoryIds = parseCategoryIds(category);
  if (categoryIds.length === 1) {
    filters.category = categoryIds[0];
  } else if (categoryIds.length > 1) {
    filters.category = { $in: categoryIds };
  }

  const brands = parseStringFilterValues(brand);
  if (brands.length === 1) {
    filters.brand = brands[0];
  } else if (brands.length > 1) {
    filters.brand = { $in: brands };
  }

  if (featured === "true") {
    filters.isFeatured = true;
  }

  if (deals === "true") {
    filters.salePrice = {
      $gt: 0,
    };
  }

  if (inStock === "true") {
    filters.stock = {
      $gt: 0,
    };
  }

  if (returnable === "true") {
    filters.returnable = true;
  }

  if (cod === "true") {
    filters.codAvailable = true;
  }

  if (digital === "true") {
    filters.isDigital = true;
  }

  const ratingThresholds = parseStringFilterValues(rating)
    .map(Number)
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 5);
  if (ratingThresholds.length > 0) {
    // "N stars and up" thresholds combined with OR reduce to the lowest threshold.
    filters.ratingsAverage = {
      $gte: Math.min(...ratingThresholds),
    };
  }

  const parsedMinPrice = parseNumberFilterValue(minPrice);
  const parsedMaxPrice = parseNumberFilterValue(maxPrice);
  if (
    parsedMinPrice !== undefined ||
    parsedMaxPrice !== undefined
  ) {
    filters.price = {};

    if (parsedMinPrice !== undefined) {
      filters.price.$gte = parsedMinPrice;
    }

    if (parsedMaxPrice !== undefined) {
      filters.price.$lte = parsedMaxPrice;
    }
  }

  return { filters, categoryIds };
};

const getProductsInArrangementOrder = async (
  filters,
  scope,
  skip,
  limit
) => {
  const scopeFilter = {
    scopeType: scope.scopeType,
    scopeId: scope.scopeId,
  };
  const arrangement = await ProductArrangement.findOne(scopeFilter)
    .select("initialized")
    .lean();

  if (!arrangement?.initialized) {
    return null;
  }

  const products = await Product.aggregate([
    {
      $match: filters,
    },
    {
      $lookup: {
        from: ProductArrangementEntry.collection.name,
        let: { productId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$productId", "$$productId"] },
                  { $eq: ["$scopeType", scope.scopeType] },
                  { $eq: ["$scopeId", scope.scopeId] },
                ],
              },
            },
          },
          {
            $project: {
              _id: 0,
              position: 1,
            },
          },
          { $limit: 1 },
        ],
        as: "arrangementEntries",
      },
    },
    {
      $addFields: {
        hasArrangementPosition: {
          $gt: [{ $size: "$arrangementEntries" }, 0],
        },
        arrangementPosition: {
          $arrayElemAt: ["$arrangementEntries.position", 0],
        },
      },
    },
    {
      $sort: {
        hasArrangementPosition: -1,
        arrangementPosition: 1,
        createdAt: -1,
        _id: 1,
      },
    },
    { $skip: skip },
    { $limit: limit },
    {
      $unset: [
        "arrangementEntries",
        "hasArrangementPosition",
        "arrangementPosition",
      ],
    },
  ]).allowDiskUse(true).exec();

  return Product.populate(products, {
    path: "category",
    model: Category,
  });
};

/* =========================================
   GET ALL ACTIVE PRODUCTS
========================================= */

const getAllProducts = async (query) => {
  const {
    sort,
    page = 1,
    limit = 12,
  } = query;
  const { filters, categoryIds } = buildProductFilters(query);

  let sortOption = {
    createdAt: -1,
  };

  switch (sort) {
    case "priceLow":
      sortOption = { price: 1 };
      break;

    case "priceHigh":
      sortOption = { price: -1 };
      break;

    case "featured":
      sortOption = {
        isFeatured: -1,
        createdAt: -1,
      };
      break;

    case "rating":
      sortOption = {
        ratingsAverage: -1,
      };
      break;

    case "bestSelling":
      sortOption = {
        salesCount: -1,
      };
      break;

    case "newest":
      sortOption = {
        createdAt: -1,
      };
      break;

    case "oldest":
      sortOption = {
        createdAt: 1,
      };
      break;

    case "name":
      sortOption = {
        title: 1,
      };
      break;

    default:
      sortOption = {
        createdAt: -1,
      };
  }

  const currentPage = Math.max(
    Number(page) || 1,
    1
  );

  const pageLimit = Math.min(
    Math.max(Number(limit) || 12, 1),
    100
  );

  const total = await Product.countDocuments(filters);
  const skip = (currentPage - 1) * pageLimit;
  const hasExplicitSort =
    sort !== undefined && sort !== null && sort !== "";
  let products;

  if (!hasExplicitSort && categoryIds.length <= 1) {
    const scope =
      categoryIds.length === 1
        ? {
            scopeType: "category",
            scopeId: categoryIds[0],
          }
        : {
            scopeType: "global",
            scopeId: null,
          };

    products = await getProductsInArrangementOrder(
      filters,
      scope,
      skip,
      pageLimit
    );
  }

  if (!products) {
    const fallbackSort =
      !hasExplicitSort
        ? { createdAt: -1, _id: 1 }
        : sortOption;

    products = await Product.find(filters)
      .populate("category")
      .sort(fallbackSort)
      .skip(skip)
      .limit(pageLimit);
  }

  products = products.map(toPublicProduct);

  return {
    products,
    pagination: {
      total,
      page: currentPage,
      limit: pageLimit,
      totalPages: Math.ceil(
        total / pageLimit
      ),
    },
  };
};

/* =========================================
   GET ACTIVE PRODUCT BY ID
========================================= */

const getProductById = async (id) => {
  const product =
    await Product.findOne({
      _id: id,
      isActive: true,
      isDeleted: { $ne: true },
    }).populate("category");

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }

  return toPublicProduct(product);
};

/* =========================================
   GET ACTIVE PRODUCT BY SLUG
========================================= */

const getProductBySlug = async (
  slug
) => {
  const product =
    await Product.findOne({
      slug,
      isActive: true,
      isDeleted: { $ne: true },
    }).populate("category");

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }

  return toPublicProduct(product);
};

/* =========================================
   GET FILTER OPTIONS
========================================= */

const getFilterOptions = async () => {
  const brands =
    await Product.distinct(
      "brand",
      {
        isActive: true,
        brand: {
          $ne: "",
        },
      }
    );

  const categories =
    await Product.distinct(
      "category",
      {
        isActive: true,
      }
    );

  const Category = require(
    "../categories/categories_model"
  );

  const categoryList =
    await Category.find({
      _id: {
        $in: categories,
      },
      isActive: true,
    })
      .select("name slug")
      .sort({
        sortOrder: 1,
        name: 1,
      });

  const price =
    await Product.aggregate([
      {
        $match: {
          isActive: true,
        },
      },
      {
        $group: {
          _id: null,
          min: {
            $min: "$price",
          },
          max: {
            $max: "$price",
          },
        },
      },
    ]);

  return {
    brands: brands.sort(),

    categories: categoryList,

    priceRange:
      price.length > 0
        ? {
            min: 100,
            max: Math.min(
              price[0].max,
              150000
            ),
          }
        : {
            min: 100,
            max: 150000,
          },

    ratings: [4, 3, 2, 1],

    sortOptions: [
      {
        label: "Newest",
        value: "newest",
      },
      {
        label:
          "Price: Low to High",
        value: "priceLow",
      },
      {
        label:
          "Price: High to Low",
        value: "priceHigh",
      },
      {
        label: "Highest Rated",
        value: "rating",
      },
      {
        label: "Best Selling",
        value: "bestSelling",
      },
      {
        label: "Featured",
        value: "featured",
      },
    ],
  };
};

module.exports = {
  buildProductFilters,
  toPublicProduct,
  getAllProducts,
  getProductById,
  getProductBySlug,
  getFilterOptions,
};