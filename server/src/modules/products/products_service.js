const mongoose = require("mongoose");
const Product = require("./products_model");
const Category = require("../categories/categories_model");
const ProductArrangement = require("./product_arrangement_model");
const ProductArrangementEntry = require("./product_arrangement_entry_model");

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

  if (rawIds.some((id) => !/^[a-f\d]{24}$/i.test(id))) {
    const error = new Error("Invalid category ID.");
    error.statusCode = 400;
    throw error;
  }

  return [
    ...new Set(rawIds.map((id) => id.toLowerCase())),
  ].map((id) => new mongoose.Types.ObjectId(id));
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
    sort,
    minPrice,
    maxPrice,
    page = 1,
    limit = 12,
  } = query;

  const filters = {
    isActive: true,
  };

  if (search) {
    filters.$text = {
      $search: search,
    };
  }

  const categoryIds = parseCategoryIds(category);
  if (categoryIds.length === 1) {
    filters.category = categoryIds[0];
  } else if (categoryIds.length > 1) {
    filters.category = { $in: categoryIds };
  }

  if (brand) {
    filters.brand = brand;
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

  if (rating) {
    filters.ratingsAverage = {
      $gte: Number(rating),
    };
  }

  if (minPrice || maxPrice) {
    filters.price = {};

    if (minPrice) {
      filters.price.$gte = Number(minPrice);
    }

    if (maxPrice) {
      filters.price.$lte = Number(maxPrice);
    }
  }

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
    }).populate("category");

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }

  return product;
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
    }).populate("category");

  if (!product) {
    throw new Error(
      "Product not found"
    );
  }

  return product;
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
  getAllProducts,
  getProductById,
  getProductBySlug,
  getFilterOptions,
};