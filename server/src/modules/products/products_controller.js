const productService = require(
  "./products_service"
);

/* =========================================
   GET ALL PRODUCTS
========================================= */

const getAllProducts = async (
  req,
  res
) => {
  try {
    const result =
      await productService.getAllProducts(
        req.query
      );

    res.status(200).json({
      success: true,
      data: result.products,
      pagination: result.pagination,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

/* =========================================
   GET PRODUCT BY ID
========================================= */

const getProductById = async (
  req,
  res
) => {
  try {
    const product =
      await productService.getProductById(
        req.params.id
      );

    res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    res.status(404).json({
      success: false,
      message: error.message,
    });
  }
};

/* =========================================
   GET PRODUCT BY SLUG
========================================= */

const getProductBySlug = async (
  req,
  res
) => {
  try {
    const product =
      await productService.getProductBySlug(
        req.params.slug
      );

    res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    res.status(404).json({
      success: false,
      message: error.message,
    });
  }
};

/* =========================================
   GET FILTER OPTIONS
========================================= */

const getFilterOptions = async (
  req,
  res
) => {
  try {
    const options =
      await productService.getFilterOptions();

    res.status(200).json({
      success: true,
      data: options,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

module.exports = {
  getAllProducts,
  getProductById,
  getProductBySlug,
  getFilterOptions,
};