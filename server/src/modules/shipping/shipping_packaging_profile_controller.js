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

module.exports = {
  listProfiles,
  createProfile,
  updateProfile,
  verifyProfile,
  duplicateProfile,
  archiveProfile,
};
