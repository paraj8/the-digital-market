const service = require("./shipping_packaging_profile_service");

const sendError = (res, error) => {
  const status = Number.isInteger(error?.statusCode)
    ? error.statusCode
    : 500;
  if (status === 500) {
    console.error("[shipping-packaging-profiles]", {
      code: error?.code || "SHIPPING_PACKAGING_PROFILE_FAILED",
    });
  }
  return res.status(status).json({
    success: false,
    code: error?.code || "SHIPPING_PACKAGING_PROFILE_FAILED",
    message:
      status === 500
        ? "Packaging profile operation could not be completed."
        : error.message,
    ...(error?.details ? { details: error.details } : {}),
  });
};

const listProfiles = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.listProfiles(req.query),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const listReusablePolybagPresetMeasurements = async (_req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.listReusablePolybagPresetMeasurements(),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const listVerifiedSpecifications = async (_req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.listVerifiedSpecifications(),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const createProfile = async (req, res) => {
  try {
    return res.status(201).json({
      success: true,
      data: await service.createProfile(req.body),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const updateProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.updateProfile(req.params.id, req.body),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const verifyProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.verifyProfile(
        req.params.id,
        req.body,
        req.user?._id
      ),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const duplicateProfile = async (req, res) => {
  try {
    return res.status(201).json({
      success: true,
      data: await service.duplicateProfile(req.params.id, req.user?._id),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const archiveProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.archiveProfile(req.params.id, req.user?._id),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const unarchiveProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.unarchiveProfile(
        req.params.id,
        req.user?._id
      ),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const listAssignedProducts = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.listAssignedProducts(
        req.params.id,
        req.query
      ),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const setDefaultProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.setDefaultProfile(req.params.id),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const reassignProduct = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.reassignProduct(req.params.id, req.body),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

const deleteProfile = async (req, res) => {
  try {
    return res.status(200).json({
      success: true,
      data: await service.deleteProfile(req.params.id, req.body),
    });
  } catch (error) {
    return sendError(res, error);
  }
};

module.exports = {
  listProfiles,
  listVerifiedSpecifications,
  listReusablePolybagPresetMeasurements,
  listAssignedProducts,
  createProfile,
  updateProfile,
  verifyProfile,
  setDefaultProfile,
  reassignProduct,
  deleteProfile,
  duplicateProfile,
  archiveProfile,
  unarchiveProfile,
};
