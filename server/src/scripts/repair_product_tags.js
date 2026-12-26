const dotenv = require("dotenv");
const mongoose = require("mongoose");
const Product = require("../modules/products/products_model");
const {
  normalizeProductTags,
} = require("../modules/products/admin/admin_product_service");

dotenv.config();

const run = async ({ apply = false } = {}) => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is required to inspect product tags.");
  }

  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  try {
    const cursor = Product.collection
      .find({ tags: { $exists: true } })
      .project({ tags: 1 });
    const operations = [];
    const sampleIds = [];

    for await (const product of cursor) {
      const tags = normalizeProductTags(product.tags);
      if (JSON.stringify(tags) === JSON.stringify(product.tags)) continue;
      operations.push({
        updateOne: {
          filter: { _id: product._id },
          update: { $set: { tags } },
        },
      });
      if (sampleIds.length < 5) sampleIds.push(String(product._id));
    }

    if (apply && operations.length > 0) {
      await Product.collection.bulkWrite(operations, { ordered: false });
    }

    return {
      mode: apply ? "apply" : "dry-run",
      changedProducts: operations.length,
      sampleProductIds: sampleIds,
    };
  } finally {
    await mongoose.disconnect();
  }
};

if (require.main === module) {
  run({ apply: process.argv.includes("--apply") })
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { run };
