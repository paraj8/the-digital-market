import packingClassConfig from "../../../shared/packing_classes.json";

export type PackingClassValue = "light" | "medium" | "heavy";

export const PACKING_CLASSES = packingClassConfig.classes as readonly {
  value: PackingClassValue;
  label: string;
}[];

export const isPackingClassValue = (
  value: string
): value is PackingClassValue =>
  PACKING_CLASSES.some((packingClass) => packingClass.value === value);
