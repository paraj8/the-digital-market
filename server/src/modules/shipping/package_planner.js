const resolveVariantShippingMeasurements = (product, variantId = null) => {
  const variant = variantId
    ? (typeof product?.variants?.id === "function"
        ? product.variants.id(variantId)
        : product?.variants?.find(
            (candidate) => String(candidate._id) === String(variantId)
          ))
    : null;
  const variantHasMeasurements =
    variant &&
    Number.isFinite(Number(variant.weight)) &&
    Number(variant.weight) > 0 &&
    Number.isFinite(Number(variant.length)) &&
    Number(variant.length) > 0 &&
    Number.isFinite(Number(variant.width)) &&
    Number(variant.width) > 0 &&
    Number.isFinite(Number(variant.height)) &&
    Number(variant.height) > 0;

  const source = variantHasMeasurements ? variant : product;
  return {
    weight: Number(source?.weight),
    length: Number(source?.length),
    width: Number(source?.width),
    height: Number(source?.height),
    usedVariantMeasurements: Boolean(variantHasMeasurements),
    measurementSource: variantHasMeasurements
      ? "variant"
      : variant
        ? "product_fallback"
        : "product",
    variant,
    source,
  };
};

module.exports = {
  resolveVariantShippingMeasurements,
};
