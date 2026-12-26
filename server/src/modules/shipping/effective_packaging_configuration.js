const {
  getEffectivePackingPolicy,
} = require("./shipping_packing_policy");
const {
  isPackagingProfileVerified,
} = require("./shipping_packaging_profile_verification");

const isPackagingProfileCompatible = (profile, policy) =>
  !policy?.compatibilityClass ||
  profile?.compatiblePackingClasses?.includes(
    String(policy.compatibilityClass).trim().toLowerCase()
  ) === true;

const packagingTypeFromProfile = (profile) => {
  if (profile?.type === "carton" && profile.geometry !== "flexible_bag") {
    return "carton";
  }
  if (profile?.type === "courier_bag" && profile.geometry === "flexible_bag") {
    return "envelope";
  }
  return null;
};

const isPackagingTypeCompatible = (profile, packagingType) => {
  if (!packagingType) return true;
  if (packagingType === "envelope") {
    return profile?.type === "courier_bag" && profile.geometry === "flexible_bag";
  }
  if (packagingType === "carton") {
    return profile?.type === "carton" && profile.geometry !== "flexible_bag";
  }
  return false;
};

const resolveEffectivePackagingConfiguration = ({
  product,
  variant = null,
  profiles = [],
}) => {
  const variantOverridesProfile =
    variant?.packagingProfileOverride === true;
  const variantProfileId = variantOverridesProfile
    ? variant.packagingProfileId
      ? String(variant.packagingProfileId)
      : null
    : null;
  const productProfileId =
    !variantOverridesProfile && product?.packagingProfileId
      ? String(product.packagingProfileId)
      : null;
  const explicitProfileId = variantProfileId || productProfileId;
  const defaultProfile =
    profiles.find((profile) => profile?.isDefault === true) || null;
  const profile = explicitProfileId
    ? profiles.find(
        (candidate) =>
          String(candidate._id || candidate.id) === explicitProfileId
      ) || null
    : defaultProfile;
  const policy = getEffectivePackingPolicy(product, variant);
  const packagingType =
    product?.packagingType || packagingTypeFromProfile(profile);
  const verified = Boolean(
    profile &&
      profile.isActive === true &&
      !profile.archivedAt &&
      isPackagingProfileVerified(profile)
  );
  return {
    profile,
    policy,
    explicitProfileId,
    assignmentSource: variantProfileId
      ? "variant_override"
      : productProfileId
        ? "product_override"
        : variantOverridesProfile
          ? "variant_default"
          : "global_default",
    isVerified: verified,
    packagingType,
    isCompatible: Boolean(
      profile &&
      isPackagingProfileCompatible(profile, policy) &&
      isPackagingTypeCompatible(profile, packagingType)
    ),
  };
};

module.exports = {
  isPackagingProfileCompatible,
  isPackagingTypeCompatible,
  packagingTypeFromProfile,
  resolveEffectivePackagingConfiguration,
};
