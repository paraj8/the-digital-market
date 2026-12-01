const mongoose = require("mongoose");

const isTransactionUnavailable = (error) =>
  error?.code === 20 ||
  (error?.codeName === "IllegalOperation" &&
    /transaction/i.test(error.message || "")) ||
  /transactions are not supported|transaction numbers are only allowed/i.test(
    error?.message || ""
  );

const runMongoTransaction = async (
  operation,
  unavailableMessage = "This operation requires MongoDB transactions. Configure MongoDB as a replica set or mongos and retry."
) => {
  const session = await mongoose.startSession();

  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (isTransactionUnavailable(error)) {
      const transactionError = new Error(unavailableMessage);
      transactionError.statusCode = 503;
      transactionError.code = "TRANSACTIONS_UNAVAILABLE";
      throw transactionError;
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  isTransactionUnavailable,
  runMongoTransaction,
};
