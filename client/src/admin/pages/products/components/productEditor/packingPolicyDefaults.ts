import type { AdminPackingPolicy } from "./types";

const defaultPackingPolicy: AdminPackingPolicy = {
  consolidationMode: "separate",
  compatibilityClass: null,
  rotationPolicy: "fixed",
  stackingAllowed: false,
  maxStackLoadKg: null,
  maxStackLoadGrams: 0,
  measurementBasisConfirmed: false,
  verifyPackingRules: false,
};

export default defaultPackingPolicy;
